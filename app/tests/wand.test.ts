/** Die Ansicht für die Wand: was in ihren Zeilen steht, wann welche Tonne dran ist und wie die Stromkurve gezeichnet wird (lib/wand.ts). */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Auto, Geraet, Haus } from '#lib/haus';
import { GRUND_AN_DER_WAND, kontrast, type RGB } from '#lib/lichtfarben';
import { AUTO_GILT_S, autarkie, getrennt, in_tagen, KLINGEL_S, KURVE, KURVE_S, leiste, messraeume, rauszustellen, strombild, stunden, tafelpreis, tonnen, verkleinert, was_noch_gilt, was_offen_ist, WETTER, zeilen, type Preis, type Wanddaten } from '#lib/wand';
import { SYMBOLE } from '#lib/symbole';
import { im_browser } from './browser';
import { g, h, r } from './hilfe';

const JETZT = new Date('2026-12-15T14:00:00+01:00');
const vor = (minuten: number, jetzt = JETZT) => Math.floor(jetzt.getTime() / 1000) - minuten * 60;
const fenster = (id: string, werte: Partial<Geraet> = {}) => g(id, 'oeffnung', { lang: `Fenster ${id}`, form: 'fenster', stand: 'zu', ...werte });
const maschine = (name: string, symbol = name.toLowerCase(), werte: Partial<Geraet> = {}) => g(name, 'maschine', { name, symbol, an: true, ...werte });
const kombi: Auto = { name: 'Tank Kombi', prozent: 62, km: null, gemeldet: vor(40) };

describe('Was offen ist', () => {
	const satz = (l: Geraet[], jetzt = JETZT) => was_offen_ist(h(l), jetzt);
	it('„Alles zu“ nur, wenn sich jeder Kontakt nach draußen meldet', () => {
		expect(satz([fenster('Ida'), fenster('innen', { innen: true, stand: 'offen' })])).toMatchObject({ art: 'ruhig', gross: 'Alles zu', klein: '' });
		expect(satz([fenster('Ida'), fenster('Emil', { weg: true })])).toMatchObject({ art: 'ruhig', gross: 'Nichts offen gemeldet', klein: 'Fenster Emil meldet sich nicht' });
		// Meldet sich gar keiner, klänge „Nichts offen gemeldet“, als hätte überhaupt etwas gemeldet.
		expect(satz([fenster('Ida', { weg: true }), fenster('Emil', { weg: true })])).toMatchObject({ art: 'ruhig', gross: 'Türen und Fenster unbekannt', klein: '2 Kontakte melden sich nicht' });
		expect(satz([fenster('Ida', { weg: true })])).toMatchObject({ gross: 'Fenster Ida meldet sich nicht', klein: '' });
	});
	it('ohne einen einzigen Kontakt sagt Hus dazu nichts', () => {
		expect(satz([])).toBeNull();
		expect(satz([fenster('innen', { innen: true })])).toBeNull();
		expect(zeilen(h([]), [], JETZT)).toEqual({ gross: [], klein: [] });
	});
	it('erst grau, nach zwei Minuten orange. „Alles zu“ ist sofort weg', () => {
		expect(satz([fenster('Ida', { stand: 'offen', seit: vor(1) })])).toMatchObject({ art: 'ruhig', gross: 'Fenster Ida offen', klein: 'seit 13:59' });
		expect(satz([fenster('Ida', { stand: 'offen', seit: vor(2) })])).toMatchObject({ art: 'offen', gross: 'Fenster Ida offen' });
		expect(satz([fenster('Ida', { stand: 'gekippt', seit: 0 })]), 'seit wann, weiß niemand').toMatchObject({ art: 'offen', gross: 'Fenster Ida gekippt', klein: '' });
	});
	it('von 22 bis 5 Uhr sagt es dazu „Gute Nacht.“, aber nur, wenn alles zu ist', () => {
		for (const zeit of ['12-15T22:00', '12-15T23:59', '12-16T00:00', '12-16T04:59']) expect(satz([fenster('Ida')], new Date(`2026-${zeit}:00+01:00`)), zeit).toMatchObject({ art: 'ruhig', symbol: 'erledigt', gross: 'Alles zu – Gute Nacht.', danach: 'nacht', klein: '' });
		for (const zeit of ['12-15T21:59', '12-16T05:00', '12-16T12:00']) expect(satz([fenster('Ida')], new Date(`2026-${zeit}:00+01:00`)), zeit).toEqual({ art: 'ruhig', symbol: 'erledigt', gross: 'Alles zu', klein: '' });
		expect(satz([fenster('Ida')], new Date('2026-07-01T22:00:00+02:00'))?.gross, 'auch im Sommer nach der Uhr an der Wand').toBe('Alles zu – Gute Nacht.');
		const nachts = new Date('2026-12-15T23:00:00+01:00');
		for (const w of [{ weg: true }, { stand: 'offen', seit: vor(1, nachts) }, { stand: 'offen', seit: vor(30, nachts) }]) expect(satz([fenster('Ida', w as Partial<Geraet>)], nachts)?.gross, JSON.stringify(w)).not.toMatch(/Gute Nacht/);
	});
	it('was schon lange offen ist, geht vor dem Tor, das eben aufging', () => {
		const tor = g('cover.t', 'tor', { lang: 'Garagentor', stand: 'offen', seit: vor(1) });
		expect(satz([tor, fenster('Ida', { stand: 'gekippt', seit: vor(30) })])).toMatchObject({ art: 'offen', gross: 'Fenster Ida gekippt', klein: 'seit 13:30, auch Garagentor offen' });
		expect(satz([{ ...tor, seit: vor(5) }, fenster('Ida', { stand: 'gekippt', seit: vor(30) }), fenster('Emil', { stand: 'offen', seit: vor(9) })])).toMatchObject({ gross: 'Garagentor offen', klein: 'seit 13:55, und 2 mehr' });
	});
	it('was offen stehen darf, solange jemand da ist, bleibt grau. Aber „Alles zu“ steht dann nicht da', () => {
		const tuer = g('gartentuer', 'oeffnung', { lang: 'Terrassentür', form: 'terrasse', stand: 'offen', seit: vor(90), nur_weg: true });
		expect(satz([tuer, g('jemand', 'person', { da: true })])).toMatchObject({ art: 'ruhig', gross: 'Terrassentür offen' });
		expect(satz([tuer, g('jemand', 'person', { da: false })])).toMatchObject({ art: 'offen' });
	});
});

