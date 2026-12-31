/** OpenID Connect aus den Einstellungen: eintragen, Konto verbinden, nie jemanden aussperren. Gegen einen kleinen Anbieter (anbieter.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { anmeldung_laden, anmeldung_stand, oidc_sichern } from '#lib/server/anmeldung';
import { anmeldung_konfig, konfig_aus_zeile, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { abgleichen } from '#lib/server/abgleich';
import { scopes_waehlen } from '#lib/server/anbieter';
import { sitzung_anlegen, sitzung_pruefen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { anmeldung, benutzer, sitzung, type Benutzer } from '#lib/server/db/schema';
import { einladung_anlegen } from '#lib/server/einladung';
import { bremse_zuruecksetzen, passwort_hashen } from '#lib/server/passwort';
import { person_entfernen } from '#lib/server/personen';
import { anbieter } from './anbieter';
import { bis, leeren, person, rufen } from './hilfe';
import { OIDC_GRUPPEN_PFLEGE } from './umgebung';

const PASSWORT = 'ein langes Passwort';
const ICH = { sub: 'sub-anna', preferred_username: 'anna.m', name: 'Anna M.', email: 'anna@example.net' };
let sso: Awaited<ReturnType<typeof anbieter>>;
let anna: Benutzer;
let keks: Record<string, string>;

const eingabe = (mehr: Record<string, unknown> = {}) => ({ issuer: sso.issuer, client_id: 'hus', client_secret: 'geheim' as string | null, name: 'Mein SSO', scopes: '', anmeldung: 'eingeladen' as const, gruppen: [], emails: [], gruppen_kind: [], ...mehr });
const seite = (aktion: string, felder: Record<string, string> = {}, wer = keks) => rufen('POST', '/einstellungen/anmeldung', { aktion, felder, cookies: wer });
const formular = (mehr: Record<string, string> = {}) => ({ issuer: sso.issuer, client_id: 'hus', client_secret: 'geheim', name: 'Mein SSO', bestaetigung: PASSWORT, ...mehr });

/** Ein Browser geht zum Anbieter und kommt zurück. */
async function ueber_sso(cookies: Record<string, string> = {}, weg = '/anmelden/oidc') {
	const hin = await rufen('GET', weg, { cookies });
	const ziel = hin.kopf.get('location')!;
	if (!ziel.startsWith(sso.wurzel)) return { wohin: ziel, cookies: hin.cookies, prompt: null };
	const r = await rufen('GET', sso.zustimmen(ziel), { cookies: Object.fromEntries(hin.cookies) });
	return { wohin: r.kopf.get('location')!, cookies: r.cookies, prompt: new URL(ziel).searchParams.get('prompt') };
}

