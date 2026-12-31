/**
 * „Was war“: Wodurch ging das Tor auf, warum brennt ein Licht? Drei Dinge dürfen nie
 * geschehen: dass eine Person dasteht, dass ein Kind es sieht, und dass Hus etwas behauptet,
 * was Home Assistant nicht weiß.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { spielhaus, TOKEN, type Grund, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { geraet, zugang, type Benutzer } from '#lib/server/db/schema';
import type { Def } from '#lib/server/ha/modell';
import { mit_ausfaellen, UNBEKANNT, ursache, vorgaenge, type Logzeile, type Umfeld } from '#lib/server/ha/ursachen';
import { haus, haus_beenden, neu_bauen, neu_einlesen, verbinden } from '#lib/server/haus';
import { ingress_konfig_setzen } from '#lib/server/ingress';
import { FRIST } from '#lib/server/was_war';
import { meldungen } from '#lib/jetzt';
import { darf_was_war } from '#lib/rollen';
import { farbe, fuss_text, hat_verlauf, neben_text, stand_satz, zeiten, type Vorgang } from '#lib/was_war';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, g, h, leeren, person, r, rufen } from './hilfe';

/** Als App in Home Assistant bekommt Hus seinen Zugang vom Supervisor. */
const env = vi.hoisted(() => ({ app: undefined as string | undefined, url: undefined as string | undefined }));
vi.mock('./umgebung', async (echt) => {
	const m = (await echt()) as object;
	return Object.defineProperties({ ...m }, { HA_APP_SLUG: { get: () => env.app, enumerable: true }, HA_URL: { get: () => env.url, enumerable: true }, HA_TOKEN: { get: () => (env.url ? TOKEN : undefined), enumerable: true } });
});

/* ------------------------------------------------------------------ */
/* Deuten, ohne Home Assistant                                          */
/* ------------------------------------------------------------------ */

const def = (id: string, art: Def['art'], werte: Partial<Def> = {}): Def => ({ id, art, name: id, lang: id, raum: 'flur', symbol: 'licht-decke', rang: 1, ...werte });
const LAMPE = def('light.flur', 'licht');
const TOR = def('cover.tor', 'tor', { lang: 'Garagentor' });
const KLASSEN: Record<string, string> = { 'binary_sensor.pir': 'motion', 'binary_sensor.praesenz': 'occupancy', 'binary_sensor.bett_helfer': 'occupancy', 'binary_sensor.anna_da': 'presence', 'binary_sensor.klappe': 'door', 'sensor.lux': 'illuminance', 'event.klingel': 'doorbell', 'event.taster': 'button' };
/** Was Hus zeigt, wie es heißt und als was es jemand eingerichtet hat. */
const GEZEIGT: Record<string, [Def['art'], string]> = {
	'binary_sensor.haustuer': ['oeffnung', 'Haustür'],
	'cover.tor': ['tor', 'Garagentor'],
	'light.lesen': ['licht', 'Leselampe Anna'],
	'person.anna': ['person', 'Anna'],
	'switch.annas_lader': ['schalter', 'Annas Ladegerät'],
	'input_boolean.anna_schlaeft': ['licht', 'Anna schläft'],
	'device_tracker.bens_iphone': ['oeffnung', 'Bens iPhone'],
	'script.anna_kommt': ['licht', 'Anna kommt']
};
const ZIGBEE: Record<string, [modell: string, klassen?: string[]]> = {
	'Flur Taster': ['Hue dimmer switch'],
	'Flur oben/Knopf': ['Pushbutton transmitter module'],
	'Bens Taster': ['TRADFRI remote control'],
	'Taster Relais': ['Smart switch module with relay'],
	'Schalter mit Klasse': ['Smart switch', ['button']],
	'Diele Bewegung': ['Motion sensor', ['occupancy', 'battery']],
	Bewegungslicht: ['Hue white bulb']
};
const u: Umfeld = {
	hus: 'u-hus',
	allein: true,
	klasse: (id) => KLASSEN[id] ?? null,
	am_geraet: (id) => !/helfer|^input_/.test(id),
	raum: (id) => (/zone|person|tracker|^input_/.test(id) ? null : 'Küche'),
	mqtt: (n) => (Object.hasOwn(ZIGBEE, n) ? { modell: ZIGBEE[n][0], klassen: ZIGBEE[n][1] ?? [], raum: 'Flur' } : null),
	geraet: (id) => (Object.hasOwn(GEZEIGT, id) ? { art: GEZEIGT[id][0], lang: GEZEIGT[id][1] } : undefined)
};
const automation = (quelle: string): Grund => ({ context_event_type: 'automation_triggered', context_domain: 'automation', context_name: 'Anna kommt heim: Licht an', context_message: `triggered by ${quelle}`, context_source: quelle, context_entity_id: 'automation.anna_kommt_heim' });
const homekit = (befehl: string): Grund => ({ context_event_type: 'homekit_state_change', context_domain: 'homekit', context_name: 'HomeKit', context_message: `send command ${befehl} for Annas Lampe`, context_entity_id: 'light.annas_lampe' });
const dienst = (domain: string, service: string, wer?: string): Grund => ({ context_event_type: 'call_service', context_domain: domain, context_service: service, ...(wer ? { context_user_id: wer } : {}) });

/** Zustände mit Ursache, Sekunden nach T. `ohne`: steht im Verlauf, aber nicht im Logbuch, wie das erste nach einem Neustart. */
const T = Date.parse('2026-11-18T12:00:00+01:00') / 1000;
type Schritt = [nach_s: number, state: string, grund?: Grund | 'ohne'];
function lesen(d: Def, l: Schritt[], hier: string | null = null) {
	const log = l.filter((x) => x[2] !== 'ohne').map(([t, state, grund]): Logzeile => ({ when: T + t, state, entity_id: d.id, ...(grund as Grund | undefined) }));
	return vorgaenge(d, l.map(([t, s]) => ({ s, lu: T + t })), log, u, hier);
}
const worte = (l: Vorgang[]) => l.map((v) => `${v.titel} | ${v.grund ?? '-'}`);

