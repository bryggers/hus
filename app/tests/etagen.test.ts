/** Der erste Blick auf ein fremdes Haus: welche Etage vorn liegt, wo Räume ohne Etage hinkommen und wie etwas in einem Satz heißt. */
import { describe, expect, it } from 'vitest';
import { etagen_folge, hoehe_von, OHNE_HOEHE, wohin, etage_kurz } from '#lib/etagen';
import { blaetter } from '#lib/grundriss';
import type { Etage, Haus } from '#lib/haus';
import { alle_weg, wer_ist_da } from '#lib/jetzt';
import { art_von } from '#lib/moebel';
import { bauplan, deuten, im_satz, merkmal, type HaZustand, type Register } from '#lib/server/ha/modell';
import { h, r } from './hilfe';

const e = (id: string, rang: number, name = id, art: Etage['art'] = 'haus'): Etage => ({ id, name, art, rang });
const z = (state: string, attributes: Record<string, unknown> = {}): HaZustand => ({ state, attributes, seit: 1 });
const OHNE = { geraete: new Map(), raeume: new Map() };

describe('Etagen', () => {
	it('wie hoch eine liegt, sagt ihr Name, wenn Home Assistant es nicht sagt', () => {
		const hoch = { Keller: -1, UG: -1, '2. UG': -2, Untergeschoss: -1, Souterrain: -1, Basement: -1, Erdgeschoss: 0, EG: 0, Unten: 0, 'Main Floor': 0, 'Ground floor': 0, Hochparterre: 0, Obergeschoss: 1, OG: 1, '1. OG': 1, '2. Stock': 2, '3. Obergeschoss': 3, 'Zweiter Stock': 2, '2nd floor': 2, Upstairs: 1, Dachgeschoss: 9, DG: 9, Wohnung: 0, Haus: 0, Anbau: 0 };
		for (const [name, n] of Object.entries(hoch)) expect(hoehe_von(name), name).toBe(n);
	});
	it('zuerst kommt, wo man wohnt, dann aufwärts, der Keller, was keine Etage hat, und draußen', () => {
		const l = [e('draussen', -90, 'Draußen', 'draussen'), e('ohne', OHNE_HOEHE, 'Ohne Etage'), e('ug2', -2, '2. UG'), e('keller', -1), e('dg', 2, 'DG', 'dach'), e('og', 1), e('eg', 0)];
		expect(l.sort(etagen_folge).map((x) => x.id)).toEqual(['eg', 'og', 'dg', 'keller', 'ug2', 'ohne', 'draussen']);
	});
	it('zählt jemand den Keller als 0, liegt er trotzdem nicht vorn', () => {
		expect([e('k', 0, 'Keller'), e('eg', 1, 'Erdgeschoss')].sort(etagen_folge).map((x) => x.id)).toEqual(['eg', 'k']);
	});
	it('ein Raum ohne Etage steht dort, wo ihn sein Name vermuten lässt', () => {
		for (const n of ['Garten', 'Garage', 'Terrasse', 'Vorgarten', 'Einfahrt', 'Schuppen', 'Backyard', 'Front Porch', 'Carport']) expect(wohin(n, true), n).toBe('draussen');
		for (const n of ['Dachboden', 'Speicher', 'Attic']) expect(wohin(n, true), n).toBe('dach');
		for (const n of ['Wohnzimmer', 'Keller', 'Wintergarten', 'Lenas Reich']) expect(wohin(n, true), n).toBe('haus');
	});
	it('in einer Wohnung ohne Etagen gehört der Balkon dazu und bekommt keinen Rasen', () => {
		expect([wohin('Balkon', false), wohin('Loggia', false), wohin('Balkon', true), wohin('Garten', false)]).toEqual(['haus', 'haus', 'draussen', 'draussen']);
	});
});

describe('Raumarten', () => {
	it('auch auf Englisch, in Österreich und in der Schweiz', () => {
		const arten = { 'Living Room': 'wohnen', Kitchen: 'kueche', 'Primary Bedroom': 'schlafen', 'Guest Room': 'schlafen', Office: 'buero', 'Powder Room': 'wc', Bathroom: 'bad', Hallway: 'flur', Entryway: 'flur', 'Laundry Room': 'hwr', 'Dining Room': 'essen', 'Kids Room': 'kind', Vorzimmer: 'flur', Vorraum: 'flur', Stiegenhaus: 'flur', Windfang: 'flur', Estrich: 'dachboden', Reduit: 'keller', Sitzplatz: 'garten', Wintergarten: 'wohnen', 'Kind 1': 'kind', Essbereich: 'essen', Heimkino: 'wohnen', Badestube: 'bad' };
		for (const [name, art] of Object.entries(arten)) expect(art_von(name), name).toBe(art);
	});
	it('ein Name allein sagt nichts', () => {
		for (const n of ['Ida', 'Lenas Reich', 'Kombüse', 'Hobbyraum']) expect(art_von(n), n).toBeNull();
	});
});

