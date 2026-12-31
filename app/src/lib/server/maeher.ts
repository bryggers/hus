/**
 * Die Mähroboter im Speicher des Servers. Schickt die Integration eine Karte (ha/dreame.ts), hört Hus dort mit und merkt sich je
 * Mäher, wo er ist, was ihm fehlt, wo er heute gemäht hat und seine letzten Runden. Sonst gilt, was Home Assistant selbst weiß.
 * haus.ts macht daraus das Gerät und schickt es an die offenen Seiten. Gelesen wird nur: Fahren lässt Hus ihn nie.
 */
import type { Geraet } from '#lib/haus';
import type { Fahrt, Linien, Rasen, Rasenaenderung, Runde } from '#lib/maeher';
import { tag_schluessel } from '#lib/zeit';
import { EingabeFehler } from './fehler';
import { bahnen_lesen, fahrt_lesen, karte_lesen, karten_lesen, rasen_lesen, runden_lesen, spur_weiter, stand_lesen, welche, type Stand } from './ha/dreame';
import { HaFehler, type Leitung } from './ha/leitung';
import { grund } from './log';
import { schlange } from './schlange';

type Roh = Record<string, unknown>;
/** Was an ihm hängt und nicht aus Home Assistant selbst kommt. */
type Dazu = Pick<Geraet, 'macht' | 'text' | 'stoerung' | 'ort' | 'station' | 'karte' | 'beginn' | 'anteil' | 'ladung'>;
type Gemerkt = {
	stand: Stand | null;
	/** Sein letzter Stand ist noch nirgends vermerkt: Geht er gleich danach aus, zählt er trotzdem. */
	neu: boolean;
	/** Hus hört nicht mehr mit. Dann gilt sein letzter Stand nur, bis Home Assistant etwas anderes meldet. */
	veraltet: boolean;
	/** Die Nummer der Karte, die seine Integration gerade schickt. */
	karte: number | null;
	rasen: Omit<Rasen, 'bahnen'> | null;
	/** Alle seine Karten, auch die, auf denen er gerade nicht ist. */
	karten: Omit<Rasen, 'bahnen'>[];
	spur: unknown[];
	/** Auf welcher Karte er sie fuhr. `undefined`: Das steht noch nicht fest. */
	spur_auf: number | null | undefined;
	/** Seitdem kam etwas dazu. */
	spur_neu: boolean;
	bahnen: Linien;
	runden: ReturnType<typeof runden_lesen>;
	/** Damit blieb er stehen. Gilt, bis er wieder fährt oder in der Station ist. */
	haengt: string | null;
	/** So stand er zuletzt da, und seit wann. Bleibt stehen, wenn er sich nicht mehr meldet. `genau`: von seiner Integration, nicht nur von Home Assistant. */
	zuletzt: (Dazu & { kern: string; seit: number; genau: boolean }) | null;
	/** Hus hat ihn selbst schon wach erlebt. */
	erlebt: boolean;
	/** Seit wann er sich nicht meldet. `null`: er meldet sich, oder es weiß niemand. */
	stumm: number | null;
	/** Dass sich nicht mithören lässt, steht schon im Log. */
	gewarnt: boolean;
	/** Was gerade gesammelt wird, und wann es das letzte Mal hinausging, Millisekunden. */
	uhren: Partial<Record<Was, ReturnType<typeof setTimeout>>>;
	gemeldet: Record<Was, number>;
};
type Was = 'ort' | 'spur';
const alle = new Map<string, Gemerkt>();
function von(id: string): Gemerkt {
	const m = alle.get(id) ?? { stand: null, neu: false, veraltet: false, karte: null, rasen: null, karten: [], spur: [], spur_auf: undefined, spur_neu: false, bahnen: [], runden: [], haengt: null, zuletzt: null, erlebt: false, stumm: null, gewarnt: false, uhren: {}, gemeldet: { ort: 0, spur: 0 } };
	alle.set(id, m);
	return m;
}