describe('Wodurch', () => {
	const text = (x: Grund) => ursache(x as unknown as Logzeile, u, 'Flur')?.text ?? null;
	it.each([
		['Taster', automation('state of event.taster'), 'Taster Küche'],
		['Taster über MQTT, im selben Raum', automation('mqtt topic zigbee2mqtt/Flur Taster/action'), 'Taster'],
		['Taster über MQTT, Schrägstriche davor und im Namen', automation('mqtt topic haus/zigbee2mqtt/Flur oben/Knopf'), 'Taster'],
		['ein Zigbee-Gerät mit einer Taste als Entity', automation('mqtt topic zigbee2mqtt/Schalter mit Klasse/action'), 'Taster'],
		['Bewegungsmelder über MQTT', automation('mqtt topic zigbee2mqtt/Diele Bewegung'), 'Bewegungsmelder'],
		['Klingel', automation('state of event.klingel'), 'Klingel Küche'],
		['Bewegungsmelder', automation('state of binary_sensor.pir'), 'Bewegungsmelder Küche'],
		['Präsenzmelder', automation('state of binary_sensor.praesenz'), 'Bewegungsmelder Küche'],
		['eine Tür, die Hus zeigt', automation('state of binary_sensor.haustuer'), 'Automation: Haustür'],
		['ein Kontakt, den Hus nicht zeigt', automation('state of binary_sensor.klappe'), 'Automation: Kontakt Küche'],
		['das Tor', automation('state of cover.tor'), 'Automation: Garagentor'],
		['Messwert', automation('numeric state of sensor.lux'), 'Automation: Helligkeit Küche'],
		['Sonnenuntergang', automation('sun event sunset with offset'), 'Automation: Sonnenuntergang'],
		['Uhrzeit', automation('time'), 'Automation: Uhrzeit'],
		['Uhrzeit nach Muster', automation('time pattern'), 'Automation: Uhrzeit'],
		['jemand kam oder ging', automation('numeric state of zone.home'), 'Automation: Anwesenheit'],
		['etwas, das Hus nicht kennt', automation('event anna_ist_da'), 'Automation'],
		['Kalender', automation('state of calendar.muell'), 'Automation: Kalender'],
		['Automation ohne Auslöser', { context_event_type: 'automation_triggered', context_domain: 'automation', context_message: 'triggered' }, 'Automation'],
		['Home-App', homekit('turn_on'), 'Home-App'],
		['Hus selbst', dienst('light', 'turn_on', 'u-hus'), 'Hus'],
		['jemand in Home Assistant', dienst('light', 'turn_on', 'u-ben'), 'in Home Assistant'],
		['ein Skript', { context_event_type: 'script_started', context_domain: 'script', context_name: 'Bens Skript' }, 'Skript'],
		['ein Aufruf ohne Benutzer', dienst('light', 'turn_on'), null],
		['die Gruppe folgt ihrer Lampe', { context_entity_id: 'light.flur_1', context_state: 'on' }, null],
		['gar nichts', {}, null]
	])('%s', (_, x, soll) => expect(text(x)).toBe(soll));

	it('nennt nie eine Person: nicht als Benutzer, nicht als Auslöser, nicht im Namen einer Automation oder eines Geräts', () => {
		const alle = [automation('state of person.anna'), automation('state of device_tracker.bens_iphone'), automation('state of switch.annas_lader'), automation('mqtt topic zigbee2mqtt/Annas Taster/action'), automation('mqtt topic owntracks/anna/iphone'), automation('event anna_kommt'), homekit('turn_on'), homekit('Annas Befehl'), dienst('light', 'turn_on', 'u-anna'), dienst('script', 'turn_on', 'u-anna'), dienst('light', 'annas_dienst', 'u-anna')];
		for (const x of alle) {
			const l = lesen(LAMPE, [[0, 'off'], [60, 'on', x], [120, 'off', x]], 'Flur');
			expect(l).toHaveLength(2);
			expect(JSON.stringify(l), JSON.stringify(x)).not.toMatch(/anna|ben(?!annt)|iphone|u-/i);
		}
		expect(text(automation('state of person.anna'))).toBe('Automation: Anwesenheit');
	});
	it('beim Namen nennt es nur feste Geräte, die Hus zeigt, auch wenn jemand ein Telefon oder einen Helfer als Licht eingerichtet hat', () => {
		// So heißt sie überall in Hus. Räume und Lampen dürfen das.
		expect(text(automation('state of light.lesen'))).toBe('Automation: Leselampe Anna');
		for (const id of ['input_boolean.anna_schlaeft', 'device_tracker.bens_iphone', 'script.anna_kommt', 'switch.annas_lader', 'person.anna', 'binary_sensor.anna_da', 'automation.anna_kommt_heim', 'input_select.anna', 'sensor.annas_uhr_akku']) expect(text(automation(`state of ${id}`)), id).toMatch(/^Automation(: (Anwesenheit|Schalter Küche))?$/);
	});
	it.each([
		['ein Ereignis ohne Klasse ist kein Taster', 'state of event.neue_nachricht', 'Automation'],
		['ein Knopf auf einer Seite auch nicht', 'state of input_button.anna_ruft', 'Automation'],
		['„Bett belegt“ als Helfer ist kein Bewegungsmelder', 'state of binary_sensor.bett_helfer', 'Automation'],
		['ein Zigbee-Gerät, das nur Taster heißt, aber ein Relais ist', 'mqtt topic zigbee2mqtt/Taster Relais/action', 'Automation'],
		['eine Lampe mit „Bewegung“ im Namen', 'mqtt topic zigbee2mqtt/Bewegungslicht', 'Automation'],
		['ein Thema, zu dem es kein Gerät gibt', 'mqtt topic zigbee2mqtt/Flur Schalter unten/action', 'Automation'],
		['ein Thema von irgendwo', 'mqtt topic nodered/taster/action', 'Automation']
	])('nur, was belegt ist: %s', (_, quelle, soll) => expect(text(automation(quelle))).toBe(soll));
	it('benutzt noch jemand das Konto von Hus, war es vielleicht nicht Hus', () => {
		const bei = (w: Partial<Umfeld>, b = 'turn_on') => ursache(dienst('light', b, 'u-hus') as unknown as Logzeile, { ...u, ...w })?.text;
		expect([bei({}), bei({ allein: false }), bei({ hus: null }), bei({ hus: 'u-anderer' })]).toEqual(['Hus', 'Hus oder Home Assistant', 'Hus oder Home Assistant', 'in Home Assistant']);
	});
});

