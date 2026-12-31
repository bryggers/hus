/**
 * Wer darf was? Jede Rolle, jeder Zugang, jede Art Gerät. Die Tabelle ist die Regel: Kommt
 * ein Handgriff dazu, gehört er hierher. Gemessen wird nicht, was Hus antwortet, sondern was
 * wirklich bei Home Assistant ankommt.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { ablauf, benutzer, einstellung, geraet, passkey, protokoll, zugang, type Benutzer } from '#lib/server/db/schema';
import { TAKT } from '#lib/server/ha/leitung';
import { haus, haus_beenden, neu_bauen, verbinden } from '#lib/server/haus';
import { ingress_konfig_setzen } from '#lib/server/ingress';
import { einrichten_abschliessen, einrichten_beginnen } from '#lib/server/passkey';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';
import { nachgebautes_geraet } from './passkey_geraet';
import { GEDULD, gewuerfelt } from './zufall';

/** SCHALTEN=aus gilt für alles. */
const env = vi.hoisted(() => ({ schalten: true }));
vi.mock('./umgebung', async (echt) => {
	const m = (await echt()) as object;
	return Object.defineProperty({ ...m }, 'SCHALTEN', { get: () => env.schalten, enumerable: true });
});

const HUS = 'https://hus.test';
const HA = 'http://ha.test:8123';
const sonst = { ...TAKT };
let s: Spielhaus;
const leute: Record<string, Benutzer> = {};
const kekse: Record<string, string> = {};
const schluessel: Record<string, string> = {};
/** Das iPhone einer erwachsenen Person, je Adresse eins. */
const iphone: Record<string, ReturnType<typeof nachgebautes_geraet>> = { [HUS]: nachgebautes_geraet(HUS), [HA]: nachgebautes_geraet(HA) };

/* ------------------------------------------------------------------ */
/* Die Zugänge                                                          */
/* ------------------------------------------------------------------ */

type Antwort = { status: number; daten: any };
type Zugang = { name: string; rufen: (body: unknown) => Promise<Antwort>; herkunft?: string };
const mit_sitzung = (wer: string): Zugang => ({ name: `${wer}, direkt`, herkunft: HUS, rufen: (body) => rufen('POST', '/schalten', { cookies: { hus_sitzung: kekse[wer] }, body }) });
const in_ha = (wer: string): Zugang => ({
	name: `${wer}, in Home Assistant`,
	herkunft: HA,
	rufen: (body) =>
		rufen('POST', '/schalten', {
			von: '172.30.32.2',
			herkunft: HA,
			body,
			kopf: { 'x-ingress-path': '/api/hassio_ingress/abc', 'x-remote-user-id': `ha-${wer}`, 'x-remote-user-name': wer, 'x-remote-user-display-name': leute[wer].anzeigename, 'x-remote-user-groups': 'system-users', 'x-forwarded-host': 'ha.test:8123', 'x-forwarded-proto': 'http' }
		})
});
/** Programme starten Abläufe unter einem eigenen Weg. */
const mit_schluessel = (welcher: string): Zugang => ({
	name: `Schlüssel „${welcher}“`,
	rufen: (body) => {
		const { ablauf: id } = body as { ablauf?: string };
		return rufen('POST', id ? `/api/v1/ablaeufe/${id}/starten` : '/api/v1/schalten', { kopf: { authorization: `Bearer ${schluessel[welcher]}` }, herkunft: null, body });
	}
});

const ERWACHSEN = [mit_sitzung('anna'), in_ha('anna')];
const KIND = [mit_sitzung('ida'), in_ha('ida')];
const PROGRAMM = [mit_schluessel('schalten')];
/** Niemand, der noch darf, und der Bildschirm an der Wand: Sie bekommen gar nichts. */
const DRAUSSEN = [mit_sitzung('entfernt'), in_ha('entfernt'), mit_sitzung('wand'), in_ha('wand'), mit_schluessel('lesen'), mit_schluessel('entfernt'), mit_schluessel('kind'), mit_schluessel('wand'), mit_schluessel('erfunden')];
const FREMD: Zugang[] = [
	{ name: 'niemand', rufen: (body) => rufen('POST', '/schalten', { body }) },
	{ name: 'eine fremde Seite', rufen: (body) => rufen('POST', '/schalten', { cookies: { hus_sitzung: kekse.anna }, herkunft: 'https://boese.test', body }) },
	{ name: 'jemand ohne Herkunft', rufen: (body) => rufen('POST', '/schalten', { cookies: { hus_sitzung: kekse.anna }, herkunft: null, body }) },
	{ name: 'ein Nachbar, der sich als Home Assistant ausgibt', rufen: (body) => rufen('POST', '/schalten', { von: '172.30.33.9', herkunft: HA, body, kopf: { 'x-ingress-path': '/api/hassio_ingress/abc', 'x-remote-user-id': 'ha-anna', 'x-forwarded-host': 'ha.test:8123' } }) },
	{ name: 'eine Sitzung an der Schnittstelle', rufen: (body) => rufen('POST', '/api/v1/schalten', { cookies: { hus_sitzung: kekse.anna }, body }) },
	{ name: 'ein Schlüssel an der Oberfläche', rufen: (body) => rufen('POST', '/schalten', { kopf: { authorization: `Bearer ${schluessel.schalten}` }, body }) }
];