/** Seinen Ort meldet er beim Fahren alle drei Sekunden. Die Spur ist größer, da genügt es seltener. Kürzer nur in den Tests. */
export const TAKT = { ort: 1000, spur: 6000, nochmal: 60_000 };
/** So lange steht noch da, wo er zuletzt war. Danach hat ihn jemand hereingeholt, etwa für den Winter. */
const VERSCHWUNDEN_S = 3 * 86_400;
/** Länger dauert keine Runde, auch mit Laden dazwischen. */
const LAENGSTE_S = 12 * 3600;
/** So viele Runden zeigt seine Seite. */
export const RUNDEN = 6;

/* ------------------------------------------------------------------ */
/* Das Gerät                                                            */
/* ------------------------------------------------------------------ */

/** Auf welcher Karte er ist. Er selbst weiß es am besten, sonst ist es die, die seine Integration schickt. */
const karte_von = (m: Gemerkt): number | null => m.stand?.karte ?? m.karte;
const FAEHRT = new Set<Geraet['macht']>(['maeht', 'heim']);
const DAHEIM = new Set<Geraet['macht']>(['laedt', 'station']);
/** Fährt er, steht er, oder ist er in der Station? Genauer weiß es Home Assistant oft nicht. */
const grob = (macht: Geraet['macht']) => (FAEHRT.has(macht) ? 'faehrt' : DAHEIM.has(macht) ? 'daheim' : macht);

function dazu(g: Geraet, m: Gemerkt, jetzt: number): Dazu {
	const s = m.stand;
	if (!s) return { macht: g.macht, text: g.text, stoerung: g.stoerung };
	const fehlt = s.fehlt ?? (s.macht === 'steht' ? (m.haengt ?? (g.stoerung ? g.text! : null)) : null);
	const davor = m.zuletzt?.beginn;
	const gezaehlt = s.minuten === null ? undefined : jetzt - s.minuten * 60 - (s.minuten ? 30 : 0);
	// Nach einem Neustart zählt Home Assistant von vorn, dann stimmt der ältere Anfang. Der von gestern nicht.
	const derselbe = davor !== undefined && gezaehlt !== undefined && davor < gezaehlt + 90 && davor > gezaehlt - LAENGSTE_S;
	const beginn = gezaehlt === undefined ? (s.weiss ? undefined : davor) : derselbe ? davor : gezaehlt;
	const karte = karte_von(m);
	return {
		macht: s.macht,
		text: fehlt ?? s.wartet ?? undefined,
		...(fehlt ? { stoerung: true as const } : {}),
		...(s.ort ? { ort: s.ort } : {}),
		...(s.station ? { station: s.station } : {}),
		...(karte !== null ? { karte } : {}),
		...(beginn !== undefined ? { beginn } : {}),
		...(s.anteil !== null ? { anteil: s.anteil } : !s.weiss && m.zuletzt?.anteil !== undefined ? { anteil: m.zuletzt.anteil } : {}),
		...(s.ladung !== null ? { ladung: s.ladung } : {})
	};
}

