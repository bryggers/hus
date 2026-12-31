/** Hus als App in Home Assistant: wem die Köpfe geglaubt werden, wer hineinkommt, und dass jede Antwort den Pfad trägt. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { benutzer } from '#lib/server/db/schema';
import { antwort_fuer_ingress, direkte_origin_setzen, ha_benutzer_lesen, herkunft_pruefen, ingress_konfig_setzen, ingress_pfad_pruefen, link_fuer_andere, peer_ip_lesen, pfad_mit_basis, set_cookie_mit_basis } from '#lib/server/ingress';
import { leeren, person, rufen } from './hilfe';

const SUPERVISOR = '172.30.32.2';
const TOK = '/api/hassio_ingress/abc-123_X';
const HA = 'http://ha.test:8123';
const koepfe = (wer = 'anna', mehr: Record<string, string> = {}) => ({
	'x-ingress-path': TOK, 'x-remote-user-id': `id-${wer}`, 'x-remote-user-name': wer, 'x-remote-user-display-name': wer.charAt(0).toUpperCase() + wer.slice(1), 'x-remote-user-groups': 'system-users',
	'x-forwarded-host': 'ha.test:8123', 'x-forwarded-proto': 'http', ...mehr
});
const ha = (weg: string, o: Parameters<typeof rufen>[2] = {}, wer = 'anna', method = 'GET') => rufen(method, weg, { von: SUPERVISOR, herkunft: HA, ...o, kopf: { ...koepfe(wer), ...o.kopf } });
const name = (r: { kopf: Headers }) => r.kopf.get('x-benutzer');

beforeEach(async () => {
	vi.spyOn(console, 'log').mockImplementation(() => {});
	await leeren();
	konfig_setzen(konfig_bilden({}));
	ingress_konfig_setzen({ anmeldung: 'alle' });
});
afterEach(() => {
	ingress_konfig_setzen(undefined);
	direkte_origin_setzen(undefined);
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

describe('Wem Hus glaubt', () => {
	it('nur dem Supervisor, und nur wenn Ingress an ist', async () => {
		expect(name(await ha('/jetzt'))).toBe('Anna');
		expect(name(await ha('/jetzt', { von: `::ffff:${SUPERVISOR}` }))).toBe('Anna');
		expect((await ha('/jetzt', { von: '192.0.2.7' })).status).toBe(303);
		ingress_konfig_setzen({ aktiv: false, anmeldung: 'alle' });
		expect((await ha('/jetzt')).status).toBe(303);
	});
	it('ohne die Köpfe ist auch vom Supervisor aus niemand angemeldet', async () => {
		expect((await rufen('GET', '/jetzt', { von: SUPERVISOR })).status).toBe(303);
		expect((await rufen('GET', '/jetzt', { von: SUPERVISOR, kopf: { 'x-remote-user-id': 'id-anna' } })).status).toBe(303);
	});
	it('nimmt nur Pfade, die wie einer von Home Assistant aussehen', () => {
		expect(ingress_pfad_pruefen(`${TOK}/`)).toBe(TOK);
		for (const x of ['//boese.test', '/a/../b', '/a"b', '/a b', 'https://boese.test', '/a\\b', '/a//b', '/', '', null]) expect(ingress_pfad_pruefen(x), String(x)).toBe('');
	});
	it('wer am anderen Ende sitzt, sagt der Socket. Hat er keine Adresse mehr, ist es niemand Vertrautes, auch wenn eine Kopfzeile das behauptet', () => {
		const kopfzeile = () => SUPERVISOR;
		expect(peer_ip_lesen({ platform: { req: { socket: { remoteAddress: '192.0.2.7' } } }, getClientAddress: kopfzeile })).toBe('192.0.2.7');
		for (const req of [{ socket: { remoteAddress: undefined } }, { socket: undefined }, {}]) expect(peer_ip_lesen({ platform: { req }, getClientAddress: kopfzeile })).toBeNull();
		// Ohne Socket, in der Entwicklung und in Tests, sagt es SvelteKit.
		expect(peer_ip_lesen({ getClientAddress: kopfzeile })).toBe(SUPERVISOR);
	});
	it('Umlaute im Namen: Home Assistant schickt UTF-8, Node liest Latin-1', () => {
		const wie_node = (t: string) => Buffer.from(t, 'utf8').toString('latin1');
		const gelesen = (t: string) => ha_benutzer_lesen(new Headers(koepfe('anna', { 'x-remote-user-display-name': t })))!.anzeigename;
		expect([wie_node('Jörg Müller'), wie_node('Łukasz 🐈'), 'Anna', 'J\u00f6rg'].map(gelesen)).toEqual(['Jörg Müller', 'Łukasz 🐈', 'Anna', 'Jörg']);
	});
	it('wen Home Assistant nennt, der gilt, auch wenn noch ein anderes Cookie da ist', async () => {
		const ben = await person('Ben');
		const { id } = await sitzung_anlegen(ben.id);
		expect(name(await ha('/jetzt', { cookies: { hus_sitzung: id } }))).toBe('Anna');
	});
});

describe('Wer hineinkommt', () => {
	const alle = () => db.select().from(benutzer);

	it('bei „eingeladen“ das erste Konto, die anderen warten, bis jemand sie zulässt', async () => {
		ingress_konfig_setzen({ anmeldung: 'eingeladen' });
		expect(name(await ha('/jetzt'))).toBe('Anna');
		expect((await ha('/jetzt', {}, 'ben')).kopf.get('location')).toBe(`${TOK}/abgemeldet?ha=wartet`);
		await ha('/jetzt', {}, 'ben');
		expect(await alle()).toHaveLength(2);
		const { daten } = await ha('/einstellungen');
		expect(daten.wartend.map((p: { anzeigename: string }) => p.anzeigename)).toEqual(['Ben']);
		expect(daten.entfernt).toEqual([]);
		expect((await ha('/einstellungen', { aktion: 'person_zurueck', felder: { id: daten.wartend[0].id } }, 'anna', 'POST')).status).toBe(200);
		expect(name(await ha('/jetzt', {}, 'ben'))).toBe('Ben');
	});
	it('zwei zugleich in einem leeren Hus ergeben ein erstes Konto', async () => {
		ingress_konfig_setzen({ anmeldung: 'eingeladen' });
		const r = await Promise.all(['anna', 'ben', 'carla'].map((w) => ha('/jetzt', {}, w)));
		expect(r.filter((x) => x.status === 200)).toHaveLength(1);
	});
	it('wer entfernt wurde, bleibt draußen, auch bei „alle“', async () => {
		await ha('/jetzt');
		await ha('/jetzt', {}, 'ben');
		await db.update(benutzer).set({ entferntAm: new Date() }).where(eq(benutzer.haBenutzerId, 'id-ben'));
		expect((await ha('/jetzt', {}, 'ben')).status).toBe(303);
	});
	it('wer dort nur zusehen darf, kommt nicht herein: Hus dürfte sonst mehr als er', async () => {
		const r = await ha('/jetzt', { kopf: { 'x-remote-user-groups': 'system-read-only' } });
		expect(r.kopf.get('location')).toBe(`${TOK}/abgemeldet?ha=lesen`);
		expect(await alle()).toHaveLength(0);
		// Kennt Hus die Person von früher, hilft ihr das auch nicht.
		await ha('/jetzt');
		expect((await ha('/jetzt', { kopf: { 'x-remote-user-groups': 'system-read-only' } })).status).toBe(303);
	});
	it('neue fangen auf Wunsch als Kind an, das erste Konto nie', async () => {
		ingress_konfig_setzen({ anmeldung: 'alle', rolle: 'kind' });
		await ha('/jetzt');
		await ha('/jetzt', {}, 'ida');
		expect((await alle()).map((b) => [b.anzeigename, b.rolle])).toEqual([['Anna', 'alles'], ['Ida', 'kind']]);
	});
});

describe('Von welcher Seite eine Anfrage kommt', () => {
	const f = (origin: string | null, kopf: Record<string, string> = {}) => new Request('http://hus:3000/schalten', { method: 'POST', headers: { ...(origin ? { origin } : {}), ...kopf } });
	const url = new URL('https://hus.example.net/schalten');
	const weiter = { 'x-forwarded-host': 'ha.test:8123', 'x-forwarded-proto': 'http' };

	it('direkt zählt nur die eigene Adresse', () => {
		expect(herkunft_pruefen(f('https://hus.example.net'), url, '')).toBe('https://hus.example.net');
		for (const o of [null, 'null', 'https://boese.test', 'http://hus.example.net', HA]) expect(herkunft_pruefen(f(o, weiter), url, ''), String(o)).toBeNull();
	});
	it('in Home Assistant die von Home Assistant, auch hinter TLS, aber nicht umgekehrt', () => {
		expect(herkunft_pruefen(f(HA, weiter), url, TOK)).toBe(HA);
		expect(herkunft_pruefen(f('https://ha.test:8123', weiter), url, TOK)).toBe('https://ha.test:8123');
		expect(herkunft_pruefen(f(HA, { ...weiter, 'x-forwarded-proto': 'https' }), url, TOK)).toBeNull();
		for (const o of [null, 'null', 'https://boese.test', 'http://ha.test', 'https://hus.example.net']) expect(herkunft_pruefen(f(o, weiter), url, TOK), String(o)).toBeNull();
	});
	const hinter = (kopf: Record<string, string>, basis = TOK) => herkunft_pruefen(f(null, { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'haus.example.com', ...kopf }), url, basis);
	it('auch hinter einem Proxy, der den Namen ohne Port weiterreicht, wie nginx mit $host', () => {
		expect(hinter({ origin: 'https://haus.example.com:8443' })).toBe('https://haus.example.com:8443');
		expect(hinter({ origin: 'https://[fd00::1]:8443', 'x-forwarded-host': '[fd00::1]' })).toBe('https://[fd00::1]:8443');
		const fremd: Record<string, string>[] = [
			{ origin: 'https://boese.example:8443' },
			{ origin: 'https://haus.example.com.boese.example' },
			{ origin: 'http://haus.example.com:8443' },
			// Dieselbe Maschine, ein anderer Dienst. Sagt der Browser das, gilt es.
			{ origin: 'https://haus.example.com:9000', 'sec-fetch-site': 'same-site' }
		];
		expect(fremd.map((kopf) => hinter(kopf))).toEqual(fremd.map(() => null));
	});
	it('und hinter einem, der nur den inneren Namen nennt, wenn der Browser selbst sagt, dass es dieselbe Seite ist', () => {
		const innen = { origin: 'https://haus.example.com', 'x-forwarded-host': 'homeassistant:8123' };
		expect(hinter({ ...innen, 'sec-fetch-site': 'same-origin' })).toBe('https://haus.example.com');
		expect([hinter(innen), hinter({ ...innen, 'sec-fetch-site': 'cross-site' }), hinter({ ...innen, origin: 'null', 'sec-fetch-site': 'same-origin' }), hinter({ ...innen, 'sec-fetch-site': 'same-origin' }, '')]).toEqual([null, null, null, null]);
	});
	it('eine fremde Seite schaltet auch dort nichts', async () => {
		await ha('/jetzt');
		expect((await ha('/schalten', { herkunft: 'https://boese.test', body: { id: 'haus', was: 'licht_aus' } }, 'anna', 'POST')).status).toBe(403);
	});
});

describe('Antworten', () => {
	it('Weiterleitungen, Cookies und das JSON von SvelteKit bekommen den Pfad davor', async () => {
		const r = await antwort_fuer_ingress(new Response(null, { status: 303, headers: [['location', '/anmelden?weiter=%2F'], ['set-cookie', 'a=1; Path=/; HttpOnly'], ['set-cookie', 'b=2']] }), TOK, false);
		expect(r.headers.get('location')).toBe(`${TOK}/anmelden?weiter=%2F`);
		expect(r.headers.getSetCookie()).toEqual([`a=1; Path=${TOK}/; HttpOnly`, `b=2; Path=${TOK}/`]);
		const j = await antwort_fuer_ingress(Response.json({ type: 'redirect', location: '/jetzt' }), TOK, true);
		expect(await j.json()).toEqual({ type: 'redirect', location: `${TOK}/jetzt` });
	});
	it('fremde Ziele, Ströme und schon Passendes bleiben', async () => {
		expect(pfad_mit_basis(TOK, 'https://sso.test/auth')).toBe('https://sso.test/auth');
		expect(pfad_mit_basis(TOK, '//boese.test')).toBe('//boese.test');
		expect(pfad_mit_basis(TOK, `${TOK}/jetzt`)).toBe(`${TOK}/jetzt`);
		expect(set_cookie_mit_basis(`a=1; Path=${TOK}/`, TOK)).toBe(`a=1; Path=${TOK}/`);
		const strom = new Response('data: x\n\n', { headers: { 'content-type': 'text/event-stream' } });
		expect(await antwort_fuer_ingress(strom, TOK, false)).toBe(strom);
	});
	it('Links für andere gibt es nur mit einer Adresse, die auch andere öffnen können', async () => {
		const url = new URL('http://hus:3000/einstellungen');
		direkte_origin_setzen(null);
		expect(link_fuer_andere('/einladung/x', url, TOK)).toBeNull();
		await ha('/jetzt');
		expect((await ha('/einstellungen', { aktion: 'person_einladen' }, 'anna', 'POST')).daten.fehler).toContain('keine Adresse');
		direkte_origin_setzen('https://hus.example.net/');
		expect(link_fuer_andere('/einladung/x', url, TOK)).toBe('https://hus.example.net/einladung/x');
		expect((await ha('/einstellungen', { aktion: 'person_einladen' }, 'anna', 'POST')).daten.adresse).toMatch(/^https:\/\/hus\.example\.net\/einladung\/[\w-]{32}$/);
	});
});
