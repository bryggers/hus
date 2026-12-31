/**
 * Der Mähroboter: was er gerade tut, in Worten, und wie aus seiner Karte etwas auf dem Grundriss wird. Hus zeigt ihn nur,
 * fahren lässt es ihn nie. Woher das kommt, steht in lib/server/maeher.ts. Rein und getestet.
 */
import { z, type Punkt } from './flaechen';
import type { PlanMaeher } from './grundriss';
import type { Geraet } from './haus';
import type { Teil } from './jetzt';
import { seit_wann, um_uhrzeit } from './zeit';

/** `steht`: draußen, ohne zu mähen. `laedt`: in der Station, danach geht es weiter. `station`: fertig oder nichts zu tun. */
export type Taetigkeit = 'maeht' | 'heim' | 'steht' | 'laedt' | 'station';

/** Linien hintereinander, je eine Liste aus x, y, x, y … in Zentimetern seiner Karte: nach rechts und nach oben. */
export type Linien = number[][];
/** Sein Rasen und wo in dieser Runde schon gemäht ist. */
export type Rasen = {
	/** Welche Karte das ist. Hat er mehrere, liegt jede woanders. */
	karte: number | null;
	flaechen: Linien;
	bahnen: Linien;
};
/** Was sich daran geändert hat: Bis `ab` bleiben die Bahnen, danach kommen diese. Ohne `rasen` ist es derselbe. */
export type Rasenaenderung = { rasen?: Omit<Rasen, 'bahnen'>; ab: number; bahnen: Linien };

/** Eine Runde aus dem Fahrtenbuch. `am`: Beginn in Sekunden. */
export type Runde = { am: number; minuten: number | null; ausgang: 'fertig' | 'abgebrochen' | 'offen' };
/** Dazu, wo er fuhr und was dazwischenkam. */
export type Fahrt = Rasen & { was: string | null };

/* ------------------------------------------------------------------ */
/* Auf das Blatt                                                        */
/* ------------------------------------------------------------------ */

/** Zentimeter seiner Karte in Meter auf dem Blatt. Die Karte zählt nach oben, das Blatt nach unten. */
export function aufs_blatt({ ort: [ox, oy], drehung = 0 }: Pick<PlanMaeher, 'ort' | 'drehung'>) {
	const a = (drehung * Math.PI) / 180;
	const [c, s] = [Math.cos(a) / 100, Math.sin(a) / 100];
	return (x: number, y: number): Punkt => [ox + x * c + y * s, oy + x * s - y * c];
}
/** Wie die Karte für sich steht: oben ist oben. */
export const FUER_SICH: Pick<PlanMaeher, 'ort' | 'drehung'> = { ort: [0, 0] };

/** Der Plan und die Karte bleiben dieselben Objekte, bis sich etwas ändert. Das Haus im Browser wird alle zwei Sekunden ein neues. */
const merke = new WeakMap<Linien, { lage: string; d: string }>();
/** Linien zum Zeichnen, auf den Zentimeter. `zu`: jede ist ein Umriss. */
export function linienzug(l: Linien, lage: Pick<PlanMaeher, 'ort' | 'drehung'>, zu = false): string {
	const schluessel = `${lage.ort} ${lage.drehung ?? 0} ${zu}`;
	const da = merke.get(l);
	if (da?.lage === schluessel) return da.d;
	const f = aufs_blatt(lage);
	const n = (w: number) => Math.round(w * 100) / 100;
	let d = '';
	for (const q of l) {
		for (let i = 0; i + 1 < q.length; i += 2) {
			const [x, y] = f(q[i], q[i + 1]);
			d += `${i ? 'L' : 'M'}${n(x)} ${n(y)}`;
		}
		if (zu) d += 'z';
	}
	merke.set(l, { lage: schluessel, d });
	return d;
}

/** Wo er auf dem Blatt steht, oder seine Station, und wohin er schaut, im Uhrzeigersinn, 0 ist rechts. `null`: Das weiß Hus nicht, oder er ist auf einer anderen Karte. */
export function platz(g: Geraet | undefined, p: PlanMaeher, was: 'ort' | 'station' = 'ort'): { ort: Punkt; blick: number } | null {
	const da = g?.art === 'maeher' && auf_dieser_karte(p, g.karte) ? g[was] : undefined;
	if (!da) return null;
	const [x, y, blick] = da;
	const [bx, by] = aufs_blatt(p)(x, y);
	return { ort: [z(bx), z(by)], blick: Math.round((((p.drehung ?? 0) - (blick ?? 0)) % 360) + 360) % 360 };
}
/** Hat er mehrere, muss es die sein, die auf dem Blatt liegt. Weiß niemand, welche es ist, stünde er vielleicht falsch. */
export const auf_dieser_karte = (p: PlanMaeher, karte: number | null | undefined) => p.karte === undefined || p.karte === karte;
/** Wo diese Karte auf dem Blatt liegt. Hat er mehrere, steht dort jede für sich. */
export const lage_von = (plaene: PlanMaeher[], karte: number | null | undefined) => plaene.find((p) => auf_dieser_karte(p, karte));

/** Von einer Richtung in die nächste auf dem kürzeren Weg, sonst drehte er sich einmal um sich selbst. */
export const kurz_gedreht = (davor: number, neu: number) => neu + 360 * Math.round((davor - neu) / 360);

