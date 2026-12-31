/**
 * Am iPhone wischt man zwischen den Blättern des Grundrisses (components/Hausbild.svelte). Rollen
 * tut der Browser, hier steht nur, was Hus dabei entscheidet. Rein und getestet.
 */

/** So weit muss der Finger sein, bis zählt, wohin er will. Safari entscheidet sich nach etwa zehn Pixeln, danach wäre es zu spät. */
const KLAR = 8;
/** Um so viel mehr hoch oder runter als quer, dann zieht er an der Seite. */
const STEIL = 1.5;
/** Geht es fast senkrecht, ist es schon eher klar: Wer schnell zieht, ist mit der nächsten Bewegung über den zehn. */
const SENKRECHT = { ab: 4, mal: 3 };

/**
 * Gehört der Finger dem Wischen? Ganz oben auf der Seite lädt Herunterziehen neu, und das nimmt ihn sich schon nach zwei Pixeln
 * (lib/zug.ts › VORAB). Ein Daumen setzt aber selten gerade an, und dann rührte sich in Safari gar nichts mehr. Gemessen wird vom
 * Aufsetzen an, `quer` und `laengs` mit oder ohne Vorzeichen.
 */
export function will_wischen(quer: number, laengs: number): boolean {
	const [x, y] = [Math.abs(quer), Math.abs(laengs)];
	if (y >= SENKRECHT.ab && y > x * SENKRECHT.mal) return false;
	return Math.hypot(x, y) < KLAR || y < x * STEIL;
}

/**
 * Liegen die Blätter nebeneinander, oder alle an derselben Stelle wie am iPad und am Mac? Ob etwas über den Rand ragt, sagt das nicht:
 * Dort steht manchmal ein Schild ein paar Pixel über, und die Leiste schaltete dann nichts mehr. `stellen`: wie weit rechts vom ersten.
 */
export const liegen_nebeneinander = (stellen: readonly number[]): boolean => stellen.length > 1 && stellen[1] > 0;

/** Welches Blatt vorn liegt: das, dessen Stelle dem Gerollten am nächsten ist. */
export function liegt_vorn(stellen: readonly number[], gerollt: number): number {
	const weg = stellen.map((s) => Math.abs(s - gerollt));
	return Math.max(0, weg.indexOf(Math.min(...weg)));
}
