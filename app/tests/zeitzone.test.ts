/** Nach welcher Uhr Hus geht: `TZ`, sonst die aus Home Assistant, sonst Berlin. Danach richtet sich jede Uhrzeit, jeder Tag und die Nachtruhe. */
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { LEER } from '#lib/haus';
import { stunden, zeichnen } from '#lib/stromgraph';
import type { Kurve } from '#lib/strom';
import { stunden as an_der_wand } from '#lib/wand';
import { abstand_utc, datum, in_ruhe, STANDARDZONE, stunde_jetzt, tag_beginn, tag_schluessel, uhrzeit, zeitpunkt, zeitzone, zone_setzen } from '#lib/zeit';
import { db } from '#lib/server/db';
import { zugang } from '#lib/server/db/schema';
import { fuer_die_wand } from '#lib/server/fuer_die_wand';
import { haus, haus_beenden, neu_einlesen, verbinden } from '#lib/server/haus';
import { load as rahmen } from '../src/routes/+layout.server';
import { variables } from '../src/env';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren } from './hilfe';

afterEach(() => void zone_setzen(STANDARDZONE));
const in_der_zone = <T>(name: string, tun: () => T): T => {
	expect([name, zone_setzen(name) || zeitzone() === name]).toEqual([name, true]);
	return tun();
};
const s = (t: string) => Date.parse(t) / 1000;