/* ------------------------------------------------------------------ */
/* Die Tabelle                                                          */
/* ------------------------------------------------------------------ */

/** `geht`: sofort. `gesicht`: nur mit Face ID. `nein`: gar nicht. */
type Regel = 'geht' | 'gesicht' | 'nein';
type Zeile = { was: string; body: Record<string, unknown>; ruf: string; vorher?: Record<string, string>; erwachsen: Regel; kind: Regel; programm: Regel };
const TOR = 'cover.garagentor';
const SCHLOSS = 'lock.garagentuer';
const zeile = (was: string, body: Record<string, unknown>, ruf: string, erwachsen: Regel, kind: Regel, programm: Regel, vorher?: Record<string, string>): Zeile => ({ was, body, ruf, erwachsen, kind, programm, vorher });

const TABELLE: Zeile[] = [
	zeile('Licht an', { id: 'light.sofa', was: 'an' }, 'light.turn_on light.sofa', 'geht', 'geht', 'geht'),
	zeile('Licht auf 30 %', { id: 'light.sofa', was: 'hell', wert: 30 }, 'light.turn_on light.sofa', 'geht', 'geht', 'geht'),
	zeile('Licht im Raum aus', { id: 'raum:wohnzimmer', was: 'licht_aus' }, 'light.turn_off', 'geht', 'geht', 'geht', { 'light.sofa': 'on' }),
	zeile('alle Lichter aus', { id: 'haus', was: 'licht_aus' }, 'light.turn_off', 'geht', 'geht', 'geht', { 'light.sofa': 'on' }),
	zeile('Rollladen hoch', { id: 'cover.rollladen_1', was: 'pos', wert: 100 }, 'cover.open_cover cover.rollladen_1', 'geht', 'geht', 'geht'),
	zeile('Rollladen herunter', { id: 'cover.rollladen_1', was: 'pos', wert: 0 }, 'cover.close_cover cover.rollladen_1', 'geht', 'geht', 'geht'),
	zeile('Rollladen anhalten', { id: 'cover.rollladen_1', was: 'stopp' }, 'cover.stop_cover cover.rollladen_1', 'geht', 'geht', 'geht', { 'cover.rollladen_1': 'closing' }),
	zeile('alle Rollläden hoch', { id: 'haus', was: 'pos', wert: 100 }, 'cover.open_cover', 'geht', 'geht', 'geht'),
	zeile('Lamellen stellen', { id: 'cover.raffstore', was: 'neigung', wert: 40 }, 'cover.set_cover_tilt_position cover.raffstore', 'geht', 'geht', 'geht'),
	zeile('Lamellen im ganzen Raum', { id: 'raum:bad', was: 'neigung', wert: 0 }, 'cover.close_cover_tilt cover.raffstore', 'geht', 'geht', 'geht'),
	zeile('Markise ausfahren', { id: 'cover.markise', was: 'pos', wert: 100 }, 'cover.open_cover cover.markise', 'geht', 'nein', 'geht'),
	zeile('Szene', { id: 'scene.hell', was: 'an' }, 'scene.turn_on scene.hell', 'geht', 'geht', 'geht'),
	zeile('Skript, das jemand zeigt', { id: 'script.lueften', was: 'an' }, 'script.turn_on script.lueften', 'geht', 'geht', 'geht'),
	zeile('Ablauf', { ablauf: 'lueften' }, 'script.turn_on script.lueften', 'geht', 'nein', 'geht'),
	zeile('Schalter', { id: 'switch.kaffeemaschine', was: 'an' }, 'homeassistant.turn_on switch.kaffeemaschine', 'geht', 'nein', 'geht'),
	zeile('Heizung', { id: 'climate.bad', was: 'soll', wert: 20 }, 'climate.set_temperature climate.bad', 'geht', 'nein', 'geht'),
	zeile('Klimaanlage an', { id: 'climate.klima', was: 'an' }, 'climate.turn_on climate.klima', 'geht', 'nein', 'geht'),
	zeile('Klimaanlage aus', { id: 'climate.klima', was: 'aus' }, 'climate.turn_off climate.klima', 'geht', 'nein', 'geht'),
	zeile('Saugroboter los', { id: 'vacuum.robi', was: 'start' }, 'vacuum.start vacuum.robi', 'geht', 'nein', 'geht'),
	zeile('Saugroboter zur Station', { id: 'vacuum.robi', was: 'heim' }, 'vacuum.return_to_base vacuum.robi', 'geht', 'nein', 'geht'),
	zeile('Ventilator, den jemand zeigt', { id: 'fan.decke', was: 'an' }, 'homeassistant.turn_on fan.decke', 'geht', 'nein', 'geht'),
	zeile('Fernseher eines anderen Herstellers', { id: 'media_player.lg', was: 'an' }, 'media_player.turn_on media_player.lg', 'geht', 'nein', 'geht'),
	zeile('Fernseher', { id: 'media_player.apple_tv', was: 'an' }, 'media_player.turn_on media_player.apple_tv', 'geht', 'nein', 'geht'),
	zeile('Taste der Fernbedienung', { id: 'media_player.apple_tv', was: 'taste', text: 'hoch' }, 'remote.send_command remote.apple_tv', 'geht', 'nein', 'geht'),

	zeile('Tor schließen', { id: TOR, was: 'zu' }, `cover.close_cover ${TOR}`, 'geht', 'nein', 'geht', { [TOR]: 'open' }),
	zeile('Tor anhalten', { id: TOR, was: 'stopp' }, `cover.stop_cover ${TOR}`, 'geht', 'nein', 'geht', { [TOR]: 'opening' }),
	zeile('Schloss abschließen', { id: SCHLOSS, was: 'ab' }, `lock.lock ${SCHLOSS}`, 'geht', 'nein', 'geht', { [SCHLOSS]: 'unlocked' }),

	zeile('Tor öffnen', { id: TOR, was: 'auf' }, `cover.open_cover ${TOR}`, 'gesicht', 'nein', 'nein', { [TOR]: 'closed' }),
	zeile('Tor weiter öffnen, das nur ein Stück offen steht', { id: TOR, was: 'auf' }, `cover.open_cover ${TOR}`, 'gesicht', 'nein', 'nein', { [TOR]: 'open' }),
	zeile('Torgruppe öffnen', { id: 'cover.tore', was: 'auf' }, 'cover.open_cover cover.tore', 'gesicht', 'nein', 'nein'),
	zeile('Schloss aufschließen', { id: SCHLOSS, was: 'auf' }, `lock.unlock ${SCHLOSS}`, 'gesicht', 'nein', 'nein', { [SCHLOSS]: 'locked' }),
	zeile('Szene mit Schloss', { id: 'scene.kino', was: 'an' }, 'scene.turn_on scene.kino', 'gesicht', 'nein', 'nein'),
	zeile('Szene mit einer Gruppe, in der ein Tor steckt', { id: 'scene.kochen', was: 'an' }, 'scene.turn_on scene.kochen', 'gesicht', 'nein', 'nein'),
	zeile('Szene mit Alarmanlage', { id: 'scene.gemuetlich', was: 'an' }, 'scene.turn_on scene.gemuetlich', 'gesicht', 'nein', 'nein'),
	zeile('Szene mit einem Schalter nur mit Face ID', { id: 'scene.garten_an', was: 'an' }, 'scene.turn_on scene.garten_an', 'gesicht', 'nein', 'nein'),
	zeile('Skript nur mit Face ID', { id: 'script.tuer_auf', was: 'an' }, 'script.turn_on script.tuer_auf', 'gesicht', 'nein', 'nein'),
	zeile('Skript, das an ein Schloss kommt', { id: 'script.heimkommen', was: 'an' }, 'script.turn_on script.heimkommen', 'gesicht', 'nein', 'nein'),
	zeile('Skript, das nur ein anderes aufruft', { id: 'script.verschachtelt', was: 'an' }, 'script.turn_on script.verschachtelt', 'gesicht', 'nein', 'nein'),
	zeile('Skript, das an ein Schloss kommt, aber es öffnet nichts, hat jemand gesagt', { id: 'script.zuschliessen', was: 'an' }, 'script.turn_on script.zuschliessen', 'geht', 'geht', 'geht'),
	zeile('Schalter nur mit Face ID, an', { id: 'switch.stoerer', was: 'an' }, 'homeassistant.turn_on switch.stoerer', 'gesicht', 'nein', 'nein'),
	zeile('Schalter nur mit Face ID, aus', { id: 'switch.stoerer', was: 'aus' }, 'homeassistant.turn_off switch.stoerer', 'gesicht', 'nein', 'nein'),
	zeile('Gruppe aus Schaltern, einer davon nur mit Face ID', { id: 'switch.gruppe', was: 'an' }, 'homeassistant.turn_on switch.gruppe', 'gesicht', 'nein', 'nein'),
	zeile('Tür öffnen, also die Falle ziehen', { id: 'lock.nuki', was: 'oeffnen' }, 'lock.open lock.nuki', 'gesicht', 'nein', 'nein'),
	zeile('Fenster mit Antrieb öffnen', { id: 'cover.dachfenster', was: 'auf' }, 'cover.open_cover cover.dachfenster', 'gesicht', 'nein', 'nein'),
	zeile('Tor, das sich nicht zurückmeldet, öffnen', { id: 'cover.hoftor', was: 'auf' }, 'cover.open_cover cover.hoftor', 'gesicht', 'nein', 'nein'),
	zeile('dasselbe schließen: Vielleicht öffnet es das', { id: 'cover.hoftor', was: 'zu' }, 'cover.close_cover cover.hoftor', 'gesicht', 'nein', 'nein'),
	zeile('Schloss, das sich nicht zurückmeldet, abschließen', { id: 'lock.funk', was: 'ab' }, 'lock.lock lock.funk', 'gesicht', 'nein', 'nein'),
	zeile('Szene, deren Inhalt niemand kennt', { id: 'scene.fremd', was: 'an' }, 'scene.turn_on scene.fremd', 'gesicht', 'nein', 'nein'),
	zeile('Schalter, der nach Türöffner klingt', { id: 'switch.oeffner', was: 'an' }, 'homeassistant.turn_on switch.oeffner', 'gesicht', 'nein', 'nein'),
	zeile('Ablauf mit Schloss', { ablauf: 'kino' }, 'scene.turn_on scene.kino', 'gesicht', 'nein', 'nein'),
	zeile('Ablauf nur mit Face ID', { ablauf: 'tuer' }, 'script.turn_on script.tuer_auf', 'gesicht', 'nein', 'nein'),
	zeile('Ablauf, dessen Skript an ein Schloss kommt', { ablauf: 'heim' }, 'script.turn_on script.heimkommen', 'gesicht', 'nein', 'nein'),
	zeile('Ablauf, dessen Skript nur ein anderes aufruft', { ablauf: 'blind' }, 'script.turn_on script.verschachtelt', 'gesicht', 'nein', 'nein'),

	// Was es nicht gibt, auch wenn man fragt.
	zeile('Tor als Rollladen', { id: TOR, was: 'pos', wert: 100 }, '', 'nein', 'nein', 'nein'),
	zeile('Lamellen an einem Tor', { id: TOR, was: 'neigung', wert: 100 }, '', 'nein', 'nein', 'nein'),
	zeile('Tor einschalten', { id: TOR, was: 'an' }, '', 'nein', 'nein', 'nein'),
	zeile('Rückgängig, ohne dass jemand etwas ausgemacht hat', { id: 'haus', was: 'licht_zurueck', wert: 1 }, '', 'nein', 'nein', 'nein'),
	zeile('Rückgängig an einem Tor', { id: TOR, was: 'licht_zurueck', wert: 1 }, '', 'nein', 'nein', 'nein'),
	zeile('Falle ziehen, wo das Schloss es nicht kann', { id: SCHLOSS, was: 'oeffnen' }, '', 'nein', 'nein', 'nein'),
	zeile('Garagentor ohne Klasse als Rollladen', { id: 'cover.kanal', was: 'pos', wert: 100 }, '', 'nein', 'nein', 'nein'),
	zeile('Schloss einschalten', { id: SCHLOSS, was: 'an' }, '', 'nein', 'nein', 'nein'),
	zeile('Rollladen „auf“', { id: 'cover.rollladen_1', was: 'auf' }, '', 'nein', 'nein', 'nein'),
	zeile('geschlossenes Tor schließen', { id: TOR, was: 'zu' }, '', 'nein', 'nein', 'nein', { [TOR]: 'closed' }),
	zeile('geschlossenes Tor anhalten', { id: TOR, was: 'stopp' }, '', 'nein', 'nein', 'nein', { [TOR]: 'closed' }),
	zeile('Fenster öffnen', { id: 'sensor.fenster_ida', was: 'auf' }, '', 'nein', 'nein', 'nein'),
	zeile('Schalter, den Hus nicht zeigt', { id: 'input_boolean.gaeste', was: 'an' }, '', 'nein', 'nein', 'nein'),
	zeile('Alarmanlage: Sie ist nur zum Ansehen da', { id: 'alarm_control_panel.haus', was: 'aus' }, '', 'nein', 'nein', 'nein'),
	zeile('Alarmanlage entschärfen, wie man ein Schloss öffnet', { id: 'alarm_control_panel.haus', was: 'auf' }, '', 'nein', 'nein', 'nein'),
	zeile('Rauchmelder', { id: 'binary_sensor.rauch', was: 'aus' }, '', 'nein', 'nein', 'nein'),
	zeile('Heizung aus, wo Home Assistant es nicht kann', { id: 'climate.bad', was: 'aus' }, '', 'nein', 'nein', 'nein'),
	zeile('Saugroboter an eine Stelle', { id: 'vacuum.robi', was: 'clean_spot' }, '', 'nein', 'nein', 'nein'),
	zeile('Ventilator, den niemand zeigt', { id: 'fan.bad', was: 'an' }, '', 'nein', 'nein', 'nein'),
	zeile('Taste an einem anderen Fernseher', { id: 'media_player.lg', was: 'taste', text: 'hoch' }, '', 'nein', 'nein', 'nein'),
	zeile('Fernbedienung direkt', { id: 'remote.apple_tv', was: 'taste', text: 'hoch' }, '', 'nein', 'nein', 'nein'),
	zeile('ein Dienst als Gerät', { id: 'homeassistant', was: 'restart' }, '', 'nein', 'nein', 'nein'),
	zeile('etwas aus JavaScript', { id: 'constructor', was: 'an' }, '', 'nein', 'nein', 'nein'),
	zeile('noch etwas aus JavaScript', { id: '__proto__', was: 'auf' }, '', 'nein', 'nein', 'nein'),
	zeile('Ablauf, den es nicht gibt', { ablauf: '__proto__' }, '', 'nein', 'nein', 'nein')
];

