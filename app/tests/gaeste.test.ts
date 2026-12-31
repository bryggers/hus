/**
 * Gäste (OIDC_GRUPPEN_GAST): Ist der Gäste-Modus aus, sehen sie nur, dass zu ist. Die Wege kommen aus den Dateien: Kommt einer
 * dazu, ist er für sie zu, ohne dass jemand daran denkt.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import einrichtung from '../werkzeuge/spielhaus.json';
import { LEER } from '#lib/haus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { benutzer, geraet, pushAnmeldung, raum, zugang } from '#lib/server/db/schema';
import { ist_gast } from '#lib/server/gaeste';
import { TAKT } from '#lib/server/ha/leitung';
import { haus, haus_beenden, verbinden } from '#lib/server/haus';
import { oidc_zulassen } from '#lib/server/konten';
import { an_person } from '#lib/server/push';
import { load as ganz_oben } from '../src/routes/+layout.server';
import { bis, leeren, person, rufen } from './hilfe';

const versendet = vi.hoisted(() => vi.fn(async () => ({ statusCode: 201 })));
vi.mock('web-push', async (echt) => ({ ...((await echt()) as object), sendNotification: versendet, setVapidDetails: () => {} }));
vi.mock('./umgebung', async (echt) => ({ ...((await echt()) as object), VAPID_PUBLIC_KEY: 'a', VAPID_PRIVATE_KEY: 'b', VAPID_SUBJECT: 'mailto:hus@example.net' }));

const MODUS = 'input_boolean.gaeste';
const sonst = { ...TAKT };
let s: Spielhaus;
const kekse: Record<string, Record<string, string>> = {};
const ids: Record<string, string> = {};
const holen = (weg: string, wer = 'gast', o: Parameters<typeof rufen>[2] = {}) => rufen('GET', weg, { cookies: kekse[wer], ...o });
async function modus(an: boolean) {
	s.setzen(MODUS, an ? 'on' : 'off');
	await bis(() => haus().geraete[MODUS]?.an === an);
}

beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test', OIDC_CLIENT_ID: 'hus', OIDC_ANMELDUNG: 'alle', LOKALE_KONTEN: true, OIDC_GRUPPEN_GAST: ['gaeste'] }));
	Object.assign(TAKT, { puls: 300 });
	await leeren();
	s = await spielhaus({ tempo: 0.02, zeit: 'abend' });
	for (const [wer, name, werte] of [
		['anna', 'Anna Beispiel', { gruppen: ['haushalt'] }],
		['kind', 'Ida', { rolle: 'kind', gruppen: ['haushalt'] }],
		['gast', 'Gerd Beispiel', { rolle: 'kind', gruppen: ['gaeste'] }]
	] as const) {
		ids[wer] = (await person(name, { ...werte, gruppen: [...werte.gruppen] })).id;
		kekse[wer] = { hus_sitzung: (await sitzung_anlegen(ids[wer])).id };
	}
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	for (const [id, w] of Object.entries(einrichtung.raeume)) await db.insert(raum).values({ id, ...w });
	for (const [id, w] of Object.entries(einrichtung.geraete)) await db.insert(geraet).values({ id, ...w } as typeof geraet.$inferInsert);
	await verbinden();
	await bis(() => haus().leitung === 'ja');
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	Object.assign(TAKT, sonst);
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
beforeEach(() => modus(false));
afterEach(() => versendet.mockClear());

const weg = (datei: string) => datei.replace('../src/routes', '').replace(/\/\+(page|server)(\.server)?\.(svelte|ts)$/, '') || '/';
const seiten = Object.keys(import.meta.glob('../src/routes/**/+page.svelte')).map(weg);
const wege = Object.entries(import.meta.glob<Record<string, unknown>>('../src/routes/**/+server.ts')).map(([datei, laden]) => ({ weg: weg(datei), laden }));
/** Wohin auch kommt, wer gar nicht angemeldet ist, oder nur ein Programm mit Schlüssel. */
const OFFEN = /^\/(anmelden|abmelden|abgemeldet|einrichten|einladung|passwort|gesundheit|manifest\.webmanifest|api|metrics)(\/|$)/;
const adresse = (w: string) => w.replace(/\[[^\]]+\]/g, 'x');

