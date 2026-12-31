/** Ecken, Regler für mehrere Lampen und das Licht nebenan: was aus der Einrichtung wird und wie sich eine Ecke dimmt. */
import { describe, expect, it } from 'vitest';
import type { Etage, Geraet } from '#lib/haus';
import { als_weiss, auftrag, dimmbar, farbe_von, farbname, farbe_css, fehlen, gestellt, gruppen, kelvin_von, nebenan_text, nebenan_titel, noch_an, punkt_css, raumlicht, stand, verteilt, weiss_bei, weiss_css, weiss_lage, weissbereich, type Lichtplan } from '#lib/raumlicht';
import { betrifft } from '#lib/reihenfolge';
import { lichtplan_lesbar, lichtplan_lesen } from '#lib/server/raumlicht';
import { gilt_noch, licht_dazu, sorte, vorab, type Sorte } from '#lib/vorab';
import { g, h, r } from './hilfe';
import { GEDULD, gewuerfelt } from './zufall';

const lampe = (id: string, hell: number | null, mehr: Partial<Geraet> = {}) => g(`light.${id}`, 'licht', { raum: 'wohnen', name: id, dimmbar: true, an: hell !== null, hell, ...mehr });
const tisch = [1, 2, 3].map((n) => lampe(`tisch_${n}`, 15));
const alle = [...tisch, lampe('anrichte', 85), lampe('bild', 65), lampe('regal', 51), lampe('sofa', 40), lampe('stern', 100, { dimmbar: false, hell: null })];
const PLAN: Lichtplan = {
	wohnen: {
		ecken: [
			{ name: 'Essen', regler: [{ name: 'Esstisch', lampen: tisch.map((x) => x.id) }, { lampen: ['light.anrichte'] }, { lampen: ['light.bild'] }, { lampen: ['light.regal'] }] },
			{ name: 'Sofa', regler: [{ lampen: ['light.sofa'] }] },
			{ name: 'Weg', regler: [{ lampen: ['light.gibt_es_nicht'] }] }
		],
		nebenan: [{ raum: 'ida' }, { raum: 'schlafen', name: 'Schlafen' }, { raum: 'verschwunden' }]
	}
};
const HAUS = h([...alle, g('light.ida', 'licht', { raum: 'ida', an: true, dimmbar: true, hell: 40 }), g('light.nacht', 'licht', { raum: 'ida', an: true, symbol: 'mond' })], [r('wohnen', { name: 'Wohnen' }), r('ida', { name: 'Ida', etage: 'og' }), r('schlafen', { name: 'Schlafzimmer', etage: 'og' })], { licht: PLAN });

describe('Was aus der Einrichtung wird', () => {
	it('Ecken mit ihren Reglern, was es nicht gibt, fehlt, und was nirgends steht, bekommt einen eigenen', () => {
		const l = raumlicht(HAUS, 'wohnen');
		expect(l.ecken.map((e) => [e.id, e.regler.map((x) => [x.id, x.name, x.lampen.length])])).toEqual([
			['ecke:wohnen/Essen', [['regler:wohnen/Esstisch', 'Esstisch', 3], ['light.anrichte', 'anrichte', 1], ['light.bild', 'bild', 1], ['light.regal', 'regal', 1]]],
			['ecke:wohnen/Sofa', [['light.sofa', 'sofa', 1]]]
		]);
		expect(l.regler.map((x) => x.name), 'Eine Lampe, die niemand zugeordnet hat, verschwindet nicht').toEqual(['stern']);
		expect(l.nebenan.map((n) => n.name)).toEqual(['Ida', 'Schlafen']);
	});
	it('ohne Angabe hat jede Lampe ihren Regler, wie immer', () => {
		const l = raumlicht({ ...HAUS, licht: {} }, 'wohnen');
		expect([l.ecken, l.regler.map((x) => x.id), l.nebenan]).toEqual([[], alle.map((x) => x.id).sort(), []]);
	});
	it('„ohne“ nimmt sie heraus, und eine Lampe aus einem anderen Raum darf dabei sein', () => {
		const l = raumlicht({ ...HAUS, licht: { wohnen: { regler: [{ name: 'Alles', lampen: ['light.anrichte', 'light.ida'], schalter: true }], ohne: alle.map((x) => x.id).filter((x) => x !== 'light.anrichte') } } }, 'wohnen');
		expect(l.regler.map((x) => [x.name, x.dimmbar, x.lampen.map((y) => y.id)])).toEqual([['Alles', false, ['light.anrichte', 'light.ida']]]);
	});
	it('ein Raum namens „constructor“ hat keinen Plan', () => expect(raumlicht(HAUS, 'constructor')).toEqual({ ecken: [], regler: [], nebenan: [] }));
});

