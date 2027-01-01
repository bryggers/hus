/**
 * Schalten: Ein Wunsch der Oberfläche oder eines Programms geht an Home Assistant.
 *
 * In dieser Reihenfolge: Gilt der Auftrag noch (`annehmen`)? Was wird daraus (`planen` in plan.ts)? Öffnet er etwas, kommt
 * Face ID dazwischen, und er steht unter „Zuletzt“, bevor er hinausgeht. Alles andere wird daneben aufgeschrieben. Unmittelbar
 * bevor er hinausgeht, zählt noch einmal alles, was inzwischen geschah (`ausfuehren`).
 */
import { SCHALTEN } from '$app/env/private';
import { tuer_offen } from '#lib/behang';
import type { Art, Haus } from '#lib/haus';
import { im_raum, lichter_an } from '#lib/haus';
import { betrifft, ist_fahrt, verfallen_text, type Grund, type Zettel } from '#lib/reihenfolge';
import { abgeschlossen, riegel_bleibt, tuer_unklar } from '#lib/riegel';
import { darf_oeffnen, darf_schalten, type Rolle } from '#lib/rollen';
import { bleibt_oben, fuer_lampen, fuer_viele, type Auftrag, type Unterwegs, type Werte, type Zurueck } from '#lib/vorab';
import { fahrten, reihenfolge } from './auftraege';
import { fragt_nach_face_id, knopf_fragt } from './ablaufschutz';
import { anzeige_auftrag, anzeige_lesen } from './anzeigen';
import type { Ablauf, Benutzer } from './db/schema';
import type { Ende, Wunsch } from './fahrten';
import { EingabeFehler } from './fehler';
import { HaFehler } from './ha/leitung';
import { abgelesen, ablauf_ausloesen, ablauf_von, antriebe, bald_neu_einlesen, bewegt_von, drehen, dreht_nur, fern_von, gibt_einlass, haus, licht_einloesen, licht_merken, licht_worum, meldet_sich, nachzuholen, name_von, noetig, type Antrieb } from './haus';
import { serverzeit } from './live';
import { einzeilig, grund, platte_voll } from './log';
import { geschaltet } from './metriken';
import { freigabe_pruefen, type Beweis } from './passkey';
import { code_fehlt, domain, liste, nein, NUR_ZEIGEN, planen, zuletzt_an, type Ruf, type Vorhaben } from './plan';
import { person, protokoll_beginnen, type Was, type Wer } from './protokoll';

const NUR_IN_HUS = 'Das geht nur in Hus selbst, mit Passkey.';

/* ---------- Gilt er noch? ---------- */

/** Er geht nicht hinaus, jetzt nicht und auch nicht später. */
export class Verfallen extends EingabeFehler {
	constructor(
		readonly verfallen: Grund,
		name = '',
		text = verfallen_text(verfallen, name)
	) {
		super(text, 409);
	}
}
/** Die Oberfläche schickt immer einen Zettel mit. Fehlt er, oder riet sie die Uhrzeit nur, ist sie von vor einem Update, und wie alt ihr Auftrag ist, weiß niemand. */
const ZU_ALTE_SEITE = 'Diese Seite ist älter als Hus. Bitte neu laden, dann geht es wieder.';

/** Die einzelnen Antriebe dahinter zählen mit: Wer die Gruppe anhält, meint jeden, und wer einen anhält, auch die Gruppe. */
const mit_antrieben = (id: string) => [id, ...(domain(id) === 'cover' ? antriebe(id).map((x) => x.id) : [])];

type Annahme = { rolle: Rolle; wer: string; zettel: Zettel | null; name?: string; /** Welche Lampen „Rückgängig“ zurückholt, sonst zählte der ganze Raum. */ worum?: string[] };
/**
 * Ein Auftrag kommt an. `noch` steht im letzten Moment vor Home Assistant: Beim Aufschreiben und bei Face ID vergeht
 * Zeit, und ein „Stopp“ kann inzwischen durch sein.
 */
