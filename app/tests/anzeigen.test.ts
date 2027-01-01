import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import einrichtung from '../werkzeuge/spielhaus.json';
import { ansicht_jetzt, lichtgruppen, lichtziel, maschinenzeiten, NEUE_ANZEIGE, type Anzeige } from '#lib/anzeige';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { anzeige_auftrag } from '#lib/server/anzeigen';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { zugang } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { einstellung_setzen } from '#lib/server/einstellung';
import { haus, haus_beenden, unterwegs_eingetragen, verbinden } from '#lib/server/haus';
import { person_entfernen, person_zurueckholen } from '#lib/server/personen';
import { load as rahmen } from '../src/routes/+layout.server';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, g, h, leeren, mithoeren, person, r, rufen } from './hilfe';

const nacht = { von: 22, bis: 7 };
const tipp = { id: 'ecke:wohnzimmer/Licht', was: 'aus', ziele: ['light.sofa'] };
const licht: Anzeige = { ...NEUE_ANZEIGE, ansicht: 'licht', etage: 'eg', bedienen: ['light.sofa', 'cover.rollladen_2'] };

it('wechselt zur Nachtzeit des Hauses und morgens genau zur vollen Stunde zurück', () => {
	const jetzt = (zeit: string) => ansicht_jetzt({ ...licht, nacht }, new Date('2027-01-01T' + zeit + ':00+01:00'));
	expect(['21:59', '22:00', '00:01', '06:59', '07:00'].map(jetzt)).toEqual(['licht', 'nacht', 'nacht', 'nacht', 'licht']);
});

it('nur die gewählten Lampen zählen beim Tippen, Nachtlichter bleiben außen vor', () => {
	const raum = 'wohnzimmer';
	const h1 = h(
		[g('light.sofa', 'licht', { raum, an: false }), g('light.tisch', 'licht', { raum, an: true }), g('light.nacht', 'licht', { raum, an: true, symbol: 'mond' })],
		[r(raum)]
	);
	const [gruppe] = lichtgruppen(h1, { ...licht, bedienen: [...licht.bedienen, 'light.nacht'] });
	expect(lichtziel(raum, gruppe.lampen, gruppe.an)).toEqual({ ...tipp, was: 'an' });
	expect(lichtgruppen(h1, NEUE_ANZEIGE)[0]).toMatchObject({ bedienbar: false, an: true });
	h1.geraete['light.sofa'].weg = true;
	expect(lichtgruppen(h1, licht)[0].unklar).toBe(true);
});

it('zeigt eine Schätzung als solche, nach ihrem Ablauf keine falsche Restzeit und bei einem Ausfall nie „fertig“', () => {
	const jetzt = new Date('2027-01-01T11:00:00+01:00');
	const sek = jetzt.getTime() / 1000;
	const h1 = h([g('a', 'maschine', { an: true, seit: sek - 3600, fertig_etwa: sek + 3600 }), g('b', 'maschine', { an: false }), g('c', 'maschine', { weg: true })]);
	expect(maschinenzeiten(h1, jetzt, false)).toMatchObject([{ wert: 'bis ca. 12:00', anteil: 0.5 }]);
	expect(maschinenzeiten(h1, jetzt, true).map((g) => g.wert)).toEqual(['ca. 1 h', 'aus', 'unbekannt']);
	expect(maschinenzeiten(h1, new Date((sek + 3601) * 1000), true)[0].wert).toBe('läuft');
});

