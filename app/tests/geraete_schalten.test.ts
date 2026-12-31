/** Geräte aus anderen Häusern am Spielhaus: was Hus davon zeigt, was beim Schalten an Home Assistant hinausgeht und was danach dasteht. */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import type { OhneArt } from '#lib/einstellungen';
import { standsatz } from '#lib/jetzt';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { zugang } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { haus, haus_beenden, neu_einlesen, verbinden } from '#lib/server/haus';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';

let s: Spielhaus;
const kekse: Record<string, Record<string, string>> = {};
const da = (id: string) => haus().geraete[id];
gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ geraete: [], tempo: 0.02 });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	kekse.anna = { hus_sitzung: (await sitzung_anlegen((await person('Anna')).id)).id };
	kekse.ida = { hus_sitzung: (await sitzung_anlegen((await person('Ida', { rolle: 'kind' })).id)).id };
	await verbinden();
	await bis(() => haus().leitung === 'ja');
});
afterEach(() => void (s.aufrufe.length = 0));
afterAll(async () => {
	konfig_setzen(undefined);
	haus_beenden();
	await s.schliessen();
	vi.restoreAllMocks();
});
/** Antwort und was hinausging. */
async function schalten(id: string, was: string, wer = 'anna') {
	const r = await rufen('POST', '/schalten', { cookies: kekse[wer], body: { id, was } });
	return [r.status, s.aufrufe.map((a) => `${a.domain}.${a.service} ${a.ziel.join()}`), ...(r.daten?.fehler === 'Das dürfen nur die Erwachsenen.' ? ['nur Erwachsene'] : [])];
}

it('Im Haus steht, was ein Haushalt am ersten Tag sucht, und der offene Kühlschrank zählt nicht als Tür', () => {
	const gezeigt = (art: string) => Object.values(haus().geraete).filter((g) => g.art === art).map((g) => g.lang).sort();
	expect(gezeigt('sauger')).toEqual(['Robi']);
	expect(gezeigt('tv')).toEqual(['Apple TV Wohnzimmer', 'LG TV Schlafzimmer', 'Samsung Frame Dachboden']);
	expect(gezeigt('melder')).toEqual(['Alarmanlage', 'Kohlenmonoxid im HWR', 'Rauch im Flur', 'Rauch in der Küche', 'Wasser im Bad', 'Wasser im Keller']);
	expect([da('binary_sensor.kuehlschrank'), da('binary_sensor.briefkasten'), da('fan.schlafzimmer'), da('humidifier.ida')]).toEqual([undefined, undefined, undefined, undefined]);
	expect(standsatz(haus()).map((t) => t.text).join('')).not.toMatch(/Kühlschrank|Briefkasten/);
	expect([da('light.spots')?.raum, da('light.spot_1')]).toEqual(['keller', undefined]);
});

describe('Klima', () => {
	const ANLAGE = 'climate.klima_schlafzimmer';
	it('geht an und aus. Ein neues Ziel schaltet sie nicht ein', async () => {
		expect(da(ANLAGE)).toMatchObject({ an: false, kann_kuehlen: true, soll: 22 });
		await rufen('POST', '/schalten', { cookies: kekse.anna, body: { id: ANLAGE, was: 'soll', wert: 24 } });
		await bis(() => da(ANLAGE).soll === 24);
		expect(da(ANLAGE).an).toBe(false);
		s.aufrufe.length = 0;
		expect(await schalten(ANLAGE, 'an')).toEqual([200, [`climate.turn_on ${ANLAGE}`]]);
		await bis(() => da(ANLAGE).an === true);
		s.aufrufe.length = 0;
		expect(await schalten(ANLAGE, 'aus')).toEqual([200, [`climate.turn_off ${ANLAGE}`]]);
		await bis(() => da(ANLAGE).an === false);
	});
	it('kann ein Thermostat es nicht, geht nichts hinaus, und ein Kind schaltet keins', async () => {
		expect(da('climate.bad')).toMatchObject({ an: true, ohne_an: true, ohne_aus: true });
		expect(await schalten('climate.bad', 'aus')).toEqual([400, []]);
		expect(await schalten(ANLAGE, 'an', 'ida')).toEqual([400, [], 'nur Erwachsene']);
	});
});