describe('In einem Satz', () => {
	const satz = (name: string, raum: string | null, ha_name = name, sprache = 'de') => im_satz(name, raum, { ha_name, bereich: raum, sprache });
	it('gehört der Raum dazu', () => {
		expect([satz('Decke', 'Bad'), satz('Licht', 'Flur OG'), satz('Terrassentür 2', 'Wohnzimmer'), satz('Decke', null)]).toEqual(['Decke Bad', 'Licht Flur OG', 'Terrassentür 2 Wohnzimmer', 'Decke']);
	});
	it('außer der Name nennt ihn schon, auch halb', () => {
		for (const [n, raum] of [['Fenster Schlafzimmer', 'Elternschlafzimmer'], ['Fenster Bad', 'Badezimmer'], ['Nachtlicht Mia', 'Kinderzimmer Mia'], ['Küchenfenster', 'Küche'], ['Fenster WC', 'Gäste-WC'], ['Stubenfenster links', 'Stube']]) expect(satz(n, raum), n).toBe(n);
	});
	it('„Fenster“, „Licht“ und Nummern nennen keinen Raum', () => {
		expect([satz('Fenster', 'Dachfensterraum'), satz('Licht 1', 'Kind 1'), satz('Tür', 'Haustürflur')]).toEqual(['Fenster Dachfensterraum', 'Licht 1 Kind 1', 'Tür Haustürflur']);
	});
	it('Haustür und Garagentor sagen es selbst', () => {
		expect([satz('Haustür', 'Diele'), satz('Balkontür', 'Wohnzimmer'), satz('Garagentor', 'Einfahrt'), satz('Einfahrtstor', 'Vorgarten')]).toEqual(['Haustür', 'Balkontür', 'Garagentor', 'Einfahrtstor']);
	});
	it('zwei Nummern hintereinander stehen wie in Home Assistant', () => {
		expect(satz('Fenster 1', 'Kind 1', 'Kind 1 Fenster 1')).toBe('Kind 1 Fenster 1');
		expect(satz('Fenster 1', 'Büro', 'Büro Fenster 1')).toBe('Fenster 1 Büro');
	});
	it('spricht Home Assistant nicht Deutsch, bleibt der Name, wie er dort steht', () => {
		expect([satz('Door', 'Garage', 'Garage Door', 'en'), satz('Patio Door', 'Kitchen', 'Patio Door', 'en-GB')]).toEqual(['Garage Door', 'Patio Door']);
	});
	it('hat jemand den Raum in Hus anders genannt, gilt der neue', () => {
		expect(im_satz('Fenster 1', 'Zimmer 2', { ha_name: 'EG Fenster 1', bereich: 'EG', sprache: 'de' })).toBe('Fenster 1 Zimmer 2');
	});
});

