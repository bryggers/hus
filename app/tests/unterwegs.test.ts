/** Wer nicht zu Hause ist (lib/unterwegs.ts, lib/server/unterwegs.ts): was der Verlauf hergibt, und was davon an die Wand geht. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { zugang } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { einstellung_setzen } from '#lib/server/einstellung';
import { TAKT } from '#lib/server/ha/leitung';
import { haus, haus_beenden, kraftstoff, neu_bauen, noetig, unterwegs_eingetragen, verbinden } from '#lib/server/haus';
import { person_bild, unterwegs } from '#lib/server/unterwegs';
import { unterwegs_lesbar } from '#lib/server/unterwegsplan';
import { wanddaten } from '#lib/server/wand';
import { aufenthalt, seit_kurz } from '#lib/unterwegs';
import { neben_personen } from '#lib/wand';
import { bis, leeren, person, rufen } from './hilfe';

const JETZT = 1_800_000_000;
/** Zustand und wie viele Minuten er her ist. */
const verlauf = (...l: [string, number][]) => l.map(([s, min]) => ({ s, lu: JETZT - min * 60 }));
const vor = (min: number) => JETZT - min * 60;

describe('Aus dem Verlauf', () => {
	it.each<[string, [string, number][], ReturnType<typeof aufenthalt>]>([
		['zu Hause', [['home', 600]], null],
		['nichts bekannt', [], null],
		['nur Aussetzer', [['unavailable', 600], ['unknown', 5]], null],
		['noch keine drei Minuten weg', [['home', 600], ['not_home', 2]], null],
		['ab drei Minuten, seit dem Aufbruch', [['home', 600], ['not_home', 3]], { wo: null, seit: vor(3) }],
		['in einer Zone, seit der Ankunft', [['home', 600], ['not_home', 60], ['Büro', 40]], { wo: 'Büro', seit: vor(40) }],
		['eben erst angekommen, noch unterwegs', [['home', 600], ['not_home', 60], ['Büro', 1]], { wo: null, seit: vor(60) }],
		['danach wieder unterwegs, seit der Abfahrt dort', [['home', 600], ['Büro', 90], ['not_home', 10]], { wo: null, seit: vor(10) }],
		['eben abgefahren, noch dort', [['home', 600], ['Büro', 90], ['not_home', 1]], { wo: 'Büro', seit: vor(90) }],
		['an einer Zone nur vorbeigefahren', [['home', 600], ['Schule', 60], ['not_home', 59.5]], { wo: null, seit: vor(60) }],
		['unterwegs an mehreren vorbei', [['home', 600], ['not_home', 60], ['Schule', 30], ['not_home', 29.5]], { wo: null, seit: vor(60) }],
		['durch lauter kurze Zonen', [['home', 600], ['Schule', 5], ['not_home', 4], ['Laden', 2], ['not_home', 1]], { wo: null, seit: vor(5) }],
		['lange gefahren, dann durch kurze Zonen', [['home', 600], ['not_home', 30], ['Schule', 5], ['not_home', 3], ['Laden', 1]], { wo: null, seit: vor(30) }],
		['kurz aus der Zone gesprungen', [['home', 600], ['Büro', 90], ['not_home', 30], ['Büro', 29]], { wo: 'Büro', seit: vor(90) }],
		['Home Assistant neu gestartet', [['home', 600], ['Büro', 90], ['unavailable', 20], ['Büro', 19]], { wo: 'Büro', seit: vor(90) }],
		['nach dem Neustart kurz falsch weg', [['home', 600], ['unknown', 3], ['not_home', 2]], null],
		['für einen Augenblick zu Hause gemeldet', [['home', 600], ['not_home', 90], ['home', 40], ['not_home', 39]], { wo: null, seit: vor(90) }],
		['wer heimkommt, ist sofort da', [['home', 600], ['not_home', 90], ['home', 0]], null],
		['länger weg, als der Verlauf reicht', [['not_home', 14_400]], { wo: null, seit: 0 }],
		['so lange schon an einem Ort', [['Ferienhaus', 14_400]], { wo: 'Ferienhaus', seit: 0 }]
	])('%s', (_, l, erwartet) => {
		expect(aufenthalt(verlauf(...l), JETZT)).toEqual(erwartet);
	});
	it.each([
		['2026-12-15T14:00:00+01:00', '2026-12-15T09:25:00+01:00', 'seit 09:25'],
		['2026-12-16T00:30:00+01:00', '2026-12-15T19:05:00+01:00', 'seit 19:05'],
		['2026-12-16T14:00:00+01:00', '2026-12-15T19:05:00+01:00', 'seit gestern'],
		['2026-12-19T08:00:00+01:00', '2026-12-15T19:05:00+01:00', 'seit 4 Tagen']
	])('um %s: seit %s', (jetzt, seit, erwartet) => {
		expect(seit_kurz(Date.parse(seit) / 1000, new Date(jetzt))).toBe(erwartet);
	});
	it('weiß niemand, seit wann, steht nichts da', () => expect(seit_kurz(0, new Date())).toBe(''));
});

