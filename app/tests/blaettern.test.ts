/** Wischen zwischen den Etagen: wem der Finger gehört, und welches Blatt vorn liegt. Gerollt wird im Browser. */
import { expect, it } from 'vitest';
import { liegen_nebeneinander, liegt_vorn, will_wischen } from '#lib/blaettern';
import hausbild from '../src/lib/components/Hausbild.svelte?raw';

it('ein Daumen setzt selten gerade an: Die ersten Pixel gehören dem Wischen, danach zählt, wohin er will', () => {
	// So fängt es rechts am Rand an, im Bogen nach links. Nach zwei Pixeln sähe es aus, als zöge er die Seite herunter.
	for (const [quer, laengs] of [[0, 0], [-1, 3], [-3, 6], [-14, 14], [-40, 22], [-180, 60]]) expect(will_wischen(quer, laengs), `${quer}, ${laengs}`).toBe(true);
	for (const [quer, laengs] of [[1, 3], [-2, 5], [-60, -80], [200, 0]]) expect(will_wischen(quer, laengs), `${quer}, ${laengs}`).toBe(true);
});
it('wer steil nach unten zieht, lädt weiter neu, und zwar bevor sich Safari nach zehn Pixeln entscheidet', () => {
	for (const [quer, laengs] of [[0, 8], [1, 9], [3, 10], [2, 40], [-20, 60], [0, -30]]) expect(will_wischen(quer, laengs), `${quer}, ${laengs}`).toBe(false);
	// Eine Bewegung kommt je Bild, und schnell gezogen sind das fünf bis sieben Pixel. Die erste muss genügen, die zweite käme zu spät.
	for (const je of [1, 2, 3, 5, 6, 7, 9]) {
		const erste = Array.from({ length: 20 }, (_, i) => (i + 1) * je).find((y) => !will_wischen(0, y))!;
		expect(erste, `${je} px je Bewegung`).toBeLessThan(10);
	}
});
it('vorn liegt, was dem Gerollten am nächsten ist, auch am Rand und mitten im Gummiband', () => {
	const stellen = [0, 393, 786];
	expect([-40, 0, 190, 200, 393, 580, 600, 786, 830].map((x) => liegt_vorn(stellen, x))).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2]);
	expect(liegt_vorn([], 0)).toBe(0);
});
it('gewischt wird nur, wo die Blätter nebeneinander liegen. Am Mac wechselt die Leiste, auch wenn ein Schild über den Rand ragt', () => {
	expect([[0, 393, 786], [0, 500], [0, 0, 0], [0], []].map((l) => liegen_nebeneinander(l))).toEqual([true, true, false, false, false]);
	expect(hausbild, 'an der Breite des Inhalts ist es nicht zu erkennen').not.toContain('scrollWidth');
});
