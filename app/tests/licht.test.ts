/** Licht im Grundriss: Wände halten auf, offene Türen lassen durch, und die Schrift darauf bleibt lesbar. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import spielhaus from '../werkzeuge/spielhaus.json';
import type { Punkt, Rechteck } from '#lib/flaechen';
import { blaetter, type Blatt, type Grundriss } from '#lib/grundriss';
import type { Etage, Geraet } from '#lib/haus';
import { abstand, angehaengt, auf_dem_blatt, aufgeteilt, beide, geaendert, getroffen, helligkeiten, im_zimmer, lumen_vorschlag, ohne_gescheitertes, platz_bei, quellen, weite_vorschlag, zerlegen, type Lampenteil, type Leuchte, type Leuchtenaenderung, type Leuchtenplan } from '#lib/leuchten';
import { abfall, karte, mittel, raster, strom, zaehlen, type Raster } from '#lib/licht';
import { boden, css, E_VOLL, GRUND, GRUND_AN_DER_WAND, kontrast, moebel, schrift, STUFEN, tabelle, type RGB, type Thema } from '#lib/lichtfarben';
import { beleuchten, lage, schein, type Schein } from '#lib/schein';
import { g, h, r, rechenzeit } from './hilfe';
import { GEDULD, gewuerfelt } from './zufall';

const EG: Etage = { id: 'eg', name: 'Unten', art: 'haus', rang: 0 };
/** Zwei Zimmer nebeneinander, dazwischen eine Wand mit Tür. Links hängt eine Lampe, rechts nicht. */
const ZWEI: Grundriss = {
	wand: 0.3,
	etagen: { eg: { raeume: { a: { feld: [[0.3, 0.3, 4, 4]] }, b: { feld: [[4.45, 0.3, 4, 4]] } }, tueren: [{ feld: [4.3, 1.8, 0.15, 1], band: 'n', auf: 'o', id: 'binary_sensor.tuer' }], fenster: [], moebel: [] } }
};
const zwei = (tuer: 'zu' | 'offen', leuchten: Partial<Leuchte>[] = [{}], an = 100, dazu: Geraet[] = []) => {
	const haus = h([g('light.l', 'licht', { raum: 'a', an: an > 0, hell: an }), g('binary_sensor.tuer', 'oeffnung', { raum: 'a', form: 'tuer', innen: true, stand: tuer }), ...dazu], [r('a'), r('b')], {
		etagen: [EG],
		grundriss: ZWEI,
		leuchten: leuchten.map((l, i) => ({ id: i ? `light.l_${i}` : 'light.l', lampe: 'light.l', an: an > 0, hell: an, lumen: 800, weite: 3, ort: [0.5, 0.5] as Punkt, ...l }))
	});
	return { haus, blatt: blaetter(haus)[0] };
};
const bei = (x: ReturnType<typeof schein>, feld: Rechteck) => mittel(x.r, x.e, feld);
const [A, B]: Rechteck[] = [[0.3, 0.3, 4, 4], [4.45, 0.3, 4, 4]];

describe('Licht in Schritten', () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		// Nach jedem Schritt ist das Zeitbudget aufgebraucht.
		let jetzt = 0;
		vi.spyOn(performance, 'now').mockImplementation(() => (jetzt += 7));
	});
	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it('übergibt nur das fertige Bild, Feld für Feld wie am Stück', () => {
		const { haus, blatt } = zwei('offen', [{ weite: 5 }, { ort: undefined }, { ort: [0.2, 0.3], bis: [0.7, 0.3] }]);
		const bilder: Schein[] = [];
		beleuchten(blatt, haus, lage(blatt, haus), (s) => bilder.push(s));
		expect(bilder).toHaveLength(0);
		vi.advanceTimersToNextTimer();
		expect(bilder).toHaveLength(0);
		vi.runAllTimers();
		expect(bilder).toHaveLength(1);
		const so = schein(structuredClone(blatt), haus);
		expect(new Uint8Array(bilder[0].e.buffer)).toEqual(new Uint8Array(so.e.buffer));
		expect(bilder[0].r.raum).toEqual(so.r.raum);
	});

	it('verwirft einen begonnenen Auftrag, auch wenn danach eine andere Türstellung kommt', () => {
		const { haus, blatt } = zwei('offen', [{ weite: 5 }]);
		const zu = zwei('zu', [{ weite: 5 }]).haus;
		const bilder: Schein[] = [];
		const abbrechen = beleuchten(blatt, haus, lage(blatt, haus), (s) => bilder.push(s));
		vi.advanceTimersToNextTimer();
		abbrechen?.();
		beleuchten(blatt, zu, lage(blatt, zu), (s) => bilder.push(s));
		vi.runAllTimers();
		expect(bilder).toHaveLength(1);
		expect(bei(bilder[0], B)).toBe(0);
	});

	it('zeigt dasselbe Licht bei Rückkehr sofort, nach dem Dimmen aber kein altes Bild', () => {
		const { haus, blatt } = zwei('zu', [{ lumen: 777 }]);
		const zeigen = vi.fn();
		beleuchten(blatt, haus, lage(blatt, haus), zeigen);
		vi.runAllTimers();
		const bild = zeigen.mock.calls[0][0];
		expect(zeigen).toHaveBeenCalledWith(bild, false);
		zeigen.mockClear();
		beleuchten(blatt, haus, lage(blatt, haus), zeigen);
		expect(zeigen).toHaveBeenCalledWith(bild, true);
		expect(vi.getTimerCount()).toBe(0);
		const weniger = zwei('zu', [{ lumen: 777 }], 30).haus;
		zeigen.mockClear();
		beleuchten(blatt, weniger, lage(blatt, weniger), zeigen);
		expect(zeigen).not.toHaveBeenCalled();
		vi.runAllTimers();
		expect(bei(zeigen.mock.calls[0][0], A)).toBeLessThan(bei(bild, A));
	});
});