describe('Eine Ecke dimmen', () => {
	const essen = gruppen(raumlicht(HAUS, 'wohnen').ecken[0]);
	const nach = (ziel: number, l = essen) => stand(gestellt(l, verteilt(l, ziel)));
	it('steht im Mittel ihrer Regler, drei Leuchten über dem Tisch zählen wie eine', () => expect(stand(essen)).toBe(54));
	it('das Verhältnis bleibt, und danach steht sie, wo der Finger war', () => {
		expect(verteilt(essen, 27)).toEqual({ 'light.tisch_1': 8, 'light.tisch_2': 8, 'light.tisch_3': 8, 'light.anrichte': 43, 'light.bild': 33, 'light.regal': 26 });
		for (const ziel of [0, 5, 18, 27, 54, 70, 85, 100]) expect(Math.abs(nach(ziel) - ziel), `${ziel} %`).toBeLessThanOrEqual(1);
	});
	it('nach oben bleibt es auch, bis die hellste ganz hell ist, dann holen die anderen auf', () => {
		const [a, b, c] = [lampe('a', 60), lampe('b', 30), lampe('c', 45)];
		expect(verteilt([[a], [b], [c]], 60)).toEqual({ 'light.a': 80, 'light.b': 40, 'light.c': 60 });
		expect(verteilt([[a], [b], [c]], 90)).toEqual({ 'light.a': 100, 'light.b': 70, 'light.c': 100 });
		expect(new Set(Object.values(verteilt(essen, 100)))).toEqual(new Set([100]));
		for (const [id, w] of Object.entries(verteilt(essen, 80))) expect(Number(w), id).toBeGreaterThanOrEqual(HAUS.geraete[id].hell!);
	});
	it('ganz dunkel gezogen, brennt jede noch, erst bei 0 geht sie aus', () => {
		expect(Object.values(verteilt(essen, 1)).every((x) => Number(x) >= 1)).toBe(true);
		expect(new Set(Object.values(verteilt(essen, 0)))).toEqual(new Set([0]));
	});
	it('was aus ist, bleibt aus und zählt nicht mit. Brennt nichts, gehen alle gleich hell an', () => {
		const [a, b, c] = [lampe('a', 50), lampe('b', null), lampe('c', null, { dimmbar: false })];
		expect([stand([[a], [b]]), verteilt([[a], [b]], 25)]).toEqual([50, { 'light.a': 25 }]);
		expect([stand([[b], [c]]), verteilt([[b], [c]], 30)]).toEqual([0, { 'light.b': 30, 'light.c': true }]);
	});
	it('eine, die nur an und aus kann, macht mit, ohne die anderen zu verstellen', () => {
		const [a, c] = [lampe('a', 40), lampe('c', null, { dimmbar: false, an: true })];
		expect([stand([[a], [c]]), verteilt([[a], [c]], 20), verteilt([[a], [c]], 0)]).toEqual([40, { 'light.a': 20 }, { 'light.a': 0, 'light.c': 0 }]);
		expect([stand([[c]]), verteilt([[c], [lampe('b', null)]], 50)], 'Dunkler ziehen macht keine andere an').toEqual([100, {}]);
		expect([dimmbar([[a], [c]]), dimmbar([[c], [lampe('b', null)]]), dimmbar([[{ ...c, an: false }], [lampe('b', null)]]), dimmbar([[{ ...c, an: false }]])]).toEqual([true, false, true, false]);
	});
	it('mit `schalter` geht eine auch in ihrer Ecke nur an und aus', () => {
		const licht: Lichtplan = { wohnen: { ecken: [{ name: 'Sofa', regler: [{ lampen: ['light.sofa'] }, { name: 'Trafo', lampen: ['light.anrichte'], schalter: true }] }] } };
		const l = gruppen(raumlicht({ ...HAUS, licht }, 'wohnen').ecken[0]);
		expect([stand(l), verteilt(l, 20), verteilt(l, 0)], 'Sie brennt mit 85 %, gezählt wird nur das Sofa').toEqual([40, { 'light.sofa': 20 }, { 'light.sofa': 0, 'light.anrichte': 0 }]);
		expect(verteilt(gestellt(l, verteilt(l, 0)), 30)).toEqual({ 'light.sofa': 30, 'light.anrichte': true });
	});
	it('meldet sich eine nicht, geht es mit den anderen weiter', () => {
		const [a, b] = [lampe('a', 40), lampe('b', 80, { weg: true })];
		expect([stand([[a], [b]]), verteilt([[a], [b]], 20), fehlen([a, b]), fehlen([b])]).toEqual([40, { 'light.a': 20 }, 1, 0]);
	});
	it('gewürfelt: Es bleibt immer zwischen 1 und 100, und die Reihenfolge der Lampen auch', { timeout: GEDULD }, () => gewuerfelt(2000, ({ ganz, mal }) => {
		const l = Array.from({ length: ganz(1, 5) }, (_, x) => Array.from({ length: ganz(1, 4) }, (_, y) => lampe(`${x}_${y}`, mal(3 / 4) ? ganz(1, 100) : null, mal(5 / 6) ? {} : { dimmbar: false, hell: null })));
		const ziel = ganz(0, 100);
		const w = verteilt(l, ziel);
		expect(Object.values(w).every((x) => (x === true ? ziel > 0 : Number.isInteger(x) && (ziel ? x >= 1 && x <= 100 : x === 0)))).toBe(true);
		// Danach steht es, wo der Finger war. Dunkler macht nichts heller und heller nichts dunkler.
		if (dimmbar(l)) expect(Math.abs(stand(gestellt(l, w)) - ziel), JSON.stringify([l.map((x) => x.map((y) => y.hell)), ziel, w])).toBeLessThanOrEqual(1);
		else if (stand(l) && ziel) expect(w).toEqual({});
		for (const x of l.flat().filter((x) => x.dimmbar && x.an)) if (ziel && ziel !== stand(l)) expect((Number(w[x.id]) - x.hell!) * (ziel - stand(l))).toBeGreaterThanOrEqual(0);
		const an = l.flat().filter((x) => x.dimmbar && x.an && x.id in w).sort((a, b) => a.hell! - b.hell!);
		for (let k = 1; k < an.length && ziel; k++) expect(Number(w[an[k].id])).toBeGreaterThanOrEqual(Number(w[an[k - 1].id]));
	}));
});

