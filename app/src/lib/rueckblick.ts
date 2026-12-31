/**
 * Ein Tag des Hauses zum Abspielen. Der Server schickt je Gerät eine Spur (lib/server/rueckblick.ts),
 * daraus wird hier für jeden Zeitpunkt das ganze Haus, wie es damals stand. Rein und getestet.
 */
import { ueberschrift } from './behang';
import { bildschirme } from './bildschirm';
import type { Grundriss } from './grundriss';
import type { Geraet, Haus } from './haus';
import { lichter_an, oeffnung_symbol, offene } from './haus';
import type { Leuchte } from './leuchten';
import { tag_ausgeschrieben, tag_plus } from './zeit';

/** So viele Tage lassen sich anwählen. Hebt Home Assistant weniger auf, sind die ältesten leer. */
export const TAGE = 10;
/** Die Tage zum Blättern, heute zuletzt. */
export const tage_bis = (heute: string): string[] => Array.from({ length: TAGE + 1 }, (_, n) => tag_plus(heute, n - TAGE));
/** „Heute“, „Gestern“, davor der Wochentag. */
export const tagestitel = (tag: string, heute: string): string => (tag === heute ? 'Heute' : tag === tag_plus(heute, -1) ? 'Gestern' : tag_ausgeschrieben(tag).split(', ')[0]);

/** Ab dieser Sekunde stand es so. */
export type Spur<T> = [ab: number, stand: T][];
export type Geraetestand = Partial<Pick<Geraet, 'an' | 'hell' | 'pos' | 'neigung' | 'stand' | 'faehrt' | 'zu' | 'weg'>>;
export type Tagesfilm = {
	/** JJJJ-MM-TT */
	tag: string;
	/** Von Mitternacht bis Mitternacht, bei der Zeitumstellung 23 oder 25 Stunden. */
	von: number;
	ende: number;
	/** So weit reicht der Film: bis zum Ende oder bis jetzt. */
	bis: number;
	geraete: Record<string, Spur<Geraetestand>>;
	leuchten: Record<string, Spur<Pick<Leuchte, 'an' | 'hell' | 'weg'>>>;
	/** Alle `takt` Sekunden, wo die Sonne steht, wie viel durchkommt und was die Module liefern. */
	takt: number;
	himmel: ([azimut: number, hoehe: number, scheint: number] | null)[];
	sonne: (number | null)[];
	/** War jemand zu Hause? `null`: Das weiß Hus nicht. */
	da: Spur<boolean | null>;
};
const IM_FILM: Geraet['art'][] = ['licht', 'rollladen', 'tor', 'oeffnung', 'schloss', 'maschine', 'tv'];
/** Was der Verlauf erzählt, auch der Schalter eines Bildschirms, dessen Schein im Plan liegt. Alles andere gehört nicht in den Film: Es stünde da wie heute. */
export function im_film(g: Grundriss | null): (x: Pick<Geraet, 'id' | 'art'>) => boolean {
	const schirme = bildschirme(g);
	return (x) => IM_FILM.includes(x.art) || schirme.includes(x.id);
}

/** Der letzte Stand bis dahin. Davor gab es das Gerät noch nicht. */
export function stand_um<T>(l: Spur<T> | undefined, t: number): T | undefined {
	if (!l?.length || l[0][0] > t) return undefined;
	let [a, b] = [0, l.length - 1];
	while (a < b) {
		const m = (a + b + 1) >> 1;
		if (l[m][0] <= t) a = m;
		else b = m - 1;
	}
	return l[a][1];
}