/* ------------------------------------------------------------------ */

const gegangen = () => s.aufrufe.filter((x) => x.domain !== 'calendar').map((x) => `${x.domain}.${x.service} ${x.ziel.join(',')}`);
const zurueck = async () => {
	// Einmal auf: Hat Hus es eben geöffnet, gilt es sonst noch eine Minute als unterwegs, und das nächste „Öffnen“ bliebe aus.
	for (const id of [TOR, 'cover.tor_2', 'cover.dachfenster']) for (const [stand, pos] of [['open', 100], ['closed', 0]] as const) s.setzen(id, stand, { current_position: pos });
	s.setzen(SCHLOSS, 'locked');
	for (const stand of ['opening', 'open']) s.setzen('cover.hoftor', stand);
	await bis(() => haus().geraete[TOR].stand === 'zu' && haus().geraete[SCHLOSS].zu === true);
};

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	// Ein harter Abriss fällt am Mac erst beim nächsten Senden auf.
	Object.assign(TAKT, { puls: 300 });
	ingress_konfig_setzen({ anmeldung: 'eingeladen' });
	await leeren();
	// Nichts bewegt sich hier von selbst: Es zählt nur, was hinausgeht.
	s = await spielhaus({ tempo: 1e6, zeit: 'weg' });
	const jetzt = new Date().toISOString();
	s.dazu('script.heimkommen', 'off', { friendly_name: 'Heimkommen' }, null);
	s.dazu('script.verschachtelt', 'off', { friendly_name: 'Verschachtelt' }, null);
	s.dazu('script.zuschliessen', 'off', { friendly_name: 'Zuschließen' }, null);
	s.beruehrt.set('script.lueften', { entity: ['light.flur'] }).set('script.heimkommen', { entity: ['light.flur', SCHLOSS] }).set('script.zuschliessen', { entity: [SCHLOSS] });
	s.dazu('cover.tor_2', 'closed', { friendly_name: 'Tor 2', device_class: 'garage' }, 'garage');
	s.dazu('cover.tore', 'closed', { friendly_name: 'Beide Tore', entity_id: [TOR, 'cover.tor_2'] }, 'garage');
	s.dazu('switch.gruppe', 'off', { friendly_name: 'Gruppe', entity_id: ['switch.kaffeemaschine', 'switch.stoerer'] }, 'flur');
	s.dazu('script.lueften', 'off', { friendly_name: 'Lüften' }, null);
	s.dazu('script.tuer_auf', 'off', { friendly_name: 'Tür auf' }, null);
	s.dazu('cover.dachfenster', 'closed', { friendly_name: 'Dachfenster', device_class: 'window' }, 'dachboden', 'velux');
	s.dazu('cover.hoftor', 'open', { friendly_name: 'Hoftor', device_class: 'gate', assumed_state: true }, 'garten', 'overkiz');
	s.dazu('cover.kanal', 'closed', { friendly_name: 'Garagentor rechts' }, 'garage');
	s.dazu('cover.raffstore', 'closed', { friendly_name: 'Raffstore', device_class: 'blind', supported_features: 255, current_position: 0, current_tilt_position: 100 }, 'bad');
	s.dazu('cover.markise', 'closed', { friendly_name: 'Markise', device_class: 'awning', current_position: 0 }, 'garten');
	s.dazu('lock.nuki', 'locked', { friendly_name: 'Haustür', supported_features: 1 }, 'flur', 'nuki');
	s.dazu('lock.funk', 'locked', { friendly_name: 'Nebentür', assumed_state: true }, 'flur');
	s.dazu('scene.fremd', 'unknown', { friendly_name: 'Heimkommen' }, null, 'tuya');
	s.dazu('switch.oeffner', 'off', { friendly_name: 'Türöffner' }, 'flur');
	s.dazu('alarm_control_panel.haus', 'armed_away', { friendly_name: 'Alarm' }, 'flur');
	s.dazu('climate.klima', 'cool', { friendly_name: 'Klimaanlage', hvac_modes: ['off', 'cool'], temperature: 23, supported_features: 385 }, 'wohnzimmer');
	s.dazu('vacuum.robi', 'docked', { friendly_name: 'Robi', supported_features: 8208 }, 'flur');
	s.dazu('media_player.lg', 'off', { friendly_name: 'LG', device_class: 'tv', supported_features: 384 }, 'schlafzimmer', 'webostv');
	s.dazu('binary_sensor.rauch', 'off', { friendly_name: 'Rauchmelder', device_class: 'smoke' }, 'flur');
	for (const id of ['fan.decke', 'fan.bad']) s.dazu(id, 'off', { friendly_name: id }, 'schlafzimmer');
	s.setzen('scene.kino', jetzt, { entity_id: ['light.sofa', SCHLOSS] });
	s.setzen('scene.kochen', jetzt, { entity_id: ['cover.tore'] });
	s.setzen('scene.gemuetlich', jetzt, { entity_id: ['alarm_control_panel.haus'] });
	s.setzen('scene.garten_an', jetzt, { entity_id: ['switch.stoerer'] });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await db.insert(geraet).values([
		{ id: 'switch.kaffeemaschine', sichtbar: true },
		{ id: 'switch.stoerer', sichtbar: true, angaben: { freigabe: true } },
		{ id: 'switch.gruppe', sichtbar: true },
		{ id: 'script.lueften', sichtbar: true },
		{ id: 'script.tuer_auf', sichtbar: true, angaben: { freigabe: true } },
		{ id: 'script.heimkommen', sichtbar: true },
		{ id: 'script.verschachtelt', sichtbar: true },
		{ id: 'script.zuschliessen', sichtbar: true, angaben: { freigabe: false } },
		{ id: 'cover.tore', sichtbar: true },
		{ id: 'scene.fremd', sichtbar: true },
		{ id: 'switch.oeffner', sichtbar: true },
		{ id: 'fan.decke', sichtbar: true }
	]);
	const ein_ablauf = (id: string, entity: string) => ({ id, name: id, titel: id, symbol: 'mond', entity, pruefungen: [] });
	await db.insert(ablauf).values([ein_ablauf('lueften', 'script.lueften'), ein_ablauf('kino', 'scene.kino'), ein_ablauf('tuer', 'script.tuer_auf'), ein_ablauf('heim', 'script.heimkommen'), ein_ablauf('blind', 'script.verschachtelt')]);
	await verbinden();
	await bis(() => haus().leitung === 'ja');

	for (const [id, werte] of Object.entries({ anna: {}, ida: { rolle: 'kind' }, entfernt: { entferntAm: new Date() }, kind: { rolle: 'kind' }, wand: { rolle: 'anzeige' } } as Record<string, Partial<Benutzer>>)) {
		leute[id] = await person(id.charAt(0).toUpperCase() + id.slice(1), { haBenutzerId: `ha-${id}`, zuletztGesehenAm: new Date(), ...werte });
		kekse[id] = (await sitzung_anlegen(leute[id].id)).id;
	}
	for (const [name, bereich, von] of [['schalten', 'haushalt', 'anna'], ['lesen', 'lesen', 'anna'], ['entfernt', 'haushalt', 'entfernt'], ['kind', 'haushalt', 'kind'], ['wand', 'haushalt', 'wand']] as const) schluessel[name] = (await schluessel_anlegen({ name, bereich, von: leute[von].id })).klartext;
	schluessel.erfunden = `hus_${'x'.repeat(32)}`;
	for (const [herkunft, g] of Object.entries(iphone)) {
		const { anlegen } = (await einrichten_beginnen(leute.anna, herkunft)) as { anlegen: { challenge: string } };
		await einrichten_abschliessen(leute.anna, herkunft, g.anlegen(anlegen), 'iPhone');
	}
	// Hat ein Kind von früher noch einen Passkey, hilft er ihm nicht.
	await db.insert(passkey).values({ id: 'alt', benutzerId: leute.ida.id, oeffentlich: new Uint8Array([1]), name: 'iPad' });
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	ingress_konfig_setzen(undefined);
	Object.assign(TAKT, sonst);
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
beforeEach(async () => {
	env.schalten = true;
	await zurueck();
	await db.delete(protokoll);
	s.aufrufe.length = 0;
});

