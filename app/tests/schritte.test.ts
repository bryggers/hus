/** Erste Schritte: was einem neuen Haushalt noch fehlt, was von selbst verschwindet und was niemand mehr sehen will. */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { benutzer, einladung, geraet, passkey, zugang, type Benutzer } from '#lib/server/db/schema';
import { einladung_anlegen } from '#lib/server/einladung';
import { einstellung_lesen, einstellung_setzen } from '#lib/server/einstellung';
import { haus, haus_beenden, neu_bauen, verbinden } from '#lib/server/haus';
import { ingress_konfig_setzen } from '#lib/server/ingress';
import { ereignisstrom } from '#lib/server/live';
import { push_bereit } from '#lib/server/push';
import { schritte_offen } from '#lib/server/schritte';
import { blaetter } from '#lib/grundriss';
import { etwas_zu_oeffnen, type Geraet } from '#lib/haus';
import { als_plan, anordnung_aus } from '#lib/planer';
import { in_worten, type Schritt } from '#lib/schritte';
import { eq, sql } from 'drizzle-orm';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, g, h, leeren, mithoeren, person, rufen } from './hilfe';

vi.mock('#lib/server/push', async (echt) => ({ ...((await echt()) as object), push_bereit: vi.fn(() => false) }));

let s: Spielhaus;
let ich: Benutzer;
let anna: Record<string, string>;
let ida: Record<string, string>;
const HTTPS = 'https://hus.example.net';
const arten = async (herkunft = HTTPS) => (await schritte_offen(ich, { herkunft }))?.map((x) => x.art) ?? null;
const tun = (aktion: string, felder: Record<string, string> = {}, cookies = anna) => rufen('POST', '/einstellungen/schritte', { aktion, felder, cookies });

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	ich = await person('Anna');
	anna = { hus_sitzung: (await sitzung_anlegen(ich.id)).id };
	s = await spielhaus({ tempo: 0.02 });
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
beforeEach(() => einstellung_setzen('erste_schritte', null));