describe('Was läuft, mit einem Strich', () => {
	const s = (min: number) => vor(-min);
	const laeuft = (name: string, seit: number, werte: Partial<Geraet> = {}) => maschine(name, name.toLowerCase().replace('ü', 'ue'), { seit: vor(seit), ...werte });
	const strich = (l: Geraet[], jetzt = JETZT) => leiste(h(l), [], jetzt);
	it.each<[string, Partial<Geraet>, string, number]>([
		['weiß Hus, bis wann, steht es da', { fertig_um: s(55) }, 'bis 14:55', 60 / 115],
		['fünf Minuten vorher ist sie gleich fertig', { fertig_um: s(5) }, 'gleich fertig', 60 / 65],
		['danach auch noch', { fertig_um: s(-4) }, 'gleich fertig', 1],
		['weiß es das nur ungefähr, steht „ca.“ davor, und der Strich reicht bis dahin', { fertig_etwa: s(120) }, 'bis ca. 16:00', 60 / 180],
		['steht die Uhrzeit fest, gilt sie', { fertig_um: s(60), fertig_etwa: s(120) }, 'bis 15:00', 0.5],
		['ist die ungefähre vorbei, sagt sie nichts mehr. Der Strich springt nicht zurück', { fertig_etwa: s(0) }, 'läuft', 1],
		['weiß Hus es gar nicht, bleibt er leer', {}, 'läuft', 0],
		['auch wenn niemand weiß, seit wann sie läuft', { seit: 0, fertig_um: s(60) }, 'bis 15:00', 0]
	])('%s', (_, werte, wert, anteil) => {
		const [f, ...mehr] = strich([laeuft('Spülmaschine', 60, werte)]);
		expect([f.name, f.wert, mehr]).toEqual(['Spülmaschine', wert, []]);
		expect(f.anteil).toBeCloseTo(anteil, 3);
	});
	it('er wächst nur und geht nie über sein Ende hinaus', () => {
		const l = Array.from({ length: 200 }, (_, min) => strich([laeuft('Spülmaschine', 0, { fertig_um: s(150) })], new Date(JETZT.getTime() + min * 60_000))[0].anteil!);
		expect(l).toEqual(l.toSorted((a, b) => a - b));
		expect([l[0], l[75], l.at(-1)]).toEqual([0, 0.5, 1]);
	});
	it('was aus ist, sich nicht meldet oder leise ist, steht nicht da. Brüht jemand Kaffee, auch nicht', () => {
		const l = [laeuft('Spülmaschine', 10, { an: false }), laeuft('Waschmaschine', 10, { weg: true }), laeuft('Trockner', 10, { leise: true }), maschine('Warmwasser'), maschine('Kaffeemaschine', 'kaffee')];
		expect(strich(l)).toEqual([]);
	});
	it('Backofen und Dampfgarer erscheinen weder als Feld noch als Text', () => {
		const l = [maschine('Backofen'), maschine('Dampfgarer', 'backofen')];
		expect(strich(l)).toEqual([]);
		expect(zeilen(h(l), [], JETZT)).toEqual({ gross: [], klein: [] });
	});
});

