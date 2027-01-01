/**
 * Ein Bildschirm ohne eigene Auswahl behält den klassischen Monitor, bekommt vom Haus nur, was darauf steht,
 * schaltet nichts und meldet sich allein wieder an. Die Wege kommen aus den Dateien: Kommt einer dazu, ist er für ihn zu, bis ihn
 * jemand öffnet. Für einzeln freigegebene Geräte siehe anzeigen.test.ts.
 */
import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import einrichtung from '../werkzeuge/spielhaus.json';
import type { Haus } from '#lib/haus';
import { konfig_aus_zeile, konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { schluessel_anlegen, schluessel_aufloesen } from '#lib/server/api_schluessel';
import { sitzung_anlegen, ueber_den_flow } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { benutzer, einladung, geraet, passkey, raum, zugang, type AnmeldungZeile } from '#lib/server/db/schema';
import { einladung_anlegen } from '#lib/server/einladung';
import { einstellung_setzen } from '#lib/server/einstellung';
import { fuer_die_wand } from '#lib/server/fuer_die_wand';
import { TAKT } from '#lib/server/ha/leitung';
import { haus, haus_beenden, kalender_holen, neu_einlesen, verbinden, wetter_holen } from '#lib/server/haus';
import { ereignisstrom, melden } from '#lib/server/live';
import { rolle_setzen } from '#lib/server/personen';
import { planen } from '#lib/server/plan';
import type { Wanddaten } from '#lib/wand';
import { load as ganz_oben } from '../src/routes/+layout.server';
import { anbieter } from './anbieter';
import { gestellte_zeit } from './gestellte_zeit';
import { bald, bis, leeren, mithoeren, person, rufen, r } from './hilfe';

const env = vi.hoisted(() => ({ flow: undefined as string | undefined }));
vi.mock('./umgebung', async (echt) => Object.defineProperty({ ...((await echt()) as object) }, 'OIDC_ANZEIGE_FLOW', { get: () => env.flow, enumerable: true }));

const still = () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
};