function annehmen(h: Haus, a: Auftrag, { rolle, wer, zettel, worum, name = h.geraete[a.id]?.lang ?? h.raeume.find((r) => a.id === `raum:${r.id}`)?.name ?? (fuer_lampen(a) ? a.id.slice(a.id.indexOf('/') + 1) : undefined) }: Annahme) {
	// Wer es nicht bedienen darf, hält damit auch keinen anderen auf.
	const art = fuer_viele(a) ? 'rollladen' : Object.hasOwn(h.geraete, a.id) ? h.geraete[a.id].art : null;
	const stopp = a.was === 'stopp' && !!art && darf_schalten(rolle, art, h.nur_zeigen);
	const skript = ['scene', 'script'].includes(domain(a.id));
	const da = reihenfolge.annehmen(wer, zettel, (worum ?? betrifft(h, a)).flatMap(mit_antrieben), serverzeit(), {
		stopp,
		fahrt: skript || ist_fahrt(h, a),
		...(a.was === 'neigung' ? { daneben: (id: string) => !dreht_nur(id) } : {}),
		...(skript ? { bewegt: bewegt_von(a.id) } : {})
	});
	const verfallen = (grund: Grund): never => {
		if (grund !== 'ueberholt' && grund !== 'doppelt') console.warn(`Hus: ${einzeilig(`${a.id} ${a.was}`)} ging nicht mehr hinaus: ${verfallen_text(grund)}`);
		if (stopp && grund !== 'doppelt') throw new Verfallen(grund, name, `${name ?? 'Es'} wurde nicht angehalten, dafür gilt schon etwas Neueres.`);
		const wen = grund === 'gestoppt' ? da.angehalten() : null;
		throw new Verfallen(grund, name, wen ? `${name ?? a.id} startet nicht: ${name_von(wen)} wurde gerade angehalten.` : undefined);
	};
	const gelten = () => {
		const grund = da.grund(serverzeit());
		if (grund) verfallen(grund);
	};
	gelten();
	return {
		von: da.von,
		/** Kam er von einer Seite? Ein Programm hat keinen Zettel. */
		seite: !!zettel,
		ueberholt: da.ueberholt,
		noch(rufe: Ruf[]): Ruf[] {
			gelten();
			const [ueberholt, gestoppt] = [da.ueberholt, da.gestoppt].map((f) => (id: string) => mit_antrieben(id).some(f));
			const bleibt = rufe.flatMap((r) => {
				const ziel = (r.domain === 'cover' || r.service === 'valve_open') && !stopp ? r.ziel.filter((id) => !gestoppt(id) && !ueberholt(id)) : r.ziel;
				return ziel.length || !r.ziel.length ? [{ ...r, ziel }] : [];
			});
			if (rufe.length && !bleibt.length) verfallen(rufe.some((r) => r.ziel.some(gestoppt)) ? 'gestoppt' : 'ueberholt');
			da.hinaus(serverzeit());
			return bleibt;
		}
	};
}
type Lauf = ReturnType<typeof annehmen>;

/* ---------- Hinaus ---------- */

/** „Stopp“ an einem Antrieb. Dreht er nur Lamellen, heißt es dort anders. */
const HAELT_AN = ['stop_cover', 'stop_cover_tilt'];
/** Damit kommt niemand hinein. */
const SCHLIESST = new Set(['close_cover', 'lock', ...HAELT_AN]);
/** Wohin ein Antrieb damit fährt. „Stopp“ und was nichts bewegt: `null`. */
function wohin({ service, daten, neigung }: Ruf): Wunsch | null {
	if (neigung !== undefined) return neigung >= 100 ? 'auf' : neigung <= 0 ? 'zu' : neigung;
	if (service === 'set_cover_position') return Number(daten?.position);
	return service === 'open_cover' || service === 'unlock' || service === 'open' ? 'auf' : service === 'close_cover' || service === 'lock' ? 'zu' : null;
}

/** Ein Antrieb, der jetzt losfährt oder anhält. `meldet`: Er sagt noch, wie es ausging, und dann steht es in `ausgang`. `nach`, `los` und `antwort`: siehe fahrten.ts. `schon`: Jemand anders schickte ihn eben los, und er hat sich dazu noch nicht gemeldet, obwohl er es sonst tut. */
type Dabei = { id: string; meldet: boolean; nach: number | null; los?: Promise<boolean>; ausgang: Promise<Ende | 'weiter'>; antwort?: Promise<unknown> | null; schon?: boolean };
/** Was hinausging. `nichts`: gar nichts, nur ein „Stopp“, das eben schon jemand gab, oder ein „Zu“ oder „Auf“, das sich am Tor schon erledigt hat. */
type Hinaus = { nichts: boolean; antriebe: Dabei[] };

/**
 * Unmittelbar davor zählt, was die Geräte jetzt melden, nicht der Stand vom Planen: Beim Aufschreiben und bei Face ID vergeht Zeit.
 *
 * Ging die Tür auf, bleibt der Riegel drin, und vor ihr fährt kein Rollladen herunter. Fiel ein Tor zu, bekommt es weder „Zu“
 * noch „Stopp“: Manches kennt nur einen Impuls und führe damit auf. Aus demselben Grund geht „Stopp“ nur an einen Antrieb,
 * der fahren könnte, und fährt ein Tor schon dorthin, steht dort oder wurde eben erst geschickt, geht dafür nichts mehr hinaus
 * (`schon`): Der Impuls hielte es an oder führe es zurück. Wer nach dem Aufwachen auf „Schließen“ tippt, sieht vielleicht nur noch
 * nicht, dass es das tut, und während einer auf Face ID wartet, hat es vielleicht schon jemand anders geöffnet.
 *
 * „Stopp“ steht auf einer Seite auch, während ihr „Schließen“ noch im Netz hängt, und dann fährt nichts. Ein Programm weiß
 * vielleicht mehr als Hus, ihm hält es nur entgegen, was ganz sicher steht. An ein Tor, das sich nicht zurückmeldet, geht es nur, wenn Hus
 * es eben losschickte: Sonst öffnete ein Impuls es vielleicht, ohne dass jemand zugestimmt hat.
 */