describe('Aufträge', () => {
	const [essen, sofa] = raumlicht(HAUS, 'wohnen').ecken;
	it('an eine Lampe geht er wie immer, an mehrere mit ihren Kennungen', () => {
		expect(auftrag(sofa.id, sofa.regler[0].lampen, { was: 'aus' })).toEqual({ id: 'light.sofa', was: 'aus' });
		expect(auftrag(sofa.id, sofa.regler[0].lampen, { was: 'hell', werte: { 'light.sofa': 20 } })).toEqual({ id: 'light.sofa', was: 'hell', wert: 20 });
		expect(auftrag(essen.regler[0].id, essen.regler[0].lampen, { was: 'an' })).toEqual({ id: 'regler:wohnen/Esstisch', was: 'an', ziele: tisch.map((x) => x.id) });
		expect(auftrag(essen.id, [], { was: 'hell', werte: { 'light.anrichte': 3 } })).toEqual({ id: 'ecke:wohnen/Essen', was: 'hell', werte: { 'light.anrichte': 3 } });
		expect(auftrag(sofa.id, sofa.regler[0].lampen, { was: 'hell', werte: { 'light.sofa': true } }), 'Nur an, ohne Helligkeit').toEqual({ id: 'light.sofa', was: 'an' });
	});
	it('was sich nicht meldet, bleibt außen vor. Meldet sich keine, sagt es der Server', () => {
		const l = tisch.map((x) => ({ ...x, weg: true }));
		expect(auftrag('regler:wohnen/Tisch', [l[0], tisch[1]], { was: 'farbe', wert: 10 }).ziele).toEqual(['light.tisch_2']);
		expect(auftrag('regler:wohnen/Tisch', l, { was: 'farbe', wert: 10 }).ziele).toEqual(tisch.map((x) => x.id));
	});
	it('was noch wartet, gilt neben dem nächsten oder fällt weg', () => {
		expect([{ was: 'farbe', wert: 0 }, { was: 'weiss', wert: 2700 }, { was: 'hell', wert: 30 }, { was: 'an' }, { was: 'hell', wert: 0 }, { was: 'aus' }, { was: 'hell', werte: { a: 0, b: 0 } }, { was: 'hell', werte: { a: 0, b: true as const } }].map((a) => sorte({ id: 'x', ...a }))).toEqual(['ton', 'ton', 'hell', 'hell', 'aus', 'aus', 'aus', 'hell']);
		const alle: Sorte[] = ['hell', 'ton', 'aus'];
		expect(Object.fromEntries(alle.map((davor) => [davor, alle.filter((neu) => gilt_noch(davor, neu))]))).toEqual({ hell: ['ton'], ton: ['hell'], aus: ['ton'] });
	});
	it('betreffen genau diese Lampen, und zu sehen ist es sofort', () => {
		const a = { id: essen.id, was: 'hell', werte: { 'light.anrichte': 30, 'light.bild': 0, 'light.stern': 100, 'light.fremd': 5 } };
		expect(betrifft(HAUS, a)).toEqual(['light.anrichte', 'light.bild', 'light.stern', 'light.fremd']);
		expect(Object.fromEntries(Object.entries(vorab(HAUS, a)).map(([id, v]) => [id, v.werte]))).toEqual({ 'light.anrichte': { an: true, hell: 30 }, 'light.bild': { an: false, hell: null }, 'light.stern': { an: true } });
	});
	it('„Licht aus“ nebenan nennt, was es meint: Das Nachtlicht bleibt an', () => {
		const a = { id: 'raum:ida', was: 'licht_aus', ziele: noch_an(HAUS, 'ida').map((x) => x.id) };
		expect([Object.keys(vorab(HAUS, a)), betrifft(HAUS, a)]).toEqual([['light.ida'], ['light.ida']]);
	});
});