describe('In einem neuen Haushalt', () => {
	it('ohne Home Assistant gibt es nur eins zu tun', async () => {
		expect(await arten()).toEqual(['verbinden']);
	});
	it('danach steht da, was wirklich fehlt, und nichts, was schon stimmt', async () => {
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		expect(await arten()).toEqual(['tueren', 'grundriss', 'face_id', 'einladen', 'maschinen']);
	});
	it('eine Lampe ohne Raum fehlt, bis ihr jemand einen gibt oder sie nicht sehen will', async () => {
		s.dazu('light.heimatlos', 'on', { friendly_name: 'Heimatlos', supported_color_modes: ['onoff'] }, null);
		await bis(async () => (await arten())?.includes('ohne_raum') ?? false);
		expect((await schritte_offen(ich, { herkunft: HTTPS }))![0]).toEqual({ art: 'ohne_raum', zahlen: { licht: 1 } });
		await db.insert(geraet).values({ id: 'light.heimatlos', raum: 'kueche' });
		await neu_bauen();
		expect(await arten()).not.toContain('ohne_raum');
		await db.update(geraet).set({ raum: null, sichtbar: false }).where(eq(geraet.id, 'light.heimatlos'));
		await neu_bauen();
		expect(await arten()).not.toContain('ohne_raum');
	});
	it('Türen gibt es nur durchzugehen, wenn Hus bei einer nicht sicher ist, und bestätigt ist es erledigt', async () => {
		const antworten = async (id: string, felder: Record<string, string>) => expect((await rufen('POST', '/einstellungen/geraete', { aktion: 'geraet', felder: { id, ...felder }, cookies: anna })).status).toBe(200);
		const fraglich = async () => (await schritte_offen(ich, { herkunft: HTTPS }))!.find((x) => x.art === 'tueren');
		expect(await fraglich()).toEqual({ art: 'tueren', namen: ['Garagentür', 'Badtür'], rolllaeden: 4 });
		await antworten('lock.garagentuer', { tuer: 'binary_sensor.garagentuer' });
		await antworten('binary_sensor.badtuer', { innen: 'aus' });
		expect(await fraglich()).toEqual({ art: 'tueren', namen: [], rolllaeden: 4 });
		await antworten('cover.rollladen_2', { tuer: 'sensor.terrassentuer_2' });
		expect(haus().geraete['cover.rollladen_2'].kontakt?.stand).toBe('offen');
		for (const n of [1, 3, 4]) await antworten(`cover.rollladen_${n}`, { tuer: '' });
		await neu_bauen();
		expect(await fraglich()).toBeUndefined();
		s.dazu('binary_sensor.kellertuer', 'off', { friendly_name: 'Kellertür Kontakt' }, 'flur');
		s.dazu('cover.hoftor', 'closed', { friendly_name: 'Hoftor' }, 'garage');
		await bis(async () => (await fraglich()) !== undefined);
		expect(await fraglich()).toEqual({ art: 'tueren', namen: ['Kellertür Kontakt', 'Hoftor'] });
		expect((await arten())!.indexOf('tueren'), 'vor dem Grundriss: Daran hängt „Alles zu“').toBeLessThan((await arten())!.indexOf('grundriss'));
		// Eine Antwort, und der Kontakt ist kein Rätsel mehr. Beim Tor stimmte es schon.
		await antworten('binary_sensor.kellertuer', { sichtbar: 'an', innen: 'aus' });
		expect(await fraglich()).toEqual({ art: 'tueren', namen: ['Hoftor'] });
		expect((await tun('erledigt', { art: 'tueren' })).status).toBe(200);
		expect(await fraglich()).toBeUndefined();
	});
	it('nach dem Erdgeschoss führt der Schritt nach oben, bis auch dort der Plan steht', async ({ onTestFinished }) => {
		onTestFinished(async () => {
			await einstellung_setzen('grundriss', null);
			await neu_bauen();
		});
		const plan = (id: string) => als_plan(anordnung_aus(blaetter(haus()).find((b) => b.id === id)!)!);
		const eg = plan('eg');
		await einstellung_setzen('grundriss', JSON.stringify({ etagen: { eg } }));
		await neu_bauen();
		const offen = (await schritte_offen(ich, { herkunft: HTTPS }))!.find((x) => x.art === 'grundriss');
		expect(offen).toBeDefined();
		expect(in_worten(offen!, 'Face ID')).toMatchObject({ href: '/einstellungen/grundriss?etage=og', neben: haus().etagen.find((e) => e.id === 'og')!.name });
		await einstellung_setzen('grundriss', JSON.stringify({ etagen: { eg, og: plan('og') } }));
		await neu_bauen();
		expect(await arten()).not.toContain('grundriss');
	});
	it('wer den Grundriss bestätigt, erledigt alle Etagen', async () => {
		expect(await arten()).toContain('grundriss');
		expect((await tun('erledigt', { art: 'grundriss' })).status).toBe(200);
		expect(await arten()).not.toContain('grundriss');
		expect((await tun('erledigt', { art: 'face_id' })).status).toBe(400);
	});
	it('Bescheid geben kann Hus nur über https und nicht in der Seitenleiste von Home Assistant, sehen lässt es sich überall', async () => {
		const titel = async (o: Parameters<typeof schritte_offen>[1]) => (await schritte_offen(ich, o))!.filter((x) => x.art === 'maschinen').map((x) => in_worten(x, 'Face ID').titel);
		vi.mocked(push_bereit).mockReturnValue(true);
		expect([await titel({ herkunft: HTTPS }), await titel({ herkunft: 'http://192.0.2.7:3200' }), await titel({ herkunft: HTTPS, in_ha: true })]).toEqual([['Bescheid, wenn die Wäsche fertig ist'], ['Sehen, wenn die Wäsche fertig ist'], ['Sehen, wenn die Wäsche fertig ist']]);
		vi.mocked(push_bereit).mockReturnValue(false);
		expect(await titel({ herkunft: HTTPS }), 'dem Server fehlen die Schlüssel').toEqual(['Sehen, wenn die Wäsche fertig ist']);
	});
	it.each([
		['alle', 'alles', 'sofort die Rolle „Alles“'],
		['alle', 'kind', 'sofort die Rolle „Kind“'],
		['eingeladen', 'alles', 'zum Zulassen']
	] as const)('wer über Home Assistant hereinkommt, hängt von Anmeldung und Rolle ab (%s, %s)', async (anmeldung, rolle, hinweis) => {
		ingress_konfig_setzen({ anmeldung, rolle });
		try {
			const schritt = (await schritte_offen(ich, { herkunft: HTTPS, in_ha: true }))!.find((x) => x.art === 'einladen')!;
			const text = in_worten(schritt, 'Passkey').neben;
			expect(text).toContain(hinweis);
			expect(text.includes('Zulassen')).toBe(anmeldung === 'eingeladen');
		} finally {
			ingress_konfig_setzen(undefined);
		}
	});
	it('soll Hus gar nichts öffnen, braucht es auch kein Face ID', async () => {
		await einstellung_setzen('nur_zeigen', '["oeffnen"]');
		await neu_bauen();
		expect(await arten()).not.toContain('face_id');
		await einstellung_setzen('nur_zeigen', null);
		await neu_bauen();
	});
	it('Face ID nur, wo es geht, wo es etwas zu öffnen gibt und solange es fehlt', async () => {
		expect(await arten('http://192.0.2.7:3200')).toEqual(expect.arrayContaining(['https']));
		expect([await arten('http://192.0.2.7:3200'), await arten('http://localhost:3200')].map((l) => [l!.includes('face_id'), l!.includes('https')])).toEqual([[false, true], [true, false]]);
		await db.insert(passkey).values({ id: 'x', benutzerId: ich.id, oeffentlich: new Uint8Array([1]), name: 'iPhone', seite: 'hus.example.net' });
		expect(await arten()).not.toContain('face_id');
		// Unter einer anderen Adresse gilt er nicht.
		expect(await arten('https://haus.example.org')).toContain('face_id');
		// Wer schon einen hat, ist nur gerade über das Heimnetz hier.
		expect(await arten('http://192.0.2.7:3200')).not.toContain('https');
		await db.delete(passkey);
	});
	it('eine Anzeige zählt weder als Einladung an eine Person noch als zweite Person', async () => {
		await einladung_anlegen(ich.id, 'anzeige');
		expect(await arten()).toContain('einladen');
		await db.delete(einladung);
		const wand = await person('Wand', { rolle: 'anzeige' });
		expect(await arten()).toContain('einladen');
		await db.delete(benutzer).where(eq(benutzer.id, wand.id));
	});
	it('ein abgelaufener Link hat niemanden eingeladen', async () => {
		await einladung_anlegen(ich.id, 'alles', new Date(Date.now() - 8 * 86_400_000));
		expect(await arten()).toContain('einladen');
		await db.delete(einladung);
	});
	it('offene Seiten, auch auf anderen Geräten, erfahren, dass etwas erledigt ist, und fragen dann neu', async () => {
		const strom = mithoeren(ereignisstrom(new AbortController().signal, { sitzung: null, person: 'x' }, async () => true, haus));
		await bis(() => strom.von('haus').length === 1);
		await tun('erledigt', { art: 'grundriss' });
		await bis(() => strom.von('haus').length === 2);
		await tun('aus');
		await bis(() => strom.von('haus').length === 3);
		await strom.schliessen();
	});
	it('ein offener Link genügt, eingeladen ist damit', async () => {
		await einladung_anlegen(ich.id, 'alles');
		expect(await arten()).not.toContain('einladen');
		await db.delete(einladung);
		expect(await arten()).toContain('einladen');
		const kind = await person('Ida', { rolle: 'kind' });
		ida = { hus_sitzung: (await sitzung_anlegen(kind.id)).id };
		expect(await arten()).not.toContain('einladen');
		await db.update(benutzer).set({ entferntAm: new Date() }).where(eq(benutzer.id, kind.id));
		expect(await arten()).toContain('einladen');
		await db.update(benutzer).set({ entferntAm: null }).where(eq(benutzer.id, kind.id));
	});
});

