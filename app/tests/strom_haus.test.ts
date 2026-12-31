/** Was gerade fließt, wenn es mehr gibt als einen Zähler und ein Dach, und wenn einer davon in Kilowatt misst (lib/server/haus.ts). */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { db } from '#lib/server/db';
import { einstellung, zugang } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { fuer_die_wand } from '#lib/server/fuer_die_wand';
import { haus, haus_beenden, modulleistung, neu_einlesen, stromquellen, verbinden } from '#lib/server/haus';
import { kurve, strom_bereit } from '#lib/server/strom';
import { ereignisstrom } from '#lib/server/live';
import { autarkie } from '#lib/wand';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, mithoeren } from './hilfe';

let s: Spielhaus;
const sensor = (id: string, state: string, einheit?: string) => s.dazu(`sensor.${id}`, state, { friendly_name: id, ...(einheit ? { unit_of_measurement: einheit, device_class: 'power' } : {}) });
const quelle = (type: string, id: string) => ({ type, stat_rate: `sensor.${id}` });
gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	await leeren();
	s = await spielhaus();
	s.zaehler_anhalten();
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	sensor('netz_kw', '0.45', 'kW');
	sensor('dach', '1200', 'W');
	sensor('balkon', '0.3', 'kW');
	sensor('akku', '-0.5', 'kW');
	sensor('ohne_einheit', '700');
	sensor('ampere', '6', 'A');
	sensor('alles', '0.000725', 'MW');
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	vi.restoreAllMocks();
});
beforeEach(async () => void (await db.delete(einstellung)));
const mit = async (...energy_sources: Record<string, unknown>[]) => {
	s.energie.prefs = { energy_sources };
	await neu_einlesen();
	return haus().leistung;
};

describe('Was gerade fließt', () => {
	it('ein Zähler in Kilowatt steht in Watt da', async () => {
		expect(await mit(quelle('grid', 'netz_kw'))).toEqual({ netz: 450, sonne: null, haus: 450 });
		s.setzen('sensor.netz_kw', '1.234');
		await bis(() => haus().leistung?.netz === 1234);
	});
	it('zwei Dächer zählen zusammen, auch in zwei Einheiten, und das Haus stimmt', async () => {
		s.setzen('sensor.netz_kw', '0.45');
		expect(await mit(quelle('grid', 'netz_kw'), quelle('solar', 'dach'), quelle('solar', 'balkon'))).toEqual({ netz: 450, sonne: 1500, haus: 1950 });
		expect(modulleistung()).toBe(1500);
		// Nachts schweigt der eine Wechselrichter. Das andere Dach zählt weiter.
		s.setzen('sensor.balkon', 'unavailable');
		await bis(() => haus().leistung?.sonne === 1200);
		expect(modulleistung()).toBe(1200);
		s.setzen('sensor.balkon', '0.3');
		await bis(() => haus().leistung?.sonne === 1500);
	});
	it('was in den Speicher geht, verbraucht das Haus nicht, und was er abgibt, schon', async () => {
		expect(await mit(quelle('grid', 'netz_kw'), quelle('solar', 'dach'), quelle('battery', 'akku'))).toEqual({ netz: 450, sonne: 1200, speicher: -500, haus: 1150 });
		s.setzen('sensor.akku', '0.8');
		await bis(() => haus().leistung?.speicher === 800);
		expect(haus().leistung!.haus).toBe(2450);
		// Schweigt er, weiß niemand, was das Haus braucht.
		s.setzen('sensor.akku', 'unavailable');
		await bis(() => haus().leistung?.speicher === null);
		expect(haus().leistung).toEqual({ netz: 450, sonne: 1200, speicher: null, haus: null });
		s.setzen('sensor.akku', '-0.5');
		await bis(() => haus().leistung?.speicher === -500);
	});
	it('offene Seiten erfahren es, egal welche Quelle sich ändert', async () => {
		await mit(quelle('grid', 'netz_kw'), quelle('solar', 'dach'), quelle('battery', 'akku'), quelle('home', 'alles'));
		const strom = mithoeren(ereignisstrom(new AbortController().signal, { sitzung: null, person: 'x' }, async () => true, haus));
		for (const [id, wert, was, soll] of [['dach', '1300', 'sonne', 1300], ['akku', '-0.6', 'speicher', -600], ['alles', '0.0008', 'haus', 800], ['netz_kw', '0.5', 'netz', 500]] as const) {
			s.setzen(`sensor.${id}`, wert);
			await bis(() => strom.von('aenderung').some((a) => a.leistung?.[was] === soll));
		}
		await strom.schliessen();
		for (const [id, wert] of [['dach', '1200'], ['akku', '-0.5'], ['alles', '0.000725'], ['netz_kw', '0.45']]) s.setzen(`sensor.${id}`, wert);
		await bis(() => haus().leistung?.netz === 450);
	});
	it('misst jemand das ganze Haus, gilt das', async () => {
		expect((await mit(quelle('grid', 'netz_kw'), quelle('solar', 'dach'), quelle('home', 'alles')))!.haus).toBe(725);
	});
	it('zwei Zähler zählen zusammen. Schweigt einer, weiß es niemand', async () => {
		expect((await mit(quelle('grid', 'netz_kw'), quelle('grid', 'dach')))!.netz).toBe(1650);
		s.setzen('sensor.dach', 'unavailable');
		await bis(() => haus().leistung?.netz === null);
		s.setzen('sensor.dach', '1200');
		await bis(() => haus().leistung?.netz === 1650);
	});
	it.each(['ampere', 'ohne_einheit'])('was nicht in Watt misst, zeigt Hus nicht (%s)', async (id) => {
		expect(await mit(quelle('grid', id), quelle('solar', 'dach'), quelle('solar', id))).toEqual({ netz: null, sonne: null, haus: null });
		expect(strom_bereit()).toBe(false);
	});
	it('steht im Dashboard noch ein Zähler oder ein Dach, das es nicht mehr gibt, zählen die anderen. Taucht es doch auf, zählt es mit', async () => {
		const warnungen = () => vi.mocked(console.warn).mock.calls.map(([x]) => String(x)).filter((x) => x.includes('Energie-Dashboard'));
		vi.mocked(console.warn).mockClear();
		const alle = [quelle('grid', 'alter_zaehler'), quelle('grid', 'netz_kw'), quelle('solar', 'dach'), quelle('solar', 'altes_dach')];
		expect(await mit(...alle)).toEqual({ netz: 450, sonne: 1200, haus: 1650 });
		expect([strom_bereit(), Object.keys((await kurve('1h')).summen)]).toEqual([true, ['bezug', 'einspeisung', 'sonne']]);
		// Gesagt wird es einmal, nicht nach jedem Einlesen.
		await mit(...alle);
		expect(warnungen()).toEqual(['alter_zaehler', 'altes_dach'].map((id) => `Hus: sensor.${id} steht im Energie-Dashboard, in Home Assistant gibt es ihn nicht. Er zählt nicht mit.`));
		sensor('altes_dach', '800', 'W');
		await bis(() => haus().leistung?.sonne === 2000, 10_000);
	});
	it('fällt der Zähler aus und nennt seine Einheit nicht mehr, weiß Hus sie noch: Die Kurve bis dahin bleibt', async () => {
		await mit(quelle('grid', 'netz_kw'));
		s.setzen('sensor.netz_kw', 'unavailable', { unit_of_measurement: undefined });
		await bis(() => haus().leistung?.netz === null);
		expect(strom_bereit()).toBe(true);
		s.setzen('sensor.netz_kw', '0.45', { unit_of_measurement: 'kW' });
		await bis(() => haus().leistung?.netz === 450);
	});
	it('ohne Zähler gibt es keine Zahl', async () => {
		expect(await mit()).toBeNull();
		expect(strom_bereit()).toBe(false);
	});
});

