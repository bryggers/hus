/** Das Licht auf dem Boden, Bild für Bild: Es läuft seinem Ziel nach und kommt immer dort an. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Leinwand } from '#lib/leinwand';
import type { Schein } from '#lib/schein';

/** Eine Leinwand, die nur festhält, was gemalt wurde, und eine Uhr, die Bild für Bild weitergeht. */
let jetzt = 0;
let naechste: Map<number, (zeit: number) => void>;
let gemalt: Uint8ClampedArray | null;
const leinwand = () =>
	({
		width: 300,
		height: 150,
		getContext: () => ({
			createImageData: (b: number, h: number) => ({ data: new Uint8ClampedArray(b * h * 4) }),
			putImageData: (x: { data: Uint8ClampedArray }) => (gemalt = x.data.slice()),
			clearRect: () => (gemalt = null)
		})
	}) as unknown as HTMLCanvasElement;
const licht = (wert: number, b = 4, h = 4): Schein => ({ r: { b, h } as Schein['r'], e: new Float32Array(b * h).fill(wert) });

beforeEach(() => {
	let nr = 0;
	[jetzt, naechste, gemalt] = [1000, new Map(), null];
	vi.spyOn(performance, 'now').mockImplementation(() => jetzt);
	vi.stubGlobal('requestAnimationFrame', (f: (zeit: number) => void) => (naechste.set(++nr, f), nr));
	vi.stubGlobal('cancelAnimationFrame', (n: number) => naechste.delete(n));
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});
/** Erst die Eingabe, dann die bestellten Aufrufe, mit der Zeit vom Anfang des Bilds. */
function bild(eingabe?: () => void) {
	const anfang = jetzt;
	jetzt += 1;
	eingabe?.();
	const l = [...naechste.values()];
	naechste.clear();
	for (const f of l) f(anfang);
	jetzt = anfang + 1000 / 60;
}
const bilder = (n: number) => { for (let i = 0; i < n; i++) bild(); };
const deckkraft = () => gemalt?.[3] ?? 0;

it('eine Änderung ist nach einer Drittelsekunde da, ohne Sprung am Anfang, und danach ist Ruhe', () => {
	const [l, c] = [new Leinwand(), leinwand()];
	l.zeigen(c, licht(0), 'dunkel', true);
	bild(() => l.zeigen(c, licht(1), 'dunkel', false));
	expect(deckkraft()).toBeLessThan(40);
	bilder(20);
	l.zeigen(leinwand(), licht(1), 'dunkel', true);
	const soll = deckkraft();
	bilder(60);
	expect(Math.abs(deckkraft() - soll)).toBeLessThanOrEqual(1);
	expect(naechste.size).toBe(0);
});
it('ändert sich in jedem Bild etwas, etwa beim Ziehen, bleibt es dicht dahinter', () => {
	const [l, c] = [new Leinwand(), leinwand()];
	l.zeigen(c, licht(0), 'dunkel', true);
	for (let n = 1; n <= 60; n++) bild(() => l.zeigen(c, licht(n / 60), 'dunkel', false));
	const unterwegs = deckkraft();
	l.zeigen(leinwand(), licht(0.8), 'dunkel', true);
	expect(unterwegs).toBeGreaterThan(deckkraft());
});
it('kehrt es unterwegs um, geht es vom Stand am Bildschirm aus weiter, und aus ist ganz aus', () => {
	const [l, c] = [new Leinwand(), leinwand()];
	l.zeigen(c, licht(0), 'dunkel', true);
	bild(() => l.zeigen(c, licht(1), 'dunkel', false));
	bilder(5);
	const mitten = deckkraft();
	expect(mitten).toBeGreaterThan(20);
	bild(() => l.zeigen(c, licht(0), 'dunkel', false));
	expect(Math.abs(deckkraft() - mitten)).toBeLessThan(50);
	bilder(80);
	expect(deckkraft()).toBe(0);
});
it('andere Größe, anderes Thema, kein Licht: nichts bleibt stehen', () => {
	const [l, c] = [new Leinwand(), leinwand()];
	l.zeigen(c, licht(1), 'dunkel', true);
	l.zeigen(c, licht(1, 6, 5), 'dunkel', false);
	expect([c.width, c.height]).toEqual([6, 5]);
	bilder(80);
	expect(gemalt).toHaveLength(6 * 5 * 4);
	const dunkel = gemalt![2];
	l.zeigen(c, licht(1, 6, 5), 'hell', false);
	bilder(3);
	expect(gemalt![2]).not.toBe(dunkel);
	l.zeigen(c, null, 'hell', false);
	expect(gemalt).toBeNull();
	// Und geht danach wieder an.
	bild(() => l.zeigen(c, licht(1, 6, 5), 'hell', false));
	bilder(30);
	expect(deckkraft()).toBeGreaterThan(20);
	l.beenden();
	expect(naechste.size).toBe(0);
});
