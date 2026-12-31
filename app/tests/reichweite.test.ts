/**
 * Woran ein Skript kommt, und dass ein Ablauf damit von selbst nur mit Face ID startet. Die Antworten oben gab ein echtes Home
 * Assistant (2026.12) einem Benutzer ohne Administratorrechte, bis auf die Nummern.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { reichweite_text, von_selbst } from '#lib/ablauf_form';
import { liegt_am_skript } from '#lib/server/ablaufschutz';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { auswahl } from '#lib/server/anpassen';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { ablauf, geraet, sitzung, zugang } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { haus, haus_beenden, neu_bauen, neu_einlesen, reichweite, verbinden } from '#lib/server/haus';
import { in_reichweite, nennt_nichts } from '#lib/server/reichweite';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';
import { nachgebautes_geraet } from './passkey_geraet';

describe('In Reichweite eines Skripts', () => {
	const register: Parameters<typeof in_reichweite>[1] = {
		bereiche: [{ area_id: 'diele', name: 'Diele', floor_id: 'erdgeschoss' }, { area_id: 'wohnzimmer', name: 'Wohnzimmer', floor_id: 'erdgeschoss' }, { area_id: 'garage', name: 'Garage', floor_id: null }, { area_id: 'waschkeller', name: 'Waschkeller', floor_id: 'keller' }],
		geraete: [{ id: 'd_schloss', area_id: 'diele' }, { id: 'd_diele', area_id: 'diele' }, { id: 'd_leselampe', area_id: 'wohnzimmer' }, { id: 'd_garagenlicht', area_id: 'garage' }, { id: 'd_tor', area_id: 'garage' }],
		entities: [
			{ entity_id: 'lock.haustuer', device_id: 'd_schloss', labels: ['tueren'] },
			{ entity_id: 'switch.haustuer_tastensperre', device_id: 'd_schloss' },
			{ entity_id: 'light.diele', device_id: 'd_diele' },
			{ entity_id: 'light.leselampe', device_id: 'd_leselampe' },
			{ entity_id: 'light.garage', device_id: 'd_garagenlicht' },
			{ entity_id: 'cover.garagentor', device_id: 'd_tor' },
			{ entity_id: 'light.waschkeller', area_id: 'waschkeller' },
			{ entity_id: 'script.abends', area_id: 'diele', labels: ['abends'] }
		]
	};
	const tueren = (z: Parameters<typeof in_reichweite>[0], skript = 'script.x') => in_reichweite(z, register, skript).filter((id) => /^(lock|cover)\./.test(id)).sort();
	it.each<[string, Parameters<typeof in_reichweite>[0], string[]]>([
		['nennt es Schloss und Tor selbst', { floor: ['erdgeschoss', 'keller'], entity: ['cover.garagentor', 'lock.haustuer'], area: ['garage', 'diele'], device: ['d_schloss', 'd_tor'] }, ['cover.garagentor', 'lock.haustuer']],
		['nennt es nur das Gerät', { floor: ['erdgeschoss'], device: ['d_schloss'], area: ['diele'] }, ['lock.haustuer']],
		['nennt es den ganzen Raum', { area: ['garage'] }, ['cover.garagentor']],
		['nennt es die ganze Etage', { floor: ['erdgeschoss'] }, ['lock.haustuer']],
		['nennt es ein Label', { label: ['tueren'] }, ['lock.haustuer']],
		['macht es nur Licht, in einem Raum mit Schloss', { floor: ['erdgeschoss'], entity: ['light.diele'], area: ['diele'], device: ['d_diele'] }, []],
		['macht es nur Licht, in einem Raum mit Tor', { entity: ['light.garage'], area: ['garage'], device: ['d_garagenlicht'] }, []],
		['schaltet es etwas anderes am selben Gerät, steht das Schloss lieber dabei', { floor: ['erdgeschoss'], entity: ['switch.haustuer_tastensperre'], area: ['diele'], device: ['d_schloss'] }, ['lock.haustuer']],
		['sagt Home Assistant nichts', {}, []]
	])('%s', (_, z, erwartet) => {
		expect(tueren(z)).toEqual(erwartet);
	});
	it('trägt das Skript selbst ein Label, ist das nicht sein Ziel', () => {
		expect(in_reichweite({ label: ['abends'] }, register, 'script.abends')).toEqual([]);
		expect(in_reichweite({ label: ['abends'] }, register, 'script.x')).toEqual(['script.abends']);
	});
	it('liegt es selbst in einem Raum, steht der auch da. Dann zählt er lieber mit', () => {
		expect(tueren({ floor: ['erdgeschoss'], entity: ['light.leselampe'], area: ['wohnzimmer', 'garage'], device: ['d_leselampe'] })).toEqual(['cover.garagentor']);
	});
	it.each<[string, Parameters<typeof in_reichweite>[0], boolean]>([
		['ruft es nur ein anderes auf', {}, true],
		['und steht nur da, wo es selbst liegt und was es selbst trägt', { area: ['diele'], floor: ['erdgeschoss'], label: ['abends'] }, true],
		['nennt es ein Gerät', { device: ['d_diele'], area: ['diele'], floor: ['erdgeschoss'] }, false],
		['einen anderen Raum', { area: ['diele', 'garage'], floor: ['erdgeschoss'] }, false],
		['ein anderes Label', { label: ['abends', 'tueren'] }, false]
	])('sagt Home Assistant dazu nichts? %s', (_, z, nichts) => {
		expect(nennt_nichts(z, register, 'script.abends')).toBe(nichts);
	});
});

describe('Der Satz dazu', () => {
	const satz = (nahe: string[] | null, { an = true, immer = false, entity = 'script.x' } = {}) => reichweite_text({ immer, nahe }, entity, an, 'Fingerabdruck');
	it('nennt, was in Reichweite ist, und behauptet nichts, was Hus nicht weiß', () => {
		expect(satz(['Garagentor', 'Haustür'])).toBe('In Reichweite des Skripts: Garagentor und Haustür. Ob es dort öffnet oder schließt, weiß Hus nicht. Öffnet es nichts, kannst du das hier ausschalten.');
		expect(satz(['A', 'B', 'C', 'D', 'E'])).toContain('A, B, C und 2 weitere');
		expect(satz([], { an: false })).toBe('Hus sieht in dem Skript nichts, was öffnet. Öffnet es etwas über ein anderes Skript oder mit „all“, ist das nicht zu sehen. Dann schalte das hier ein.');
		expect(satz(null)).toBe('Was das Skript anfasst, sagt Home Assistant nicht, etwa weil es nur ein anderes aufruft. Öffnet es nichts, kannst du das hier ausschalten.');
		expect(satz(null, { an: false, entity: 'scene.x' })).toBe('Was die Szene anfasst, sagt Home Assistant gerade nicht. Öffnet sie etwas, schalte das hier ein.');
		expect(satz([], { immer: true })).toContain('Das Skript selbst steht auf „Nur mit Fingerabdruck“');
		expect(satz(['Haustür'], { immer: true, entity: 'scene.x' })).toBe('In der Szene: Haustür. Damit geht sie immer nur mit Fingerabdruck.');
	});
	it('rät zu dem, was der Schalter noch nicht tut', () => {
		expect(satz(['Haustür'], { an: false })).toMatch(/Öffnet es etwas, schalte das hier ein\.$/);
		expect(satz([])).toBe('Hus sieht in dem Skript nichts, was öffnet, und fragt trotzdem, bis du das hier ausschaltest.');
		expect(satz([], { an: false, entity: 'scene.x' })).toBe('Hus sieht in der Szene nichts, was öffnet. Tut sie es doch, schalte das hier ein.');
	});
	it('weiß es niemand, fragt Hus lieber', async () => {
		// Noch kennt es hier kein Haus.
		expect(await reichweite('script.x')).toEqual({ immer: false, nahe: null, stumm: true });
		const l = [{ immer: false, nahe: null }, { immer: false, nahe: null, stumm: true as const }, { immer: false, nahe: ['Tor'] }, { immer: true, nahe: [] }, { immer: false, nahe: [] }];
		expect(l.map(von_selbst)).toEqual([true, true, true, true, false]);
		// Am Ablauf bleibt es nur stehen, wenn es am Skript liegt, und nicht daran, dass gerade niemand antwortet.
		expect(l.map(liegt_am_skript)).toEqual([true, false, true, false, false]);
	});
});

describe('Ein Ablauf', () => {
	const [SKRIPT, SCHLOSS, TOR] = ['script.gute_nacht', 'lock.garagentuer', 'cover.garagentor'];
	const iphone = nachgebautes_geraet('https://hus.test');
	let s: Spielhaus;
	let keks: Record<string, string>;
	let key: string;
	const seite = (aktion: string, felder: Record<string, string>) => rufen('POST', '/einstellungen/ablaeufe', { aktion, felder, cookies: keks });
	const sichern = (d: Record<string, unknown>, dazu = {}) => seite('sichern', { ablauf: JSON.stringify({ name: 'Heimkommen', entity: SKRIPT, pruefungen: [], ...d }), ...dazu });
	const starten = (id = 'heimkommen') => rufen('POST', '/schalten', { cookies: keks, body: { ablauf: id } });
	const programm = (id = 'heimkommen') => rufen('POST', `/api/v1/ablaeufe/${id}/starten`, { kopf: { authorization: `Bearer ${key}` }, herkunft: null, body: {} });
	const zeile = async (id = 'heimkommen') => (await db.select().from(ablauf).where(eq(ablauf.id, id)))[0];
	const eben_bestaetigt = (ja: boolean) => db.update(sitzung).set({ bestaetigtAm: ja ? new Date() : null });
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		konfig_setzen(konfig_bilden({}));
		await leeren();
		s = await spielhaus({ tempo: 0.02 });
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		const anna = await person('Anna');
		keks = { hus_sitzung: (await sitzung_anlegen(anna.id)).id };
		key = (await schluessel_anlegen({ name: 'Home Assistant', bereich: 'haushalt', von: anna.id })).klartext;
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
		for (const t of [ablauf, geraet]) await db.delete(t);
		await neu_bauen();
		s.beruehrt.set(SKRIPT, { entity: [SCHLOSS, 'light.flur'] });
		s.aufrufe.length = 0;
		await eben_bestaetigt(true);
	});

	it('sagt Programmen vorher, dass ihn keins startet', async () => {
		const sieht = async () => (await rufen('GET', '/api/v1/ablaeufe/heimkommen', { kopf: { authorization: `Bearer ${key}` }, herkunft: null })).daten.ablauf.nur_in_hus;
		await sichern({});
		const vorher = s.aufrufe.length;
		expect([await sieht(), await sieht()]).toEqual([true, true]);
		for (const freigabe of [false, true]) {
			await sichern({ id: 'heimkommen', freigabe });
			expect([await sieht(), (await programm()).status], `${freigabe}`).toEqual([freigabe, freigabe ? 403 : 200]);
		}
		expect(vorher).toBe(0);
	});
	it('startet nur mit Face ID, wenn sein Skript an ein Schloss kommt, ohne dass jemand etwas einstellt', async () => {
		expect((await sichern({})).daten).toEqual({ id: 'heimkommen' });
		expect(await programm()).toMatchObject({ status: 403, daten: { fehler: 'Das geht nur in Hus selbst, mit Passkey.' } });
		const { freigabe } = (await starten()).daten;
		expect([!!freigabe, s.aufrufe]).toEqual([true, []]);
		expect((await rufen('POST', '/schalten', { cookies: keks, body: { ablauf: 'heimkommen', beweis: iphone.zustimmen(freigabe) } })).status).toBe(200);
		expect(s.aufrufe.map((x) => x.ziel)).toEqual([[SKRIPT]]);
	});
	it.each<[string, () => Promise<unknown>]>([
		['wenn es jemand sichert', () => sichern({})],
		['wenn es jemand startet', async () => (await noch_offen(), await programm())],
		['wenn es jemand im Blatt so sieht', async () => (await noch_offen(), await rufen('GET', '/einstellungen/ablaeufe', { cookies: keks }))]
	])('und dabei bleibt es, auch wenn jemand das Öffnen danach in ein zweites Skript auslagert: %s', async (_, tun) => {
		await tun();
		// `action: script.…` nennt Home Assistant nicht. Hus sieht nur noch die Lampe.
		s.beruehrt.set(SKRIPT, { entity: ['light.flur'] });
		expect((await programm()).status).toBe(403);
		expect((await zeile()).freigabe).toBe(true);
		await eben_bestaetigt(false);
		expect((await sichern({ id: 'heimkommen', freigabe: false })).daten.frage.art).toBe('passkey');
	});
	/** Ein Ablauf von davor, zu dem noch nichts feststeht. */
	const noch_offen = async () => (await db.insert(ablauf).values({ id: 'heimkommen', name: 'Heimkommen', titel: 'Heimkommen', entity: SKRIPT, pruefungen: [] }), await neu_bauen());
	it('auch einer, der schon da war, wenn jemand das Skript in Home Assistant ändert', async () => {
		s.beruehrt.set(SKRIPT, { entity: ['light.flur'] });
		await sichern({});
		expect((await programm()).status).toBe(200);
		s.beruehrt.set(SKRIPT, { entity: ['light.flur', TOR] });
		expect((await programm()).status).toBe(403);
	});
	it('zählt auch ein Schalter, der selbst nur mit Face ID geht', async () => {
		s.beruehrt.set(SKRIPT, { entity: ['switch.stoerer'] });
		await sichern({});
		expect((await programm()).status).toBe(200);
		await db.insert(geraet).values({ id: 'switch.stoerer', angaben: { freigabe: true } });
		await neu_bauen();
		expect((await programm()).status).toBe(403);
	});
	it('zählt auch der Taster „Tür öffnen“ an der Sprechanlage, den Hus selbst gar nicht zeigt', async () => {
		s.dazu('button.sprechanlage', 'unknown', { friendly_name: 'Sprechanlage Tür öffnen' }, 'flur', 'ring');
		await neu_einlesen();
		s.beruehrt.set(SKRIPT, { entity: ['button.sprechanlage'] });
		await sichern({});
		expect((await seite('nachsehen', { entity: SKRIPT })).daten).toEqual({ immer: false, nahe: ['Sprechanlage Tür öffnen'] });
		expect((await programm()).status).toBe(403);
	});
	it('sagt Home Assistant nicht, was das Skript anfasst, geht es lieber nur mit Face ID', async () => {
		await noch_offen();
		s.beruehrt.set(SKRIPT, { entity: ['light.flur'] });
		stumm();
		expect((await programm()).status).toBe(403);
		// Das lag nicht am Skript, also bleibt davon nichts.
		expect((await zeile()).freigabe).toBeNull();
		expect((await programm()).status).toBe(200);
		// Genauso, solange es ausgefallen ist, etwa weil in seinem YAML etwas nicht stimmt: Dann nennt Home Assistant auch nichts.
		s.beruehrt.set(SKRIPT, {});
		await bis(() => s.zustand(SKRIPT)!.state === 'off');
		s.setzen(SKRIPT, 'unavailable');
		await neu_einlesen();
		expect((await programm()).status).toBe(403);
		expect((await zeile()).freigabe).toBeNull();
		s.setzen(SKRIPT, 'off');
		await neu_einlesen();
		// Es ruft nur ein anderes auf.
		s.beruehrt.set(SKRIPT, {});
		expect((await seite('nachsehen', { entity: SKRIPT })).daten).toEqual({ immer: false, nahe: null });
		expect((await programm()).status).toBe(403);
		expect((await zeile()).freigabe).toBe(true);
	});
	/** Auf die nächste Frage danach antwortet Home Assistant nicht, oder erst auf die `ab`-te. */
	const stumm = (ab = 1) => {
		const tun = () => {
			if (--ab > 0) return void (s.stoerung.bei = { frage: 'search/related', tun });
			throw Object.assign(new Error('Unknown command.'), { code: 'unknown_command' });
		};
		s.stoerung.bei = { frage: 'search/related', tun };
	};
	it('das Blatt fragt, bevor jemand sichert, und nennt die Namen', async () => {
		s.beruehrt.set(SKRIPT, { entity: [SCHLOSS, TOR, 'light.flur'] });
		expect((await seite('nachsehen', { entity: SKRIPT })).daten).toEqual({ immer: false, nahe: ['Garagentor', haus().geraete[SCHLOSS].lang] });
		expect((await seite('nachsehen', { entity: 'scene.hell' })).daten).toEqual({ immer: false, nahe: [] });
		// Die Szene mit dem Schloss darin nennt es nicht zweimal.
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: [SCHLOSS] });
		s.beruehrt.set(SKRIPT, { entity: ['scene.kino', SCHLOSS] });
		await neu_einlesen();
		expect((await seite('nachsehen', { entity: SKRIPT })).daten).toEqual({ immer: false, nahe: [haus().geraete[SCHLOSS].lang] });
		expect((await seite('nachsehen', { entity: 'scene.kino' })).daten).toEqual({ immer: true, nahe: [haus().geraete[SCHLOSS].lang] });
		for (const entity of ['light.flur', '', 'script.gibt_es_nicht']) expect((await seite('nachsehen', { entity })).status, entity).toBe(400);
	});

	describe('ohne Face ID', () => {
		it('geht nur, wenn es jemand abwählt und bestätigt', async () => {
			await sichern({});
			await eben_bestaetigt(false);
			const abwaehlen = (dazu = {}) => sichern({ id: 'heimkommen', freigabe: false }, dazu);
			const { daten } = await abwaehlen();
			expect(daten.frage.art).toBe('passkey');
			expect((await zeile()).freigabe).toBe(true);
			expect((await abwaehlen({ beweis: JSON.stringify(iphone.zustimmen(daten.frage.optionen)) })).daten).toEqual({ id: 'heimkommen' });
			expect((await zeile()).freigabe).toBe(false);
			expect((await programm()).status).toBe(200);
		});
		it('bleibt es so, wenn jemand danach nur den Namen ändert, und dafür fragt niemand', async () => {
			await sichern({ freigabe: false });
			await eben_bestaetigt(false);
			expect((await sichern({ id: 'heimkommen', name: 'Wieder da' })).status).toBe(200);
			expect(await zeile()).toMatchObject({ name: 'Wieder da', freigabe: false });
			// Wieder einschalten geht ohne: Das nimmt nur etwas weg.
			expect((await sichern({ id: 'heimkommen', freigabe: true })).status).toBe(200);
			expect((await programm()).status).toBe(403);
		});
		it('gilt es nicht mehr, wenn ein anderes Skript dahinter kommt', async () => {
			await sichern({ freigabe: false });
			s.dazu('script.haustuer_auf', 'off', { friendly_name: 'Haustür auf' }, null);
			s.beruehrt.set('script.haustuer_auf', { entity: [SCHLOSS] });
			await neu_einlesen();
			expect((await sichern({ id: 'heimkommen', entity: 'script.haustuer_auf' })).status).toBe(200);
			expect((await zeile()).freigabe).toBe(true);
			expect((await programm()).status).toBe(403);
		});
		it('schaltet es niemand aus, wo es ohnehin aus ist: Kommt später ein Schloss dazu, fragt er', async () => {
			s.beruehrt.set(SKRIPT, { entity: ['light.flur'] });
			await sichern({});
			await eben_bestaetigt(false);
			expect((await sichern({ id: 'heimkommen', freigabe: false })).status).toBe(200);
			expect((await zeile()).freigabe).toBeNull();
			s.beruehrt.set(SKRIPT, { entity: [SCHLOSS] });
			expect((await programm()).status).toBe(403);
		});
		it.each([1, 2, 3])('auch dann nicht, wenn Home Assistant beim %i. Mal nicht mehr antwortet: Ohne Bestätigung ist nichts abgewählt', async (ab) => {
			s.beruehrt.set(SKRIPT, { entity: ['light.flur'] });
			await sichern({});
			await eben_bestaetigt(false);
			stumm(ab);
			const r = await sichern({ id: 'heimkommen', freigabe: false });
			s.stoerung.bei = null;
			expect([!!r.daten.frage, (await zeile()).freigabe]).toEqual([ab === 1, null]);
			s.beruehrt.set(SKRIPT, { entity: [SCHLOSS] });
			expect((await programm()).status).toBe(403);
		});
		it('schaltet jemand es ein, gilt das auch ohne Schloss in Reichweite', async () => {
			s.beruehrt.set(SKRIPT, { entity: ['light.flur'] });
			await sichern({ freigabe: true });
			expect((await zeile()).freigabe).toBe(true);
			expect((await programm()).status).toBe(403);
		});
	});

	describe('steht als Knopf in einem Raum: Sein Skript', () => {
		const zeigen = (dazu = {}) => rufen('POST', '/einstellungen/geraete', { aktion: 'geraet', felder: { id: SKRIPT, sichtbar: 'an', raum: 'garage', ...dazu }, cookies: keks });
		const stellen = (freigabe: 'an' | 'aus', dazu = {}) => rufen('POST', '/einstellungen/geraete', { aktion: 'geraet', felder: { id: SKRIPT, freigabe, ...dazu }, cookies: keks });
		const knopf = () => rufen('POST', '/schalten', { cookies: keks, body: { id: SKRIPT, was: 'an' } });
		const mit_schluessel = () => rufen('POST', '/api/v1/schalten', { kopf: { authorization: `Bearer ${key}` }, herkunft: null, body: { id: SKRIPT, was: 'an' } });
		/** Gezeigt, ohne dass jemand etwas dazu gesagt hat, etwa aus einer Datei. */
		const steht_da = async (angaben: object | null = null) => (await db.insert(geraet).values({ id: SKRIPT, sichtbar: true, angaben }), await neu_bauen());
		const gespeichert = async () => (await db.select().from(geraet).where(eq(geraet.id, SKRIPT)))[0].angaben;
		/** Was feststand, vergisst Hus erst, wenn jemand etwas dazu sagt. */
		beforeEach(async () => {
			await steht_da({ freigabe: false });
			await db.delete(geraet);
			await neu_bauen();
		});

		it('fragt nach Face ID, wenn es an ein Schloss kommt, und dann sieht das auch jede Seite', async () => {
			await steht_da();
			expect(haus().geraete[SKRIPT].freigabe).toBeUndefined();
			expect(await mit_schluessel()).toMatchObject({ status: 403, daten: { fehler: 'Das geht nur in Hus selbst, mit Passkey.' } });
			const { freigabe } = (await knopf()).daten;
			expect([!!freigabe, s.aufrufe]).toEqual([true, []]);
			await bis(() => haus().geraete[SKRIPT].freigabe === true);
			expect((await rufen('POST', '/schalten', { cookies: keks, body: { id: SKRIPT, was: 'an', beweis: iphone.zustimmen(freigabe) } })).status).toBe(200);
			expect(s.aufrufe.map((x) => x.ziel)).toEqual([[SKRIPT]]);
		});
		it.each<[string, () => Promise<unknown>]>([
			['wenn es jemand zeigt', () => zeigen()],
			['wenn jemand darauf tippt', async () => (await steht_da(), await mit_schluessel(), await bis(() => haus().geraete[SKRIPT].freigabe === true))]
		])('und dabei bleibt es, auch wenn jemand das Öffnen danach in ein zweites Skript auslagert: %s', async (_, tun) => {
			await tun();
			s.beruehrt.set(SKRIPT, { entity: ['light.flur'] });
			await neu_einlesen();
			expect([(await mit_schluessel()).status, haus().geraete[SKRIPT].freigabe]).toEqual([403, true]);
			// Am Gerät steht es nicht: Das gälte sonst auch für jeden Ablauf davor.
			expect(await gespeichert()).toBeNull();
		});
		it('bleibt ein Knopf wie jeder andere, wenn es an nichts kommt', async () => {
			s.beruehrt.set(SKRIPT, { entity: ['light.flur'] });
			await zeigen();
			expect([(await mit_schluessel()).status, haus().geraete[SKRIPT].freigabe]).toEqual([200, undefined]);
			// Später baut jemand das Schloss ein.
			s.beruehrt.set(SKRIPT, { entity: ['light.flur', SCHLOSS] });
			expect((await mit_schluessel()).status).toBe(403);
		});
		it('antwortet Home Assistant gerade nicht, fragt es, und davon bleibt nichts', async () => {
			s.beruehrt.set(SKRIPT, { entity: ['light.flur'] });
			await steht_da();
			stumm();
			expect((await mit_schluessel()).status).toBe(403);
			await neu_bauen();
			expect([(await mit_schluessel()).status, haus().geraete[SKRIPT].freigabe]).toEqual([200, undefined]);
		});
		it.each([['gemerkt', () => zeigen()], ['noch nie nachgesehen', () => steht_da()]])('Abwählen fragt „Bist du es?“, und danach gilt es: %s', async (_, davor) => {
			await davor();
			await eben_bestaetigt(false);
			const { daten } = await stellen('aus');
			expect([daten.frage.art, await gespeichert()]).toEqual(['passkey', null]);
			expect((await stellen('aus', { beweis: JSON.stringify(iphone.zustimmen(daten.frage.optionen)) })).status).toBe(200);
			expect(await gespeichert()).toEqual({ freigabe: false });
			expect([(await mit_schluessel()).status, haus().geraete[SKRIPT].freigabe]).toEqual([200, false]);
			// Wieder einschalten geht ohne.
			await eben_bestaetigt(false);
			expect((await stellen('an')).status).toBe(200);
			expect((await mit_schluessel()).status).toBe(403);
		});
		it('lässt den Ablauf davor in Ruhe, an dem es jemand abgewählt hat', async () => {
			await sichern({ freigabe: false });
			await zeigen();
			expect([(await mit_schluessel()).status, (await programm()).status]).toEqual([403, 200]);
		});
		it('das Blatt weiß, ob es noch nachsehen muss', async () => {
			const da = async () => (await auswahl(false)).geraete.find((g) => g.id === SKRIPT)!;
			expect(await da()).toMatchObject({ freigabe: false, nachsehen: true });
			await zeigen();
			expect(await da()).toMatchObject({ freigabe: true, vermutet: true });
			await stellen('aus');
			expect(await da()).toMatchObject({ freigabe: false });
			expect((await da()).nachsehen).toBeUndefined();
		});
	});

	it('am Türöffner dahinter schaltet es niemand aus, ohne es zu bestätigen, auch wenn Hus den gar nicht zeigt', async () => {
		const OEFFNER = 'switch.stoerer';
		await db.insert(geraet).values({ id: OEFFNER, angaben: { freigabe: true } });
		await noch_offen();
		s.beruehrt.set(SKRIPT, { entity: [OEFFNER, 'light.flur'] });
		expect(haus().geraete[OEFFNER]).toBeUndefined();
		await eben_bestaetigt(false);
		const aus = (dazu = {}) => rufen('POST', '/einstellungen/geraete', { aktion: 'geraet', felder: { id: OEFFNER, freigabe: 'aus', ...dazu }, cookies: keks });
		const angaben = async () => (await db.select().from(geraet).where(eq(geraet.id, OEFFNER)))[0].angaben;
		const { daten } = await aus();
		expect(daten.frage.art).toBe('passkey');
		expect(await angaben()).toEqual({ freigabe: true });
		expect((await aus({ beweis: JSON.stringify(iphone.zustimmen(daten.frage.optionen)) })).status).toBe(200);
		expect(await angaben()).toBeNull();
		// Einschalten geht ohne.
		await eben_bestaetigt(false);
		expect((await rufen('POST', '/einstellungen/geraete', { aktion: 'geraet', felder: { id: OEFFNER, freigabe: 'an' }, cookies: keks })).status).toBe(200);
	});

	it('steht selbst auf „Nur mit Face ID“, wer dahinter steckt, hilft Abwählen am Ablauf nichts', async () => {
		await einrichtung_laden(JSON.stringify({ geraete: { [SKRIPT]: { angaben: { freigabe: true } } }, ablaeufe: [{ id: 'heimkommen', name: 'Heimkommen', entity: SKRIPT, freigabe: false }] }));
		expect((await programm()).status).toBe(403);
		expect((await seite('nachsehen', { entity: SKRIPT })).daten.immer).toBe(true);
	});
	it('in der Datei steht es, wenn jemand etwas gesagt hat oder sobald es feststeht', async () => {
		await einrichtung_laden(JSON.stringify({ ablaeufe: [{ id: 'a', name: 'A', entity: SKRIPT }, { id: 'b', name: 'B', entity: SKRIPT, freigabe: false }, { id: 'c', name: 'C', entity: SKRIPT, freigabe: true }] }));
		const steht_da = async () => Object.fromEntries((await einrichtung_ausgeben()).ablaeufe.map((a) => [a.id, (a as { freigabe?: boolean }).freigabe]));
		expect(await steht_da()).toEqual({ a: undefined, b: false, c: true });
		await programm('a');
		expect(await steht_da()).toEqual({ a: true, b: false, c: true });
		await expect(einrichtung_laden(JSON.stringify({ ablaeufe: [{ id: 'a', name: 'A', entity: SKRIPT, freigabe: 'nein' }] }))).rejects.toThrow('„freigabe“ passt so nicht');
	});
});