describe('Aus der Datei', () => {
	it('eine oder mehrere, und sie gehen dem Dashboard vor', async () => {
		s.energie.prefs = { energy_sources: [quelle('grid', 'ampere')] };
		await einrichtung_laden(JSON.stringify({ einstellungen: { strom: { netz: 'sensor.netz_kw', sonne: ['sensor.dach', 'sensor.balkon'], speicher: 'sensor.akku', haus: 'sensor.alles' } } }));
		expect(haus().leistung).toEqual({ netz: 450, sonne: 1500, speicher: -500, haus: 725 });
		expect((await einrichtung_ausgeben()).einstellungen.strom).toEqual({ netz: 'sensor.netz_kw', sonne: ['sensor.dach', 'sensor.balkon'], speicher: 'sensor.akku', haus: 'sensor.alles' });
		expect(stromquellen().netz).toEqual(['sensor.netz_kw']);
	});
	it.each([[{ netz: 5 }], [{ sonne: ['sensor.dach', 'Dach'] }], [{ akku: 'sensor.akku' }], [{ haus: ['sensor.alles'] }]])('%j ist keine', async (strom) => {
		await expect(einrichtung_laden(JSON.stringify({ einstellungen: { strom } }))).rejects.toThrow();
	});
});

it('An der Wand zählt der Speicher zur Autarkie, sonst käme nachts alles aus dem Netz', async () => {
	await mit(quelle('grid', 'netz_kw'), quelle('solar', 'dach'), quelle('battery', 'akku'));
	expect(fuer_die_wand(haus()).leistung).toEqual({ netz: 450, sonne: 1200, speicher: -500, haus: null });
	expect([autarkie(100, 0, 900), autarkie(-50, 0, 500), autarkie(1500, 0, -500), autarkie(300, 200, null)]).toEqual([0.9, 1, 0, null]);
	expect(autarkie(500, 1200, -700)).toBe(0.5);
});
