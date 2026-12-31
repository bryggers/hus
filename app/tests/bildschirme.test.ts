/** Die Auswahl für die Wand in der App, mit derselben Einrichtung wie in der Datei. */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { zugang } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { haus, haus_beenden, kraftstoff, unterwegs_eingetragen, verbinden } from '#lib/server/haus';
import { unterwegs } from '#lib/server/unterwegs';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';

const weg = '/einstellungen/bildschirme';
const auto = { entity: 'sensor.kombi_tank', name: 'Kombi', symbol: 'zapfsaeule', reichweite: 'sensor.kombi_reichweite', stand: 'sensor.gemeldet', preis: 'sensor.tankstelle_super_e10' };
const muell = { entity: 'input_boolean.tonnen', bei: 'off' };
const anna = { entity: 'person.anna', ausschnitt: { x: 10, y: 20, breit: 60 }, hell: 1.5 };
const ben = { entity: 'person.ben' };
const plan = { personen: [anna, ben], orte: { 'Büro am Markt': 'Arbeit' } };
let s: Spielhaus;
let cookies: { hus_sitzung: string };
let alt: { hus_sitzung: string };
const sichern = (felder: Record<string, string>, als = cookies) => rufen('POST', weg, { aktion: 'sichern', felder: { vorher: 'null', ...felder }, cookies: als });
const lesen = async () => (await rufen('GET', weg, { cookies, daten: 'seite' })).daten;
const laden = (einstellungen: Record<string, unknown>) => einrichtung_laden(JSON.stringify({ einstellungen }));

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ zeit: 'weg' });
	s.zaehler_anhalten();
	s.dazu('input_boolean.tonnen', 'off', { friendly_name: 'Tonnen' });
	s.dazu('sensor.gemeldet', new Date().toISOString(), { device_class: 'timestamp' });
	s.dazu('sensor.akku', '48', { unit_of_measurement: '%' });
	s.dazu('sensor.liter', '20', { unit_of_measurement: 'l' });
	s.dazu('sensor.diesel', '1.50', { unit_of_measurement: 'EUR / l' });
	s.dazu('person.anna', 'Büro am Markt', { friendly_name: 'Anna', entity_picture: '/api/image/serve/abc/512x512', latitude: 42 });
	s.dazu('person.ben', 'home', { friendly_name: 'Ben', entity_picture: 'https://example.net/bild' });
	s.dazu('zone.buero', '1', { friendly_name: 'Büro am Markt', longitude: 24 });
	s.dazu('zone.home', '1', { friendly_name: 'Daheim' });
	s.verlauf.set('person.anna', [{ s: 'Büro am Markt', lu: Date.now() / 1000 - 7200 }]);
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	const ich = await person('Anna', { passwortHash: 'hier nicht gebraucht' });
	cookies = { hus_sitzung: (await sitzung_anlegen(ich.id)).id };
	alt = { hus_sitzung: (await sitzung_anlegen(ich.id, null, null)).id };
	await verbinden();
	await bis(() => haus().leitung === 'ja');
});
beforeEach(() => laden({ auto: null, muell: null, unterwegs: null }));
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

it('bietet nur Namen und passende Quellen an und gibt niemanden von selbst frei', async () => {
	const { wahl, bisher } = await lesen();
	expect(bisher.unterwegs).toBeNull();
	expect(wahl.zonen).toEqual(['Büro am Markt']);
	expect(wahl.personen).toContainEqual({ id: anna.entity, name: 'Anna', bild: true });
	expect(wahl.personen).toContainEqual({ id: ben.entity, name: 'Ben', bild: false });
	expect(wahl.preis).toContainEqual(expect.objectContaining({ id: 'sensor.diesel', statistik: false }));
	expect(JSON.stringify(wahl)).not.toMatch(/latitude|longitude|example.net|image\/serve|sensor.liter/);
	expect(await unterwegs()).toEqual([]);
});

it('lässt Erwachsene vor der Freigabe das lokale Bild prüfen, ohne es für die Wand zu öffnen', async () => {
	const bild = (id: string) => rufen('GET', `${weg}/bild/${id}`, { cookies });
	const r = await bild(anna.entity);
	expect(r.kopf.get('content-type')).toBe('image/png');
	expect(r.kopf.get('cache-control')).toContain('no-store');
	expect((await bild(ben.entity)).status).toBe(404);
	expect((await bild('camera.garten')).status).toBe(404);
	expect((await rufen('GET', '/wand/bild/0', { cookies })).status).toBe(404);
});

