/** Was aus Plejes Antwort auf der Seite steht, und welches Gerät dort dasselbe sein könnte (lib/pflege.ts). */
import { describe, expect, it } from 'vitest';
import { dasselbe, kann_pflege, pleje_lesen, type PlejeGeraet } from '#lib/pflege';

const SPUEL = { id: 2, name: 'Spülmaschine', art: 'spuelmaschine' };
const a = (id: number, titel: string, stand: string, text: string, mehr: Record<string, unknown> = {}) => ({ id, titel, art: 'laeufe', stand, text, rhythmus: 'alle 25 Läufe', geraet: SPUEL, raum: 'Küche', material: null, ...mehr });
const m = (id: number, name: string, bestand: number | null, mehr: Record<string, unknown> = {}) => ({ id, name, bestand, fehlt: 0, unterwegs: [], aufgaben: [], ...mehr });
const eins = (aufgaben: unknown[], material: unknown[] = []) => pleje_lesen({ aufgaben }, { material });

describe('Aufgaben', () => {
	it('stehen beim Gerät, in Plejes Reihenfolge und in Plejes Worten', () => {
		const [g] = eins([a(4, 'Sieb reinigen', 'ueberfaellig', 'jetzt'), a(5, 'Maschinenpflege', 'spaeter', '20. März 2027', { art: 'intervall', rhythmus: 'vierteljährlich' })]);
		expect(g).toEqual({
			id: 2,
			name: 'Spülmaschine',
			raum: 'Küche',
			material: [],
			aufgaben: [
				{ id: 4, titel: 'Sieb reinigen', neben: 'alle 25 Läufe', wann: 'jetzt dran', dran: true, ueberfaellig: true },
				{ id: 5, titel: 'Maschinenpflege', neben: 'vierteljährlich', wann: '20. März 2027', dran: false, ueberfaellig: false }
			]
		});
	});

	it('Abhaken lässt sich, was Pleje „überfällig“ oder „diese Woche“ nennt, sonst nichts', () => {
		const l = eins(['ueberfaellig', 'woche', 'bald', 'spaeter', 'unbekannt', 'etwas Neues'].map((stand, i) => a(i + 1, `A${i}`, stand, '…')))[0].aufgaben;
		expect(l.map((x) => x.dran)).toEqual([true, true, false, false, false, false]);
		expect(l.map((x) => x.ueberfaellig)).toEqual([true, false, false, false, false, false]);
	});

	it('Nach einem Zähler steht kein Rhythmus da, der nichts sagt', () => {
		expect(eins([a(3, 'Entkalken', 'spaeter', 'noch 130 Getränke', { art: 'zaehler', rhythmus: 'Zähler aus HA' })])[0].aufgaben[0]).toMatchObject({ neben: null, wann: 'noch 130 Getränke' });
	});

	it('Was nicht passt, fehlt, und der Rest bleibt', () => {
		for (const quatsch of [null, undefined, 'nein', 7, [], {}, { aufgaben: 'x' }, { aufgaben: [null, 3, {}, { id: 1 }, a(0, 'Null', 'woche', ''), a(1.5, 'Halb', 'woche', ''), a(2, '  ', 'woche', ''), { ...a(3, 'Ohne Gerät', 'woche', ''), geraet: null }] }]) expect(pleje_lesen(quatsch, quatsch).flatMap((g) => g.aufgaben)).toEqual([]);
		expect(pleje_lesen({ aufgaben: [{}, a(4, 'Sieb', 'woche', 'morgen')] }, null)[0].aufgaben).toHaveLength(1);
	});
});

