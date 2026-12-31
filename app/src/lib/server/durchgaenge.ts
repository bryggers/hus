/**
 * Was Spülmaschine, Waschmaschine und Trockner gerade tun, aus ihrem Strom (lib/durchgang.ts). Hus merkt sich die letzten Stunden und rechnet
 * einmal in der Minute. Frühere Durchgänge kommen aus VictoriaMetrics, wenn es eins gibt. Sonst bleiben die zehn Tage, die Home Assistant
 * aufhebt, und Hus weiß dann meist nur, dass etwas läuft, und nicht, bis wann. Aus jedem, der zu Ende geht, lernt es dazu.
 */
import { VM_URL } from '$app/env/private';
import { an_und_aus, ANZAHL, anzeige, durchgaenge, hat_regel, laeufe, minuten, NAECHSTE_LADUNG, nach_luecke, NEULING_S, regel, stand, vorbild, type Anzeige, type Eigenart, type Messpunkt, type Sorte, type Stand, type Vorbild } from '#lib/durchgang';
import { auf_die_sekunde, eigenart, etwa_dasselbe, vertraut, type Spanne } from '#lib/eigenart';
import type { Geraet } from '#lib/haus';
import { in_watt } from '#lib/einheit';
import { uhrzeit } from '#lib/zeit';
import { mit_zugang } from './abruf';
import type { Leitung } from './ha/leitung';
import { messwerte } from './ha/messwerte';
import { maschinenende, schweigt, type Def, type HaZustand } from './ha/modell';
import { grund } from './log';

/** So weit sieht Hus zurück, um zu wissen, was gerade läuft: länger als jedes Programm mit dem davor. */
const RUECKBLICK_S = 10 * 3600;
/** So alt darf ein Vorbild sein, und so viele merkt sich Hus je Maschine. */
const [TAGE_S, HOECHSTENS] = [200 * 86_400, 200];
/** Kam nichts, fragt Hus nach so vielen Sekunden noch einmal. */
const NOCHMAL_S = 900;
/** So lange läuft kein Programm. Dann versteht Hus die Maschine nicht. */
const ZU_LANG_S = 6 * 3600;
/** So lange stimmt, was Hus über eine Maschine weiß, dann liest es nach dem nächsten Lauf noch einmal nach. Behandelt es sie anders als die Regel, schon am nächsten Tag: Das war vielleicht ein Irrtum. */
const [WOCHE_S, TAEGLICH_S] = [6.5 * 86_400, 72_000];
/** Nach einem Neustart spielt Hus die letzten Minuten nach, dann steht eine genaue Uhrzeit meist gleich wieder da. */
const NACHSPIELEN = 8;

type Maschine = {
	name: string;
	strom: string;
	sorte: Sorte;
	/** Mit den Lücken darin (`NaN`). Die zählen nur für die Mitteilungen, gerechnet wird mit `bekannt()`. */
	punkte: Messpunkt[];
	/** Kennt Hus die letzten Stunden? Nach jedem Verbinden zuerst nicht: Was in der Lücke geschah, sähe aus wie Stillstand. */
	gelesen: boolean;
	/** `null`: noch nicht gelesen. */
	vorbilder: (Vorbild & { genau: Spanne })[] | null;
	gefragt: number;
	/** Was an ihr anders ist, aus demselben Verlauf. */
	eigen: Eigenart;
	/** Vielleicht ist noch etwas anders: beim nächsten Mal alles noch einmal lesen. */
	nochmal?: true;
	/** `null`: noch nicht gerechnet. */
	stand: Stand | null;
	steht: Anzeige | null;
	/** Bis zu welcher Minute `steht` gezählt hat. */
	minute?: number;
	fertig?: Geraet['fertig'];
};
const maschinen = new Map<string, Maschine>();
const bekannt = (punkte: Messpunkt[]) => punkte.filter(([, w]) => Number.isFinite(w));

