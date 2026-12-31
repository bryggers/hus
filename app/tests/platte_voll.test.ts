/**
 * Die Datenbank liest noch, schreibt aber nichts mehr: die Platte ist voll, die SD-Karte nur noch lesbar. Das Haus muss sich
 * trotzdem zuschließen lassen. Auf geht nur, was auch aufgeschrieben ist, und wer davorsteht, erfährt den Grund.
 */
import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import einrichtung from '../werkzeuge/spielhaus.json';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { sitzung_anlegen, sitzungs_hash } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { ablauf, apiSchluessel, benutzer, geraet, protokoll, sitzung, zugang } from '#lib/server/db/schema';
import { haus, haus_beenden, verbinden } from '#lib/server/haus';
import { ingress_konfig_setzen } from '#lib/server/ingress';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';
import { nachgebautes_geraet } from './passkey_geraet';

/** Hält einen Eintrag ins Protokoll an: Die Datenbank antwortet nicht, statt abzulehnen. */
const { aufschreiben } = await vi.hoisted(async () => ({ aufschreiben: (await import('./schranke')).schranke() }));
vi.mock('../src/lib/server/protokoll', async (echt) => {
	const m = (await echt()) as typeof import('../src/lib/server/protokoll');
	return { ...m, protokoll_beginnen: (...x: Parameters<typeof m.protokoll_beginnen>) => aufschreiben.durch().then(() => m.protokoll_beginnen(...x)) };
});

/** Zwischen zwei Tests vergehen anderthalb Minuten: Sonst zählte ein „Zu“ noch als dasselbe wie im Test davor und ginge nicht noch einmal hinaus. */
const uhr = vi.hoisted(() => ({ vor: 0 }));
vi.mock('../src/lib/server/live', async (echt) => {
	const m = (await echt()) as typeof import('../src/lib/server/live');
	return { ...m, serverzeit: () => m.serverzeit() + uhr.vor };
});

const [TOR, SCHLOSS, KAMERAS, OEFFNER] = ['cover.garagentor', 'lock.garagentuer', 'input_boolean.kameras', 'switch.stoerer'];
const iphone = nachgebautes_geraet('https://hus.test');
let s: Spielhaus;
let keks: Record<string, string>;
let key: string;
const g = (id: string) => haus().geraete[id];
const post = (body: unknown) => rufen('POST', '/schalten', { cookies: keks, body });
const api = (weg: string, body: unknown = {}) => rufen('POST', `/api/v1${weg}`, { kopf: { authorization: `Bearer ${key}` }, herkunft: null, body });
const oeffnen = async (id: string) => post({ id, was: 'auf', beweis: iphone.zustimmen((await post({ id, was: 'auf' })).daten.freigabe) });
const befehle = () => s.aufrufe.map((x) => [x.service, ...x.ziel]);
const texte = async () => (await db.select().from(protokoll)).map((p) => p.text);
/** So antwortet Postgres auf einer vollen Platte. Lesen geht weiter. */
const voll = (tabelle: string, wann = 'insert or update or delete') => db.execute(sql.raw(`create trigger voll before ${wann} on ${tabelle} for each statement execute function platte_voll()`));

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	await db.execute(sql.raw(`create function platte_voll() returns trigger language plpgsql as $$ begin raise exception 'could not extend file "base/16384/16432": No space left on device' using errcode = 'disk_full'; end $$`));
	s = await spielhaus({ tempo: 0.02, zeit: 'abend' });
	// Hier zählt nur, was hinausgeht. Führe das Tor wirklich los, käme es in den nächsten Test hinein.
	for (const id of [TOR, SCHLOSS]) s.taub.add(id);
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	for (const [id, w] of Object.entries(einrichtung.geraete)) await db.insert(geraet).values({ id, ...w } as typeof geraet.$inferInsert);
	await db.insert(geraet).values({ id: OEFFNER, sichtbar: true, name: 'Türöffner', angaben: { freigabe: true } });
	await db.insert(ablauf).values({ id: 'kino', name: 'Kino', titel: 'Kino', symbol: 'mond', entity: 'scene.kino', pruefungen: [] });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	const anna = await person('Anna');
	keks = { hus_sitzung: (await sitzung_anlegen(anna.id)).id };
	key = (await schluessel_anlegen({ name: 'Skript', bereich: 'haushalt', von: anna.id })).klartext;
	const { daten } = await rufen('POST', '/passkey', { cookies: keks, body: { was: 'beginnen' } });
	await rufen('POST', '/passkey', { cookies: keks, body: { was: 'abschliessen', name: 'iPhone', antwort: iphone.anlegen(daten.anlegen) } });
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
beforeEach(async () => {
	uhr.vor += 90_000;
	await db.delete(protokoll);
	s.setzen(TOR, 'open', { current_position: 100 });
	s.setzen(SCHLOSS, 'unlocked');
	s.setzen(KAMERAS, 'on');
	await bis(() => g(TOR).stand === 'offen' && !g(TOR).faehrt && g(SCHLOSS).zu === false && g(KAMERAS).an === true);
	s.aufrufe.length = 0;
});
afterEach(async () => {
	aufschreiben.oeffnen();
	for (const t of ['protokoll', 'sitzung', 'api_schluessel', 'benutzer']) await db.execute(sql.raw(`drop trigger if exists voll on ${t}`));
});