function letzter_blick(rufe: Ruf[], seite: boolean): { rufe: Ruf[]; schon: Dabei[] } {
	const um = serverzeit();
	const schon: Dabei[] = [];
	const unten: string[] = [];
	const ruht_wohl: string[] = [];
	const bleiben = rufe.flatMap((r) => {
		if (r.service === 'lock') {
			const grund = r.ziel.map((id) => abgelesen(id)).map((g) => g && riegel_bleibt(g)).find(Boolean);
			if (grund) nein(grund);
		}
		const hin = wohin(r);
		// Dass es um ein Tor geht, sagt der Auftrag. Kam eben erst eins in eine Gruppe aus Rollläden, sagt es das selbst.
		const tor = r.domain === 'cover' && (r.tor || r.ziel.some(gibt_einlass));
		// Lamellen sperren niemanden aus, auch vor einer offenen Tür nicht.
		if (r.domain !== 'cover' || r.neigung !== undefined || (hin === 'auf' && !tor)) return [r];
		let ziel = r.ziel;
		if (tor) {
			// Auch zwischen dem Bestätigen und dem Senden kann jemand das Tor am Handsender schließen.
			const l = ziel.flatMap(antriebe).filter((x) => {
				if (hin === 'zu') {
					const g = abgelesen(x.id);
					if (g?.tuer && g.stand === 'zu' && !g.faehrt) return false;
				}
				return x.stand === 'offen' || x.stand === 'unklar' || (hin === 'auf' && x.stand === 'zu');
			}).map((x) => x.id);
			const dort = l.flatMap((id) => {
				const f = hin === 'auf' || hin === 'zu' ? fahrten.erledigt(id, hin, um) : null;
				// Kennt es nur „offen“ und „zu“, sagt sein Schweigen nichts: Es fährt vielleicht noch.
				const meldet = fahrten.meldet(id);
				return f ? [{ id, meldet, nach: f.nach, los: f.los, ausgang: f.ausgang, antwort: f.antwort, schon: meldet && 'antwort' in f }] : [];
			});
			schon.push(...dort);
			// Beim Öffnen weiß die Gruppe, welcher Flügel zuerst geht. Fiel sie aus, geht es an jeden für sich.
			if (hin === 'auf' && !dort.length && ziel.every(meldet_sich)) return [r];
			ziel = l.filter((id) => !dort.some((x) => x.id === id));
		}
		if (hin === null)
			ziel = ziel.filter((id) => {
				if (!antriebe(id).some((x) => x.stand === 'unklar')) return seite ? fahrten.vielleicht(id, um) : !fahrten.steht(id, um);
				// Ob ein Funkmotor am Rollladen fährt, weiß niemand. An einem Tor hieße ein zweites Signal vielleicht „auf“.
				if (!tor || fahrten.unterwegs(id, um)) return true;
				ruht_wohl.push(name_von(id));
				return false;
			});
		else if (!tor)
			ziel = ziel.filter((id) => {
				const g = abgelesen(id);
				// So hoch schickte ihn eben jemand. Vielleicht ist er schon da und sagt es nur noch nicht.
				const pos = g && Math.max(g.pos ?? 100, ...antriebe(id).map((x) => fahrten.geht_auf(x.id, um) ?? 0));
				if (!g || bleibt_oben({ ...g, pos }, hin === 'zu' ? 0 : Number(hin)) !== 'offen') return true;
				unten.push(tuer_offen(g));
				return false;
			});
		return ziel.length ? [{ ...r, ziel }] : [];
	});
	if (unten.length && !bleiben.length) nein(unten[0]);
	if (ruht_wohl.length && !bleiben.length) nein(`Ob ${liste(ruht_wohl)} ${ruht_wohl.length > 1 ? 'fahren' : 'fährt'}, weiß Hus nicht, und mit „Stopp“ ${ruht_wohl.length > 1 ? 'führen sie' : 'führe es'} vielleicht los. Es ging nichts hinaus.`);
	return { rufe: bleiben, schon };
}

/** Der Auftrag ging hinaus, aber niemand bestätigt, dass er ausgeführt ist. */
class Ungewiss extends EingabeFehler {
	readonly ungewiss = true;
	constructor(
		text: string,
		readonly hinaus: Hinaus
	) {
		super(text, 502);
	}
}

const oeffnet_ventil = (szene: string) => {
	const l = bewegt_von(szene);
	return Array.isArray(l) && l.some((id) => domain(id) === 'valve');
};

