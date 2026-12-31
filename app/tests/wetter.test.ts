/** Woher das Wetter kommt: gesucht, am Grundriss genannt oder unter „Technik“ gewählt. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { einstellung, zugang } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import type { HaZustand } from '#lib/server/ha/modell';
import { fuer_den_rueckblick, haus, haus_beenden, neu_einlesen, verbinden, wetter, wetter_holen } from '#lib/server/haus';
import { wetter_suchen } from '#lib/server/wetterquelle';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';

describe('Ohne Angabe', () => {
	const [TAGE, STUNDEN] = [1, 2];
	const suchen = (l: [id: string, platform: string, kann?: number, mehr?: object][]) =>
		wetter_suchen(new Map(l.map(([id, , supported_features]): [string, HaZustand] => [id, { state: 'sunny', attributes: { supported_features }, seit: 0 }])), l.map(([entity_id, platform, , mehr]) => ({ entity_id, platform, ...mehr })));
	it('die einzige, egal, wie sie heißt und was sie kann', () => {
		expect([suchen([['weather.zuhause', 'openweathermap', STUNDEN]]), suchen([['sun.sun', 'sun']]), suchen([])]).toEqual(['weather.zuhause', null, null]);
	});
	it('sonst die von Met.no. Sie heißt wie der Ort, nicht immer gleich', () => {
		expect(suchen([['weather.a', 'openweathermap', TAGE], ['weather.zuhause', 'met', TAGE | STUNDEN]])).toBe('weather.zuhause');
	});
	it('sonst die erste, die ganze Tage vorhersagt, und zur Not irgendeine', () => {
		expect(suchen([['weather.a', 'nws', STUNDEN], ['weather.c', 'dwd', TAGE], ['weather.b', 'dwd', TAGE]])).toBe('weather.b');
		expect(suchen([['weather.b', 'nws', STUNDEN], ['weather.a', 'nws', STUNDEN]])).toBe('weather.a');
	});
	it('was in Home Assistant ausgeblendet ist, zählt nicht', () => {
		expect(suchen([['weather.a', 'met', TAGE, { hidden_by: 'user' }], ['weather.b', 'dwd', TAGE]])).toBe('weather.b');
	});
});

describe('Am Haus', () => {
	let s: Spielhaus;
	let cookies: Record<string, string>;
	const am_grundriss = (wetter: string) => einrichtung_laden(JSON.stringify({ einstellungen: { grundriss: { himmel: { norden: 0, wetter } } } }));
	const grad = () => wetter()?.temperatur ?? null;
	const waehlen = (entity: string) => rufen('POST', '/einstellungen/home-assistant', { aktion: 'wetter', felder: { entity }, cookies });
	type Wahl = { gewaehlt: string; von_selbst: string | null; alle: { id: string; name: string }[] };
	const technik = async () => (await rufen('GET', '/einstellungen/technik', { cookies })).daten.verbindung.wetter as Wahl;
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		konfig_setzen(konfig_bilden({}));
		await leeren();
		s = await spielhaus();
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		cookies = { hus_sitzung: (await sitzung_anlegen((await person('Anna')).id)).id };
	});
	afterAll(async () => {
		konfig_setzen(undefined);
		haus_beenden();
		await s.schliessen();
		vi.restoreAllMocks();
	});
	beforeEach(async () => void (await db.delete(einstellung)));

	it('gibt es keins, zeigt die Wand auch keins, und unter „Technik“ steht nichts zur Wahl', async () => {
		expect([wetter(), (await technik()).alle]).toEqual([null, []]);
	});
	it('kommt eins dazu, gilt es, auch ohne Grundriss und egal, wie es heißt', async () => {
		s.dazu('weather.zuhause', 'cloudy', { friendly_name: 'Zuhause', temperature: 4, supported_features: 3 }, null, 'met');
		await bis(() => grad() === 4, 8000);
		await wetter_holen();
		expect(wetter()).toMatchObject({ zustand: 'cloudy', tage: expect.arrayContaining([expect.objectContaining({ von: 3.6 })]) });
		s.setzen('weather.zuhause', 'sunny', { friendly_name: 'Zuhause', temperature: 5, supported_features: 3 });
		await bis(() => grad() === 5);
	});
	it('unter „Technik“ lässt sich ein anderes wählen, und es gilt sofort', async () => {
		s.dazu('weather.garten', 'rainy', { friendly_name: 'Wetterstation', temperature: 9, supported_features: 0 }, null, 'demo');
		await neu_einlesen();
		expect(grad(), 'Met.no bleibt').toBe(5);
		expect(await technik()).toEqual({ gewaehlt: '', von_selbst: 'Zuhause', alle: [{ id: 'weather.garten', name: 'Wetterstation' }, { id: 'weather.zuhause', name: 'Zuhause' }] });
		expect((await waehlen('weather.garten')).status).toBe(200);
		expect([grad(), wetter()!.tage], 'sie sagt keine Tage voraus, und die von der anderen gelten hier nicht').toEqual([9, []]);
		expect((await technik()).gewaehlt).toBe('weather.garten');
		s.setzen('weather.garten', 'rainy', { friendly_name: 'Wetterstation', temperature: 8 });
		await bis(() => grad() === 8);
		await waehlen('');
		expect([grad(), (await technik()).gewaehlt, wetter()!.tage.length > 0], 'die Vorhersage ist gleich mit da').toEqual([5, '', true]);
		expect((await waehlen('weather.gibt_es_nicht')).daten.fehler).toBe('Dieses Wetter gibt es in Home Assistant nicht mehr.');
		expect((await waehlen('light.esstisch')).daten.fehler).toBe('Dieses Wetter gibt es in Home Assistant nicht mehr.');
	});
	it('kommt die Vorhersage vom alten erst nach der Wahl an, gilt sie nicht für das neue', async () => {
		s.haengt.add('get_forecasts');
		const vorher = wetter_holen();
		await waehlen('weather.garten');
		s.haengt.clear();
		await vorher;
		expect(wetter()!.tage).toEqual([]);
		await waehlen('');
	});
	it('was am Grundriss steht, gilt weiter, bis jemand etwas wählt', async () => {
		await am_grundriss('weather.garten');
		expect([grad(), (await technik()).von_selbst, fuer_den_rueckblick().wetter]).toEqual([8, 'Wetterstation', 'weather.garten']);
		await waehlen('weather.zuhause');
		expect([grad(), fuer_den_rueckblick().wetter]).toEqual([5, 'weather.zuhause']);
	});
	it('nennt der Grundriss eins, das es nicht mehr gibt, sucht Hus', async () => {
		await am_grundriss('weather.forecast_home');
		expect(grad()).toBe(5);
	});
	it('in der Datei steht es auch', async () => {
		await einrichtung_laden(JSON.stringify({ einstellungen: { wetter: 'weather.garten' } }));
		expect([grad(), (await einrichtung_ausgeben()).einstellungen]).toEqual([8, { wetter: 'weather.garten' }]);
		await expect(einrichtung_laden(JSON.stringify({ einstellungen: { wetter: 'sensor.wetter' } }))).rejects.toThrow('„wetter“ passt so nicht');
	});
});