describe('Der Gäste-Modus ist aus', () => {
	it.each(seiten.filter((w) => !OFFEN.test(w) && w !== '/gast'))('%s führt nach /gast', async (w) => {
		for (const daten of [undefined, 'alle', 'rahmen', 'seite'] as const) {
			const a = await holen(adresse(w), 'gast', { daten });
			expect([a.status, a.kopf.get('location'), a.daten], daten).toEqual([303, '/gast', null]);
		}
	});
	it('und alles andere ist zu, auch das Schalten', async () => {
		const erlaubt: string[] = [];
		for (const { weg: w, laden } of wege.filter((x) => !OFFEN.test(x.weg))) {
			for (const art of Object.keys(await laden()).filter((x) => /^[A-Z]+$/.test(x))) {
				const a = await rufen(art, adresse(w), { cookies: kekse.gast, ...(art === 'GET' ? {} : { body: { id: 'light.sofa', was: 'an' } }) });
				if (a.status === 200) erlaubt.push(`${art} ${w}`);
				else if (a.status === 303) expect(a.kopf.get('location'), w).toBe('/gast');
				else expect(a.status, `${art} ${w}`).toBe(403);
			}
		}
		expect(erlaubt).toEqual(['GET /gast/frei']);
		expect((await rufen('POST', '/einstellungen', { cookies: kekse.gast, aktion: 'name' })).status).toBe(403);
	});
	it('Der Rahmen bringt vom Haus nichts mit, auch nicht auf den offenen Seiten', async () => {
		const [b] = await db.select().from(benutzer).where(eq(benutzer.id, ids.gast));
		const d = await ganz_oben({ request: new Request('https://example.net/'), locals: { benutzer: b, ingressPfad: '' }, depends: () => {}, cookies: { get: () => undefined } } as never);
		expect(d).toMatchObject({ benutzer: null, haus: LEER, gesichter: {} });
	});
	it('Die Seite nennt den Gast und wer aufmachen kann, sonst nichts', async () => {
		const a = await holen('/gast');
		expect([a.status, a.daten]).toEqual([200, { name: 'Gerd', wer: ['Anna'] }]);
		expect((await holen('/gast/frei')).daten).toEqual({ frei: false });
	});
	it('Wer im Haus wohnt, merkt nichts davon', async () => {
		for (const wer of ['anna', 'kind']) {
			expect((await holen('/jetzt', wer)).status, wer).toBe(200);
			expect((await holen('/gast', wer)).kopf.get('location'), wer).toBe('/jetzt');
		}
	});
	it('Mitteilungen kommen erst wieder, wenn er an ist', async () => {
		for (const wer of ['gast', 'anna']) await db.insert(pushAnmeldung).values({ benutzerId: ids[wer], endpunkt: `https://push.example.net/${wer}`, p256dh: 'x', auth: 'y' } as typeof pushAnmeldung.$inferInsert);
		expect((await an_person(ids.gast, { titel: 'Probe' })).geraete).toBe(0);
		expect((await an_person(ids.anna, { titel: 'Probe' })).angekommen).toBe(1);
		await modus(true);
		expect((await an_person(ids.gast, { titel: 'Probe' })).angekommen).toBe(1);
	});
});

describe('Der Gäste-Modus geht an und aus', () => {
	it('Mit derselben Anmeldung geht es weiter: Licht ja, den Modus selbst nicht', async () => {
		await modus(true);
		expect((await holen('/jetzt')).status).toBe(200);
		expect((await holen('/gast')).kopf.get('location')).toBe('/jetzt');
		expect((await rufen('POST', '/schalten', { cookies: kekse.gast, body: { id: 'light.sofa', was: 'an' } })).status).toBe(200);
		const a = await rufen('POST', '/schalten', { cookies: kekse.gast, body: { id: MODUS, was: 'aus' } });
		expect([a.status, a.daten.fehler]).toEqual([400, 'Das dürfen nur die Erwachsenen.']);
	});
	it('Geht er aus, endet eine offene Leitung sofort, ohne noch etwas zu verraten', async () => {
		await modus(true);
		const lesen = async (wer: string) => {
			const l = (await holen('/live', wer)).antwort.body!.pipeThrough(new TextDecoderStream()).getReader();
			const o = { text: '', zu: false, ende: () => l.cancel() };
			void (async () => {
				for (;;) {
					const { done, value } = await l.read();
					if (done) return void (o.zu = true);
					o.text += value;
				}
			})();
			await bis(() => o.text.includes('event: haus'));
			return o;
		};
		const [gast, anna] = [await lesen('gast'), await lesen('anna')];
		await modus(false);
		await bis(() => gast.zu);
		expect(gast.text.slice(gast.text.lastIndexOf('event: '))).toMatch(/^event: zu\n/);
		expect(gast.text).not.toMatch(/"zweck":"gaeste"[^}]*"an":false/);
		await bis(() => /"zweck":"gaeste"[^}]*"an":false/.test(anna.text));
		expect(anna.zu).toBe(false);
		await anna.ende();
	});
	it('Meldet er sich nicht, ist zu', async () => {
		await modus(true);
		s.setzen(MODUS, 'unavailable');
		await bis(() => haus().geraete[MODUS]?.weg === true);
		expect((await holen('/jetzt')).kopf.get('location')).toBe('/gast');
	});
	it('Nach einem Abbruch dürfen Gäste erst wieder herein, wenn Home Assistant den Schalter erneut als an meldet', async () => {
		await modus(true);
		s.abreissen();
		await bis(() => haus().leitung === 'getrennt');
		expect((await holen('/jetzt')).kopf.get('location')).toBe('/gast');
		expect((await holen('/gast/frei')).daten).toEqual({ frei: false });
		await bis(() => haus().leitung === 'ja');
		expect((await holen('/gast/frei')).daten).toEqual({ frei: true });
	});
});

describe('Wer ein Gast ist', () => {
	const b = (werte: object) => ({ rolle: 'kind' as const, oidcIssuer: 'https://sso.test/', gruppen: ['gaeste'], ...werte });
	it('sagt die Gruppe beim Anbieter, auch wenn er inzwischen alles darf', () => {
		expect(ist_gast(b({}))).toBe(true);
		expect(ist_gast(b({ rolle: 'alles' }))).toBe(true);
		expect(ist_gast(b({ gruppen: ['haushalt'] }))).toBe(false);
		expect(ist_gast(b({ rolle: 'anzeige' }))).toBe(false);
		expect(ist_gast(b({ oidcIssuer: 'https://andere.test/' }))).toBe(false);
	});
	it('Kennt Hus die Gruppen nicht, gilt ein Kind als Gast, Erwachsene nicht', () => {
		expect(ist_gast(b({ gruppen: null }))).toBe(true);
		expect(ist_gast(b({ gruppen: null, rolle: 'alles' }))).toBe(false);
	});
	it('Beim ersten Anmelden fängt er als Kind an, auch ohne OIDC_GRUPPEN_KIND', async () => {
		const neu = await oidc_zulassen({ issuer: 'https://sso.test/', sub: 'neu', benutzername: 'neu', anzeigename: 'Neu', email: null, email_bestaetigt: false, bild_url: null, gruppen: ['gaeste'] } as never);
		expect(neu.rolle).toBe('kind');
	});
});