describe('Ein Konto pro Bildschirm', () => {
	let s: Spielhaus;
	let ich: string;
	let handy: Record<string, string>;
	const weg = '/einstellungen/bildschirme';
	const keks = async (id: string) => ({ hus_sitzung: (await sitzung_anlegen(id)).id });
	const einstellungen = async () => (await rufen('GET', weg, { cookies: handy, daten: 'seite' })).daten;
	let nummer = 0;
	async function tablet() {
		const name = 'Tablet' + ++nummer;
		const benutzer = await person(name, { rolle: 'anzeige' });
		const { id } = benutzer;
		const anfang = async () => (await rahmen({ locals: { benutzer, ingressPfad: '' }, depends: () => {}, cookies: { get: () => undefined }, request: new Request('https://hus.test') } as never))!.haus;
		const cookies = await keks(id);
		const holen = (url: string) => rufen('GET', url, { cookies });
		const tippen = (body: object, url = '/wand/schalten') => rufen('POST', url, { cookies, body });
		const sichern = async (a: Partial<Anzeige>, vorher?: string) => {
			const alt = vorher ?? JSON.stringify([name, (await einstellungen()).anzeigen[id] ?? null]);
			return rufen('POST', weg, { cookies: handy, aktion: 'anzeige', felder: { id, name, vorher: alt, anzeige: JSON.stringify({ ...NEUE_ANZEIGE, ...a }) } });
		};
		return { id, name, holen, tippen, sichern, anfang };
	}

	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		konfig_setzen(konfig_bilden({}));
		await leeren();
		s = await spielhaus({ tempo: 0.02, zeit: 'abend' });
		s.zaehler_anhalten();
		for (const id of ['anna', 'ben']) {
			s.dazu('person.' + id, 'Büro', { friendly_name: id, entity_picture: '/api/image/serve/abc/512x512' }, null);
			s.verlauf.set('person.' + id, [{ s: 'Büro', lu: Date.now() / 1000 - 3600 }]);
		}
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		ich = (await person()).id;
		handy = await keks(ich);
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		await einrichtung_laden(JSON.stringify(einrichtung));
		await bis(() => haus().leitung === 'ja' && !!haus().grundriss);
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		konfig_setzen(undefined);
		vi.restoreAllMocks();
	});

	it('trennt Ansicht und Freigaben vom alten Monitor und von der exportierten Einrichtung', async () => {
		const [eins, zwei] = await Promise.all([tablet(), tablet()]);
		expect((await eins.sichern({ ansicht: 'flur', etage: 'og', klima: 'bad', auto: false, muell: false })).status).toBe(200);
		const h1 = await eins.anfang();
		const { wand } = (await eins.holen('/wand')).daten;
		expect(h1.etagen.map((e: { id: string }) => e.id)).toEqual(['og']);
		expect(h1.geraete['light.sofa']).toBeUndefined();
		expect(h1.geraete['cover.garagentor']).toBeDefined();
		expect(h1.auto).toBeNull();
		expect(h1.leistung).toBeNull();
		expect(wand).toMatchObject({ grad: { drinnen: 21.4 }, abfuhren: [], kurve: null, unterwegs: [] });
		const alt = await zwei.anfang();
		expect(alt.anzeige).toBeUndefined();
		expect(alt.geraete['light.sofa']).toBeDefined();
		expect(JSON.stringify(await einrichtung_ausgeben())).not.toContain(eins.id);
	});
	it('beendet nur die betroffene Leitung und gibt nur ausgewählte Maschinen und Änderungen weiter', async () => {
		const a = await tablet(),
			b = await tablet();
		const offen = mithoeren((await a.holen('/live')).antwort);
		const andere = mithoeren((await b.holen('/live')).antwort);
		await bis(() => offen.von('haus').length === 1 && andere.von('haus').length === 1);
		expect((await a.sichern({ ansicht: 'kueche', maschinen: ['binary_sensor.waschmaschine'], strom: false })).status).toBe(200);
		await bis(() => offen.stand.zu);
		expect(andere.stand.zu).toBe(false);
		const neu = mithoeren((await a.holen('/live')).antwort);
		await bis(() => neu.von('haus').length === 1);
		const geraete = neu.von('haus')[0].geraete;
		expect(geraete['binary_sensor.waschmaschine']).toBeDefined();
		expect(geraete['maschine.kaffeemaschine']).toBeUndefined();
		expect(neu.von('haus')[0].leistung).toBeNull();
		s.setzen('light.sofa', 'on', { brightness: 99 });
		s.setzen('binary_sensor.waschmaschine', 'on');
		await bis(() => neu.von('aenderung').some((x) => x.geraete?.some((g: { id: string }) => g.id === 'binary_sensor.waschmaschine')));
		expect(JSON.stringify(neu.von('aenderung'))).not.toContain('light.sofa');
		await neu.schliessen();
		await andere.schliessen();
	});
	it('bindet Bilder und Orte an die gewählte Person, auch nach einer Änderung der Reihenfolge', async () => {
		const reihenfolge = async (...ids: string[]) => {
			await einrichtung_laden(JSON.stringify({ einstellungen: { unterwegs: { personen: ids.map((entity) => ({ entity })) } } }));
			await bis(() => haus().leitung === 'ja' && unterwegs_eingetragen().plan?.personen[0].entity === ids[0]);
		};
		const a = await tablet();
		const anna = 'person.anna',
			ben = 'person.ben';
		await reihenfolge(anna, ben);
		expect((await a.sichern({ personen: [anna] })).status).toBe(200);
		const personen = async () => (await a.holen('/wand/daten')).daten.unterwegs;
		expect(await personen()).toMatchObject([{ nr: 0, anfang: 'A' }]);
		expect((await a.holen('/wand/bild/1')).status).toBe(404);
		expect((await a.holen('/wand/bild/0')).status).toBe(200);
		await reihenfolge(ben, anna);
		expect(await personen()).toMatchObject([{ nr: 1, anfang: 'A' }]);
		expect((await a.holen('/wand/bild/0')).status).toBe(404);
		expect((await a.sichern({ personen: [] })).status).toBe(200);
		expect(await personen()).toEqual([]);
		expect((await a.holen('/wand/bild/1')).status).toBe(404);
	});
	it('zieht eine einzelne Freigabe zurück, auch wenn Home Assistant das Bild schon liefert', async () => {
		const a = await tablet();
		await einrichtung_laden(JSON.stringify({ einstellungen: { unterwegs: { personen: [{ entity: 'person.anna' }] } } }));
		await bis(() => haus().leitung === 'ja' && unterwegs_eingetragen().plan?.personen[0].entity === 'person.anna');
		expect((await a.sichern({ personen: ['person.anna'] })).status).toBe(200);
		const angefangen = Promise.withResolvers<void>();
		const weiter = Promise.withResolvers<void>();
		const holen = globalThis.fetch;
		const bremse = vi.spyOn(globalThis, 'fetch').mockImplementation(async (ziel, optionen) => {
			const antwort = await holen(ziel, optionen);
			if (String(ziel) === s.url + '/api/image/serve/abc/512x512') {
				angefangen.resolve();
				await weiter.promise;
			}
			return antwort;
		});
		try {
			const bild = a.holen('/wand/bild/0');
			await angefangen.promise;
			expect((await a.sichern({ personen: [] })).status).toBe(200);
			weiter.resolve();
			expect((await bild).status).toBe(404);
		} finally {
			weiter.resolve();
			bremse.mockRestore();
		}
	});
	it('verweigert eine veraltete Auswahl sowie unzulässige Geräte und Zeiten', async () => {
		const a = await tablet();
		for (const falsch of [
			{ bedienen: ['light.wohnzimmer_alle'] },
			{ bedienen: ['cover.garagentor'] },
			{ bedienen: ['lock.garagentuer'] },
			{ bedienen: ['light.ida_nachtlicht'], etage: 'og' },
			{ etage: 'og' },
			{ ansicht: 'flur' as const },
			{ nacht: { von: 12, bis: 12 } },
			{ nacht: { von: 24, bis: 1 } }
		]) {
			expect((await a.sichern({ ...licht, ...falsch })).status, JSON.stringify(falsch)).toBe(400);
		}
		expect((await a.sichern(licht)).status).toBe(200);
		expect((await a.sichern({}, JSON.stringify([a.name, null]))).daten.fehler).toContain('inzwischen');
	});
	it('erlaubt nur die ausgewählten Einzelgeräte auf dem eigenen Weg und prüft nach Entzug sofort neu', async () => {
		const a = await tablet();
		expect((await a.sichern(licht)).status).toBe(200);
		const n = s.aufrufe.length;
		for (const body of [
			{ ...tipp, ziele: ['light.sofa', 'light.esstisch'] },
			{ ...tipp, id: 'ecke:bad/Licht' },
			{ id: 'haus', was: 'licht_aus' },
			{ id: 'cover.garagentor', was: 'auf' },
			{ id: 'cover.rollladen_2', was: 'pos', wert: 40 },
			{ id: 'cover.rollladen_1', was: 'stopp' }
		]) {
			expect((await a.tippen(body)).status).toBe(403);
		}
		expect((await a.tippen(tipp, '/schalten')).status).toBe(403);
		expect(s.aufrufe).toHaveLength(n);
		expect((await a.tippen(tipp)).status).toBe(200);
		expect(s.aufrufe.at(-1)).toMatchObject({ service: 'turn_off', ziel: ['light.sofa'] });
		expect((await a.tippen({ id: 'cover.rollladen_2', was: 'pos', wert: 100 })).status).toBe(200);
		expect(s.aufrufe.at(-1)?.ziel).toEqual(['cover.rollladen_2']);
		expect((await a.sichern({})).status).toBe(200);
		expect((await a.tippen(tipp)).status).toBe(403);
	});
	it('lässt eine früher freigegebene Lampe in Ruhe, sobald sie eine Gruppe ist', async () => {
		const a = await tablet();
		const id = 'light.regal';
		expect((await a.sichern({ ...licht, bedienen: [id] })).status).toBe(200);
		s.setzen(id, 'off', { group_entities: ['light.sofa', 'light.flur'] });
		await bis(() => haus().geraete[id]?.an === false);
		const n = s.aufrufe.length;
		expect((await a.tippen({ ...tipp, ziele: [id] })).status).toBe(403);
		expect(s.aufrufe).toHaveLength(n);
	});
	it('zeigt in der Waschküche von selbst nur Wäsche und erlaubt eine eigene Auswahl', async () => {
		const a = await tablet();
		await a.sichern({ ansicht: 'waesche' });
		const h = await a.anfang();
		expect(h.geraete['binary_sensor.waschmaschine']).toBeDefined();
		expect(h.geraete['maschine.kaffeemaschine']).toBeUndefined();
		await a.sichern({ ansicht: 'waesche', maschinen: ['maschine.kaffeemaschine'] });
		const neu = await a.anfang();
		expect(neu.geraete['maschine.kaffeemaschine']).toBeDefined();
		expect(neu.geraete['binary_sensor.waschmaschine']).toBeUndefined();
	});
	it('verbietet nachts neue Aufträge, erlaubt aber weiterhin Stopp', () => {
		const jetzt = new Date('2027-01-01T22:00:00+01:00');
		expect(() => anzeige_auftrag({ ...licht, nacht }, tipp, jetzt)).toThrow('nicht freigegeben');
		const stopp = { id: 'cover.rollladen_2', was: 'stopp' };
		expect(anzeige_auftrag({ ...licht, nacht }, stopp, jetzt)).toEqual(stopp);
	});
	it('gibt einem zurückgeholten oder unlesbaren Konto keine alten Rechte', async () => {
		const a = await tablet();
		expect((await a.sichern(licht)).status).toBe(200);
		await person_entfernen(a.id, ich);
		await person_zurueckholen(a.id, ich);
		expect((await einstellungen()).anzeigen[a.id]).toEqual(NEUE_ANZEIGE);
		await einstellung_setzen(`anzeige:${a.id}`, 'kaputt');
		const cookies = await keks(a.id);
		expect((await rufen('GET', '/wand/daten', { cookies })).daten.unterwegs).toEqual([]);
		expect((await rufen('POST', '/wand/schalten', { cookies, body: tipp })).status).toBe(403);
	});
});