describe('Der Saugroboter', () => {
	it('fährt los und zurück zur Station', async () => {
		expect(da('vacuum.robi')).toMatchObject({ macht: 'station', raum: 'flur' });
		expect(await schalten('vacuum.robi', 'start')).toEqual([200, ['vacuum.start vacuum.robi']]);
		await bis(() => da('vacuum.robi').macht === 'saugt');
		s.aufrufe.length = 0;
		expect(await schalten('vacuum.robi', 'heim')).toEqual([200, ['vacuum.return_to_base vacuum.robi']]);
		await bis(() => da('vacuum.robi').macht === 'station');
	});
	it('mehr geht nicht, und ein Kind schickt ihn nicht los', async () => {
		for (const was of ['an', 'aus', 'pause', 'locate', 'clean_spot']) expect(await schalten('vacuum.robi', was), was).toEqual([400, []]);
		for (const was of ['start', 'heim']) expect(await schalten('vacuum.robi', was, 'ida'), was).toEqual([400, [], 'nur Erwachsene']);
	});
	it('seine Seite sehen alle, und gibt es ihn nicht mehr, sagt sie das', async () => {
		for (const wer of ['anna', 'ida']) expect((await rufen('GET', '/sauger/vacuum.robi', { cookies: kekse[wer] })).daten, wer).toMatchObject({ id: 'vacuum.robi', name: 'Robi', raum: 'flur', pflege: null });
		for (const id of ['vacuum.weg', 'light.flur']) await expect(rufen('GET', `/sauger/${id}`, { cookies: kekse.anna }), id).rejects.toMatchObject({ status: 404 });
	});
});

describe('Fernseher anderer Hersteller', () => {
	it('gehen an und aus, soweit Home Assistant es kann', async () => {
		expect(da('media_player.samsung_2')).toMatchObject({ an: false, ohne_fernbedienung: true });
		expect(await schalten('media_player.samsung_2', 'an')).toEqual([200, ['media_player.turn_on media_player.samsung_2']]);
		await bis(() => da('media_player.samsung_2').an === true);
		expect(da('media_player.samsung_2').text).toBe('HDMI 1');
		expect(da('media_player.lg')).toMatchObject({ an: true, text: 'Das Erste', ohne_an: true });
		const r = await rufen('POST', '/schalten', { cookies: kekse.anna, body: { id: 'media_player.lg', was: 'an' } });
		expect([r.status, r.daten.fehler]).toEqual([400, 'LG TV Schlafzimmer lässt sich in Home Assistant nicht einschalten.']);
	});
	it('Tasten, Apps und Text gibt es nur am Apple TV', async () => {
		s.aufrufe.length = 0;
		for (const was of ['taste', 'app', 'text']) expect((await rufen('POST', '/schalten', { cookies: kekse.anna, body: { id: 'media_player.samsung_2', was, taste: 'ok', text: 'Netflix' } })).status, was).toBe(400);
		expect(s.aufrufe).toEqual([]);
	});
	it('verliert Home Assistant die Verbindung zum Apple TV, bleibt er einer', async () => {
		s.setzen('media_player.apple_tv', 'off', { supported_features: 448_439, source_list: undefined });
		s.tauschen('media_player.apple_tv', 'Apple', 'Apple TV 4K (gen 3)');
		await neu_einlesen();
		expect(da('media_player.apple_tv')).toMatchObject({ art: 'tv' });
		expect(da('media_player.apple_tv').ohne_fernbedienung).toBeUndefined();
		expect(da('media_player.kueche').art).toBe('homepod');
	});
});

describe('Melder', () => {
	it('schlägt einer an, steht nur noch das da. Schalten lässt er sich nicht', async () => {
		s.setzen('binary_sensor.wasser_keller', 'on');
		await bis(() => da('binary_sensor.wasser_keller').an === true);
		expect(standsatz(haus()).map((t) => [t.text.replace(/\d\d:\d\d/, 'UHR'), t.art])).toEqual([['Wasser im Keller, seit UHR.', 'alarm']]);
		for (const was of ['an', 'aus', 'quittieren']) expect(await schalten('binary_sensor.wasser_keller', was), was).toEqual([400, []]);
		s.setzen('binary_sensor.wasser_keller', 'off');
		await bis(() => da('binary_sensor.wasser_keller').an === false);
		expect(standsatz(haus()).some((t) => t.art === 'alarm')).toBe(false);
	});
	it('ob die Alarmanlage scharf ist, steht nirgends, und entschärfen lässt sie sich nicht', async () => {
		expect(da('alarm_control_panel.haus')).toEqual({ id: 'alarm_control_panel.haus', art: 'melder', melder: 'alarm', name: 'Alarmanlage', lang: 'Alarmanlage', raum: 'flur', symbol: 'alarm', rang: 100, weg: false, seit: 0, an: false });
		for (const was of ['aus', 'an', 'auf', 'entschaerfen']) expect(await schalten('alarm_control_panel.haus', was), was).toEqual([400, []]);
	});
});