const UNBEKANNT = { weg: true, an: false, laeuft: undefined, lief: undefined, hell: null, pos: null, neigung: undefined, stand: null, faehrt: null, zu: null, vermutet: undefined, kontakt: undefined, gezogen: undefined } as const;
/** Das Haus, wie es zu dieser Sekunde stand. Was der Verlauf nicht kennt, ist unbekannt und nicht so wie heute. */
export function haus_um(h: Haus, f: Tagesfilm, t: number): Haus {
	const geraete: Record<string, Geraet> = {};
	const zu_sehen = im_film(h.grundriss);
	for (const [id, g] of Object.entries(h.geraete)) {
		if (!zu_sehen(g)) continue;
		const damals = stand_um(f.geraete[id], t);
		geraete[id] = { ...g, vorab: undefined, seit: 0, ...UNBEKANNT, ...(damals && { weg: false, ...damals }) };
	}
	// Eine Tür, die offen stehen darf, solange jemand da ist, soll auch hier nicht auffallen.
	const da = stand_um(f.da, t) ?? null;
	geraete.jemand = { id: 'jemand', art: 'person', name: '', lang: '', raum: null, symbol: 'person', rang: 0, weg: da === null, seit: 0, da: da === true };
	const n = Math.min(f.himmel.length - 1, Math.max(0, Math.floor((t - f.von) / f.takt)));
	const [s, watt] = [f.himmel[n] ?? null, f.sonne[n] ?? null];
	return {
		...h,
		leitung: 'ja',
		geraete,
		raeume: h.raeume.map((r) => ({ ...r, temperatur: null, feuchte: null })),
		// Ist es die Lampe selbst, steht ihr Stand schon oben.
		leuchten: h.leuchten.map((l) => (l.id === l.lampe ? l : { ...l, an: false, hell: null, weg: true, ...stand_um(f.leuchten[l.id], t) })),
		leistung: h.leistung && { netz: null, haus: null, sonne: watt },
		himmel: s && { azimut: s[0], hoehe: s[1], scheint: s[2] },
		// Wo der Mäher heute fährt, gehört nicht in einen anderen Tag.
		rasen: {}
	};
}

/* ------------------------------------------------------------------ */
/* Was an diesem Tag war                                                */
/* ------------------------------------------------------------------ */

/** `bis`: wann es vorbei war, wenn es dauerte. */
export type Ereignis = { t: number; bis?: number; text: string; symbol: string; ton: 'ruhig' | 'offen' };
/** Was jemand anstellt. Warmwasser und Wärmepumpe laufen von selbst, jeden Tag. */
const ANGESTELLT = new Set(['waschmaschine', 'trockner', 'spuelmaschine', 'backofen', 'kaffee']);

/** Rollläden fahren selten allein. Was in dieser Zeit zusammen geschieht, ist eins. */
const ZUSAMMEN_S = 240;
/** Kürzer lohnt keine Zeile: Eine Maschine, die kurz piept, lief nicht. */
const LIEF_S = 300;

/** Kürzere Aussetzer, etwa ein Neustart von Home Assistant, unterbrechen nichts, wenn es danach noch so ist wie davor. */
const LUECKE_S = 600;
type Abschnitt<W> = { von: number; bis: number; wert: W };
/** Der Tag in Abschnitten mit gleichem Wert. Solange niemand etwas weiß (`null`), ist da keiner. */
function abschnitte<T, W>(l: Spur<T>, ende: number, wert: (x: T) => W | null): Abschnitt<W>[] {
	const r: Abschnitt<W>[] = [];
	l.forEach(([t, x], i) => {
		const w = wert(x);
		if (w === null) return;
		const bis = l[i + 1]?.[0] ?? ende;
		const davor = r.at(-1);
		if (davor && davor.wert === w && t - davor.bis < LUECKE_S) davor.bis = bis;
		else r.push({ von: t, bis, wert: w });
	});
	return r;
}