/** Hier geht alles hinaus. `freigegeben`: Face ID war dabei. `lauf`: was davon jetzt noch gilt. */
export async function ausfuehren(rufe: Ruf[], art: Art, freigegeben: boolean, lauf?: Lauf): Promise<Hinaus> {
	const l = noetig();
	// Seit dem Planen könnte ein Tor in die Gruppe oder Szene gekommen sein, und beim Aufschreiben vergeht Zeit.
	// Schließen darf ohne, außer dort, wo es vielleicht öffnet.
	const oeffnet = (r: Ruf, id: string) => (!SCHLIESST.has(r.service) || (!HAELT_AN.includes(r.service) && antriebe(id).some((x) => x.stand === 'unklar'))) && gibt_einlass(id);
	if (!freigegeben && rufe.some((r) => r.ziel.some((id) => oeffnet(r, id)))) {
		bald_neu_einlesen();
		throw new EingabeFehler('Dazu gehört inzwischen ein Schloss oder Tor. Versuch es gleich noch einmal, dann geht es mit Passkey.', 409);
	}
	// Eine Szene öffnet ein Ventil ohne Dauer, und niemand schließt es wieder.
	if (rufe.some((r) => r.domain === 'scene' && r.ziel.some(oeffnet_ventil))) throw new EingabeFehler('Zu dieser Szene gehört ein Ventil. Hus startet sie nicht, denn es bliebe offen.', 409);
	// Ab hier vergeht keine Zeit mehr, bis es bei Home Assistant ist.
	const blick = letzter_blick(lauf?.noch(rufe) ?? rufe, !!lauf?.seite);
	rufe = blick.rufe;
	const hinaus: Hinaus = { nichts: true, antriebe: blick.schon };
	const beginn = performance.now();
	const eigene = rufe.map((r) => {
		const rufen = () => l.rufen(r.domain, r.service, r.daten, r.ziel.length ? r.ziel : undefined);
		if (r.domain === 'light') for (const id of r.ziel) r.service === 'turn_on' ? angemacht.set(id, serverzeit()) : angemacht.delete(id);
		if (HAELT_AN.includes(r.service)) {
			const { antwort, neu, ...dabei } = fahrten.anhalten(r.ziel[0], serverzeit, rufen, lauf?.von);
			hinaus.antriebe.push({ id: r.ziel[0], ...dabei });
			if (neu) hinaus.nichts = false;
			return antwort;
		}
		hinaus.nichts = false;
		const hin = wohin(r);
		if (hin === null) return rufen();
		// Drehen sich nur die Lamellen an einem Behang, fährt er nicht, auch wenn er das vielleicht meldet.
		const alle = r.ziel.flatMap(antriebe);
		const dreht = (x: Antrieb) => r.neigung !== undefined && !x.nur_lamellen;
		for (const { id } of alle.filter(dreht)) fahrten.stellt_lamellen(id, serverzeit());
		const los = alle.filter((x) => !dreht(x)).map(({ id }) => ({ id, fahrt: fahrten.losgeschickt(id, hin, serverzeit()) }));
		hinaus.antriebe.push(...los.map(({ id, fahrt: { nach, los, ausgang } }) => ({ id, meldet: fahrten.meldet(id), nach, los, ausgang })));
		const antwort = rufen().catch((e: unknown) => {
			for (const { id, fahrt } of los) {
				fahrt.gescheitert = true;
				if (!(e instanceof HaFehler && e.ungewiss)) fahrten.doch_nicht(id, fahrt);
			}
			throw e;
		});
		for (const { fahrt } of los) fahrt.antwort = antwort;
		return antwort;
	});
	// Ist einer schon unterwegs, und Home Assistant hat noch nicht geantwortet, gilt dessen Antwort auch hier: Sonst hieße es „ja“, und danach scheitert er.
	const [antworten, andere] = await Promise.all([Promise.allSettled(eigene), Promise.allSettled(blick.schon.map((x) => x.antwort))]);
	const fehler = antworten.flatMap((x, i) => (x.status === 'rejected' ? [{ ruf: rufe[i], grund: x.reason as unknown }] : []));
	if (rufe.length) geschaltet(art, !fehler.length, (performance.now() - beginn) / 1000);
	const gruende = [...fehler.map((x) => x.grund), ...andere.flatMap((x) => (x.status === 'rejected' ? [x.reason as unknown] : []))];
	if (!gruende.length) return hinaus;
	if (fehler.length) console.error(`Hus: ${fehler.map(({ ruf: x, grund }) => `${x.domain}.${x.service} ${x.ziel.join(', ')}: ${grund_von(grund)}`).join('; ')}`);
	// Hält einer von zweien nicht an, steht da, welcher.
	if (HAELT_AN.includes(rufe[0]?.service)) throw new Ungewiss(`„Stopp“ kam bei ${liste(fehler.map((x) => name_von(x.ruf.ziel[0])))} nicht an. Sieh nach, ob es noch fährt.`, hinaus);
	const offen = gruende.find((x): x is HaFehler => x instanceof HaFehler && x.ungewiss);
	// Der eigene Ruf ging durch, nur der eines anderen an das zweite Tor scheiterte: Dann fährt vielleicht eins.
	if (offen || (rufe.length && !fehler.length)) throw new Ungewiss(`Home Assistant ${offen?.ohne_antwort ? 'hat nicht mehr geantwortet' : 'meldet einen Fehler'}. Sieh nach, ob es trotzdem geklappt hat.`, hinaus);
	// Das sieht Hus vorher, außer jemand hat den Code dort eben erst herausgenommen oder falsch eingetragen.
	if (gruende.some((x) => x instanceof HaFehler && x.anlass === 'add_default_code')) nein(code_fehlt(name_von(rufe[0].ziel[0])));
	throw new EingabeFehler('Home Assistant hat das nicht angenommen.', 502);
}
const grund_von = (e: unknown) => einzeilig(grund(e));

/* ---------- Aufschreiben ---------- */