describe('Wohin das Licht fällt', () => {
	it('am hellsten an der Lampe, nach außen immer weniger', () => {
		for (let t = 0; t < 1; t += 0.05) expect(abfall(t)).toBeGreaterThan(abfall(t + 0.05));
		const { haus, blatt } = zwei('zu');
		const s = schein(blatt, haus);
		const l = [2.3, 2.9, 3.5, 4.1].map((x) => bei(s, [x - 0.1, 2.2, 0.2, 0.2]));
		for (const [i, w] of l.slice(1).entries()) expect(w).toBeLessThan(l[i]);
	});
	it('eine geschlossene Tür hält es auf, durch eine offene fällt es hinüber, aber nicht um die Ecke', () => {
		const [zu, auf] = (['zu', 'offen'] as const).map((t) => { const { haus, blatt } = zwei(t, [{ weite: 5 }]); return schein(blatt, haus); });
		expect(bei(zu, B)).toBe(0);
		expect(bei(auf, [4.6, 2, 0.6, 0.6])).toBeGreaterThan(0.02);
		// Gegenüber der Tür heller als in der Ecke daneben.
		expect(bei(auf, [4.6, 2, 0.6, 0.6])).toBeGreaterThan(5 * bei(auf, [4.6, 0.4, 0.4, 0.4]));
		// Der eigene Raum wird dadurch nicht heller.
		expect(bei(auf, A)).toBeLessThanOrEqual(bei(zu, A) * 1.02);
	});
	it('doppelt so viele Lumen sind doppelt so hell, und wer weiter streut, ist in der Mitte schwächer', () => {
		const hell = (l: Partial<Leuchte>, feld: Rechteck) => { const { haus, blatt } = zwei('zu', [l]); return bei(schein(blatt, haus), feld); };
		const mitte: Rechteck = [2.2, 2.2, 0.2, 0.2];
		expect(hell({ lumen: 1600 }, A) / hell({}, A)).toBeCloseTo(2, 2);
		expect(hell({ weite: 1 }, mitte)).toBeGreaterThan(2 * hell({ weite: 3 }, mitte));
		expect(hell({ weite: 1.2 }, A) / hell({ weite: 1.9 }, A)).toBeCloseTo(1, 1);
	});
	it('gedimmt wird es dunkler, aus ist es dunkel', () => {
		const l = [0, 5, 30, 60, 100].map((an) => { const { haus, blatt } = zwei('zu', [{}], an); return bei(schein(blatt, haus), A); });
		expect(l[0]).toBe(0);
		for (const [i, w] of l.slice(1).entries()) expect(w).toBeGreaterThan(l[i]);
		expect(strom(50)).toBeLessThan(0.5);
		expect(strom(100)).toBe(1);
	});
	it('hängt sie in der Wand, leuchtet sie in ihren Raum, steht sie nebenan, dann dort', () => {
		const { haus, blatt } = zwei('zu', [{ ort: [1.01, 0.1] }]);
		const wand = schein(blatt, haus);
		expect(bei(wand, A)).toBeGreaterThan(0);
		expect(bei(wand, B)).toBe(0);
		const { haus: h2, blatt: b2 } = zwei('zu', [{ ort: [1.5, 0.5] }]);
		const drueben = schein(b2, h2);
		expect(bei(drueben, A)).toBe(0);
		expect(bei(drueben, B)).toBeGreaterThan(0);
	});
	it('ein Band leuchtet über seine ganze Länge gleich, und zusammen so viel wie ein Punkt', () => {
		const { haus, blatt } = zwei('zu', [{ ort: [0.2, 0.5], bis: [0.8, 0.5], weite: 1.2 }]);
		const s = schein(blatt, haus);
		const [links, mitte, rechts] = [1.6, 2.3, 3].map((x) => bei(s, [x - 0.1, 2.2, 0.2, 0.2]));
		expect(links).toBeCloseTo(rechts, 1);
		expect(mitte / links).toBeLessThan(1.5);
		const { haus: h2, blatt: b2 } = zwei('zu', [{ weite: 1.2 }]);
		expect(bei(s, A) / bei(schein(b2, h2), A)).toBeCloseTo(1, 1);
	});
	it('je mehr zusammen an ist, desto heller wird der ganze Raum, auch in der Ecke', () => {
		const viele = [[0.3, 0.3], [0.7, 0.3], [0.5, 0.7]].map((ort) => ({ ort: ort as Punkt, weite: 1 }));
		const ecke: Rechteck = [0.4, 3.7, 0.4, 0.4];
		const [eine, drei] = [viele.slice(0, 1), viele].map((l) => { const { haus, blatt } = zwei('zu', l); return bei(schein(blatt, haus), ecke); });
		expect(eine).toBeGreaterThan(0);
		expect(drei / eine).toBeCloseTo(3, 1);
	});
	it('unter die Wände reicht es ein Stück, aber nicht hindurch', () => {
		const { haus, blatt } = zwei('zu', [{ ort: [0.95, 0.5] }]);
		const { r: feld, e } = schein(blatt, haus);
		const am = (x: number) => e[Math.floor((3 - feld.y) / feld.s) * feld.b + Math.floor((x - feld.x) / feld.s)];
		expect(am(4.33)).toBeGreaterThan(0);
		expect(am(4.6)).toBe(0);
	});
});