describe('Nebenan', () => {
	const etagen: Etage[] = [{ id: 'eg', name: 'Erdgeschoss', art: 'haus', rang: 0 }, { id: 'og', name: 'Obergeschoss', art: 'haus', rang: 1 }, { id: 'garten', name: 'Garten', art: 'draussen', rang: -90 }];
	const haus = { ...HAUS, etagen };
	const l = raumlicht(haus, 'wohnen').nebenan;
	const ohne = (...weg: string[]) => ({ ...haus, geraete: Object.fromEntries(Object.entries(haus.geraete).map(([id, x]) => [id, weg.includes(id) ? { ...x, an: false } : x])) });
	it('sagt, wo noch Licht brennt, ein Nachtlicht zählt nicht', () => {
		expect([nebenan_text(haus, l), nebenan_text(ohne('light.ida'), l)]).toEqual(['Ida ist noch an', 'alles aus']);
		const auch = { ...haus, geraete: { ...haus.geraete, 'light.s': g('light.s', 'licht', { raum: 'schlafen', an: true }) } };
		expect(nebenan_text(auch, l)).toBe('Ida und Schlafen an');
	});
	it('heißt danach, wo die Räume liegen', () => {
		expect(nebenan_titel(haus, 'wohnen', l)).toBe('Oben');
		expect(nebenan_titel(haus, 'ida', [{ raum: r('wohnen'), name: 'Wohnen' }])).toBe('Unten');
		expect(nebenan_titel(haus, 'wohnen', [...l, { raum: r('beet', { etage: 'garten' }), name: 'Beet' }])).toBe('Andere Räume');
		expect(nebenan_titel(haus, 'ida', [{ raum: r('schlafen', { etage: 'og' }), name: 'Schlafen' }])).toBe('Andere Räume');
	});
});

