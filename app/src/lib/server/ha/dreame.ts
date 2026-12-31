/**
 * Was die Integration `dreame_mower` über einen Mähroboter erzählt (Dreame und Mova, https://github.com/antondaubert/dreame-mower),
 * in der Sprache von Hus. Sie schickt mehr als Home Assistant sonst: seine Karte, die Spur dieser Runde, wo er gerade ist, was ihm
 * fehlt, und ein Fahrtenbuch. Gelesen wird über dieselben drei Fragen wie von ihrer eigenen Karte im Dashboard. Es ist keine feste
 * Schnittstelle: Was nicht passt, fehlt, und Hus zeigt dann nur, was Home Assistant selbst weiß. Rein und getestet.
 */
import type { Geraet } from '#lib/haus';
import type { Fahrt, Linien, Rasen, Runde } from '#lib/maeher';

type Roh = Record<string, unknown>;
const objekt = (w: unknown): Roh => (w && typeof w === 'object' && !Array.isArray(w) ? (w as Roh) : {});
const liste = (w: unknown): unknown[] => (Array.isArray(w) ? w : []);
const zahl = (w: unknown): number | null => (typeof w === 'number' && Number.isFinite(w) && Math.abs(w) < 1e10 ? w : null);

/* ------------------------------------------------------------------ */
/* Was ihm fehlt                                                        */
/* ------------------------------------------------------------------ */

/**
 * Die Nummern stehen dort in `device_code.py`. Hier nur die, bei denen jemand zu ihm muss: was jetzt ist und wie es im
 * Fahrtenbuch heißt. Ohne das zweite steht es dort nicht: Wer ihn anhält oder hochhebt, war ja bei ihm.
 */
const FEHLT: Record<number, [jetzt: string, damals?: string]> = {
	/** Das meldet nur ein Mova. Bei den anderen gibt es keine Null. */
	0: ['wurde hochgehoben'],
	1: ['liegt schief'],
	2: ['sitzt fest', 'saß fest'],
	3: ['findet nicht heim', 'fand nicht heim'],
	4: ['hat ein Rad blockiert', 'Rad blockiert'],
	5: ['hat ein Rad blockiert', 'Rad blockiert'],
	6: ['braucht Hilfe', 'brauchte Hilfe'],
	7: ['hat das Messer blockiert', 'Messer blockiert'],
	8: ['braucht Hilfe', 'brauchte Hilfe'],
	9: ['klemmt vorn fest', 'klemmte fest'],
	10: ['lädt nicht', 'lud nicht'],
	12: ['sieht nichts', 'sah nichts'],
	16: ['sieht nichts', 'sah nichts'],
	17: ['braucht Hilfe', 'brauchte Hilfe'],
	18: ['hat seinen Rasen verlassen', 'verließ den Rasen'],
	19: ['hat sich verirrt', 'verirrte sich'],
	20: ['braucht Hilfe', 'brauchte Hilfe'],
	21: ['steht, wo er nicht hinsoll', 'saß fest'],
	22: ['hat seinen Rasen verlassen', 'verließ den Rasen'],
	23: ['ist angehalten'],
	24: ['hat keinen Akku mehr', 'Akku leer'],
	25: ['braucht Hilfe', 'brauchte Hilfe'],
	26: ['hat seinen Rasen verlassen', 'verließ den Rasen'],
	27: ['hat sich verirrt', 'verirrte sich'],
	31: ['findet nicht heim', 'fand nicht heim'],
	32: ['findet nicht heim', 'fand nicht heim'],
	33: ['hat sich verirrt', 'verirrte sich'],
	34: ['hat sich verirrt', 'verirrte sich'],
	37: ['kommt nicht weiter', 'Weg versperrt'],
	73: ['hat den Deckel offen']
};
/** Melden sich mehrere, zählt das vorn: der Akku, denn danach ist er aus, dann, was ihn aufhält. */
const RANG = [24, 2, 1, 21, 4, 5, 7, 31, 32, 3, 37, 19, 33, 34, 27, 18, 22, 26, 10, 0, 23, 73];
/** Darüber hilft er sich oft selbst hinweg. Solange er fährt, ist es keine Störung. */
const VIELLEICHT = new Set([3, 18, 19, 22, 26, 27, 33, 34, 37]);
/** Da war jemand bei ihm: hochgehoben, gekippt, angehalten, Deckel offen. Dabei drückt man ihn vorn auch leicht ein, so lange danach zählt das nicht. */
const [ANGEFASST, STOSS, DANACH_S] = [new Set([0, 1, 23, 73]), 9, 300];
/** In der Station zählt nur, was ihn am Laden hindert. */
const IN_DER_STATION = new Set([10]);