async function pruefen(z: Zeile, wer: Zugang, regel: Regel) {
	await zurueck();
	for (const [id, state] of Object.entries(z.vorher ?? {})) s.setzen(id, state);
	const da = () =>
		Object.entries(z.vorher ?? {}).every(([id, state]) => {
			const g = haus().geraete[id];
			if (g.art === 'rollladen') return g.faehrt === (state === 'closing' ? 'zu' : null);
			// Fährt es noch vom Zugang davor, ginge „Schließen“ nicht noch einmal hinaus.
			return id === TOR ? g.stand === (state === 'closed' ? 'zu' : 'offen') && g.faehrt === (state === 'opening' ? 'auf' : null) : id === SCHLOSS ? g.zu === (state === 'locked') : g.an === (state === 'on');
		});
	await bis(da);
	s.aufrufe.length = 0;
	const wo = `${z.was}: ${wer.name}`;
	const r = await wer.rufen(z.body);
	if (regel === 'geht') {
		expect(r.status, `${wo}: ${JSON.stringify(r.daten)}`).toBe(200);
		expect(r.daten.freigabe, wo).toBeUndefined();
		expect(gegangen().every((x) => x.startsWith(z.ruf)) && gegangen().length > 0, `${wo}: ${gegangen()}`).toBe(true);
		return;
	}
	expect(gegangen(), wo).toEqual([]);
	if (regel === 'nein') {
		expect(r.status, `${wo}: ${JSON.stringify(r.daten)}`).toBeGreaterThanOrEqual(400);
		expect(r.status, wo).toBeLessThan(500);
		expect(r.daten?.freigabe, wo).toBeUndefined();
		return;
	}
	expect(r.daten.freigabe?.userVerification, `${wo}: ${r.status} ${JSON.stringify(r.daten)}`).toBe('required');
	// Steht noch nirgends: Gefragt heißt nicht getan.
	expect(await db.$count(protokoll), wo).toBe(0);
	const beweis = iphone[wer.herkunft!].zustimmen(r.daten.freigabe);
	// Ohne Gesicht unterschrieben, dann richtig. Für den nächsten Versuch braucht es eine neue Frage.
	expect((await wer.rufen({ ...z.body, beweis: iphone[wer.herkunft!].zustimmen(r.daten.freigabe, { geprueft: false }) })).status, wo).toBe(403);
	expect((await wer.rufen({ ...z.body, beweis })).status, wo).toBe(400);
	expect(gegangen(), wo).toEqual([]);
	const neu = iphone[wer.herkunft!].zustimmen((await wer.rufen(z.body)).daten.freigabe);
	expect((await wer.rufen({ ...z.body, beweis: neu })).status, wo).toBe(200);
	expect(gegangen(), wo).toEqual([z.ruf]);
	expect((await wer.rufen({ ...z.body, beweis: neu })).status, `${wo}, noch einmal`).toBe(400);
	expect(gegangen(), wo).toEqual([z.ruf]);
	const [p] = await db.select().from(protokoll);
	expect(p, wo).toMatchObject({ benutzerId: leute.anna.id });
	expect(p.text, wo).not.toContain('nicht bestätigt');
	await db.delete(protokoll);
}

