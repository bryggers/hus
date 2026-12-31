/**
 * Zwei Dinge auf einmal: Keins darf das andere still überschreiben, und keine Lücke
 * dazwischen darf etwas öffnen. Läuft auch gegen eine echte Postgres, dort überholen sich
 * Abfragen wirklich.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { geraet_anpassen, raum_anpassen } from '#lib/server/anpassen';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { ablauf, einstellung, geraet, protokoll, raum, sitzung, zugang, type Benutzer } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { einstellung_lesen } from '#lib/server/einstellung';
import { TAKT } from '#lib/server/ha/leitung';
import { gibt_einlass, haus, haus_beenden, neu_bauen, verbinden } from '#lib/server/haus';
import { trennen } from '#lib/server/ha/zugang';
import { serverzeit } from '#lib/server/live';
import { planen } from '#lib/server/plan';
import { ausfuehren } from '#lib/server/schalten';
import { AUFTRAG_KOPF, GILT_MS, zettel_schreiben } from '#lib/reihenfolge';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';
import { nachgebautes_geraet } from './passkey_geraet';

/** Eine Datenbank, die gerade viel zu tun hat: beim Eintrag ins Protokoll, und mitten in einem Umbau, wenn Hus nach dem Strom sieht. Welcher Umbau dort steht, ist egal: Vielleicht liest Hus wegen des Tests davor gerade noch einmal ein. */
const { aufschreiben, umbau } = await vi.hoisted(async () => {
	const { schranke } = await import('./schranke');
	return { aufschreiben: schranke(), umbau: schranke() };
});
vi.mock('../src/lib/server/protokoll', async (echt) => {
	const m = (await echt()) as typeof import('../src/lib/server/protokoll');
	return { ...m, protokoll_beginnen: (...x: Parameters<typeof m.protokoll_beginnen>) => aufschreiben.durch().then(() => m.protokoll_beginnen(...x)) };
});
vi.mock('../src/lib/server/einstellung', async (echt) => {
	const m = (await echt()) as typeof import('../src/lib/server/einstellung');
	return {
		...m,
		einstellung_lesen: async (name: Parameters<typeof m.einstellung_lesen>[0]) => {
			const w = await m.einstellung_lesen(name);
			if (name === 'strom') await umbau.durch();
			return w;
		}
	};
});

const sonst = { ...TAKT };
let s: Spielhaus;
let anna: Benutzer;
let keks: Record<string, string>;
let key: string;
const iphone = nachgebautes_geraet('https://hus.test');
const g = (id: string) => haus().geraete[id];
const warten = (ms: number) => new Promise((f) => setTimeout(f, ms));
const post = (body: unknown) => rufen('POST', '/schalten', { cookies: keks, body });
const nie = async () => expect.unreachable('Das fragt nicht nach.');

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	// Ein harter Abriss fällt am Mac erst beim nächsten Senden auf.
	Object.assign(TAKT, { puls: 300 });
	await leeren();
	s = await spielhaus({ tempo: 0.02, zeit: 'abend' });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	anna = await person('Anna');
	keks = { hus_sitzung: (await sitzung_anlegen(anna.id)).id };
	key = (await schluessel_anlegen({ name: 'Skript', bereich: 'haushalt', von: anna.id })).klartext;
	const { daten } = await rufen('POST', '/passkey', { cookies: keks, body: { was: 'beginnen' } });
	await rufen('POST', '/passkey', { cookies: keks, body: { was: 'abschliessen', name: 'iPhone', antwort: iphone.anlegen(daten.anlegen) } });
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	Object.assign(TAKT, sonst);
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
beforeEach(async () => {
	for (const x of [aufschreiben, umbau]) x.oeffnen();
	for (const t of [geraet, raum, einstellung, ablauf, protokoll]) await db.delete(t);
	await neu_bauen();
	s.aufrufe.length = 0;
});