describe('Weißton und Farbe', () => {
	const bunt = lampe('bunt', 50, { farbig: true, weiss: [2000, 6500], kelvin: 2700 });
	const regler = (l: Geraet) => raumlicht(h([l]), 'wohnen').regler[0];
	it('das Band läuft in Mired von warm nach kalt und trifft hin wie zurück', () => {
		expect([weiss_lage(2000, [2000, 6500]), weiss_lage(6500, [2000, 6500]), weiss_lage(9000, [2000, 6500])]).toEqual([0, 1, 1]);
		for (const k of [2000, 2200, 2700, 3500, 5000, 6500]) expect(Math.abs(weiss_bei(weiss_lage(k, [2000, 6500]), [2000, 6500]) - k)).toBeLessThanOrEqual(10);
		expect(weiss_lage(3060, [2000, 6500]), 'Die Mitte liegt nicht bei 4250').toBeCloseTo(0.5, 1);
	});
	it('der Punkt zeigt, was die Lampe sagt', () => {
		expect(punkt_css(regler(bunt))).toBe(weiss_css(2700));
		expect(punkt_css(regler({ ...bunt, kelvin: undefined, farbe: [275, 100] }))).toBe('hsl(275 75% 60%)');
		expect(farbe_css([275, 40])).toBe('color-mix(in srgb, hsl(275 75% 60%) 40%, #fff)');
		expect([punkt_css(regler({ ...bunt, an: false })), punkt_css(regler(lampe('einfach', 40)))], 'Aus bleibt er leer, und wer keine Farbe kann, hat keinen').toEqual(['', null]);
		expect(weissbereich(regler(bunt))).toEqual([2000, 6500]);
	});
	it('ein Weißton, den eine Szene als Farbe eingestellt hat, steht als Weißton da', () => {
		// So meldet Home Assistant dieselben Weißtöne als Farbe: gemessen, nicht gerechnet.
		for (const [ton, satt, kelvin] of [[30.261, 90.417, 2079], [28.893, 72.776, 2493], [28.391, 65.659, 2702], [27.718, 55.105, 3067]]) expect(Math.abs(als_weiss([ton, satt])! - kelvin), `${kelvin}`).toBeLessThanOrEqual(10);
		expect(als_weiss([38, 53]), 'Etwas gelber ist auch noch weiß').toBeGreaterThan(3000);
		expect([[275, 100], [30, 100], [0, 60], [60, 60], [120, 40], [230, 30], [330, 20]].map((f) => als_weiss(f as [number, number]))).toEqual(Array(7).fill(null));
		expect([als_weiss([230, 3]), als_weiss([30, 1])]).toEqual([6500, 6500]);
		const r = regler({ ...bunt, kelvin: undefined, farbe: [30, 59] });
		expect([farbe_von(r), Math.round(kelvin_von(r)! / 100), punkt_css(r)]).toEqual([null, 29, weiss_css(kelvin_von(r)!)]);
		// Kann sie nur Farbe, gibt es kein Band für den Weißton, und es bleibt eine.
		expect(farbe_von(regler({ ...bunt, weiss: undefined, kelvin: undefined, farbe: [30, 59] }))).toEqual([30, 59]);
	});
	it('jede Stelle des Kreises hat einen Namen', () => {
		for (let t = -360; t <= 720; t += 5) expect(farbname(t)).toMatch(/^[A-Z]/);
		expect([0, 30, 60, 120, 180, 230, 275, 320, 359].map(farbname)).toEqual(['Rot', 'Orange', 'Gelb', 'Grün', 'Türkis', 'Blau', 'Lila', 'Pink', 'Rot']);
		for (const k of [1000, 2000, 3000, 6500, 9000]) expect(weiss_css(k)).toMatch(/^rgb\(\d+ \d+ \d+\)$/);
	});
	it('gleich nach dem Tippen steht es da, und fertig ist es, wenn die Lampe ungefähr dasselbe meldet', () => {
		const haus = h([bunt]);
		const farbe = vorab(haus, { id: bunt.id, was: 'farbe', wert: 358 })[bunt.id];
		expect(farbe.werte).toEqual({ an: true, farbe: [358, 100], kelvin: undefined });
		expect([[4, 98], [340, 100]].map((f) => farbe.fertig({ ...bunt, kelvin: undefined, farbe: f as [number, number] })), 'Über die Null hinweg').toEqual([true, false]);
		const weiss = vorab(haus, { id: bunt.id, was: 'weiss', wert: 9000 })[bunt.id];
		expect([weiss.werte.kelvin, weiss.fertig({ ...bunt, kelvin: 6450 }), weiss.fertig(bunt)]).toEqual([6500, true, false]);
		expect(vorab(h([lampe('einfach', 40)]), { id: 'light.einfach', was: 'farbe', wert: 10 })).toEqual({});
	});
	it('erst gefärbt, gleich danach gedimmt: Es steht beides da, bis die Lampe beides meldet', () => {
		const haus = h([bunt]);
		const eins = (a: object) => vorab(haus, { id: bunt.id, was: 'x', ...a })[bunt.id];
		const beides = licht_dazu(eins({ was: 'farbe', wert: 275 }), eins({ was: 'hell', wert: 30 }));
		expect(beides.werte).toEqual({ an: true, farbe: [275, 100], kelvin: undefined, hell: 30 });
		const lila = { ...bunt, kelvin: undefined, farbe: [275, 100] as [number, number] };
		expect([lila, { ...bunt, hell: 30 }, { ...lila, hell: 30 }].map((x) => beides.fertig(x))).toEqual([false, false, true]);
		expect(licht_dazu(beides, eins({ was: 'weiss', wert: 4000 })).werte).toEqual({ an: true, farbe: undefined, kelvin: 4000, hell: 30 });
		expect(licht_dazu(beides, eins({ was: 'aus' })).werte).toEqual({ an: false, hell: null });
		expect(licht_dazu(eins({ was: 'aus' }), eins({ was: 'an' })).werte).toEqual({ an: true });
	});
});