const ZU = [[TOR, 'zu', 'close_cover'], [SCHLOSS, 'ab', 'lock'], [KAMERAS, 'aus', 'turn_off']] as const;

describe('Lässt sich nichts aufschreiben,', () => {
	it.each(ZU)('geht %s trotzdem „%s“', async (id, was, service) => {
		await voll('protokoll');
		expect((await post({ id, was })).status).toBe(200);
		expect(befehle()).toEqual([[service, id]]);
	});
	it('auch für Programme', async () => {
		await voll('protokoll');
		for (const [id, was] of ZU) expect((await api('/schalten', { id, was })).status, id).toBe(200);
		expect(befehle()).toEqual(ZU.map(([id, , service]) => [service, id]));
	});
	it('startet ein Ablauf, der nichts öffnet, trotzdem', async () => {
		await voll('protokoll');
		expect((await post({ ablauf: 'kino' })).status).toBe(200);
		expect(befehle()).toEqual([['turn_on', 'scene.kino']]);
	});
	it('bleibt zu, was zu ist, und Hus sagt, woran es liegt', async () => {
		s.setzen(TOR, 'closed', { current_position: 0 });
		s.setzen(SCHLOSS, 'locked');
		await bis(() => g(TOR).stand === 'zu' && g(SCHLOSS).zu === true);
		await voll('protokoll');
		expect(await oeffnen(TOR)).toMatchObject({ status: 503, daten: { fehler: 'Garagentor bleibt zu: Hus kann es gerade nicht aufschreiben, die Festplatte ist voll.' } });
		expect(await oeffnen(SCHLOSS)).toMatchObject({ status: 503, daten: { fehler: 'Garagentür bleibt zu: Hus kann es gerade nicht aufschreiben, die Festplatte ist voll.' } });
		expect(befehle()).toEqual([]);
		// Im Log steht, was Postgres sagt, und nicht, wer es war.
		expect(vi.mocked(console.error).mock.lastCall?.[0]).toBe('Hus: „Garagentür aufgeschlossen“ nicht aufgeschrieben: Datenbank: could not extend file "base/16384/16432": No space left on device');
	});
	it('geht ein Schalter, der nur mit Face ID schaltet, noch aus, aber nicht mehr an', async () => {
		await voll('protokoll');
		const schalten = async (was: string) => post({ id: OEFFNER, was, beweis: iphone.zustimmen((await post({ id: OEFFNER, was })).daten.freigabe) });
		expect(await schalten('an')).toMatchObject({ status: 503, daten: { fehler: 'Türöffner bleibt aus: Hus kann es gerade nicht aufschreiben, die Festplatte ist voll.' } });
		expect((await schalten('aus')).status).toBe(200);
		expect(befehle()).toEqual([['turn_off', OEFFNER]]);
	});
	it('ging es auf und lässt sich danach nichts mehr nachtragen, hat es trotzdem geklappt', async () => {
		s.setzen(SCHLOSS, 'locked');
		await bis(() => g(SCHLOSS).zu === true);
		await voll('protokoll', 'update or delete');
		expect((await oeffnen(SCHLOSS)).status).toBe(200);
		expect(befehle()).toEqual([['unlock', SCHLOSS]]);
		expect(await texte()).toEqual(['Garagentür: Aufschließen angefordert, nicht bestätigt']);
	});
});