describe('Jede Zeile der Tabelle', () => {
	it.each(TABELLE.map((z) => [z.was, z] as const))('%s', async (_, z) => {
		for (const [zugaenge, regel] of [[ERWACHSEN, z.erwachsen], [KIND, z.kind], [PROGRAMM, z.programm], [DRAUSSEN, 'nein'], [FREMD, 'nein']] as const) for (const wer of zugaenge) await pruefen(z, wer, regel);
	});
});

describe('Dieselbe Tabelle', () => {
	it('mit „Aufschließen und Tor öffnen“ auf „nur zeigen“: Dann hilft auch kein Gesicht', async () => {
		await db.insert(einstellung).values({ schluessel: 'nur_zeigen', wert: '["oeffnen"]' });
		await neu_bauen();
		for (const z of TABELLE) for (const wer of ERWACHSEN) await pruefen(z, wer, z.erwachsen === 'gesicht' ? 'nein' : z.erwachsen);
		await db.delete(einstellung);
		await neu_bauen();
	});
	it.each([['schalter', /^(switch|fan|vacuum)\./], ['heizung', /^climate\./], ['fernseher', /^media_player\./]] as const)('mit „%s“ auf „nur zeigen“ geht an diesen Geräten nichts', async (gruppe, betrifft) => {
		await db.insert(einstellung).values({ schluessel: 'nur_zeigen', wert: JSON.stringify([gruppe]) });
		await neu_bauen();
		const dabei = TABELLE.filter((z) => betrifft.test(String(z.body.id)) && z.erwachsen !== 'nein');
		expect(new Set(dabei.map((z) => String(z.body.id).split('.')[0])).size, 'jede Art kommt in der Tabelle vor').toBe(betrifft.source.split('|').length);
		for (const z of dabei) for (const wer of [...ERWACHSEN, ...PROGRAMM]) await pruefen(z, wer, 'nein');
		await db.delete(einstellung);
		await neu_bauen();
	});
	it('mit SCHALTEN=aus: Da geht gar nichts', async () => {
		env.schalten = false;
		for (const z of TABELLE) for (const wer of [...ERWACHSEN, ...KIND, ...PROGRAMM]) await pruefen(z, wer, 'nein');
	});
	it('ohne Home Assistant: Es geht nichts hinaus, und niemand soll vorher das Gesicht zeigen und dann hören, dass es nicht geht', async () => {
		s.abreissen();
		await bis(() => haus().leitung === 'getrennt');
		for (const z of TABELLE.filter((x) => 'ablauf' in x.body && x.erwachsen !== 'nein')) for (const wer of [...ERWACHSEN, ...PROGRAMM]) expect((await wer.rufen(z.body)).status, `${z.was}: ${wer.name}`).toBe(503);
		expect(gegangen()).toEqual([]);
		expect(await db.$count(protokoll)).toBe(0);
		await bis(() => haus().leitung === 'ja', 5000);
	});
});