describe('„Seit“', () => {
	const [robi, wasser, anlage] = ['vacuum.robi', 'binary_sensor.wasser_keller', 'alarm_control_panel.haus'];
	/** Danach steht alles wieder, wie es war. */
	const ruhe = async () => {
		for (const [id, stand] of [[robi, 'docked'], [wasser, 'off'], [anlage, 'armed_home']] as const) s.setzen(id, stand);
		await bis(() => da(robi).macht === 'station' && !da(wasser).an && !da(anlage).an);
	};
	it('beginnt neu, wenn der Saugroboter etwas anderes tut oder aus „gleich“ ein Alarm wird, auch wenn er schon vorher an war', async () => {
		const seit = async (id: string, stand: string, wann: number, fertig: () => boolean) => (s.setzen(id, stand, {}, wann), await bis(fertig), da(id).seit);
		const jetzt = Math.floor(Date.now() / 1000);
		expect(await seit(robi, 'returning', jetzt - 900, () => da(robi).macht === 'heim')).toBe(jetzt - 900);
		expect(await seit(robi, 'paused', jetzt - 600, () => da(robi).macht === 'steht')).toBe(jetzt - 600);
		expect(await seit(anlage, 'pending', jetzt - 300, () => !!da(anlage).an)).toBe(jetzt - 300);
		expect(await seit(anlage, 'triggered', jetzt - 240, () => da(anlage).lang === 'Alarmanlage ausgelöst')).toBe(jetzt - 240);
		await ruhe();
	});
	it('startet Home Assistant neu, gilt dort alles erst seit eben. Seit wann er saugt und seit wann Wasser im Keller steht, liest Hus im Verlauf nach', async () => {
		// Die älteste Zeit im Haus ist die vom Start. So weit zurück liegt sonst nichts.
		const vor = 9 * 86_400;
		for (const [id, war, ist] of [[robi, 'docked', 'cleaning'], [wasser, 'off', 'on']] as const) {
			s.erlebt(id, [[vor + 7200, war], [vor + 3600, ist]]);
			s.setzen(id, ist, {}, Date.now() / 1000 - vor);
		}
		await bis(() => da(robi).macht === 'saugt' && !!da(wasser).an);
		await neu_einlesen();
		const stunden = (id: string) => (Date.now() / 1000 - vor - da(id).seit) / 3600;
		await bis(() => [robi, wasser].every((id) => Math.abs(stunden(id) - 1) < 0.01));
		await ruhe();
	});
});

it('Wer den Ventilator auswählt, schaltet ihn wie jeden Schalter', async () => {
	await einrichtung_laden(JSON.stringify({ geraete: { 'fan.schlafzimmer': { sichtbar: true } } }));
	expect(da('fan.schlafzimmer')).toMatchObject({ art: 'schalter', an: false, symbol: 'ventilator' });
	expect(await schalten('fan.schlafzimmer', 'an')).toEqual([200, ['homeassistant.turn_on fan.schlafzimmer']]);
	await bis(() => da('fan.schlafzimmer').an === true);
});

it('Eine Lampe an einer Steckdose, die Home Assistant als Licht anzeigt, ist in ihrem Raum eine Lampe, auch für ein Kind', async () => {
	expect([da('light.flurlampe'), da('switch.flurlampe')]).toMatchObject([{ art: 'licht', raum: 'flur', name: 'Stehlampe' }, undefined]);
	expect(await schalten('light.flurlampe', 'an', 'ida')).toEqual([200, ['light.turn_on light.flurlampe']]);
	// Hat jemand an der Steckdose „Nur mit Face ID“ eingeschaltet, führt auch dieser Weg nicht daran vorbei.
	await einrichtung_laden(JSON.stringify({ geraete: { 'switch.flurlampe': { angaben: { freigabe: true } } } }));
	expect(da('light.flurlampe')).toMatchObject({ art: 'schalter', freigabe: true });
	s.aufrufe.length = 0;
	const [status, rufe] = await schalten('light.flurlampe', 'an', 'ida');
	expect([Number(status) >= 400, rufe]).toEqual([true, []]);
	await einrichtung_laden(JSON.stringify({ geraete: { 'switch.flurlampe': null } }));
	expect(da('light.flurlampe').art).toBe('licht');
});

it('Die Suche in den Einstellungen kennt auch, was Hus nicht zeigt. Ein Kind bekommt davon nichts', async () => {
	const liste = async (wer: string) => ((await rufen('GET', '/einstellungen', { cookies: kekse[wer], daten: 'alle' })).daten.ohne_art as OhneArt[]).map((g) => [g.name, g.raum, g.weil]);
	expect(await liste('anna')).toEqual(expect.arrayContaining([['Sonos Küche', 'kueche', undefined], ['Bewegungsmelder Flur', 'flur', undefined], ['Thermometer Keller', 'keller', 'misst'], ['Trockner', 'hwr', 'maschine']]));
	expect(await liste('ida')).toEqual([]);
});