describe('Der Garten und die Garage', () => {
	const DRAUSSEN: Etage = { id: 'draussen', name: 'Draußen', art: 'draussen', rang: -1 };
	const plan: Grundriss = { etagen: { draussen: { raeume: { garten: { feld: [[0, 0, 16, 12]], boden: true }, garage: { feld: [[4, 4, 5, 4]], wand: 0.2 } }, tore: [{ feld: [9, 5, 0.2, 2.4], id: 'cover.tor' }], tueren: [], fenster: [], moebel: [] } } };
	const mit = (stand: 'zu' | 'offen', weg = false) => {
		const haus = h([g('light.g', 'licht', { raum: 'garage', an: true, hell: 100 }), g('cover.tor', 'tor', { raum: 'garage', stand: weg ? null : stand, weg })], [r('garten', { etage: 'draussen' }), r('garage', { etage: 'draussen' })], { etagen: [DRAUSSEN], grundriss: plan, leuchten: [{ id: 'light.g', lampe: 'light.g', lumen: 3000, weite: 5, ort: [0.7, 0.5] }] });
		return schein(blaetter(haus)[0], haus);
	};
	it('steht das Tor offen, liegt Licht auf der Einfahrt, sonst nicht. Meldet es sich nicht, behauptet Hus nichts', () => {
		const davor: Rechteck = [9.5, 5.4, 1.5, 1.5];
		expect(bei(mit('offen'), davor)).toBeGreaterThan(0.01);
		expect(bei(mit('zu'), davor)).toBe(0);
		expect(bei(mit('zu', true), davor)).toBe(0);
	});
	it('eine Lampe an der einen Seite eines Hauses macht es auf der anderen nicht hell, auch unter einem Dach', () => {
		for (const dach of [{}, { dach: 'laengs' as const }]) {
			const haus = h([g('light.w', 'licht', { raum: 'garten', an: true, hell: 100 })], [r('garten', { etage: 'draussen' }), r('haus', { etage: 'draussen' })], { etagen: [DRAUSSEN], grundriss: { etagen: { draussen: { raeume: { garten: { feld: [[0, 0, 16, 16]], boden: true }, haus: { feld: [[6, 4, 3, 8]], wand: 0.2, ...dach } }, tueren: [], fenster: [], moebel: [] } } }, leuchten: [{ id: 'light.w', lampe: 'light.w', lumen: 2000, weite: 6, ort: [5.6 / 16, 0.5] }] });
			const s = schein(blaetter(haus)[0], haus);
			expect(bei(s, [4.6, 7.5, 0.5, 1])).toBeGreaterThan(0.1);
			expect(bei(s, [9.4, 7.5, 0.5, 1])).toBe(0);
		}
	});
	it('weiß niemand, wo die Gartenlampe hängt, leuchtet sie im Garten und nicht in der Garage, wo alles aus ist', () => {
		for (const garage of [[8, 4, 5, 4], [5, 3, 6, 6], [1, 1, 13, 7]] as Rechteck[]) {
			const haus = h([g('light.w', 'licht', { raum: 'garten', an: true, hell: 100 })], [r('garten', { etage: 'draussen' }), r('garage', { etage: 'draussen' })], { etagen: [DRAUSSEN], grundriss: { etagen: { draussen: { raeume: { garten: { feld: [[0, 0, 16, 12]], boden: true }, garage: { feld: [garage], wand: 0.2 } }, tueren: [], fenster: [], moebel: [] } } }, leuchten: [{ id: 'light.w', lampe: 'light.w', lumen: 1200, weite: 3.3 }] });
			const s = schein(blaetter(haus)[0], haus);
			expect(bei(s, garage)).toBe(0);
			expect(s.e.some((x) => x > 0.1)).toBe(true);
		}
	});
	it('im Freien wirft nichts das Licht zurück: Der Garten bleibt fern der Lampe dunkel', () => {
		const haus = h([g('light.w', 'licht', { raum: 'garten', an: true, hell: 100 })], [r('garten', { etage: 'draussen' })], { etagen: [DRAUSSEN], grundriss: { etagen: { draussen: { raeume: { garten: { feld: [[0, 0, 16, 12]], boden: true } }, tueren: [], fenster: [], moebel: [] } } }, leuchten: [{ id: 'light.w', lampe: 'light.w', lumen: 2000, weite: 2, ort: [0.2, 0.2] }] });
		const s = schein(blaetter(haus)[0], haus);
		expect(bei(s, [3, 2.2, 0.4, 0.4])).toBeGreaterThan(0.1);
		expect(bei(s, [12, 9, 2, 2])).toBe(0);
	});
	it('zwei Wandleuchten dicht beieinander laufen draußen ineinander, in der Garage addieren sie sich', () => {
		const mit = (raum: 'garten' | 'garage', ...orte: Punkt[]) => {
			const ids = orte.map((_, i) => `light.${i}`);
			const haus = h(ids.map((id) => g(id, 'licht', { raum, an: true, hell: 100 })), [r('garten', { etage: 'draussen' }), r('garage', { etage: 'draussen' })], { etagen: [DRAUSSEN], grundriss: plan, leuchten: orte.map((ort, i) => ({ id: ids[i], lampe: ids[i], lumen: 750, weite: 2, ort })) });
			return schein(blaetter(haus)[0], haus);
		};
		const [links, rechts]: Punkt[] = [[2 / 16, 10 / 12], [2.9 / 16, 10 / 12]];
		const [dazwischen, daneben]: Rechteck[] = [[2.35, 9.9, 0.2, 0.2], [0.9, 9.9, 0.2, 0.2]];
		const [eine, beide_an] = [mit('garten', links), mit('garten', links, rechts)];
		const mal = bei(beide_an, dazwischen) / bei(eine, dazwischen);
		expect(mal).toBeGreaterThan(1.3);
		expect(mal).toBeLessThan(1.5);
		expect(bei(beide_an, dazwischen), 'nicht heller als direkt an einer').toBeLessThan(1.1 * bei(eine, [1.9, 9.9, 0.2, 0.2]));
		expect(bei(mit('garten', rechts), daneben)).toBeLessThan(0.1 * bei(eine, daneben));
		expect(bei(beide_an, daneben), 'wo nur eine hinreicht, ändert sich nichts').toBeCloseTo(bei(eine, daneben), 1);
		const drin: Rechteck = [6.4, 5.9, 0.2, 0.2];
		expect(bei(mit('garage', [0.45, 0.5], [0.55, 0.5]), drin) / bei(mit('garage', [0.45, 0.5]), drin)).toBeCloseTo(2, 0);
	});
});