describe('Uhrzeiten und Tage', () => {
	const abends = new Date('2027-07-12T20:30:00Z');
	it.each([['Europe/Berlin', '22:30'], ['Europe/London', '21:30'], ['Atlantic/Canary', '21:30'], ['Europe/Helsinki', '23:30'], ['America/Chicago', '15:30'], ['Asia/Kolkata', '02:00']])('in %s ist es dann %s', (zone, uhr) => {
		in_der_zone(zone, () => {
			expect([uhrzeit(abends), stunde_jetzt(abends)]).toEqual([uhr, Number(uhr.slice(0, 2))]);
			expect(zeitpunkt(abends, new Date(abends.getTime() + 60_000))).toBe(uhr);
		});
	});
	it('„heute“, die Nachtruhe und ein Datum richten sich danach', () => {
		const spaet = new Date('2027-07-12T22:30:00Z');
		expect([tag_schluessel(spaet), in_ruhe({ von: 0, bis: 6 }, spaet), datum(spaet, { day: 'numeric', month: 'long' })]).toEqual(['2027-07-13', true, '13.\u00a0Juli']);
		in_der_zone('Europe/Lisbon', () => expect([tag_schluessel(spaet), in_ruhe({ von: 0, bis: 6 }, spaet), datum(spaet, { day: 'numeric', month: 'long' })]).toEqual(['2027-07-12', false, '12.\u00a0Juli']));
	});
	it('kennt dieses Gerät eine Zone nicht, bleibt es bei der bisherigen', () => {
		zone_setzen('Europe/Lisbon');
		for (const unsinn of ['Europa/Berlin', 'CET-1CEST', '', null, undefined]) expect([zone_setzen(unsinn), zeitzone()], String(unsinn)).toEqual([false, 'Europe/Lisbon']);
	});
	it.each([
		['Europe/Berlin', '2027-03-28', '2027-03-28T00:00:00+01:00'],
		['Europe/Berlin', '2027-10-31', '2027-10-31T00:00:00+02:00'],
		['Europe/Lisbon', '2027-07-12', '2027-07-12T00:00:00+01:00'],
		['America/Chicago', '2027-03-14', '2027-03-14T00:00:00-06:00'],
		['America/Chicago', '2027-03-15', '2027-03-15T00:00:00-05:00'],
		// Mittags in UTC gilt dort schon die neue Zeit.
		['Pacific/Auckland', '2027-09-26', '2027-09-26T00:00:00+12:00'],
		['Pacific/Auckland', '2027-04-04', '2027-04-04T00:00:00+13:00'],
		// In Chile wird um Mitternacht umgestellt: Diesen Tag beginnt es um eins, im Herbst gibt es die Stunde davor zweimal.
		['America/Santiago', '2027-09-05', '2027-09-05T01:00:00-03:00'],
		['America/Santiago', '2027-04-04', '2027-04-04T00:00:00-04:00'],
		['Asia/Kolkata', '2027-01-01', '2027-01-01T00:00:00+05:30']
	])('in %s beginnt der %s um %s', (zone, tag, um) => {
		in_der_zone(zone, () => expect(tag_beginn(tag)).toBe(s(um)));
	});
	it('kein Baustein formatiert an lib/zeit.ts vorbei: In Berlin ginge es gut und fiele nie auf', () => {
		const ohne_zone = /(DateTimeFormat\((?!.*timeZone)|timeZone: '(?!UTC')|toLocale(Time|Date)String|\.get(Hours|Date|Day|Month)\(\)|\.setHours\()/;
		// Auch die Werkzeuge laufen im Container. Das Spielhaus nicht, das ist Home Assistant und steht in Berlin.
		const dateien = ['src', 'werkzeuge'].flatMap((o) => readdirSync(o, { recursive: true, encoding: 'utf8' }).map((d) => `${o}/${d}`)).filter((d) => /\.(ts|svelte)$/.test(d) && d !== 'src/lib/zeit.ts' && !d.startsWith('werkzeuge/spiel'));
		expect(dateien.length).toBeGreaterThan(100);
		expect(dateien.flatMap((d) => readFileSync(d, 'utf8').split('\n').flatMap((z) => (ohne_zone.test(z) ? [`${d}: ${z.trim()}`] : [])))).toEqual([]);
	});
	it('auch eine halbe Stunde Abstand zählt', () => {
		in_der_zone('Asia/Kolkata', () => expect(abstand_utc(s('2027-01-01T00:00:00Z'))).toBe(19_800));
		in_der_zone('UTC', () => expect(abstand_utc(s('2027-01-01T00:00:00Z'))).toBe(0));
	});
});

describe('Kurven', () => {
	const start = s('2027-07-12T05:10:00Z');
	const k: Kurve = { bereich: '12h', start, schritt: 30, n: 1440, min: Array(1440).fill(500), max: Array(1440).fill(500), sonne: Array(1440).fill(null), spuren: [], spur_schritt: 60, summen: { sonne: 0, bezug: 0, einspeisung: 0 } };
	it('die Striche liegen auf vollen Stunden vor Ort, auch bei halben Abständen', () => {
		in_der_zone('Europe/Helsinki', () => expect(zeichnen(k, 361, 280).senkrecht.map((x) => x.text)).toEqual(['09:00', '12:00', '15:00', '18:00']));
		in_der_zone('Asia/Kolkata', () => expect(zeichnen(k, 361, 280).senkrecht.map((x) => x.text)).toEqual(['12:00', '15:00', '18:00', '21:00']));
		in_der_zone('Europe/Lisbon', () => expect(stunden(k)[1].ab).toBe('07:00'));
	});
	it('an der Wand auch', () => {
		const l = in_der_zone('Asia/Kolkata', () => an_der_wand(start));
		expect(l.map((x) => [x.h, uhrzeit(new Date(x.t * 1000))])).toEqual([[12, '12:00'], [15, '15:00'], [18, '18:00'], [21, '21:00']]);
	});
});

describe('Woher sie kommt', () => {
	let spiel: Spielhaus;
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		await leeren();
		spiel = await spielhaus();
		await db.insert(zugang).values({ dienst: 'home_assistant', url: spiel.url, schluessel: TOKEN });
	});
	afterAll(async () => {
		haus_beenden();
		await spiel.schliessen();
		vi.restoreAllMocks();
	});
	const unangemeldet = async () => (await rahmen({ locals: { ingressPfad: '' }, depends: () => {}, cookies: { get: () => undefined }, request: new Request('https://hus.test') } as never)) as { haus: { zeitzone?: string } };

	it('aus Home Assistant, sobald es da ist, und die Seiten bekommen sie mit, auch vor der Anmeldung und an der Wand', async () => {
		expect([haus().zeitzone, (await unangemeldet()).haus.zeitzone]).toEqual(['Europe/Berlin', 'Europe/Berlin']);
		spiel.stoerung.zeitzone = 'Europe/Lisbon';
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		expect([haus().zeitzone, fuer_die_wand(haus()).zeitzone, (await unangemeldet()).haus.zeitzone]).toEqual(['Europe/Lisbon', 'Europe/Lisbon', 'Europe/Lisbon']);
		expect(LEER, 'was die Seite ohne Server weiß, stellt keine Uhr').not.toHaveProperty('zeitzone');
	});
	it('ändert sie dort jemand, gilt sie nach dem nächsten Einlesen. Unsinn ändert nichts', async () => {
		spiel.stoerung.zeitzone = 'Europe/Helsinki';
		await neu_einlesen();
		expect(haus().zeitzone).toBe('Europe/Helsinki');
		spiel.stoerung.zeitzone = 'Mittelerde/Auenland';
		await neu_einlesen();
		expect(haus().zeitzone).toBe('Europe/Helsinki');
	});
	it('`TZ` geht vor', async () => {
		vi.resetModules();
		vi.doMock('./umgebung', async (echt) => ({ ...((await echt()) as object), TZ: 'Europe/London' }));
		const [{ zone_aus_home_assistant }, zeit] = [await import('#lib/server/zeitzone'), await import('#lib/zeit')];
		zone_aus_home_assistant('Europe/Lisbon');
		expect(zeit.zeitzone()).toBe('Europe/London');
		vi.doUnmock('./umgebung');
		vi.resetModules();
	});
	it('eine falsche `TZ` fällt beim Start auf, eine leere heißt: die aus Home Assistant', () => {
		const lesen = (w?: string) => variables.TZ.schema!['~standard'].validate(w);
		expect(['Europe/Zurich', ' ', undefined].map(lesen)).toEqual([{ value: 'Europe/Zurich' }, { value: undefined }, { value: undefined }]);
		expect(lesen('Europa/Berlin')).toEqual({ issues: [{ message: 'TZ kennt die Zeitzone "Europa/Berlin" nicht. Beispiel: Europe/Berlin.' }] });
	});
	it('das Abbild und die Compose-Datei nennen keine: Sonst käme die aus Home Assistant nie zum Zug', () => {
		expect(readFileSync('Dockerfile', 'utf8')).not.toMatch(/^\s*(ENV )?TZ=/m);
		expect(readFileSync('../docker/docker-compose.yml', 'utf8').split('\n  db:')[0]).toMatch(/^\s+TZ: \$\{TZ:-\}$/m);
	});
});