describe('Was', () => {
	it('eine Lampe, das Neueste zuerst', () => {
		const l = lesen(LAMPE, [[0, 'off'], [600, 'on', automation('state of binary_sensor.pir')], [900, 'off']]);
		expect(worte(l)).toEqual([`ging aus | ${UNBEKANNT}`, 'ging an | Bewegungsmelder Küche']);
		expect(l[1]).toMatchObject({ am: (T + 600) * 1000, danach: 'an' });
	});
	it('fängt an zu schließen und bleibt offen: beides steht da, und dass „Schließen“ schuld ist, sagt niemand', () => {
		const l = lesen(TOR, [[0, 'closed'], [60, 'opening', homekit('open_cover')], [75, 'open'], [2400, 'closing'], [2408, 'open', homekit('close_cover')]]);
		expect(worte(l)).toEqual(['blieb offen stehen | kurz nach „Schließen“ aus der Home-App', `fing an zu schließen | ${UNBEKANNT}`, 'ging auf | Home-App']);
		expect(l[0]).toMatchObject({ danach: 'offen', angefangen: (T + 2400) * 1000 });
	});
	it('dasselbe ganz ohne Ursache', () => {
		expect(worte(lesen(TOR, [[0, 'open'], [60, 'closing'], [72, 'open']]))).toEqual([`blieb offen stehen | ${UNBEKANNT}`, `fing an zu schließen | ${UNBEKANNT}`]);
	});
	it('geht das Tor auf, obwohl „Schließen“ kam, nennt Hus den Befehl beim Wort', () => {
		expect(worte(lesen(TOR, [[0, 'closed'], [60, 'opening', homekit('close_cover')], [75, 'open']]))).toEqual(['ging auf | kurz nach „Schließen“ aus der Home-App']);
		expect(worte(lesen(TOR, [[0, 'closed'], [60, 'opening', dienst('cover', 'close_cover', 'u-hus')], [75, 'open']]))).toEqual(['ging auf | kurz nach „Schließen“ aus Hus']);
		expect(worte(lesen(LAMPE, [[0, 'off'], [60, 'on', homekit('turn_off')]]))).toEqual(['ging an | kurz nach „Aus“ aus der Home-App']);
	});
	it('passen Befehl und Wirkung nicht zusammen, steht überall „kurz nach“', () => {
		const schloss = def('lock.tuer', 'schloss');
		const laden = def('cover.rollladen', 'rollladen');
		expect(worte(lesen(LAMPE, [[0, 'on'], [60, 'off', homekit('turn_on')]]))).toEqual(['ging aus | kurz nach „An“ aus der Home-App']);
		expect(worte(lesen(schloss, [[0, 'locked'], [60, 'unlocking', dienst('lock', 'lock', 'u-ben')], [62, 'unlocked']]))).toEqual(['aufgeschlossen | kurz nach „Abschließen“ in Home Assistant']);
		expect(worte(lesen(laden, [[0, 'open'], [60, 'closing', homekit('open_cover')], [70, 'open']]))).toEqual(['fuhr herunter | kurz nach „Öffnen“ aus der Home-App']);
		const auf = (wert: number) => ({ ...homekit(''), context_message: `send command set_cover_position to ${wert} for Annas Rollladen` });
		expect(worte(lesen(laden, [[0, 'open'], [60, 'closing', auf(100)], [70, 'open'], [600, 'opening', auf(100)], [610, 'open'], [900, 'closing', auf(30)], [910, 'open']]))).toEqual(['fuhr herunter | Home-App', 'fuhr hoch | Home-App', 'fuhr herunter | kurz nach „auf 100 %“ aus der Home-App']);
	});
	it('ein Skript zu starten heißt auch `turn_on`, ist aber kein „An“ für die Lampe', () => {
		for (const d of ['script', 'scene', 'automation']) expect(worte(lesen(LAMPE, [[0, 'on'], [60, 'off', dienst(d, 'turn_on', 'u-hus')]]))[0], d).toMatch(/^ging aus \| (Hus|Automation)$/);
	});
	it('eine zweite Änderung im selben Nachlauf erklärt derselbe Befehl nicht mehr sicher', () => {
		const taster = automation('state of event.taster');
		// Home Assistant schreibt beides dem Taster zu, auch wenn nach drei Sekunden jemand den Schalter an der Wand drückt.
		expect(worte(lesen(LAMPE, [[0, 'off'], [60, 'on', taster], [63, 'off', taster], [70, 'on', taster]]))).toEqual(['ging an | Taster Küche', 'ging aus | kurz nach Taster Küche', 'ging an | Taster Küche']);
		expect(worte(lesen(LAMPE, [[0, 'off'], [60, 'on', homekit('turn_on')], [62, 'off', homekit('turn_off')]]))).toEqual(['ging aus | Home-App', 'ging an | Home-App']);
	});
	it('zweimal an binnen einer halben Sekunde: jede Änderung bekommt ihre eigene Ursache', () => {
		expect(worte(lesen(LAMPE, [[0, 'off'], [60, 'on', automation('state of event.taster')], [60.2, 'off'], [60.4, 'on', homekit('turn_on')]]))).toEqual(['ging an | Home-App', `ging aus | ${UNBEKANNT}`, 'ging an | Taster Küche']);
	});
	it('passt keine Zeile im Logbuch genau oder passen zwei, ist die Ursache nicht bekannt', () => {
		const war = [{ s: 'off', lu: T }, { s: 'on', lu: T + 60 }];
		const z = (nach: number, x: Grund): Logzeile => ({ when: T + 60 + nach, state: 'on', entity_id: LAMPE.id, ...x });
		const [a, b] = [homekit('turn_on'), automation('time')];
		expect([[z(0, a)], [z(0.3, a)], [z(0, a), z(0, b)], [{ ...z(0, a), entity_id: 'light.andere' }]].map((log) => worte(vorgaenge(LAMPE, war, log, u))[0])).toEqual(['ging an | Home-App', ...Array(3).fill(`ging an | ${UNBEKANNT}`)]);
	});
	it('ein Schloss, das klemmt, ist weder auf- noch abgeschlossen', () => {
		const d = def('lock.tuer', 'schloss');
		const l = lesen(d, [[0, 'locked'], [60, 'unlocking', homekit('unlock')], [63, 'jammed', homekit('unlock')]]);
		expect(worte(l)).toEqual(['klemmt | kurz nach „Aufschließen“ aus der Home-App', 'fing an aufzuschließen | Home-App']);
		expect(l[0]).toMatchObject({ symbol: 'warnung', danach: 'klemmt' });
		expect(worte(lesen(d, [[0, 'unlocked'], [60, 'locking'], [63, 'jammed'], [90, 'locking'], [93, 'locked']]))).toEqual([`abgeschlossen | ${UNBEKANNT}`, `klemmte | ${UNBEKANNT}`, `fing an abzuschließen | ${UNBEKANNT}`]);
		// Auf war es vielleicht nie: Dass es sich löst, ist kein Aufschließen.
		expect(worte(lesen(d, [[0, 'locked'], [60, 'jammed'], [90, 'unlocked']]))).toEqual([`klemmte nicht mehr | ${UNBEKANNT}`, `klemmte | ${UNBEKANNT}`]);
		expect(worte(lesen(d, [[0, 'locked'], [60, 'jammed'], [90, 'unlocking'], [92, 'unlocked']]))[0]).toBe(`aufgeschlossen | ${UNBEKANNT}`);
		expect(worte(lesen(d, [[0, 'locked'], [60, 'unavailable'], [90, 'jammed']]))).toEqual(['meldete sich nicht | danach verklemmt']);
	});
	it('eine Fahrt ist eine Zeile: offen ab dem ersten Spalt, zu erst, wenn es zu ist, wie bei „seit“', () => {
		const l = lesen(TOR, [[0, 'closed'], [60, 'opening', automation('time')], [75, 'open'], [600, 'closing', homekit('close_cover')], [615, 'closed']]);
		expect(l.map((v) => [v.titel, v.grund, v.am / 1000 - T])).toEqual([['ging zu', 'Home-App', 615], ['ging auf', 'Automation: Uhrzeit', 60]]);
		// So weit zurück muss das Logbuch reichen.
		expect(l[0].ab).toBe((T + 600) * 1000);
	});
	it('fährt es noch, steht das da, und kehrt es um, auch', () => {
		expect(worte(lesen(TOR, [[0, 'closed'], [60, 'opening']]))).toEqual([`öffnet | ${UNBEKANNT}`]);
		expect(worte(lesen(TOR, [[0, 'open'], [60, 'closing'], [65, 'opening'], [70, 'open']]))).toEqual([`ging auf | ${UNBEKANNT}`, `fing an zu schließen | ${UNBEKANNT}`]);
		expect(worte(lesen(TOR, [[0, 'closed'], [60, 'opening'], [65, 'closed']]))).toEqual([`blieb zu | ${UNBEKANNT}`, `fing an zu öffnen | ${UNBEKANNT}`]);
	});
	it('Schloss', () => {
		const d = def('lock.tuer', 'schloss');
		expect(worte(lesen(d, [[0, 'unlocked'], [60, 'locking', automation('sun event sunset')], [62, 'locked'], [600, 'unlocking', dienst('lock', 'unlock', 'u-hus')], [602, 'unlocked'], [700, 'locking'], [702, 'unlocked']]))).toEqual([`blieb offen | ${UNBEKANNT}`, `fing an abzuschließen | ${UNBEKANNT}`, 'aufgeschlossen | Hus', 'abgeschlossen | Automation: Sonnenuntergang']);
		expect(worte(lesen(d, [[0, 'unlocked'], [60, 'locked', homekit('lock')]]))).toEqual(['abgeschlossen | Home-App']);
		// Schon auf, und jemand lässt die Tür aufspringen: Aufgeschlossen wurde da nichts mehr.
		expect(worte(lesen(d, [[0, 'locked'], [60, 'unlocking', homekit('unlock')], [62, 'unlocked'], [300, 'opening'], [303, 'open'], [306, 'unlocked']]))).toEqual([`geöffnet | ${UNBEKANNT}`, 'aufgeschlossen | Home-App']);
		// Mitten im Öffnen verstummt: Ob es aufging, weiß niemand.
		expect(worte(lesen(d, [[0, 'unlocked'], [300, 'opening'], [303, 'unavailable']]))).toEqual(['meldet sich nicht mehr | -', `fing an zu öffnen | ${UNBEKANNT}`]);
	});
	it('ein Vorhang geht seitlich auf und zu, auch im Verlauf', () => {
		const d = def('cover.stoff', 'rollladen', { behang: 'vorhang' });
		expect(worte(lesen(d, [[0, 'open'], [60, 'closing'], [70, 'closed'], [120, 'opening']]))).toEqual([`geht auf | ${UNBEKANNT}`, `ging zu | ${UNBEKANNT}`]);
	});
	it('ein Rollladen bleibt oft auf halber Höhe stehen, das ist nichts Besonderes', () => {
		const d = def('cover.rollladen', 'rollladen');
		expect(worte(lesen(d, [[0, 'open'], [60, 'closing', homekit('set_cover_position')], [70, 'open'], [600, 'opening'], [610, 'open']]))).toEqual([`fuhr hoch | ${UNBEKANNT}`, 'fuhr herunter | Home-App']);
		expect(worte(lesen(d, [[0, 'open'], [60, 'closed'], [90, 'open']]))).toEqual([`fuhr hoch | ${UNBEKANNT}`, `fuhr herunter | ${UNBEKANNT}`]);
	});
	it('ein Kontakt weiß nie, wodurch: Dort steht nur die Zeit und einmal darunter, warum', () => {
		const d = def('sensor.griff', 'oeffnung', { form: 'fenster' });
		const l = lesen(d, [[0, 'closed'], [60, 'tilted'], [120, 'open'], [180, 'closed']]);
		expect(worte(l)).toEqual(['ging zu | -', 'ging auf | -', 'wurde gekippt | -']);
		expect(l.map((v) => v.symbol)).toEqual(['fenster-zu', 'fenster-offen', 'fenster-gekippt']);
		expect(fuss_text(g('sensor.griff', 'oeffnung'), { vorgaenge: l, reicht: 'ende' })).toBe(`${UNBEKANNT}: Ein Kontakt meldet nur, ob auf oder zu ist. Älteres weiß Home Assistant nicht mehr.`);
	});
	it('Schalter, Maschine, USV', () => {
		expect(worte(lesen(def('switch.a', 'schalter'), [[0, 'off'], [60, 'on', dienst('switch', 'turn_on', 'u-ben')], [90, 'off']]))).toEqual([`ausgeschaltet | ${UNBEKANNT}`, 'eingeschaltet | in Home Assistant']);
		// Pause und Nachlauf sind für Hus derselbe Lauf.
		expect(worte(lesen(def('sensor.wm', 'maschine', { symbol: 'waschmaschine' }), [[0, 'off'], [60, 'running'], [90, 'paused'], [120, 'running'], [900, 'off']]))).toEqual(['hörte auf | -', 'fing an | -']);
		// Schaltet eine Automation, steht sie auch an einer Maschine.
		expect(worte(lesen(def('switch.heizung', 'maschine', { symbol: 'heizung' }), [[0, 'off'], [60, 'on', automation('state of climate.bad')], [900, 'off']]))).toEqual(['hörte auf | -', 'fing an | Automation: Thermostat Küche']);
		expect(lesen(def('binary_sensor.usv', 'maschine', { symbol: 'usv' }), [[0, 'off'], [60, 'on'], [90, 'off']]).map((v) => v.titel)).toEqual(['wieder am Netz', 'Strom fiel aus']);
	});
});