/** Er fährt gleich weiter, nur nicht jetzt. */
const WARTET: Record<number, string> = { 42: 'wartet, bis er abgekühlt ist', 43: 'wartet, bis es wärmer ist', 56: 'wartet wegen Regen', 57: 'wartet wegen Regen', 58: 'wartet wegen Regen', 59: 'wartet, bis es wärmer ist', 60: 'wartet, bis es wärmer ist', 61: 'hat Ruhezeit', 62: 'hat Ruhezeit' };

function was_fehlt(codes: number[], macht: Geraet['macht']): (typeof FEHLT)[number] | null {
	const zaehlt = codes.filter((c) => FEHLT[c] && (macht === 'station' || macht === 'laedt' ? IN_DER_STATION.has(c) : macht === 'steht' || !VIELLEICHT.has(c)));
	const rang = (c: number) => (RANG.includes(c) ? RANG.indexOf(c) : RANG.length);
	return zaehlt.length ? FEHLT[zaehlt.sort((a, b) => rang(a) - rang(b))[0]] : null;
}

/* ------------------------------------------------------------------ */
/* Der Stand                                                            */
/* ------------------------------------------------------------------ */

const FAEHRT: Record<string, Geraet['macht']> = { mowing: 'maeht', repositioning: 'maeht', returning_to_station_to_charge: 'heim' };

export type Stand = {
	/** Erreicht der Hersteller ihn? Sonst ist alles andere so, wie es zuletzt war. */
	da: boolean;
	/** Er hat sich schon gemeldet, seit Home Assistant läuft. Vorher steht über seine Runde nur Vorläufiges da. */
	weiss: boolean;
	/** Was dort steht. Klemmt er irgendwo fest, heißt es da manchmal weiter „mowing“. */
	sagt: NonNullable<Geraet['macht']>;
	macht: NonNullable<Geraet['macht']>;
	fehlt: string | null;
	/** Das gilt, bis er sich wieder rührt, auch wenn er den Code nur einmal meldet. Wer ihn angehalten hat, weiß es dagegen selbst. */
	bleibt: boolean;
	wartet: string | null;
	/** Eine Runde läuft, auch wenn er dazwischen lädt. */
	runde: boolean;
	/** Wie lange sie schon dauert, Minuten. `null`: Es läuft keine, oder er sagt es nicht. */
	minuten: number | null;
	anteil: number | null;
	ladung: number | null;
	/** Auf welcher seiner Karten er ist, falls er es sagt. */
	karte: number | null;
	ort: NonNullable<Geraet['ort']> | null;
	station: NonNullable<Geraet['station']> | null;
};

/** Zentimeter seiner Karte und ganze Grad. Sie rechnet in Millimetern. */
const ort_von = (x: unknown, y: unknown, blick: unknown): Stand['ort'] => {
	const [a, b, w] = [zahl(x), zahl(y), zahl(blick)];
	return a === null || b === null ? null : [Math.round(a / 10), Math.round(b / 10), w === null ? null : Math.round(w) % 360];
};
const prozent = (w: unknown): number | null => {
	const n = zahl(w);
	return n === null ? null : Math.round(Math.min(100, Math.max(0, n)));
};

/** Aus einem Ereignis `status`. */
export function stand_lesen(e: Roh): Stand {
	const [s, ort, dock] = [objekt(e.state), objekt(e.mower), objekt(e.dock)];
	const station = ort_von(dock.x, dock.y, dock.angle);
	const runde = s.session_active === true;
	const daheim = e.docked === true || s.docking === 'in_station';
	const macht = daheim ? (runde ? 'laedt' : 'station') : (FAEHRT[String(s.status)] ?? 'steht');
	const codes = liste(s.codes).flatMap((c) => zahl(c) ?? []).filter((c) => c || /^mova\./.test(String(e.model)));
	const fehlt = was_fehlt(codes, macht);
	return {
		da: s.available === true,
		weiss: s.codes !== null && s.codes !== undefined,
		sagt: macht,
		macht: fehlt && !daheim ? 'steht' : macht,
		fehlt: fehlt?.[0] ?? null,
		bleibt: !!fehlt?.[1],
		wartet: runde && !fehlt && (macht === 'laedt' || macht === 'steht') ? (codes.map((c) => WARTET[c]).find(Boolean) ?? null) : null,
		runde,
		minuten: runde ? zahl(s.session_minutes) : null,
		anteil: runde ? prozent(s.progress) : null,
		ladung: prozent(s.battery),
		karte: zahl(liste(e.maps).map(objekt).find((k) => k.selected === true)?.id),
		// In der Station meldet er keinen Ort mehr, der letzte ist der davor.
		ort: (daheim ? station : null) ?? ort_von(ort.x, ort.y, ort.heading),
		station
	};
}

