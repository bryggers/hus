/** „Türen durchgehen“: Jede Tür, jedes Fenster und jedes Tor steht in genau einem Abschnitt, auch was nicht mitzählt, und dann mit dem Grund. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { durchgehen } from '#lib/durchgehen';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { auswahl } from '#lib/server/anpassen';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { geraet, raum, zugang } from '#lib/server/db/schema';
import { haus, haus_beenden, neu_bauen, neu_einlesen, verbinden } from '#lib/server/haus';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';

let s: Spielhaus;
let keks: Record<string, string>;
gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ tempo: 0.02, fremd: true });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	keks = { hus_sitzung: (await sitzung_anlegen((await person('Anna')).id)).id };
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
beforeEach(async () => {
	for (const t of [geraet, raum]) await db.delete(t);
	await neu_bauen();
});
const stand = async () => durchgehen(await auswahl(false));
const verborgen = async () => Object.fromEntries((await stand()).verborgen.map((x) => [x.g.id, x.warum]));
const einstellen = (was: 'geraet' | 'raum', felder: Record<string, string>) => rufen('POST', '/einstellungen/geraete', { aktion: was, felder, cookies: keks });

describe('Was nicht mitzählt, steht mit dem Grund da:', () => {
	it('von selbst nichts. Der zweite Kontakt eines Griffs fehlt, dafür steht der Griff da', async () => {
		expect(await verborgen()).toEqual({});
		const { tueren, innen, wohl_innen, unklar } = await stand();
		const alle = [...tueren, ...innen, ...wohl_innen, ...unklar].map((g) => g.id);
		expect(alle).toContain('sensor.terrassentuer_1');
		expect(alle).not.toContain('binary_sensor.terrassentuer_1');
	});
	it('ein ausgeblendeter Raum mit seinen Türen, jede einmal', async () => {
		await einstellen('raum', { id: 'wohnzimmer', sichtbar: 'aus' });
		const weg = await verborgen();
		expect(Object.keys(weg).filter((id) => id.includes('terrassentuer')).sort()).toEqual([1, 2, 3, 4].map((n) => `sensor.terrassentuer_${n}`));
		expect(new Set(Object.values(weg))).toEqual(new Set(['Raum ausgeblendet']));
	});
	it('ein ausgeblendetes Tor, und unter den Antrieben steht es dann nicht mehr', async () => {
		const TOR = 'cover.garagentor';
		expect((await stand()).antriebe.map((g) => g.id)).toContain(TOR);
		await db.insert(geraet).values({ id: TOR, sichtbar: false });
		await neu_bauen();
		expect((await verborgen())[TOR]).toBe('hier ausgeblendet');
		expect((await stand()).antriebe.map((g) => g.id)).not.toContain(TOR);
	});
	it('was schon Home Assistant ausblendet', async () => {
		s.dazu('binary_sensor.luke', 'off', { friendly_name: 'Luke', device_class: 'door' }, 'dachboden');
		s.verstecken('binary_sensor.luke');
		// Die Tür am Auto ist keine am Haus. Sie fehlt zu Recht, und davon steht auch nichts da.
		s.dazu('binary_sensor.auto_tuer', 'off', { friendly_name: 'Auto Tür', device_class: 'door' }, null, 'tesla_fleet');
		await neu_einlesen();
		expect(await verborgen()).toEqual({ 'binary_sensor.luke': 'in Home Assistant ausgeblendet' });
		for (const id of ['binary_sensor.luke', 'binary_sensor.auto_tuer']) s.entfernen(id);
		await neu_einlesen();
	});
	it('die Tür an einem Schloss zählt trotzdem, und das steht dabei', async () => {
		const schloss = (await stand()).schloesser.find((g) => g.tuer)!;
		await db.insert(geraet).values({ id: String(schloss.tuer), sichtbar: false });
		await neu_bauen();
		const x = (await stand()).verborgen.find((y) => y.g.id === schloss.tuer)!;
		expect([x.warum, x.zaehlt]).toEqual(['zählt über das Schloss trotzdem', true]);
	});
});

it('Kontakte, von denen niemand sagt, was sie sind, zeigen trotzdem, wie sie stehen: So findet man heraus, welche Tür das ist', async () => {
	const { unklar } = await stand();
	expect(unklar.length).toBeGreaterThan(0);
	const { id } = unklar.find((g) => g.id.startsWith('binary_sensor.'))!;
	const gemeldet = async () => (await rufen('GET', '/einstellungen/tueren', { cookies: keks, daten: 'seite' })).daten.stand[id];
	for (const [z, steht] of [['on', 'offen'], ['off', 'zu'], ['on', 'offen'], ['unavailable', null]] as const) {
		s.setzen(id, z);
		await bis(async () => (await gemeldet()) === steht);
	}
	// Auch „nein, keine Tür“ ist eine Antwort. Danach fragt niemand mehr, und zurücknehmen lässt sie sich.
	await einstellen('geraet', { id, sichtbar: 'aus' });
	expect((await stand()).unklar.map((g) => g.id)).not.toContain(id);
	expect((await verborgen())[id]).toBe('hier ausgeblendet');
});
it('sagt auch der Name nichts, steht nur da, wie viele es sind', async () => {
	const davor = (await stand()).stumm;
	s.dazu('binary_sensor.knx_1_1_7', 'off', { friendly_name: 'KNX 1/1/7' }, 'flur');
	await neu_einlesen();
	expect((await stand()).stumm).toBe(davor + 1);
	s.entfernen('binary_sensor.knx_1_1_7');
	await neu_einlesen();
});

it('fragt auch bei sicheren Rollläden nach der Tür, aber nicht bei reinen Lamellen oder ausgeblendeten Antrieben', async () => {
	await einstellen('geraet', { id: 'cover.rollladen_1', sichtbar: 'aus' });
	await einstellen('geraet', { id: 'cover.rollladen_2', tuer: 'sensor.terrassentuer_2' });
	await einstellen('geraet', { id: 'cover.rollladen_3', tuer: '' });
	const { rolllaeden } = await stand();
	expect(rolllaeden.filter((g) => g.raum === 'wohnzimmer').map((g) => [g.id, g.tuer])).toEqual([
		['cover.rollladen_2', 'sensor.terrassentuer_2'], ['cover.rollladen_3', false], ['cover.rollladen_4', null]
	]);
	expect(rolllaeden.every((g) => !g.nur_lamellen && g.art === 'rollladen')).toBe(true);
});

it('bietet denselben Griff einmal an, auch wenn am Rollladen schon sein zweiter Kontakt eingetragen ist', async () => {
	const id = 'cover.rollladen_2';
	const kurz = 'binary_sensor.terrassentuer_2';
	await einstellen('geraet', { id, tuer: kurz });
	const { tueren, geraete } = await auswahl(false);
	const wahl = tueren.filter((t) => t.id.endsWith('.terrassentuer_2'));
	expect(wahl).toHaveLength(1);
	expect(wahl[0].id).toBe(geraete.find((g) => g.id === id)?.tuer);
	expect(haus().geraete[id].tuer).toBe(kurz);
});

it('lässt einen Rollladen nicht an ein Licht oder einen verschwundenen Kontakt hängen', async () => {
	for (const tuer of ['light.sofa', 'binary_sensor.weg']) {
		expect((await einstellen('geraet', { id: 'cover.rollladen_2', tuer })).status).toBe(400);
	}
});