describe('Eine Zustimmung', () => {
	const [anna] = ERWACHSEN;
	const frage = async (body: Record<string, unknown>) => (await anna.rufen(body)).daten.freigabe;
	const AUF = { id: SCHLOSS, was: 'auf' };

	it('gilt neunzig Sekunden', async () => {
		const beweis = iphone[HUS].zustimmen(await frage(AUF));
		const echt = Date.now();
		vi.spyOn(Date, 'now').mockReturnValue(echt + 91_000);
		expect(await anna.rufen({ ...AUF, beweis })).toMatchObject({ status: 400, daten: { fehler: expect.stringContaining('zu lange gedauert') } });
		vi.mocked(Date.now).mockRestore();
		expect(gegangen()).toEqual([]);
	});
	it('gilt für keinen anderen Handgriff: Jede Zeile der Tabelle gegen jede andere', async () => {
		const heikel = TABELLE.filter((z) => z.erwachsen === 'gesicht' && !z.vorher);
		for (const a of heikel) {
			for (const b of heikel.filter((x) => JSON.stringify(x.body) !== JSON.stringify(a.body))) {
				const beweis = iphone[HUS].zustimmen(await frage(a.body));
				expect([400, 403], `${a.was} → ${b.was}`).toContain((await anna.rufen({ ...b.body, beweis })).status);
			}
		}
		expect(gegangen()).toEqual([]);
	});
	it('zu „Bist du es?“ schließt nichts auf, und umgekehrt', async () => {
		const einladen = (mehr = {}) => rufen('POST', '/einstellungen', { aktion: 'person_einladen', felder: mehr, cookies: { hus_sitzung: kekse.anna } });
		const zum_einladen = iphone[HUS].zustimmen((await einladen()).daten.frage.optionen);
		expect((await anna.rufen({ ...AUF, beweis: zum_einladen })).status).toBe(400);
		const zum_oeffnen = iphone[HUS].zustimmen(await frage(AUF));
		expect((await einladen({ beweis: JSON.stringify(zum_oeffnen) })).status).toBe(400);
		expect(gegangen()).toEqual([]);
	});
	it('hilft nicht mehr, wenn die Person inzwischen entfernt oder herabgestuft ist', async () => {
		for (const werte of [{ rolle: 'kind' as const }, { entferntAm: new Date() }]) {
			const beweis = iphone[HUS].zustimmen(await frage(AUF));
			await db.update(benutzer).set(werte).where(eq(benutzer.id, leute.anna.id));
			expect((await anna.rufen({ ...AUF, beweis })).status).toBeGreaterThanOrEqual(400);
			expect(gegangen(), JSON.stringify(werte)).toEqual([]);
			await db.update(benutzer).set({ rolle: 'alles', entferntAm: null }).where(eq(benutzer.id, leute.anna.id));
			kekse.anna = (await sitzung_anlegen(leute.anna.id)).id;
		}
	});
	it('ist Unsinn, und nichts geschieht, auch kein Fehler im Server', async () => {
		for (const beweis of [true, 'x', 5, [], {}, { id: null }, { id: iphone[HUS].id }, { id: iphone[HUS].id, response: {} }, { id: '\u0000' }, { id: { $ne: '' } }]) {
			await frage(AUF);
			const { status } = await anna.rufen({ ...AUF, beweis });
			expect([400, 403], JSON.stringify(beweis)).toContain(status);
		}
		expect(gegangen()).toEqual([]);
	});
});

