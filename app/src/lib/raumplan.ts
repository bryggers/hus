/**
 * Das Stück vom Grundriss oben auf der Seite eines Raums (components/Raumplan.svelte): was
 * davon zu sehen ist und was darauf anzutippen ist.
 */
import { mehr, type Punkt, type Rechteck } from './flaechen';
import { blaetter, mit_aussentueren, um_zimmer, type Blatt, type Zimmer } from './grundriss';
import type { Haus } from './haus';
import { quellen, type Quelle } from './leuchten';
import type { Stelle } from './licht';

/** Ein Zimmer mit etwas Rand, nie über das Blatt hinaus. Eher breit als hoch, dafür mit den Zimmern daneben: Darunter kommt noch, womit man schaltet. */
export function sicht_auf(blatt: Blatt, x: Zimmer): Rechteck {
	const [bx, by, bb, bt] = blatt.rahmen;
	const [zx, zy, breit, hoch] = mit_aussentueren(mehr(um_zimmer(x), 0.3), [x]);
	const b = Math.min(bb, Math.max(breit, 3, hoch * 1.4));
	const t = Math.min(bt, Math.max(hoch, b * 0.5));
	return [einpassen(zx + breit / 2 - b / 2, b, bx, bb), einpassen(zy + hoch / 2 - t / 2, t, by, bt), b, t];
}
/** Zum Einstellen: um eine Stelle herum, höchstens halb so breit wie das Blatt und so geformt wie dieses. Beim Heranholen springt dann nichts, und auch in großen Räumen liegen die Lampen weit genug auseinander. */
export function sicht_um(blatt: Blatt, x: Zimmer, [px, py]: Punkt): Rechteck {
	const [bx, by, bb, bt] = blatt.rahmen;
	const [zx, zy, zb, zt] = um_zimmer(x);
	const v = bt / bb;
	const ganz = Math.max(zb + 0.6, 3, (zt + 0.6) / v);
	const b = Math.min(ganz, bb * 0.55);
	const [mx, my] = b < ganz ? [px, py] : [zx + zb / 2, zy + zt / 2];
	return [einpassen(mx - b / 2, b, bx, bb), einpassen(my - (b * v) / 2, b * v, by, bt), b, b * v];
}
const einpassen = (von: number, laenge: number, ab: number, ganz: number) => Math.max(ab, Math.min(ab + ganz - laenge, von));

/** Das Blatt, auf dem der Raum Wände hat. Unter seinem Dach sieht man ihn nicht. */
export const blatt_mit = (h: Haus, raum: string): Blatt | undefined => blaetter(h).find((b) => b.zimmer.some((x) => x.raum?.id === raum && !x.art.startsWith('dach')));

/** Was zum Raum gehört und was in ihm hängt. Das ist nicht immer dasselbe. Außen an der Wand schnitte der Rand die Punkte ab, dort fehlen sie. */
export function lampen_im_plan(h: Haus, blatt: Blatt, [x, y, b, t]: Rechteck, raum: string): Quelle[] {
	const rand = b * 0.02;
	const zu_sehen = ({ ort, bis }: Stelle) => [ort, bis ?? ort].some(([px, py]) => px > x + rand && px < x + b - rand && py > y + rand && py < y + t - rand);
	return quellen(h, blatt)
		.filter((q) => q.leuchte.ort && (h.geraete[q.leuchte.lampe]?.raum === raum || blatt.zimmer[q.raum].raum?.id === raum))
		.map((q) => ({ ...q, stellen: q.stellen.filter(zu_sehen) }))
		.filter((q) => q.stellen.length);
}
export const kameras_im_plan = (h: Haus, blatt: Blatt, raum: string) => blatt.kameras.filter((k) => h.geraete[k.id]?.art === 'kamera' && h.geraete[k.id].raum === raum);

/** Von welchem Blatt die Seite des Raums ein Stück zeigt, auch wenn darauf nichts anzutippen ist. `null`: Unter einem Dach sieht man nichts, und mancher Raum steht auf keinem. */
export const plan_im_raum = (h: Haus, raum: string): string | null => blatt_mit(h, raum)?.id ?? null;