describe('Die Leiste unten', () => {
	const vier = tonnen([{ tag: '2026-12-18', was: 'Biomüll' }, { tag: '2026-12-21', was: 'Altpapier' }, { tag: '2026-12-25', was: 'Restmüll' }, { tag: '2026-12-27', was: 'Gelber Sack' }], '2026-12-15', 14);
	const steht = (auto: Auto | null, muell = vier, getrennt_ = false) => leiste(h([], [], { auto }), muell, JETZT, getrennt_).map((f) => [f.platz, f.name, f.wert, !!f.blass]);
	it('ohne laufende Maschine stehen die nächsten drei Tonnen neben dem Auto', () => {
		expect(steht(kombi)).toEqual([[1, 'Biomüll', 'in 3 Tagen', false], [2, 'Altpapier', 'in 6 Tagen', false], [3, 'Restmüll', 'in 10 Tagen', false], [4, 'Tank Kombi', '62 %', false]]);
		expect(steht(kombi, [])).toEqual([[4, 'Tank Kombi', '62 %', false]]);
	});
	it('ohne Auto die nächsten vier', () => {
		expect(steht(null).map(([platz, name]) => [platz, name])).toEqual([[1, 'Biomüll'], [2, 'Altpapier'], [3, 'Restmüll'], [4, 'Gelbe Säcke']]);
		expect(steht(null, [])).toEqual([]);
	});
	const spuelt = maschine('Spülmaschine', 'spuelmaschine', { seit: vor(90), fertig_um: vor(-55) });
	const waescht = maschine('Waschmaschine', 'waschmaschine', { seit: vor(30), fertig_um: vor(-10) });
	const trocknet = maschine('Trockner', 'trockner', { seit: vor(15) });
	const belegt = (l: Geraet[], auto: Auto | null = kombi, muell = vier) => leiste(h(l, [], { auto }), muell, JETZT).map((f) => [f.platz, f.name]);
	it('die erste Maschine bleibt direkt neben dem Auto. Jede weitere nimmt der letzten Tonne ihren Platz', () => {
		expect(belegt([spuelt])).toEqual([[1, 'Biomüll'], [2, 'Altpapier'], [3, 'Spülmaschine'], [4, 'Tank Kombi']]);
		expect(belegt([waescht, spuelt])).toEqual([[1, 'Biomüll'], [2, 'Waschmaschine'], [3, 'Spülmaschine'], [4, 'Tank Kombi']]);
		expect(belegt([waescht, spuelt, trocknet])).toEqual([[1, 'Trockner'], [2, 'Waschmaschine'], [3, 'Spülmaschine'], [4, 'Tank Kombi']]);
	});
	it('alle acht Kombinationen füllen die vier Plätze ohne Lücke, mit der nächsten Tonne zuerst', () => {
		const maschinen = [spuelt, waescht, trocknet];
		for (let i = 0; i < 8; i++) {
			const aktiv = maschinen.filter((_, n) => i & (1 << n));
			const termine = vier.slice(0, 3 - aktiv.length).map((t) => t.lang);
			const namen = [...termine, ...aktiv.map((g) => g.name).reverse(), kombi.name];
			expect(belegt(aktiv)).toEqual(namen.map((name, j) => [j + 1, name]));
		}
	});
	it('fünf Minuten ab Bestätigung bleibt „fertig“ an derselben Stelle, dann kommt die Tonne wieder', () => {
		const fertig = { ...spuelt, an: false, seit: vor(3), fertig: { von: spuelt.seit, erkannt: vor(0) } };
		const haus = h([waescht, fertig, trocknet], [], { auto: kombi });
		const nach = (sekunden: number) => leiste(haus, vier, new Date(JETZT.getTime() + sekunden * 1000));
		for (const s of [0, 299]) {
			expect(nach(s).map((f) => f.name)).toEqual(['Trockner', 'Waschmaschine', 'Spülmaschine', 'Tank Kombi']);
			expect(nach(s)[2]).toMatchObject({ wert: 'fertig', anteil: 1 });
		}
		expect(nach(300).map((f) => f.name)).toEqual(['Biomüll', 'Trockner', 'Waschmaschine', 'Tank Kombi']);
		expect(leiste(haus, vier, JETZT, true).some((f) => f.wert === 'fertig')).toBe(false);
	});
	it('bei einer neuen Ladung gilt sofort wieder „läuft“, bei stummen und ausgeblendeten Maschinen steht nichts da', () => {
		const fertig = { von: vor(120), erkannt: vor(1) };
		const geraet = { ...trocknet, an: false, fertig };
		for (const g of [{ ...geraet, weg: true }, { ...geraet, leise: true }]) expect(belegt([g])).toEqual(belegt([]));
		expect(leiste(h([{ ...trocknet, fertig }]), [], JETZT)[0].wert).toBe('läuft');
	});
	it('ist die erste verschwunden, rücken die anderen nach rechts, und die nächste Tonne kommt wieder', () => {
		expect(belegt([waescht, { ...spuelt, an: false }, trocknet])).toEqual([[1, 'Biomüll'], [2, 'Trockner'], [3, 'Waschmaschine'], [4, 'Tank Kombi']]);
		expect(belegt([trocknet], kombi, vier.slice(0, 1))).toEqual([[2, 'Biomüll'], [3, 'Trockner'], [4, 'Tank Kombi']]);
		expect(belegt([trocknet], kombi, [])).toEqual([[3, 'Trockner'], [4, 'Tank Kombi']]);
	});
	it('auch wenn das Auto schweigt, bleibt sein Platz. Ohne Auto ist er frei für eine Maschine', () => {
		expect(belegt([spuelt, waescht, trocknet], { ...kombi, prozent: null })).toEqual(belegt([spuelt, waescht, trocknet]));
		expect(belegt([spuelt, waescht, trocknet], null)).toEqual([[1, 'Biomüll'], [2, 'Trockner'], [3, 'Waschmaschine'], [4, 'Spülmaschine']]);
	});
	it('Fenster, Klingel, Müll und Kaffeemaschine ändern die Leiste nicht. In der Mitte steht keine Maschine doppelt', () => {
		const abends = new Date('2026-12-15T18:00:00+01:00');
		const rest = tonnen([{ tag: '2026-12-16', was: 'Restmüll' }], '2026-12-15', 18);
		const kaffee = g('kaffee', 'schalter', { name: 'Kaffeemaschine', symbol: 'kaffee', an: true, programm: { text: 'entkalkt', seit: vor(30, abends) } });
		const dazu = [spuelt, waescht, trocknet, maschine('Backofen'), kaffee, { ...kaffee, wartet: { text: 'Wassertank füllen', seit: vor(5, abends) } }, fenster('Ida', { stand: 'offen', seit: vor(30, abends) })];
		for (let i = 0; i < 1 << dazu.length; i++) for (const muell of [[], rest]) for (const geklingelt of [null, vor(1, abends)]) {
			const l = [fenster('Emil'), ...dazu.filter((_, n) => i & (1 << n))];
			const haus = h(l, [], { geklingelt, auto: kombi });
			const z = zeilen(haus, muell, abends);
			const unten = leiste(haus, muell, abends);
			const lage = `${l.map((x) => x.id).join('+')} ${muell.length} ${geklingelt}`;
			expect(z.gross.length, lage).toBeLessThanOrEqual(2);
			expect(Math.max(1, z.gross.length) + z.klein.length, lage).toBeLessThanOrEqual(3);
			const mitte = [...z.gross.map((x) => x.text), ...z.klein].join(' | ');
			expect(mitte, lage).not.toMatch(/Spülmaschine|Waschmaschine|Trockner|Backofen/);
			expect(mitte.includes('Kaffeemaschine'), lage).toBe(!!haus.geraete.kaffee);
			expect(mitte.includes('Restmüll rausstellen'), lage).toBe(!!muell.length && !geklingelt);
			const aktiv = [spuelt, waescht, trocknet].filter((g) => l.includes(g));
			expect(unten.filter((f) => !f.farbe).map((f) => [f.platz, f.id]), lage).toEqual([...aktiv.map((g, j) => [3 - j, g.id]).reverse(), [4, 'auto']]);
		}
	});
	it('der Strich zeigt, wie voll es ist', () => {
		const anteil = (prozent: number | null) => leiste(h([], [], { auto: { ...kombi, prozent } }), vier, JETZT).at(-1)!.anteil;
		expect([0, 62, 100, null].map(anteil)).toEqual([0, 0.62, 1, 0]);
	});
	it('weiß jemand die Reichweite, steht sie da, und der Strich zeigt weiter, wie voll es ist', () => {
		const am_ende = (dazu: Partial<Auto>) => { const { name, symbol, wert, anteil, blass } = leiste(h([], [], { auto: { ...kombi, name: 'Kombi', symbol: 'zapfsaeule', ...dazu } }), vier, JETZT).at(-1)!; return [symbol, name, wert, anteil, blass]; };
		expect(am_ende({ km: 540 })).toEqual(['zapfsaeule', 'Kombi', '540 km', 0.62, false]);
		expect(am_ende({ km: 1050 })[2]).toBe('1.050 km');
		expect(am_ende({ km: 0, prozent: 1 })[2], 'fast leer ist auch eine Antwort').toBe('0 km');
		expect(am_ende({ km: null }), 'ohne sie die Prozent').toEqual(['zapfsaeule', 'Kombi', '62 %', 0.62, false]);
		expect(am_ende({ km: 540, prozent: null }).slice(2)).toEqual(['540 km', 0, false]);
		expect(am_ende({ km: null, prozent: null }).slice(2)).toEqual(['–', 0, true]);
	});
	it('daneben steht, was Kraftstoff kostet, sonst ändert sich nichts', () => {
		const am_ende = (preis: Preis | null, getrennt_ = false) => leiste(h([], [], { auto: { ...kombi, km: 540 } }), vier, JETZT, getrennt_, preis);
		const ohne = am_ende(null);
		expect('preis' in ohne.at(-1)!).toBe(false);
		for (const guenstig of [true, false]) expect(am_ende({ wert: 1.659, guenstig })).toEqual([...ohne.slice(0, -1), { ...ohne.at(-1), preis: { wert: 1.659, guenstig }, auffuellen: guenstig }]);
		expect(am_ende({ wert: 1.659, guenstig: true }, true).at(-1), 'ohne Verbindung blass wie das Auto').toMatchObject({ blass: true, preis: { wert: 1.659 } });
		expect(leiste(h([]), vier, JETZT, false, { wert: 1.659, guenstig: true }).some((f) => f.preis), 'ohne Auto gibt es keinen Platz dafür').toBe(false);
	});
	it('grün wird der Strich nur, wenn jemand weiß, wie viel noch hineinpasst', () => {
		const am_ende = (dazu: Partial<Auto>) => leiste(h([], [], { auto: { ...kombi, km: 540, ...dazu } }), vier, JETZT, false, { wert: 1.549, guenstig: true }).at(-1)!;
		expect([am_ende({}).auffuellen, am_ende({ prozent: 0 }).auffuellen, am_ende({ prozent: null }).auffuellen]).toEqual([true, true, false]);
		expect(am_ende({ prozent: null }).preis, 'der Preis bleibt grün').toEqual({ wert: 1.549, guenstig: true });
	});
	it('ein Preis steht da wie groß an der Tankstelle: ohne die dritte Stelle, und nicht gerundet', () => {
		expect([1.659, 1.549, 2.009, 0.999, 1.6595, 1.66, 2].map(tafelpreis)).toEqual(['1,65', '1,54', '2,00', '0,99', '1,66', '1,66', '2,00']);
	});
	it('schweigt das Auto, bleibt sein Platz, und nichts rückt', () => {
		expect(steht({ ...kombi, prozent: null }).map(([platz, , wert, blass]) => [platz, wert, blass])).toEqual([[1, 'in 3 Tagen', false], [2, 'in 6 Tagen', false], [3, 'in 10 Tagen', false], [4, '–', true]]);
	});
	it('hat es sich eine Woche nicht gemeldet oder fehlt die Verbindung, wird es blass', () => {
		const gilt = AUTO_GILT_S / 60;
		expect([vor(gilt - 1), vor(gilt + 1), null].map((gemeldet) => steht({ ...kombi, gemeldet }).at(-1)![3])).toEqual([false, true, false]);
		expect(steht(kombi, vier, true).map((x) => x[3])).toEqual([false, false, false, true]);
	});
});