/**
 * Unter „Zuletzt“ steht erst, was jemand wollte. Was daraus wurde, sagt das Gerät selbst: „geschlossen“, wenn es unten ist,
 * „geöffnet“, sobald es aufgeht, „angehalten“, wenn es unterwegs stehen blieb. `stimmt`: Sagt das auch das ganze Gerät? Ein
 * zweites Tor in der Gruppe fährt vielleicht gerade wieder auf, und am Schloss steht die Tür offen. `null`: Das weiß gerade niemand.
 */
type Aufschrieb = Was & { stimmt?: () => boolean | null };
type Eintrag = Awaited<ReturnType<typeof protokoll_beginnen>>;

/** Was öffnet: zuerst aufschreiben, dann tun. Reißt die Leitung dazwischen ab, steht es trotzdem da, und lässt es sich nicht aufschreiben, bleibt es zu. */
async function aufschreiben_und_tun(wer: Wer, was: Aufschrieb, tun: () => Promise<Hinaus>): Promise<Hinaus> {
	const p = await protokoll_beginnen(wer, was).catch((e: unknown) => {
		nur_melden(was)(e);
		const folge = was.art === 'geoeffnet' || was.art === 'aufgeschlossen' ? 'bleibt zu' : was.art === 'ablauf' ? 'startet nicht' : 'bleibt aus';
		throw new EingabeFehler(`${was.geraet?.name} ${folge}: Hus kann es gerade nicht aufschreiben, ${platte_voll(e) ? 'die Festplatte ist voll' : 'die Datenbank nimmt nichts an'}.`, 503);
	});
	return nachtragen(p, was, tun);
}
/**
 * Alles andere geht zuerst hinaus und wird daneben aufgeschrieben: Auch auf einer vollen Platte muss sich das Haus zuschließen lassen.
 * Die Antwort wartet noch einen Augenblick darauf, denn die Seite liest „Zuletzt“ gleich danach. „Stopp“ wartet gar nicht.
 */
async function tun_und_aufschreiben(wer: Wer, was: Aufschrieb, tun: () => Promise<Hinaus>): Promise<Hinaus> {
	const hinaus = tun();
	const geschrieben = protokoll_beginnen(wer, was).then((p) => nachtragen(p, was, () => hinaus)).catch(nur_melden(was));
	if (was.art !== 'angehalten') await hinaus.catch(() => undefined).then(() => Promise.race([geschrieben, sekunde()]));
	return hinaus;
}
/** Dass die Datenbank etwas nicht nahm, hält niemanden auf. Woran der Auftrag selbst scheiterte, erfährt, wer ihn gab. */
const nur_melden = (was: Aufschrieb) => (e: unknown) => void (e instanceof EingabeFehler || console.error(`Hus: „${was.text}“ nicht aufgeschrieben: ${grund_von(e)}`));

async function nachtragen(p: Eintrag, was: Aufschrieb, tun: () => Promise<Hinaus>): Promise<Hinaus> {
	// Es ging schon hinaus: Lässt sich das nicht nachtragen, ist es trotzdem geschehen.
	const eintragen = (geschrieben: Promise<void>) => geschrieben.catch(nur_melden(was));
	try {
		const hinaus = await tun();
		// Fiel das Tor inzwischen von selbst zu, war es nicht dieser Tipp.
		if (hinaus.nichts) await eintragen(p.abgelehnt());
		else {
			await eintragen(p.angenommen());
			void eintragen(wie_es_ausging(p, was, hinaus));
		}
		return hinaus;
	} catch (e) {
		// Hängte er sich nur an einen, der schon unterwegs war, steht es bei dem.
		if (e instanceof Ungewiss && !e.hinaus.nichts) {
			await eintragen(p.ungewiss());
			void eintragen(wie_es_ausging(p, was, e.hinaus));
		} else await eintragen(p.abgelehnt());
		throw e;
	}
}
/** So lange wartet Hus darauf, dass etwas nach „Stopp“ steht, und auf alles andere: Meldet ein Tor, dass es noch schließt, darf es dauern. */
const FRIST_MS = { stopp: 75_000, sonst: 600_000 };
const sekunde = () => new Promise<null>((f) => setTimeout(f, 1000, null).unref?.());
/** So muss es bei jedem Antrieb ausgehen. */
const ZIEL: Partial<Record<Was['art'], Ende>> = { geschlossen: 'zu', abgeschlossen: 'zu', aufgeschlossen: 'oben', angehalten: 'halt' };
async function wie_es_ausging(p: Eintrag, was: Aufschrieb, { antriebe: l }: Hinaus) {
	if (!was.bis_dahin || !l.length) return;
	const bis = serverzeit() + (was.art === 'angehalten' ? FRIST_MS.stopp : FRIST_MS.sonst);
	/** `null`: Bis zur Frist sagte es niemand. */
	const abwarten = async <T>(worauf: Promise<T> | (() => T | null)): Promise<T | null> => {
		for (;;) {
			const da = typeof worauf === 'function' ? worauf() : await Promise.race([worauf, sekunde()]);
			if (da !== null || serverzeit() > bis) return da;
			if (typeof worauf === 'function') await sekunde();
			// Rührt sich einer gar nicht, fällt das nur auf, wenn jemand nachsieht.
			for (const { id } of l) fahrten.vielleicht(id, serverzeit());
		}
	};
	const niemand = () => p.nachtrag(`${was.bis_dahin}, nicht bestätigt`);
	/** Offen ist ein Tor schon, sobald es aufgeht. Alles andere entscheidet sich, wenn es wieder steht. */
	const los = was.art === 'geoeffnet' ? await abwarten(Promise.all(l.map((x) => x.los))) : [];
	if (los?.length && los.every(Boolean)) return p.fertig();
	const ausgaenge = los && (await abwarten(Promise.all(l.filter((_, i) => !los[i]).map((x) => x.ausgang))));
	if (!ausgaenge || ausgaenge.includes('stumm')) return niemand();
	if (ausgaenge.every((x) => x === ZIEL[was.art])) {
		// Meldet sich gerade einer nicht, stimmt es vielleicht, sobald er wieder da ist.
		const ja = was.stimmt ? await abwarten(was.stimmt) : true;
		return ja ? p.fertig() : ja === null ? niemand() : undefined;
	}
	// Eine neue Fahrt (`andere`) sagt nichts darüber, ob er dazwischen stand.
	const weiter = l.filter((_, i) => ['weiter', 'zu', 'oben'].includes(ausgaenge[i]));
	if (was.art === 'angehalten' && weiter.length) await p.nachtrag(`${was.bis_dahin}, ${l.length > 1 ? `${liste(weiter.map((x) => name_von(x.id)))} ` : ''}${weiter.length > 1 ? 'fuhren' : 'fuhr'} weiter`);
}