describe('Am Haus', () => {
	const sonst = { ...TAKT };
	let s: Spielhaus;
	const kekse: Record<string, Record<string, string>> = {};
	let anna: string;
	const holen = (weg: string, wer = 'wand', o: Parameters<typeof rufen>[2] = {}) => rufen('GET', weg, { cookies: kekse[wer], ...o });

	gestellte_zeit();
	beforeAll(async () => {
		still();
		konfig_setzen(konfig_bilden({}));
		Object.assign(TAKT, { puls: 300 });
		await leeren();
		s = await spielhaus({ tempo: 0.02, zeit: 'abend', maeher: 'maeht', wetter: true });
		s.termine['calendar.muell'] = [{ start: '2026-12-17', summary: 'Grün&shy;schnitt' }, { start: '2027-01-11T06:30:00+01:00', summary: 'Alt\u00adpapier' }];
		const a = await person('Anna');
		anna = a.id;
		kekse.anna = { hus_sitzung: (await sitzung_anlegen(anna)).id };
		kekse.wand = { hus_sitzung: (await sitzung_anlegen((await person('Kueche', { rolle: 'anzeige' })).id)).id };
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		for (const [id, w] of Object.entries(einrichtung.raeume)) await db.insert(raum).values({ id, ...w });
		for (const [id, w] of Object.entries(einrichtung.geraete)) await db.insert(geraet).values({ id, ...w } as typeof geraet.$inferInsert);
		await einstellung_setzen('grundriss', JSON.stringify(einrichtung.einstellungen.grundriss));
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		await Promise.all([kalender_holen(), wetter_holen()]);
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		Object.assign(TAKT, sonst);
		konfig_setzen(undefined);
		vi.restoreAllMocks();
	});

	describe('Wege', () => {
		const weg = (datei: string) => datei.replace('../src/routes', '').replace(/\/\+(page|server)(\.server)?\.(svelte|ts)$/, '') || '/';
		const seiten = Object.keys(import.meta.glob('../src/routes/**/+page.svelte')).map(weg);
		const wege = Object.entries(import.meta.glob<Record<string, unknown>>('../src/routes/**/+server.ts')).map(([datei, laden]) => ({ weg: weg(datei), laden }));
		/** Wohin auch kommt, wer gar nicht angemeldet ist. */
		const OFFEN = /^\/(anmelden|abmelden|abgemeldet|einrichten|einladung|passwort|gesundheit|manifest\.webmanifest)(\/|$)/;
		const NUR_MIT_SCHLUESSEL = /^\/(api|metrics)(\/|$)/;
		const adresse = (w: string) => w.replace(/\[[^\]]+\]/g, 'x');

		it.each(seiten.filter((w) => !OFFEN.test(w)))('%s', async (w) => {
			for (const daten of [undefined, 'alle', 'rahmen', 'seite'] as const) {
				const a = await holen(adresse(w), 'wand', { daten });
				if (w === '/wand') expect(a.status).toBe(200);
				else expect([a.status, a.kopf.get('location'), a.daten], daten).toEqual([303, '/wand', null]);
			}
		});
		it('und alles, was kein Bild und keine Seite ist', async () => {
			const erlaubt: string[] = [];
			for (const { weg: w, laden } of wege.filter((x) => !OFFEN.test(x.weg))) {
				for (const art of Object.keys(await laden()).filter((x) => /^[A-Z]+$/.test(x))) {
					const a = await rufen(art, adresse(w), { cookies: kekse.wand, ...(art === 'GET' ? {} : { body: { id: 'light.sofa', was: 'an' } }) });
					// Ein Bild gibt es nur von Eingetragenen, hier von niemandem (unterwegs.test.ts).
					if (a.status === 200 || (w === '/wand/bild/[nr]' && a.status === 404)) erlaubt.push(`${art} ${w}`);
					// Der offene Anfang der Kopplung kennt keine Schaltbefehle. Eine Freigabe erfordert die Seite für Erwachsene.
					else if (w === '/api/v1/home-assistant') expect(a.status, w).toBe(400);
					else if (NUR_MIT_SCHLUESSEL.test(w)) expect(a.status, w).toBe(401);
					else if (art === 'GET' && a.status === 303) expect(a.kopf.get('location'), w).toBe('/wand');
					else expect(a.status, `${art} ${w}`).toBe(403);
					if (w === '/live') await a.antwort.body?.cancel();
				}
			}
			expect(erlaubt.sort()).toEqual(['GET /live', 'GET /wand/bild/[nr]', 'GET /wand/daten']);
		});
		it('abschicken lässt sich nichts, auch nicht an der eigenen Ansicht', async () => {
			for (const [w, aktion] of [['/einstellungen', 'person_einladen'], ['/einstellungen/anmeldung', 'passwort'], ['/wand', 'default']]) expect((await rufen('POST', w, { cookies: kekse.wand, aktion })).status, w).toBe(403);
		});
		it('ohne Sitzung führt die Seite zur Anmeldung und zurück, ihre Daten antworten 401', async () => {
			expect((await rufen('GET', '/wand')).kopf.get('location')).toBe('/anmelden?weiter=%2Fwand');
			expect((await rufen('GET', '/wand/daten')).status).toBe(401);
		});
		it('Erwachsene sehen sie auch, etwa um sie anzusehen', async () => {
			expect((await holen('/wand', 'anna')).status).toBe(200);
		});
	});

	describe('Was hinausgeht', () => {
		/** Nichts davon hängt an der Wand. */
		const GEHEIM = ['Anna', 'Ben', 'person.', 'camera.', 'lock.', 'climate.', 'calendar.', 'scene.', 'script.', 'switch.', 'remote.', 'lawn_mower.', 'weather.', 'Netflix', 'Tatortreiniger', 'Der erste Kaffee', 'Küstenradio', 'Sund & Meer', 'Rasmus', 'garten', 'Kameras', 'http://', TOKEN];
		const nichts_geheimes = (x: unknown, wo: string) => {
			const text = JSON.stringify(x);
			// Die Stelle, nicht alles: Ein ganzes Haus liest niemand nach.
			for (const g of GEHEIM) expect(text.includes(g) ? text.slice(Math.max(0, text.indexOf(g) - 60), text.indexOf(g) + 60) : '', `${wo}: ${g}`).toBe('');
		};
		const rahmen = async (wer: string) => (await ganz_oben({ locals: { benutzer: (await db.select().from(benutzer).where(eq(benutzer.anzeigename, wer)))[0], ingressPfad: '' }, depends: () => {}, cookies: { get: () => undefined }, request: new Request('https://hus.test') } as never)) as { haus: Haus; benutzer: object; gesichter: object };

		it('Gegenprobe: Im ganzen Haus steht das alles', async () => {
			const text = JSON.stringify((await rahmen('Anna')).haus);
			expect(['person.', 'camera.', 'lock.', 'climate.', 'calendar.', 'scene.', 'Netflix', 'Rasmus', 'garten'].filter((g) => !text.includes(g))).toEqual([]);
		});
		it('mit der Seite', async () => {
			const r = await rahmen('Kueche');
			nichts_geheimes(r.haus, 'Haus');
			expect(r.gesichter).toEqual({});
			expect(r.benutzer).toEqual({ bild: null, id: expect.any(String), anzeigename: 'Kueche', benutzername: 'kueche', rolle: 'anzeige' });
			nichts_geheimes((await holen('/wand')).daten, 'Seite');
		});
		it('was darauf steht, ist da: Etagen, Lampen, Fenster, das Tor, Maschinen, Strom', async () => {
			const h = (await rahmen('Kueche')).haus;
			expect(h.etagen.map((e) => e.id).sort()).toEqual(['eg', 'og']);
			expect(new Set(Object.values(h.geraete).map((g) => g.art))).toEqual(new Set(['licht', 'rollladen', 'tv', 'homepod', 'oeffnung', 'tor', 'maschine', 'person']));
			expect(h.leistung).toMatchObject({ haus: null });
			expect(h.leistung!.netz).toEqual(expect.any(Number));
			expect(h.leuchten.length).toBeGreaterThan(5);
			expect(h.raeume.every((r) => r.temperatur === null && r.feuchte === null)).toBe(true);
		});
		it('von den Maschinen nur die, die man dort sieht', () => {
			const m = (id: string, symbol: string) => ({ [id]: { id, art: 'maschine' as const, name: id, lang: id, raum: 'bad', symbol, rang: 0, weg: false, seit: 0, an: true } });
			const h: Haus = { ...haus(), geraete: { ...m('binary_sensor.trockner', 'trockner'), ...m('binary_sensor.speicher', 'warmwasser'), ...m('switch.heizung_bad', 'heizung') } };
			expect(Object.keys(fuer_die_wand(h).geraete).sort()).toEqual(['binary_sensor.speicher', 'binary_sensor.trockner']);
			// Steht sie, wo der Plan nicht hinreicht, bleibt nur, was in der Zeile steht: Der Trockner läuft auch in der Garage.
			for (const g of Object.values(h.geraete)) g.raum = 'garten';
			expect(Object.keys(fuer_die_wand(h).geraete)).toEqual(['binary_sensor.trockner']);
		});
		it('dass jemand da ist, aber nicht wer', async () => {
			const da = Object.values((await rahmen('Kueche')).haus.geraete).filter((g) => g.art === 'person');
			expect(da).toEqual([expect.objectContaining({ id: 'jemand', name: '', lang: '', da: true })]);
		});
		it('der Plan zeigt nur die Etagen, ohne Kameras, Mäher und den Bildschirm selbst', () => {
			const feld: [number, number, number, number][] = [[0, 0, 4, 4]];
			const h: Haus = {
				...haus(),
				etagen: [{ id: 'eg', name: 'Unten', art: 'haus', rang: 0 }, { id: 'og2', name: 'Oben', art: 'dach', rang: 2 }, { id: 'hof', name: 'Draußen', art: 'draussen', rang: 9 }],
				raeume: [...haus().raeume, r('oben', { etage: 'og2' })],
				grundriss: { wand: 0.4, himmel: { norden: 12, wetter: 'weather.zuhause', solar: { kwp: 6, neigung: 30, nach: 'w' } }, etagen: { eg: { raeume: { flur: { feld } }, kameras: [{ id: 'camera.x', ort: [1, 1], blick: 0 }], bildschirme: [{ id: 'switch.monitor', ort: [1, 0], breite: 0.6, nach: 's' }] }, dach: { raeume: { oben: { feld } } }, draussen: { raeume: { garten: { feld, boden: true } }, maeher: [{ id: 'lawn_mower.x', ort: [0, 0] }] } } }
			};
			expect(fuer_die_wand(h).grundriss).toEqual({ wand: 0.4, himmel: { norden: 12 }, etagen: { eg: { raeume: { flur: { feld } } }, og2: { raeume: { oben: { feld } } } } });
			expect(fuer_die_wand({ ...h, grundriss: null }).grundriss).toBeNull();
		});
		it('auch danach kommt über die Leitung nur, was die Wand etwas angeht', async () => {
			const a = await holen('/live');
			const { von, schliessen } = mithoeren(a.antwort);
			await bis(() => von('haus').length === 1);
			nichts_geheimes(von('haus'), 'Leitung');
			s.zaehler_anhalten();
			await new Promise((f) => setTimeout(f, 60));
			const vorher = von('aenderung').length;
			// Nichts davon sieht man an der Wand.
			for (const [id, state] of [['lock.garagentuer', 'locked'], ['camera.garten', 'recording'], ['climate.bad', 'off'], ['person.ben', 'not_home']] as const) s.setzen(id, state);
			s.setzen('light.sofa', 'on', { brightness: 77 });
			await bis(() => von('aenderung').some((x) => x.geraete?.some((g: { id: string }) => g.id === 'light.sofa')));
			const neu = von('aenderung').slice(vorher);
			nichts_geheimes(neu, 'Änderungen');
			expect(neu.flatMap((x) => (x.geraete ?? []).map((g: { id: string }) => g.id)).filter((id) => !['light.sofa', 'jemand'].includes(id))).toEqual([]);
			await schliessen();
			s.zaehler_weiter();
		});
		it('Müll, Wetter, Raumklima und die Kurve ohne die Geräte', async () => {
			const d = (await holen('/wand/daten')).daten as Wanddaten;
			expect(d.abfuhren).toEqual([{ tag: '2026-12-17', was: 'Grünschnitt' }, { tag: '2027-01-11', was: 'Altpapier' }]);
			expect(d.wetter).toMatchObject({ zustand: 'cloudy', temperatur: 7.4 });
			expect(d.wetter!.tage).toHaveLength(6);
			expect(d.wetter!.tage[0]).toEqual({ tag: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), von: 3.6, bis: 8.2 });
			expect(d.grad.drinnen).toBe(22.3);
			expect(d.feuchte).toBe(41);
			expect(Object.keys(d.kurve!).sort()).toEqual(['max', 'min', 'n', 'schritt', 'sonne', 'start']);
			nichts_geheimes(d, 'Daten');
		});
		it('fällt der Fühler aus, kommt kein Ersatzwert aus einem anderen Zimmer', async () => {
			s.setzen('sensor.wohnzimmer_feuchte', 'unavailable');
			try {
				await bald(async () => expect((await holen('/wand/daten')).daten.feuchte).toBeNull());
			} finally {
				s.setzen('sensor.wohnzimmer_feuchte', '41');
			}
			await bald(async () => expect((await holen('/wand/daten')).daten.feuchte).toBe(41));
		});
		it('ein Termin mit Uhrzeit zählt zu dem Tag, den man hier hat, auch wenn er in einer anderen Zeitzone steht', async () => {
			const vorher = s.termine['calendar.muell'];
			s.termine['calendar.muell'] = [{ start: '2027-03-29T22:30:00+00:00', summary: 'Papier' }, { start: '2027-03-31T06:00:00+02:00', summary: 'Bio' }];
			await kalender_holen();
			expect((await holen('/wand/daten')).daten.abfuhren.map((x: { tag: string }) => x.tag)).toEqual(['2027-03-30', '2027-03-31']);
			s.termine['calendar.muell'] = vorher;
			await kalender_holen();
		});
		it('ein Termin ohne lesbares Datum fällt einzeln weg und nimmt nicht die ganze Ansicht mit', async () => {
			const vorher = s.termine['calendar.muell'];
			s.termine['calendar.muell'] = [{ start: '2026-12-25T25:30:00Z', summary: 'Kaputt' }, { start: '2026/12/29', summary: 'Anders geschrieben' }, { start: '2027-03-31', summary: 'Bio' }, { summary: 'Ohne' } as never];
			await kalender_holen();
			const a = await holen('/wand/daten');
			expect([a.status, a.daten.abfuhren]).toEqual([200, [{ tag: '2027-03-31', was: 'Bio' }]]);
			s.termine['calendar.muell'] = vorher;
			await kalender_holen();
		});
		it('sechs Wochen reicht nur der Müll voraus, und nur hier', async () => {
			const in_tagen = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
			s.dazu('calendar.termine', 'off', { friendly_name: 'Termine' }, null);
			await db.insert(geraet).values({ id: 'calendar.termine', sichtbar: true, symbol: 'kalender' });
			const vorher = s.termine['calendar.muell'];
			s.termine['calendar.muell'] = [{ start: in_tagen(30), summary: 'Papier' }];
			await neu_einlesen();
			s.aufrufe.length = 0;
			await kalender_holen();
			expect(Object.fromEntries(s.aufrufe.filter((a) => a.domain === 'calendar').map((a) => [a.ziel[0], (a.daten.duration as { days: number }).days]))).toEqual({ 'calendar.muell': 42, 'calendar.termine': 21 });
			expect((await holen('/wand/daten')).daten.abfuhren).toEqual([{ tag: in_tagen(30), was: 'Papier' }]);
			expect(haus().geraete['calendar.muell'].text, 'auf „Jetzt“ stand das bisher auch nicht').toBeUndefined();
			s.termine['calendar.muell'] = vorher;
			await kalender_holen();
		});
		it('meldet sich das Wetter nicht, steht nichts Altes da, und gibt es keins, fehlt es', async () => {
			s.setzen('weather.forecast_home', 'unavailable', { temperature: 7.4 });
			await bald(async () => expect((await holen('/wand/daten')).daten.wetter).toMatchObject({ zustand: null, temperatur: null }));
			s.setzen('weather.forecast_home', 'cloudy', { temperature: 7.4 });
		});
	});

	it('Wird jemand zum Bildschirm, gelten seine Schlüssel, Einladungen und Passkeys nicht mehr, und offene Leitungen enden', async () => {
		const ben = await person('Ben');
		const sitzung = { hus_sitzung: (await sitzung_anlegen(ben.id)).id };
		const { klartext } = await schluessel_anlegen({ name: 'Ben', bereich: 'haushalt', von: ben.id });
		await einladung_anlegen(ben.id, 'alles');
		await db.insert(passkey).values({ id: 'ben', benutzerId: ben.id, oeffentlich: new Uint8Array([1]), name: 'iPhone' });
		const offen = mithoeren((await rufen('GET', '/live', { cookies: sitzung })).antwort);
		await bis(() => offen.von('haus').length === 1);
		await rolle_setzen(ben.id, 'anzeige', anna);
		await bis(() => offen.stand.zu);
		expect(await schluessel_aufloesen(klartext)).toBeNull();
		expect([await db.$count(einladung, eq(einladung.angelegtVon, ben.id)), await db.$count(passkey, eq(passkey.benutzerId, ben.id))]).toEqual([0, 0]);
		expect((await rufen('GET', '/jetzt', { cookies: sitzung })).kopf.get('location')).toBe('/wand');
	});
	it('schalten kann er auch dann nichts, wenn ihn jemand am Weg vorbei fragen ließe', () => {
		for (const a of [{ id: 'light.sofa', was: 'an' }, { id: 'haus', was: 'licht_aus' }, { id: 'raum:kueche', was: 'licht_aus' }, { id: 'cover.garagentor', was: 'zu' }] as const) expect(() => planen(haus(), 'anzeige', a)).toThrow('Ein Bildschirm schaltet nichts.');
	});

	describe('Geht beim Laden etwas schief,', () => {
		afterEach(() => void vi.restoreAllMocks());
		it('kommt die Ansicht von selbst wieder, auch auf dem Weg über die Anmeldung. Andere Seiten bleiben, wie sie sind', async () => {
			still();
			vi.spyOn(db, 'select').mockImplementation(() => {
				throw new Error('Die Datenbank fährt noch hoch.');
			});
			for (const [w, cookies] of [['/wand', kekse.wand], ['/anmelden?weiter=%2Fwand', {}]] as const) {
				const a = await rufen('GET', w, { cookies });
				// Ohne das Zeichen hielte der Service Worker sie für die Seite eines Proxys und zeigte „Keine Verbindung“, und die lädt nicht von selbst neu.
				expect([a.status, a.kopf.get('refresh'), a.kopf.get('x-sveltekit-page')], w).toEqual([503, '30;url=/wand', 'true']);
			}
			await expect(rufen('GET', '/jetzt', { cookies: kekse.anna })).rejects.toThrow('fährt noch hoch');
			await expect(rufen('GET', '/anmelden')).rejects.toThrow('fährt noch hoch');
		});
	});
});