describe('Neben den Meldungen', () => {
	const sagt = (text: string) => ({ gross: [{ art: 'offen' as const, symbol: 'fenster-offen' as const, text }], klein: [] });
	it('niemand weg: alles wie sonst', () => expect(neben_personen(0, sagt('x'.repeat(40)))).toEqual({ klein: false, platz: 1 }));
	it('einer: das Bild bleibt groß', () => {
		expect(neben_personen(1, sagt('Alles zu')).klein).toBe(false);
		expect(neben_personen(1, sagt('Fenster Schlafzimmer gekippt')).klein).toBe(false);
	});
	it('mehrere: Bei einer langen Meldung werden die Bilder kleiner, und ihr bleibt mehr', () => {
		const [kurz, lang] = [neben_personen(2, sagt('Alles zu')), neben_personen(2, sagt('Fenster Schlafzimmer gekippt'))];
		expect([kurz.klein, lang.klein]).toEqual([false, true]);
		expect(lang.platz).toBeGreaterThan(kurz.platz);
	});
	it('auch zu viert bleibt Platz', () => expect(neben_personen(4, sagt('Alles zu')).platz).toBeGreaterThan(0.35));
});

describe('Was man einträgt', () => {
	it('Personen, auf Wunsch mit Ausschnitt, Helligkeit und kurzen Namen für Orte', () => {
		const w = { personen: [{ entity: 'person.anna' }, { entity: 'person.ben', ausschnitt: { x: 10, y: 0, breit: 60 }, hell: 1.6 }], orte: { 'Büro am Markt': 'Büro' } };
		expect(unterwegs_lesbar(w)).toEqual(w);
	});
	it.each<[string, unknown]>([
		['niemand', { personen: [] }],
		['etwas anderes', { personen: [{ entity: 'light.sofa' }] }],
		['jemand doppelt', { personen: [{ entity: 'person.anna' }, { entity: 'person.anna' }] }],
		['fünf', { personen: 'abcde'.split('').map((x) => ({ entity: `person.${x}` })) }],
		['Ausschnitt neben dem Bild', { personen: [{ entity: 'person.anna', ausschnitt: { x: 60, y: 0, breit: 60 } }] }],
		['zu hell', { personen: [{ entity: 'person.anna', hell: 9 }] }],
		['Unbekanntes', { personen: [{ entity: 'person.anna', name: 'Anna' }] }],
		['ein leerer Ort', { personen: [{ entity: 'person.anna' }], orte: { Büro: ' ' } }],
		['Text', 'person.anna']
	])('nicht: %s', (_, w) => expect(unterwegs_lesbar(w)).toBeUndefined());
});