/* ---------- Die Wege hinein ---------- */

export function erlaubt() {
	if (haus().nur_lesen) throw new EingabeFehler('Hus darf nur anzeigen. Ändere den Zugriff in Home Assistant bei der Integration „Hus“.', 403);
	if (!SCHALTEN) throw new EingabeFehler('Hus zeigt hier nur an (SCHALTEN=aus).', 403);
}
const lauter_worte = (l: unknown): l is string[] => Array.isArray(l) && l.length <= 500 && l.every((x) => typeof x === 'string');
const lauter_werte = (o: unknown): o is Werte => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length <= 500 && Object.values(o).every((x) => typeof x === 'number' || x === true);
/** `{ id, was, wert?, text? }` aus einer Anfrage, alles andere fällt weg. `ziele` und `werte` schickt nur die Oberfläche. */
export function auftrag_lesen(a: Record<string, unknown>): Auftrag {
	const { id, was, wert, text, ziele, werte } = a;
	if (typeof id !== 'string' || typeof was !== 'string' || (wert !== undefined && typeof wert !== 'number') || (text !== undefined && typeof text !== 'string') || (ziele !== undefined && !lauter_worte(ziele)) || (werte !== undefined && !lauter_werte(werte))) throw new EingabeFehler('Das versteht Hus nicht.');
	return { id, was, ...(wert !== undefined ? { wert } : {}), ...(text !== undefined ? { text } : {}), ...(ziele !== undefined ? { ziele } : {}), ...(werte !== undefined ? { werte } : {}) };
}

/** Lampen, die Hus eben erst angemacht hat und die Home Assistant noch „aus“ nennt. „Alle aus“ gleich danach meint sie mit. */
const angemacht = new Map<string, number>();
const ANMACHEN_MS = 3000;
const mit_angemachten = (h: Haus): Haus => {
	const eben = [...angemacht].filter(([id, um]) => serverzeit() - um < ANMACHEN_MS && h.geraete[id]?.an === false);
	return eben.length ? { ...h, geraete: { ...h.geraete, ...Object.fromEntries(eben.map(([id]) => [id, { ...h.geraete[id], an: true }])) } } : h;
};

/** Ein Skript als Knopf, an dem niemand „Nur mit Face ID“ ein- oder ausgeschaltet hat: Es fragt, wo es als Ablauf auch fragte. */
async function mit_reichweite(h: Haus, { id, was }: Auftrag): Promise<Haus> {
	const g = was === 'an' && domain(id) === 'script' && Object.hasOwn(h.geraete, id) ? h.geraete[id] : undefined;
	return g && g.freigabe === undefined && (await knopf_fragt(id)) ? { ...h, geraete: { ...h.geraete, [id]: { ...g, freigabe: true } } } : h;
}