describe('Beim Aktualisieren', () => {
	const migration = () => db.execute(sql.raw(readFileSync(new URL('../drizzle/0007_erste_schritte.sql', import.meta.url), 'utf8')));
	it('sieht sie nicht, wer Hus schon benutzt, und ein leeres Hus bekommt sie', async () => {
		await migration();
		expect(await einstellung_lesen('erste_schritte')).toBe('aus');
		await einstellung_setzen('erste_schritte', null);
		const alle = await db.select().from(benutzer);
		await db.delete(benutzer);
		await migration();
		expect(await einstellung_lesen('erste_schritte')).toBeNull();
		await db.insert(benutzer).values(alle);
		for (const b of alle) (b.rolle === 'kind' ? ida : anna).hus_sitzung = (await sitzung_anlegen(b.id)).id;
	});
});

describe('Wer sie nicht mehr sehen will', () => {
	it('blendet sie für alle aus, und dabei bleibt es', async () => {
		expect((await tun('aus')).status).toBe(200);
		expect([await arten(), await einstellung_lesen('erste_schritte')]).toEqual([null, 'aus']);
		await tun('erledigt', { art: 'grundriss' });
		expect(await einstellung_lesen('erste_schritte')).toBe('aus');
	});
	it('Kinder sehen sie nicht und blenden nichts aus', async () => {
		expect((await tun('aus', {}, ida)).daten.fehler).toBe('Das dürfen nur die Erwachsenen.');
		expect(await einstellung_lesen('erste_schritte')).toBeNull();
	});
	it('Kaputtes in der Datenbank zählt wie nichts', async () => {
		for (const w of ['{', '{}', '["face_id",3]', 'null']) {
			await einstellung_setzen('erste_schritte', w);
			expect(await arten(), w).toContain('grundriss');
		}
	});
});