describe('Das ganze Haus, wie es aus Home Assistant kommt', () => {
	const register = (etagen: Register['etagen'], raeume: [string, string | null][]): Register => ({ bereiche: raeume.map(([name, floor_id]) => ({ area_id: name.toLowerCase(), name, floor_id })), etagen, geraete: [], entities: raeume.map(([name]) => ({ entity_id: `light.${name.toLowerCase().replace(/\W/g, '')}`, area_id: name.toLowerCase() })) });
	const licht = (reg: Register) => new Map(reg.entities.map((x) => [x.entity_id, z('on', { friendly_name: 'Licht' })]));
	const als_haus = (reg: Register): Haus => {
		const [zu, p] = [licht(reg), bauplan(reg, licht(reg), OHNE)];
		return h([...p.geraete.values()].map((d) => deuten(d, zu.get(d.id))), p.raeume, { etagen: p.etagen, grundriss: null });
	};
	it('vorn liegt das Erdgeschoss, Garage und Terrasse stehen draußen', () => {
		const x = als_haus(register([{ floor_id: 'keller', name: 'Keller', level: null }, { floor_id: 'eg', name: 'Erdgeschoss', level: null }, { floor_id: 'og', name: 'Obergeschoss', level: null }], [['Waschkeller', 'keller'], ['Wohnzimmer', 'eg'], ['Bad', 'og'], ['Garage', null], ['Terrasse', null]]));
		expect(blaetter(x).map((b) => [b.id, b.zimmer.map((q) => q.raum?.name).sort()])).toEqual([['eg', ['Wohnzimmer']], ['og', ['Bad']], ['keller', ['Waschkeller']], ['draussen', ['Garage', 'Terrasse']]]);
	});
	it('ohne eine einzige Etage heißt das Blatt „Zuhause“, sonst „Ohne Etage“', () => {
		expect(als_haus(register([], [['Küche', null], ['Bad', null]])).etagen.map((x) => x.name)).toEqual(['Zuhause']);
		expect(als_haus(register([{ floor_id: 'eg', name: 'EG', level: 0 }], [['Küche', 'eg'], ['Bad', null]])).etagen.map((x) => x.name)).toEqual(['EG', 'Ohne Etage']);
	});
	it('die Haustür ist im Erdgeschoss, nicht im Keller', () => {
		const x = als_haus(register([{ floor_id: 'k', name: 'Keller', level: -1 }, { floor_id: 'eg', name: 'EG', level: 0 }], [['Kellerflur', 'k'], ['Hobbyraum', 'k'], ['Heizung', 'k'], ['Diele', 'eg'], ['Küche', 'eg'], ['Stube', 'eg']]));
		const nach_draussen = blaetter(x).map((b) => [b.id, b.zimmer.flatMap((q) => q.oeffnungen).filter((o) => o.art === 'tuer' && o.aussen).length]);
		expect(nach_draussen).toEqual([['eg', 1], ['k', 0]]);
	});
	it('eine Treppe steht nie in einer Wand', () => {
		const x = als_haus(register([{ floor_id: 'k', name: 'Keller', level: -1 }, { floor_id: 'eg', name: 'EG', level: 0 }, { floor_id: 'og', name: 'OG', level: 1 }], [['Waschkeller', 'k'], ['Hobbyraum', 'k'], ['Heizungsraum', 'k'], ['Diele', 'eg'], ['Küche', 'eg'], ['Wohnzimmer', 'eg'], ['Flur OG', 'og'], ['Bad', 'og'], ['Büro', 'og']]));
		const l = blaetter(x);
		expect(l.map((b) => b.zimmer.reduce((n, q) => n + q.treppen.length, 0))).toEqual([1, 1, 0]);
	});
	it('Terrasse und Vorgarten haben draußen keine Wände, die Garage schon', () => {
		const [b] = blaetter(als_haus(register([], [['Garten', null], ['Terrasse', null], ['Garage', null]]))).filter((q) => q.id === 'draussen');
		expect(b.zimmer.map((q) => [q.raum!.name, q.art, q.wand]).sort()).toEqual([['Garage', 'zimmer', 0.2], ['Garten', 'boden', 0.2], ['Terrasse', 'zimmer', 0]]);
	});
});

describe('Kurze Namen', () => {
	it('erst, wenn mehr als drei nebeneinanderstehen', () => {
		const namen = ['Erdgeschoss', '1. Obergeschoss', '2. Obergeschoß', 'Dachgeschoss', 'Untergeschoss', 'Keller', 'Oben', 'First floor', 'Draußen'];
		expect(namen.map((n) => etage_kurz(n, 3))).toEqual(namen);
		expect(namen.map((n) => etage_kurz(n, 4))).toEqual(['EG', '1. OG', '2. OG', 'DG', 'UG', 'Keller', 'Oben', 'First floor', 'Draußen']);
	});
});

describe('Wer ist da', () => {
	const personen = (mit: Record<string, [string, string[]]>) => new Map(Object.entries(mit).map(([id, [state, device_trackers]]) => [id, z(state, { friendly_name: id.slice(7), device_trackers })]));
	const da = (mit: Record<string, [string, string[]]>) => {
		const [zu, reg] = [personen(mit), { bereiche: [], etagen: [], geraete: [], entities: [] }];
		const p = bauplan(reg, zu, OHNE);
		return { p, x: h([...p.geraete.values()].map((d) => deuten(d, zu.get(d.id)))) };
	};
	it('wer in Home Assistant kein Handy hat, fehlt: „unbekannt“ stünde dort für immer', () => {
		const { p, x } = da({ 'person.anna': ['home', ['device_tracker.a']], 'person.mia': ['unknown', []] });
		expect(Object.keys(x.geraete)).toEqual(['person.anna']);
		expect(p.kandidaten.map((k) => [k.id, k.sichtbar, !!k.ohne_ort])).toEqual([['person.anna', true, false], ['person.mia', false, true]]);
		expect(wer_ist_da(x)).toBe('Einer zu Hause.');
	});
	it('„Keiner zu Hause“ hängt nicht mehr an der Person ohne Handy', () => {
		const { x } = da({ 'person.anna': ['not_home', ['device_tracker.a']], 'person.mia': ['unknown', []] });
		expect(alle_weg(x)).toBe(true);
	});
	it('meldet sich ein Handy nur gerade nicht, bleibt die Person stehen', () => {
		expect(Object.keys(da({ 'person.anna': ['unknown', ['device_tracker.a']] }).x.geraete)).toEqual(['person.anna']);
	});
	it('bekommt sie ihr erstes Handy, merkt Hus es', () => {
		const { p } = da({ 'person.mia': ['unknown', []] });
		expect(p.wachsam).toContain('person.mia');
		expect(merkmal(z('unknown', { device_trackers: [] }))).not.toBe(merkmal(z('home', { device_trackers: ['device_tracker.m'] })));
	});
});
