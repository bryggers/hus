/**
 * Der Weg zum Anbieter für OpenID Connect (lib/server/anbieter.ts): Jeder will das Secret woanders, mancher bietet an, was er dann nicht
 * erlaubt, und eine eigene Zertifizierungsstelle kennt Hus nicht von selbst. Aus Pleje, hier mit dem, was es nur in Hus gibt.
 */
import { eq } from 'drizzle-orm';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abgleichen, bild_holen } from '#lib/server/abgleich';
import { scopes_waehlen } from '#lib/server/anbieter';
import { oidc_sichern } from '#lib/server/anmeldung';
import { fehler_ins_log, fehler_text, grund_von } from '#lib/server/anmeldefehler';
import { anmeldung_konfig, konfig_setzen, type OidcKonfig } from '#lib/server/anmeldung_konfig';
import { anbieter_antwortet, anmeldung_abschliessen, anmeldung_beginnen, ansprueche_lesen, sitzung_anlegen, sitzung_pruefen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { benutzer, benutzerBild, sitzung, type Benutzer } from '#lib/server/db/schema';
import { einladung_anlegen } from '#lib/server/einladung';
import { bremse_zuruecksetzen } from '#lib/server/passwort';
import { keine_antwort, woran } from '#lib/server/woran';
import { anbieter } from './anbieter';
import { bis, leeren, person, rufen } from './hilfe';

const ICH = { sub: 'sub-anna', preferred_username: 'anna', name: 'Anna Beispiel', email: 'anna@example.net', groups: ['haushalt'] };
type Sso = Awaited<ReturnType<typeof anbieter>>;

let zeilen: string[] = [];
let offen: (() => unknown)[] = [];
beforeEach(async () => {
	await leeren();
	bremse_zuruecksetzen();
	zeilen = [];
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation((...was: unknown[]) => void zeilen.push(was.map(String).join(' ')));
});
afterEach(async () => {
	for (const zu of offen) await zu();
	offen = [];
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

const steht = async (o: Parameters<typeof anbieter>[1] = {}, wer: Record<string, unknown> = ICH) => {
	const a = await anbieter(wer, o);
	offen.push(a.zu);
	return a;
};
const einrichten = (issuer: string, mehr: Partial<OidcKonfig> = {}): OidcKonfig => {
	const oidc = { issuer, client_id: 'hus', client_secret: 'geheim', name: 'Mein SSO', anmeldung: 'alle' as const, gruppen: [], emails: [], gruppen_kind: [], gruppen_anzeige: [], gruppen_pflege: [], gruppen_gast: [], ...mehr };
	konfig_setzen({ lokal: true, oidc });
	return oidc;
};
/** Einmal zum Anbieter und zurück, wie im Browser. */
async function anmelden(a: Sso, cookies: Record<string, string> = {}, weg = '/anmelden/oidc') {
	const hin = await rufen('GET', weg, { cookies });
	const ziel = hin.kopf.get('location')!;
	if (!ziel.startsWith(a.wurzel)) return { wohin: ziel, cookies: hin.cookies, ziel: null };
	const r = await rufen('GET', a.zustimmen(ziel), { cookies: Object.fromEntries(hin.cookies) });
	return { wohin: r.kopf.get('location')!, cookies: r.cookies, ziel: new URL(ziel).searchParams };
}

describe('Wo er das Secret haben will', () => {
	it.each([false, true])('nur in der Kopfzeile, wie Authelia ab Werk (mit Aufforderung: %s): Es geht trotzdem, und beim nächsten Mal gleich so', async (aufforderung) => {
		const a = await steht({ nimmt: 'kopfzeile', absage: { aufforderung } });
		einrichten(a.issuer);
		expect((await anmelden(a)).wohin).toBe('/');
		expect(a.stand.ausgewiesen).toEqual(['formular', 'kopfzeile']);
		await anmelden(a);
		expect(a.stand.ausgewiesen).toEqual(['formular', 'kopfzeile', 'kopfzeile']);
	});
	it('im Formular: Hus fragt nur einmal', async () => {
		const a = await steht({ nimmt: 'formular' });
		einrichten(a.issuer);
		expect((await anmelden(a)).wohin).toBe('/');
		expect(a.stand.ausgewiesen).toEqual(['formular']);
	});
	it.each([{ aufforderung: false }, { aufforderung: true }, { error: 'unauthorized_client' }])('stimmt es nicht (%j), steht das auf der Fehlerseite und in der ersten Zeile im Log', async (absage) => {
		const a = await steht({ absage });
		einrichten(a.issuer, { client_secret: 'falsch' });
		expect((await anmelden(a)).wohin).toBe('/anmelden/fehler?grund=client');
		expect(a.stand.ausgewiesen).toEqual(['formular', 'kopfzeile']);
		if (!absage.aufforderung) expect(zeilen.find((z) => z.includes('Token-Tausch'))!.split('\n')[0]).toContain('Client authentication failed.');
		// Danach geht es vorn los, vielleicht stimmt es dann.
		einrichten(a.issuer);
		expect((await anmelden(a)).wohin).toBe('/');
	});
	it('kennt er die App auf dem zweiten Weg und lehnt dann den Code ab, liegt es nicht am Secret', async () => {
		const a = await steht({ nimmt: 'kopfzeile' });
		einrichten(a.issuer);
		a.stand.abgelaufen = true;
		expect((await anmelden(a)).wohin).toBe('/anmelden/fehler?grund=unbekannt');
		a.stand.abgelaufen = false;
		await anmelden(a);
		expect(a.stand.ausgewiesen).toEqual(['formular', 'kopfzeile', 'kopfzeile']);
	});
	it('auch beim täglichen Abgleich', async () => {
		const a = await steht({ nimmt: 'kopfzeile' });
		einrichten(a.issuer);
		await anmelden(a);
		const [anna] = await db.select().from(benutzer);
		konfig_setzen({ ...anmeldung_konfig() });
		a.stand.person = { ...ICH, name: 'Anna Neumann' };
		expect(await abgleichen(anna)).toBe(true);
		expect((await db.select().from(benutzer))[0].anzeigename).toBe('Anna Neumann');
	});
});

it('Beim Abmelden widerruft Hus das Refresh-Token dort, wo er das Secret haben will', async () => {
	for (const nimmt of ['formular', 'kopfzeile'] as const) {
		const a = await steht({ nimmt });
		einrichten(a.issuer);
		const { cookies } = await anmelden(a);
		expect(a.refresh.size, nimmt).toBe(1);
		// Nach einem Neustart weiß Hus nicht mehr, welcher Weg ging.
		konfig_setzen({ ...anmeldung_konfig() });
		await rufen('POST', '/abmelden', { cookies: Object.fromEntries(cookies) });
		expect(a.refresh.size, nimmt).toBe(0);
	}
});

describe('Beim Sichern in den Einstellungen', () => {
	let anna: Benutzer;
	beforeEach(async () => void (anna = await person('Anna', { oidcSub: null, oidcIssuer: null, passwortHash: 'x' })));
	const sichern = (issuer: string, client_secret: string | null = 'geheim') =>
		oidc_sichern({ issuer, client_id: 'hus', client_secret, name: 'SSO', scopes: '', anmeldung: 'eingeladen', gruppen: [], emails: [], gruppen_kind: [] }, anna).then(
			() => 'gesichert',
			(e) => (e as Error).message
		);

	it.each([{}, { nimmt: 'kopfzeile' as const }, { nimmt: 'formular' as const }, { absage: { aufforderung: true } }, { absage: { error: 'unauthorized_client' } }])('fällt ein falsches Secret gleich auf, das richtige geht (%j)', async (o) => {
		const a = await steht(o);
		expect(await sichern(a.issuer, 'völlig falsch')).toBe('Der Anbieter kennt diese Client-ID nicht, oder das Client-Secret stimmt nicht.');
		expect(anmeldung_konfig().oidc).toBeNull();
		expect(await sichern(a.issuer)).toBe('gesichert');
		expect((await anmelden(a)).wohin).toBe('/anmelden/fehler?grund=verboten');
	});
	it('fehlt es ganz, sagt Hus auch das, und ein öffentlicher Client braucht keins', async () => {
		expect(await sichern((await steht()).issuer, '')).toContain('oder er verlangt ein Client-Secret');
		expect(await sichern((await steht({ secret: '' })).issuer, '')).toBe('gesichert');
	});
	it('bekommt die App dort keine Refresh-Tokens, heißt das nicht, dass er sie nicht kennt', async () => {
		expect(await sichern((await steht({ ohne_refresh: true })).issuer)).toBe('gesichert');
	});
	it('kommt sein Zertifikat von einer eigenen Stelle, steht das da', async () => {
		vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed', { cause: Object.assign(new Error('unable to get local issuer certificate'), { code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }) }));
		expect(await sichern('https://auth.example.net')).toContain('NODE_EXTRA_CA_CERTS');
		expect(zeilen.join('\n')).toContain('unable to get local issuer certificate');
	});
});

describe('Er bietet mehr an, als er dieser App erlaubt', () => {
	const IMMER = ['openid', 'profile', 'email'];
	/** So verlangt es Authelia ab Werk. */
	const KNAPP = { erlaubt: [...IMMER, 'groups'] };
	/** Geht mit, wohin Hus schickt, bis es nicht mehr zum Anbieter führt. */
	async function bis_zum_schluss(a: Sso, cookies: Record<string, string> = {}, weg = '/anmelden/oidc') {
		const gefragt: (string | null)[] = [];
		for (let mal = 0; ; mal++) {
			const r = await anmelden(a, cookies, weg);
			if (r.ziel) gefragt.push(r.ziel.get('scope'));
			[cookies, weg] = [Object.fromEntries(r.cookies), r.wohin];
			if (!weg.startsWith('/anmelden/oidc') || mal > 3) return { wohin: weg, gefragt, cookies, prompt: r.ziel?.get('prompt') ?? null };
		}
	}

	it('fragt Hus ein zweites Mal ohne, und die Einladung reist mit', async () => {
		const a = await steht(KNAPP);
		einrichten(a.issuer, { anmeldung: 'eingeladen' });
		const { token } = await einladung_anlegen((await person('Ben')).id, 'kind');
		const r = await bis_zum_schluss(a, {}, `/anmelden/oidc?weiter=%2Fraeume&einladung=${token}`);
		expect(r).toMatchObject({ wohin: '/raeume', gefragt: ['openid profile email offline_access', 'openid profile email'] });
		expect((await sitzung_pruefen(r.cookies.hus_sitzung))!.benutzer).toMatchObject({ oidcSub: 'sub-anna', rolle: 'kind' });
	});
	it('auch, wenn sich jemand nur noch einmal ausweist: Es bleibt eine Bestätigung', async () => {
		const a = await steht(KNAPP);
		einrichten(a.issuer);
		const anna = await person('Anna', { oidcIssuer: `${a.issuer}/`, oidcSub: 'sub-anna' });
		const { id } = await sitzung_anlegen(anna.id, null, null);
		a.stand.angemeldet = Math.floor(Date.now() / 1000);
		const r = await bis_zum_schluss(a, { hus_sitzung: id }, '/anmelden/oidc?bestaetigen&weiter=%2Feinstellungen');
		expect(r).toMatchObject({ wohin: '/einstellungen', prompt: 'login' });
		expect((await sitzung_pruefen(id))!.bestaetigt_am).not.toBeNull();
		expect(await db.select().from(sitzung)).toHaveLength(1);
	});
	it('und wenn ein Konto mit Passwort sich verbindet', async () => {
		const a = await steht(KNAPP);
		einrichten(a.issuer);
		const anna = await person('Anna', { oidcIssuer: null, oidcSub: null, passwortHash: null });
		const cookies = { hus_sitzung: (await sitzung_anlegen(anna.id)).id };
		const beleg = (await rufen('POST', '/einstellungen', { aktion: 'konto_verbinden', cookies })).cookies.get('hus_verbinden')!;
		expect(beleg).toBeTruthy();
		expect((await bis_zum_schluss(a, { ...cookies, hus_verbinden: beleg }, '/anmelden/oidc?verbinden')).wohin).toBe('/einstellungen/anmeldung?verbunden');
		expect((await db.select().from(benutzer))[0]).toMatchObject({ id: anna.id, oidcSub: 'sub-anna' });
	});
	it('und ein Bildschirm an der Wand kommt ohne Zutun dort an', async () => {
		const a = await steht(KNAPP, { ...ICH, groups: ['anzeigen'] });
		await person('Ben');
		einrichten(a.issuer, { gruppen_anzeige: ['anzeigen'] });
		const r = await bis_zum_schluss(a, {}, '/anmelden/oidc?weiter=%2Fwand');
		expect(r).toMatchObject({ wohin: '/wand', gefragt: ['openid profile email groups offline_access', 'openid profile email groups'] });
		expect((await sitzung_pruefen(r.cookies.hus_sitzung))!.benutzer.rolle).toBe('anzeige');
	});
	it.each([
		['offline_access nicht, wie Authelia ab Werk', ['groups'], ['groups offline_access', 'groups']],
		['groups nicht, wie Keycloak, wenn es dort nur eine andere App darf', ['offline_access'], ['groups offline_access', 'groups', 'offline_access']],
		['beides nicht', [], ['groups offline_access', 'groups', 'offline_access', '']]
	])('Hus achtet auf Gruppen, und die App darf %s: Wer schon ein Konto hat, kommt trotzdem herein', async (_, erlaubt, gefragt) => {
		const a = await steht({ erlaubt: [...IMMER, ...erlaubt] });
		await person('Anna', { oidcIssuer: `${a.issuer}/`, oidcSub: 'sub-anna' });
		for (const liste of ['gruppen', 'gruppen_kind', 'gruppen_anzeige', 'gruppen_pflege', 'gruppen_gast']) {
			einrichten(a.issuer, { anmeldung: 'eingeladen', [liste]: ['eine'] });
			expect(await bis_zum_schluss(a), liste).toMatchObject({ wohin: '/', gefragt: gefragt.map((mehr) => [...IMMER, mehr].join(' ').trim()) });
		}
	});
	it('ohne die Gruppen kommt niemand Neues weiter als mit ihnen', async () => {
		const a = await steht({ erlaubt: IMMER }, { ...ICH, groups: undefined });
		const ben = await person('Ben');
		einrichten(a.issuer, { gruppen: ['haushalt'] });
		expect((await bis_zum_schluss(a)).wohin).toBe('/anmelden/fehler?grund=verboten');
		einrichten(a.issuer, { gruppen_kind: ['kinder'] });
		const r = await bis_zum_schluss(a, {}, `/anmelden/oidc?einladung=${(await einladung_anlegen(ben.id, 'alles')).token}`);
		expect((await sitzung_pruefen(r.cookies.hus_sitzung))!.benutzer.rolle).toBe('kind');
	});
	it('erlaubt er nicht einmal das Nötigste, ist irgendwann Schluss, ebenso bei einem erfundenen Link und festen Scopes', async () => {
		const a = await steht({ erlaubt: ['openid'] });
		einrichten(a.issuer);
		expect(await bis_zum_schluss(a)).toMatchObject({ wohin: '/anmelden/fehler?grund=scope', gefragt: ['openid profile email offline_access', 'openid profile email'] });
		einrichten(a.issuer, { gruppen: ['haushalt'] });
		expect(await bis_zum_schluss(a)).toMatchObject({ wohin: '/anmelden/fehler?grund=scope', gefragt: { length: 4 } });
		expect(await bis_zum_schluss(a, {}, '/anmelden/oidc?versuch=77')).toMatchObject({ wohin: '/anmelden/fehler?grund=scope', gefragt: { length: 1 } });
		expect((await rufen('GET', '/anmelden/rueckruf?error=invalid_scope&state=ausgedacht.0', { cookies: { hus_state: 'echt.0' } })).kopf.get('location')).toBe('/anmelden/fehler?grund=scope');
		einrichten(a.issuer, { scopes: ['openid', 'eigener'] });
		expect(await bis_zum_schluss(a)).toMatchObject({ wohin: '/anmelden/fehler?grund=scope', gefragt: ['openid eigener'] });
		expect((await rufen('GET', '/anmelden/fehler?grund=scope')).daten.text).toContain('invalid_scope');
	});
	it('was er nicht anbietet, danach fragt Hus nie: Keycloak lehnt einen Scope ab, den es dort nicht gibt', () => {
		const k = einrichten('https://sso.test', { gruppen: ['haushalt'] });
		expect([0, 1, 2, 3].map((versuch) => scopes_waehlen(k, [...IMMER, 'groups', 'offline_access'], versuch).slice(IMMER.join(' ').length + 1))).toEqual(['groups offline_access', 'groups', 'offline_access', '']);
		for (const angeboten of [IMMER, undefined]) expect(scopes_waehlen(k, angeboten)).toBe('openid profile email');
	});
});

describe('Er antwortet nicht', () => {
	const kaputt = (code: string) => vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed', { cause: Object.assign(new Error('Das Zertifikat passt nicht'), { code }) }));
	it('weil niemand da ist: Der Grund steht dabei', async () => {
		const a = await anbieter(ICH);
		await a.zu();
		einrichten(a.issuer);
		const f = await anmeldung_beginnen('https://hus.test/anmelden/rueckruf').catch((e) => e);
		expect([grund_von(f), f.message]).toEqual(['issuer', expect.stringMatching(/gescheitert: .*ECONNREFUSED/)]);
	});
	it.each([
		['UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'zertifikat'],
		['SELF_SIGNED_CERT_IN_CHAIN', 'zertifikat'],
		['DEPTH_ZERO_SELF_SIGNED_CERT', 'zertifikat'],
		// Hier hülfe die Datei der eigenen Stelle nicht.
		['CERT_HAS_EXPIRED', 'issuer'],
		['ERR_TLS_CERT_ALTNAME_INVALID', 'issuer']
	] as const)('Node meldet %s: Der Grund ist „%s“, auch bei einem Bildschirm an der Wand', async (code, grund) => {
		einrichten('https://auth.example.net');
		kaputt(code);
		for (const f of [await anmeldung_beginnen('https://hus.test/anmelden/rueckruf').catch((e) => e), await anbieter_antwortet().catch((e) => e)]) {
			expect(grund_von(f)).toBe(grund);
			expect(f.message).toContain(`Das Zertifikat passt nicht, ${code}`);
		}
		const u = { issuer: 'https://auth.example.net', name: 'Mein SSO', rueckruf: 'x' };
		if (grund === 'zertifikat') expect(fehler_text(grund, u)).toMatchObject({ text: expect.stringContaining('https://auth.example.net'), hilfe: expect.stringContaining('NODE_EXTRA_CA_CERTS') });
	});
	it('und auf der Fehlerseite steht, was zu tun ist', async () => {
		einrichten('https://auth.example.net');
		kaputt('DEPTH_ZERO_SELF_SIGNED_CERT');
		const { wohin } = await anmelden({ wurzel: 'https://auth.example.net' } as Sso);
		expect(wohin).toBe('/anmelden/fehler?grund=zertifikat');
		expect((await rufen('GET', wohin)).daten).toMatchObject({ titel: 'Zertifikat nicht anerkannt', hilfe: expect.stringContaining('NODE_EXTRA_CA_CERTS') });
	});
	it('die erste Zeile im Log sagt schon, woran es lag', async () => {
		einrichten('https://auth.example.net');
		kaputt('DEPTH_ZERO_SELF_SIGNED_CERT');
		await fehler_ins_log('Anmeldung nicht begonnen', await anmeldung_beginnen('https://hus.test/x').catch((e) => e));
		expect(zeilen[0].split('\n')[0]).toContain('DEPTH_ZERO_SELF_SIGNED_CERT');
	});
	it('unter einer eingetippten Adresse: niemand da, oder ein Zertifikat aus einer eigenen Stelle', () => {
		const weg = (code: string) => new TypeError('fetch failed', { cause: Object.assign(new Error(''), { code }) });
		expect(keine_antwort(weg('ECONNREFUSED'))).toBe('Unter dieser Adresse antwortet niemand.');
		expect(keine_antwort(weg('UNABLE_TO_GET_ISSUER_CERT_LOCALLY'))).toContain('NODE_EXTRA_CA_CERTS');
	});
	it('aus einer gescheiterten Abfrage kommen keine Werte ins Log', () => {
		expect(woran(Object.assign(new Error('Failed query: insert into x values ($1)\nparams: geheim'), { query: 'insert', params: ['geheim'], cause: new Error('duplicate key') }))).toBe('Datenbank, duplicate key');
	});
});

describe('Was er über jemanden sagt', () => {
	it('kommt von einem gesperrten Konto nur noch das sub, bleiben Name, E-Mail, Gruppen und Bild', async () => {
		const a = await steht();
		einrichten(a.issuer);
		await anmelden(a);
		const stand = async () => (await db.select({ name: benutzer.anzeigename, email: benutzer.email, gruppen: benutzer.gruppen }).from(benutzer))[0];
		const [anna] = await db.select().from(benutzer);
		a.stand.person = { sub: 'sub-anna' };
		expect(await abgleichen(anna)).toBe(true);
		expect(await stand()).toEqual({ name: 'Anna Beispiel', email: 'anna@example.net', gruppen: ['haushalt'] });
		expect(zeilen.join('\n')).toContain('nennt nur die Kennung');
		a.stand.person = { ...ICH, name: 'Anna Neumann', groups: [] };
		expect(await abgleichen(anna)).toBe(true);
		expect(await stand()).toEqual({ name: 'Anna Neumann', email: 'anna@example.net', gruppen: [] });
	});
	it('nennt er Gruppen, aber keinen Namen, gelten die Gruppen, und der Name bleibt: Daran hängt, wer die Pflege sieht', async () => {
		const a = await steht({}, { ...ICH, groups: ['pflege'] });
		einrichten(a.issuer);
		await anmelden(a);
		const [anna] = await db.select().from(benutzer);
		expect(anna.gruppen).toEqual(['pflege']);
		const danach = async (nennt: Record<string, unknown>) => {
			a.stand.person = { sub: 'sub-anna', ...nennt };
			expect(await abgleichen(anna)).toBe(true);
			return (await db.select({ name: benutzer.anzeigename, email: benutzer.email, gruppen: benutzer.gruppen }).from(benutzer))[0];
		};
		expect(await danach({ email: 'neu@example.net', groups: [] })).toEqual({ name: 'Anna Beispiel', email: 'neu@example.net', gruppen: [] });
		expect(await danach({ groups: ['pflege'] })).toMatchObject({ name: 'Anna Beispiel', gruppen: ['pflege'] });
		expect(await danach({ email: 'neu@example.net' })).toEqual({ name: 'Anna Beispiel', email: 'neu@example.net', gruppen: null });
	});
	it.each([[false, false], ['false', false], [true, true], ['true', true], [undefined, true]])('email_verified: %j gilt als bestätigt: %s', (email_verified, bestaetigt) => {
		expect(ansprueche_lesen({ sub: 's', email: 'anna@example.net', email_verified }).email_bestaetigt).toBe(bestaetigt);
	});
	it('eine unbestätigte Adresse öffnet deshalb keine Tür', async () => {
		const a = await steht({}, { ...ICH, email_verified: 'false' });
		await person('Ben');
		einrichten(a.issuer, { anmeldung: 'eingeladen', emails: ['@example.net'] });
		expect((await anmelden(a)).wohin).toBe('/anmelden/fehler?grund=verboten');
		a.stand.person = { ...ICH, email_verified: 'true' };
		expect((await anmelden(a)).wohin).toBe('/');
	});
	it('trägt jemand einen anderen Anbieter ein, während Hus den alten noch kennenlernt, geht es zum neuen, auch beim nächsten Mal', async () => {
		let los!: () => void;
		const alt = await steht({ erst: new Promise<void>((f) => (los = f)) });
		const neu = await steht();
		einrichten(alt.issuer);
		const unterwegs = anmeldung_beginnen('https://hus.test/anmelden/rueckruf');
		await bis(() => alt.stand.gesehen.length > 0);
		einrichten(neu.issuer);
		los();
		for (const { ziel } of [await unterwegs, await anmeldung_beginnen('https://hus.test/anmelden/rueckruf')]) expect(new URL(ziel).origin).toBe(neu.wurzel);
	});
	it('trägt währenddessen jemand einen anderen Anbieter ein, zählt es nicht: Dort wäre dieselbe Kennung jemand Fremdes', async () => {
		const a = await steht();
		einrichten(a.issuer);
		const b = await anmeldung_beginnen('https://hus.test/anmelden/rueckruf');
		const zurueck = new URL(a.zustimmen(b.ziel), 'https://hus.test');
		const echt = globalThis.fetch;
		vi.spyOn(globalThis, 'fetch').mockImplementation(async (was, o) => {
			const r = await echt(was, o);
			if (String(was).endsWith('/token')) einrichten('https://anders.example.net');
			return r;
		});
		expect(grund_von(await anmeldung_abschliessen(zurueck, b.code_verifier, b.state).catch((e) => e))).toBe('abgelaufen');
	});
});

describe('Das Profilbild', () => {
	const bilder = async (antwort: Parameters<typeof createServer>[1]) => {
		const s = createServer(antwort!);
		await new Promise<void>((f) => s.listen(0, '127.0.0.1', f));
		offen.push(() => (s.closeAllConnections(), s.close()));
		return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
	};
	it('ein Anbieter im Internet führt damit nicht ins Haus', async () => {
		const geholt: string[] = [];
		const kamera = await bilder((q, r) => (geholt.push(q.url!), r.writeHead(200, { 'content-type': 'image/jpeg' }).end('bild')));
		einrichten('https://203.0.113.10');
		const anna = await person('Anna', { oidcIssuer: 'https://203.0.113.10/', oidcSub: 'x' });
		expect(await bild_holen(anna.id, `${kamera}/relay/0?turn=on`)).toBe('fehler');
		expect(geholt).toEqual([]);
		expect(await db.select().from(benutzerBild)).toEqual([]);
		// Steht er selbst im Haus, darf es auch dort liegen.
		einrichten('http://127.0.0.1:9');
		expect(await bild_holen(anna.id, `${kamera}/anna.jpg`)).toBe('neu');
	});
	it('antwortet dort niemand, hält das die Anmeldung nicht auf', async () => {
		let aufgegeben = false;
		const stumm = await bilder((q) => void q.on('close', () => (aufgegeben = true)));
		const a = await steht({}, { ...ICH, picture: `${stumm}/anna.jpg` });
		einrichten(a.issuer);
		expect((await anmelden(a)).wohin).toBe('/');
		expect(aufgegeben, 'im Hintergrund fragt Hus noch').toBe(false);
	});
	it('kommt es gleich, ist es beim ersten Blick da', async () => {
		const flott = await bilder((_, r) => void r.writeHead(200, { 'content-type': 'image/png' }).end('bild'));
		const a = await steht({}, { ...ICH, picture: `${flott}/anna.png` });
		einrichten(a.issuer);
		await anmelden(a);
		expect((await db.select().from(benutzerBild).where(eq(benutzerBild.mime, 'image/png')))).toHaveLength(1);
	});
});