describe('Welche Leuchten es gibt', () => {
	const t = (id: string, ...mittel: Lampenteil[]): Lampenteil => ({ id, name: id, mittel });
	const flur = t('light.flur', t('light.vorn', t('light.v1'), t('light.v2'), t('light.v3')), t('light.gang', t('light.g1'), t('light.g2')));
	it('ohne Platz ist eine Lampe eine, mit so viel Licht, wie Leuchtmittel in ihr stecken', () => {
		expect(zerlegen(flur, 'licht-strahler', {})).toEqual([{ id: 'light.flur', lampe: 'light.flur', lumen: 5 * lumen_vorschlag('licht-strahler'), weite: weite_vorschlag(2000, 'licht-strahler') }]);
	});
	it('hat etwas in ihr einen eigenen Platz, zerfällt sie bis dorthin und nicht weiter', () => {
		const l = zerlegen(flur, 'licht-strahler', { 'light.vorn': { ort: [0.2, 0.2] }, 'light.g2': { ort: [0.8, 0.8], lumen: 90 } });
		expect(l.map((x) => [x.id, x.lampe, x.lumen, !!x.ort])).toEqual([['light.vorn', 'light.flur', 1200, true], ['light.g1', 'light.flur', 400, false], ['light.g2', 'light.flur', 90, true]]);
	});
	it('steht an der Lampe selbst einer, gilt der, auch wenn unten noch etwas eingetragen ist', () => {
		expect(zerlegen(flur, 'licht-decke', { 'light.flur': { ort: [0.5, 0.5], weite: 2 }, 'light.v1': { ort: [0, 0] } }).map((x) => x.id)).toEqual(['light.flur']);
	});
	it('mehr Leuchtkraft reicht weiter, ein Schrank weniger weit als eine Decke, ein unbekanntes Symbol geht auch', () => {
		expect(weite_vorschlag(1600, 'licht-decke')).toBeGreaterThan(weite_vorschlag(400, 'licht-decke'));
		expect(weite_vorschlag(800, 'licht-schrank')).toBeLessThan(weite_vorschlag(800, 'licht-decke'));
		for (const s of ['constructor', '__proto__', 'gibt-es-nicht', '']) expect(weite_vorschlag(lumen_vorschlag(s), s)).toBeGreaterThan(1);
	});
	it('hängen mehrere an einem Schalter, leuchtet jede so hell wie eine allein', () => {
		const hell = (l: Partial<Leuchte>, feld: Rechteck) => { const { haus, blatt } = zwei('zu', [{ weite: 1, ...l }]); return bei(schein(blatt, haus), feld); };
		const [links, rechts]: Rechteck[] = [[1.2, 2.2, 0.2, 0.2], [3.2, 2.2, 0.2, 0.2]];
		const beide = { ort: [0.25, 0.5] as Punkt, weitere: [[0.75, 0.5]] as Punkt[] };
		expect(hell(beide, links) / hell({ ort: [0.25, 0.5] }, links)).toBeCloseTo(1, 1);
		expect(hell(beide, rechts)).toBeCloseTo(hell(beide, links), 1);
		const { haus, blatt } = zwei('zu', [beide]);
		expect(getroffen(quellen(haus, blatt), [3.4, 2.3], 0.5)).toMatchObject({ stelle: 1 });
	});
	it('aufgeteilt kommt jedes Leuchtmittel an seine Stelle, das Band entlang oder nebeneinander, und keins auf ein anderes', () => {
		const [p, q, w]: Punkt[] = [[1, 1], [4, 1], [6, 2]];
		expect(aufgeteilt([{ ort: p }, { ort: q }, { ort: w }], 3)).toEqual([p, q, w]);
		expect(aufgeteilt([{ ort: p, bis: q }], 3)).toEqual([[1.5, 1], [2.5, 1], [3.5, 1]]);
		for (const [stellen, mittel] of [[[{ ort: p }], 3], [[{ ort: p }, { ort: q }], 6], [[{ ort: p }, { ort: q }], 5], [[{ ort: p }, { ort: q }, { ort: w }], 2]] as const) {
			const l = aufgeteilt([...stellen], mittel);
			expect(l).toHaveLength(mittel);
			for (const [i, x] of l.entries()) {
				expect(Math.min(...stellen.map((s) => abstand(s, x)))).toBeLessThan(0.7);
				for (const y of l.slice(i + 1)) expect(Math.hypot(x[0] - y[0], x[1] - y[1])).toBeGreaterThan(0.25);
			}
		}
		// Drei an einer Stelle stehen um sie herum.
		expect(aufgeteilt([{ ort: p }], 3)[1]).toEqual(p);
	});
	it('ohne Platz leuchtet sie von dort, wo der Plan Lampen vorsieht, und zusammen nicht mehr als sonst', () => {
		const haus = h([g('light.x', 'licht', { raum: 'wohnzimmer', an: true, hell: 100 })], [r('wohnzimmer')], { etagen: [EG], grundriss: spielhaus.einstellungen.grundriss as unknown as Grundriss, leuchten: [{ id: 'light.x', lampe: 'light.x', lumen: 1000, weite: 2 }] });
		const blatt = blaetter(haus)[0];
		const [q] = quellen(haus, blatt);
		expect(q.stellen.map((s) => s.ort)).toEqual([[3.8, 2], [3, 6.4]]);
		expect(schein(blatt, haus).e.some((w) => w > 0)).toBe(true);
	});
	it('hängt sie in einem anderen Raum als dem, zu dem sie gehört, zählt der, in dem sie hängt', () => {
		const { haus, blatt } = zwei('zu', [{ raum: 'b', ort: [0.5, 0.5] }]);
		expect(quellen(haus, blatt)[0].stellen[0].ort).toEqual([6.45, 2.3]);
		const s = schein(blatt, haus);
		expect([bei(s, A), bei(s, B) > 0]).toEqual([0, true]);
		// Gehört die Lampe später zu einem anderen Raum, bleibt sie im Plan, wo sie ist.
		const woanders = { ...haus, geraete: { ...haus.geraete, 'light.l': { ...haus.geraete['light.l'], raum: 'b' } } };
		expect(quellen(woanders, blatt)[0].stellen[0].ort).toEqual([6.45, 2.3]);
		// Gibt es den Raum auf dem Plan nicht mehr, ist sie nicht zu sehen, statt irgendwo aufzutauchen.
		expect(quellen({ ...haus, leuchten: haus.leuchten.map((l) => ({ ...l, raum: 'weg' })) }, blatt)).toEqual([]);
	});
	it('beim Loslassen gehört ein Platz zum Raum darunter, in der Wand zum bisherigen', () => {
		const { blatt } = zwei('zu');
		const [a, b] = blatt.zimmer;
		expect(platz_bei(blatt, [6.45, 2.3], a)).toEqual({ z: b, ort: [0.5, 0.5] });
		expect(platz_bei(blatt, [4.37, 2.3], a).z).toBe(a);
		expect(platz_bei(blatt, [4.37, 2.3], b).z).toBe(b);
		const plan = spielhaus.einstellungen.grundriss as unknown as Grundriss;
		const draussen = blaetter(h([], ['garten', 'garage', 'dachboden'].map((id) => r(id, { etage: 'draussen' })), { etagen: [{ id: 'draussen', name: 'Draußen', art: 'draussen', rang: -1 }], grundriss: plan }))[0];
		const bei_id = (id: string) => draussen.zimmer.find((x) => x.raum?.id === id)!;
		expect(platz_bei(draussen, [-4, 2], bei_id('garten')).z.raum?.id).toBe('garage');
		expect(platz_bei(draussen, [8, 11], bei_id('garage')).z.raum?.id).toBe('garten');
		// Auf dem Dach hängt nichts: Dort gehört sie weiter zum Garten.
		expect(platz_bei(draussen, [5, 4], bei_id('garten')).z.raum?.id).toBe('garten');
	});
	it('ein Platz bleibt im Raum, wo er war, auch wenn Hus das Haus neu aufteilt', () => {
		const l = ['Küche', 'Bad', 'Flur', 'Büro', 'HWR'].map((name, i) => r(name.toLowerCase(), { name, rang: i }));
		const wo = (raeume: typeof l) => { const z = blaetter(h([], raeume, { etagen: [EG] }))[0].zimmer.find((x) => x.raum?.id === 'büro')!; return { z, p: auf_dem_blatt(z, [0.25, 0.75]) }; };
		for (const { z, p } of [wo(l), wo(l.slice(1)), wo([...l, r('gast', { name: 'Gast' })])]) {
			expect(im_zimmer(z, p)).toEqual([0.25, 0.75]);
			expect(z.feld.some(([x, y, b, t]) => p[0] > x && p[0] < x + b && p[1] > y && p[1] < y + t)).toBe(true);
		}
	});
});