/* ------------------------------------------------------------------ */
/* Karte und Spur                                                       */
/* ------------------------------------------------------------------ */

type Punkt = [x: number, y: number];
/** Näher an der Linie ist ein Punkt überflüssig, in Zentimetern. */
const [UMRISS, SPUR, KLEIN] = [3, 4, 10];
/** So viele Punkte hat eine Linie höchstens. Wächst eine lange, müsste sie sonst jedes Mal ganz an alle offenen Seiten. */
const LAENGSTE = 200;

/**
 * Lässt weg, was weniger als `spiel` neben der geraden Linie liegt. Ecken bleiben. In Stücken: Am Stück bräuchte ein stark
 * gezackter Umriss bei doppelt so vielen Punkten viermal so lange, und so lange warteten auch Schloss und Tor.
 */
function vereinfachen(p: Punkt[], spiel: number): Punkt[] {
	if (p.length < 3) return p;
	const bleibt = new Uint8Array(p.length);
	bleibt[0] = bleibt[p.length - 1] = 1;
	const stapel: Punkt[] = [];
	for (let i = 0; i < p.length - 1; i += LAENGSTE) {
		bleibt[i] = 1;
		stapel.push([i, Math.min(i + LAENGSTE, p.length - 1)]);
	}
	while (stapel.length) {
		const [von, bis] = stapel.pop()!;
		const [[ax, ay], [bx, by]] = [p[von], p[bis]];
		const lang = Math.hypot(bx - ax, by - ay);
		let [weit, wo] = [spiel, -1];
		for (let i = von + 1; i < bis; i++) {
			const d = lang ? Math.abs((bx - ax) * (ay - p[i][1]) - (ax - p[i][0]) * (by - ay)) / lang : Math.hypot(p[i][0] - ax, p[i][1] - ay);
			if (d > weit) [weit, wo] = [d, i];
		}
		if (wo < 0) continue;
		bleibt[wo] = 1;
		stapel.push([von, wo], [wo, bis]);
	}
	return p.filter((_, i) => bleibt[i]);
}

/** Punkte in Millimetern werden Linien in Zentimetern. Ein `null` dazwischen heißt: Dort hat er nicht gemäht. */
function linien(l: unknown[], spiel: number, { kuerzeste = 0, teilbar = false } = {}): Linien {
	const r: Linien = [];
	let teil: Punkt[] = [];
	const fertig = () => {
		const q = vereinfachen(teil, spiel);
		teil = [];
		if (q.length < 2 || (kuerzeste && q.reduce((n, p, i) => n + (i ? Math.hypot(p[0] - q[i - 1][0], p[1] - q[i - 1][1]) : 0), 0) < kuerzeste)) return;
		r.push(q.flat());
	};
	for (const w of l) {
		const [x, y] = [zahl(liste(w)[0]), zahl(liste(w)[1])];
		if (x === null || y === null) {
			fertig();
			continue;
		}
		const p: Punkt = [Math.round(x / 10), Math.round(y / 10)];
		if (teil.at(-1)?.join() === p.join()) continue;
		teil.push(p);
		if (teil.length < LAENGSTE || !teilbar) continue;
		fertig();
		teil = [p];
	}
	fertig();
	return r;
}
export const bahnen_lesen = (spur: unknown[]): Linien => linien(spur, SPUR, { teilbar: true });

/** Aus einem Ereignis `geometry` oder der Karte einer Runde: seine Flächen. Ohne Karte `null`. */
export function rasen_lesen(e: unknown): Omit<Rasen, 'bahnen'> | null {
	const { map_id, zones } = objekt(e);
	const flaechen = liste(zones).flatMap((z) => {
		const flach = liste(objekt(z).polygon);
		const p = Array.from({ length: flach.length >> 1 }, (_, i) => [flach[2 * i], flach[2 * i + 1]]);
		return linien([...p, p[0]], UMRISS);
	});
	return flaechen.length ? { karte: zahl(map_id), flaechen } : null;
}

