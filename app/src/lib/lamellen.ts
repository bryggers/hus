/**
 * Lamellen in Worten: 100 ist offen, 0 zu (`Geraet.neigung`). Hängt ein Raffstore unten und seine Lamellen stehen offen, sieht man hinaus,
 * also heißt es nirgends einfach „zu“. Rein und getestet (tests/lamellen.test.ts). Woher die Zahl kommt: server/ha/lamellen.ts.
 */
import type { Geraet } from './haus';

/** Was er gerade tut. Gibt es nur Lamellen, fährt nichts. */
export const bewegt_sich = (g: Pick<Geraet, 'nur_lamellen'>) => (g.nur_lamellen ? 'dreht' : 'fährt');
/** Aus der Lage auf dem Band, 0 bis 1, in Schritten von fünf: Feiner trifft es kein Motor, und näher beieinander gilt es als dasselbe (lib/vorab.ts › nah). */
export const neigung_bei = (lage: number) => Math.round(lage * 20) * 5;
/** „offen“, „zu“, „40 %“. */
export const lamellen_wort = (neigung: number) => (neigung >= 98 ? 'offen' : neigung <= 2 ? 'zu' : `${neigung}\u00a0%`);
/** Sagt er nichts über seine Lamellen, gilt er unten als zu, wie jeder andere Rollladen. */
export const lamellen_auf = (neigung: number | null | undefined): neigung is number => typeof neigung === 'number' && neigung > 2;

/** Wie weit einer offen ist, wo wenig Platz ist: „auf“, „40 %“, „zu“, und unten „Lamellen offen“ oder „Lamellen 40 %“. */
export const behang_wort = (pos: number, neigung?: number | null) => (pos >= 98 ? 'auf' : pos > 2 ? `${pos}\u00a0%` : lamellen_auf(neigung) ? `Lamellen ${lamellen_wort(neigung)}` : 'zu');

/** Dasselbe als Satz auf seiner Seite. Dort steht auch, wie die Lamellen stehen, wenn er nur halb unten ist. */
export function behang_satz({ pos, neigung, nur_lamellen }: Pick<Geraet, 'pos' | 'neigung' | 'nur_lamellen'>): string {
	if (typeof pos !== 'number') return 'Stand unbekannt.';
	if (pos >= 98) return 'Auf.';
	const lamellen = typeof neigung !== 'number' ? '' : `Lamellen ${lamellen_wort(neigung)}${neigung > 2 && neigung < 98 ? ' offen' : ''}`;
	if (nur_lamellen) return `${lamellen}.`;
	return pos > 2 ? `${pos}\u00a0% offen${lamellen && `, ${lamellen}`}.` : lamellen_auf(neigung) ? `Zu, ${lamellen}.` : 'Zu.';
}

/** Was mehrere zusammen sagen, für einen Schieber, der für alle gilt. `neigung` `null`: Das weiß niemand, oder sie stehen verschieden. */
export function gemeinsam(l: Pick<Geraet, 'neigung'>[]): { neigung: number | null; wort: string } {
	const da = l.flatMap(({ neigung }) => (typeof neigung === 'number' ? [neigung] : []));
	if (!da.length) return { neigung: null, wort: 'unbekannt' };
	if (da.length < l.length || Math.max(...da) - Math.min(...da) > 3) return { neigung: null, wort: 'verschieden' };
	const neigung = Math.round(da.reduce((a, b) => a + b) / da.length);
	return { neigung, wort: lamellen_wort(neigung) };
}

/** Hängen alle unten, gehört dazu, ob man durch die Lamellen hinaussieht: „, Lamellen offen“. Leer: Sie sind zu, oder es gibt keine. */
export function dazu_lamellen(l: Pick<Geraet, 'neigung'>[]): string {
	const mit = l.filter((g) => typeof g.neigung === 'number');
	if (!mit.some((g) => lamellen_auf(g.neigung))) return '';
	const { neigung, wort } = gemeinsam(mit);
	return `, Lamellen ${neigung === null ? 'teils offen' : wort}`;
}

/** Wie weit offen er im Grundriss steht, 0 bis 1. Unten mit offenen Lamellen lässt er so viel herein wie einer, der halb oben ist. */
export const im_plan = (pos: number, neigung?: number | null) => pos / 100 + (1 - pos / 100) * ((neigung ?? 0) / 200);