describe('Wie hell jedes Leuchtmittel ist', () => {
	const mit = (lampe: Partial<Geraet>, ...teile: Partial<Leuchte>[]) => Object.fromEntries(helligkeiten({ geraete: { 'light.g': g('light.g', 'licht', lampe) }, leuchten: teile.map((t, i) => ({ id: `light.${i}`, lampe: 'light.g', lumen: 1, weite: 1, ...t })) }));
	it('jedes für sich: Eins kann aus sein oder heller als die anderen', () => {
		expect(mit({ an: true, hell: 40 }, { an: true, hell: 10 }, { an: false, hell: null }, { an: true, hell: 80 }, { an: true, hell: 100, weg: true })).toEqual({ 'light.0': 10, 'light.1': 0, 'light.2': 80, 'light.3': 0 });
	});
	it('eben geschaltet, gilt schon die Lampe, noch bevor sich die Leuchtmittel melden', () => {
		const vorab = true as const;
		expect(mit({ an: true, hell: 70, vorab }, { an: false }, { an: true, hell: 10 })).toEqual({ 'light.0': 70, 'light.1': 70 });
		expect(mit({ an: false, hell: null, vorab }, { an: true, hell: 50 }, { an: true, hell: 50 })).toEqual({ 'light.0': 0, 'light.1': 0 });
		// Was sich nicht meldet, geht auch davon nicht an.
		expect(mit({ an: true, hell: 70, vorab }, { an: false }, { an: false, weg: true })).toEqual({ 'light.0': 70, 'light.1': 0 });
	});
	it('bleibt eins hängen, sieht man es, auch wenn die Gruppe schon „aus“ sagt', () => {
		expect(mit({ an: false, hell: null }, { an: false }, { an: true, hell: 80 })).toEqual({ 'light.0': 0, 'light.1': 80 });
		expect(mit({ an: true, hell: 60 }, { an: false }, { an: false })).toEqual({ 'light.0': 0, 'light.1': 0 });
		// Meldet sich keins, bleibt nur, was die Gruppe sagt.
		expect(mit({ an: true, hell: 60 }, { weg: true }, { weg: true })).toEqual({ 'light.0': 60, 'light.1': 60 });
	});
	it('was nicht dimmbar ist oder keine Helligkeit nennt, brennt voll; was sich nicht meldet, gar nicht', () => {
		expect(mit({ an: true, hell: null }, { id: 'light.g' })).toEqual({ 'light.g': 100 });
		expect(mit({ an: true, hell: null }, { an: true, hell: 30 })).toEqual({ 'light.0': 30 });
		expect(mit({ an: true, hell: 100, weg: true }, { id: 'light.g' })).toEqual({ 'light.g': 0 });
	});
});