/* ------------------------------------------------------------------ */
/* In Worten                                                            */
/* ------------------------------------------------------------------ */

export const maeher_pfad = (id: string) => `/maeher/${encodeURIComponent(id)}`;

/** Er ist unterwegs oder kommt gleich wieder: Dann steht er auf „Jetzt“. */
export const ist_unterwegs = (g: Geraet) => !!g.stoerung || (!!g.macht && g.macht !== 'station');

/** „findet nicht heim“, „mäht“, „fährt heim“. `null`, wenn es nichts zu sagen gibt. */
export function was_er_tut(g: Geraet): string | null {
	if (g.text) return g.text;
	// Ist er weg, weiß niemand, ob er noch mäht.
	if (g.weg) return g.gesehen ? 'meldet sich nicht' : null;
	return { maeht: 'mäht', heim: 'fährt heim', steht: 'macht Pause', laedt: 'lädt', station: null }[(g.macht as Taetigkeit | undefined) ?? 'station'];
}

const gesehen = (g: Geraet, jetzt: Date) => `zuletzt gesehen ${um_uhrzeit(new Date(g.gesehen! * 1000), jetzt)}`;
const steht = (g: Geraet, jetzt: Date, wo: string) => ['steht', seit_wann(g.seit, jetzt), wo].filter(Boolean).join(' ');
const maeht_seit = (g: Geraet, jetzt: Date) => seit_wann(g.beginn ?? g.seit, jetzt);

/** Die kleine Zeile unter seinem Namen auf „Jetzt“. */
export function neben(g: Geraet, jetzt: Date): string {
	if (g.weg) return g.gesehen ? `${gesehen(g, jetzt)}${g.macht === 'station' ? '' : ' im Garten'}` : 'meldet sich nicht';
	switch (g.macht) {
		case 'maeht':
			return maeht_seit(g, jetzt);
		case 'heim':
			return g.anteil ? `${g.anteil}\u00a0% geschafft` : '';
		case 'steht':
			return steht(g, jetzt, 'im Garten');
		case 'laedt':
			return g.text ? 'in der Station' : 'mäht danach weiter';
		default:
			return 'in der Station';
	}
}

/** Dieselbe Zeile dort, wo er immer steht, auch wenn er nichts tut: „mäht seit 10:30“, „in der Station“. */
export function im_raum_text(g: Geraet, jetzt: Date): string {
	const was = was_er_tut(g);
	return was ? [was, neben(g, jetzt)].filter(Boolean).join(g.macht === 'maeht' && !g.weg ? ' ' : ', ') : neben(g, jetzt);
}

/** Wie weit er ist, so wie man es sagt. */
export function geschafft(n: number | undefined): string {
	if (n === undefined) return '';
	const stufen: [unter: number, text: string][] = [[4, 'Gerade angefangen.'], [20, 'Ein kleines Stück ist fertig.'], [29, 'Ein Viertel ist fertig.'], [38, 'Ein Drittel ist fertig.'], [48, 'Fast die Hälfte ist fertig.'], [52, 'Die Hälfte ist fertig.'], [62, 'Gut die Hälfte ist fertig.'], [71, 'Zwei Drittel sind fertig.'], [81, 'Drei Viertel sind fertig.'], [95, 'Das meiste ist fertig.']];
	return stufen.find(([unter]) => n < unter)?.[1] ?? 'Gleich fertig.';
}

const satz = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;

/** Der Satz auf seiner Seite: „Findet nicht heim. Steht seit 14:45 hier.“ */
export function maeher_satz(g: Geraet, jetzt: Date): Teil[] {
	const akku = g.ladung === undefined ? '' : ` Akku ${g.ladung}\u00a0%.`;
	const was = was_er_tut(g);
	const kopf: Teil[] = was ? [{ text: satz(g.macht === 'maeht' && !g.weg && !g.text ? `mäht ${maeht_seit(g, jetzt)}`.trim() : was), art: g.stoerung ? 'offen' : 'gut' }] : [];
	if (g.weg) return g.gesehen ? [...kopf, { text: ` ${satz(gesehen(g, jetzt))}` }] : [{ text: 'Meldet sich nicht.' }];
	if (g.stoerung || g.macht === 'steht') return [...kopf, { text: ` ${satz(steht(g, jetzt, 'hier'))}${akku}` }];
	switch (g.macht) {
		case 'maeht':
		case 'heim':
			return [...kopf, { text: g.anteil === undefined ? akku : ` ${geschafft(g.anteil)}` }];
		case 'laedt':
			return [...kopf, { text: `${akku} Danach geht es weiter.` }];
		default:
			return [{ text: 'In der Station.', art: 'gut' }, { text: akku }];
	}
}

/** „2:15 Std.“, „35 Min.“ */
export const dauer = (minuten: number) => (minuten < 60 ? `${minuten}\u00a0Min.` : `${Math.floor(minuten / 60)}:${String(minuten % 60).padStart(2, '0')}\u00a0Std.`);
/** Was unter einer Runde im Fahrtenbuch steht: was dazwischenkam, sonst, wie lange sie dauerte. */
export const runde_text = (r: Runde, was: string | null | undefined) => was ?? (r.ausgang === 'abgebrochen' ? 'abgebrochen' : r.minuten ? dauer(r.minuten) : r.ausgang === 'offen' ? 'nicht fertig' : '');