describe('Antwortet die Datenbank beim Aufschreiben nicht,', () => {
	it.each(ZU)('geht %s sofort „%s“, und die Antwort kommt auch', async (id, was, service) => {
		aufschreiben.schliessen();
		const zu = post({ id, was });
		await aufschreiben.steht();
		await bis(() => befehle().length > 0, 500);
		expect(befehle()).toEqual([[service, id]]);
		expect((await zu).status).toBe(200);
	});
	it('wartet das Öffnen darauf', async () => {
		s.setzen(SCHLOSS, 'locked');
		await bis(() => g(SCHLOSS).zu === true);
		const { freigabe } = (await post({ id: SCHLOSS, was: 'auf' })).daten;
		aufschreiben.schliessen();
		const auf = post({ id: SCHLOSS, was: 'auf', beweis: iphone.zustimmen(freigabe) });
		await aufschreiben.steht();
		await new Promise((f) => setTimeout(f, 100));
		expect(befehle()).toEqual([]);
		aufschreiben.oeffnen();
		expect((await auf).status).toBe(200);
		expect(befehle()).toEqual([['unlock', SCHLOSS]]);
	});
});

describe('Angemeldet bleibt man,', () => {
	it('auch wenn sich die Sitzung nicht verlängern lässt', async () => {
		await db.update(sitzung).set({ laeuftAbAm: new Date(Date.now() + 86_400_000) }).where(eq(sitzung.id, sitzungs_hash(keks.hus_sitzung)));
		await voll('sitzung');
		const gesetzt: string[] = [];
		const r = await rufen('POST', '/schalten', { cookies: keks, body: { id: TOR, was: 'zu' }, cookie_gesetzt: (n) => gesetzt.push(n) });
		expect([r.status, befehle(), gesetzt]).toEqual([200, [['close_cover', TOR]], []]);
	});
	it('und ein Schlüssel gilt, auch wenn sich nicht vermerken lässt, dass ihn jemand benutzt', async () => {
		await db.update(apiSchluessel).set({ zuletztBenutztAm: null });
		await voll('api_schluessel');
		expect((await api('/schalten', { id: TOR, was: 'zu' })).status).toBe(200);
	});
	it('und in Home Assistant auch, wer dort seit über einer Stunde nicht mehr vermerkt ist', async () => {
		ingress_konfig_setzen({ anmeldung: 'alle' });
		try {
			const von = { von: '172.30.32.2', herkunft: 'http://ha.test:8123', kopf: { 'x-ingress-path': '/api/hassio_ingress/abc', 'x-remote-user-id': 'id-ben', 'x-remote-user-name': 'ben', 'x-remote-user-display-name': 'Ben', 'x-forwarded-host': 'ha.test:8123', 'x-forwarded-proto': 'http' } };
			expect((await rufen('GET', '/jetzt', von)).status).toBe(200);
			await db.update(benutzer).set({ zuletztGesehenAm: new Date(Date.now() - 2 * 3_600_000) }).where(eq(benutzer.haBenutzerId, 'id-ben'));
			for (const t of ['protokoll', 'benutzer']) await voll(t);
			expect((await rufen('GET', '/jetzt', von)).status).toBe(200);
			expect((await rufen('POST', '/schalten', { ...von, body: { id: TOR, was: 'zu' } })).status).toBe(200);
			expect(befehle()).toEqual([['close_cover', TOR]]);
		} finally {
			ingress_konfig_setzen(undefined);
		}
	});
});