/** In welcher Einheit ein Sensor misst, sagt server/haus.ts. */
let einheit: (entity: string) => string | undefined = () => undefined;
/** Womit man malnimmt, damit Watt herauskommen. Sagt er keine, sind es Watt: Jemand hat ihn dafür eingetragen. In einer fremden kennt Hus den Wert nicht. */
const je = (entity: string): number => ((e) => (e === undefined ? 1 : (in_watt(e) ?? NaN)))(einheit(entity));
const in_w = (entity: string, punkte: Messpunkt[]): Messpunkt[] => ((n) => (n === 1 ? punkte : punkte.map(([t, w]) => [t, w * n])))(je(entity));

/** Woran Hus sieht, ob sie läuft. `null`: Das sagt nur die Entity in Home Assistant. */
export const strom_von = (d: Def): { entity: string; sorte: Sorte } | null => (d.art === 'maschine' && d.begleiter?.leistung && hat_regel(d.symbol) ? { entity: d.begleiter.leistung, sorte: d.symbol } : null);

/** Und wann sie lief, aus dem Verlauf ihres Stroms, als käme es von ihr selbst. Ohne Messwerte weiß es niemand. */
export function verlauf_aus_strom({ entity, sorte }: { entity: string; sorte: Sorte }, zeilen: { s: string; lu: number }[], bis: number): { s: string; lu: number }[] | null {
	const punkte = bekannt(in_w(entity, zeilen.map((z): Messpunkt => [z.lu, z.s ? Number(z.s) : NaN])));
	const m = [...maschinen.values()].find((m) => m.strom === entity && m.sorte === sorte);
	return punkte.length ? an_und_aus(punkte, sorte, punkte[0][0], bis, m?.vorbilder ?? [], m?.eigen) : null;
}

/** Sagt der Strom, ob sie läuft, oder doch nur die Entity in Home Assistant? */
export const aus_dem_strom = (id: string, z: HaZustand | undefined): boolean => !!maschinen.get(id)?.stand && !schweigt(z);

export function ergaenzen(g: Geraet, z: HaZustand | undefined, ende?: HaZustand): Geraet {
	const m = maschinen.get(g.id);
	if (!m?.stand || schweigt(z)) return g;
	const { fertig_um: direkt, ...basis } = g;
	if (!m.stand.laeuft) return { ...basis, weg: false, an: false, seit: m.stand.seit ?? g.seit, ...(m.fertig && { fertig: m.fertig }) };
	const { seit } = m.stand;
	const bis = (ende ? maschinenende(seit, ende.state) : direkt) ?? m.steht?.bis;
	return { ...basis, weg: false, an: true, seit, ...(bis != null ? { fertig_um: bis } : m.steht?.etwa ? { fertig_etwa: m.steht.etwa } : {}) };
}

/** Die Steckdose hat etwas gemeldet, oder dass sie nichts mehr weiß. */
export function gemessen(entity: string, z: HaZustand | undefined): void {
	if (!z) return;
	const watt = z.state ? Number(z.state) * je(entity) : NaN;
	for (const m of maschinen.values()) {
		const [wann, zuletzt] = m.punkte.at(-1) ?? [0, NaN];
		if (m.strom === entity && (z.seit > wann || (z.seit === wann && !Object.is(watt, zuletzt)))) m.punkte.push([z.seit, watt]);
	}
}

/** Weiß Hus nicht, wann Home Assistant ausging, nimmt es so viele Sekunden vor dem Start an. */
const AUSFALL_S = 900;
/**
 * Stand Home Assistant still, fehlen in seinem Verlauf die Minuten bis zum Start, und der letzte Wert davor sähe aus, als hätte er so lange
 * gegolten. Mitten in einer Pause der Trommel käme dann „fertig“.
 */
function mit_ausfall(punkte: Messpunkt[], start: number, weg_seit: number): Messpunkt[] {
	const i = punkte.findLastIndex(([t]) => t < start);
	if (i < 0) return punkte;
	const ab = Math.max(punkte[i][0] + 1, weg_seit && weg_seit < start ? weg_seit : start - AUSFALL_S);
	return ab < start ? punkte.toSpliced(i + 1, 0, [ab, NaN]) : punkte;
}