/** Der gemeinsame Teil: ausführen und, wenn es dazugehört, aufschreiben. */
async function vollziehen(h: Haus, a: Auftrag, v: Vorhaben, wer: Wer, lauf: Lauf): Promise<Hinaus> {
	// Ohne Leitung ist der Plan von davor. Käme sie beim Aufschreiben wieder, ginge „Zu“ an ein Tor, das inzwischen zu ist.
	noetig();
	if (a.was === 'licht_aus') {
		for (const r of h.raeume) {
			const l = lichter_an(h, r.id).map((g) => g.id);
			if (l.length && (a.id === 'haus' || a.id === `raum:${r.id}`)) zuletzt_an.set(r.id, l);
		}
	}
	const art = h.geraete[a.id]?.art ?? (['pos', 'neigung', 'stopp'].includes(a.was) ? 'rollladen' : 'licht');
	const tun = () => ausfuehren(v.rufe, art, v.freigabe, lauf);
	if (!v.protokoll) return tun();
	const stimmt = () => {
		const [g, l] = [abgelesen(a.id), antriebe(a.id)];
		if (!g || g.weg || g.vermutet || l.some((x) => x.stand === 'stumm')) return null;
		if (g.faehrt) return false;
		if (a.was === 'stopp') return g.stand !== 'zu' && l.every((x) => x.stand === 'zu' || fahrten.steht(x.id, serverzeit()));
		return a.was === 'zu' ? g.stand === 'zu' : abgeschlossen(g) || (g.zu && tuer_unklar(g) ? null : false);
	};
	const was: Aufschrieb = { ...v.protokoll, geraet: { id: a.id, name: h.geraete[a.id].lang }, ...(['zu', 'ab', 'stopp'].includes(a.was) ? { stimmt } : {}) };
	// Zu und aus geht es immer, auch wo Hus dafür nach Face ID fragt.
	return (v.freigabe && !['zu', 'ab', 'aus'].includes(a.was) ? aufschreiben_und_tun : tun_und_aufschreiben)(wer, was, tun);
}

/** Was die Oberfläche erfährt. `fahrten`: siehe `was_faehrt`, gelesen in lib/live.svelte.ts. */
type Ergebnis = { hinweis?: string; freigabe?: true; zurueck?: Zurueck; an?: string[]; fahrten?: Record<string, Unterwegs> };

/** Der Weg von der Oberfläche: planen, wenn nötig den Passkey prüfen, ausführen, aufschreiben. `zettel`: wer es wann gab. */
export async function schalten(b: Benutzer, a: Auftrag, beweis?: Beweis, zettel: Zettel | null = null): Promise<Ergebnis> {
	return aus_der_app(b, b.rolle, a, beweis, zettel);
}

/** Erst nach der engeren Prüfung am Bildschirm gelten zusätzlich die Grenzen für Kinder. Die Person bleibt das Bildschirmkonto. */
export async function wand_schalten(b: Benutzer, tipp: Auftrag, zettel: Zettel | null): Promise<Ergebnis> {
	const profil = await anzeige_lesen(b);
	const a = anzeige_auftrag(profil, tipp, new Date());
	return aus_der_app(b, 'kind', a, undefined, zettel);
}

async function aus_der_app(b: Benutzer, rolle: Rolle, a: Auftrag, beweis: Beweis | undefined, zettel: Zettel | null): Promise<Ergebnis> {
	erlaubt();
	let h = a.was === 'licht_aus' ? mit_angemachten(haus()) : haus();
	if (a.was !== 'stopp' && (!zettel || (zettel.geschaetzt && ist_fahrt(h, a)))) throw new EingabeFehler(ZU_ALTE_SEITE, 409);
	// Gilt die Nummer nicht (mehr), geht es um keine Lampe, und dann verdrängt sie auch nichts.
	const worum = a.was === 'licht_zurueck' ? licht_worum(b.id, a.id, a.wert) : undefined;
	const lauf = annehmen(h, a, { rolle, wer: b.id, zettel, worum });
	if (domain(a.id) === 'script') h = await mit_reichweite(h, a);
	if (a.was === 'licht_an') {
		// Brennt noch etwas, hat „An“ das „Alle aus“ davor überholt. Dann bleibt es dabei, statt dass der ganze Raum angeht.
		const an = im_raum(h, a.id.slice(5), 'licht').filter((g) => g.an && !g.weg).map((g) => g.id);
		if (an.length) zuletzt_an.set(a.id.slice(5), an);
	}
	const v = planen(h, rolle, a, { ...umfeld, ohne: lauf.ueberholt, gemerkt: worum ? licht_einloesen(b.id, a.id, a.wert) : [] });
	if (v.freigabe) {
		if (!beweis) return { freigabe: true };
		await freigabe_pruefen(b, `${a.was}:${a.id}`, beweis);
	}
	// Vorher: Danach weiß niemand mehr, wie hell es war.
	const notiz = a.was === 'licht_aus' ? licht_merken(b.id, a.id, v.rufe.flatMap((r) => r.ziel)) : undefined;
	let hinaus: Hinaus;
	try {
		hinaus = await vollziehen(h, a, v, person(b), lauf);
	} catch (e) {
		// Meldet Home Assistant nur einen Fehler, ist das Licht vielleicht trotzdem aus. Hat es abgelehnt, war es nicht dieser Tipp.
		if (e instanceof Ungewiss) notiz?.gilt();
		else notiz?.streichen();
		throw e;
	}
	return { hinweis: v.hinweis, zurueck: notiz?.angebot(), an: v.an, fahrten: a.was === 'stopp' || ist_fahrt(h, a) ? was_faehrt(betrifft(h, a), hinaus) : undefined };
}
const umfeld = { fern: fern_von, antriebe, drehen };
/** Welche dieser Geräte jetzt losfahren oder anhalten, und woran die Seite sieht, dass sie wieder stehen. */
function was_faehrt(ids: string[], { antriebe: l }: Hinaus): Record<string, Unterwegs> {
	const je = ids.map((id) => [id, l.filter((x) => mit_antrieben(id).includes(x.id))] as const);
	return Object.fromEntries(je.filter(([, x]) => x.length).map(([id, x]) => [id, { meldet: x.some((y) => y.meldet), nach: Object.fromEntries(x.flatMap((y) => (y.nach === null ? [] : [[y.id, y.nach]]))), ...(x.every((y) => y.schon) ? { schon: true as const } : {}) }]));
}