/** Die paar Dinge, an die man sich erinnert: das Tor, die Rollläden, die Maschinen, und wann niemand da war. */
export function ereignisse(h: Haus, f: Tagesfilm): Ereignis[] {
	const r: Ereignis[] = [];
	const fahrten: { t: number; hoch: boolean; geraete: Geraet[] }[] = [];
	/** Dauert es noch, wenn der Film endet, hat es kein Ende. */
	const seit = ({ von, bis }: Abschnitt<unknown>) => ({ t: von, bis: bis < f.bis ? bis : undefined });
	for (const [id, spur] of Object.entries(f.geraete)) {
		const g = h.geraete[id];
		if (!g) continue;
		if (g.art === 'tor') {
			for (const x of abschnitte(spur, f.bis, (y) => (y.weg || !y.stand ? null : y.stand !== 'zu'))) if (x.wert) r.push({ ...seit(x), text: `${g.lang} offen`, symbol: oeffnung_symbol({ ...g, stand: 'offen' }), ton: 'offen' });
		} else if (g.art === 'maschine' && ANGESTELLT.has(g.symbol)) {
			for (const x of abschnitte(spur, f.bis, (y) => (y.weg ? null : !!y.an))) if (x.wert && x.bis - x.von >= LIEF_S) r.push({ ...seit(x), text: g.lang, symbol: g.symbol, ton: 'ruhig' });
		} else if (g.art === 'rollladen') {
			let davor: number | null = null;
			for (const [t, x] of spur) {
				if (x.weg || typeof x.pos !== 'number') {
					davor = null;
					continue;
				}
				if (davor !== null && Math.abs(x.pos - davor) >= 10) {
					const hoch = x.pos > davor;
					const mit = fahrten.find((y) => y.hoch === hoch && Math.abs(y.t - t) < ZUSAMMEN_S);
					if (mit) mit.geraete.push(g);
					else fahrten.push({ t, hoch, geraete: [g] });
				}
				davor = x.pos;
			}
		}
	}
	for (const { t, hoch, geraete } of fahrten) {
		if (geraete.length < 2) continue;
		const richtung = geraete.some((g) => g.behang === 'vorhang') ? (hoch ? 'auf' : 'zu') : (hoch ? 'hoch' : 'herunter');
		r.push({ t, text: `${ueberschrift(geraete)} ${richtung}`, symbol: hoch ? 'rollladen-auf' : 'rollladen-zu', ton: 'ruhig' });
	}
	for (const x of abschnitte(f.da, f.bis, (y) => y)) if (!x.wert) r.push({ ...seit(x), text: 'Keiner da', symbol: 'jetzt', ton: 'ruhig' });
	return r.sort((a, b) => a.t - b.t);
}

/** Womit der Film anfängt: kurz vor dem ersten Licht am Morgen. Die Nacht davor ist meistens dunkel. */
export function anfang(h: Haus, f: Tagesfilm): number {
	const ab = f.von + 4 * 3600;
	const erstes = Math.min(...Object.entries(f.geraete).flatMap(([id, l]) => (h.geraete[id]?.art === 'licht' ? l.filter(([t, x]) => t > ab && x.an).slice(0, 1).map(([t]) => t) : [])), f.von + 8 * 3600);
	const a = Math.max(f.von, erstes - 900);
	// Früh am Morgen gibt es nur die Nacht zu sehen.
	return f.bis - a < 3600 ? f.von : a;
}

/* ------------------------------------------------------------------ */
/* Die Leiste zum Ziehen                                                */
/* ------------------------------------------------------------------ */

type Strecke = [von: number, bis: number];
export type Leiste = { /** Je Abschnitt, 0 bis 1. */ licht: number[]; sonne: Strecke[]; offen: Strecke[] };

/** Wo eine Uhrzeit auf der Leiste steht, 0 bis 1. Umgestellt wird nachts, ab sechs zählt es vom Ende her. */
export const stelle_von = (f: Tagesfilm, stunde: number): number => (stunde < 6 ? stunde * 3600 : f.ende - f.von - (24 - stunde) * 3600) / (f.ende - f.von);

/** Der ganze Tag in `n` Abschnitten: wie viel Licht brannte, wann die Sonne schien und wann draußen etwas offen stand. */
export function leiste(h: Haus, f: Tagesfilm, n: number): Leiste {
	const lampen = Object.keys(f.geraete).filter((id) => h.geraete[id]?.art === 'licht').length || 1;
	const r: Leiste = { licht: [], sonne: [], offen: [] };
	const dazu = (l: Strecke[], i: number) => (l.at(-1)?.[1] === i ? (l.at(-1)![1] = i + 1) : l.push([i, i + 1]));
	for (let i = 0; i < n; i++) {
		const t = f.von + ((i + 0.5) * (f.ende - f.von)) / n;
		if (t > f.bis) break;
		const x = haus_um(h, f, t);
		r.licht.push(Math.sqrt(lichter_an(x).length / lampen));
		if ((x.himmel?.scheint ?? 0) >= 0.5) dazu(r.sonne, i);
		if (offene(x).some((g) => g.stand === 'offen')) dazu(r.offen, i);
	}
	return r;
}
