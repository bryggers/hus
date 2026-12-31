/** Eine Einrichtungsdatei Stelle für Stelle durchgehen: Was geschieht, wenn genau das fehlt oder auf `null` steht? */
export type Weg = (string | number)[];
const ist_objekt = (w: unknown): w is Record<string, unknown> => !!w && typeof w === 'object' && !Array.isArray(w);

/** Alle Stellen. Was nur sagt, wo etwas liegt, bleibt eine: Dort ändert sich ein Maß, es fällt nichts weg. */
export function wege(w: unknown, weg: Weg = []): Weg[] {
	if (ist_objekt(w)) return Object.entries(w).flatMap(([k, x]) => [[...weg, k], ...wege(x, [...weg, k])]);
	if (!Array.isArray(w) || w.some((x) => typeof x === 'number') || (Array.isArray(w[0]) && /^(feld|licht)$/.test(String(weg.at(-1))))) return [];
	return w.flatMap((x, i) => [[...weg, i], ...wege(x, [...weg, i])]);
}
/** Dasselbe ohne diese Stelle. Bleibt darum herum nichts übrig, fehlt auch das. */
export function ohne(w: unknown, [k, ...rest]: Weg): unknown {
	const uebrig = (x: unknown) => (rest.length ? [ohne(x, rest)].filter((y) => !ist_objekt(y) || Object.keys(y).length) : []);
	if (Array.isArray(w)) return w.flatMap((x, i) => (i === k ? uebrig(x) : [x]));
	return Object.fromEntries(Object.entries(w as object).flatMap(([n, x]) => (n === k ? uebrig(x).map((y) => [n, y]) : [[n, x]])));
}
/** Eine Datei, in der allein das auf `null` steht. In eine Liste führt so kein Weg. */
export const nur_null = (weg: Weg): object => weg.reduceRight<unknown>((w, k) => ({ [k]: w }), null) as object;
export const durch_liste = (weg: Weg): boolean => weg.some((k) => typeof k === 'number');