describe('Tonnen', () => {
	const T = '2026-12-15';
	const plan = [{ tag: '2026-12-16', was: 'Restabfallbehälter' }, { tag: '2026-12-18', was: 'Altpapier' }, { tag: '2026-12-15', was: 'Biotonne' }, { tag: '2026-12-29', was: 'Biotonne' }, { tag: '2027-01-04', was: 'Gelber Sack' }];
	it('je Sorte der nächste Tag, die nächste zuerst', () => {
		expect(tonnen(plan, T, 9).map((t) => [t.kurz, t.tage])).toEqual([['Bio', 0], ['Rest', 1], ['Papier', 3], ['Gelb', 20]]);
	});
	it('ab mittags ist die von heute geleert', () => {
		expect(tonnen(plan, T, 12).map((t) => [t.kurz, t.tage])).toEqual([['Rest', 1], ['Papier', 3], ['Bio', 14], ['Gelb', 20]]);
	});
	it('zwei am selben Tag stehen immer gleich herum, egal wie der Kalender sie nennt', () => {
		const l = [{ tag: '2026-12-16', was: 'Schadstoffmobil' }, { tag: '2026-12-16', was: 'Weihnachtsbäume' }, { tag: '2026-12-16', was: 'Restmüll' }, { tag: T, was: 'Papiertonne' }];
		for (const x of [l, l.toReversed()]) expect(tonnen(x, T, 9).map((t) => t.lang)).toEqual(['Altpapier', 'Restmüll', 'Tannenbaum', 'Schadstoffmobil']);
	});
	it('kommt der Tannenbaum dazu, fehlt so lange, was am längsten Zeit hat', () => {
		const termine = (was: string, ...tage: string[]) => tage.map((tag) => ({ tag, was }));
		// Neujahr ist ein Montag, in dieser Woche kommt alles einen Tag später: der Biomüll am Freitag statt donnerstags.
		const januar = [...termine('Gelber Sack', '2029-01-03', '2029-01-23', '2029-02-13'), ...termine('Biomüll', '2029-01-05', '2029-01-18', '2029-02-01'), ...termine('Altpapier', '2029-01-12', '2029-02-09'), ...termine('Restmüll', '2029-01-15', '2029-02-12'), ...termine('Weihnachtsbäume', '2029-01-18')];
		const am = (tag: string, stunde: number, auto: Auto | null = null) => leiste(h([], [], { auto }), tonnen(januar, tag, stunde), JETZT).filter((f) => f.farbe).map((f) => `${f.name} ${f.wert}`);
		expect(am('2029-01-03', 9)).toEqual(['Gelbe Säcke Heute', 'Biomüll in 2 Tagen', 'Altpapier in 9 Tagen', 'Restmüll in 12 Tagen']);
		expect(am('2029-01-03', 13)).toEqual(['Biomüll in 2 Tagen', 'Altpapier in 9 Tagen', 'Restmüll in 12 Tagen', 'Tannenbaum in 15 Tagen']);
		expect(am('2029-01-18', 9)).toEqual(['Biomüll Heute', 'Tannenbaum Heute', 'Gelbe Säcke in 5 Tagen', 'Altpapier in 22 Tagen']);
		expect(am('2029-01-18', 13)).toEqual(['Gelbe Säcke in 5 Tagen', 'Biomüll in 14 Tagen', 'Altpapier in 22 Tagen', 'Restmüll in 25 Tagen']);
		expect(am('2029-01-18', 9, kombi), 'neben dem Auto').toEqual(['Biomüll Heute', 'Tannenbaum Heute', 'Gelbe Säcke in 5 Tagen']);
	});
	it('was Hus nicht kennt, heißt wie im Kalender und reiht sich genauso ein', () => {
		const l = tonnen([{ tag: '2026-12-18', was: 'Bio' }, { tag: '2026-12-17', was: 'Schadstoffmobil' }], T, 9);
		expect(l.map((t) => [t.lang, t.kurz])).toEqual([['Schadstoffmobil', 'Schadstoffmobil'], ['Biomüll', 'Bio']]);
	});
	it('„Heute“, „Morgen“, „in 2 Tagen“', () => {
		expect([0, 1, 2, 14].map(in_tagen)).toEqual(['Heute', 'Morgen', 'in 2 Tagen', 'in 14 Tagen']);
	});
	it.each([['Gelber Sack', 'Gelbe Säcke'], ['Gelbe Säcke', 'Gelbe Säcke'], ['Gelbe Tonne', 'Gelbe Tonne'], ['Leichtverpackungen', 'Gelbe Tonne'], ['Weihnachtsbäume', 'Tannenbaum'], ['Papiertonne', 'Altpapier'], ['Biomüll', 'Biomüll'], ['Hausmüll', 'Restmüll'], ['Restmüll', 'Restmüll'], ['Sperrmüll', 'Sperrmüll'], ['Altglas', 'Altglas'], ['Grünrückstände', 'Grünschnitt'], ['Baum- und Strauchschnitt', 'Grünschnitt'], ['Bio- und Grüngut', 'Biomüll']])('„%s“ ist %s', (was, lang) => {
		expect(tonnen([{ tag: T, was }], T, 9)[0].lang).toBe(lang);
	});
	it('in der Nacht der Zeitumstellung ist morgen morgen', () => {
		expect(tonnen([{ tag: '2027-03-28', was: 'Bio' }], '2027-03-27', 23)[0].tage).toBe(1);
	});
	it('hinausstellen: am Tag davor ab 16 Uhr, alle auf einmal', () => {
		const l = tonnen([{ tag: '2026-12-16', was: 'Restmüll' }, { tag: '2026-12-16', was: 'Papier' }, { tag: '2026-12-17', was: 'Gelber Sack' }], T, 15);
		expect(rauszustellen(l, 15)).toEqual([]);
		expect(rauszustellen(l, 16).map((t) => t.kurz)).toEqual(['Rest', 'Papier']);
	});
	it('jede hat eine eigene Linie, die man auf Schwarz sieht', () => {
		const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
		const farben = ['Restmüll', 'Papier', 'Gelber Sack', 'Bio', 'Grünschnitt', 'Altglas', 'Weihnachtsbäume'].map((was) => tonnen([{ tag: T, was }], T, 9)[0].farbe);
		expect(new Set(farben).size).toBe(farben.length);
		for (const f of farben) expect(kontrast(rgb(f), [0, 0, 0]), f).toBeGreaterThan(5);
	});
});

describe('Die Zeilen', () => {
	const abends = new Date('2026-12-15T18:00:00+01:00');
	const rest = tonnen([{ tag: '2026-12-16', was: 'Restmüll' }], '2026-12-15', 18);
	const offen = fenster('Ida', { stand: 'offen', seit: vor(30, abends) });
	const texte = (haus: Haus, muell = rest, jetzt = abends) => {
		const z = zeilen(haus, muell, jetzt);
		return [z.gross.map((x) => x.text), z.klein];
	};
	it('die Tonne verdrängt „Alles zu“ und was eben erst aufging, aber nichts, was offen steht', () => {
		expect(zeilen(h([fenster('Ida', { stand: 'offen', seit: vor(1, abends) })]), rest, abends).gross.map((x) => x.art)).toEqual(['raus']);
		expect(zeilen(h([offen]), rest, abends).gross.map((x) => x.art)).toEqual(['offen', 'raus']);
	});
	it('zwei Tonnen am selben Tag heißen wie in der Reihe darunter', () => {
		const l = tonnen([{ tag: '2026-12-16', was: 'Restmüll' }, { tag: '2026-12-16', was: 'Weihnachtsbäume' }], '2026-12-15', 18);
		expect(texte(h([]), l)).toEqual([['Rest und Baum rausstellen'], []]);
	});
	it('ohne Verbindung behauptet sie nichts, und seit wann, steht nur da, wenn es jemand weiß', () => {
		expect(getrennt(abends)).toEqual({ gross: [{ art: 'ruhig', symbol: 'ohne-netz', text: 'Keine Verbindung' }], klein: ['seit 18:00, was offen ist, weiß Hus nicht'] });
		expect(getrennt(null).klein).toEqual(['was offen ist, weiß Hus nicht']);
	});
	it('beim Klingeln bleibt der Trockner unten. Nach drei Minuten ist die Meldung vorbei', () => {
		const um = Math.floor(abends.getTime() / 1000);
		const haus = (geklingelt: number | null) => h([offen, maschine('Trockner')], [], { geklingelt });
		expect(zeilen(haus(um - 20), rest, abends)).toEqual({ gross: [{ art: 'klingel', symbol: 'klingel', text: 'Es hat geklingelt', rechts: '17:59' }], klein: [] });
		expect(leiste(haus(um - 20), rest, abends).at(-1)).toMatchObject({ name: 'Trockner', wert: 'läuft', anteil: 0 });
		expect(texte(haus(um - KLINGEL_S + 1))[0]).toEqual(['Es hat geklingelt']);
		expect(texte(haus(um - KLINGEL_S))[0]).toEqual(['Fenster Ida offen', 'Restmüll rausstellen']);
		expect(texte(haus(um + 5))[0], 'die Uhr hier geht nach').toEqual(['Es hat geklingelt']);
		expect(texte(haus(null))[0]).toEqual(['Fenster Ida offen', 'Restmüll rausstellen']);
	});
	it('eine lange Zeile wird kleiner', () => {
		expect([verkleinert('Alles zu', 'gross'), verkleinert('Fenster Schlafzimmer gekippt', 'gross'), verkleinert('Trockner läuft', 'klein')]).toEqual([1, 0.929, 1]);
	});
});