/** `ungewiss`: Diese Zeit stammt vom Neustart von Home Assistant, davor weiß es niemand. */
export function ergaenzen(g: Geraet, jetzt: number, ungewiss: (seit: number) => boolean): Geraet {
	const m = von(g.id);
	if (m.veraltet && !g.weg && g.macht && m.stand && grob(g.macht) !== grob(m.stand.sagt)) [m.stand, m.haengt] = [null, null];
	const [wirklich_seit, weg] = [g.seit && !ungewiss(g.seit) ? g.seit : 0, g.weg || (!m.veraltet && m.stand?.da === false)];
	const ohne: Geraet = { ...g, macht: undefined, text: undefined, stoerung: undefined, an: false };
	// Schweigt er schon, wenn Hus dazukommt, zählt, was seine Integration noch weiß. Im Winter ist das nichts.
	if (!weg || m.neu || (!m.zuletzt && (m.stand?.weiss || m.stand?.ort))) {
		m.neu = false;
		const d = dazu(g, m, jetzt);
		if (d.macht) {
			const [kern, genau, davor] = [JSON.stringify([d.macht, d.text]), !!m.stand, m.zuletzt];
			// Was ihm fehlt, sagt nur seine Integration, und zwar, wenn es geschieht. Beim ersten Mal war es vielleicht schon länger so.
			const seit = davor?.kern === kern ? davor.seit : !davor || davor.genau !== genau || wirklich_seit > davor.seit ? wirklich_seit : jetzt;
			m.zuletzt = { ...d, kern, seit, genau };
		}
	}
	if (!weg) {
		m.erlebt = true;
		m.stumm = null;
		if (!m.zuletzt) return { ...ohne, weg: true };
		const { kern: _, genau: _g, ...d } = m.zuletzt;
		return { ...ohne, ...d, an: d.macht === 'maeht' };
	}
	m.stumm ??= m.erlebt ? jetzt : wirklich_seit || null;
	if (!m.zuletzt || !m.stumm || jetzt - m.stumm > VERSCHWUNDEN_S) return { ...ohne, weg: true };
	const { kern: _, genau: _g, ...d } = m.zuletzt;
	return { ...ohne, ...d, weg: true, gesehen: m.stumm };
}

/* ------------------------------------------------------------------ */
/* Sein Rasen                                                           */
/* ------------------------------------------------------------------ */

/** Was die offenen Seiten gerade haben. Genau daran hängt, was als Nächstes hinausgeht. */
const gezeigt: Record<string, Rasen> = {};
export const rasen = (): Record<string, Rasen> => ({ ...gezeigt });

/** Bis Mitternacht sieht man, wo er heute war. Danach zählt nur, was noch läuft. */
function zu_zeigen(g: Geraet, m: Gemerkt, jetzt: number): Rasen | null {
	if (!g.macht || !m.rasen || !m.bahnen.length) return null;
	// Trägt ihn jemand auf die andere Karte, kommt die neue sofort, seine Spur ist aber noch die von der alten.
	if (m.rasen.karte !== null && m.spur_auf !== m.rasen.karte) return null;
	if (g.macht === 'station' && !(g.seit && tag_schluessel(new Date(g.seit * 1000)) === tag_schluessel(new Date(jetzt * 1000)))) return null;
	return { ...m.rasen, bahnen: m.bahnen };
}

/** Was sich an seinem Rasen seit dem letzten Mal geändert hat. `undefined`: nichts. */
export function rasen_neu(g: Geraet, jetzt: number): Rasenaenderung | null | undefined {
	const [neu, alt] = [zu_zeigen(g, von(g.id), jetzt), Object.hasOwn(gezeigt, g.id) ? gezeigt[g.id] : null];
	if (!neu) {
		delete gezeigt[g.id];
		return alt ? null : undefined;
	}
	if (alt?.bahnen === neu.bahnen && alt.flaechen === neu.flaechen) return undefined;
	const derselbe = !!alt && alt.karte === neu.karte && JSON.stringify(alt.flaechen) === JSON.stringify(neu.flaechen);
	const davor = derselbe ? alt.bahnen : [];
	let ab = 0;
	while (ab < davor.length && ab < neu.bahnen.length && davor[ab].join() === neu.bahnen[ab].join()) ab++;
	if (derselbe && ab === davor.length && ab === neu.bahnen.length) return undefined;
	gezeigt[g.id] = neu;
	return { ...(derselbe ? {} : { rasen: { karte: neu.karte, flaechen: neu.flaechen } }), ab, bahnen: neu.bahnen.slice(ab) };
}

/* ------------------------------------------------------------------ */
/* Mithören                                                             */
/* ------------------------------------------------------------------ */

type Abo = { gilt: boolean; ende: (() => void)[] };
const abos = new Map<string, Abo>();
/** Sagt haus.ts, dass sich an einem Mäher etwas getan hat. */
type Ruf = (id: string) => void;