/** Aus einem Ereignis `geometry`: die Karte von gerade und alle anderen. */
export const karten_lesen = (e: Roh) => [e, ...liste(e.other_maps)].flatMap((k) => rasen_lesen(k) ?? []);

/** `path`: Die ersten `keep` Punkte bleiben, danach kommen `points`. */
export const spur_weiter = (davor: unknown[], e: Roh): unknown[] => [...davor.slice(0, Math.max(0, zahl(e.keep) ?? 0)), ...liste(e.points)];

/* ------------------------------------------------------------------ */
/* Das Fahrtenbuch                                                      */
/* ------------------------------------------------------------------ */

const AUSGANG: Record<string, Runde['ausgang']> = { complete: 'fertig', stopped: 'abgebrochen' };
/** Aus dem Fahrtenbuch, die neueste zuerst. `datei`: danach fragt man, was in dieser Runde war. */
export const runden_lesen = (e: Roh): (Runde & { datei: string | null })[] =>
	liste(e.entries).flatMap((w) => {
		const x = objekt(w);
		const am = zahl(x.start);
		return am && am > 0 ? [{ am, minuten: zahl(x.duration), ausgang: AUSGANG[String(x.result)] ?? 'offen', datei: typeof x.file === 'string' ? x.file : null }] : [];
	});

type Kasten = [links: number, unten: number, rechts: number, oben: number];
function kasten(l: Linien): Kasten {
	const k: Kasten = [Infinity, Infinity, -Infinity, -Infinity];
	for (const q of l) for (let i = 0; i < q.length; i++) {
		k[i % 2] = Math.min(k[i % 2], q[i]);
		k[2 + (i % 2)] = Math.max(k[2 + (i % 2)], q[i]);
	}
	return k;
}
/** Wie gut zwei übereinanderliegen: 1 ist dasselbe, 0 daneben. */
function deckung(a: Kasten, b: Kasten): number {
	const inhalt = ([x, y, r, o]: Kasten) => Math.max(0, r - x) * Math.max(0, o - y);
	const beide = inhalt([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
	return beide / (inhalt(a) + inhalt(b) - beide || 1);
}
/** Im Fahrtenbuch steht an jeder Runde die Nummer der ersten Karte, auch wenn es die zweite war. Welche es ist, zeigt der Umriss. Liegen zwei fast gleich, bleibt es offen. */
export function welche(l: Linien, karten: Omit<Rasen, 'bahnen'>[]): number | null {
	const [erste, zweite] = karten.map((x) => ({ karte: x.karte, passt: deckung(kasten(l), kasten(x.flaechen)) })).sort((a, b) => b.passt - a.passt);
	return erste && erste.passt > 0.5 && erste.passt - (zweite?.passt ?? 0) > 0.2 ? erste.karte : null;
}

/** Was ihn in einer Runde zuerst aufhielt: Ist danach der Akku leer, war das die Folge. */
function was_war(faults: unknown): string | null {
	let angefasst = -Infinity;
	for (const f of liste(faults).map(objekt)) {
		const [code, um] = [zahl(f.code), zahl(f.time)];
		if (code === null) continue;
		if (ANGEFASST.has(code)) angefasst = um ?? angefasst;
		else if (code === STOSS && um !== null && um - angefasst < DANACH_S) continue;
		if (FEHLT[code]?.[1]) return FEHLT[code][1];
	}
	return null;
}

/** Eine Nummer, wenn es eine ist. */
export const karte_lesen = (e: Roh): number | null => zahl(e.map_id);

/** Wo er in einer Runde fuhr. Klein gezeichnet, deshalb gröber. `karten`: alle, die er hat. */
export function fahrt_lesen(e: unknown, karten: Omit<Rasen, 'bahnen'>[] = []): Fahrt | null {
	const x = objekt(e);
	const rasen = rasen_lesen(x.geometry);
	if (!rasen) return null;
	return { flaechen: rasen.flaechen, karte: welche(rasen.flaechen, karten), bahnen: liste(x.tracks).flatMap((t) => linien(liste(t), KLEIN, { kuerzeste: 2 * KLEIN })), was: was_war(x.faults) };
}