describe('Die Stromkurve', () => {
	const kurve = (werte: Partial<NonNullable<Wanddaten['kurve']>>): NonNullable<Wanddaten['kurve']> => ({ start: 1_797_300_000, schritt: 3600, n: 12, min: Array(12).fill(500), max: Array(12).fill(500), sonne: Array(12).fill(null), ...werte });
	it('die Skala steht fest und wächst erst, wenn ein Wert darüber hinausgeht', () => {
		expect(strombild(kurve({})).null_y).toBe(strombild(kurve({ max: Array(12).fill(5999) })).null_y);
		const [klein, sonnig, herd] = [strombild(kurve({})).null_y, strombild(kurve({ sonne: Array(12).fill(5000) })).null_y, strombild(kurve({ max: Array(12).fill(11_000) })).null_y];
		expect(sonnig).toBeGreaterThan(klein);
		expect(herd).toBeLessThan(klein);
	});
	it('alles bleibt im Bild, auch wenn sich ein Zähler um das Millionenfache vertut', () => {
		const b = strombild(kurve({ min: [-3000, ...Array(11).fill(-2_147_483_648)], max: Array(12).fill(9000), sonne: Array(12).fill(4000) }));
		for (const d of [b.linie, b.flaeche, b.sonne]) for (const [, x, y] of d.matchAll(/[ML]([\d.-]+) ([\d.-]+)/g)) {
			expect(+x).toBeGreaterThanOrEqual(0);
			expect(+x).toBeLessThanOrEqual(KURVE.breit);
			expect(+y).toBeGreaterThanOrEqual(0);
			expect(+y).toBeLessThanOrEqual(KURVE.darin);
		}
		expect(b.linie).not.toContain('NaN');
	});
	it('eine Spitze ist ein senkrechter Strich, eine Lücke bleibt leer', () => {
		const spitze = strombild(kurve({ max: [500, 500, 6000, ...Array(9).fill(500)] }));
		expect(spitze.linie.match(/[ML]143\.3 /g)).toHaveLength(2);
		const luecke = strombild(kurve({ min: [500, 500, null, null, ...Array(8).fill(500)] }));
		expect(luecke.linie.match(/M/g)).toHaveLength(2);
		expect(luecke.flaeche.match(/Z/g)).toHaveLength(2);
		expect(strombild(kurve({ min: Array(12).fill(null), max: Array(12).fill(null) }))).toMatchObject({ linie: '', flaeche: '', sonne: '' });
	});
	it('alle drei Stunden eine Uhrzeit, keine am Rand, auch in der Nacht der Zeitumstellung', () => {
		const ab = (s: string) => Date.parse(s) / 1000 - KURVE_S;
		expect(stunden(ab('2026-12-15T14:00:00+01:00')).map((s) => s.h)).toEqual([6, 9, 12]);
		expect(stunden(ab('2026-12-15T13:00:00+01:00')).map((s) => s.h)).toEqual([3, 6, 9]);
		for (let m = 0; m < 1440; m += 7) for (const { x } of stunden(ab('2027-03-28T00:00:00+01:00') + m * 60)) expect(x > 80 && x < KURVE.breit - 80).toBe(true);
		// Zwischen 0 und 3 Uhr liegen in dieser Nacht nur zwei Stunden.
		const nacht = stunden(ab('2027-03-28T09:00:00+02:00'));
		expect(nacht.map((s) => s.h)).toEqual([0, 3, 6]);
		expect(Math.round(((nacht[1].x - nacht[0].x) / KURVE.breit) * 12)).toBe(2);
	});
});

describe('Autarkie über der Stromkurve', () => {
	it('misst den Anteil am Verbrauch und zählt den Überschuss nicht doppelt', () => {
		expect(autarkie(1100, 900)).toBeCloseTo(0.45);
		expect(autarkie(600, 1400)).toBeCloseTo(0.7);
		expect(autarkie(0, 800)).toBe(1);
		expect(autarkie(-1200, 3200)).toBe(1);
		expect(autarkie(1000, 0)).toBe(0);
		expect(autarkie(90, 10)).toBeCloseTo(0.1);
	});
	it('erfindet bei fehlenden Werten oder ohne Verbrauch keinen Anteil', () => {
		for (const [netz, sonne] of [[null, 100], [100, null], [0, 0], [120, -1], [-500, 300], [200, NaN]]) expect(autarkie(netz, sonne)).toBeNull();
	});
});

describe('Kommt nichts Neues mehr', () => {
	const d: Wanddaten = { kurve: { start: 1, schritt: 30, n: 1, min: [1], max: [1], sonne: [1] }, abfuhren: [{ tag: '2026-12-17', was: 'Papier' }], wetter: { zustand: 'sunny', temperatur: 4, tage: [] }, feuchte: 44, preis: { wert: 1.659, guenstig: true }, unterwegs: [{ nr: 0, wo: null, seit: 1, anfang: 'A', bild: null }], grad: { drinnen: 21, draussen: 4 } };
	it('gelten Temperaturen, Luftfeuchte und Wetter noch eine Viertelstunde, Müll und Kurve weiter', () => {
		expect(was_noch_gilt(d, JETZT.getTime() - 14 * 60_000, JETZT)).toBe(d);
		expect(was_noch_gilt(d, JETZT.getTime() - 15 * 60_000, JETZT)).toEqual({ ...d, wetter: null, feuchte: null, preis: null, unterwegs: [], grad: { drinnen: null, draussen: null } });
	});
});

describe('Woher die Temperaturen kommen', () => {
	const etagen = [{ id: 'eg', name: 'Unten', art: 'haus' as const, rang: 0 }, { id: 'og', name: 'Oben', art: 'haus' as const, rang: 1 }, { id: 'aussen', name: 'Draußen', art: 'draussen' as const, rang: 9 }];
	it('drinnen aus dem großen Raum, draußen aus dem Garten', () => {
		const raeume = [r('bad', { etage: 'og' }), r('garage', { etage: 'aussen', rang: 1 }), r('garten', { etage: 'aussen', name: 'Garten' }), r('flur'), r('wohnen', { gross: true })];
		expect(messraeume(h([], raeume, { etagen }))).toEqual({ drinnen: 'wohnen', draussen: 'garten' });
	});
	it('welcher Raum der Garten ist, sagt der Plan, sonst sein Name', () => {
		const raeume = [r('hof_1', { etage: 'aussen', name: 'Hinten' }), r('garage', { etage: 'aussen', name: 'Garage' })];
		expect(messraeume(h([], raeume, { etagen })).draussen).toBeNull();
		expect(messraeume(h([], raeume, { etagen, grundriss: { etagen: { draussen: { raeume: { hof_1: { feld: [[0, 0, 9, 9]], boden: true } } } } } })).draussen).toBe('hof_1');
	});
	it('ein Haus ohne große Räume nimmt den ersten unten, ein leeres keinen', () => {
		expect(messraeume(h([], [r('oben', { etage: 'og' }), r('unten')], { etagen })).drinnen).toBe('unten');
		expect(messraeume(h([], [], { etagen }))).toEqual({ drinnen: null, draussen: null });
	});
	it('jedes Wetter hat ein Symbol, das es gibt', () => {
		for (const [symbol, wort] of Object.values(WETTER)) expect([Object.hasOwn(SYMBOLE, symbol), wort.length > 0]).toEqual([true, true]);
	});
});

