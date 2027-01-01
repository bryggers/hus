/** Ein neues Tablet kommt nur über den Code auf genau diesem Gerät und eine Bestätigung am Handy in den Haushalt. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen, sitzung_pruefen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { benutzer, einstellung, sitzung } from '#lib/server/db/schema';
import { direkte_origin_setzen, ingress_konfig_setzen } from '#lib/server/ingress';
import { passwort_hashen } from '#lib/server/passwort';
import { person_entfernen, person_zurueckholen } from '#lib/server/personen';
import { leeren, person, rufen } from './hilfe';

const TABLET = '/anmelden/bildschirm/code';
const HANDY = '/einstellungen/bildschirme/verbinden';
const MINUTE = 60_000;
const keks = async (id: string) => ({ hus_sitzung: (await sitzung_anlegen(id)).id });
type Kekse = Record<string, string>;
const beginnen = (cookies?: Kekse) => rufen('POST', TABLET, { cookies, body: { aktion: 'beginnen' } });
const holen = (cookies: Kekse) => rufen('POST', TABLET, { cookies, body: { aktion: 'nachsehen' } });
const verbinden = (cookies: Kekse, code: string, mehr: Kekse = {}) => rufen('POST', HANDY, { cookies, aktion: 'verbinden', felder: { name: 'Flur', code, ...mehr } });

let jetzt = Date.now();
beforeEach(async () => {
	await leeren();
	konfig_setzen(konfig_bilden({}));
	vi.spyOn(console, 'log').mockImplementation(() => {});
	// Offene Nummern aus dem vorigen Test sind inzwischen abgelaufen.
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(jetzt += 10 * MINUTE);
});
afterEach(() => {
	vi.useRealTimers();
	konfig_setzen(undefined);
	ingress_konfig_setzen(undefined);
	direkte_origin_setzen(undefined);
	vi.restoreAllMocks();
});

it('erst nach Bestätigung bekommt das Tablet ein eigenes Konto ohne Standorte, Schaltrechte oder Passwort', async () => {
	const anna = await person('Anna', { passwortHash: await passwort_hashen('ein langes Passwort') });
	const handy = await keks(anna.id);
	const neu = await beginnen();
	const tablet = Object.fromEntries(neu.cookies);
	expect(neu.kopf.get('cache-control')).toBe('no-store');
	expect(neu.daten.code).toMatch(/^\d{8}$/);
	expect(neu.cookies.has('hus_sitzung')).toBe(false);
	expect((await beginnen(tablet)).daten).toEqual(neu.daten);

	const code = neu.daten.code.slice(0, 4) + ' ' + neu.daten.code.slice(4);
	expect((await verbinden(handy, code)).daten.frage).toEqual({ art: 'passwort' });
	expect((await holen(tablet)).daten).toEqual(neu.daten);
	const { daten } = await verbinden(handy, code, { bestaetigung: 'ein langes Passwort' });
	const da = await holen(tablet);
	expect(da.daten).toEqual({ verbunden: true });
	expect([...da.cookies.keys()]).toEqual(['hus_sitzung']);
	const id = da.cookies.get('hus_sitzung')!;
	expect(await sitzung_pruefen(id)).toMatchObject({
		benutzer: { id: daten.id, rolle: 'anzeige', anzeigename: 'Flur', passwortHash: null, oidcSub: null, haBenutzerId: null },
		bestaetigt_am: null
	});
	const [profil] = await db.select().from(einstellung);
	expect(profil.schluessel).toBe('anzeige:' + daten.id);
	expect(JSON.parse(profil.wert)).toMatchObject({ ansicht: 'flur', personen: [], bedienen: [] });
	expect((await rufen('POST', '/schalten', { cookies: { hus_sitzung: id }, body: {} })).status).toBe(403);
	await person_entfernen(daten.id, anna.id);
	expect(await sitzung_pruefen(id)).toBeNull();
});

it('die Nummer allein reicht nicht zum Abholen, ein zweiter Browser bleibt beim eigenen Code', async () => {
	const handy = await keks((await person()).id);
	const a = await beginnen();
	const b = await beginnen();
	expect(b.daten.code).not.toBe(a.daten.code);
	expect((await verbinden(handy, a.daten.code)).status).toBe(200);
	const fremd = await rufen('POST', TABLET, { body: { aktion: 'nachsehen', code: a.daten.code } });
	expect(fremd.status).toBe(410);
	expect((await holen(Object.fromEntries(b.cookies))).daten).toEqual(b.daten);
	expect((await holen(Object.fromEntries(a.cookies))).daten.verbunden).toBe(true);
});

it('gleichzeitiges Bestätigen und Abholen legt nur ein Konto und eine Sitzung an', async () => {
	const handy = await keks((await person()).id);
	const { daten, cookies } = await beginnen();
	const tablet = Object.fromEntries(cookies);
	const antworten = await Promise.all([verbinden(handy, daten.code), verbinden(handy, daten.code)]);
	expect(antworten.map((x) => x.status).sort()).toEqual([200, 400]);
	expect(await db.$count(benutzer)).toBe(2);
	const sitzungen = await Promise.all([holen(tablet), holen(tablet)]);
	expect(sitzungen.map((x) => x.status).sort()).toEqual([200, 410]);
	expect(await db.$count(sitzung)).toBe(2);
});

it('nach dem Entfernen lässt sich eine wartende Bestätigung nicht mehr abholen', async () => {
	const anna = await person();
	const { daten, cookies } = await beginnen();
	const b = await verbinden(await keks(anna.id), daten.code);
	await person_entfernen(b.daten.id, anna.id);
	expect((await holen(Object.fromEntries(cookies))).status).toBe(410);
	expect(await db.$count(sitzung)).toBe(1);
});

it('nach dem Entfernen braucht ein Bildschirm mit Einmalcode eine neue Verbindung, einer mit eigener Anmeldung kann zurückkehren', async () => {
	const anna = await person();
	const handy = await keks(anna.id);
	const b = await verbinden(handy, (await beginnen()).daten.code);
	const mit_konto = await person('Küche', { rolle: 'anzeige', zuletztGesehenAm: new Date() });
	await person_entfernen(b.daten.id, anna.id);
	await person_entfernen(mit_konto.id, anna.id);
	const { daten } = await rufen('GET', '/einstellungen', { cookies: handy });
	expect(daten.entfernt.map((p: { id: string }) => p.id)).toEqual([mit_konto.id]);
	await expect(person_zurueckholen(b.daten.id, anna.id)).rejects.toThrow('neuen Code');
	expect((await person_zurueckholen(mit_konto.id, anna.id)).entferntAm).toBeNull();
});

it('ein Code gilt fünf Minuten, nach der Bestätigung bleibt eine Minute zum Abholen', async () => {
	const handy = await keks((await person()).id);
	const a = await beginnen();
	vi.setSystemTime(jetzt + 5 * MINUTE);
	expect((await verbinden(handy, a.daten.code)).status).toBe(400);
	expect((await holen(Object.fromEntries(a.cookies))).status).toBe(410);
	const b = await beginnen();
	expect((await verbinden(handy, b.daten.code)).status).toBe(200);
	vi.setSystemTime(jetzt + 6 * MINUTE);
	expect((await holen(Object.fromEntries(b.cookies))).status).toBe(410);
});

it('fünf falsche Codes sperren weitere Versuche für diese Person bis zum Ende der fünf Minuten', async () => {
	const handy = await keks((await person()).id);
	const { code } = (await beginnen()).daten;
	const falsch = code === '00000000' ? '11111111' : '00000000';
	for (let i = 0; i < 5; i++) expect((await verbinden(handy, falsch)).status).toBe(400);
	expect((await verbinden(handy, code)).daten.fehler).toContain('Zu oft');
	expect((await verbinden(await keks((await person('Ben')).id), code)).status).toBe(200);
	vi.setSystemTime(jetzt + 5 * MINUTE);
	expect((await verbinden(handy, (await beginnen()).daten.code)).status).toBe(200);
});

it('eine Adresse hält höchstens acht Codes gleichzeitig offen, Neuladen braucht keinen weiteren', async () => {
	const a = await beginnen();
	for (let i = 1; i < 8; i++) expect((await beginnen()).status).toBe(200);
	expect((await beginnen()).status).toBe(429);
	expect((await beginnen(Object.fromEntries(a.cookies))).daten).toEqual(a.daten);
	vi.setSystemTime(jetzt + 5 * MINUTE);
	expect((await beginnen()).status).toBe(200);
});

it('Kinder und Bildschirme dürfen keinen Code bestätigen und eine laufende Anmeldung bleibt erhalten', async () => {
	const kind = await keks((await person('Ida', { rolle: 'kind' })).id);
	const wand = await keks((await person('Küche', { rolle: 'anzeige' })).id);
	const neu = await beginnen();
	expect((await verbinden(kind, neu.daten.code)).status).toBe(400);
	expect((await verbinden(wand, neu.daten.code)).status).toBe(403);
	expect((await beginnen(kind)).status).toBe(403);
	expect((await holen(wand)).daten).toEqual({ verbunden: true });
	expect((await holen(Object.fromEntries(neu.cookies))).daten).toEqual(neu.daten);
});

it('in Home Assistant bestätigt man den Code für die direkte Adresse und erhält selbst keinen', async () => {
	ingress_konfig_setzen({});
	direkte_origin_setzen('https://hus.test');
	await person('Anna', { haBenutzerId: 'ha-anna' });
	const ha = {
		von: '172.30.32.2', herkunft: 'http://ha.test:8123',
		kopf: { 'x-ingress-path': '/api/hassio_ingress/abc', 'x-remote-user-id': 'ha-anna', 'x-remote-user-name': 'anna', 'x-remote-user-display-name': 'Anna', 'x-remote-user-groups': 'system-users', 'x-forwarded-host': 'ha.test:8123', 'x-forwarded-proto': 'http' }
	};
	expect((await rufen('GET', HANDY, { ...ha, daten: 'seite' })).daten.adresse).toBe('https://hus.test/anmelden/bildschirm');
	expect((await rufen('POST', TABLET, { ...ha, body: { aktion: 'beginnen' } })).status).toBe(403);
	const bestaetigen = (code: string) => rufen('POST', HANDY, { ...ha, aktion: 'verbinden', felder: { name: 'Flur', code } });
	const andere = await rufen('POST', TABLET, { basis: 'https://anders.test', body: { aktion: 'beginnen' } });
	expect((await bestaetigen(andere.daten.code)).status).toBe(400);
	const neu = await beginnen();
	expect((await bestaetigen(neu.daten.code)).status).toBe(200);
	expect((await holen(Object.fromEntries(neu.cookies))).daten.verbunden).toBe(true);
});