it('Einen Passkey braucht nur, wer etwas zu öffnen hat', () => {
	const mit = (...l: Geraet[]) => etwas_zu_oeffnen(h(l));
	expect([mit(g('light.flur', 'licht'), g('cover.kueche', 'rollladen'), g('scene.abend', 'szene')), mit(g('lock.haustuer', 'schloss')), mit(g('cover.garage', 'tor')), mit(g('script.heimkommen', 'szene', { freigabe: true }))]).toEqual([false, true, true, true]);
});

describe('In Worten', () => {
	const neben = (x: Schritt) => in_worten(x, 'Passkey').neben.replaceAll('\u00a0', ' ');
	it('zählt richtig', () => {
		expect(neben({ art: 'ohne_raum', zahlen: { licht: 6, rollladen: 1, klima: 1 } })).toBe('6 Lampen, 1 Rollladen und 1 Heizung fehlen deshalb in Hus');
		expect(neben({ art: 'ohne_raum', zahlen: { licht: 1 } })).toBe('1 Lampe fehlt deshalb in Hus');
		expect([in_worten({ art: 'maschinen', sorten: ['waschmaschine', 'spuelmaschine'] }, 'Passkey').titel, neben({ art: 'maschinen', sorten: ['waschmaschine', 'spuelmaschine'] }), in_worten({ art: 'maschinen', sorten: ['spuelmaschine'] }, 'Passkey').titel]).toEqual(['Bescheid, wenn die Wäsche fertig ist', 'Hus kann Waschmaschine und Spülmaschine erkennen', 'Bescheid, wenn das Geschirr fertig ist']);
		expect(neben({ art: 'tueren', namen: ['Hoftor'] })).toBe('Bei Hoftor ist Hus nicht sicher');
		expect(neben({ art: 'tueren', namen: ['Hoftor', 'Kellertür'] })).toBe('Bei Hoftor und Kellertür ist Hus nicht sicher');
		expect(neben({ art: 'tueren', namen: ['Hoftor', 'Kellertür', 'Luke'] })).toBe('Bei Hoftor, Kellertür und Luke ist Hus nicht sicher');
		expect(neben({ art: 'tueren', namen: ['Hoftor', 'Kellertür', 'Luke', 'Pforte'] })).toBe('Bei Hoftor, Kellertür und 2 weiteren ist Hus nicht sicher');
		expect(neben({ art: 'ohne_etage', etage: 'ohne', raeume: ['Büro'] })).toBe('Büro');
		expect(neben({ art: 'ohne_etage', etage: 'ohne', raeume: ['Büro', 'Diele'] })).toBe('Büro und Diele');
		expect(neben({ art: 'ohne_etage', etage: 'ohne', raeume: ['Büro', 'Diele', 'Küche'] })).toBe('Büro, Diele und Küche');
		expect(neben({ art: 'ohne_etage', etage: 'ohne', raeume: ['Büro', 'Diele', 'Küche', 'WC'] })).toBe('Büro, Diele und 2 weitere');
	});
	it('jeder Schritt führt auf eine Seite, die es gibt', () => {
		const seiten = Object.keys(import.meta.glob('../src/routes/**/+page.svelte')).map((p) => p.replace('../src/routes', '').replace('/+page.svelte', '').replace(/\[\w+\]/g, '[^/]+'));
		const alle: Schritt[] = [{ art: 'verbinden' }, { art: 'raeume' }, { art: 'ohne_raum', zahlen: { licht: 2 } }, { art: 'ohne_etage', etage: 'ohne', raeume: ['Büro'] }, { art: 'tueren', namen: ['Hoftor'] }, { art: 'grundriss', etage: 'eg' }, { art: 'face_id' }, { art: 'https' }, { art: 'maschinen', sorten: ['trockner'] }, { art: 'einladen' }];
		for (const x of alle) expect(seiten.some((p) => new RegExp(`^${p}$`).test(in_worten(x, 'Passkey').href.split(/[?#]/)[0])), x.art).toBe(true);
	});
});