/** Der Weg über die Schnittstelle: dasselbe, aber was Face ID braucht, geht hier nie. */
export async function schalten_fuer_programm(a: Auftrag, wer: Wer) {
	erlaubt();
	// Für den ganzen Raum anhalten und mehrere Lampen zusammen stellen kann nur die Oberfläche (docs/api.md).
	if ((a.was === 'stopp' && fuer_viele(a)) || fuer_lampen(a)) nein('Das geht hier nicht.');
	let h = haus();
	const lauf = annehmen(h, a, { rolle: 'alles', wer: `programm ${wer.name}`, zettel: null });
	if (domain(a.id) === 'script') h = await mit_reichweite(h, a);
	const v = planen(h, 'alles', a, umfeld);
	if (v.freigabe || v.nur_in_hus) throw new EingabeFehler(v.freigabe ? NUR_IN_HUS : 'Das geht nur in Hus selbst.', 403);
	await vollziehen(h, a, v, wer, lauf);
	return { ok: true, hinweis: v.hinweis ?? null, ausgelassen: v.ausgelassen ?? [] };
}

/**
 * „Ins Bett gehen“: Home Assistant führt es aus, Hus prüft danach
 * (lib/ablauf.ts). Gehört ein Schloss oder Tor dazu oder steht das Skript auf
 * „nur mit Face ID“, geht es auch hier nur damit, und für Programme (ohne `b`) gar
 * nicht. Was sonst gilt, hat jemand am Ablauf eingestellt, und ohne das fragt Hus, sobald
 * das Skript an ein Schloss, ein Tor oder die Alarmanlage kommt.
 */
export async function ablauf_starten(id: string, wer: Wer, b?: Benutzer, beweis?: Beweis, zettel: Zettel | null = null): Promise<{ ablauf: Ablauf; freigabe?: true }> {
	erlaubt();
	const a = ablauf_von(id);
	if (!a) throw new EingabeFehler('Diesen Ablauf gibt es nicht.', 404);
	if (b && b.rolle !== 'alles') throw new EingabeFehler('Das dürfen nur die Erwachsenen.', 403);
	if (b && (!zettel || zettel.geschaetzt)) throw new EingabeFehler(ZU_ALTE_SEITE, 409);
	const d = domain(a.entity);
	if (d !== 'script' && d !== 'scene') nein('Dahinter steht kein Skript.');
	const lauf = annehmen(haus(), { id: a.entity, was: 'an' }, { rolle: 'alles', wer: b?.id ?? '', zettel, name: a.name });
	// Ohne Leitung weiß Hus auch nicht, ob ein Schloss dazugehört.
	noetig();
	const einlass = await fragt_nach_face_id(a);
	noetig();
	if (einlass) {
		if (!b) throw new EingabeFehler(NUR_IN_HUS, 403);
		if (!darf_oeffnen(b.rolle, haus().nur_zeigen)) nein(NUR_ZEIGEN);
		if (!beweis) return { ablauf: a, freigabe: true };
		await freigabe_pruefen(b, `ablauf:${id}`, beweis);
	}
	// Das Skript darf Minuten dauern: starten, nicht darauf warten.
	await (einlass ? aufschreiben_und_tun : tun_und_aufschreiben)(wer, { art: 'ablauf', geraet: { id: a.entity, name: a.name }, text: `${a.name} gestartet` }, () => ablauf_ausloesen(a.entity, wer, () => ausfuehren([{ domain: d, service: 'turn_on', ziel: [a.entity] }], 'szene', einlass, lauf)));
	return { ablauf: a };
}

/** Was hängt, noch einmal versuchen. Gibt die Namen zurück, für die etwas hinausging. */
export async function ablauf_nachholen(id: string, wer: Wer): Promise<string[]> {
	erlaubt();
	const a = ablauf_von(id);
	if (!a) throw new EingabeFehler('Diesen Ablauf gibt es nicht.', 404);
	if (await fragt_nach_face_id(a)) throw new EingabeFehler(NUR_IN_HUS, 403);
	const l = nachzuholen(a);
	if (!l.length) throw new EingabeFehler('Bei diesem Ablauf hängt gerade nichts.', 409);
	// Einzeln: Meldet sich eins nicht, sollen es die anderen trotzdem versuchen.
	const r = await Promise.allSettled(l.map((x) => schalten_fuer_programm({ id: x.id, was: x.was }, wer)));
	const hinaus = l.filter((_, i) => r[i].status === 'fulfilled' || (r[i] as PromiseRejectedResult).reason instanceof Ungewiss);
	// Ging gar nichts hinaus, hilft nur der Grund weiter.
	if (!hinaus.length) throw (r[0] as PromiseRejectedResult).reason;
	return [...new Set(hinaus.map((x) => x.name))];
}