describe('Einstellungen', () => {
	it('ein langsames Einlesen macht nicht rückgängig, was danach kam: „Nur mit Face ID“ gälte sonst nicht', async () => {
		await db.insert(geraet).values({ id: 'switch.stoerer', sichtbar: true });
		umbau.schliessen();
		const langsam = neu_bauen();
		await umbau.steht();
		await db.update(geraet).set({ angaben: { freigabe: true } }).where(eq(geraet.id, 'switch.stoerer'));
		const danach = neu_bauen();
		umbau.oeffnen();
		await Promise.all([langsam, danach]);
		expect(g('switch.stoerer').freigabe).toBe(true);
	});
	it('zwei Änderungen am selben Gerät gelten beide', async () => {
		await Promise.all([geraet_anpassen('switch.stoerer', { freigabe: true }, nie), geraet_anpassen('switch.stoerer', { name: 'Türöffner' }, nie), geraet_anpassen('switch.stoerer', { raum: 'flur' }, nie)]);
		expect((await db.select().from(geraet))[0]).toMatchObject({ name: 'Türöffner', raum: 'flur', angaben: { freigabe: true } });
	});
	it('eine Datei, die jemand lädt, während ein anderer dasselbe Gerät ändert, geht nicht unter', async () => {
		let laden: Promise<unknown> | undefined;
		// Das Alte ist gelesen, und während Hus nachfragt, kommt die Datei.
		await geraet_anpassen('binary_sensor.haustuer', { sichtbar: false }, async () => {
			laden = einrichtung_laden(JSON.stringify({ geraete: { 'binary_sensor.haustuer': { name: 'Haustür vorn' } } }));
			await warten(60);
		});
		expect(laden).toBeDefined();
		await laden;
		expect((await db.select().from(geraet))[0].name).toBe('Haustür vorn');
	});
	it('zwei harmlose Änderungen, die zusammen eine Tür verschwinden lassen, fragen trotzdem nach', async () => {
		// Einzeln: ein leerer Raum verschwindet, und die Haustür kommt in einen Raum, den man sieht.
		await db.insert(raum).values({ id: 'keller', sichtbar: true });
		await neu_bauen();
		let gefragt = 0;
		const fragen = async () => void gefragt++;
		await Promise.all([raum_anpassen('keller', { sichtbar: false }, fragen), geraet_anpassen('binary_sensor.haustuer', { raum: 'keller' }, fragen)]);
		expect(gefragt).toBe(1);
	});
	it('zwei Schalter unter „Was Hus darf“ gleich nacheinander gelten beide', async () => {
		const darf = (gruppe: string, an: string) => rufen('POST', '/einstellungen/home-assistant', { aktion: 'darf', felder: { gruppe, an }, cookies: keks });
		await Promise.all(['oeffnen', 'heizung', 'fernseher'].map((x) => darf(x, 'aus')));
		expect(JSON.parse((await einstellung_lesen('nur_zeigen'))!).sort()).toEqual(['fernseher', 'heizung', 'oeffnen']);
		await db.update(sitzung).set({ bestaetigtAm: new Date() });
		await Promise.all([darf('heizung', 'an'), darf('fernseher', 'an'), darf('schalter', 'aus')]);
		expect(JSON.parse((await einstellung_lesen('nur_zeigen'))!).sort()).toEqual(['oeffnen', 'schalter']);
	});
});