/** Alle Messwerte aus VictoriaMetrics, nicht gemittelt. Dort heißt eine Reihe nach ihrer Einheit. Es schickt sie manchmal in Stücken. */
async function aus_vm(entity: string, von: number, bis: number): Promise<Messpunkt[]> {
	const p = new URLSearchParams({ 'match[]': `{__name__="${einheit(entity) ?? 'W'}_value",entity_id="${entity.slice(entity.indexOf('.') + 1)}"}`, start: String(von), end: String(bis) });
	const { url, kopf } = mit_zugang(`${VM_URL}/api/v1/export?${p}`);
	const a = await fetch(url, { headers: kopf, signal: AbortSignal.timeout(30_000) });
	if (!a.ok) throw new Error(`${a.status} von VictoriaMetrics`);
	const l = new Map<number, number>();
	for (const zeile of (await a.text()).split('\n')) {
		if (!zeile.trim()) continue;
		const { timestamps, values } = JSON.parse(zeile) as { timestamps: number[]; values: (number | null)[] };
		timestamps.forEach((t, i) => typeof values[i] === 'number' && l.set(t / 1000, values[i]));
	}
	return [...l].sort((a, b) => a[0] - b[0]);
}

const lernen = (m: Maschine, punkte: Messpunkt[], von: number, bis: number): void => {
	const werte = minuten(punkte, von, bis, m.sorte, m.eigen);
	// Was sie beim Trocknen zieht und was, wenn sie fertig ist, sagen die Vorbilder. Beim ersten Mal geht Hus deshalb zweimal durch.
	const kennt = m.vorbilder ?? durchgaenge(werte, m.sorte, [], m.eigen).map(vorbild);
	const da = (m.vorbilder ??= []);
	const neu = durchgaenge(werte, m.sorte, kennt, m.eigen).filter((d) => !da.some((v) => Math.abs(v.von - d.von) < 600));
	const genau = auf_die_sekunde(punkte, regel(m.sorte, m.eigen).ab, neu.map((d) => ({ von: d.von, bis: d.von + d.dauer * 60 })));
	da.push(...neu.map((d, i) => ({ ...vorbild(d), genau: genau[i] })));
	da.sort((a, b) => a.von - b.von);
	da.splice(0, Math.max(0, da.length - HOECHSTENS));
};

async function vorbilder_holen(l: Leitung, m: Maschine, jetzt: number): Promise<void> {
	m.gefragt = jetzt;
	m.nochmal = undefined;
	const punkte = bekannt(in_w(m.strom, VM_URL ? await aus_vm(m.strom, jetzt - TAGE_S, jetzt) : ((await messwerte(l, [m.strom], jetzt - 10 * 86_400, jetzt)).get(m.strom) ?? [])));
	if (!punkte.length) return;
	const eigen = eigenart(punkte, jetzt, m.sorte, m.eigen);
	// Was bis eben als Durchgang galt, war sonst keiner.
	if (!etwa_dasselbe(eigen, m.eigen)) [m.eigen, m.vorbilder] = [eigen, null];
	const anders = JSON.stringify(m.eigen);
	lernen(m, punkte, punkte[0][0], jetzt);
	m.steht = null;
	console.log(`Hus: ${m.name}: ${m.vorbilder!.length} frühere Durchgänge als Vorbild.${anders === '{}' ? '' : ` Anders als üblich: ${anders}.`}`);
}

/** Nach jedem Aufbau: Welche Maschinen gibt es? Was sie in den letzten Stunden taten, liest Hus danach neu. */
export function maschinen_einrichten(defs: Def[], einheit_von: typeof einheit = () => undefined): void {
	einheit = einheit_von;
	const gibt = new Map(defs.flatMap((d) => ((s) => (s ? [[d.id, { name: d.name, strom: s.entity, sorte: s.sorte }] as const] : []))(strom_von(d))));
	for (const [id, m] of maschinen) if (gibt.get(id)?.strom !== m.strom || gibt.get(id)?.sorte !== m.sorte) maschinen.delete(id);
	for (const [id, x] of gibt) maschinen.set(id, { punkte: [], vorbilder: null, gefragt: 0, eigen: {}, stand: null, steht: null, ...maschinen.get(id), ...x, gelesen: false });
}