describe('Gezeichnet', () => {
	const browser = im_browser();
	let zeichnen: (p: object) => string;
	beforeAll(async () => {
		const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
		const { default: Wand } = await browser.laden<{ default: Parameters<typeof render>[0] }>('/src/lib/components/Wand.svelte');
		zeichnen = (p) => render(Wand, { props: { jetzt: JETZT, ...p } } as never).body.replace(/<!--.*?-->/g, '');
	});
	const text = (html: string) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
	const LEERE: Wanddaten = { kurve: null, abfuhren: [], wetter: null, feuchte: null, preis: null, unterwegs: [], grad: { drinnen: null, draussen: null } };
	const etagen = [{ id: 'eg', name: 'Unten', art: 'haus' as const, rang: 0 }];
	const eins = h([fenster('Ida', { raum: 'eg1' })], [r('eg1')], { etagen, leistung: { netz: 412, sonne: 1300, haus: null } });
	const voll: Wanddaten = { kurve: null, abfuhren: [{ tag: '2026-12-16', was: 'Restmüll' }, { tag: '2026-12-15', was: 'Grüngut' }], wetter: { zustand: 'snowy', temperatur: -3, tage: [{ tag: '2026-12-15', von: -4.4, bis: -0.2 }] }, feuchte: 44.53, preis: null, unterwegs: [], grad: { drinnen: 21.4, draussen: -2.6 } };

	it('ein volles Haus', () => {
		const t = text(zeichnen({ haus: eins, daten: voll }));
		expect(t).toContain('14:00 −3° 21° Dienstag, 15. Dezember Schnee, −4 bis 0° 45 % Alles zu 1,3 kW Sonne 412 W aus dem Netz Restmüll Morgen');
	});
	it('schlägt ein Melder an, steht er mit einer Fläche ganz oben, und eine lange Zeile wird kleiner, bis auch die Uhrzeit hineinpasst', () => {
		const zeile = (lang: string) => /<p class="alarm[^"]*"[^>]*>/.exec(zeichnen({ haus: { ...eins, geraete: { ...eins.geraete, m: g('m', 'melder', { melder: 'wasser', lang, an: true, seit: vor(8) }) } }, daten: voll }))![0];
		expect(text(zeichnen({ haus: { ...eins, geraete: { ...eins.geraete, m: g('m', 'melder', { melder: 'wasser', lang: 'Wasser im Keller', an: true, seit: vor(8) }) } }, daten: voll }))).toContain('Wasser im Keller seit 13:52');
		expect([zeile('Wasser im Keller'), zeile('Kohlenmonoxid im Schlafzimmer')].map((x) => Number(/--anteil: ?([\d.]+)/.exec(x)![1]))).toEqual([1, 0.667]);
	});
	it('wer unterwegs ist, steht mit Ort und Zeit da, ohne Bild mit seinem Buchstaben', () => {
		const unterwegs: Wanddaten['unterwegs'] = [{ nr: 0, wo: 'Büro', seit: vor(60), anfang: 'A', bild: 'x1', ausschnitt: { x: 10, y: 0, breit: 50 } }, { nr: 1, wo: null, seit: 0, anfang: 'B', bild: null }];
		const html = zeichnen({ haus: eins, daten: { ...voll, unterwegs } });
		expect(text(html)).toContain('Alles zu Büro seit 13:00 B Unterwegs 1,3 kW');
		expect(html).toContain('src="/wand/bild/0?v=x1"');
		const rauch = g('m', 'melder', { melder: 'rauch', lang: 'Rauch im Flur', an: true, seit: vor(1) });
		for (const haus of [{ ...eins, geklingelt: vor(1) }, { ...eins, geraete: { ...eins.geraete, m: rauch } }]) expect(text(zeichnen({ haus, daten: { ...voll, unterwegs } })), 'der rote Balken braucht den Platz').not.toContain('Büro');
		expect(text(zeichnen({ haus: eins, daten: { ...voll, unterwegs }, weg: { seit: null } }))).not.toContain('Büro');
	});
	it('zeichnet auf der Linie nur den Anteil', () => {
		for (const daten of [voll, LEERE]) expect(zeichnen({ haus: eins, daten })).toMatch(/<div class="stromlinie[^>]* aria-label="Autarkie 76 %"[^>]*><\/div>/);
		expect(zeichnen({ haus: { ...eins, leistung: { netz: 600, sonne: null, haus: null } }, daten: voll })).not.toContain('Autarkie');
		expect(zeichnen({ haus: h([]), daten: voll })).not.toContain('class="stromlinie');
	});
	it('zeigt auch kleine Leistungen zusammen mit dem gelben Anteil', () => {
		for (const [sonne, prozent] of [[1, 'unter 1'], [5, 'unter 1'], [49, '5'], [50, '5']] as const) {
			const html = zeichnen({ haus: { ...eins, leistung: { netz: 1000 - sonne, sonne, haus: null } }, daten: voll });
			expect(text(html)).toContain(`${sonne} W Sonne`);
			expect(html).toMatch(/class="stromlinie[^"]*\berzeugt\b/);
			expect(html).toContain(`Autarkie ${prozent} %`);
		}
	});
	it('nachts zählt, was der Speicher abgibt: Dann ist die Linie auch ohne Sonne gelb', () => {
		const linie = (leistung: object) => /<div class="(stromlinie[^"]*)"[^>]* style="--anteil: ([\d.]+);"/.exec(zeichnen({ haus: { ...eins, leistung: { haus: null, ...leistung } }, daten: voll }))!.slice(1).map((x, i) => (i ? Number(x) : / erzeugt/.test(x)));
		expect([linie({ netz: 200, sonne: 0, speicher: 600 }), linie({ netz: 200, sonne: 0, speicher: -100 }), linie({ netz: 200, sonne: 0 })]).toEqual([[true, 0.75], [false, 0], [false, 0]]);
	});
	it('rundet eine Leistung unter einem Watt nicht auf „0 W Sonne“ ab', () => {
		const html = zeichnen({ haus: { ...eins, leistung: { netz: 100, sonne: 0.2, haus: null } }, daten: voll });
		expect(text(html)).toContain('&lt;1 W Sonne');
		expect(html).toMatch(/class="stromlinie[^"]*\berzeugt\b/);
	});
	it('lässt bei 0 W oder fehlendem Messwert die Linie grau', () => {
		for (const sonne of [0, null, -1, NaN, Infinity]) {
			const html = zeichnen({ haus: { ...eins, leistung: { netz: 600, sonne, haus: null } }, daten: voll });
			expect(text(html)).not.toContain('W Sonne');
			expect(html).not.toMatch(/class="stromlinie[^"]*\berzeugt\b/);
			if (sonne === 0) expect(html).toContain('Autarkie 0 %');
			else expect(html).not.toContain('Autarkie');
		}
	});
	it('die Luftfeuchtigkeit steht in ganzen Prozent unter der Innentemperatur', () => {
		for (const feuchte of [0, 42.2, 100]) expect(text(zeichnen({ haus: eins, daten: { ...voll, feuchte } }))).toContain(`Schnee, −4 bis 0° ${Math.round(feuchte)} %`);
	});
	it('ohne gültigen Wert oder Bezug zur Innentemperatur entfällt der Tropfen', () => {
		for (const feuchte of [null, -1, 101]) expect(zeichnen({ haus: eins, daten: { ...voll, feuchte } })).not.toContain('class="feuchte');
		expect(zeichnen({ haus: eins, daten: { ...voll, grad: { ...voll.grad, drinnen: null } } })).not.toContain('class="feuchte');
	});
	it('was morgen oder heute dran ist, sieht aus wie die anderen, nur das Wort ist ein anderes', () => {
		const html = zeichnen({ haus: eins, daten: { ...voll, abfuhren: [...voll.abfuhren, { tag: '2026-12-17', was: 'Papier' }] }, jetzt: new Date('2026-12-15T09:00:00+01:00') });
		expect(text(html)).toContain('Biomüll Heute Restmüll Morgen Altpapier in 2 Tagen');
		const spalten = [...html.matchAll(/<li([^>]*)><span/g)].map((m) => m[1]);
		expect(spalten.map((k) => /--farbe: ?(#[0-9a-f]{6})/.exec(k)?.[1])).toEqual(['#a67d5a', '#8b8d95', '#6a8fc4']);
		expect(new Set(spalten.map((k) => k.replace(/#[0-9a-f]{6}|grid-column: ?\d/g, ''))).size).toBe(1);
	});
	it('Maschine und Auto stehen nur unten und haben beide einen Strich, der sich füllt', () => {
		const spuelt = maschine('Spülmaschine', 'spuelmaschine', { seit: vor(60), fertig_um: vor(-60) });
		const daten = { ...voll, abfuhren: [...voll.abfuhren, { tag: '2026-12-17', was: 'Papier' }, { tag: '2026-12-22', was: 'Bio' }] };
		const mit = (haus: Partial<Haus>, dazu: object = {}) => {
			const html = zeichnen({ haus: { ...eins, auto: kombi, geraete: { ...eins.geraete, spuelt }, ...haus }, daten, ...dazu });
			const felder = (liste: string) => [...(new RegExp(`<ul class="${liste}[ "][\\s\\S]*?</ul>`).exec(html)?.[0] ?? '').matchAll(/<li([^>]*)><span[^>]*>([^<]+)<\/span><b[^>]*>([^<]+)/g)].map(([, k, was, wert]) => [/grid-column: ?(\d)/.exec(k)?.[1], was, wert, /--anteil: ?([\d.]+)/.exec(k)?.[1], /class="[^"]*blass/.test(k)]);
			return { oben: felder('laeuft'), unten: felder('leiste') };
		};
		const tonnen_ = [['1', 'Restmüll', 'Morgen', undefined, false], ['2', 'Altpapier', 'in 2 Tagen', undefined, false]];
		expect(mit({})).toEqual({ oben: [], unten: [...tonnen_, ['3', 'Spülmaschine', 'bis 15:00', '0.5', false], ['4', 'Tank Kombi', '62 %', '0.62', false]] });
		const fertig = { ...spuelt, an: false, seit: vor(3), fertig: { von: spuelt.seit, erkannt: vor(0) } };
		expect(mit({ geraete: { fertig } }).unten[2]).toEqual(['3', 'Spülmaschine', 'fertig', '1', false]);
		expect(mit({ leitung: 'getrennt' }, { weg: { seit: null } })).toEqual({ oben: [], unten: [...tonnen_, ['3', 'Biomüll', 'in 7 Tagen', undefined, false], ['4', 'Tank Kombi', '62 %', '0.62', true]] });
		expect(mit({ auto: null, geraete: eins.geraete }).unten.map((x) => x[0])).toEqual(['1', '2', '3']);
	});
	it('drei Maschinen füllen die Leiste neben dem Auto, auch wenn beide Öfen heizen', () => {
		const geraete = [maschine('Spülmaschine', 'spuelmaschine', { seit: vor(30), fertig_etwa: vor(-80) }), maschine('Waschmaschine', 'waschmaschine', { seit: vor(60), fertig_um: vor(-3) }), maschine('Trockner', 'trockner', { seit: vor(10) }), maschine('Dampfgarer', 'backofen'), maschine('Backofen')];
		const html = zeichnen({ haus: h(geraete, [], { auto: kombi }), daten: voll });
		expect(text(html)).toBe('14:00 −3° 21° Dienstag, 15. Dezember Schnee, −4 bis 0° 45 % Trockner läuft Spülmaschine bis ca. 15:20 Waschmaschine gleich fertig Tank Kombi 62 %');
	});
	it('vor dem Namen des Autos steht die Zapfsäule, vor den Tonnen nichts', () => {
		const felder = (auto: Auto) => [...(/<ul class="leiste[ "][\s\S]*?<\/ul>/.exec(zeichnen({ haus: { ...eins, auto }, daten: voll }))?.[0] ?? '').matchAll(/<li[^>]*><span[^>]*>([\s\S]*?)<\/span>/g)].map(([, x]) => [/<svg/.test(x), text(x)]);
		expect(felder({ ...kombi, name: 'Kombi', symbol: 'zapfsaeule', km: 540 })).toEqual([[false, 'Restmüll'], [true, 'Kombi']]);
		expect(felder(kombi).at(-1)).toEqual([false, 'Tank Kombi']);
	});
	it('der Preis steht zwischen Namen und Reichweite, und nur ein günstiger ist grün', () => {
		const auto = { ...kombi, name: 'Kombi', symbol: 'zapfsaeule' as const, km: 540 };
		const feld = (preis: Preis | null) => /<li[^>]*>(?:(?!<li)[\s\S])*540 km<\/b><\/li>/.exec(zeichnen({ haus: { ...eins, auto }, daten: { ...voll, preis } }))![0];
		expect(text(feld({ wert: 1.659, guenstig: false }))).toBe('Kombi 1,65 € 540 km');
		expect([feld({ wert: 1.659, guenstig: false }), feld({ wert: 1.549, guenstig: true })].map((x) => [/class="[^"]*\bmit-preis\b/.test(x), /class="[^"]*\bguenstig\b/.test(x), /aria-label="([^"]*)"/.exec(x)?.[1]])).toEqual([[true, false, 'Kraftstoff 1,659 Euro je Liter'], [true, true, 'Kraftstoff 1,549 Euro je Liter, günstig']]);
		expect(feld(null)).not.toMatch(/mit-preis|guenstig|auffuellen|<em/);
		// Das Symbol steht genau einmal da: beim Preis, wenn einer da ist, sonst wie bisher vor dem Namen.
		const symbol = (x: string) => [/<span[^>]*>(?:(?!<\/span>)[\s\S])*<svg/.test(x), /<em[^>]*>(?:(?!<\/em>)[\s\S])*<svg/.test(x), x.match(/<svg/g)?.length];
		expect([symbol(feld({ wert: 1.659, guenstig: false })), symbol(feld(null))]).toEqual([[false, true, 1], [true, false, 1]]);
		expect(feld({ wert: 1.549, guenstig: true })).toMatch(/class="[^"]*\bauffuellen\b/);
		expect(text(feld(null))).toBe('Kombi 540 km');
	});
	it('ganz links steht die nächste Tonne, und mehr als vier stehen nie da', () => {
		const abfuhren = [{ tag: '2026-12-22', was: 'Weihnachtsbäume' }, { tag: '2026-12-18', was: 'Gelber Sack' }, { tag: '2026-12-17', was: 'Papier' }, ...voll.abfuhren];
		const am = (zeit: string) => [...zeichnen({ haus: eins, daten: { ...voll, abfuhren }, jetzt: new Date(`${zeit}:00+01:00`) }).matchAll(/<li[^>]*><span[^>]*>([^<]+)/g)].map((m) => m[1]);
		expect(am('2026-12-15T09:00')).toEqual(['Biomüll', 'Restmüll', 'Altpapier', 'Gelbe Säcke']);
		expect(am('2026-12-15T14:00')).toEqual(['Restmüll', 'Altpapier', 'Gelbe Säcke', 'Tannenbaum']);
	});
	it('ein Haus, von dem Hus fast nichts weiß, zeigt Uhr und Datum und sonst nichts', () => {
		expect(text(zeichnen({ haus: h([]), daten: LEERE }))).toBe('14:00 Dienstag, 15. Dezember');
	});
	it('ohne Fühler draußen gilt der Wetterdienst, ohne Vorhersage für heute steht nur das Wetter da', () => {
		const t = text(zeichnen({ haus: eins, daten: { ...voll, feuchte: null, grad: { drinnen: null, draussen: null }, wetter: { ...voll.wetter!, tage: [{ tag: '2026-12-16', von: 1, bis: 2 }] } } }));
		expect(t).toContain('14:00 −3° Dienstag, 15. Dezember Schnee Alles zu');
	});
	it('meldet sich das Wetter nicht oder kennt Hus es nicht, steht kein falsches da', () => {
		for (const zustand of [null, 'unknown', 'constructor']) expect(text(zeichnen({ haus: eins, daten: { ...voll, wetter: { zustand, temperatur: null, tage: [] } } }))).toContain('15. Dezember 45 % Alles zu');
	});
	it('ohne Verbindung steht nichts vom Haus da, das falsch sein könnte', () => {
		const html = zeichnen({ haus: { ...eins, leitung: 'getrennt' }, daten: voll, weg: { seit: null } });
		expect(text(html)).toContain('Keine Verbindung was offen ist, weiß Hus nicht');
		expect(text(html)).toContain('– W unbekannt');
		expect(html).not.toContain('Autarkie');
		expect(text(html)).not.toMatch(/Alles zu|412|1,3 kW|45 %/);
		expect(html).toMatch(/class="wand[^"]* getrennt/);
	});
	it('was offen steht, ist im Plan aufgeschlagen: erst grau, nach zwei Minuten orange, und nichts liegt darüber', () => {
		const mit = (w: object) => zeichnen({ haus: { ...eins, geraete: { Ida: { ...eins.geraete.Ida, ...w } } }, daten: voll });
		const fluegel = (html: string) => ({ grau: html.split('<path class="tuerblatt').length - 1, orange: html.split('<path class="auf').length - 1 });
		const zu = fluegel(mit({ stand: 'zu' }));
		expect(zu.orange).toBe(0);
		for (const stand of ['offen', 'gekippt']) {
			expect(fluegel(mit({ stand, seit: vor(1) })), stand).toEqual({ grau: zu.grau + 1, orange: 0 });
			expect(fluegel(mit({ stand, seit: vor(5) })), stand).toEqual({ grau: zu.grau, orange: 1 });
		}
		expect(mit({ stand: 'offen', seit: vor(5) })).not.toMatch(/<i[ >]/);
	});
	it('beim Klingeln liegt ein Balken dahinter, sonst nirgends', () => {
		const mit = (geklingelt: number | null) => zeichnen({ haus: { ...eins, geklingelt }, daten: voll });
		expect(mit(vor(1))).toMatch(/<p class="klingel[ "]/);
		expect(text(mit(vor(1)))).toContain('Es hat geklingelt 13:59');
		expect(mit(null)).not.toContain('class="klingel');
	});
	it('der grüne Haken gehört nur zu „Alles zu“', () => {
		const gruen = (p: object) => zeichnen({ haus: eins, daten: voll, ...p }).search(/class="ruhig[^"]* zu"/) > 0;
		expect(gruen({})).toBe(true);
		expect(gruen({ haus: { ...eins, leitung: 'getrennt' }, weg: { seit: null } }), 'ohne Verbindung').toBe(false);
		for (const w of [{ weg: true }, { stand: 'offen', seit: vor(1) }, { stand: 'offen', seit: vor(5) }]) {
			expect(gruen({ haus: { ...eins, geraete: { Ida: { ...eins.geraete.Ida, ...w } } } }), JSON.stringify(w)).toBe(false);
		}
	});
	it('nachts steht hinter „Gute Nacht.“ ein Mond, und der Haken davor bleibt. Muss noch eine Tonne hinaus, steht das da', () => {
		const um = (jetzt: string, abfuhren = [] as Wanddaten['abfuhren']) => zeichnen({ haus: eins, daten: { ...voll, abfuhren }, jetzt: new Date(jetzt) });
		const nachts = um('2026-12-15T22:30:00+01:00');
		expect(text(nachts)).toContain('Alles zu – Gute Nacht.');
		expect(nachts).toMatch(/<p class="ruhig[^"]* zu"[^>]*><svg[\s\S]*?<\/svg>Alles zu – Gute Nacht\.<span class="danach[^"]*"><svg/);
		expect(um('2026-12-15T21:30:00+01:00')).not.toContain('class="danach');
		const muell = um('2026-12-15T22:30:00+01:00', voll.abfuhren);
		expect(text(muell)).toContain('Restmüll rausstellen');
		expect(muell).not.toMatch(/Gute Nacht|class="danach/);
	});
	it('nichts davon lässt sich antippen', () => {
		expect(zeichnen({ haus: eins, daten: voll })).not.toMatch(/<(a|button|input|form)\b/);
	});
});