describe('Was auch immer jemand schickt', () => {
	const IDS = ['haus', 'raum:wohnzimmer', 'raum:', 'raum:__proto__', TOR, SCHLOSS, 'cover.tore', 'cover.hoftor', 'cover.dachfenster', 'cover.kanal', 'lock.nuki', 'lock.funk', 'scene.fremd', 'switch.oeffner', 'cover.rollladen_1', 'scene.kino', 'scene.hell', 'switch.stoerer', 'switch.gruppe', 'script.tuer_auf', 'script.heimkommen', 'script.verschachtelt', 'light.sofa', 'climate.bad', 'climate.klima', 'vacuum.robi', 'alarm_control_panel.haus', 'binary_sensor.rauch', 'media_player.apple_tv', 'media_player.lg', 'person.anna', 'toString', '', '\u0000', 'light.sofa,lock.garagentuer', 'LOCK.GARAGENTUER'];
	const WAS = ['an', 'aus', 'auf', 'zu', 'ab', 'oeffnen', 'stopp', 'pos', 'hell', 'soll', 'licht_an', 'licht_aus', 'licht_zurueck', 'app', 'taste', 'text', 'start', 'heim', 'unlock', 'open_cover', 'alarm_disarm', '', '__proto__'];
	const WERT = [undefined, 0, 100, -5, 1e308, null, '50', NaN, [], {}];
	it('es kommt eine ordentliche Antwort, und ohne Gesicht geht nie etwas auf', { timeout: GEDULD }, () => gewuerfelt(1, async (r) => {
		const OEFFNET = /alarm|unlock|lock\.open|lock\.lock lock\.funk|open_cover cover\.(garagentor|tor|dachfenster|kanal)|cover\.hoftor|(scene|script)\.turn_on (scene\.(kino|kochen|gemuetlich|garten_an|fremd)|script\.(tuer_auf|heimkommen|verschachtelt))|homeassistant\.turn_(on|off) switch\.(stoerer|gruppe|oeffner)/;
		for (let n = 0; n < 1500; n++) {
			const wert = r.eins(WERT);
			const text = r.eins([undefined, undefined, 'hoch', 'Netflix', 'constructor', 7]);
			const body: unknown = r.mal(0.04)
				? r.eins([null, [], 'x', 5, true, { ablauf: 5 }, { ablauf: null }, { ablauf: 'kino' }, { ablauf: 'tuer' }, { id: [TOR], was: 'auf' }])
				: { id: r.eins(IDS), was: r.eins(WAS), ...(wert === undefined ? {} : { wert }), ...(text === undefined ? {} : { text }), ...(r.mal(0.1) ? { beweis: r.eins([true, {}, { id: iphone[HUS].id }]) } : {}) };
			const wer = r.eins([...ERWACHSEN, ...KIND, ...PROGRAMM, ...DRAUSSEN]);
			const wo = `${n}: ${wer.name} schickt ${JSON.stringify(body)}`;
			// `ablauf` ohne Text geht bei einem Programm an die Schnittstelle zum Schalten.
			const { status, daten } = await wer.rufen(body && typeof body === 'object' && !Array.isArray(body) && typeof (body as { ablauf?: unknown }).ablauf !== 'string' ? { ...(body as object), ablauf: undefined } : wer.name.startsWith('Schlüssel') && (body === null || typeof body !== 'object') ? {} : body);
			expect(status, `${wo}: ${JSON.stringify(daten)}`).toBeLessThan(500);
			if (status >= 400) expect(typeof daten.fehler, wo).toBe('string');
			expect(gegangen().filter((x) => OEFFNET.test(x)), wo).toEqual([]);
			s.aufrufe.length = 0;
		}
	}));
});