it('zeigt den Stand des Autos, hört auf den gewählten Sensor und lässt optionale Angaben wieder weg', async () => {
	expect((await sichern({ art: 'auto', ...auto })).status).toBe(200);
	expect(haus().auto).toMatchObject({ name: 'Kombi', prozent: 62, km: 540, gemeldet: expect.any(Number) });
	expect(kraftstoff()?.entity).toBe(auto.preis);
	expect((await einrichtung_ausgeben()).einstellungen.auto).toEqual(auto);
	const akku = { entity: 'sensor.akku', symbol: 'energie', name: 'Auto' };
	expect((await sichern({ art: 'auto', vorher: JSON.stringify(auto), ...akku })).status).toBe(200);
	s.setzen(akku.entity, '39');
	await bis(() => haus().auto?.prozent === 39);
	expect(haus().auto).toMatchObject({ symbol: 'energie', km: null, gemeldet: null });
	expect(kraftstoff()).toBeNull();
});

it.each([{ entity: 'sensor.liter' }, { entity: 'sensor.fehlt' }, { reichweite: auto.entity }, { preis: auto.reichweite }, { stand: auto.preis }, { name: 'Zu lang!' }])('lehnt unpassende Angaben zum Auto ab (%j)', async (falsch) => {
	expect((await sichern({ art: 'auto', ...auto, ...falsch })).status).toBe(400);
	expect(haus().auto).toBeNull();
});

it('behält eine eigene Symbolwahl und fehlende Geräte aus der Datei und lässt sie entfernen', async () => {
	const fehlt = { ...auto, symbol: 'baum', reichweite: 'sensor.fehlt' };
	await laden({ auto: fehlt });
	expect((await sichern({ art: 'auto', ...fehlt, name: 'Wagen', vorher: JSON.stringify(fehlt) })).status).toBe(200);
	const jetzt = (await lesen()).bisher.auto;
	expect(jetzt).toEqual({ ...fehlt, name: 'Wagen' });
	await sichern({ art: 'auto', entfernen: 'ja', vorher: JSON.stringify(jetzt) });
	expect(haus().auto).toBeNull();
});

it('beendet die Erinnerung beim gewählten Zustand und erinnert bei unklarer Meldung wieder, ohne zu schalten', async () => {
	s.aufrufe.length = 0;
	expect((await sichern({ art: 'muell', ...muell })).status).toBe(200);
	expect(haus().muell_draussen).toBe(true);
	s.setzen(muell.entity, 'unavailable');
	await bis(() => !haus().muell_draussen);
	expect((await sichern({ art: 'muell', entity: muell.entity, bei: 'on', vorher: JSON.stringify(muell) })).status).toBe(200);
	s.setzen(muell.entity, 'on');
	await bis(() => haus().muell_draussen);
	expect(s.aufrufe.filter((a) => a.ziel.includes(muell.entity))).toEqual([]);
});

it.each([{ entity: 'switch.fehlt' }, { entity: auto.entity }, { bei: 'unknown' }])('verwirft eine unbrauchbare Zuordnung der Tonnen (%j)', async (falsch) => {
	expect((await sichern({ art: 'muell', ...muell, ...falsch })).status).toBe(400);
	expect((await lesen()).bisher.muell).toBeNull();
});

it('verlangt eine Bestätigung, bevor das Bild an der Wand erscheint', async () => {
	expect((await sichern({ art: 'unterwegs', entity: anna.entity }, alt)).daten.frage?.art).toBe('passwort');
	expect(unterwegs_eingetragen().plan).toBeNull();
});

it('zeigt den gewählten Ausschnitt, benennt den Ort um und bewahrt beides beim Sortieren', async () => {
	const vorher = async () => JSON.stringify((await lesen()).bisher.unterwegs);
	expect((await sichern({ art: 'unterwegs', entity: anna.entity, x: '10', y: '20', breit: '60', hell: '1.5' })).status).toBe(200);
	await sichern({ art: 'ort', zone: 'Büro am Markt', name: 'Arbeit', vorher: await vorher() });
	await sichern({ art: 'unterwegs', ...ben, vorher: await vorher() });
	expect((await einrichtung_ausgeben()).einstellungen.unterwegs).toEqual(plan);
	await sichern({ art: 'unterwegs', id: ben.entity, ...ben, platz: '1', vorher: await vorher() });
	expect(unterwegs_eingetragen().plan).toEqual({ ...plan, personen: [ben, anna] });
	expect(await unterwegs()).toMatchObject([{ nr: 1, wo: 'Arbeit', ausschnitt: anna.ausschnitt, hell: anna.hell }]);
});