describe('Antippen', () => {
	it('trifft die nächste, bei einem Band auch zwischen den Enden, und weit daneben keine', () => {
		expect(abstand({ ort: [0, 0], bis: [2, 0] }, [1, 0.5])).toBeCloseTo(0.5);
		expect(abstand({ ort: [0, 0], bis: [2, 0] }, [3, 0])).toBeCloseTo(1);
		const q = (id: string, ort: Punkt | undefined, x: number) => ({ leuchte: { id, lampe: id, lumen: 1, weite: 1, ...(ort ? { ort } : {}) }, raum: 0, je: 1, stellen: [{ ort: [x, 0] as Punkt, weite: 1 }] });
		const l = [q('a', [0, 0], 0), q('b', [0, 0], 0.3), q('mitte', undefined, 0.2)];
		expect(getroffen(l, [0.2, 0], 1)?.q.leuchte.id).toBe('b');
		expect(getroffen(l, [0.1, 0], 1)?.q.leuchte.id).toBe('a');
		expect(getroffen(l, [5, 0], 1)).toBeNull();
	});
});

describe('Ohne eigene Angaben', () => {
	it('sieht man auch eine gedimmte Lampe, heller ist mehr, und fünf davon sind nicht gleich taghell', () => {
		const mitte = (an: number, wie_viele = 1, lumen = 470) => { const { haus, blatt } = zwei('zu', Array.from({ length: wie_viele }, () => ({ ort: undefined, lumen })), an); return bei(schein(blatt, haus), A); };
		const l = [5, 30, 60, 100].map((an) => mitte(an));
		expect(l[0]).toBeGreaterThan(0.05);
		for (const [i, w] of l.slice(1).entries()) expect(w).toBeGreaterThan(l[i]);
		expect(mitte(10, 5, 100)).toBeLessThan(0.25);
		expect(mitte(0)).toBe(0);
	});
	it('auch ein Nachtlicht und eine ganz schwach gedimmte sieht man an ihrem Platz, sonst zählt die Leuchtkraft', () => {
		const darunter = (l: Partial<Leuchte>, an: number) => { const { haus, blatt } = zwei('zu', [l], an); return bei(schein(blatt, haus), [2.2, 2.2, 0.2, 0.2]); };
		for (const l of [{ lumen: 20, weite: 1 }, { lumen: 800, weite: 2.4 }]) for (const an of [1, 5]) expect(darunter(l, an), `${l.lumen} lm, ${an} %`).toBeGreaterThan(0.06);
		expect(darunter({ lumen: 20, weite: 1 }, 100)).toBeGreaterThan(darunter({ lumen: 20, weite: 1 }, 10));
		// Bei üblicher Helligkeit ändert das nichts: doppelt so viel Licht, doppelt so hell.
		expect(darunter({ lumen: 1600, weite: 2.4 }, 50) / darunter({ lumen: 800, weite: 2.4 }, 50)).toBeCloseTo(2, 1);
	});
	it('nennt der Plan für den Raum keine Stelle, leuchtet sie aus seiner Mitte', () => {
		const haus = h([g('light.l', 'licht', { raum: 'a', an: true, hell: 100 })], [r('a')], { etagen: [EG], grundriss: { etagen: { eg: { raeume: { a: { feld: [[0.3, 0.3, 4, 4]], licht: [] } }, tueren: [], fenster: [], moebel: [] } } }, leuchten: [{ id: 'light.l', lampe: 'light.l', lumen: 800, weite: 3 }] });
		const s = schein(blaetter(haus)[0], haus);
		expect(bei(s, [2, 2, 0.6, 0.6])).toBeGreaterThan(bei(s, [0.4, 0.4, 0.6, 0.6]));
	});
});

describe('Was sich an Leuchten ändert', () => {
	const plan = { 'light.a': { raum: 'x', ort: [0, 0] as Punkt, lumen: 500 }, 'light.b': { weite: 2 } };
	it('nicht Genanntes bleibt, `null` nimmt weg, und Leeres verschwindet ganz', () => {
		expect(geaendert(plan, { 'light.a': { ort: [1, 1], lumen: null }, 'light.b': { weite: null }, 'light.c': { lumen: 5 } })).toEqual({ 'light.a': { raum: 'x', ort: [1, 1] }, 'light.c': { lumen: 5 } });
		expect(geaendert(plan, { 'light.a': null })).toEqual({ 'light.b': { weite: 2 } });
	});
	it('zwei nacheinander sind zusammen dasselbe wie eine, auch wenn dazwischen alles weg war', () => {
		const schritte: Leuchtenaenderung[] = [{ 'light.a': { lumen: 900 } }, { 'light.a': null, 'light.b': null }, { 'light.a': { ort: [0.5, 0.5] } }, { 'light.b': { weite: 3 }, 'light.c': { lumen: 9 } }, { 'light.c': null }];
		for (let von = 0; von < schritte.length; von++) for (let bis = von + 1; bis <= schritte.length; bis++) {
			const l = schritte.slice(von, bis);
			expect(geaendert(plan, l.reduce(beide)), `${von} bis ${bis}`).toEqual(l.reduce(geaendert, plan as Leuchtenplan));
		}
	});
	it('ein langer Zug am Regler ist ein Handgriff, einer an anderen Lampen ein neuer', () => {
		const l = ([{ 'light.a': { lumen: 1 } }, { 'light.a': { lumen: 2 } }, { 'light.a': { weite: 3 } }, { 'light.a': null, 'light.b': { lumen: 4 } }, { 'light.a': { lumen: 5 } }] as Leuchtenaenderung[]).reduce(angehaengt, []);
		expect(l).toEqual([{ 'light.a': { lumen: 2, weite: 3 } }, { 'light.a': null, 'light.b': { lumen: 4 } }, { 'light.a': { lumen: 5 } }]);
	});
	it('scheitert eine Änderung, fällt mit ihr, was auf ihr aufbaut, und sonst nichts', () => {
		const [an_a, an_b, teilen, an_teil]: Leuchtenaenderung[] = [{ 'light.a': { lumen: 2 } }, { 'light.b': { lumen: 3 } }, { 'light.g': null, 'light.g1': { ort: [0, 0] }, 'light.g2': { ort: [1, 1] } }, { 'light.g2': { lumen: 9 } }];
		const alle = [an_a, an_b, teilen, an_teil];
		expect(ohne_gescheitertes(alle, { 'light.a': { lumen: 1 } })).toEqual([an_b, teilen, an_teil]);
		// Das Aufteilen ganz oder gar nicht, und was danach an einem Teil geschah, mit ihm.
		expect(ohne_gescheitertes(alle, { 'light.g': { lumen: 1 } })).toEqual([an_a, an_b]);
		expect(ohne_gescheitertes(alle, { 'light.x': null })).toEqual(alle);
	});
});