describe('Lücken', () => {
	it('war ein Gerät weg und steht danach wie vorher da, war nichts', () => {
		for (const weg of ['unavailable', 'unknown', '']) {
			expect(lesen(LAMPE, [[0, 'on'], [60, weg], [120, 'on']]), weg).toEqual([]);
			expect(lesen(TOR, [[0, 'closed'], [60, weg], [70, 'unknown'], [120, 'closed']]), weg).toEqual([]);
		}
	});
	it.each([
		['Lampe', LAMPE, 'on', 'off', 'danach aus'],
		['Tor', TOR, 'closed', 'open', 'danach offen'],
		['Fenster', def('sensor.griff', 'oeffnung', { form: 'fenster' }), 'closed', 'tilted', 'danach gekippt'],
		['Schloss', def('lock.tuer', 'schloss'), 'locked', 'unlocked', 'danach nicht abgeschlossen'],
		['Rollladen', def('cover.rollladen', 'rollladen'), 'open', 'closed', 'danach unten']
	] as [string, Def, string, string, string][])('steht es danach anders da, ist das kein „ging auf“: %s', (_, d, davor, danach, text) => {
		for (const weg of ['unavailable', 'unknown']) {
			// Nach einem Neustart steht der Aussetzer nicht im Logbuch, der Zustand danach aber schon, und wie ein gewöhnlicher.
			const l = lesen(d, [[0, davor], [60, weg, 'ohne'], [150, danach]]);
			expect(worte(l)).toEqual([`meldete sich nicht | ${text}`]);
			expect(l[0]).toMatchObject({ am: (T + 60) * 1000, bis: (T + 150) * 1000 });
		}
	});
	it('die Ursache von vor dem Aussetzer erklärt nicht, was danach ist', () => {
		expect(JSON.stringify(lesen(LAMPE, [[0, 'on'], [60, 'unavailable'], [62, 'off', automation('time')]]))).not.toContain('Automation');
	});
	it('kommt das Tor zurück und fährt gerade, zählt, von wo', () => {
		// War offen und fährt zu: Es ging zu.
		expect(worte(lesen(TOR, [[0, 'open'], [60, 'unavailable'], [61, 'closing'], [75, 'closed']]))).toEqual([`ging zu | ${UNBEKANNT}`]);
		// War zu und fährt zu: Dazwischen muss es offen gewesen sein.
		expect(worte(lesen(TOR, [[0, 'closed'], [60, 'unavailable'], [61, 'closing'], [75, 'closed']]))).toEqual([`ging zu | ${UNBEKANNT}`, 'meldete sich nicht | danach offen']);
	});
	it('mitten in der Fahrt weg: Was daraus wurde, behauptet Hus nicht', () => {
		expect(worte(lesen(TOR, [[0, 'closed'], [60, 'opening', homekit('open_cover')], [63, 'unavailable'], [200, 'closed']]))).toEqual(['meldete sich nicht | danach zu', 'fing an zu öffnen | Home-App']);
	});
	it('mitten in der Fahrt weg und noch nicht wieder da: Es „öffnet“ nicht mehr, und seit wann niemand etwas weiß, steht da', () => {
		const l = lesen(TOR, [[0, 'closed'], [60, 'opening', homekit('open_cover')], [63, 'unavailable']]);
		expect(worte(l)).toEqual(['meldet sich nicht mehr | -', 'fing an zu öffnen | Home-App']);
		expect(l[0].am).toBe((T + 63) * 1000);
		expect(worte(lesen(def('cover.rollladen', 'rollladen'), [[0, 'open'], [60, 'closing'], [63, 'unknown']]))).toEqual(['meldet sich nicht mehr | -', `fuhr herunter | ${UNBEKANNT}`]);
		expect(worte(lesen(LAMPE, [[0, 'off'], [60, 'on'], [90, 'unavailable'], [95, 'unknown']]))).toEqual(['meldet sich nicht mehr | -', `ging an | ${UNBEKANNT}`]);
	});
	describe('in einer Gruppe', () => {
		const zeilen = (...l: [number, string][]) => l.map(([t, s]) => ({ s, lu: T + t }));
		const was = (gruppe: [number, string][], ...glieder: [number, string][][]) => worte(vorgaenge(TOR, mit_ausfaellen(zeilen(...gruppe), glieder.map((g) => zeilen(...g))), [], u));
		it('fällt das offene Tor aus, nennt Home Assistant die Gruppe „zu“. Zugegangen ist nichts', () => {
			expect(was([[0, 'open'], [60.01, 'closed']], [[0, 'open'], [60, 'unavailable']], [[0, 'closed']])).toEqual(['meldet sich nicht mehr | -']);
			// Es kommt wieder und ist noch offen: Es war nichts.
			expect(was([[0, 'open'], [60.01, 'closed'], [90.01, 'open']], [[0, 'open'], [60, 'unavailable'], [90, 'open']], [[0, 'closed']])).toEqual([]);
			expect(was([[0, 'open'], [60.01, 'closed']], [[0, 'open'], [60, 'unavailable'], [90, 'closed']], [[0, 'closed']])).toEqual(['meldete sich nicht | danach zu']);
		});
		it('melden sich alle, ändert sich nichts, auch wenn die Gruppe einen Augenblick später nachrechnet', () => {
			expect(was([[0, 'closed'], [60.02, 'opening'], [75.02, 'open'], [600.02, 'closed']], [[0, 'closed'], [60, 'opening'], [75, 'open'], [600, 'closed']], [[0, 'closed']])).toEqual([`ging zu | ${UNBEKANNT}`, `ging auf | ${UNBEKANNT}`]);
		});
		it('ohne Mitglieder bleibt der Verlauf, wie er ist', () => {
			const l = zeilen([0, 'open'], [60, 'closed']);
			expect(mit_ausfaellen(l, [])).toBe(l);
		});
	});
	it('der älteste Zustand im Verlauf ist kein Ereignis: Was davor war, weiß niemand', () => {
		expect(lesen(LAMPE, [[0, 'on', homekit('turn_on')]])).toEqual([]);
		expect(lesen(LAMPE, [])).toEqual([]);
	});
});