describe('Material', () => {
	const sieb = a(4, 'Sieb reinigen', 'spaeter', 'noch 12 Läufe');
	it('steht dabei, wenn Pleje das Gerät nennt', () => {
		expect(eins([sieb], [m(2, 'Spülmaschinentabs', 60, { geraet: { id: 2, name: 'Spülmaschine' } })])[0].material).toEqual([{ id: 2, name: 'Spülmaschinentabs', neben: null, da: 'noch 60', knapp: false }]);
	});
	it('Nennt eine ältere Integration es nicht, zählt nur, was an einer Aufgabe hängt', () => {
		const l = eins([sieb, a(9, 'Klarspüler nachfüllen', 'spaeter', 'im Mai', { material: { id: 5 } })], [m(2, 'Spülmaschinentabs', 60), m(5, 'Klarspüler', 1)]);
		expect(l[0].material.map((x) => x.name)).toEqual(['Klarspüler']);
	});
	it('Hängt es an beidem, steht es einmal da. Ein Gerät ohne Aufgabe zeigt trotzdem sein Material', () => {
		expect(eins([a(9, 'Nachfüllen', 'spaeter', '', { material: { id: 5 } })], [m(5, 'Klarspüler', 1, { geraet: { id: 2, name: 'Spülmaschine' } })])[0].material).toHaveLength(1);
		expect(eins([], [m(9, 'Waschmittel', 3, { geraet: { id: 3, name: 'Waschmaschine' } })])).toMatchObject([{ id: 3, aufgaben: [], material: [{ name: 'Waschmittel' }] }]);
	});
	it('sagt, wie viel da ist, und nichts, wenn es nie jemand gezählt hat', () => {
		const da = (bestand: number | null, mehr = {}) => eins([sieb], [m(1, 'X', bestand, { geraet: SPUEL, ...mehr })])[0].material[0];
		expect(da(null)).toBeUndefined();
		expect([da(0).da, da(0, { einheit: 'Tassen' }).da, da(1, { einheit: 'Tassen' }).da, da(40, { einheit: 'Tassen' }).da, da(1200).da]).toEqual(['keine mehr', 'nichts mehr', 'noch 1', 'noch 40\u00a0Tassen', 'noch 1.200']);
		expect(da(2, { fehlt: 1 })).toMatchObject({ knapp: true, neben: null });
		expect(da(2, { fehlt: 1, unterwegs: [{ id: 1, menge: 1 }] })).toMatchObject({ neben: 'bestellt' });
	});
});

describe('Dasselbe Gerät?', () => {
	const g = (id: number, name: string, raum: string | null = null): PlejeGeraet => ({ id, name, raum, aufgaben: [], material: [] });
	const alle = [g(2, 'Spülmaschine', 'Küche'), g(10, 'Mähroboter Rasmus', 'Garten'), g(5, 'Kühlschrank Garage', 'Garage'), g(27, 'Fenster', 'Ganzes Haus')];
	const id = (namen: string[], raum: string | null = null, l = alle) => dasselbe(namen, raum, l)?.geraet.id ?? null;

	it('Es zählt der ganze Name, groß oder klein, mit Bindestrich oder ohne', () => {
		expect(id(['EG Geschirr', 'Spülmaschine'])).toBe(2);
		expect(id(['spülmaschine'.normalize('NFD')])).toBe(2);
		expect(id(['Rasmus', 'Mähroboter Rasmus'])).toBe(10);
		expect(id(['Mähroboter-Rasmus'])).toBe(10);
	});
	it('Ein Teil davon genügt nicht: „Garage“ ist nicht „Kühlschrank Garage“', () => {
		expect(id(['Garage'])).toBeNull();
		expect(id(['Rasmus'])).toBeNull();
		expect(id(['', '–'])).toBeNull();
	});
	it('Heißen zwei so, entscheidet der Raum, und sonst fragt Hus nicht', () => {
		const zwei = [g(1, 'Kühlschrank', 'Küche'), g(2, 'Kühlschrank', 'Garage'), g(3, 'Trockner', null), g(4, 'Trockner', null)];
		expect(id(['Kühlschrank'], 'Garage', zwei)).toBe(2);
		expect(id(['Kühlschrank'], 'Bad', zwei)).toBeNull();
		expect(id(['Kühlschrank'], null, zwei)).toBeNull();
		expect(id(['Trockner'], 'HWR', zwei)).toBeNull();
	});
	it('Was schon zu einem anderen gehört, zählt mit: Sonst bliebe von zwei gleichen der übrig, der es nicht ist', () => {
		const zwei = [g(1, 'Kühlschrank', 'Küche'), g(2, 'Kühlschrank', 'Garage')];
		expect(dasselbe(['Kühlschrank'], 'Dachboden', zwei, new Set([1]))).toBeNull();
		expect(dasselbe(['Kühlschrank'], 'Küche', zwei, new Set([1]))).toBeNull();
		expect(dasselbe(['Kühlschrank'], 'Garage', zwei, new Set([1]))).toMatchObject({ geraet: { id: 2 }, mehrere: true });
		expect(dasselbe(['Spülmaschine'], null, alle, new Set([2]))).toBeNull();
		expect(dasselbe(['Spülmaschine'], null, alle)).toMatchObject({ mehrere: false });
	});
	it('An Fenstern, Rollläden und Lampen fragt Hus nicht', () => {
		expect((['maschine', 'schalter', 'tor', 'schloss', 'maeher'] as const).every(kann_pflege)).toBe(true);
		expect((['oeffnung', 'rollladen', 'licht', 'szene', 'person', 'klima', 'kamera', 'tv', 'kalender'] as const).some(kann_pflege)).toBe(false);
	});
});