/** Gesammelt: Ist schon etwas unterwegs, kommt es mit dem. */
function bald(m: Gemerkt, was: Was, tun: () => void) {
	m.uhren[was] ??= setTimeout(
		() => {
			m.uhren[was] = undefined;
			m.gemeldet[was] = Date.now();
			tun();
		},
		// Nach oben begrenzt: Stellt jemand die Uhr zurück, käme sonst lange nichts mehr.
		Math.max(0, Math.min(TAKT[was], m.gemeldet[was] + TAKT[was] - Date.now()))
	);
}

/**
 * Zu welcher Karte die Spur gehört, zeigt sich, solange er sie fährt. Danach trägt ihn vielleicht jemand zur anderen, und dann kommen
 * manchmal noch Punkte nach. Es zählt nur ein frischer Stand: Nach einem Abriss kommt die Spur vor ihm.
 */
function spur_zuordnen(m: Gemerkt) {
	if (!m.stand || m.veraltet) return;
	if (m.spur_auf === undefined || (m.stand.runde && m.spur_neu)) m.spur_auf = karte_von(m);
	m.spur_neu = false;
}

function hoeren(id: string, e: Roh, ruf: Ruf) {
	const m = von(id);
	if (e.type === 'path') {
		const davor = m.spur;
		m.spur = spur_weiter(davor, e);
		const gleich = (n: number) => JSON.stringify(davor.slice(0, n)) === JSON.stringify(m.spur.slice(0, n));
		// Fängt sie anders an, ist es eine neue Runde. Die Bahnen der alten gelten nicht mehr, und auf welcher Karte er ist, zeigt sich gleich.
		if (!gleich(Math.min(5, davor.length))) [m.spur_auf, m.bahnen] = [undefined, []];
		// Nach einem Abriss kommt sie noch einmal ganz.
		if (davor.length !== m.spur.length || !gleich(davor.length)) m.spur_neu = true;
		spur_zuordnen(m);
		return bald(m, 'spur', () => {
			m.bahnen = bahnen_lesen(m.spur);
			ruf(id);
		});
	}
	if (e.type === 'geometry') [m.karte, m.rasen, m.karten] = [karte_lesen(e), rasen_lesen(e), karten_lesen(e)];
	else if (e.type === 'status') {
		m.stand = stand_lesen(e);
		[m.neu, m.veraltet] = [m.stand.weiss, false];
		// Was er nur einmal meldet, gilt weiter, bis er sich rührt oder ihn jemand anfasst.
		if (m.stand.macht !== 'steht' || (m.stand.fehlt && !m.stand.bleibt)) m.haengt = null;
		else if (m.stand.bleibt) m.haengt = m.stand.fehlt;
		spur_zuordnen(m);
	}
	bald(m, 'ort', () => ruf(id));
}

async function mithoeren(l: Leitung, id: string, ruf: Ruf) {
	const abo: Abo = { gilt: true, ende: [] };
	abos.set(id, abo);
	/** Die Integration lädt neu oder ist noch nicht so weit. */
	const nochmal = () => {
		if (!abo.gilt) return;
		beenden(id);
		von(id).veraltet = true;
		setTimeout(() => void (l.steht && !abos.has(id) && alle.has(id) && mithoeren(l, id, ruf)), TAKT.nochmal).unref?.();
	};
	const abonnieren = async (was: string, tun: (e: Roh) => void) => {
		const ende = await l.abonnieren<Roh>({ type: `dreame_mower/${was}/subscribe`, entity_id: id }, (e) => abo.gilt && (e.type === 'closed' ? nochmal() : tun(e)));
		if (abo.gilt) abo.ende.push(ende);
		else ende();
	};
	try {
		await abonnieren('map', (e) => hoeren(id, e, ruf));
		await abonnieren('work_log', (e) => void (von(id).runden = runden_lesen(e)));
		if (abo.gilt) von(id).gewarnt = false;
	} catch (e) {
		// Ist die Leitung weg, geht es nach dem Verbinden ohnehin von vorn los.
		if (!abo.gilt || !l.steht) return;
		const m = von(id);
		// Eine andere Fassung der Integration kennt die Fragen nicht. Dabei bleibt es, bis Home Assistant neu startet.
		if (e instanceof HaFehler && e.code === 'unknown_command') {
			if (!abo.ende.length) m.veraltet = true;
			return console.warn(`Hus: ${id} schickt ${abo.ende.length ? 'kein Fahrtenbuch' : 'keine Karte'}, dafür passt seine Integration nicht.`);
		}
		if (!m.gewarnt) console.warn(`Hus: Bei ${id} ließ sich nicht mithören, ich versuche es weiter:`, grund(e));
		m.gewarnt = true;
		nochmal();
	}
}
function beenden(id: string) {
	const abo = abos.get(id);
	if (!abo) return;
	abo.gilt = false;
	abo.ende.forEach((f) => f());
	abos.delete(id);
}