beforeEach(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	await leeren();
	konfig_setzen(undefined);
	bremse_zuruecksetzen();
	sso = await anbieter(ICH, { pfad: '/hus/' });
	anna = await person('Anna', { oidcSub: null, oidcIssuer: null, passwortHash: await passwort_hashen(PASSWORT) });
	keks = { hus_sitzung: (await sitzung_anlegen(anna.id)).id };
});
afterEach(async () => {
	await sso.zu();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

describe('Eintragen', () => {
	it('prüft den Anbieter, sichert und gilt sofort, das Secret kommt nicht zurück', async () => {
		expect((await seite('oidc', formular())).status).toBe(200);
		expect(anmeldung_konfig()).toMatchObject({ lokal: true, oidc: { issuer: sso.issuer, name: 'Mein SSO' } });
		const { daten } = await rufen('GET', '/einstellungen/technik', { cookies: keks });
		expect(daten.zugang).toMatchObject({ eigene: true, lokal: true, verbunden: false, rueckruf: 'https://hus.test/anmelden/rueckruf', oidc: { mit_secret: true } });
		expect(JSON.stringify(daten)).not.toContain('geheim');
		expect((await rufen('GET', '/anmelden')).daten.oidc.name).toBe('Mein SSO');
	});
	it('nimmt die Adresse mit und ohne Schrägstrich, ohne https:// und mit dem ganzen Pfad des Dokuments', async () => {
		for (const issuer of [sso.issuer.replace(/\/$/, ''), `${sso.issuer}.well-known/openid-configuration`]) {
			await oidc_sichern(eingabe({ issuer }), anna);
			expect(anmeldung_konfig().oidc!.issuer).toBe(sso.issuer);
		}
		for (const issuer of ['', 'nichts mit adresse', 'ftp://sso.test', 'https://ich:geheim@sso.test/']) await expect(oidc_sichern(eingabe({ issuer }), anna), issuer).rejects.toThrow('Adresse des Anbieters');
	});
	it('was nicht antwortet oder kein PKCE kann, wird nicht gesichert', async () => {
		await expect(oidc_sichern(eingabe({ issuer: `${sso.wurzel}/woanders/` }), anna)).rejects.toThrow('antwortet kein OpenID-Connect-Anbieter');
		const alt = await anbieter(ICH, { pkce: ['plain'] });
		await expect(oidc_sichern(eingabe({ issuer: alt.issuer }), anna)).rejects.toThrow('PKCE');
		await alt.zu();
		expect(await db.select().from(anmeldung)).toEqual([]);
	});
	it('das alte Secret geht an keinen anderen Anbieter', async () => {
		await oidc_sichern(eingabe(), anna);
		const boese = await anbieter(ICH);
		await expect(oidc_sichern(eingabe({ issuer: boese.issuer, client_secret: null }), anna)).rejects.toThrow('auch das Client-Secret');
		await expect(oidc_sichern(eingabe({ client_id: 'anders', client_secret: null }), anna)).rejects.toThrow('auch das Client-Secret');
		expect(boese.stand.gesehen.join()).not.toContain('geheim');
		await boese.zu();
		// Derselbe Anbieter, nur ein anderer Name: Es bleibt.
		await oidc_sichern(eingabe({ client_secret: null, name: 'Neu' }), anna);
		expect(anmeldung_konfig().oidc).toMatchObject({ client_secret: 'geheim', name: 'Neu' });
	});
	it('antwortet der Anbieter erst, wenn die Person schon entfernt ist, trägt er sich nicht mehr ein', async () => {
		const ben = await person('Ben', { oidcSub: null, oidcIssuer: null, passwortHash: await passwort_hashen(PASSWORT) });
		let los!: () => void;
		const eigener = await anbieter({ sub: 'x' }, { erst: new Promise<void>((f) => (los = f)) });
		const offen = seite('oidc', formular({ issuer: eigener.issuer, anmeldung: 'alle' }), { hus_sitzung: (await sitzung_anlegen(ben.id)).id });
		await bis(() => eigener.stand.gesehen.length > 0);
		await person_entfernen(ben.id, anna.id);
		los();
		expect((await offen).daten.fehler).toContain('nicht mehr zu den Erwachsenen');
		expect(anmeldung_konfig().oidc).toBeNull();
		await eigener.zu();
	});
	it('nur Erwachsene, und nur mit Bestätigung', async () => {
		const ida = { hus_sitzung: (await sitzung_anlegen((await person('Ida', { rolle: 'kind' })).id)).id };
		expect((await seite('oidc', formular(), ida)).daten.fehler).toContain('Erwachsenen');
		const { bestaetigung: _, ...ohne } = formular();
		expect((await seite('oidc', ohne)).daten).toEqual({ fehler: '', frage: { art: 'passwort' } });
		expect((await seite('oidc', formular({ bestaetigung: 'geraten' }))).daten.fehler).toBe('Das Passwort stimmt nicht.');
		expect(anmeldung_konfig().oidc).toBeNull();
	});
});

describe('Konto verbinden', () => {
	beforeEach(async () => void (await oidc_sichern(eingabe(), anna)));

	it('ohne Verbinden kennt der Anbieter hier niemanden', async () => {
		expect((await ueber_sso()).wohin).toBe('/anmelden/fehler?grund=verboten');
	});
	it('danach meldet beides dasselbe Konto an, der Benutzername bleibt', async () => {
		const r = await rufen('POST', '/einstellungen', { aktion: 'konto_verbinden', felder: { bestaetigung: PASSWORT }, cookies: keks });
		expect(r.status).toBe(200);
		const s = await ueber_sso(Object.fromEntries(r.cookies), '/anmelden/oidc?verbinden');
		expect(s).toMatchObject({ wohin: '/einstellungen/anmeldung?verbunden', prompt: 'login' });
		expect(s.cookies.has('hus_verbinden')).toBe(false);
		const neu = await ueber_sso();
		expect(neu.wohin).toBe('/');
		expect((await sitzung_pruefen(neu.cookies.get('hus_sitzung')!))!.benutzer).toMatchObject({ id: anna.id, benutzername: 'anna', anzeigename: 'Anna M.', oidcSub: 'sub-anna' });
		expect(await db.select().from(benutzer)).toHaveLength(1);
	});
	it('ohne Bestätigung gibt es keinen Beleg, und ein fremder gilt nicht', async () => {
		expect((await rufen('POST', '/einstellungen', { aktion: 'konto_verbinden', cookies: keks })).daten.frage).toEqual({ art: 'passwort' });
		expect((await ueber_sso(keks, '/anmelden/oidc?verbinden')).wohin).toBe('/');
		expect((await ueber_sso({ ...keks, hus_verbinden: 'erfunden' }, '/anmelden/oidc?verbinden')).wohin).toBe('/anmelden/fehler?grund=abgelaufen');
		// Annas Beleg in Bens Browser.
		const beleg = (await rufen('POST', '/einstellungen', { aktion: 'konto_verbinden', felder: { bestaetigung: PASSWORT }, cookies: keks })).cookies.get('hus_verbinden')!;
		const ben = (await sitzung_anlegen((await person('Ben')).id)).id;
		expect((await ueber_sso({ hus_sitzung: ben, hus_verbinden: beleg }, '/anmelden/oidc?verbinden')).wohin).toBe('/anmelden/fehler?grund=abgelaufen');
	});
	it('gehört die Identität schon jemandem, bleibt sie dort, außer er wurde entfernt', async () => {
		const zweites = await person('Doppelt', { oidcIssuer: sso.issuer, oidcSub: 'sub-anna' });
		const verbinden = async () => ueber_sso(Object.fromEntries((await rufen('POST', '/einstellungen', { aktion: 'konto_verbinden', felder: { bestaetigung: PASSWORT }, cookies: keks })).cookies), '/anmelden/oidc?verbinden');
		expect((await verbinden()).wohin).toBe('/anmelden/fehler?grund=vergeben');
		await person_entfernen(zweites.id, anna.id);
		expect((await verbinden()).wohin).toBe('/einstellungen/anmeldung?verbunden');
	});
});

describe('Bist du es? Noch einmal beim Anbieter', () => {
	const jetzt = () => Math.floor(Date.now() / 1000);
	const bestaetigt = async (id = keks.hus_sitzung) => (await sitzung_pruefen(id))!.bestaetigt_am;
	const hin = () => ueber_sso(keks, '/anmelden/oidc?bestaetigen&weiter=%2Feinstellungen');
	beforeEach(async () => {
		await oidc_sichern(eingabe(), anna);
		await db.update(benutzer).set({ oidcIssuer: sso.issuer, oidcSub: 'sub-anna', passwortHash: null }).where(eq(benutzer.id, anna.id));
		await db.update(sitzung).set({ bestaetigtAm: null });
	});

	it('bittet ihn, neu zu fragen, und kommt auf dieselbe Seite zurück, ohne neue Sitzung', async () => {
		sso.stand.angemeldet = jetzt();
		const r = await hin();
		expect(r).toMatchObject({ wohin: '/einstellungen', prompt: 'login' });
		expect(r.cookies.get('hus_sitzung')).toBe(keks.hus_sitzung);
		expect(r.cookies.has('hus_bestaetigen')).toBe(false);
		expect(Date.now() - (await bestaetigt())!.getTime()).toBeLessThan(5000);
		expect(await db.select().from(sitzung)).toHaveLength(1);
	});
	it('sagt er nicht, wann das war, zählt es nicht: Die Bitte, neu zu fragen, lässt sich aus der Adresse streichen', async () => {
		sso.stand.angemeldet = undefined;
		expect((await hin()).wohin).toBe('/anmelden/fehler?grund=ohne_zeit');
		expect(await bestaetigt()).toBeNull();
	});
	it('kann er es nie sagen, bleibt das erste Face ID der einzige Weg, und der geht', async () => {
		const aktion = (basis?: string) => rufen('POST', '/einstellungen', { aktion: 'person_einladen', cookies: keks, basis });
		const face_id = () => rufen('POST', '/passkey', { cookies: keks, body: { was: 'beginnen' } });
		expect([(await aktion()).daten.frage, (await face_id()).daten.frage]).toEqual([{ art: 'anbieter', name: 'Mein SSO' }, { art: 'anbieter', name: 'Mein SSO' }]);
		const ohne = await anbieter(ICH, { zeit: false });
		konfig_setzen({ lokal: false, oidc: { ...anmeldung_konfig().oidc!, issuer: ohne.issuer } });
		await db.update(benutzer).set({ oidcIssuer: `${ohne.issuer}/` });
		expect((await aktion()).daten.fehler).toBe('Das geht nur mit Passkey. Bitte erst unter Einstellungen einrichten.');
		expect((await aktion('http://192.0.2.7:3200')).daten.fehler, 'Ohne https ginge es dort auch nicht').toContain('nur über eine https-Adresse mit einem Namen');
		expect((await face_id()).daten.anlegen.challenge).toBeTruthy();
		await ohne.zu();
	});
	it('winkt er nur durch, zählt es nicht', async () => {
		sso.stand.angemeldet = jetzt() - 3600;
		expect((await hin()).wohin).toBe('/anmelden/fehler?grund=durchgewinkt');
		expect(await bestaetigt()).toBeNull();
	});
	it('jemand anderes zählt nicht', async () => {
		sso.stand.angemeldet = jetzt();
		sso.stand.person = { ...ICH, sub: 'sub-fremd' };
		expect((await hin()).wohin).toBe('/anmelden/fehler?grund=andere');
		expect(await bestaetigt()).toBeNull();
	});
	it('wer sich gewöhnlich anmeldet, hat es nur bewiesen, wenn der Anbieter das sagt', async () => {
		for (const [wann, erwartet] of [[undefined, null], [jetzt() - 3600, 3600], [jetzt(), 0]] as const) {
			sso.stand.angemeldet = wann;
			const am = await bestaetigt((await ueber_sso()).cookies.get('hus_sitzung')!);
			if (erwartet === null) expect(am).toBeNull();
			else expect(Math.abs((Date.now() - am!.getTime()) / 1000 - erwartet)).toBeLessThan(5);
		}
	});
	it('ein Konto, das der Anbieter nicht kennt, schickt Hus gar nicht erst hin', async () => {
		await db.update(benutzer).set({ oidcSub: null }).where(eq(benutzer.id, anna.id));
		expect((await hin()).wohin).toBe('/einstellungen');
		expect(await bestaetigt()).toBeNull();
	});
});

describe('Aussperren geht nicht', () => {
	const verbunden = () => db.update(benutzer).set({ oidcIssuer: sso.issuer, oidcSub: 'sub-anna' }).where(eq(benutzer.id, anna.id));

	it('Passwörter lassen sich erst ausschalten, wenn das eigene Konto verbunden ist', async () => {
		expect((await seite('lokal', { an: 'aus', bestaetigung: PASSWORT })).daten.fehler).toContain('nur mit Passwort');
		await oidc_sichern(eingabe(), anna);
		expect((await seite('lokal', { an: 'aus', bestaetigung: PASSWORT })).daten.fehler).toContain('Verbinde zuerst dein Konto');
		await verbunden();
		expect((await seite('lokal', { an: 'aus', bestaetigung: PASSWORT })).status).toBe(200);
		expect(anmeldung_konfig()).toMatchObject({ lokal: false, oidc: { client_secret: 'geheim' } });
		expect((await rufen('GET', '/anmelden')).kopf.get('location')).toBe('/anmelden/oidc');
	});
	it('ein anderer Anbieter oder gar keiner geht nur, solange das Passwort bleibt', async () => {
		await oidc_sichern(eingabe(), anna);
		await verbunden();
		await db.update(benutzer).set({ passwortHash: null }).where(eq(benutzer.id, anna.id));
		const [ohne] = await db.select().from(benutzer);
		const zweiter = await anbieter(ICH);
		await expect(oidc_sichern(eingabe({ issuer: zweiter.issuer }), ohne)).rejects.toThrow('nicht mehr herein');
		expect((await seite('oidc_weg')).daten.fehler).toContain('nicht mehr herein');
		await zweiter.zu();
	});
	it('LOKALE_KONTEN=an steht über den Einstellungen', async () => {
		await oidc_sichern(eingabe(), anna);
		await db.update(anmeldung).set({ lokal: false });
		const [z] = await db.select().from(anmeldung);
		expect(konfig_aus_zeile(z, undefined).lokal).toBe(false);
		expect(konfig_aus_zeile(z, true).lokal).toBe(true);
		expect(konfig_aus_zeile({ ...z, issuer: null }, undefined)).toEqual({ oidc: null, lokal: true });
	});
	it('zurück auf die Umgebung', async () => {
		await oidc_sichern(eingabe(), anna);
		expect((await seite('zuruecksetzen', { bestaetigung: PASSWORT })).status).toBe(200);
		expect(await anmeldung_stand()).toMatchObject({ eigene: false, lokal: true, oidc: null });
	});
});

describe('Kinder beim Anbieter', () => {
	const rolle = async () => (await db.select().from(benutzer).where(eq(benutzer.oidcSub, 'sub-ida')))[0]?.rolle ?? null;
	const mit_einladung = async (als: 'alles' | 'kind') => ueber_sso({}, `/anmelden/oidc?einladung=${(await einladung_anlegen(anna.id, als)).token}`);
	beforeEach(async () => {
		sso.stand.person = { sub: 'sub-ida', preferred_username: 'ida', name: 'Ida' };
		await oidc_sichern(eingabe({ anmeldung: 'alle', gruppen_kind: ['kinder'] }), anna);
	});

	it('erkennt Hus auch, wenn die Gruppen nur in der Userinfo stehen', async () => {
		sso.stand.nur_userinfo = { groups: ['kinder'] };
		await ueber_sso();
		expect(await rolle()).toBe('kind');
	});
	it.each(['ohne Einladung', 'mit einer für Erwachsene'])('ist der Anbieter dabei gestört, heißt es „gleich noch einmal“, statt sie erwachsen zu machen: %s', async (wie) => {
		const { token } = await einladung_anlegen(anna.id, 'alles');
		const weg = wie === 'ohne Einladung' ? undefined : `/anmelden/oidc?einladung=${token}`;
		sso.stand.nur_userinfo = 'gestört';
		expect((await ueber_sso({}, weg)).wohin).toBe('/anmelden/fehler?grund=gruppen');
		expect(await rolle()).toBeNull();
		// Die Einladung ist nicht verbraucht, und beim nächsten Mal stimmt es.
		sso.stand.nur_userinfo = { groups: ['kinder'] };
		expect((await ueber_sso({}, weg)).wohin).toBe('/');
		expect(await rolle()).toBe('kind');
	});
	it('nennt er nie Gruppen, fängt man als Kind an, und das steht im Log', async () => {
		await ueber_sso();
		expect(await rolle()).toBe('kind');
		expect(vi.mocked(console.warn).mock.calls.join()).toContain('nennt bei ida keine Gruppen');
	});
	it('auch mit einer Einladung für Erwachsene: Die Frage nach den Gruppen steht in der Adresse, und die lässt sich kürzen', async () => {
		await mit_einladung('alles');
		expect(await rolle()).toBe('kind');
	});
	it('nennt er sie, gilt die Einladung, und Kind bleibt Kind', async () => {
		sso.stand.nur_userinfo = { groups: ['haushalt'] };
		await mit_einladung('alles');
		expect(await rolle()).toBe('alles');
		await db.delete(benutzer).where(eq(benutzer.oidcSub, 'sub-ida'));
		sso.stand.nur_userinfo = { groups: ['kinder'] };
		await mit_einladung('alles');
		expect(await rolle()).toBe('kind');
	});
	it('nach einer Störung führt „Noch einmal versuchen“ zurück zur Einladung', async () => {
		const { token } = await einladung_anlegen(anna.id, 'alles');
		sso.stand.nur_userinfo = 'gestört';
		const r = await ueber_sso({}, `/anmelden/oidc?einladung=${token}`);
		const seite = async (cookies: Record<string, string>, grund = 'gruppen') => (await rufen('GET', `/anmelden/fehler?grund=${grund}`, { cookies })).daten.nochmal;
		expect(await seite(Object.fromEntries(r.cookies))).toBe(`/einladung/${token}`);
		expect(await seite(Object.fromEntries(r.cookies), 'einladung')).toBe('/anmelden');
		expect(await seite({ hus_einladung: '//boese.test' })).toBe('/anmelden');
		expect(await seite({})).toBe('/anmelden');
	});
	it('darf nur eine Gruppe herein und war er gestört, heißt es nicht „kein Zugang“', async () => {
		await oidc_sichern(eingabe({ gruppen: ['haushalt'] }), anna);
		sso.stand.nur_userinfo = 'gestört';
		expect((await ueber_sso()).wohin).toBe('/anmelden/fehler?grund=gruppen');
		expect((await rufen('GET', '/anmelden/fehler?grund=gruppen')).daten.titel).toBe('Gleich noch einmal');
	});
	it('das allererste Konto scheitert daran nicht', async () => {
		await db.delete(sitzung);
		await db.delete(anmeldung);
		await db.delete(benutzer);
		sso.stand.nur_userinfo = 'gestört';
		expect((await ueber_sso()).wohin).toBe('/');
		expect(await rolle()).toBe('alles');
	});
	it('nach den Gruppen fragt Hus eigens, wenn es sie braucht und der Anbieter das anbietet', () => {
		const k = anmeldung_konfig().oidc!;
		expect(scopes_waehlen(k, ['openid', 'groups'])).toBe('openid profile email groups');
		expect(scopes_waehlen(k, ['openid'])).toBe('openid profile email');
		expect(scopes_waehlen({ ...k, gruppen_kind: [] }, ['openid', 'groups'])).toBe('openid profile email');
		expect(scopes_waehlen({ ...k, gruppen_kind: [], gruppen_pflege: ['pflege'] }, ['openid', 'groups'])).toBe('openid profile email groups');
		expect(scopes_waehlen({ ...k, scopes: ['openid'] }, ['groups'])).toBe('openid');
	});
});

describe('Zu welchen Gruppen jemand gehört', () => {
	const ben = async () => (await db.select().from(benutzer).where(eq(benutzer.oidcSub, 'sub-ben')))[0];
	const nennt = (groups?: unknown) => (sso.stand.nur_userinfo = groups === undefined ? {} : { groups });
	beforeEach(async () => {
		sso.stand.person = { sub: 'sub-ben', preferred_username: 'ben', name: 'Ben' };
		await oidc_sichern(eingabe({ anmeldung: 'alle' }), anna);
		nennt(['haushalt', 'pflege']);
		await ueber_sso();
	});
	it('merkt sich Hus beim ersten Anmelden und bei jedem weiteren', async () => {
		expect((await ben()).gruppen).toEqual(['haushalt', 'pflege']);
		nennt('haushalt');
		await ueber_sso();
		expect((await ben()).gruppen).toEqual(['haushalt']);
		nennt([]);
		await ueber_sso();
		expect((await ben()).gruppen).toEqual([]);
	});
	it('und einmal am Tag, ohne dass sich jemand anmeldet: Wer dazukommt oder geht, muss nichts tun', async () => {
		nennt(['haushalt']);
		expect(await abgleichen(await ben())).toBe(true);
		expect((await ben()).gruppen).toEqual(['haushalt']);
		nennt(['haushalt', 'pflege']);
		await abgleichen(await ben());
		expect((await ben()).gruppen).toEqual(['haushalt', 'pflege']);
	});
	it('Ist der Anbieter gestört, gilt weiter, was er zuletzt sagte, beim Abgleich und beim Anmelden', async () => {
		sso.stand.nur_userinfo = 'gestört';
		expect(await abgleichen(await ben())).toBe(false);
		expect((await ueber_sso()).wohin).toBe('/');
		expect((await ben()).gruppen).toEqual(['haushalt', 'pflege']);
	});
	it('Nennt er auf einmal keine mehr, vergisst Hus sie: Zu wenig zu sehen fällt auf', async () => {
		nennt();
		await abgleichen(await ben());
		expect((await ben()).gruppen).toBeNull();
		nennt(['pflege']);
		await ueber_sso();
		nennt();
		await ueber_sso();
		expect((await ben()).gruppen).toBeNull();
	});
	it('auch, wenn ein Konto mit Passwort sich mit ihm verbindet', async () => {
		sso.stand.person = ICH;
		nennt(['pflege']);
		const r = await rufen('POST', '/einstellungen', { aktion: 'konto_verbinden', felder: { bestaetigung: PASSWORT }, cookies: keks });
		await ueber_sso(Object.fromEntries(r.cookies), '/anmelden/oidc?verbinden');
		expect((await db.select().from(benutzer).where(eq(benutzer.id, anna.id)))[0]).toMatchObject({ oidcSub: 'sub-anna', gruppen: ['pflege'] });
	});
	it('welche davon die Pflege sehen, steht nur in der Umgebung und gilt auch für einen Anbieter aus den Einstellungen', async () => {
		const [zeile] = await db.select().from(anmeldung);
		expect(konfig_aus_zeile(zeile, false, [], ['pflege']).oidc).toMatchObject({ gruppen_pflege: ['pflege'] });
		OIDC_GRUPPEN_PFLEGE.push('pflege');
		try {
			// Nach dem nächsten Start, und gleich nach dem Sichern, auch wenn vorher keiner eingetragen war.
			await anmeldung_laden();
			expect(anmeldung_konfig().oidc!.gruppen_pflege).toEqual(['pflege']);
			await oidc_sichern(eingabe({ anmeldung: 'alle', name: 'Anders' }), anna);
			expect(anmeldung_konfig().oidc!.gruppen_pflege).toEqual(['pflege']);
			konfig_setzen(undefined);
			await db.delete(anmeldung);
			await oidc_sichern(eingabe(), anna);
			expect(anmeldung_konfig().oidc!.gruppen_pflege).toEqual(['pflege']);
		} finally {
			OIDC_GRUPPEN_PFLEGE.length = 0;
		}
	});
});

describe('Ein Anbieter, eine Identität', () => {
	it('dieselbe sub bei einem anderen Anbieter ist jemand anderes', async () => {
		await oidc_sichern(eingabe(), anna);
		await db.update(benutzer).set({ oidcIssuer: sso.issuer, oidcSub: 'sub-anna' }).where(eq(benutzer.id, anna.id));
		const alt = sso;
		sso = await anbieter(ICH);
		await oidc_sichern(eingabe({ anmeldung: 'alle' }), anna);
		const r = await ueber_sso();
		const wer = (await sitzung_pruefen(r.cookies.get('hus_sitzung')!))!.benutzer;
		expect(wer.id).not.toBe(anna.id);
		await alt.zu();
	});
	it('beim Wechsel gehen keine Refresh-Tokens zum neuen Anbieter', async () => {
		await oidc_sichern(eingabe(), anna);
		await db.update(sitzung).set({ refreshToken: 'vom alten' });
		await oidc_sichern(eingabe({ client_secret: null, name: 'nur umbenannt' }), anna);
		expect((await db.select().from(sitzung))[0].refreshToken).toBe('vom alten');
		const zweiter = await anbieter(ICH);
		await oidc_sichern(eingabe({ issuer: zweiter.issuer }), anna);
		expect((await db.select().from(sitzung))[0].refreshToken).toBeNull();
		await zweiter.zu();
	});
	it('Konten von vor 0.2 gehören dem Anbieter aus der Umgebung', async () => {
		vi.resetModules();
		vi.doMock('$app/env/private', async (echt) => ({ ...(await echt<object>()), OIDC_ISSUER: 'https://sso.example.net/hus', OIDC_CLIENT_ID: 'hus' }));
		const frisch = await import('#lib/server/anmeldung');
		const { db: d } = await import('#lib/server/db');
		await d.insert(benutzer).values({ benutzername: 'alt', anzeigename: 'Alt', oidcSub: 's1' });
		await frisch.anmeldung_laden();
		expect((await d.select().from(benutzer).where(eq(benutzer.oidcSub, 's1')))[0].oidcIssuer).toBe('https://sso.example.net/hus');
		vi.doUnmock('$app/env/private');
		vi.resetModules();
	});
	it('beim Laden ohne Zeile gilt die Umgebung', async () => {
		await anmeldung_laden();
		expect(anmeldung_konfig()).toEqual({ oidc: null, lokal: true });
	});
});
