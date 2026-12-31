/** Zuordnungen in den Einstellungen, mit der echten Leitung zum Spielhaus und der Einrichtung aus der Datenbank. */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { zugang } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { haus, haus_beenden, meldende_anlaesse, meldet_klingel, meldet_person, verbinden } from '#lib/server/haus';
import { bis, leeren, person, rufen } from './hilfe';

const weg = '/einstellungen/klingel';
const [taste, gong, tuer, kontakt, kamera, sensor] = ['event.gong', 'binary_sensor.taster', 'binary_sensor.haustuer', 'binary_sensor.garage_fenster', 'camera.garten', 'binary_sensor.garten_person'];
let s: Spielhaus;
let cookies: { hus_sitzung: string };
let alt: { hus_sitzung: string };
const sichern = (felder: Record<string, string>, als = cookies) => rufen('POST', weg, { aktion: 'sichern', felder: { vorher: 'null', ...felder }, cookies: als });
const lesen = async () => (await rufen('GET', weg, { cookies, daten: 'seite' })).daten;
const klingel = { art: 'klingel', entity: taste, bei: 'ring', tuer };
const personensensor = { art: 'kamera', id: kamera, entity: sensor, ort: 'im Garten' };
const ablage = { art: 'paket', id: kontakt, ort: 'in der Garage', wort: 'das Fenster' };