/** Bei diesen hört Hus mit, und bei keinem anderen mehr. */
export function folgen(l: Leitung, ids: string[], ruf: Ruf) {
	for (const id of [...abos.keys()]) if (!ids.includes(id)) beenden(id);
	for (const id of ids) if (!abos.has(id)) void mithoeren(l, id, ruf);
}
/** Die Leitung war weg, und mit ihr, was darüber lief. Was Hus sich gemerkt hat, gilt, bis Home Assistant etwas anderes meldet. Hat es schon wieder mitgehört, bevor Home Assistant ganz da war, hört das auf. */
export function neu_verbunden() {
	for (const id of [...abos.keys()]) beenden(id);
	for (const m of alle.values()) m.veraltet = true;
}
/** Ein anderes Haus, oder ihn gibt es nicht mehr. */
export function vergessen(ausser: string[] = []) {
	for (const id of [...alle.keys()]) {
		if (ausser.includes(id)) continue;
		Object.values(alle.get(id)!.uhren).forEach(clearTimeout);
		beenden(id);
		alle.delete(id);
		delete gezeigt[id];
	}
}

/* ------------------------------------------------------------------ */
/* Das Fahrtenbuch                                                      */
/* ------------------------------------------------------------------ */

/** Seine letzten Runden, die neueste zuerst. Wo er fuhr, kommt je Runde einzeln: Manche holt die Integration erst beim Hersteller. */
export const runden = (id: string): Runde[] => (alle.get(id)?.runden ?? []).slice(0, RUNDEN).map(({ am, minuten, ausgang }) => ({ am, minuten, ausgang }));
/** Sein Rasen, auch wenn gerade keine Runde zu zeigen ist. */
export const rasen_von = (id: string): Omit<Rasen, 'bahnen'> | null => alle.get(id)?.rasen ?? null;

/** Eine fertige Runde ändert sich nicht mehr. */
const fahrten = new Map<string, Fahrt>();
const nacheinander = schlange();
export async function fahrt(l: Leitung, id: string, am: number): Promise<Fahrt> {
	const datei = alle.get(id)?.runden.slice(0, RUNDEN).find((r) => r.am === am)?.datei;
	if (!datei) throw new EingabeFehler('Diese Runde kennt Hus nicht.', 404);
	return nacheinander(async () => {
		/** Welche Karte es war, sagt der Vergleich mit denen, die er jetzt hat. */
		const auf = (f: Fahrt): Fahrt => ({ ...f, karte: welche(f.flaechen, alle.get(id)?.karten ?? []) });
		const da = fahrten.get(datei);
		if (da) return auf(da);
		const f = fahrt_lesen(
			await l.frage({ type: 'dreame_mower/work_log/details', entity_id: id, file: datei }).catch((e) => {
				console.warn(`Hus: Eine Runde von ${id} ließ sich nicht lesen:`, grund(e));
				return null;
			})
		);
		if (!f) throw new EingabeFehler('Diese Runde ließ sich nicht lesen.', 502);
		fahrten.set(datei, f);
		while (fahrten.size > 4 * RUNDEN) fahrten.delete(fahrten.keys().next().value!);
		return auf(f);
	});
}
