/** Wie voll das Auto ist (lib/server/auto.ts): welcher Sensor gilt, was er sagen darf, und dass es an der Wand ankommt. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { db } from '#lib/server/db';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren } from './hilfe';
import { zugang } from '#lib/server/db/schema';
import { auto_lesbar, auto_stand } from '#lib/server/auto';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { aenderung_fuer_die_wand, fuer_die_wand } from '#lib/server/fuer_die_wand';
import type { HaZustand } from '#lib/server/ha/modell';
import { TAKT } from '#lib/server/ha/leitung';
import { haus, haus_beenden, verbinden } from '#lib/server/haus';
import { LEER, einarbeiten } from '#lib/haus';

const z = (state: string, attributes: Record<string, unknown> = {}): HaZustand => ({ state, attributes, seit: 0 });
const [TANK, WEIT, STAND] = ['sensor.wagen_tank', 'sensor.wagen_reichweite', 'sensor.wagen_gemeldet'];
const KOMBI = { entity: TANK, name: 'Tank Kombi', stand: STAND };
const SAEULE = { entity: TANK, name: 'Kombi', symbol: 'zapfsaeule' as const, reichweite: WEIT, stand: STAND };
const PREIS = 'sensor.tankstelle_super_e10';

describe('Was man eintragen kann', () => {
	it.each<[string, unknown, boolean]>([
		['Tank mit Zeitpunkt', KOMBI, true],
		['Akku ohne', { entity: 'sensor.auto_akku', name: 'Akku' }, true],
		['Symbol und Reichweite', SAEULE, true],
		['ein Symbol, das es nicht gibt', { ...SAEULE, symbol: 'tankstelle' }, false],
		['ein Name, der neben dem Symbol keinen Platz hat', { ...SAEULE, name: 'Familienkombi!' }, false],
		['derselbe ohne Symbol', { entity: TANK, name: 'Familienkombi!' }, true],
		['die Reichweite ist kein Sensor', { ...SAEULE, reichweite: 410 }, false],
		['Preis dahinter', { ...SAEULE, preis: PREIS }, true],
		['Preis ohne alles andere', { entity: TANK, name: 'Kombi', preis: PREIS }, true],
		['der Preis ist kein Sensor', { ...SAEULE, preis: 1.659 }, false],
		['der Preis steht in einem Helfer', { ...SAEULE, preis: 'input_number.preis' }, false],
		['ein Name, der neben dem Preis keinen Platz hat', { ...SAEULE, name: 'Kleinbus', preis: PREIS }, false],
		['derselbe ohne Symbol', { entity: TANK, name: 'Kleinbus', preis: PREIS }, true],
		['ohne Symbol ein Zeichen mehr', { entity: TANK, name: 'Wohnwagen', preis: PREIS }, false],
		['kein Name', { entity: TANK }, false],
		['nur Leerzeichen als Name', { entity: TANK, name: '  ' }, false],
		['ein Name, der nicht auf seinen Platz passt', { entity: TANK, name: 'Tank vom Familienkombi' }, false],
		['kein Sensor', { entity: 'light.sofa', name: 'Tank' }, false],
		['der Zeitpunkt ist kein Sensor', { ...KOMBI, stand: 'gestern' }, false],
		['ein Tippfehler', { ...KOMBI, einheit: '%' }, false],
		['nichts', null, false]
	])('%s', (_, w, ja) => {
		expect(!!auto_lesbar(w)).toBe(ja);
	});
	it('der Name steht ohne Leerzeichen am Rand da', () => {
		expect(auto_lesbar({ entity: TANK, name: ' Tank ' })).toEqual({ entity: TANK, name: 'Tank' });
		expect(auto_lesbar({ ...SAEULE, name: ' Kombi ' })).toEqual(SAEULE);
		expect(auto_lesbar({ ...SAEULE, preis: PREIS })).toEqual({ ...SAEULE, preis: PREIS });
	});
});

describe('Was der Sensor sagt', () => {
	const sagt = (tank?: HaZustand, stand?: HaZustand) => auto_stand(KOMBI, (id) => ({ [TANK]: tank, [STAND]: stand })[id]);
	const prozent = (x: HaZustand | undefined) => sagt(x)!.prozent;
	it.each<[string, HaZustand | undefined, number | null]>([
		['eine Zahl', z('62', { unit_of_measurement: '%' }), 62],
		['mit Nachkommastellen', z('62.6'), 63],
		['leer ist auch eine Antwort', z('0'), 0],
		['voll', z('100.0'), 100],
		['mehr als voll', z('255'), null],
		['Liter', z('38', { unit_of_measurement: 'L' }), null],
		['er schweigt', z('unavailable'), null],
		['er weiß es nicht', z('unknown'), null],
		['etwas anderes', z('halb voll'), null],
		['weniger als nichts', z('-1'), null],
		['es gibt ihn nicht', undefined, null]
	])('%s', (_, x, erwartet) => {
		expect(prozent(x)).toBe(erwartet);
	});
	it.each<[string, HaZustand | undefined, number | null]>([
		['Kilometer', z('410', { unit_of_measurement: 'km' }), 410],
		['mit Nachkommastellen', z('409.7'), 410],
		['nichts mehr', z('0', { unit_of_measurement: 'km' }), 0],
		['Meilen', z('255', { unit_of_measurement: 'mi' }), null],
		['eine Zahl, die „weiß ich nicht“ heißt', z('65535', { unit_of_measurement: 'km' }), null],
		['er schweigt', z('unavailable'), null],
		['es gibt ihn nicht', undefined, null]
	])('Reichweite: %s', (_, x, erwartet) => {
		expect(auto_stand(SAEULE, (id) => ({ [TANK]: z('55'), [WEIT]: x })[id])).toEqual({ name: 'Kombi', symbol: 'zapfsaeule', prozent: 55, km: erwartet, gemeldet: null });
	});
	it('wann das Auto es gesagt hat, wenn es jemand weiß', () => {
		const gemeldet = (x?: HaZustand) => sagt(z('62'), x)?.gemeldet;
		expect([gemeldet(z('2026-12-15T13:20:00+00:00')), gemeldet(z('unknown')), gemeldet()]).toEqual([Date.parse('2026-12-15T13:20:00Z') / 1000, null, null]);
		expect(auto_stand({ entity: TANK, name: 'Tank' }, () => z('62')), 'ohne Zeitpunkt').toEqual({ name: 'Tank', prozent: 62, km: null, gemeldet: null });
		expect(auto_stand(null, () => z('62')), 'ohne Eintrag').toBeNull();
	});
});

it('der Bildschirm bekommt es, sofort und auch, wenn es niemand mehr weiß', () => {
	const auto = { name: 'Kombi', symbol: 'zapfsaeule' as const, prozent: 62, km: 540, gemeldet: null };
	expect(fuer_die_wand({ ...LEER, auto }).auto).toEqual(auto);
	for (const neu of [{ ...auto, prozent: 61 }, { ...auto, km: 530 }, { ...auto, prozent: null, km: null }, null]) expect(einarbeiten({ ...LEER, auto }, aenderung_fuer_die_wand({ auto: neu }, LEER)!).auto).toEqual(neu);
});

describe('Am Haus', () => {
	const sonst = { ...TAKT };
	let s: Spielhaus;
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		Object.assign(TAKT, { puls: 300 });
		await leeren();
		s = await spielhaus({ tempo: 0.02 });
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		Object.assign(TAKT, sonst);
		vi.restoreAllMocks();
	});
	const laden = (auto: unknown) => einrichtung_laden(JSON.stringify({ einstellungen: { auto } }));

	it('ohne Eintrag gibt es keins', () => {
		expect(haus().auto).toBeNull();
	});
	it('eingetragen, bevor es den Sensor gibt: Er zählt, sobald er etwas sagt, und danach jede Änderung', async () => {
		await laden(KOMBI);
		expect(haus().auto).toEqual({ name: 'Tank Kombi', prozent: null, km: null, gemeldet: null });
		s.dazu(TANK, '62', { friendly_name: 'Tank', unit_of_measurement: '%' });
		s.dazu(STAND, '2026-12-15T13:20:00+00:00', { friendly_name: 'Gemeldet' });
		await bis(() => haus().auto?.prozent === 62 && haus().auto?.gemeldet !== null);
		expect(haus().auto).toEqual({ name: 'Tank Kombi', prozent: 62, km: null, gemeldet: Date.parse('2026-12-15T13:20:00Z') / 1000 });
		s.setzen(TANK, '58');
		await bis(() => haus().auto?.prozent === 58);
		s.setzen(STAND, '2026-12-15T15:00:00+00:00');
		await bis(() => haus().auto?.gemeldet === Date.parse('2026-12-15T15:00:00Z') / 1000);
		s.setzen(TANK, 'unavailable');
		await bis(() => haus().auto?.prozent === null);
	});
	it('auch nach einem Neustart von Home Assistant', async () => {
		s.setzen(TANK, '40');
		await bis(() => haus().auto?.prozent === 40);
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		expect(haus().auto?.prozent).toBe(40);
		s.setzen(TANK, '39');
		await bis(() => haus().auto?.prozent === 39);
	});
	it('steht in der Datei zum Sichern, wie es hineinkam, und etwas Falsches kommt nicht hinein', async () => {
		expect((await einrichtung_ausgeben()).einstellungen).toEqual({ auto: KOMBI });
		await expect(laden({ ...SAEULE, symbol: 'tankstelle' })).rejects.toThrow('Auto');
		await expect(laden({ entity: 'light.sofa', name: 'Tank' })).rejects.toThrow('Auto');
	});
	it('nachträglich mit Reichweite: Sie zählt sofort und bei jeder Änderung', async () => {
		s.dazu(WEIT, '410', { friendly_name: 'Reichweite', unit_of_measurement: 'km' });
		await laden(SAEULE);
		await bis(() => haus().auto?.km === 410);
		expect(haus().auto).toMatchObject({ name: 'Kombi', symbol: 'zapfsaeule', prozent: 39 });
		s.setzen(WEIT, '390');
		await bis(() => haus().auto?.km === 390);
		s.setzen(WEIT, 'unknown');
		await bis(() => haus().auto?.km === null);
		expect(haus().auto?.prozent).toBe(39);
		expect((await einrichtung_ausgeben()).einstellungen).toEqual({ auto: SAEULE });
	});
});