describe('Neu gerechnet wird nur, wenn sich am Licht etwas tut', () => {
	it('kommt derselbe Plan noch einmal über die Leitung, bleiben die Blätter dieselben, ein anderer macht neue', () => {
		const { haus, blatt } = zwei('zu');
		expect(blaetter({ ...haus, grundriss: structuredClone(haus.grundriss) })[0]).toBe(blatt);
		expect(blaetter({ ...haus, grundriss: { ...haus.grundriss, wand: 0.2 } as Grundriss })[0]).not.toBe(blatt);
	});
	it('Strom und Temperatur ändern nichts, Helligkeit und Türen schon', () => {
		const { haus, blatt } = zwei('zu');
		const vorher = lage(blatt, haus);
		expect(lage(blatt, { ...haus, leistung: { netz: 1, sonne: 2, haus: 3 }, raeume: haus.raeume.map((x) => ({ ...x, temperatur: 21 })) })).toBe(vorher);
		expect(lage(blatt, { ...haus, geraete: { ...haus.geraete, 'light.l': { ...haus.geraete['light.l'], hell: 50 } } })).not.toBe(vorher);
		expect(lage(blatt, { ...haus, geraete: { ...haus.geraete, 'binary_sensor.tuer': { ...haus.geraete['binary_sensor.tuer'], stand: 'offen' } } })).not.toBe(vorher);
	});
});

describe('Farben', () => {
	const THEMEN: Thema[] = ['hell', 'dunkel'];
	const zahlen = (s: string) => s.match(/[\d.]+/g)!.map(Number) as RGB;
	const alle = Array.from({ length: 200 }, (_, i) => (i / 199) ** 2 * E_VOLL);
	it('mehr Licht ist im Dunkeln heller und im Hellen gelber, ohne Sprünge', () => {
		for (const [i, e] of alle.slice(1).entries()) {
			const [a, b] = [boden('dunkel', alle[i]), boden('dunkel', e)];
			for (const k of [0, 1, 2]) expect(b[k]).toBeGreaterThanOrEqual(a[k]);
			expect(boden('hell', e)[2]).toBeLessThanOrEqual(boden('hell', alle[i])[2]);
			expect(Math.max(...b.map((x, k) => x - a[k]))).toBeLessThan(12);
		}
	});
	it('immer gelb: nie so rot, dass es nach „offen“ aussieht', () => {
		for (const e of alle.slice(20)) for (const t of THEMEN) { const [rot, gruen, blau] = boden(t, e); expect(rot).toBeGreaterThanOrEqual(gruen); expect(gruen).toBeGreaterThan(blau); expect(gruen / rot).toBeGreaterThan(0.74); }
	});
	it('die Tabelle malt dieselben Farben auf den Boden', () => {
		for (const t of THEMEN) {
			const l = tabelle(t);
			for (let n = 1; n < STUFEN; n += 97) {
				const a = l[n * 4 + 3] / 255;
				boden(t, (n / (STUFEN - 1)) * E_VOLL).forEach((soll, k) => expect(Math.abs(GRUND[t].boden[k] * (1 - a) + l[n * 4 + k] * a - soll)).toBeLessThan(3));
			}
			expect([...l.slice(0, 4)]).toEqual([0, 0, 0, 0]);
		}
	});
	it('Möbel heben sich in jedem Licht vom Boden ab, Laufendes stärker', () => {
		for (const t of THEMEN) {
			expect(moebel(t, 0)).toBeNull();
			for (const e of alle.slice(30)) {
				const m = moebel(t, e)!;
				expect(kontrast(zahlen(m.strich), boden(t, e)), `${t} ${e}`).toBeGreaterThan(1.25);
				if (t === 'dunkel') expect(kontrast(zahlen(moebel(t, e, '', false, GRUND_AN_DER_WAND)!.strich), boden(t, e)), `an der Wand ${e}`).toBeGreaterThan(1.25);
				const an = moebel(t, e, 'laeuft')!;
				expect(kontrast(zahlen(an.flaeche), boden(t, e)), `${t} läuft ${e}`).toBeGreaterThan(1.9);
			}
		}
	});
	it('Schrift hat überall 4,5 zu 1 oder einen Schatten, auch halb im Licht und auf dem Rasen', () => {
		for (const t of THEMEN) {
			expect(schrift(t, [0, 0])).toBeNull();
			for (const grund of [GRUND[t].boden, GRUND[t].garten]) {
				for (const e of alle.slice(10)) {
					for (const l of [[e], [0, e], [e / 3, e]]) {
						const s = schrift(t, l, grund);
						if (!s) continue;
						if (s.hof) {
							// Dann ist es wenigstens die Farbe, die besser steht.
							const schlecht = (c: RGB) => Math.min(...l.map((w) => kontrast(c, boden(t, w, grund))));
							expect(schlecht(s.text), `${t} ${l}`).toBeGreaterThan(Math.min(schlecht([28, 28, 30]), schlecht([251, 246, 234])) - 0.01);
							continue;
						}
						for (const w of l) for (const c of [s.text, s.zweit, s.offen]) expect(kontrast(c, boden(t, w, grund)), `${t} ${l} ${css(c)}`).toBeGreaterThanOrEqual(4.5);
					}
				}
			}
			// Im Hellen geht es immer ohne.
			if (t === 'hell') for (const e of alle) expect(schrift(t, [0, e])?.hof ?? null).toBeNull();
		}
	});
});