describe('Wie es dasteht', () => {
	const jetzt = new Date('2026-11-18T17:40:00+01:00');
	const am = (zeit: string) => Date.parse(`2026-11-${zeit}+01:00`);
	it('Uhrzeit auf die Minute, mit Sekunden nur bei Nachbarn, ab gestern mit Tag', () => {
		const l = ['18T15:05:52', '18T15:05:39', '18T08:20:45', '17T21:35:00', '15T11:50:34', '15T11:50:11'].map((z) => ({ am: am(z) }));
		expect(zeiten(l, jetzt)).toEqual(['15:05:52', '15:05:39', '08:20', 'Gestern, 21:35', 'So., 15.\u00a0Nov., 11:50:34', 'So., 15.\u00a0Nov., 11:50:11']);
		expect(zeiten([{ am: am('18T08:15:00'), bis: am('18T08:20:00') }, { am: am('17T23:50:00'), bis: am('18T00:10:00') }], jetzt)).toEqual(['08:15 bis 08:20', 'Gestern, 23:50 bis 00:10']);
		expect(neben_text({ am: 0, titel: '', symbol: '', grund: null }, '08:20')).toBe('08:20');
	});
	it('wird die Uhr zurückgestellt, steht nicht zweimal dieselbe Zeit da', () => {
		const l = ['03:10:00+01:00', '02:30:20+01:00', '02:30:05+01:00', '02:30:00+02:00', '01:30:00+02:00'].map((z) => ({ am: Date.parse(`2027-10-31T${z}`) }));
		expect(zeiten(l, new Date('2027-10-31T09:00:00+01:00'))).toEqual(['03:10', '02:30:20 Winterzeit', '02:30:05 Winterzeit', '02:30', '01:30']);
		expect(zeiten([{ am: Date.parse('2027-10-31T02:50:00+02:00'), bis: Date.parse('2027-10-31T02:10:00+01:00') }], new Date('2027-10-31T09:00:00+01:00'))).toEqual(['02:50 bis 02:10 Winterzeit']);
		// Im Frühjahr fehlt eine Stunde, doppelt ist keine.
		expect(zeiten([{ am: Date.parse('2027-03-28T03:30:00+02:00') }, { am: Date.parse('2027-03-28T01:30:00+01:00') }], new Date('2027-03-28T09:00:00+02:00'))).toEqual(['03:30', '01:30']);
	});
	const tor = (werte = {}) => g('cover.tor', 'tor', { lang: 'Garagentor', stand: 'offen', seit: am('18T08:20:45') / 1000, ...werte });
	const geblieben: Vorgang = { am: am('18T15:05:52'), angefangen: am('18T15:05:39'), titel: 'blieb offen stehen', grund: UNBEKANNT, symbol: 'tor-offen', danach: 'offen' };
	it('der Satz zum Tor: offen, seit es zuletzt aufging, und was danach nicht klappte', () => {
		expect(stand_satz(h([tor()]), tor(), jetzt, geblieben)).toEqual([{ text: 'Offen seit 08:20.', art: 'offen' }, { text: ' Fing um 15:05 an zu schließen und blieb offen.' }]);
		expect(stand_satz(h([tor()]), tor({ seit: am('15T09:00:00') / 1000 }), jetzt, { ...geblieben, am: am('15T11:50:34'), angefangen: am('15T11:50:11') })[1].text).toBe(' Fing am So., 15.\u00a0Nov. um 11:50 an zu schließen und blieb offen.');
		// Inzwischen zu und wieder auf: Das gehört nicht mehr dazu.
		expect(stand_satz(h([tor()]), tor({ seit: am('18T17:00:00') / 1000 }), jetzt, geblieben)).toHaveLength(1);
		expect(stand_satz(h([tor()]), tor({ stand: 'zu' }), jetzt, geblieben)).toEqual([{ text: 'Zu seit 08:20.' }]);
		expect(stand_satz(h([tor()]), tor({ weg: true }), jetzt, geblieben)).toEqual([{ text: 'Meldet sich nicht.' }]);
	});
	it('jede Art hat einen Satz', () => {
		const s = (x: Parameters<typeof g>[1], werte: object) => stand_satz(h([]), g('a', x, werte), jetzt).map((t) => t.text).join('');
		expect([s('licht', { an: true, dimmbar: true, hell: 45 }), s('licht', { an: true }), s('licht', { an: false }), s('rollladen', { pos: 30 }), s('rollladen', { pos: 0 }), s('rollladen', { pos: null }), s('schalter', { an: true, seit: am('18T09:00:00') / 1000 }), s('schloss', { zu: true }), s('schloss', { zu: null }), s('oeffnung', { stand: 'gekippt' }), s('maschine', { an: false })]).toEqual(['An, 45\u00a0%.', 'An.', 'Aus.', '30\u00a0% offen.', 'Zu.', 'Stand unbekannt.', 'An seit 09:00.', 'Abgeschlossen.', 'Ob abgeschlossen ist, weiß niemand.', 'Gekippt.', 'Aus.']);
		// Hierher führt die Mitteilung, dass sie fertig ist.
		const seit = am('18T09:00:00') / 1000;
		expect([s('maschine', { symbol: 'waschmaschine', an: false, seit }), s('maschine', { symbol: 'waschmaschine', an: false }), s('maschine', { symbol: 'waschmaschine', an: true, seit }), s('maschine', { symbol: 'backofen', an: false, seit })]).toEqual(['Fertig seit 09:00.', 'Aus.', 'Läuft seit 09:00.', 'Aus.']);
	});
	it('Farbe nur, solange es stimmt: Gelb ist Licht, Orange heißt „steht offen“', () => {
		const v = (danach?: Vorgang['danach']): Vorgang => ({ am: 0, titel: '', grund: '', symbol: '', danach });
		const f = (x: ReturnType<typeof g>, w: Vorgang) => farbe(h([x]), x, w);
		expect([f(tor(), geblieben), f(tor({ stand: 'zu' }), geblieben), f(tor({ weg: true }), geblieben)]).toEqual(['offen', 'ruhig', 'ruhig']);
		expect([f(g('a', 'licht', { an: true }), v('an')), f(g('a', 'licht', { an: false }), v('an')), f(g('a', 'schalter', { an: true }), v('an'))]).toEqual(['licht', 'ruhig', 'ruhig']);
		expect(f(g('a', 'oeffnung', { stand: 'offen', innen: true }), v('offen'))).toBe('ruhig');
		const klemmt = g('a', 'schloss', { zu: false, stoerung: true });
		expect([f(klemmt, v('klemmt')), f(g('a', 'schloss', { zu: true }), v('klemmt'))]).toEqual(['warnung', 'ruhig']);
		expect(stand_satz(h([klemmt]), klemmt, jetzt)[0]).toEqual({ text: 'Klemmt.', art: 'offen' });
	});
	it('auf „Jetzt“ führen Tor, Schloss und ein einzelnes Licht dorthin, mehrere Lichter nirgendwohin', () => {
		const wohin = (l: ReturnType<typeof g>[]) => meldungen(h(l, [r('bad')]), jetzt, 22).map((m) => [m.id, m.geraet, m.href]);
		const licht = (id: string) => g(id, 'licht', { an: true, raum: 'bad' });
		expect(wohin([tor(), g('lock.a', 'schloss', { zu: false }), licht('light.a')])).toEqual([['cover.tor', 'cover.tor', undefined], ['lock.a', 'lock.a', undefined], ['licht', 'light.a', undefined]]);
		expect(wohin([licht('light.a'), licht('light.b')])).toEqual([['licht', undefined, undefined]]);
		// Ein Fenster führt wie bisher zu „Türen“.
		expect(wohin([g('sensor.f', 'oeffnung', { stand: 'offen' })])).toEqual([['sensor.f', undefined, '/tueren']]);
	});
});

