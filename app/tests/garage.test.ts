/** Was sich an einer Garage oder einem Schuppen eine Wand teilt, wenn niemand sagt, wo es sitzt. */
import { expect, it } from 'vitest';
import { schneidet, type Rechteck } from '#lib/flaechen';
import type { Geraet } from '#lib/haus';
import { lageplan } from '#lib/vorschlag';
import { g, h, r } from './hilfe';

const garage = r('garage', { name: 'Garage' });
const plan = (...l: Geraet[]) => lageplan(h(l, [garage]), [garage], null, () => 'garage');
const tor = (id: string) => g(`cover.${id}`, 'tor', { raum: 'garage', name: id });
const offen = (id: string, form: 'tuer' | 'fenster') => g(`binary_sensor.${id}`, 'oeffnung', { raum: 'garage', name: id, form });

it.each([1, 2, 3, 4])('%i Tore, Türen und Fenster liegen nie aufeinander und bleiben an der Garage', (n) => {
	const nr = Array.from({ length: n }, (_, i) => String(i + 1));
	const p = plan(...nr.map((i) => tor(`tor_${i}`)), ...nr.map((i) => offen(`tuer_${i}`, 'tuer')), ...nr.map((i) => offen(`fenster_${i}`, 'fenster')));
	const [x, y, b, t] = p.raeume.garage.feld[0];
	for (const [l, von, lang, q] of [[p.tore!, x, b, 0], [p.tueren!, y, t, 1], [p.fenster!, y, t, 1]] as const) {
		const felder = l.map((o) => o.feld as Rechteck);
		expect(felder).toHaveLength(n);
		for (const [i, a] of felder.entries()) {
			expect([a[q] >= von, a[q] + a[q + 2] <= von + lang + 0.001, a[q + 2] > 0.5]).toEqual([true, true, true]);
			for (const c of felder.slice(i + 1)) expect(schneidet(a, c)).toBe(false);
		}
	}
	expect(p.tore!.map((o) => o.id)).toEqual(nr.map((i) => `cover.tor_${i}`));
});