it.each<Record<string, string>>([{ entity: 'person.fehlt' }, { entity: 'camera.garten' }, { breit: '70', x: '31' }, { hell: '0' }, { platz: '2' }])('lehnt unpassende Angaben zur Person ab (%j)', async (falsch) => {
	expect((await sichern({ art: 'unterwegs', entity: anna.entity, ...falsch })).status).toBe(400);
	expect(unterwegs_eingetragen().plan).toBeNull();
});

it('überschreibt weder eine Person noch eine schon vergebene Zone beim Hinzufügen', async () => {
	await laden({ unterwegs: plan });
	const vorher = JSON.stringify(plan);
	expect((await sichern({ art: 'unterwegs', ...ben, vorher })).status).toBe(400);
	expect((await sichern({ art: 'ort', zone: 'Büro am Markt', name: 'Arbeit', vorher })).status).toBe(400);
	expect((await sichern({ art: 'ort', zone: 'Laden', name: 'x'.repeat(21), vorher })).status).toBe(400);
	expect(unterwegs_eingetragen().plan).toEqual(plan);
});

it('fragt nach, bevor wieder der volle Zonenname erscheint', async () => {
	await laden({ unterwegs: plan });
	const weg = { art: 'ort', id: 'Büro am Markt', vorher: JSON.stringify(plan), entfernen: 'ja' };
	expect((await sichern(weg, alt)).daten.frage?.art).toBe('passwort');
	expect((await sichern(weg)).status).toBe(200);
	expect(unterwegs_eingetragen().plan).toEqual({ personen: plan.personen });
});

it('lässt die letzte Person ohne Bestätigung verschwinden und fragt vor dem Wiederherstellen', async () => {
	const allein = { ...plan, personen: [anna] };
	await laden({ unterwegs: allein });
	const r = await sichern({ art: 'unterwegs', id: anna.entity, entfernen: 'ja', vorher: JSON.stringify(allein) }, alt);
	expect(unterwegs_eingetragen().plan).toBeNull();
	expect((await sichern({ zurueck: r.daten.nr, entfernen: 'ja', art: 'unterwegs' }, alt)).daten.frage?.art).toBe('passwort');
	expect((await sichern({ zurueck: r.daten.nr })).status).toBe(200);
	expect(unterwegs_eingetragen().plan).toEqual(allein);
});

it('verwirft Änderungen aus einem alten Blatt und holt keine zwischenzeitlich entfernte Person zurück', async () => {
	await laden({ unterwegs: plan });
	const vorher = JSON.stringify(plan);
	const r = await sichern({ art: 'unterwegs', id: anna.entity, entfernen: 'ja', vorher });
	expect((await sichern({ art: 'ort', id: 'Büro am Markt', name: 'Büro', vorher })).status).toBe(400);
	await laden({ unterwegs: null });
	expect((await sichern({ zurueck: r.daten.nr })).status).toBe(400);
	expect(unterwegs_eingetragen().plan).toBeNull();
});

it('lässt eine Person auch während eines Ausfalls verschwinden und gibt niemanden neu frei', async () => {
	const allein = { personen: [anna] };
	await laden({ unterwegs: allein });
	s.neustart();
	await bis(() => haus().leitung === 'getrennt');
	const r = await sichern({ art: 'unterwegs', id: anna.entity, entfernen: 'ja', vorher: JSON.stringify(allein) }, alt);
	expect(r.status).toBe(200);
	expect(unterwegs_eingetragen().plan).toBeNull();
	expect((await sichern({ art: 'unterwegs', ...ben })).daten.fehler).toMatch(/Verbindung/);
	await bis(() => haus().leitung === 'ja', 6000);
	expect(await unterwegs()).toEqual([]);
});

it('erhält bei vier Personen alle Plätze und nimmt keine fünfte auf', async () => {
	const vier = { personen: [anna, ...['ida', 'emil', 'besuch'].map((name) => ({ entity: `person.${name}` }))] };
	await laden({ unterwegs: vier });
	expect((await sichern({ art: 'unterwegs', ...ben, vorher: JSON.stringify(vier) })).status).toBe(400);
	expect(unterwegs_eingetragen().plan).toEqual(vier);
});