describe('Am Haus', () => {
	const sonst = { ...TAKT };
	let s: Spielhaus;
	let wand: Record<string, string>;
	const daten = async () => (await rufen('GET', '/wand/daten', { cookies: wand })).daten.unterwegs;
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		Object.assign(TAKT, { puls: 300 });
		await leeren();
		s = await spielhaus({ tempo: 0.02 });
		const jetzt = Date.now() / 1000;
		s.dazu('person.anna', 'Büro am Markt', { friendly_name: 'Anna', entity_picture: '/api/image/serve/abc/512x512' }, null);
		s.dazu('person.ben', 'not_home', { friendly_name: 'Ben', entity_picture: 'https://example.net/ben.png' }, null);
		s.verlauf.set('person.anna', [{ s: 'home', lu: jetzt - 90_000 }, { s: 'Büro am Markt', lu: jetzt - 3600 }]);
		s.verlauf.set('person.ben', [{ s: 'home', lu: jetzt - 90_000 }, { s: 'not_home', lu: jetzt - 1800 }]);
		wand = { hus_sitzung: (await sitzung_anlegen((await person('Kueche', { rolle: 'anzeige' })).id)).id };
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		Object.assign(TAKT, sonst);
		vi.restoreAllMocks();
	});

	it('ohne Eintrag erfährt die Wand nichts, auch keine Bilder', async () => {
		expect(await daten()).toEqual([]);
		expect((await rufen('GET', '/wand/bild/0', { cookies: wand })).status).toBe(404);
	});
	it('mit Eintrag: Ort, seit wann und Bild, aber kein Name', async () => {
		await einrichtung_laden(JSON.stringify({ einstellungen: { unterwegs: { personen: [{ entity: 'person.anna' }, { entity: 'person.ben', hell: 1.5 }], orte: { 'Büro am Markt': 'Büro' } } } }));
		await bis(() => unterwegs_eingetragen().plan !== null && haus().leitung === 'ja');
		const l = await daten();
		expect(l).toEqual([
			{ nr: 0, wo: 'Büro', seit: expect.any(Number), anfang: 'A', bild: expect.stringMatching(/^[a-z0-9]+$/) },
			// Ein Bild von anderswo holt Hus nicht.
			{ nr: 1, wo: null, seit: expect.any(Number), anfang: 'B', bild: null, hell: 1.5 }
		]);
		expect(Math.round((Date.now() / 1000 - l[0].seit) / 60)).toBe(60);
		expect(JSON.stringify(l)).not.toMatch(/Anna|Ben|person\.|api\/image/);
	});
	it('das Bild kommt über Hus, und nur das der Eingetragenen', async () => {
		const a = await rufen('GET', '/wand/bild/0', { cookies: wand });
		expect([a.status, a.kopf.get('content-type')]).toEqual([200, 'image/png']);
		for (const nr of ['1', '2', 'x', '-1']) expect((await rufen('GET', `/wand/bild/${nr}`, { cookies: wand })).status, nr).toBe(404);
		expect((await rufen('GET', '/wand/bild/0')).status, 'ohne Sitzung').not.toBe(200);
	});
	it('kommt jemand heim, steht er sofort nicht mehr da, auch wenn der Verlauf noch von eben ist', async () => {
		s.setzen('person.anna', 'home');
		await vi.waitFor(async () => expect((await unterwegs()).map((p) => p.nr)).toEqual([1]));
	});
	it('steht in der Datei zum Sichern, und etwas Falsches kommt nicht hinein', async () => {
		expect((await einrichtung_ausgeben()).einstellungen).toMatchObject({ unterwegs: { personen: [{ entity: 'person.anna' }, { entity: 'person.ben' }] } });
		await expect(einrichtung_laden(JSON.stringify({ einstellungen: { unterwegs: { personen: ['person.anna'] } } }))).rejects.toThrow('Unterwegs');
	});
	const eintragen = (personen: string[]) =>
		neu_bauen(() => einstellung_setzen('unterwegs', personen.length ? JSON.stringify({ personen: personen.map((entity) => ({ entity })) }) : null));

	async function bilder_eintragen(personen: string[]) {
		s.dazu('person.ben', 'not_home', { friendly_name: 'Ben', entity_picture: '/api/image/serve/abc/512x512' }, null);
		s.setzen('person.anna', 'Büro am Markt');
		await eintragen(personen);
		await bis(() => unterwegs_eingetragen().von('person.anna')?.state === 'Büro am Markt' &&
			unterwegs_eingetragen().von('person.ben')?.attributes.entity_picture === '/api/image/serve/abc/512x512');
	}

	it('nach dem Tausch gibt die alte Bildadresse auch bei gleichem HA-Bildweg kein anderes Bild frei', async () => {
		await bilder_eintragen(['person.anna', 'person.ben']);
		const alt = (await daten())[0].bild;
		const bild = (v: string) => rufen('GET', `/wand/bild/0?v=${v}`, { cookies: wand });
		const vorher = await bild(alt);
		expect(vorher.status).toBe(200);
		await eintragen(['person.ben', 'person.anna']);
		const abrufe = s.abrufe.length;
		const ueberholt = await bild(alt);
		expect([ueberholt.status, ueberholt.kopf.get('cache-control'), s.abrufe.length]).toEqual([404, 'no-store', abrufe]);
		const neu = (await daten())[0].bild;
		expect(neu).not.toBe(alt);
		const nachher = await bild(neu);
		expect(nachher.status).toBe(200);
		expect(nachher.kopf.get('cache-control')).toBe('no-store');
	});

	it('eine Abwahl widerruft auch einen laufenden Bildabruf und eine laufende Wandabfrage', async () => {
		await bilder_eintragen(['person.ben', 'person.anna']);
		await neu_bauen(() => einstellung_setzen('auto', JSON.stringify({ entity: 'sensor.kombi_tank', name: 'Kombi', symbol: 'zapfsaeule', preis: 'sensor.tankstelle_test' })));
		s.dazu('sensor.tankstelle_test', '1.659', { unit_of_measurement: '€' });
		await bis(() => kraftstoff()?.zustand?.state === '1.659');
		const alt = await wanddaten();
		expect(alt.preis?.wert).toBe(1.659);
		expect(alt.unterwegs[0]?.bild).toBeTruthy();

		const bild_begann = Promise.withResolvers<void>();
		const bild_weiter = Promise.withResolvers<void>();
		const original = globalThis.fetch;
		const bildbremse = vi.spyOn(globalThis, 'fetch').mockImplementation(async (eingabe, optionen) => {
			const antwort = await original(eingabe, optionen);
			if (String(eingabe) === `${s.url}/api/image/serve/abc/512x512`) {
				bild_begann.resolve();
				await bild_weiter.promise;
			}
			return antwort;
		});
		const wand_begann = Promise.withResolvers<void>();
		const wand_weiter = Promise.withResolvers<void>();
		// Nach Ablauf der Caches braucht die Wand neue Statistik und neuen Verlauf.
		vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 660_000 });
		const leitung = noetig();
		const fragen = leitung.frage.bind(leitung);
		const wandbremse = vi.spyOn(leitung, 'frage').mockImplementation((frage, frist) => {
			if (frage.type === 'recorder/statistics_during_period') {
				wand_begann.resolve();
				return wand_weiter.promise.then(() => fragen(frage, frist));
			}
			return fragen(frage, frist);
		});
		try {
			const bild = rufen('GET', `/wand/bild/0?v=${alt.unterwegs[0].bild}`, { cookies: wand });
			const abruf = wanddaten();
			await Promise.all([bild_begann.promise, wand_begann.promise]);
			await neu_bauen(async () => {
				await einstellung_setzen('unterwegs', null);
				await einstellung_setzen('auto', null);
			});
			bild_weiter.resolve();
			wand_weiter.resolve();
			const [bildantwort, wandantwort] = await Promise.all([bild, abruf]);
			expect({ bild: bildantwort.status, preis: wandantwort.preis, unterwegs: wandantwort.unterwegs }).toEqual({ bild: 404, preis: null, unterwegs: [] });
			expect((await rufen('GET', '/wand/bild/0', { cookies: wand })).status).toBe(404);
		} finally {
			bild_weiter.resolve();
			wand_weiter.resolve();
			bildbremse.mockRestore();
			wandbremse.mockRestore();
			vi.useRealTimers();
		}
	});

	it('die Vorschau lädt ein HA-Bild auch ohne Freigabe für die Wand', async () => {
		await eintragen([]);
		const { daten, typ } = await person_bild('person.anna');
		expect(typ).toBe('image/png');
		expect(daten.length).toBeGreaterThan(0);
	});

	it('antwortet der Verlauf nicht, kommt der Rest trotzdem', async () => {
		await eintragen(['person.anna']);
		s.stoerung.stumm = 'history/history_during_period';
		vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_000 });
		try {
			expect(await unterwegs()).toEqual([]);
		} finally {
			vi.useRealTimers();
			s.stoerung.stumm = null;
		}
	});
});