/** Die letzten Stunden, wo sie fehlen. `start`: wann Home Assistant zuletzt startete, `weg_seit`: seit wann es davor nicht mehr antwortete, 0, wenn Hus es nicht weiß. */
export async function maschinen_lesen(l: Leitung, jetzt: number, start = 0, weg_seit = 0): Promise<void> {
	const alle = [...maschinen.values()].filter((m) => !m.gelesen);
	if (!alle.length) return;
	const frueher = await messwerte(l, alle.map((m) => m.strom), jetzt - RUECKBLICK_S, jetzt, true).catch((e) => {
		// Dann gilt solange, was Home Assistant sagt.
		for (const m of alle) m.stand = null;
		throw e;
	});
	for (const m of alle) {
		const da = in_w(m.strom, frueher.get(m.strom) ?? []);
		const ende = da.at(-1)?.[0] ?? 0;
		// Was sich währenddessen meldete, ist jünger.
		m.punkte = mit_ausfall([...da, ...m.punkte.filter(([t]) => t > ende)], start, weg_seit);
		m.gelesen = true;
	}
}

/** Fehlen die Vorbilder noch, fragt Hus danach. Eins nach dem anderen, es sind viele Zahlen. Zurück kommt, ob es neue gibt. */
export async function vorbilder_lesen(l: Leitung, jetzt: number): Promise<boolean> {
	const fehlen = [...maschinen.values()].filter((m) => (!m.vorbilder || m.nochmal) && jetzt - m.gefragt >= NOCHMAL_S);
	for (const m of fehlen) await vorbilder_holen(l, m, jetzt).catch((e) => console.warn(`Hus: Frühere Durchgänge (${m.name}) nicht gelesen:`, grund(e)));
	return fehlen.some((m) => m.vorbilder);
}

/** Was der Strom gerade sagt, für die Mitteilungen (fertig.ts): welche zu Ende ging und welche läuft. */
export const zu_ende = (jetzt: number) =>
	[...maschinen].flatMap(([id, { stand: s, punkte }]) => {
		const ende = s && !s.laeuft && s.ende ? nach_luecke(s.ende, punkte, jetzt) : null;
		return ende ? [{ id, ende }] : [];
	});
export const laeuft_gerade = (id: string): boolean => !!maschinen.get(id)?.stand?.laeuft;
const fremd = (m: Maschine | undefined) => !vertraut((m?.vorbilder ?? []).map((v) => v.genau));
/** So viele Sekunden muss das Ende her sein, bevor sie sich meldet. */
export const wartezeit = (id: string): number => (fremd(maschinen.get(id)) ? NEULING_S : 0);

/** Was davon jemand sieht. Die Schätzung dahinter wandert jede Minute ein wenig. */
const zu_sehen = ({ stand: s, steht, fertig }: Maschine) => (s?.laeuft ? `${s.seit} ${steht?.bis} ${steht?.etwa}` : `${s?.laeuft} ${fertig?.erkannt}`);

/** Was sie um `bis` macht, aus ihrem Strom ab `ab`. Ob davor eine Lücke war, zählt hier nicht: Nach einem Neustart von Home Assistant schweigt eine stille Maschine, bis sie wieder anfängt. */
const stand_bis = (m: Maschine, ab: number, bis: number): Stand => stand(minuten(bekannt(m.punkte), ab, bis, m.sorte, m.eigen), m.sorte, m.vorbilder ?? [], m.eigen);
/** Wann Hus sah, dass sie fertig wurde. 0: gar nicht, oder es vermutet es nur. */
const gesehen = (s: Stand | null): number => (s && !s.laeuft && s.ende?.gesehen ? s.ende.um : 0);

const angesagt = (a: Anzeige | null): string => (a?.bis ? uhrzeit(new Date(a.bis * 1000)) : a?.etwa ? `ca. ${uhrzeit(new Date(a.etwa * 1000))}` : 'nichts');