it('An der Wand hat der Grundriss dieselben Farben wie im Dunkeln, nur Mauern und Möbel sind grau', () => {
	const css = readFileSync(new URL('../src/lib/components/Blatt.svelte', import.meta.url), 'utf8');
	const farben = (ab: string) => Object.fromEntries([...css.slice(css.indexOf(ab)).split('}')[0].matchAll(/(--plan-[a-z-]+): ([^;]+);/g)].map((m) => [m[1], m[2]]));
	const dunkel = farben('@media (prefers-color-scheme: dark) {\n\t\t.blatt {');
	expect(Object.keys(dunkel).length).toBeGreaterThan(20);
	const an_der_wand = farben('.blatt.an-der-wand {');
	const GRAU = ['--plan-wand', '--plan-leer', '--plan-moebel', '--plan-strich', '--plan-laeuft', '--plan-glas'];
	const uebrige = (f: Record<string, string>) => Object.fromEntries(Object.entries(f).filter(([name]) => !GRAU.includes(name)));
	expect(uebrige(an_der_wand)).toEqual(uebrige(dunkel));
	for (const name of GRAU) {
		const kanaele = [1, 3, 5].map((i) => parseInt(an_der_wand[name].slice(i, i + 2), 16));
		expect(Math.max(...kanaele) - Math.min(...kanaele), `${name} ist ein Grau`).toBeLessThan(10);
	}
	// Steht ein Möbel im Licht, mischt lib/lichtfarben.ts die Farbe. Ausgehen muss sie von derselben.
	const als_hex = (c: RGB) => `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
	expect([als_hex(GRUND_AN_DER_WAND.moebel), als_hex(GRUND_AN_DER_WAND.strich), als_hex(GRUND_AN_DER_WAND.boden)]).toEqual([an_der_wand['--plan-moebel'], an_der_wand['--plan-strich'], an_der_wand['--plan-boden']]);
});

it('Jede Farbe an der Wand liest man auf Schwarz, und niemand hält die Sonne für „offen“', () => {
	const wand = readFileSync(new URL('../src/lib/components/Wand.svelte', import.meta.url), 'utf8');
	const farbe = (name: string) => [1, 3, 5].map((i) => parseInt(new RegExp(`${name}: (#[0-9a-f]{6});`).exec(wand)![1].slice(i, i + 2), 16)) as RGB;
	for (const name of ['--text', '--text-zweit', '--netz', '--einspeisung', '--sonne', '--offen', '--zu', '--mond', '--draussen', '--drinnen']) expect(kontrast(farbe(name), [0, 0, 0]), name).toBeGreaterThan(5.5);
	/** Der Farbton in Grad. Alle drei, um die es hier geht, liegen zwischen Rot und Grün. */
	const ton = (name: string) => {
		const [r, g, b] = farbe(name);
		const [hoch, tief] = [Math.max(r, g, b), Math.min(r, g, b)];
		return r === hoch ? (60 * (g - b)) / (hoch - tief) : 60 * (2 + (b - r) / (hoch - tief));
	};
	expect(ton('--sonne') - ton('--offen')).toBeGreaterThan(20);
	expect(ton('--einspeisung') - ton('--sonne')).toBeGreaterThan(50);
});