describe('Das Raster', () => {
	const pruefen = (blatt: Blatt, r: Raster) => {
		blatt.zimmer.forEach((z, i) => {
			if (z.art !== 'zimmer') return;
			const n = r.raum.reduce((s, q) => s + (q === i ? 1 : 0), 0) * r.s * r.s;
			expect(n / z.feld.reduce((s, f) => s + f[2] * f[3], 0), z.raum?.id).toBeCloseTo(1, 0);
		});
	};
	it('jeder Raum im Spielhaus ist so groß wie im Plan, und zwischen zweien bleibt eine Wand', () => {
		const haus = h([], ['wohnzimmer', 'flur', 'gaeste_wc', 'hwr', 'kueche', 'garten', 'garage', 'dachboden'].map((id) => r(id, { etage: ['garten', 'garage', 'dachboden'].includes(id) ? 'draussen' : 'eg' })), { etagen: [EG, { id: 'draussen', name: 'Draußen', art: 'draussen', rang: -1 }], grundriss: spielhaus.einstellungen.grundriss as unknown as Grundriss });
		for (const blatt of blaetter(haus)) {
			const zu = raster(blatt, () => false);
			pruefen(blatt, zu);
			// Mit geschlossenen Türen grenzt kein Raum an einen anderen, außer die Küche ist zum Wohnzimmer offen.
			const offen = (i: number, j: number) => i === j || [i, j].every((n) => ['wohnzimmer', 'kueche'].includes(blatt.zimmer[n].raum!.id));
			const grenzen = new Set<string>();
			for (let i = 0; i < zu.raum.length; i++) for (const j of [i % zu.b < zu.b - 1 ? i + 1 : i, i + zu.b]) if (j < zu.raum.length && zu.raum[i] >= 0 && zu.raum[j] >= 0) grenzen.add(`${zu.raum[i]},${zu.raum[j]}`);
			for (const x of grenzen) expect(offen(...(x.split(',').map(Number) as [number, number])), x).toBe(true);
			// Jede Leuchte bleibt dann in ihrem Raum.
			blatt.zimmer.forEach((z, i) => {
				if (z.art !== 'zimmer') return;
				const k = karte(zu, { ort: z.licht[0], weite: 4 }, i);
				const e = zaehlen(zu, [{ karte: k, anteil: 1 }]);
				expect(e.every((w, n) => zu.raum[n] < 0 || w === 0 || offen(zu.raum[n], i)), z.raum?.id).toBe(true);
			});
		}
	});
});

describe('Gewürfelte Häuser', () => {
	const NAMEN = ['Flur', 'Bad', 'HWR', 'Ida', 'Emil', 'Küche', 'WC', 'Schlafzimmer', 'Wohnzimmer', 'Garage', 'Garten', 'Dachboden', 'Gartenhaus'];
	const ETAGEN: Etage[] = [EG, { id: 'og', name: 'Oben', art: 'haus', rang: 1 }, { id: 'dach', name: 'Dach', art: 'dach', rang: 9 }, { id: 'draussen', name: 'Draußen', art: 'draussen', rang: -1 }];
	it('nirgends Unsinn, wo die Lampen auch hängen, und nie länger als einen Augenblick', { timeout: GEDULD }, async () => {
		await gewuerfelt(40, (w) => {
			const l = NAMEN.filter(() => w.mal(0.7)).map((name, i) => r(`r${i}`, { name, rang: i, etage: ['Garage', 'Garten', 'Gartenhaus'].includes(name) ? 'draussen' : name === 'Dachboden' ? 'dach' : w.eins(['eg', 'og']) }));
			const punkt = (): Punkt => (w.mal(0.8) ? [w.ganz(0, 100) / 100, w.ganz(0, 100) / 100] : [w.ganz(-500, 500) / 100, w.ganz(-500, 500) / 100]);
			const lampen = l.flatMap((x, i) => Array.from({ length: w.ganz(0, 3) }, (_, k) => g(`light.l${i}_${k}`, 'licht', { raum: x.id, an: w.mal(0.8), hell: w.mal(0.8) ? w.ganz(1, 100) : null, weg: w.mal(0.1) })));
			const haus = h(lampen, l, { etagen: ETAGEN, leuchten: lampen.map((x) => ({ id: x.id, lampe: x.id, lumen: w.ganz(5, 10_000), weite: w.ganz(5, 60) / 10, ...(w.mal(0.8) ? { ort: punkt(), ...(w.mal(0.3) ? { bis: punkt() } : {}), ...(w.mal(0.2) ? { raum: w.eins([...l.map((y) => y.id), 'weg']) } : {}) } : {}) })) });
			for (const blatt of blaetter(haus)) {
				const ms = rechenzeit();
				const { r: feld, e } = schein(blatt, haus);
				expect(ms(), blatt.name).toBeLessThan(1500);
				expect(e.every((x) => Number.isFinite(x) && x >= 0), blatt.name).toBe(true);
				expect(feld.b * feld.h).toBeLessThan(260_000);
				// Dieselbe Lage noch einmal kommt aus dem Gemerkten und ist dieselbe.
				expect(schein(blatt, haus).e).toEqual(e);
			}
		});
	});
	it('ein Grundstück so groß wie ein Dorf hält den Browser nicht an', () => {
		const haus = h([g('light.l', 'licht', { raum: 'garten', an: true, hell: 100 })], [r('garten', { name: 'Garten', etage: 'draussen' })], { etagen: ETAGEN, grundriss: { etagen: { draussen: { raeume: { garten: { feld: [[-450, -450, 900, 900]], boden: true } }, tueren: [], fenster: [], moebel: [] } } }, leuchten: [{ id: 'light.l', lampe: 'light.l', lumen: 1000, weite: 6, ort: [0.5, 0.5] }] });
		const ms = rechenzeit();
		const s = schein(blaetter(haus)[0], haus);
		expect(s.r.b * s.r.h).toBeLessThan(260_000);
		expect(ms()).toBeLessThan(1500);
	});
});