/** Jede Minute und nach jedem Neueinlesen. Zurück kommt, bei wem sich etwas geändert hat. */
export function rechnen(jetzt: number): string[] {
	const anders: string[] = [];
	const minute = Math.floor(jetzt / 60);
	for (const [id, m] of maschinen) {
		const ab = jetzt - RUECKBLICK_S;
		const alt = m.punkte.findLastIndex(([t]) => t <= ab);
		if (alt > 0) m.punkte.splice(0, alt);
		const punkte = bekannt(m.punkte);
		if (!m.gelesen || !punkte.length) continue;
		const [vorher, davor] = [zu_sehen(m), m.stand];
		const neu = stand_bis(m, ab, jetzt);
		// Was vor den zehn Stunden war, weiß Hus noch von vorhin.
		if (!neu.laeuft && davor && !davor.laeuft) neu.seit ??= davor.seit;
		const endete = davor?.laeuft && (!neu.laeuft || neu.seit > davor.seit + NAECHSTE_LADUNG);
		// Pumpt sie später ab, als die Vorbilder sagen, galt sie da schon als fertig. Gerade daraus muss Hus lernen.
		const erst_jetzt = gesehen(neu) && gesehen(neu) !== gesehen(davor);
		// Nur ein beobachteter Schluss zählt für die Wand. Beim Einlesen alter Läufe beginnt die Anzeige nicht von vorn.
		if (neu.laeuft || !neu.ende?.gesehen) m.fertig = undefined;
		else if (erst_jetzt && davor) {
			const ende = nach_luecke(neu.ende, m.punkte, jetzt);
			const start = davor.laeuft ? davor.seit : davor.ende?.von;
			m.fertig = ende?.gesehen && start === ende.von ? { von: start, erkannt: jetzt } : undefined;
		}
		if (m.vorbilder && (endete || erst_jetzt)) {
			lernen(m, punkte, ab, jetzt);
			// Kennt Hus sie noch kaum, ist auch nicht heraus, was an ihr anders ist. Bei zwei Programmen im Wechsel dauert es doppelt so lange.
			if (fremd(m) || m.vorbilder.length < 2 * ANZAHL || jetzt - m.gefragt > (Object.keys(m.eigen).length ? TAEGLICH_S : WOCHE_S)) m.nochmal = true;
		}
		// Einer, der nicht endet, zeigt es auch.
		if (m.vorbilder && fremd(m) && neu.laeuft && jetzt - neu.seit > ZU_LANG_S && jetzt - m.gefragt > 3600) m.nochmal = true;
		if (davor?.laeuft && endete) {
			// Im Log sieht man so mit der Zeit, wie gut die Uhrzeiten stimmen. Lief sie nur ein paar Minuten, bevor die Werte ausblieben, war es kein Durchgang.
			const werte = minuten(punkte, ab, jetzt, m.sorte, m.eigen);
			const war = neu.laeuft ? laeufe(werte, m.sorte, m.vorbilder ?? [], m.eigen).findLast((x) => x.fertig) : null;
			const um = neu.laeuft ? war && war.bis * 60 + werte.ab : (neu.seit ?? jetzt);
			if (um) console.log(`Hus: ${m.name} fertig um ${uhrzeit(new Date(um * 1000))} nach ${Math.round((um - davor.seit) / 60)} min, zuletzt angesagt: ${angesagt(m.steht)}.`);
			m.steht = null;
		} else if (erst_jetzt && davor && !davor.laeuft && davor.ende && !davor.ende.gesehen) console.log(`Hus: ${m.name} fertig erst um ${uhrzeit(new Date(gesehen(neu) * 1000))}, vermutet war ${uhrzeit(new Date(davor.ende.um * 1000))}.`);
		// `anzeige` zählt, wie viele Minuten sich die Vorbilder schon einig sind. Rechnet Hus in derselben noch einmal, zählt sie nicht doppelt.
		const gezaehlt = m.steht && m.minute === minute;
		// Waren die Vorbilder vielleicht nur halbe, stimmte auch die Uhrzeit nicht.
		const weiss = !fremd(m);
		if (!weiss) m.steht = null;
		else if (!m.steht) for (let i = NACHSPIELEN; i > 0; i--) m.steht = anzeige(m.steht, stand_bis(m, ab, jetzt - i * 60));
		m.stand = neu;
		if (weiss && !gezaehlt) m.steht = anzeige(m.steht, neu);
		m.minute = minute;
		if (zu_sehen(m) !== vorher) anders.push(id);
	}
	return anders;
}