describe('Die Einrichtung wird geprüft', () => {
	const gut = { eg: { ecken: [{ name: 'Leseecke', regler: ['light.a', { name: 'Bilder', lampen: ['light.k1', 'light.k2'] }] }], nebenan: ['ida', { raum: 'treppenhaus', name: 'Treppe' }] }, keller: { ohne: ['light.b'] } };
	it('kurz geschrieben oder ausführlich ist dasselbe', () => {
		expect(lichtplan_lesen(gut)).toEqual({ plan: { eg: { ecken: [{ name: 'Leseecke', regler: [{ lampen: ['light.a'] }, { name: 'Bilder', lampen: ['light.k1', 'light.k2'] }] }], nebenan: [{ raum: 'ida' }, { raum: 'treppenhaus', name: 'Treppe' }] }, keller: { ohne: ['light.b'] } } });
		const { plan } = lichtplan_lesen(gut) as { plan: Lichtplan };
		expect(lichtplan_lesen(plan), 'Was Hus sichert, lädt es auch wieder').toEqual({ plan });
	});
	it.each([
		['kein Objekt', [], 'Objekt'],
		['ein Tippfehler im Feld', { eg: { eken: [] } }, 'eken kennt Hus nicht'],
		['keine Lampe', { eg: { regler: ['Esstisch'] } }, '„Esstisch“ ist keine Lampe'],
		['mehrere ohne Namen', { eg: { regler: [{ lampen: ['light.a', 'light.b'] }] } }, 'braucht einen Namen'],
		['leere Ecke', { eg: { ecken: [{ name: 'Sofa', regler: [] }] } }, 'mindestens einen Regler'],
		['leerer Regler', { eg: { regler: [{ name: 'x', lampen: [] }] } }, 'mindestens eine Lampe'],
		['Ecke ohne Namen', { eg: { ecken: [{ regler: ['light.a'] }] } }, 'braucht einen Namen'],
		['zu langer Name', { eg: { ecken: [{ name: 'Eine Ecke, die nirgends hinpasst', regler: ['light.a'] }] } }, 'höchstens 16'],
		['dieselbe Lampe zweimal', { eg: { regler: ['light.a'], ohne: ['light.a'] } }, 'light.a steht zweimal da'],
		['zwei gleiche Namen', { eg: { ecken: [{ name: 'Sofa', regler: ['light.a'] }, { name: 'Sofa', regler: ['light.b'] }] } }, 'heißt zweimal gleich'],
		['der Raum selbst nebenan', { eg: { nebenan: ['eg'] } }, 'ein anderer Raum'],
		['zu viele nebenan', { eg: { nebenan: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] } }, 'höchstens 6'],
		['schalter: false', { eg: { regler: [{ lampen: ['light.a'], schalter: false }] } }, 'true oder fehlt']
	])('%s', (_, w, satz) => expect(lichtplan_lesen(w)).toEqual({ fehler: expect.stringContaining(satz) }));
	it('steht in der Datenbank ein Raum, der nicht passt, fehlt nur er', () => {
		expect(lichtplan_lesbar({ ...gut, kaputt: { regler: 7 } })).toEqual((lichtplan_lesen(gut) as { plan: Lichtplan }).plan);
		expect(lichtplan_lesbar('x')).toBeUndefined();
	});
});