describe('Aufschließen', () => {
	const AUF = { id: 'lock.garagentuer', was: 'auf' };
	it('eine Zustimmung, zweimal zugleich geschickt, schließt einmal auf', async () => {
		const beweis = iphone.zustimmen((await post(AUF)).daten.freigabe);
		// Der Browser schickt manchmal von selbst noch einmal, wenn die Verbindung abriss: derselbe Tipp, derselbe Zettel.
		const kopf = { [AUFTRAG_KOPF]: zettel_schreiben({ seite: 'iphone-von-anna', nr: 1, bis: serverzeit() + GILT_MS }) };
		const r = await Promise.all([1, 2, 3].map(() => rufen('POST', '/schalten', { cookies: keks, body: { ...AUF, beweis }, kopf })));
		expect(r.map((x) => x.status).sort()).toEqual([200, 400, 400]);
		expect(s.aufrufe.map((x) => x.service)).toEqual(['unlock']);
		expect(await db.select().from(protokoll)).toHaveLength(1);
	});
	it('ein Ablauf mit Schloss geht auch in dem Augenblick nicht ohne Face ID hinaus, in dem Hus sich verbindet', async () => {
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['lock.garagentuer'] });
		await db.insert(ablauf).values({ id: 'kino', name: 'Kino', titel: 'Kino', symbol: 'mond', entity: 'scene.kino', pruefungen: [] });
		const [vorher] = await db.select().from(zugang);
		await trennen(null);
		await verbinden();
		await db.update(zugang).set(vorher);
		// Noch weiß Hus nicht, was hinter dem Ablauf steckt. Bis er im Protokoll steht, steht die Leitung.
		aufschreiben.schliessen();
		const starten = [rufen('POST', '/api/v1/ablaeufe/kino/starten', { kopf: { authorization: `Bearer ${key}` }, herkunft: null, body: {} }), post({ ablauf: 'kino' })];
		await Promise.race([Promise.all(starten), aufschreiben.steht(2)]);
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		aufschreiben.oeffnen();
		const r = await Promise.all(starten);
		expect(s.aufrufe.filter((x) => x.domain === 'scene')).toEqual([]);
		expect(r.map((x) => x.status)).toEqual([503, 503]);
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['light.sofa'] });
	});
	it('ein Ablauf aus einer Datei gilt nicht, bevor auch gilt, dass sein Skript nur mit Face ID geht', async () => {
		umbau.schliessen();
		const laden = einrichtung_laden(JSON.stringify({ geraete: { 'script.gute_nacht': { angaben: { freigabe: true } } }, ablaeufe: [{ id: 'nacht', name: 'Nacht', entity: 'script.gute_nacht' }] }));
		const starten = async () => (await rufen('POST', '/api/v1/ablaeufe/nacht/starten', { kopf: { authorization: `Bearer ${key}` }, herkunft: null, body: {} })).status;
		await umbau.steht();
		// Erst gibt es ihn nicht, dann nur mit Face ID.
		expect(await starten()).toBe(404);
		umbau.oeffnen();
		await laden;
		expect(await starten()).toBe(403);
		expect(s.aufrufe).toEqual([]);
	});
	it('kommt das Schloss erst in die Szene, wenn der Plan schon steht, geht sie nicht mehr hinaus', async () => {
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['light.sofa'] });
		await bis(() => !gibt_einlass('scene.kino'));
		const { rufe, freigabe } = planen(haus(), 'alles', { id: 'scene.kino', was: 'an' });
		expect(freigabe).toBe(false);
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['lock.garagentuer'] });
		await bis(() => gibt_einlass('scene.kino'));
		await expect(ausfuehren(rufe, 'szene', freigabe)).rejects.toMatchObject({ status: 409 });
		expect(s.aufrufe).toEqual([]);
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['light.sofa'] });
	});
});

describe('„Schließen“ geht nicht an ein Tor, das inzwischen zu ist: Manche Antriebe führen damit auf.', () => {
	const TOR = 'cover.garagentor';
	beforeEach(async () => {
		s.setzen(TOR, 'open', { current_position: 100 });
		await bis(() => g(TOR).stand === 'offen');
	});
	it('Es fällt zu, wenn der Plan schon steht', async () => {
		const { rufe } = planen(haus(), 'alles', { id: TOR, was: 'zu' });
		s.setzen(TOR, 'closed', { current_position: 0 });
		await bis(() => g(TOR).stand === 'zu');
		await ausfuehren(rufe, 'tor', false);
		expect(s.aufrufe).toEqual([]);
	});
	it('Hus kennt es noch von vor dem Abriss, und die Leitung kommt gerade wieder', { timeout: 15_000 }, async () => {
		s.abreissen();
		await bis(() => haus().leitung === 'getrennt');
		s.setzen(TOR, 'closed', { current_position: 0 });
		aufschreiben.schliessen();
		const zu = post({ id: TOR, was: 'zu' });
		await Promise.race([zu, aufschreiben.steht()]);
		await bis(() => haus().leitung === 'ja', 8000);
		aufschreiben.oeffnen();
		const r = await zu;
		expect(s.aufrufe.filter((x) => x.domain === 'cover')).toEqual([]);
		expect(r.status).toBe(503);
	});
});

describe('Startet Home Assistant neu, während Hus umbaut,', () => {
	it('gilt der Umbau nicht: Noch fehlt dort die Hälfte, und sie stünde da wie vorher, als „zu“', { timeout: 40_000 }, async () => {
		umbau.schliessen();
		const erster = neu_bauen().catch(() => undefined);
		await umbau.steht();
		s.stoerung.startet = true;
		s.neustart();
		await bis(() => haus().leitung === 'startet', 8000);
		umbau.oeffnen();
		await erster;
		await warten(100);
		expect(haus().leitung).toBe('startet');
		// Kaum ist es oben und Hus liest es ein, startet es noch einmal neu. Auch das war dann nicht das ganze Haus.
		umbau.schliessen();
		s.stoerung.startet = false;
		await umbau.steht();
		s.stoerung.startet = true;
		s.neustart();
		await bis(() => haus().leitung === 'getrennt', 8000);
		await bis(() => haus().leitung === 'startet', 8000);
		umbau.oeffnen();
		await warten(100);
		expect(haus().leitung).toBe('startet');
		s.stoerung.startet = false;
		await bis(() => haus().leitung === 'ja', 12_000);
	});
});