describe('Der Strom für offene Seiten', () => {
	const HAUS = { ganz: true };
	gestellte_zeit();
	beforeEach(still);
	afterEach(() => void vi.restoreAllMocks());
	const oeffnen = (o: Parameters<typeof ereignisstrom>[4]) => mithoeren(ereignisstrom(new AbortController().signal, { sitzung: null, person: 'x' }, async () => true, () => HAUS, o));
	it('scheitert eine Änderung, endet er ganz: Pulste er weiter, hielte die Seite ein altes Haus für das von jetzt', async () => {
		let kaputt = true;
		const a = oeffnen({
			nur: (x) => {
				if (kaputt) throw new Error('Damit hat niemand gerechnet.');
				return x;
			}
		});
		await bis(() => a.von('haus').length === 1);
		melden({ art: 'aenderung', daten: { leitung: 'ja' } });
		await bis(() => a.stand.zu);
		// Die anderen merken davon nichts, und wer sich neu verbindet, bekommt das ganze Haus.
		kaputt = false;
		const b = oeffnen({});
		melden({ art: 'aenderung', daten: { leitung: 'getrennt' } });
		await bis(() => b.von('aenderung').length === 1 && b.von('haus').length === 1);
		await b.schliessen();
	});
	it('an der Wand kommt alle Viertelstunde das ganze Haus noch einmal, sonst nie', async () => {
		const [wand, mensch] = [oeffnen({ ganz_ms: 15 * 60_000 }), oeffnen({})];
		await bis(() => wand.von('haus').length === 1 && mensch.von('haus').length === 1);
		await new Promise((f) => setTimeout(f, 14 * 60_000));
		expect(wand.von('haus')).toHaveLength(1);
		await new Promise((f) => setTimeout(f, 2 * 60_000));
		expect(wand.von('haus')).toHaveLength(2);
		expect(mensch.von('haus')).toHaveLength(1);
		expect(mensch.von('puls').length).toBeGreaterThan(40);
		await Promise.all([wand.schliessen(), mensch.schliessen()]);
	});
});