beforeAll(async () => {
	for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ zeit: 'weg' });
	s.zaehler_anhalten();
	s.dazu(taste, 'unknown', { friendly_name: 'Gong', event_types: ['ring', 'motion'] });
	s.dazu(gong, 'on', { friendly_name: 'Taster' });
	s.dazu(sensor, 'off', { friendly_name: 'Person im Garten', device_class: 'occupancy' });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	const anna = await person('Anna', { passwortHash: 'hier nicht gebraucht' });
	cookies = { hus_sitzung: (await sitzung_anlegen(anna.id)).id };
	alt = { hus_sitzung: (await sitzung_anlegen(anna.id, null, null)).id };
	await verbinden();
	await bis(() => haus().leitung === 'ja');
});
beforeEach(async () => {
	await einrichtung_laden(JSON.stringify({
		einstellungen: { klingel: null },
		geraete: {
			[kamera]: { sichtbar: true, name: 'Garten', angaben: { schalter: 'input_boolean.kameras', person: null, ort: null } },
			'camera.garage': { sichtbar: true, angaben: { person: null } },
			'binary_sensor.badtuer': { angaben: { innen: true } },
			[kontakt]: { angaben: { paket: null, paket_tuer: null, nur_weg: true } }
		}
	}));
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

it('fragt nach, wenn die letzte Bestätigung zu lange her ist', async () => {
	expect((await sichern(klingel, alt)).daten.frage?.art).toBe('passwort');
	expect(meldet_klingel()).toBeNull();
});
it('übernimmt nur das gewählte Ereignis und hört sofort auf die Tür', async () => {
	const { wahl } = await lesen();
	expect(wahl.quellen.find((q: { id: string }) => q.id === taste).arten).toEqual(['ring', 'motion']);
	expect((await sichern(klingel)).status).toBe(200);
	expect(meldet_klingel()).toEqual({ warten: true });
	const zeit = Date.now();
	s.setzen(taste, new Date(zeit).toISOString(), { event_type: 'motion' });
	s.setzen(taste, new Date(zeit + 1).toISOString(), { event_type: 'ring' });
	await bis(() => !!haus().geklingelt);
	s.setzen(tuer, 'on');
	await bis(() => !haus().geklingelt);
	s.setzen(tuer, 'off');
	expect((await einrichtung_ausgeben()).einstellungen.klingel).toEqual({ entity: taste, bei: 'ring', tuer });
});
it('erkennt einen Taster, der beim Klingeln ausgeht, auch ohne Türkontakt', async () => {
	expect((await sichern({ art: 'klingel', entity: gong, bei: 'off' })).status).toBe(200);
	expect(meldet_klingel()).toEqual({ warten: false });
	s.setzen(gong, 'off');
	await bis(() => !!haus().geklingelt);
});
it.each([
	['fehlender Taster', { entity: 'binary_sensor.fehlt' }],
	['unbekannte Ereignisart', { bei: 'press' }],
	['Ereignis an einem Kontakt', { entity: gong }],
	['Tür ist der Taster', { entity: tuer, bei: 'off' }],
	['Licht statt Tür', { tuer: 'light.sofa' }]
])('verwirft eine unbrauchbare Klingel (%s)', async (_, falsch) => {
	expect((await sichern({ ...klingel, ...falsch })).status).toBe(400);
	expect(meldet_klingel()).toBeNull();
});
it('ergänzt den Kameraschalter und lässt ihn beim Entfernen stehen', async () => {
	expect((await sichern(personensensor)).status).toBe(200);
	expect(meldet_person()).toBe(true);
	const [k] = (await lesen()).bisher.kameras;
	expect(k).toMatchObject({ id: kamera, person: sensor, ort: 'im Garten' });
	expect((await sichern({ art: 'kamera', id: kamera, entfernen: 'ja', vorher: JSON.stringify(k) })).status).toBe(200);
	expect(meldet_person()).toBe(false);
	expect((await einrichtung_ausgeben()).geraete[kamera]).toEqual({ sichtbar: true, name: 'Garten', angaben: { schalter: 'input_boolean.kameras' } });
});
it('darf einen Sensor nicht unbemerkt an zwei Kameras binden', async () => {
	expect((await sichern(personensensor)).status).toBe(200);
	expect((await sichern({ ...personensensor, id: 'camera.garage' })).status).toBe(400);
});
it.each([{ entity: taste }, { entity: 'binary_sensor.fehlt' }, { id: 'camera.fehlt' }, { ort: 'x'.repeat(41) }])('lehnt eine unpassende Kamerawahl ab (%j)', async (falsch) => {
	expect((await sichern({ ...personensensor, ...falsch })).status).toBe(400);
	expect(meldet_person()).toBe(false);
});
it('erkennt die Ablage erst mit Klingel, nur an Außenkontakten und nur mit einem Ort', async () => {
	expect((await sichern(ablage)).daten.fehler).toMatch(/Klingel/);
	expect((await sichern(klingel)).status).toBe(200);
	for (const falsch of [{ id: 'binary_sensor.badtuer' }, { id: 'binary_sensor.fehlt' }, { ort: ' ' }, { wort: 'x'.repeat(41) }]) {
		expect((await sichern({ ...ablage, ...falsch })).status).toBe(400);
	}
	expect((await sichern(ablage)).status).toBe(200);
	expect(meldende_anlaesse()).toContainEqual(expect.objectContaining({ id: 'paket', name: 'Paket in der Garage' }));
	const [a] = (await lesen()).bisher.ablagen;
	expect((await sichern({ art: 'paket', id: kontakt, vorher: JSON.stringify(a), entfernen: 'ja' })).status).toBe(200);
	expect((await einrichtung_ausgeben()).geraete[kontakt].angaben).toEqual({ nur_weg: true });
});
it('die Ablage ruht ohne Klingel und kommt mit ihr wieder', async () => {
	await sichern(klingel);
	await sichern(ablage);
	const vorher = JSON.stringify((await lesen()).bisher.klingel);
	expect((await sichern({ art: 'klingel', vorher, entfernen: 'ja' })).status).toBe(200);
	expect(meldende_anlaesse().some((a) => a.id === 'paket')).toBe(false);
	expect((await sichern({ art: 'klingel', entity: kontakt })).status).toBe(400);
	await sichern(klingel);
	expect(meldende_anlaesse().some((a) => a.id === 'paket')).toBe(true);
});
it('ein altes Blatt überschreibt keine inzwischen geladene Einrichtung', async () => {
	await einrichtung_laden(JSON.stringify({ geraete: { [kamera]: { angaben: { person: sensor, ort: 'am Teich' } } } }));
	expect((await sichern(personensensor)).daten.fehler).toMatch(/inzwischen/);
	expect((await lesen()).bisher.kameras[0].ort).toBe('am Teich');
});
it('eine aus der Datei übernommene Kamera lässt sich auch bei gemeinsamem Sensor umbenennen', async () => {
	await einrichtung_laden(JSON.stringify({ geraete: { [kamera]: { angaben: { person: sensor } }, 'camera.garage': { angaben: { person: sensor } } } }));
	const vorher = JSON.stringify((await lesen()).bisher.kameras.find((k: { id: string }) => k.id === kamera));
	expect((await sichern({ ...personensensor, vorher })).status).toBe(200);
	expect((await einrichtung_ausgeben()).geraete[kamera].angaben).toMatchObject({ ort: 'im Garten' });
});
it('eine fehlende Klingel lässt sich entfernen und samt alter Tür und Ereignisart zurückholen', async () => {
	const k = { entity: 'event.alter_gong', bei: 'gerufen', tuer: 'binary_sensor.tuer_alt' };
	await einrichtung_laden(JSON.stringify({ einstellungen: { klingel: k } }));
	const r = await sichern({ art: 'klingel', vorher: JSON.stringify(k), entfernen: 'ja' });
	expect(meldet_klingel()).toBeNull();
	expect((await sichern({ zurueck: r.daten.nr })).status).toBe(200);
	expect((await einrichtung_ausgeben()).einstellungen.klingel).toEqual(k);
});
it('Rückgängig lässt eine neue Zuordnung in Ruhe', async () => {
	await sichern(klingel);
	const vorher = JSON.stringify((await lesen()).bisher.klingel);
	const r = await sichern({ art: 'klingel', vorher, entfernen: 'ja' });
	await sichern({ art: 'klingel', entity: gong });
	expect((await sichern({ zurueck: r.daten.nr })).status).toBe(400);
	expect((await einrichtung_ausgeben()).einstellungen.klingel).toEqual({ entity: gong });
});
it('Rückgängig gibt einen inzwischen vergebenen Sensor keiner zweiten Kamera', async () => {
	await sichern(personensensor);
	const vorher = JSON.stringify((await lesen()).bisher.kameras[0]);
	const r = await sichern({ art: 'kamera', id: kamera, vorher, entfernen: 'ja' });
	expect((await sichern({ ...personensensor, id: 'camera.garage' })).status).toBe(200);
	expect((await sichern({ zurueck: r.daten.nr })).status).toBe(400);
	expect((await lesen()).bisher.kameras.map((k: { id: string }) => k.id)).toEqual(['camera.garage']);
});
it('Rückgängig macht aus dem neuen Klingeltaster keine Paketablage', async () => {
	await sichern(klingel);
	await sichern(ablage);
	const { bisher } = await lesen();
	const r = await sichern({ art: 'paket', id: kontakt, vorher: JSON.stringify(bisher.ablagen[0]), entfernen: 'ja' });
	expect((await sichern({ art: 'klingel', entity: kontakt, vorher: JSON.stringify(bisher.klingel) })).status).toBe(200);
	expect((await sichern({ zurueck: r.daten.nr })).status).toBe(400);
	expect((await lesen()).bisher.ablagen).toEqual([]);
});
it('ein gemeinsam genutzter Sensor aus der Datei lässt sich zurückholen', async () => {
	await einrichtung_laden(JSON.stringify({ geraete: { [kamera]: { angaben: { person: sensor } }, 'camera.garage': { angaben: { person: sensor } } } }));
	const vorher = JSON.stringify((await lesen()).bisher.kameras.find((k: { id: string }) => k.id === kamera));
	const r = await sichern({ art: 'kamera', id: kamera, vorher, entfernen: 'ja' });
	expect((await sichern({ zurueck: r.daten.nr })).status).toBe(200);
	expect((await lesen()).bisher.kameras).toHaveLength(2);
});
it('Entfernen und Rückgängig wirken auch ohne Verbindung zu Home Assistant im Konto', async () => {
	await sichern(personensensor);
	const vorher = JSON.stringify((await lesen()).bisher.kameras[0]);
	s.neustart();
	await bis(() => haus().leitung === 'getrennt');
	const r = await sichern({ art: 'kamera', id: kamera, vorher, entfernen: 'ja' });
	expect(r.status).toBe(200);
	expect(meldet_person()).toBe(false);
	expect((await sichern({ zurueck: r.daten.nr })).status).toBe(200);
	expect(haus().leitung).toBe('getrennt');
	expect(meldet_person()).toBe(true);
	expect((await einrichtung_ausgeben()).geraete[kamera].angaben).toMatchObject({ person: sensor, ort: 'im Garten' });
	await bis(() => haus().leitung === 'ja', 6000);
});
it('ohne Verbindung verschwindet auch die entfernte Paketablage aus dem Konto', async () => {
	await sichern(klingel);
	await sichern(ablage);
	const vorher = JSON.stringify((await lesen()).bisher.ablagen[0]);
	s.neustart();
	await bis(() => haus().leitung === 'getrennt');
	const r = await sichern({ art: 'paket', id: kontakt, vorher, entfernen: 'ja' });
	expect(r.status).toBe(200);
	expect(meldende_anlaesse().some((a) => a.id === 'paket')).toBe(false);
	expect((await sichern({ zurueck: r.daten.nr })).status).toBe(200);
	expect(meldende_anlaesse()).toContainEqual(expect.objectContaining({ id: 'paket', name: 'Paket in der Garage' }));
	await bis(() => haus().leitung === 'ja', 6000);
});
it('nur wer die Zuordnung entfernt hat, kann sie mit Rückgängig zurückholen', async () => {
	const ben = await person('Ben', { passwortHash: 'hier nicht gebraucht' });
	const andere = { hus_sitzung: (await sitzung_anlegen(ben.id)).id };
	await sichern(klingel);
	const vorher = JSON.stringify((await lesen()).bisher.klingel);
	const r = await sichern({ art: 'klingel', vorher, entfernen: 'ja' });
	expect((await sichern({ zurueck: r.daten.nr }, andere)).status).toBe(400);
	expect(meldet_klingel()).toBeNull();
	expect((await sichern({ zurueck: r.daten.nr })).status).toBe(200);
	expect(meldet_klingel()).toEqual({ warten: true });
});