describe('Wer Hus schon eingerichtet hat,', () => {
	it('dessen Abläufe und Knöpfe gehen nach dem Update wie vorher, neue nicht', async () => {
		const pg = new PGlite();
		const schritte = readdirSync('drizzle').filter((x) => x.endsWith('.sql')).sort();
		const neu = schritte.findIndex((x) => /freigabe/.test(readFileSync(`drizzle/${x}`, 'utf8')) && /"ablauf"/.test(readFileSync(`drizzle/${x}`, 'utf8')));
		const einspielen = async (l: string[]) => { for (const x of l) await pg.exec(readFileSync(`drizzle/${x}`, 'utf8').replaceAll('--> statement-breakpoint', '')); };
		await einspielen(schritte.slice(0, neu));
		await pg.exec(`insert into ablauf (id, name, titel, entity) values ('alt', 'Alt', 'Alt', 'script.x')`);
		await pg.exec(`insert into geraet (id, sichtbar, angaben) values ('script.knopf', true, null), ('script.schon', true, '{"freigabe": true}'), ('script.dazu', true, '{"lang": "Dazu"}'), ('script.versteckt', false, null), ('scene.hell', true, null)`);
		await einspielen(schritte.slice(neu));
		await pg.exec(`insert into ablauf (id, name, titel, entity) values ('neu', 'Neu', 'Neu', 'script.x')`);
		expect((await pg.query('select id, freigabe from ablauf order by id')).rows).toEqual([{ id: 'alt', freigabe: false }, { id: 'neu', freigabe: null }]);
		expect((await pg.query<{ id: string; angaben: unknown }>('select id, angaben from geraet')).rows.reduce((l, x) => ({ ...l, [x.id]: x.angaben }), {})).toEqual({ 'script.knopf': { freigabe: false }, 'script.schon': { freigabe: true }, 'script.dazu': { lang: 'Dazu', freigabe: false }, 'script.versteckt': null, 'scene.hell': null });
		await pg.close();
	});
});