/* ------------------------------------------------------------------ */
/* Am Spielhaus                                                         */
/* ------------------------------------------------------------------ */

describe('Am Spielhaus', () => {
	let s: Spielhaus;
	const leute: Record<string, Benutzer> = {};
	const kekse: Record<string, string> = {};
	const holen = (id: string, wer = 'anna') => rufen('GET', `/geraet/${id}`, { cookies: kekse[wer] ? { hus_sitzung: kekse[wer] } : {} });
	const zeilen = async (id: string) => worte((await holen(id)).daten.war.vorgaenge);
	const H = 3600;

	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		konfig_setzen(konfig_bilden({}));
		ingress_konfig_setzen({ anmeldung: 'eingeladen' });
		await leeren();
		s = await spielhaus({ tempo: 0.01 });
		s.dazu('event.taster', '2026-12-20T18:00:00+00:00', { friendly_name: 'Annas Taster', device_class: 'button' }, 'ida');
		s.dazu('event.taster_kueche', '2026-12-20T18:00:00+00:00', { friendly_name: 'Taster', device_class: 'button' }, 'kueche');
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await db.insert(geraet).values([{ id: 'lock.garagentuer', angaben: { tuer: 'binary_sensor.garagentuer' } }, { id: 'input_boolean.gaeste', sichtbar: true }, { id: 'camera.garten', sichtbar: true }]);
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		// Nach dem Verbinden liest Hus einmal selbst nach, seit wann alles gilt. Das zählt hier nicht mit.
		await bis(() => s.nachgelesen.length > 0);
		for (const [id, werte] of Object.entries({ anna: {}, ida: { rolle: 'kind' }, entfernt: { entferntAm: new Date() } } as Record<string, Partial<Benutzer>>)) {
			leute[id] = await person(id.charAt(0).toUpperCase() + id.slice(1), { haBenutzerId: `ha-${id}`, zuletztGesehenAm: new Date(), ...werte });
			kekse[id] = (await sitzung_anlegen(leute[id].id)).id;
		}
	});
	beforeEach(() => {
		Object.assign(FRIST, { geduld: 5000, frisch: 0 });
		s.nachgelesen.length = 0;
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
	});

	it('Erwachsene lesen, was mit dem Tor war, und gefragt wird nur nach ihm, zweimal kurz', async () => {
		s.erlebt('cover.garagentor', [[30 * H, 'closed'], [5 * H, 'opening', homekit('open_cover')], [5 * H - 15, 'open'], [H, 'closing'], [H - 8, 'open', homekit('close_cover')]]);
		const { status, daten } = await holen('cover.garagentor');
		expect([status, daten.name, daten.war.reicht]).toEqual([200, 'Garagentor', 'ende']);
		expect(worte(daten.war.vorgaenge)).toEqual(['blieb offen stehen | kurz nach „Schließen“ aus der Home-App', `fing an zu schließen | ${UNBEKANNT}`, 'ging auf | Home-App']);
		expect(s.nachgelesen.map((x) => [x.type, x.ids])).toEqual([['history/history_during_period', ['cover.garagentor']], ['logbook/get_events', ['cover.garagentor']]]);
	});
	it('zweimal kurz hintereinander: dieselbe Antwort, ohne noch einmal zu fragen', async () => {
		Object.assign(FRIST, { frisch: 3000 });
		s.erlebt('light.dachboden', [[9 * H, 'off'], [H, 'on']]);
		const [a, b] = await Promise.all([holen('light.dachboden'), holen('light.dachboden')]);
		expect([a.daten.war, (await holen('light.dachboden')).daten.war]).toEqual([b.daten.war, b.daten.war]);
		expect(s.nachgelesen).toHaveLength(2);
	});
	it('an den Browser gehen Worte, keine Kennung, kein Benutzer und kein Name aus Home Assistant', async () => {
		s.erlebt('light.flur', [[9 * H, 'off'], [8 * H, 'on', automation('state of person.anna')], [7 * H, 'off', dienst('light', 'turn_off', 'u-ben')], [6 * H, 'on', homekit('turn_on')], [5 * H, 'off', automation('state of device_tracker.bens_iphone')]]);
		const { daten } = await holen('light.flur');
		expect(daten.war.vorgaenge).toHaveLength(4);
		for (const v of daten.war.vorgaenge) expect(Object.keys(v).filter((k) => !['am', 'titel', 'grund', 'symbol', 'danach', 'angefangen', 'bis'].includes(k))).toEqual([]);
		expect(JSON.stringify(daten.war)).not.toMatch(/anna|ben(?!annt)|iphone|u-|u1|context|automation\./i);
	});
	it('ein Zimmer, das wie jemand aus dem Haushalt heißt, steht nicht beim Taster: Es läse sich wie die Person', async () => {
		s.erlebt('light.flur', [[9 * H, 'off'], [8 * H, 'on', automation('state of event.taster')], [7 * H, 'off', automation('state of event.taster_kueche')]]);
		expect(await zeilen('light.flur')).toEqual(['ging aus | Taster Küche', 'ging an | Taster']);
	});
	it('was über Hus geschaltet wurde, heißt „Hus“, ohne zu sagen, von wem', async () => {
		s.erlebt('light.sofa', [[9 * H, 'on']]);
		const { status } = await rufen('POST', '/schalten', { cookies: { hus_sitzung: kekse.anna }, body: { id: 'light.sofa', was: 'aus' } });
		expect(status).toBe(200);
		await bis(() => haus().geraete['light.sofa'].an === false);
		expect(await zeilen('light.sofa')).toEqual(['ging aus | Hus']);
	});
	it('am Schloss steht für sich, was mit seiner Tür war', async () => {
		s.erlebt('lock.garagentuer', [[9 * H, 'locked'], [3 * H, 'unlocking', automation('numeric state of zone.home')], [3 * H - 2, 'unlocked']]);
		s.erlebt('binary_sensor.garagentuer', [[9 * H, 'off'], [3 * H - 60, 'on'], [3 * H - 90, 'off']]);
		const { war } = (await holen('lock.garagentuer')).daten;
		expect([worte(war.vorgaenge), worte(war.tuer.vorgaenge)]).toEqual([['aufgeschlossen | Automation: Anwesenheit'], ['ging zu | -', 'ging auf | -']]);
		expect(s.nachgelesen.map((x) => x.ids.join())).toEqual(Array(2).fill('lock.garagentuer,binary_sensor.garagentuer'));
	});
	it('geht die Tür hundertmal auf und zu, sieht man trotzdem noch, wodurch aufgeschlossen wurde', async () => {
		s.erlebt('lock.garagentuer', [[9 * H, 'locked'], [8 * H, 'unlocking', automation('time')], [8 * H - 2, 'unlocked']]);
		s.erlebt('binary_sensor.garagentuer', Array.from({ length: 200 }, (_, i) => [(200 - i) * 60, i % 2 ? 'on' : 'off']));
		const { war } = (await holen('lock.garagentuer')).daten;
		expect(worte(war.vorgaenge)).toEqual(['aufgeschlossen | Automation: Uhrzeit']);
		expect([war.reicht, war.tuer.reicht, war.tuer.vorgaenge.length]).toEqual(['ende', 'anzahl', 10]);
		expect((await holen('cover.garagentor')).daten.war.tuer).toBeUndefined();
	});
	it('ein Tor aus zweien geht nicht zu, weil sich eins nicht mehr meldet', async () => {
		s.dazu('cover.tor_2', 'closed', { friendly_name: 'Tor 2', device_class: 'garage' }, 'garage');
		s.dazu('cover.tore', 'closed', { friendly_name: 'Beide Tore', device_class: 'garage', entity_id: ['cover.garagentor', 'cover.tor_2'] }, 'garage');
		await db.insert(geraet).values({ id: 'cover.tore', sichtbar: true });
		await bis(() => !!haus().geraete['cover.tore'], 8000);
		s.erlebt('cover.garagentor', [[9 * H, 'closed'], [H, 'open'], [H - 600, 'unavailable']]);
		s.erlebt('cover.tore', [[9 * H, 'closed'], [H - 0.02, 'open', homekit('open_cover')], [H - 600.02, 'closed']]);
		s.nachgelesen.length = 0;
		expect(await zeilen('cover.tore')).toEqual(['meldet sich nicht mehr | -', 'ging auf | Home-App']);
		// Die Mitglieder stehen nur im Verlauf, das Logbuch gilt dem Tor, das man geöffnet hat.
		expect(s.nachgelesen.map((x) => x.ids)).toEqual([['cover.tore', 'cover.garagentor', 'cover.tor_2'], ['cover.tore']]);
	});
	it('ein Taster, den nur Zigbee2MQTT kennt, ist belegt, einer, der nur so heißt, nicht', async () => {
		s.zigbee('Diele Knopf', 'Hue dimmer switch', 'kueche');
		s.zigbee('Taster im Keller', 'Smart plug', 'keller');
		await neu_einlesen();
		s.erlebt('light.flur', [[9 * H, 'off'], [8 * H, 'on', automation('mqtt topic zigbee2mqtt/Diele Knopf/action')], [7 * H, 'off', automation('mqtt topic zigbee2mqtt/Taster im Keller')]]);
		expect(await zeilen('light.flur')).toEqual(['ging aus | Automation', 'ging an | Taster Küche']);
	});
	it('nach einem Neustart von Home Assistant hat niemand die Lampe ausgeschaltet, auch wenn das Logbuch so aussieht', async () => {
		s.erlebt('light.bad', [[9 * H, 'off'], [8 * H, 'on', homekit('turn_on')], [2 * H, 'unavailable'], [2 * H - 90, 'off']]);
		const l = await zeilen('light.bad');
		expect(l).toEqual(['meldete sich nicht | danach aus', 'ging an | Home-App']);
		expect(l.join()).not.toContain('ging aus');
	});
	it('höchstens zwanzig, und das Logbuch nur so weit zurück', async () => {
		s.erlebt('light.hwr', Array.from({ length: 200 }, (_, i) => [(200 - i) * 600, i % 2 ? 'on' : 'off', automation('time')]));
		const { daten } = await holen('light.hwr');
		expect([daten.war.vorgaenge.length, daten.war.reicht]).toEqual([20, 'anzahl']);
		expect(fuss_text(haus().geraete['light.hwr'], daten.war)).toBe('Die letzten 20\u00a0Änderungen.');
		expect(daten.war.vorgaenge.every((v: Vorgang) => v.grund === 'Automation: Uhrzeit')).toBe(true);
		const [verlauf, log] = s.nachgelesen;
		expect(Date.now() / 1000 - verlauf.von).toBeGreaterThan(30 * 86_400);
		expect(Date.now() / 1000 - log.von).toBeLessThan(21 * 600);
	});
	it('die Ursache einer langsamen Fahrt ganz unten in der Liste geht nicht verloren', async () => {
		// Zu ist es erst nach drei Minuten. Fragte Hus das Logbuch ab da, stünde „nicht bekannt“ da.
		s.erlebt('cover.garagentor', [[9 * H, 'open'], [8 * H, 'closing', homekit('close_cover')], [8 * H - 180, 'closed']]);
		expect(await zeilen('cover.garagentor')).toEqual(['ging zu | Home-App']);
	});
	it('reicht der Verlauf weiter zurück, als Hus fragt, sagt es nicht, Home Assistant wisse nicht mehr', async () => {
		s.erlebt('light.emil', [[90 * 86_400, 'off'], [2 * H, 'on', homekit('turn_on')]]);
		expect((await holen('light.emil')).daten.war).toMatchObject({ reicht: 'rueckblick', vorgaenge: [{ titel: 'ging an' }] });
	});
	it('ohne Änderungen fragt es das Logbuch gar nicht', async () => {
		s.erlebt('light.ida', [[9 * H, 'off']]);
		expect((await holen('light.ida')).daten.war).toEqual({ vorgaenge: [], reicht: 'ende' });
		expect(s.nachgelesen.map((x) => x.type)).toEqual(['history/history_during_period']);
	});

	describe('Wer es sieht', () => {
		const in_ha = (wer: string) => ({ von: '172.30.32.2', basis: 'http://ha.test:8123', kopf: { 'x-ingress-path': '/api/hassio_ingress/abc', 'x-remote-user-id': `ha-${wer}`, 'x-remote-user-name': wer, 'x-remote-user-display-name': leute[wer].anzeigename, 'x-remote-user-groups': 'system-users', 'x-forwarded-host': 'ha.test:8123', 'x-forwarded-proto': 'http' } });
		beforeEach(() => s.erlebt('cover.garagentor', [[9 * H, 'closed'], [H, 'opening', homekit('open_cover')], [H - 15, 'open']]));

		it('Kinder nicht, auch nicht über die Adresse, und Home Assistant wird dafür gar nicht erst gefragt', async () => {
			for (const pfad of ['cover.garagentor', 'light.ida', 'lock.garagentuer', 'person.anna', 'gibt.es_nicht']) {
				const a = await holen(pfad, 'ida');
				expect([a.status, a.kopf.get('location'), a.daten], pfad).toEqual([303, '/jetzt', null]);
			}
			const ha = await rufen('GET', '/geraet/cover.garagentor', in_ha('ida'));
			expect([ha.status, ha.daten]).toEqual([303, null]);
			expect(s.nachgelesen).toEqual([]);
			expect([darf_was_war('kind'), darf_was_war('alles')]).toEqual([false, true]);
		});
		it('Erwachsene auch in Home Assistant', async () => {
			expect((await rufen('GET', '/geraet/cover.garagentor', in_ha('anna'))).daten.war.vorgaenge).toHaveLength(1);
		});
		it('niemand ohne Anmeldung, mit alter Sitzung oder mit einem Schlüssel', async () => {
			const { klartext } = await schluessel_anlegen({ name: 'Skript', bereich: 'haushalt', von: leute.anna.id });
			for (const a of [await holen('cover.garagentor', 'niemand'), await holen('cover.garagentor', 'entfernt'), await rufen('GET', '/geraet/cover.garagentor', { herkunft: null, kopf: { authorization: `Bearer ${klartext}` } })]) {
				expect(a.status).toBe(303);
				expect(a.kopf.get('location')).toMatch(/^\/anmelden/);
				expect(a.daten).toBeNull();
			}
			expect(s.nachgelesen).toEqual([]);
		});
		it('zu Personen, Kameras und allem, was Hus nicht zeigt, gibt es nichts: Sonst wäre es ein Weg an jeden Verlauf', async () => {
			for (const id of ['person.anna', 'camera.garten', 'climate.bad', 'media_player.apple_tv', 'binary_sensor.fenster_ida', 'sensor.netz_leistung', 'event.taster', 'zone.home', 'gibt.es_nicht', '__proto__', 'constructor']) await expect(holen(id), id).rejects.toMatchObject({ status: 404 });
			expect(s.nachgelesen).toEqual([]);
			expect(hat_verlauf(haus().geraete['person.anna'])).toBe(false);
			expect((await holen('input_boolean.gaeste')).status).toBe(200);
		});
		it('was jemand ausblendet, ist auch hier weg', async () => {
			await db.insert(geraet).values({ id: 'cover.garagentor', sichtbar: false });
			await neu_bauen();
			await expect(holen('cover.garagentor')).rejects.toMatchObject({ status: 404 });
			await db.delete(geraet).where(eq(geraet.id, 'cover.garagentor'));
			await neu_bauen();
			expect((await holen('cover.garagentor')).status).toBe(200);
		});
	});

	describe('Wenn Home Assistant nicht mitspielt', () => {
		beforeEach(() => s.erlebt('cover.garagentor', [[9 * H, 'closed'], [H, 'opening', homekit('open_cover')], [H - 15, 'open']]));
		it.each(['history/history_during_period', 'logbook/get_events'])('%s scheitert: Die Seite bleibt, ohne etwas zu behaupten', async (frage) => {
			s.stoerung.bei = { frage, tun: () => { throw new Error('unknown_command'); } };
			const { status, daten } = await holen('cover.garagentor');
			expect([status, daten.name, daten.war]).toEqual([200, 'Garagentor', null]);
			// Ein Fehler wird nicht gemerkt.
			expect((await holen('cover.garagentor')).daten.war.vorgaenge).toHaveLength(1);
		});
		it('hängt es, wartet niemand ewig', async () => {
			Object.assign(FRIST, { geduld: 150 });
			s.einfrieren();
			try {
				const seit = Date.now();
				expect((await holen('light.stehlampe')).daten.war).toBeNull();
				expect(Date.now() - seit).toBeLessThan(2000);
			} finally {
				s.auftauen();
				s.abreissen();
				await bis(() => haus().leitung !== 'ja');
			}
			// Ohne Leitung sofort.
			expect((await holen('light.regal')).daten.war).toBeNull();
			await bis(() => haus().leitung === 'ja', 8000);
		});
		it('benutzt noch jemand das Konto von Hus, etwa weil jemand das eigene eingetragen hat, sagt Hus nicht, es sei Hus gewesen', async () => {
			s.erlebt('light.regal', [[9 * H, 'off'], [H, 'on', dienst('light', 'turn_on', 'u1')]]);
			s.stoerung.mitbenutzt = true;
			expect(await zeilen('light.regal')).toEqual(['ging an | Hus oder Home Assistant']);
			s.stoerung.mitbenutzt = false;
			expect(await zeilen('light.regal')).toEqual(['ging an | Hus']);
		});
		it('als App in Home Assistant teilt sich Hus den Benutzer mit anderen und sagt deshalb nicht „Hus“', async () => {
			s.erlebt('light.regal', [[9 * H, 'off'], [H, 'on', dienst('light', 'turn_on', 'u1')]]);
			expect(await zeilen('light.regal')).toEqual(['ging an | Hus']);
			await db.delete(zugang);
			Object.assign(env, { app: 'hus', url: s.url });
			expect(await zeilen('light.regal')).toEqual(['ging an | Hus oder Home Assistant']);
		});
	});
});