describe('Die Anmeldung des Bildschirms', () => {
	const DASH = { sub: 'sub-dash', preferred_username: 'dash', name: 'Küche', groups: ['anzeigen'] };
	let sso: Awaited<ReturnType<typeof anbieter>>;
	const stellen = (mehr: Record<string, unknown> = {}) => konfig_setzen(konfig_bilden({ OIDC_ISSUER: sso.issuer, OIDC_CLIENT_ID: 'hus', OIDC_CLIENT_SECRET: 'geheim', OIDC_ANMELDUNG: 'alle', OIDC_GRUPPEN_ANZEIGE: ['anzeigen'], OIDC_GRUPPEN_KIND: ['kinder'], ...mehr }));
	/** Geht jedem Verweis nach, wie der Browser an der Wand, bis nichts mehr weiterführt. */
	async function gehen(weg: string, cookies: Record<string, string> = {}) {
		const wege = [weg];
		for (;;) {
			const a = await rufen('GET', wege.at(-1)!, { cookies });
			cookies = Object.fromEntries(a.cookies);
			let ziel = a.kopf.get('location');
			if (!ziel) return { wege, status: a.status, daten: a.daten, cookies };
			if (/^https?:/.test(ziel)) {
				wege.push(ziel);
				const u = new URL(ziel);
				// So macht es der Weg für Geräte ohne Tastatur: anmelden und nach `next` weiter, beim selben Anbieter.
				if (u.pathname.startsWith('/if/flow/')) ziel = new URL(u.searchParams.get('next')!, sso.wurzel).href;
				ziel = sso.zustimmen(ziel);
			}
			wege.push(ziel);
		}
	}
	const rolle = async () => (await db.select().from(benutzer).where(eq(benutzer.oidcSub, 'sub-dash')))[0]?.rolle ?? null;

	beforeEach(async () => {
		still();
		await leeren();
		sso = await anbieter(DASH, { pfad: '/application/o/hus/' });
		env.flow = `${sso.wurzel}/if/flow/bildschirm/`;
		stellen();
		await person('Anna');
	});
	afterEach(async () => {
		await sso.zu();
		env.flow = undefined;
		konfig_setzen(undefined);
		vi.restoreAllMocks();
	});

	it('geht ohne einen einzigen Tipp: /wand öffnen genügt', async () => {
		const { wege, status, cookies } = await gehen('/wand');
		expect(status).toBe(200);
		expect(wege.map((w) => w.split('?')[0])).toEqual(['/wand', '/anmelden', '/anmelden/oidc', env.flow, '/anmelden/rueckruf', '/wand']);
		expect(await rolle()).toBe('anzeige');
		expect(cookies.hus_sitzung).toBeTruthy();
		// Beim nächsten Einschalten braucht es den Anbieter gar nicht.
		await sso.zu();
		expect((await gehen('/wand', cookies)).wege).toEqual(['/wand']);
		sso = await anbieter(DASH);
	});
	it('auch wenn daneben Passwörter gehen: Vor dem Formular steht niemand', async () => {
		stellen({ LOKALE_KONTEN: true });
		expect((await gehen('/wand')).status).toBe(200);
		expect(await rolle()).toBe('anzeige');
		expect((await rufen('GET', '/anmelden')).status, 'alle anderen sehen es weiter').toBe(200);
	});
	it('wohin es danach geht, steht als Pfad da, mit allem, was dazugehört', async () => {
		const { wege } = await gehen('/wand');
		const next = new URL(wege.find((w) => w.includes('/if/flow/'))!).searchParams.get('next')!;
		expect(next).toMatch(/^\/auth\?/);
		expect(Object.fromEntries(new URLSearchParams(next.split('?')[1]))).toMatchObject({ client_id: 'hus', redirect_uri: 'https://hus.test/anmelden/rueckruf', code_challenge_method: 'S256' });
	});
	it('nur für die Wand: Wer eine andere Seite öffnet, meldet sich an wie immer', async () => {
		for (const weg of ['/anmelden/oidc', '/anmelden/oidc?weiter=%2Fjetzt', '/anmelden/oidc?weiter=%2Fwand%2Fdaten']) expect((await rufen('GET', weg)).kopf.get('location'), weg).toMatch(new RegExp(`^${sso.wurzel}/auth\\?`));
	});
	it('ohne eigenen Weg oder mit einem bei jemand anderem geht es direkt zum Anbieter', () => {
		const ziel = 'https://sso.example.net/authorize?state=x';
		expect(ueber_den_flow(ziel, undefined)).toBe(ziel);
		expect(ueber_den_flow(ziel, 'https://boese.example.org/if/flow/bildschirm/')).toBe(ziel);
		expect(ueber_den_flow(ziel, 'https://sso.example.net/if/flow/bildschirm/')).toBe('https://sso.example.net/if/flow/bildschirm/?next=%2Fauthorize%3Fstate%3Dx');
	});
	it('ist der Anbieter gerade weg, bleibt der Bildschirm bei Hus, das es gleich wieder versucht', async () => {
		await gehen('/wand');
		await sso.zu();
		const { wege, daten } = await gehen('/wand');
		expect(wege.at(-1)).toBe('/anmelden/fehler?grund=issuer&wand');
		expect(daten).toMatchObject({ wand: true });
		sso = await anbieter(DASH);
	});
	it('auch wenn er ablehnt oder der Versuch zu alt ist. Bei allen anderen versucht es niemand von selbst', async () => {
		const wand = { hus_weiter: '/wand', hus_wand: '1' };
		expect((await rufen('GET', '/anmelden/rueckruf?error=access_denied', { cookies: wand })).kopf.get('location')).toMatch(/&wand$/);
		expect((await rufen('GET', '/anmelden/rueckruf?code=x', { cookies: wand })).kopf.get('location')).toBe('/anmelden/fehler?grund=abgelaufen&wand');
		expect((await rufen('GET', '/anmelden/rueckruf?code=x')).kopf.get('location')).toBe('/anmelden/fehler?grund=abgelaufen');
	});
	it('meldet ihn erst Stunden später jemand an, sind State und Ziel verfallen: Auch dann fängt er von selbst neu an', async () => {
		const hin = await rufen('GET', '/anmelden/oidc?weiter=%2Fwand');
		const uebrig = { hus_wand: hin.cookies.get('hus_wand')! };
		expect(uebrig.hus_wand).toBe('1');
		expect((await rufen('GET', '/anmelden/rueckruf?code=x&state=y', { cookies: uebrig })).kopf.get('location')).toBe('/anmelden/fehler?grund=abgelaufen&wand');
		// Danach ist die Anmeldung durch, und der Nächste am selben Gerät ist kein Bildschirm.
		expect((await gehen('/wand')).cookies.hus_wand).toBeUndefined();
		// Fängt hier inzwischen jemand anderes an, gilt das.
		const mensch = await rufen('GET', '/anmelden/oidc?weiter=%2Fjetzt', { cookies: uebrig });
		expect(mensch.cookies.has('hus_wand')).toBe(false);
	});
	it('wer auch Kind ist, ist zuerst ein Bildschirm, und eine Einladung macht ihn nicht erwachsen', async () => {
		sso.stand.person = { ...DASH, groups: ['kinder', 'anzeigen'] };
		await gehen('/wand');
		expect(await rolle()).toBe('anzeige');
		await db.execute(sql`delete from benutzer where oidc_sub = 'sub-dash'`);
		const [a] = await db.select().from(benutzer);
		await gehen(`/anmelden/oidc?einladung=${(await einladung_anlegen(a.id, 'alles')).token}`);
		expect(await rolle()).toBe('anzeige');
	});
	it('nennt der Anbieter keine Gruppen, darf er zu wenig und nicht zu viel', async () => {
		sso.stand.person = { sub: 'sub-dash', preferred_username: 'dash', name: 'Küche' };
		stellen({ OIDC_GRUPPEN_KIND: [] });
		await gehen('/wand');
		expect(await rolle()).toBe('kind');
	});
	it('der Erste im Haus kann er nicht sein', async () => {
		await leeren();
		expect((await gehen('/anmelden/oidc?weiter=%2Fwand')).wege.at(-1)).toBe('/anmelden/fehler?grund=erwachsene_zuerst&wand');
	});
	it('die Gruppe gilt auch, wenn der Anbieter in den Einstellungen steht', () => {
		const zeile = { issuer: 'https://sso.example.net/', clientId: 'hus', clientSecret: null, name: 'SSO', scopes: null, neue: 'alle', gruppen: [], emails: [], gruppenKind: ['kinder'], lokal: false } as unknown as AnmeldungZeile;
		expect(konfig_aus_zeile(zeile, false, ['anzeigen']).oidc).toMatchObject({ gruppen_kind: ['kinder'], gruppen_anzeige: ['anzeigen'] });
	});
});
