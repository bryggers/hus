/** Welcher Raum auf seiner Seite ein Stück vom Grundriss zeigt, und was ein Tipp darauf tut. Davon hängt auch ab, ob ein Tipp in den Plan hineinfährt oder schiebt. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Grundriss } from '#lib/grundriss';
import type { Haus } from '#lib/haus';
import type { Leuchte } from '#lib/leuchten';
import { blatt_mit, plan_im_raum, sicht_auf } from '#lib/raumplan';
import { im_browser } from './browser';
import { g, h, r } from './hilfe';

const leuchte = (id: string, raum: string, werte: Partial<Leuchte> = {}): Leuchte => ({ id, lampe: id, raum, ort: [0.5, 0.5], weite: 2, lumen: 800, ...werte });
const GRUNDRISS: Grundriss = {
	etagen: {
		eg: { raeume: { kueche: { feld: [[0, 0, 4, 4]] }, flur: { feld: [[4.2, 0, 2, 4]] }, keller: { feld: [[6.4, 0, 3, 4]] }, bad: { feld: [[9.6, 0, 2, 2]] } }, kameras: [{ id: 'camera.keller', ort: [7, 1], blick: 180 }] },
		draussen: { raeume: { garten: { feld: [[-5, -5, 20, 20]], boden: true }, boden: { feld: [[0, 0, 9, 4]], dach: 'quer' } } }
	}
};
const haus = (leuchten: Leuchte[]): Haus =>
	h([g('light.k', 'licht', { raum: 'kueche' }), g('light.b', 'licht', { raum: 'boden' }), g('light.f', 'licht', { raum: 'flur' }), g('camera.keller', 'kamera', { raum: 'keller' })], [r('kueche'), r('flur'), r('keller'), r('bad'), r('garten', { etage: 'draussen' }), r('boden', { etage: 'draussen' })], {
		etagen: [{ id: 'eg', name: 'Unten', art: 'haus', rang: 0 }, { id: 'draussen', name: 'Draußen', art: 'draussen', rang: -90 }],
		grundriss: GRUNDRISS,
		leuchten
	});

describe('Der Plan auf der Seite eines Raums', () => {
	const l = haus([leuchte('light.k', 'kueche'), leuchte('light.b', 'boden'), leuchte('light.f', 'flur', { ort: undefined })]);
	it('steht in jedem Raum mit Wänden, auch in einem Bad ohne Lampe', () => {
		expect(['kueche', 'flur', 'keller', 'bad'].map((x) => plan_im_raum(l, x))).toEqual(['eg', 'eg', 'eg', 'eg']);
	});
	it('zeigt nie nur ein Dach, und einen Raum, den es nicht gibt, auch nicht', () => {
		expect([plan_im_raum(l, 'boden'), plan_im_raum(l, 'nirgends')]).toEqual([null, null]);
	});
	it('zeigt die nach außen geöffnete Haustür auch im Ausschnitt des Flurs', () => {
		const grundriss: Grundriss = { etagen: { eg: { raeume: { flur: { feld: [[0.3, 0.3, 2, 4]] }, bad: { feld: [[2.5, -2, 3, 7]] } }, tueren: [{ feld: [0.8, 0, 1, 0.3], auf: 'n' }] } } };
		const b = blatt_mit({ ...l, grundriss }, 'flur')!;
		const [, y, , hoch] = sicht_auf(b, b.zimmer.find((z) => z.id === 'flur')!);
		expect(y).toBeLessThan(-1.04);
		expect(y + hoch).toBeGreaterThanOrEqual(4.59);
	});
	it('bleibt im Blatt', () => {
		const b = blatt_mit(l, 'flur')!;
		const [x, y, breit, hoch] = sicht_auf(b, b.zimmer.find((z) => z.raum?.id === 'flur')!);
		const [bx, by, bb, bt] = b.rahmen;
		expect([x >= bx, y >= by, x + breit <= bx + bb + 1e-9, y + hoch <= by + bt + 1e-9]).toEqual([true, true, true, true]);
	});

	describe('Was darauf anzutippen ist', () => {
		const browser = im_browser();
		let seite: (raum: string, mit_kameras: boolean) => { plan: string | null; punkte: number; kamera: boolean; satz: string | null };
		beforeAll(async () => {
			const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
			const { default: Raumplan } = await browser.laden<{ default: never }>('/src/lib/components/Raumplan.svelte');
			seite = (raum, mit_kameras) => {
				const html = render(Raumplan, { props: { raum, live: { haus: l, geprueft: true }, mit_kameras } } as never).body;
				return { plan: /data-bild="plan:(\w+)"/.exec(html)?.[1] ?? null, punkte: html.split(/class="punkt[ "]/).length - 1, kamera: html.includes('class="kamera'), satz: /<p class="fuss[^>]*>([^<]*)</.exec(html)?.[1] ?? null };
			};
		});
		it('eine Lampe, und das steht darunter', () => {
			expect(seite('kueche', true)).toEqual({ plan: 'eg', punkte: 1, kamera: false, satz: 'Ein Tipp auf eine Lampe schaltet sie.' });
		});
		it('eine Kamera nur für die, die ihr Bild sehen dürfen. Für die anderen ist der Plan nur zum Ansehen', () => {
			expect(seite('keller', true)).toEqual({ plan: 'eg', punkte: 0, kamera: true, satz: 'Ein Tipp auf die Kamera zeigt sie groß.' });
			expect(seite('keller', false)).toEqual({ plan: 'eg', punkte: 0, kamera: false, satz: null });
		});
		it('nichts, wo keine Lampe ist oder niemand weiß, wo sie hängt', () => {
			for (const raum of ['bad', 'flur']) expect(seite(raum, true), raum).toEqual({ plan: 'eg', punkte: 0, kamera: false, satz: null });
		});
		it('unter einem Dach steht kein Plan', () => expect(seite('boden', true)).toEqual({ plan: null, punkte: 0, kamera: false, satz: null }));
	});
});
