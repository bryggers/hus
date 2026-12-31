/** Hus gegen das Spielhaus: einlesen, mithören, schalten, Ausfall, Strom, Face ID. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import einrichtung from '../werkzeuge/spielhaus.json';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { ablauf, benutzer, geraet, passkey, protokoll, raum, sitzung as sitzungen, zugang, type Benutzer } from '#lib/server/db/schema';
import { haus, haus_beenden, neu_bauen, seit_aus_verlauf, verbinden } from '#lib/server/haus';
import { TAKT } from '#lib/server/ha/leitung';
import { trennen, verbinden as zugang_setzen } from '#lib/server/ha/zugang';
import { kurve, woche } from '#lib/server/strom';
import { geraet_anpassen } from '#lib/server/anpassen';
import { haus_json } from '#lib/server/uebersicht';
import { tag_plus, tag_schluessel } from '#lib/zeit';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';
import { nachgebautes_geraet } from './passkey_geraet';

let s: Spielhaus;
let anna: Benutzer;
let sitzung: string;
const g = (id: string) => haus().geraete[id];
const post = (weg: string, body: unknown, id = sitzung) => rufen('POST', weg, { cookies: { hus_sitzung: id }, body });
const letzter = () => s.aufrufe.at(-1);

gestellte_zeit();
beforeAll(async () => {
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.spyOn(console, 'error').mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ tempo: 0.02 });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	for (const [id, w] of Object.entries(einrichtung.raeume)) await db.insert(raum).values({ id, ...w });
	for (const [id, w] of Object.entries(einrichtung.geraete)) await db.insert(geraet).values({ id, ...w } as typeof geraet.$inferInsert);
	for (const w of einrichtung.ablaeufe) await db.insert(ablauf).values(w as typeof ablauf.$inferInsert);
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	anna = await person('Anna');
	sitzung = (await sitzung_anlegen(anna.id)).id;
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	vi.restoreAllMocks();
});
beforeEach(() => void (s.aufrufe.length = 0));

describe('Einlesen', () => {
	it('kennt Räume, Etagen und Geräte, mit den Namen aus der Einrichtung', () => {
		const h = haus();
		expect(h.raeume.find((r) => r.id === 'garage')).toMatchObject({ etage: 'draussen' });
		expect(h.raeume.map((r) => r.id)).not.toContain('keller');
		expect(g('lock.garagentuer')).toMatchObject({ lang: 'Garagentür', zu: false });
		expect(g('cover.garagentor')).toMatchObject({ art: 'tor', stand: 'offen' });
		expect(g('binary_sensor.waschmaschine')).toMatchObject({ art: 'maschine', an: true });
		expect(h.raeume.find((r) => r.id === 'bad')).toMatchObject({ temperatur: 21.4, feuchte: 58 });
	});
	it('unterscheidet HomePods und Apple TV und blendet die Bediensperre aus', () => {
		expect(g('switch.stoerer')).toBeUndefined();
		expect(g('media_player.kueche')).toMatchObject({ art: 'homepod', an: false });
		expect(g('media_player.radio_bad')).toBeUndefined();
		expect(g('media_player.apple_tv')).toMatchObject({ art: 'tv', an: false });
	});
	it('aktualisiert den Raum auch über die zweite Kennung und schickt die Pause an genau diesen Player', async () => {
		const id = 'media_player.bad', radio = 'media_player.radio_bad';
		s.setzen(radio, 'playing', { media_title: 'Am Meer' });
		await bis(() => g(id).an === true);
		expect(g(id).text).toBe('Am Meer');
		expect((await post('/schalten', { id, was: 'pause' })).status).toBe(200);
		expect(letzter()).toMatchObject({ domain: 'media_player', service: 'media_pause', ziel: [radio] });
		await bis(() => !!g(id).musik?.pause);
		expect(g(id).an).toBe(false);
		s.setzen(radio, 'idle');
		await bis(() => !g(id).musik?.pause);
	});
	it('rechnet aus Netz und Sonne, was das Haus braucht', () => {
		const l = haus().leistung!;
		expect(l.haus).toBe(Math.max(0, l.netz! + l.sonne!));
	});
	it('liest den nächsten Termin und die Vorhersage', async () => {
		await bis(() => !!g('calendar.muell').text && haus().vorhersage !== null);
		expect(g('calendar.muell').text).toBe('Gelber Sack');
		expect(haus().vorhersage![tag_plus(tag_schluessel(new Date()), 1)]).toBeGreaterThan(3);
	});
});

describe('Mithören', () => {
	it('offene Seiten bekommen erst das ganze Haus, dann jede Änderung', async () => {
		const l = (await rufen('GET', '/live', { cookies: { hus_sitzung: sitzung } })).antwort.body!.getReader();
		const lesen = async () => new TextDecoder().decode((await l.read()).value);
		await lesen();
		expect(await lesen()).toMatch(/^id: \d{13}[.\d]*\nevent: haus\ndata: \{"leitung":"ja"/);
		s.setzen('sensor.fenster_ida', 'tilted');
		let e = '';
		while (!e.includes('fenster_ida')) e = await lesen();
		expect(e).toMatch(/^id: \d{13}[.\d]*\nevent: aenderung/);
		expect(e).toContain('"stand":"gekippt"');
		expect(e).not.toContain('light.esstisch');
		await l.cancel();
	});
});

describe('Schalten', () => {
	it('geht durch bis Home Assistant und zurück', async () => {
		expect((await post('/schalten', { id: 'light.esstisch', was: 'hell', wert: 25 })).status).toBe(200);
		expect(letzter()).toEqual({ domain: 'light', service: 'turn_on', daten: { brightness_pct: 25 }, ziel: ['light.esstisch'] });
		await bis(() => g('light.esstisch').hell === 25);
	});
	it('eine Ecke geht in einem Zug bis Home Assistant und zurück, mit Farbe und Weißton', async () => {
		const ecke = (was: string, mehr: object) => post('/schalten', { id: 'ecke:wohnzimmer/Sofa', was, ...mehr });
		expect((await ecke('hell', { werte: { 'light.sofa': 20, 'light.stehlampe': 12 } })).status).toBe(200);
		await bis(() => g('light.sofa').hell === 20 && g('light.stehlampe').hell === 12);
		expect((await post('/schalten', { id: 'light.sofa', was: 'farbe', wert: 275 })).status).toBe(200);
		expect(letzter()).toEqual({ domain: 'light', service: 'turn_on', daten: { hs_color: [275, 100] }, ziel: ['light.sofa'] });
		await bis(() => g('light.sofa').farbe?.[0] === 275);
		expect(g('light.sofa'), 'Die Helligkeit bleibt').toMatchObject({ hell: 20, farbe: [275, 100] });
		await ecke('weiss', { ziele: ['light.sofa', 'light.stehlampe'], wert: 4000 });
		await bis(() => g('light.sofa').kelvin === 4000 && g('light.stehlampe').kelvin === 4000);
		expect(g('light.sofa').farbe).toBeUndefined();
		await ecke('aus', { ziele: ['light.sofa', 'light.stehlampe'] });
		await bis(() => !g('light.sofa').an && !g('light.stehlampe').an);
		s.aufrufe.length = 0;
		for (const mehr of [{ werte: { 'light.sofa': 'viel' } }, { werte: [20] }, { werte: { 'light.sofa': 20, 'cover.garagentor': 0 }, ziele: 'light.sofa' }, {}]) expect([400, 404]).toContain((await ecke('hell', mehr)).status);
		expect(s.aufrufe).toEqual([]);
	});
	it('„an“ im Raum nimmt die Lampen, die zuletzt brannten', async () => {
		const vorher = Object.values(haus().geraete).filter((x) => x.raum === 'kueche' && x.art === 'licht' && x.an).map((x) => x.id).sort();
		await post('/schalten', { id: 'raum:kueche', was: 'licht_aus' });
		await bis(() => !g('light.kueche_decke').an && !g('light.kueche_zeile').an);
		await post('/schalten', { id: 'raum:kueche', was: 'licht_an' });
		expect(letzter()!.ziel.sort()).toEqual(vorher);
	});
	it('vor der offenen Terrassentür bleibt der Rollladen oben', async () => {
		const r = await post('/schalten', { id: 'cover.rollladen_2', was: 'pos', wert: 0 });
		expect(r).toMatchObject({ status: 400, daten: { fehler: 'Terrassentür 2 Wohnzimmer steht offen, der Rollladen bleibt oben.' } });
		expect(s.aufrufe).toEqual([]);
	});
	it('Unsinn kommt nicht durch', async () => {
		for (const body of [{}, { id: 5, was: 'an' }, { id: 'light.esstisch', was: 'an', wert: 'viel' }, { id: 'homeassistant', was: 'restart' }, { ablauf: 'gibt-es-nicht' }]) expect([400, 404]).toContain((await post('/schalten', body)).status);
		expect(s.aufrufe).toEqual([]);
	});
	it('ein Ablauf startet das Skript, steht im Protokoll und gilt als laufend', async () => {
		await post('/schalten', { ablauf: 'gute-nacht' });
		expect(letzter()).toMatchObject({ domain: 'script', service: 'turn_on', ziel: ['script.gute_nacht'] });
		expect(haus().ablaeufe[0].seit).toBeGreaterThan(0);
		expect((await db.select().from(protokoll)).at(-1)?.text).toBe('Ins Bett gehen gestartet');
		await bis(() => g('lock.garagentuer').zu === true && g('cover.garagentor').stand === 'zu');
	});
	it('ein Kind schaltet Licht, aber kein Schloss und keinen Ablauf', async () => {
		const ida = await sitzung_anlegen((await person('Ida', { rolle: 'kind' })).id);
		expect((await post('/schalten', { id: 'light.ida', was: 'an' }, ida.id)).status).toBe(200);
		expect((await post('/schalten', { id: 'cover.garagentor', was: 'zu' }, ida.id)).status).toBe(400);
		expect((await post('/schalten', { ablauf: 'gute-nacht' }, ida.id)).status).toBe(403);
		expect((await post('/passkey', { was: 'beginnen' }, ida.id)).status).toBe(403);
	});
});

describe('Face ID', () => {
	const HERKUNFT = 'https://hus.test';
	const iphone = nachgebautes_geraet(HERKUNFT);
	const auf = { id: 'lock.garagentuer', was: 'auf' };

	it('ohne Passkey geht nichts auf', async () => {
		expect(await post('/schalten', auf)).toMatchObject({ status: 409 });
		expect(s.aufrufe).toEqual([]);
	});
	it('einrichten, aufschließen, und es steht im Protokoll', async () => {
		const { daten } = await post('/passkey', { was: 'beginnen' });
		// Der erste nur auf dem Gerät selbst, nicht per QR-Code auf einem fremden.
		expect(daten.anlegen.authenticatorSelection.authenticatorAttachment).toBe('platform');
		expect((await post('/passkey', { was: 'abschliessen', name: 'iPhone', antwort: iphone.anlegen(daten.anlegen) })).status).toBe(200);
		expect((await db.select().from(protokoll)).at(-1)?.text).toBe('Passkey eingerichtet');
		const frage = await post('/schalten', auf);
		expect(frage.daten.freigabe.userVerification).toBe('required');
		expect(s.aufrufe).toEqual([]);
		expect((await post('/schalten', { ...auf, beweis: iphone.zustimmen(frage.daten.freigabe) })).status).toBe(200);
		expect(letzter()).toMatchObject({ domain: 'lock', service: 'unlock' });
		await bis(() => g('lock.garagentuer').zu === false);
		expect((await db.select().from(protokoll)).at(-1)).toMatchObject({ text: 'Garagentür aufgeschlossen', benutzerId: anna.id });
	});
	it('eine Zustimmung gilt einmal und nur für ihren Handgriff', async () => {
		const beweis = iphone.zustimmen((await post('/schalten', auf)).daten.freigabe);
		expect((await post('/schalten', { id: 'cover.garagentor', was: 'auf', beweis })).status).toBe(400);
		expect((await post('/schalten', { ...auf, beweis })).status).toBe(200);
		expect((await post('/schalten', { ...auf, beweis })).status).toBe(400);
		expect(s.aufrufe).toHaveLength(1);
	});
	it('ohne Gesicht, von einer fremden Seite oder mit fremdem Schlüssel nicht', async () => {
		const frage = async () => (await post('/schalten', auf)).daten.freigabe;
		expect((await post('/schalten', { ...auf, beweis: iphone.zustimmen(await frage(), { geprueft: false }) })).status).toBe(403);
		expect((await post('/schalten', { ...auf, beweis: iphone.zustimmen(await frage(), { herkunft: 'https://boese.test' }) })).status).toBe(403);
		expect((await post('/schalten', { ...auf, beweis: nachgebautes_geraet(HERKUNFT).zustimmen(await frage()) })).status).toBe(403);
		const ben = await sitzung_anlegen((await person('Ben')).id);
		const ipad = nachgebautes_geraet(HERKUNFT);
		await post('/passkey', { was: 'abschliessen', name: 'iPad', antwort: ipad.anlegen((await post('/passkey', { was: 'beginnen' }, ben.id)).daten.anlegen) }, ben.id);
		expect((await post('/schalten', { ...auf, beweis: ipad.zustimmen(await frage()) })).status).toBe(403);
		expect(s.aufrufe).toEqual([]);
	});
	it('einen zweiten Passkey und das Entfernen muss ein vorhandener erlauben', async () => {
		const ipad = nachgebautes_geraet(HERKUNFT);
		const a = await post('/passkey', { was: 'beginnen' });
		expect(a.daten.anlegen).toBeUndefined();
		expect((await post('/passkey', { was: 'abschliessen', name: 'iPad', antwort: ipad.anlegen({ challenge: a.daten.zustimmen.challenge }) })).status).toBe(400);
		const b = await post('/passkey', { was: 'beginnen', beweis: iphone.zustimmen(a.daten.zustimmen) });
		expect((await post('/passkey', { was: 'abschliessen', name: 'iPad', antwort: ipad.anlegen(b.daten.anlegen) })).status).toBe(200);
		const c = await post('/passkey', { was: 'entfernen', id: ipad.id });
		expect(c.daten.entfernt).toBeUndefined();
		expect((await post('/passkey', { was: 'entfernen', id: ipad.id, beweis: iphone.zustimmen(c.daten.zustimmen) })).daten).toEqual({ entfernt: true });
	});
	it('ein Ablauf, hinter dem eine Szene mit Schloss steht, fragt genauso', async () => {
		s.setzen('scene.kino', '2026-12-20T18:00:00+00:00', { entity_id: ['light.sofa', 'lock.garagentuer'] });
		await db.insert(ablauf).values({ id: 'kino', name: 'Kino', titel: 'Kino', symbol: 'film', entity: 'scene.kino', rang: 9, pruefungen: [] });
		await neu_bauen();
		const frage = await post('/schalten', { ablauf: 'kino' });
		expect(frage.daten.freigabe.userVerification).toBe('required');
		expect(s.aufrufe).toEqual([]);
		expect((await post('/schalten', { ablauf: 'kino', beweis: iphone.zustimmen((await post('/schalten', auf)).daten.freigabe) })).status).toBe(403);
		expect((await post('/schalten', { ablauf: 'kino', beweis: iphone.zustimmen((await post('/schalten', { ablauf: 'kino' })).daten.freigabe) })).daten).toEqual({ ok: true });
		expect(letzter()).toMatchObject({ domain: 'scene', ziel: ['scene.kino'] });
		await db.delete(ablauf).where(eq(ablauf.id, 'kino'));
	});
	it('Schließen fragt nicht', async () => {
		await post('/schalten', { id: 'lock.garagentuer', was: 'ab' });
		expect(letzter()).toMatchObject({ service: 'lock' });
	});
});

describe('Strom', () => {
	it('zwölf Stunden in 30-Sekunden-Schritten, ohne Mittelwerte', async () => {
		const k = await kurve('12h');
		expect([k.schritt, k.n]).toEqual([30, 1440]);
		expect(k.max.filter((w) => w === null)).toHaveLength(0);
		expect(k.max.some((w, i) => w! > k.min[i]!)).toBe(true);
		expect(k.spuren[0].name).toBe('Wärmepumpe');
		expect(k.summen.bezug).toBeGreaterThan(1);
	});
	it('sieben Tage aus der Statistik', async () => {
		const t = await woche();
		expect(t).toHaveLength(7);
		expect(t.every((x) => x.bezug > 0)).toBe(true);
	});
	it('über den Weg für die Seite', async () => {
		expect((await rufen('GET', '/strom?bereich=1h', { cookies: { hus_sitzung: sitzung } })).daten.kurve.schritt).toBe(5);
		expect((await rufen('GET', '/strom?bereich=ewig', { cookies: { hus_sitzung: sitzung } })).status).toBe(400);
	});
});

describe('seit wann', () => {
	const d = { id: 'binary_sensor.x', art: 'oeffnung', name: '', lang: '', raum: null, symbol: '', rang: 0 } as const;
	const offen = 'undefined|offen|undefined|undefined|undefined';
	const v = (...l: [string, number][]) => l.map(([s, lu]) => ({ s, lu }));
	it('liest im Verlauf nach; ein Aussetzer beim Neustart zählt nicht', () => {
		expect(seit_aus_verlauf(d, offen, v(['off', 10], ['on', 50], ['unavailable', 90], ['on', 95]))).toBe(50);
		expect(seit_aus_verlauf(d, offen, v(['on', 10], ['off', 40], ['on', 60]))).toBe(60);
	});
	it('war es schon vor dem Rückblick so, sagt Hus nichts', () => {
		expect(seit_aus_verlauf(d, offen, v(['on', 10], ['unavailable', 40], ['on', 60]))).toBe(0);
		expect(seit_aus_verlauf(d, offen, [])).toBe(0);
	});
});

describe('Einblenden', () => {
	it('ein Skript oder ein Schalter fragt nach, Licht nicht, und zehn Minuten lang gilt es für alle', async () => {
		const zeigen = (id: string, sichtbar = 'an') => rufen('POST', '/einstellungen/geraete', { aktion: 'geraet', felder: { id, sichtbar }, cookies: { hus_sitzung: sitzung } });
		await db.update(benutzer).set({ passwortHash: 'x' }).where(eq(benutzer.id, anna.id));
		await db.update(sitzungen).set({ bestaetigtAm: null });
		await db.update(passkey).set({ seite: 'woanders.test' });
		expect((await zeigen('light.esstisch')).status).toBe(200);
		s.beruehrt.set('script.gute_nacht', { entity: ['light.flur'] });
		for (const id of ['script.gute_nacht', 'switch.stoerer']) expect((await zeigen(id)).daten.frage, id).toEqual({ art: 'passwort' });
		expect(g('script.gute_nacht')).toBeUndefined();
		expect((await zeigen('scene.hell', 'aus')).status).toBe(200);
		await db.update(sitzungen).set({ bestaetigtAm: new Date() });
		for (const id of ['script.gute_nacht', 'scene.hell']) expect((await zeigen(id)).status, id).toBe(200);
		expect(g('script.gute_nacht')).toMatchObject({ art: 'szene' });
		await zeigen('script.gute_nacht', 'aus');
		// Weiß niemand, was es anfasst, geht es ohnehin nur mit Face ID. Dann lässt sich damit nichts Neues blind schalten.
		s.beruehrt.delete('script.gute_nacht');
		await db.update(sitzungen).set({ bestaetigtAm: null });
		expect((await zeigen('script.gute_nacht')).status).toBe(200);
		expect(g('script.gute_nacht')).toMatchObject({ freigabe: true });
		await zeigen('script.gute_nacht', 'aus');
	});
});

describe('Anpassen', () => {
	it('ausblenden und umbenennen wirkt sofort', async () => {
		const nie = async () => expect.unreachable('Eine Lampe fragt nicht nach.');
		await geraet_anpassen('light.regal', { sichtbar: false }, nie);
		expect(g('light.regal')).toBeUndefined();
		await geraet_anpassen('light.regal', { sichtbar: true, name: 'Bücher' }, nie);
		expect(g('light.regal')).toMatchObject({ name: 'Bücher', lang: 'Bücher Wohnzimmer' });
	});
});

describe('Ausfall', () => {
	it('sagt, dass Home Assistant weg ist, und findet von selbst zurück; „seit“ übersteht den Neustart', async () => {
		const seit = g('person.anna').seit;
		s.neustart();
		await bis(() => haus().leitung === 'getrennt');
		expect(await post('/schalten', { id: 'light.esstisch', was: 'an' })).toMatchObject({ status: 503 });
		await bis(() => haus().leitung === 'ja', 6000);
		expect(g('person.anna').seit).toBe(seit);
		expect((await post('/schalten', { id: 'light.esstisch', was: 'an' })).status).toBe(200);
	});
	it('hängt Home Assistant, ohne aufzulegen, weiß Hus nichts mehr, statt seinen letzten Stand für den von jetzt zu halten', { timeout: 20_000 }, async () => {
		const sonst = { ...TAKT };
		Object.assign(TAKT, { puls: 80, antwort: 80, begruessung: 150 });
		try {
			await verbinden();
			await bis(() => haus().leitung === 'ja');
			expect(haus_json(haus()).stand).toBe('verbunden');
			s.einfrieren();
			await bis(() => haus().leitung === 'getrennt', 1500);
			expect(haus_json(haus())).toMatchObject({ stand: 'getrennt', alles_zu: null, abgeschlossen: null });
			expect((await post('/schalten', { id: 'light.esstisch', was: 'an' })).status).toBe(503);
			// Auch wenn es Verbindungen annimmt und dann schweigt, versucht Hus es weiter, bis es wieder geht.
			await new Promise((f) => setTimeout(f, 1500));
			expect(haus().leitung).toBe('getrennt');
			s.auftauen();
			await bis(() => haus().leitung === 'ja', 9000);
		} finally {
			Object.assign(TAKT, sonst);
			s.auftauen();
			await verbinden();
			await bis(() => haus().leitung === 'ja');
		}
	});
	it('ein falscher Token wird nicht gesichert, der alte bleibt', async () => {
		await expect(zugang_setzen({ url: s.url, schluessel: 'falsch' }, anna.id)).rejects.toThrow('kennt diesen Token nicht');
		await expect(zugang_setzen({ url: 'https://andere.example.net', schluessel: null }, anna.id)).rejects.toThrow('auch den Token');
		expect((await zugang_setzen({ url: s.url, schluessel: null }, anna.id)).stand).toBe('verbunden');
	});
	it('getrennt heißt leer', async () => {
		await trennen(anna.id);
		await verbinden();
		expect(haus()).toMatchObject({ leitung: 'aus', raeume: [], geraete: {} });
	});
});
