/**
 * Wer wen herein- und hinauslässt: Einladungen mit Rolle, herabgestufte und
 * entfernte Personen, verlorene Geräte, das erste Konto, Home Assistant. Vieles
 * davon fand eine Sicherheitsprüfung vor 0.2.0.
 */
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { argon2id } from 'hash-wasm';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { schluessel_anlegen, schluessel_aufloesen } from '#lib/server/api_schluessel';
import { SITZUNGSDAUER_MS, sitzung_anlegen, sitzung_pruefen, sitzungs_hash, strom_darf_bleiben } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { benutzer, einladung, passkey, passwortLink, sitzung, type Benutzer } from '#lib/server/db/schema';
import { einladung_anlegen } from '#lib/server/einladung';
import { direkte_origin_setzen, ingress_konfig_setzen } from '#lib/server/ingress';
import { ereignisstrom } from '#lib/server/live';
import { oidc_zulassen } from '#lib/server/konten';
import { bremse_zuruecksetzen, passwort_hashen } from '#lib/server/passwort';
import { person_zurueckholen } from '#lib/server/personen';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, mithoeren, person, rufen } from './hilfe';
import { nachgebautes_geraet } from './passkey_geraet';

vi.mock('hash-wasm', { spy: true });

const PW = 'ein langes Passwort';
let anna: Benutzer;
let ben: Benutzer;
let a: Record<string, string>;
let b: Record<string, string>;

const altern = () => db.update(sitzung).set({ bestaetigtAm: new Date(Date.now() - 3_600_000) });
const tun = (keks: Record<string, string>, aktion: string, felder: Record<string, string> = {}, weg = '/einstellungen') => rufen('POST', weg, { aktion, felder, cookies: keks });
const mit = (felder: Record<string, string> = {}) => ({ ...felder, bestaetigung: PW });
const oeffnen = (adresse: string, felder: Record<string, string>) => rufen('POST', new URL(adresse).pathname, { aktion: 'default', felder });
const konto = (name: string) => ({ anzeigename: name, benutzername: name.toLowerCase(), passwort: PW });
const rolle_von = async (id: string) => (await db.select().from(benutzer).where(eq(benutzer.id, id)))[0].rolle;

beforeEach(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	await leeren();
	bremse_zuruecksetzen();
	konfig_setzen(konfig_bilden({}));
	const hash = await passwort_hashen(PW);
	anna = await person('Anna', { oidcSub: null, oidcIssuer: null, passwortHash: hash });
	ben = await person('Ben', { oidcSub: null, oidcIssuer: null, passwortHash: hash });
	a = { hus_sitzung: (await sitzung_anlegen(anna.id)).id };
	b = { hus_sitzung: (await sitzung_anlegen(ben.id)).id };
	await altern();
});
afterEach(() => {
	konfig_setzen(undefined);
	ingress_konfig_setzen(undefined);
	direkte_origin_setzen(undefined);
	vi.restoreAllMocks();
});

describe('Einladen', () => {
	it('als Kind eingeladen fängt man als Kind an, sonst mit allem', async () => {
		for (const [name, rolle] of [['Ida', 'kind'], ['Carla', 'alles']]) {
			const { adresse } = (await tun(a, 'person_einladen', mit({ rolle }))).daten;
			const r = await oeffnen(adresse, konto(name));
			expect((await sitzung_pruefen(r.cookies.get('hus_sitzung')!))!.benutzer.rolle, name).toBe(rolle);
		}
		await tun(a, 'person_einladen', mit({ rolle: 'kind' }));
		expect((await rufen('GET', '/einstellungen', { cookies: a })).daten.einladungen).toEqual([expect.objectContaining({ rolle: 'kind', von: 'Anna' })]);
	});
	it('über den Anbieter gilt dasselbe, und wer dort ein Kind ist, bleibt es', async () => {
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test/', OIDC_CLIENT_ID: 'hus', OIDC_GRUPPEN_KIND: ['kinder'], LOKALE_KONTEN: true }));
		const token = async (rolle: string) => new URL((await tun(a, 'person_einladen', mit({ rolle }))).daten.adresse).pathname.split('/').at(-1)!;
		const wer = (sub: string, gruppen: string[] = []) => ({ issuer: 'https://sso.test/', sub, benutzername: sub, anzeigename: sub, email: null, email_bestaetigt: true, gruppen, bild_url: null });
		expect((await oidc_zulassen(wer('ida'), await token('kind'))).rolle).toBe('kind');
		expect((await oidc_zulassen(wer('emil', ['kinder']), await token('alles'))).rolle).toBe('kind');
		expect((await oidc_zulassen(wer('carla'), await token('alles'))).rolle).toBe('alles');
		// Auch nicht über den Umweg entfernen und wieder einladen.
		const [emil] = await db.select().from(benutzer).where(eq(benutzer.benutzername, 'emil'));
		await tun(a, 'person_entfernen', { id: emil.id });
		expect((await oidc_zulassen(wer('emil', ['kinder']), await token('alles'))).rolle).toBe('kind');
	});
	it('ein entfernter Bildschirm bleibt beim Anbieter auch mit einer neuen Einladung eine Anzeige', async () => {
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test/', OIDC_CLIENT_ID: 'hus', LOKALE_KONTEN: true }));
		const wand = await person('Wand', { rolle: 'anzeige', entferntAm: new Date() });
		const wer = { issuer: wand.oidcIssuer!, sub: wand.oidcSub!, benutzername: 'wand', anzeigename: 'Wand', email: null, email_bestaetigt: true, bild_url: null, gruppen: [] };
		expect((await oidc_zulassen(wer, (await einladung_anlegen(anna.id, 'alles')).token)).rolle).toBe('anzeige');
	});
});

describe('Lokaler Bildschirm an der Wand', () => {
	const tablet = konto('Küche');
	const einladen = async () => (await tun(a, 'person_einladen', mit({ rolle: 'anzeige' }))).daten.adresse as string;
	const anmelden = () => rufen('POST', '/anmelden', { aktion: 'default', felder: { ...tablet, weiter: '/einstellungen' } });

	it('nur Erwachsene geben den Link frei und können ihn zurückziehen', async () => {
		const ida = { hus_sitzung: (await sitzung_anlegen((await person('Ida', { rolle: 'kind' })).id)).id };
		expect((await tun(ida, 'person_einladen', { rolle: 'anzeige' })).status).toBe(400);
		expect((await tun(a, 'person_einladen', { rolle: 'anzeige' })).daten.frage).toEqual({ art: 'passwort' });
		expect(await db.$count(einladung)).toBe(0);
		const adresse = await einladen();
		const { lokale_anzeige, einladungen: [link] } = (await rufen('GET', '/einstellungen/personen', { cookies: a })).daten;
		expect(lokale_anzeige).toBe(true);
		expect(link.rolle).toBe('anzeige');
		expect((await tun(ida, 'einladung_weg', { id: link.id })).status).toBe(400);
		expect((await tun(a, 'einladung_weg', { id: link.id })).status).toBe(200);
		expect((await oeffnen(adresse, tablet)).status).toBe(400);
	});

	it('die Einladung legt die Rolle fest, gilt einmal und führt wie die spätere Anmeldung nur zur Wand', async () => {
		const adresse = await einladen();
		expect((await oeffnen(adresse, { ...tablet, passwort: 'kurz' })).daten.feld).toBe('passwort');
		const r = await oeffnen(adresse, { ...tablet, rolle: 'alles' });
		expect(r.kopf.get('location')).toBe('/wand');
		expect((await oeffnen(adresse, konto('Flur'))).status).toBe(400);
		const erneut = await anmelden();
		expect(erneut.kopf.get('location')).toBe('/wand');
		const cookies = Object.fromEntries(erneut.cookies);
		expect((await sitzung_pruefen(cookies.hus_sitzung))!.benutzer).toMatchObject({ rolle: 'anzeige', oidcSub: null });
		expect((await rufen('GET', '/wand', { cookies })).status).toBe(200);
		expect((await rufen('GET', '/einstellungen', { cookies })).kopf.get('location')).toBe('/wand');
		expect((await rufen('POST', '/schalten', { cookies, body: { id: 'light.sofa', was: 'an' } })).status).toBe(403);
	});

	it('auch mit Bestätigung wird aus einer Anzeige weder ein Kind noch jemand mit allen Rechten', async () => {
		const wand = await person('Wand', { rolle: 'anzeige', oidcSub: null, passwortHash: anna.passwortHash });
		for (const rolle of ['kind', 'alles']) expect((await tun(a, 'person_rolle', mit({ id: wand.id, rolle }))).status).toBe(400);
		expect(await rolle_von(wand.id)).toBe('anzeige');
		expect((await tun(a, 'person_rolle', mit({ id: ben.id, rolle: 'anzeige' }))).status).toBe(400);
		expect(await rolle_von(ben.id)).toBe('alles');
	});

	it('Entfernen beendet die Sitzung und sperrt das Passwort, Zurückholen erhält die Rolle', async () => {
		const cookies = Object.fromEntries((await oeffnen(await einladen(), tablet)).cookies);
		const { id } = (await sitzung_pruefen(cookies.hus_sitzung))!.benutzer;
		const ida = { hus_sitzung: (await sitzung_anlegen((await person('Ida', { rolle: 'kind' })).id)).id };
		expect((await tun(ida, 'person_entfernen', { id })).status).toBe(400);
		expect((await tun(a, 'person_entfernen', { id })).status).toBe(200);
		expect((await rufen('GET', '/wand/daten', { cookies })).status).toBe(401);
		expect((await anmelden()).status).toBe(400);
		expect((await tun(a, 'person_zurueck', mit({ id }))).status).toBe(200);
		expect(await sitzung_pruefen(cookies.hus_sitzung)).toBeNull();
		expect((await anmelden()).kopf.get('location')).toBe('/wand');
	});

	it('der Link gilt nur für ein lokales Konto, auch wenn daneben ein Anbieter eingerichtet ist', async () => {
		const anbieter = { OIDC_ISSUER: 'https://sso.test/', OIDC_CLIENT_ID: 'hus' };
		konfig_setzen(konfig_bilden({ ...anbieter, LOKALE_KONTEN: true }));
		const adresse = await einladen();
		const { pathname } = new URL(adresse);
		expect((await rufen('GET', pathname)).daten).toMatchObject({ anzeige: true, lokal: true, oidc: null });
		const wer = { issuer: anbieter.OIDC_ISSUER, sub: 'ida', benutzername: 'ida', anzeigename: 'Ida', email: null, email_bestaetigt: true, bild_url: null, gruppen: [] };
		await expect(oidc_zulassen(wer, pathname.split('/').at(-1)!)).rejects.toMatchObject({ grund: 'einladung' });
		expect(await db.$count(benutzer)).toBe(2);
		konfig_setzen(konfig_bilden(anbieter));
		expect((await rufen('GET', '/einstellungen/personen', { cookies: a })).daten.lokale_anzeige).toBe(false);
		expect((await tun(a, 'person_einladen', mit({ rolle: 'anzeige' }))).status).toBe(400);
		expect((await rufen('GET', pathname)).daten).toMatchObject({ meldung: expect.any(String), oidc: null });
		expect((await oeffnen(adresse, tablet)).status).toBe(400);
		konfig_setzen(konfig_bilden({}));
		expect((await oeffnen(adresse, tablet)).kopf.get('location')).toBe('/wand');
	});

	it('ein neues Passwort beendet die alte Sitzung und führt wieder zur Wand', async () => {
		const alt = (await oeffnen(await einladen(), tablet)).cookies.get('hus_sitzung')!;
		const { id } = (await sitzung_pruefen(alt))!.benutzer;
		const { adresse } = (await tun(a, 'person_passwort', mit({ id }))).daten;
		const r = await oeffnen(adresse, { passwort: 'das neue Passwort' });
		expect(r.kopf.get('location')).toBe('/wand');
		expect(await sitzung_pruefen(alt)).toBeNull();
		expect((await sitzung_pruefen(r.cookies.get('hus_sitzung')!))!.benutzer.rolle).toBe('anzeige');
	});

	it('eine unbekannte Rolle gibt niemandem Zugang', async () => {
		expect((await tun(a, 'person_einladen', mit({ rolle: 'unbekannt' }))).status).toBe(400);
		expect(await db.$count(einladung)).toBe(0);
	});
});

describe('Zum Kind geworden', () => {
	const herabstufen = () => tun(a, 'person_rolle', mit({ id: ben.id, rolle: 'kind' }));

	it('gelten eigene Einladungen und Passwort-Links für andere nicht mehr', async () => {
		const ein = (await tun(b, 'person_einladen', mit())).daten.adresse;
		const pw = (await tun(b, 'person_passwort', mit({ id: anna.id }))).daten.adresse;
		expect((await herabstufen()).status).toBe(200);
		expect((await oeffnen(ein, konto('Ben2'))).daten.fehler).toContain('gibt es nicht');
		expect((await oeffnen(pw, { passwort: 'von Ben gesetzt 1' })).daten.fehler).toContain('gibt es nicht');
		expect([await db.$count(einladung), await db.$count(passwortLink), await db.$count(benutzer)]).toEqual([0, 0, 2]);
	});
	it('auch nicht, was genau währenddessen noch entstand', async () => {
		const ein = (await tun(b, 'person_einladen', mit())).daten.adresse;
		const pw = (await tun(b, 'person_passwort', mit({ id: anna.id }))).daten.adresse;
		await db.update(benutzer).set({ rolle: 'kind' }).where(eq(benutzer.id, ben.id));
		expect((await oeffnen(ein, konto('Ben2'))).status).toBe(400);
		expect((await oeffnen(pw, { passwort: 'von Ben gesetzt 1' })).daten.fehler).toContain('gibt es nicht');
	});
	it('ist Face ID weg, sonst stünde sie jeder Rückfrage im Weg', async () => {
		await db.insert(passkey).values({ id: 'pk', benutzerId: ben.id, oeffentlich: new Uint8Array([1]), zaehler: 0, name: 'iPhone', seite: 'hus.test' });
		await herabstufen();
		expect(await db.$count(passkey)).toBe(0);
		expect((await tun(b, 'passwort_neu')).daten.frage).toEqual({ art: 'passwort' });
	});
	it('stufen sich zwei gleichzeitig gegenseitig herab, bleibt jemand erwachsen', async () => {
		const r = await Promise.all([herabstufen(), tun(b, 'person_rolle', mit({ id: anna.id, rolle: 'kind' }))]);
		expect(r.map((x) => x.status).sort()).toEqual([200, 400]);
		expect([await rolle_von(anna.id), await rolle_von(ben.id)].sort()).toEqual(['alles', 'kind']);
	});
});

describe('Entfernt', () => {
	it('holt sich niemand selbst zurück, auch nicht mit einer Anfrage, die schon unterwegs war', async () => {
		await tun(a, 'person_entfernen', mit({ id: ben.id }));
		await expect(person_zurueckholen(ben.id, ben.id)).rejects.toThrow('nicht mehr zu den Erwachsenen');
		expect((await person_zurueckholen(ben.id, anna.id)).entferntAm).toBeNull();
	});
	it('kommt niemand mit einer Einladung zurück, die er sich selbst ausgestellt hat, etwa genau währenddessen', async () => {
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test/', OIDC_CLIENT_ID: 'hus', LOKALE_KONTEN: true }));
		const carla = await person('Carla');
		const anspruch = { issuer: 'https://sso.test/', sub: 'sub-Carla', benutzername: 'carla', anzeigename: 'Carla', email: null, email_bestaetigt: true, gruppen: [], bild_url: null };
		await tun(a, 'person_entfernen', mit({ id: carla.id }));
		const entfernt = async () => (await db.select().from(benutzer).where(eq(benutzer.id, carla.id)))[0].entferntAm !== null;
		await expect(oidc_zulassen(anspruch, (await einladung_anlegen(carla.id)).token)).rejects.toMatchObject({ grund: 'einladung' });
		expect(await entfernt()).toBe(true);
		await oidc_zulassen(anspruch, (await einladung_anlegen(anna.id)).token);
		expect(await entfernt()).toBe(false);
	});
	it('enden auch ihre Schlüssel, ebenso, wenn sie zum Kind wird, und die Seite weiß vorher, welche', async () => {
		const programme = async (keks: Record<string, string>) => ((await rufen('GET', '/einstellungen', { cookies: keks, daten: 'alle' })).daten.personen as { id: string; programme: string[] }[]).find((p) => p.id === ben.id)?.programme;
		const klartext = [];
		for (const name of ['Home Assistant', 'Prometheus']) klartext.push((await schluessel_anlegen({ name, bereich: 'lesen', von: ben.id })).klartext);
		expect(await programme(a)).toEqual(['Home Assistant', 'Prometheus']);
		await tun(a, 'person_rolle', mit({ id: ben.id, rolle: 'kind' }));
		expect([await schluessel_aufloesen(klartext[0]), await schluessel_aufloesen(klartext[1]), await programme(a)]).toEqual([null, null, []]);
		// Kinder sehen davon nichts.
		expect(await programme(b)).toBeUndefined();
	});
	it('ist man sofort überall abgemeldet, auch wenn der Anbieter nicht antwortet', async () => {
		const stumm = createServer(() => undefined);
		await new Promise<void>((f) => stumm.listen(0, '127.0.0.1', f));
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: `http://127.0.0.1:${(stumm.address() as AddressInfo).port}/`, OIDC_CLIENT_ID: 'hus', LOKALE_KONTEN: true }));
		for (const n of [1, 2, 3]) await sitzung_anlegen(ben.id, `refresh-${n}`);
		// Die Uhr steht: Wartete Hus, bis es den Anbieter aufgibt, ginge es hier nicht weiter.
		vi.useFakeTimers({ toFake: ['setTimeout'] });
		expect((await tun(a, 'person_passkeys', mit({ id: ben.id }))).status).toBe(200);
		expect(await db.$count(sitzung, eq(sitzung.benutzerId, ben.id))).toBe(0);
		vi.useRealTimers();
		stumm.closeAllConnections();
		stumm.close();
	});
});

describe('Offene Seiten und verlorene Geräte', () => {
	const live = async (o: Parameters<typeof rufen>[2]) => mithoeren((await rufen('GET', '/live', o)).antwort);

	it('Face ID zurücksetzen meldet die Person überall ab', async () => {
		await db.insert(passkey).values({ id: 'pk', benutzerId: ben.id, oeffentlich: new Uint8Array([1]), zaehler: 0, name: 'iPhone' });
		const s = await live({ cookies: b });
		expect((await tun(a, 'person_passkeys', mit({ id: ben.id }))).daten).toEqual({ anzahl: 1 });
		expect(await sitzung_pruefen(b.hus_sitzung)).toBeNull();
		await bis(() => s.stand.zu);
	});
	it('nach dem Passwortwechsel verstummen die anderen Geräte, das eigene nicht', async () => {
		const zweites = { hus_sitzung: (await sitzung_anlegen(ben.id)).id };
		const [hier, dort] = [await live({ cookies: b }), await live({ cookies: zweites })];
		expect((await tun(b, 'passwort', { alt: PW, neu: 'noch ein anderes Passwort' })).daten.beendet).toBe(1);
		await bis(() => dort.stand.zu);
		expect(hier.stand.zu).toBe(false);
		await hier.schliessen();
	});
	it('auch in Home Assistant, wo es keine Sitzung gibt', async () => {
		ingress_konfig_setzen({ anmeldung: 'alle' });
		const s = await live(IN_HA('carla'));
		const [carla] = await db.select().from(benutzer).where(eq(benutzer.haBenutzerId, 'id-carla'));
		expect((await tun(a, 'person_entfernen', mit({ id: carla.id }))).status).toBe(200);
		await bis(() => s.stand.zu);
	});
});

const HA = 'http://ha.test:8123';
const IN_HA = (wer: string) => ({
	von: '172.30.32.2',
	herkunft: HA,
	kopf: { 'x-ingress-path': '/api/hassio_ingress/abc', 'x-remote-user-id': `id-${wer}`, 'x-remote-user-name': wer, 'x-forwarded-host': 'ha.test:8123', 'x-forwarded-proto': 'http' }
});

describe('Ein Tablet an der Wand, dessen Seite immer offen ist', () => {
	const gilt_bis = async () => (await db.select().from(sitzung).where(eq(sitzung.id, sitzungs_hash(b.hus_sitzung))))[0].laeuftAbAm.getTime();

	gestellte_zeit();
	/** `pulsen`: So lange dauert es, bis die Leitung das nächste Mal nachsieht, ob die Sitzung noch gilt. */
	const mit_uhr = (tun: (o: { tage_spaeter: (n: number) => void; pulsen: () => Promise<void> }) => Promise<void>) =>
		tun({ tage_spaeter: (n) => void vi.setSystemTime(Date.now() + n * 86_400_000), pulsen: () => new Promise((f) => setTimeout(f, 20_100)) });

	it('wird rechtzeitig getrennt und bekommt beim Wiederkommen Sitzung und Cookie neu, beides zusammen', () =>
		mit_uhr(async ({ tage_spaeter, pulsen }) => {
			const s = mithoeren((await rufen('GET', '/live', { cookies: b })).antwort);
			tage_spaeter(1.9);
			await pulsen();
			expect(s.stand.zu).toBe(false);
			tage_spaeter(0.2);
			const vorher = await gilt_bis();
			await pulsen();
			await bis(() => s.stand.zu);
			// Allein die Sitzung zu verlängern hülfe nichts: Das Cookie liefe trotzdem ab.
			expect(await gilt_bis()).toBe(vorher);
			const setzen = vi.fn();
			await rufen('GET', '/live', { cookies: b, cookie_gesetzt: setzen });
			expect(setzen).toHaveBeenCalledWith('hus_sitzung', b.hus_sitzung);
			expect(await gilt_bis()).toBeGreaterThan(Date.now() + SITZUNGSDAUER_MS - 60_000);
			expect(await strom_darf_bleiben(b.hus_sitzung)).toBe(true);
		}));
	it('ruft es nebenbei etwas ab, wie die Wand jede Minute, verlängert sich dabei alles, und die Leitung reißt nie', () =>
		mit_uhr(async ({ tage_spaeter, pulsen }) => {
			const s = mithoeren((await rufen('GET', '/live', { cookies: b })).antwort);
			for (let tag = 0; tag < 120; tag += 1.5) {
				tage_spaeter(1.5);
				await strom_darf_bleiben(b.hus_sitzung, 0).then((ja) => expect(ja, `Tag ${tag}`).toBe(true));
				expect((await rufen('GET', '/raeume', { cookies: b })).status).toBe(200);
			}
			await pulsen();
			expect(s.stand.zu).toBe(false);
		}));
	it('lässt sich das Verlängern nicht aufschreiben, etwa auf voller Platte, bleibt es angemeldet und verbunden', () =>
		mit_uhr(async ({ tage_spaeter, pulsen }) => {
			tage_spaeter(50);
			vi.spyOn(db, 'update').mockImplementation(() => ({ set: () => ({ where: () => Promise.reject(new Error('No space left on device')) }) }) as never);
			expect((await sitzung_pruefen(b.hus_sitzung))).toMatchObject({ benutzer: { id: ben.id } });
			const s = mithoeren((await rufen('GET', '/live', { cookies: b })).antwort);
			await pulsen();
			expect(s.stand.zu).toBe(false);
			// Aber nicht länger, als die Sitzung gilt.
			await db.execute(sql`update sitzung set laeuft_ab_am = ${new Date(Date.now() - 1000).toISOString()}`);
			await pulsen();
			await bis(() => s.stand.zu);
		}));
	it('gilt eine Anmeldung 90 Tage ohne Benutzung, egal wann man zuletzt da war', () =>
		mit_uhr(async ({ tage_spaeter }) => {
			tage_spaeter(40);
			expect(await sitzung_pruefen(b.hus_sitzung)).toMatchObject({ verlaengert_bis: expect.any(Date) });
			// Am selben Tag wird nicht noch einmal geschrieben.
			expect(await sitzung_pruefen(b.hus_sitzung)).not.toHaveProperty('verlaengert_bis');
			tage_spaeter(89);
			expect(await sitzung_pruefen(b.hus_sitzung)).not.toBeNull();
			tage_spaeter(91);
			expect(await sitzung_pruefen(b.hus_sitzung)).toBeNull();
		}));
});

describe('Am Server geholfen (werkzeuge/konto.ts)', () => {
	const TOKEN = 'n'.repeat(32);
	const link = (fuer: Benutzer, werte: Partial<typeof passwortLink.$inferInsert> = {}) => db.insert(passwortLink).values({ tokenHash: createHash('sha256').update(TOKEN).digest('hex'), benutzerId: fuer.id, laeuftAbAm: new Date(Date.now() + 3_600_000), ...werte });
	const setzen = () => rufen('POST', `/passwort/${TOKEN}`, { aktion: 'default', felder: { passwort: 'ein neues Passwort' } });

	it('gibt der Link auch dem ein Passwort, der sich bisher nur über den Anbieter anmeldet', async () => {
		const carla = await person('Carla');
		await link(carla);
		expect((await rufen('GET', `/passwort/${TOKEN}`)).daten).toMatchObject({ meldung: null, person: { anzeigename: 'Carla' }, von: null });
		const r = await setzen();
		expect([r.status, r.kopf.get('location')]).toEqual([303, '/']);
		expect((await sitzung_pruefen(r.cookies.get('hus_sitzung')!))?.benutzer.id).toBe(carla.id);
		expect((await rufen('POST', '/anmelden', { aktion: 'default', felder: { benutzername: 'carla', passwort: 'ein neues Passwort' } })).status).toBe(303);
		expect((await setzen()).status).toBe(400);
	});
	it('ein Link aus der App tut das nicht', async () => {
		await link(await person('Carla'), { angelegtVon: anna.id });
		expect((await rufen('GET', `/passwort/${TOKEN}`)).daten.person).toBeNull();
		expect((await setzen()).status).toBe(404);
	});
	it('meldet sich inzwischen jemand anderes mit dem Namen an, sagt die Seite das, und der Link gilt weiter', async () => {
		const zweite = await person('Anna', { oidcSub: 'sub-zweite' });
		await link(zweite);
		const r = await setzen();
		expect(r).toMatchObject({ status: 409, daten: { fehler: expect.stringContaining('inzwischen jemand anderes') } });
		await db.update(benutzer).set({ benutzername: 'anna2' }).where(eq(benutzer.id, zweite.id));
		expect((await setzen()).status).toBe(303);
	});
	it('sind Passwörter aus, gilt auch der vom Server nicht', async () => {
		await link(ben);
		konfig_setzen({ ...konfig_bilden({}), lokal: false });
		expect((await rufen('GET', `/passwort/${TOKEN}`)).daten.person).toBeNull();
		expect((await setzen()).status).toBe(404);
	});
	it('enden dort die Sitzungen, merkt es die offene Seite von selbst; antwortet nur die Datenbank nicht, bleibt sie offen', async () => {
		vi.useFakeTimers();
		try {
			let gilt = async () => true;
			const e = mithoeren(ereignisstrom(new AbortController().signal, { sitzung: 'x', person: ben.id }, () => gilt(), () => ({})));
			await vi.advanceTimersByTimeAsync(20_000);
			gilt = () => Promise.reject(new Error('weg'));
			await vi.advanceTimersByTimeAsync(20_000);
			expect([e.von('puls').length, e.stand.zu]).toEqual([2, false]);
			gilt = async () => false;
			await vi.advanceTimersByTimeAsync(20_000);
			expect(e.stand.zu).toBe(true);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('In Home Assistant', () => {
	const dort = (aktion: string, felder: Record<string, string> = {}, weg = '/einstellungen') => rufen('POST', weg, { ...IN_HA('anna'), aktion, felder });
	const schluessel = () => dort('schluessel_neu', { name: 'x', bereich: 'haushalt' }, '/einstellungen/home-assistant');
	beforeEach(async () => {
		ingress_konfig_setzen({});
		await db.update(benutzer).set({ haBenutzerId: 'id-anna' }).where(eq(benutzer.id, anna.id));
	});

	it('wer Hus auch draußen mit Passwort öffnet, bestätigt es hier genauso', async () => {
		expect((await schluessel()).daten.frage).toEqual({ art: 'passwort' });
		expect((await dort('schluessel_neu', mit({ name: 'x', bereich: 'haushalt' }), '/einstellungen/home-assistant')).status).toBe(200);
	});
	it('liegt Face ID nur draußen, geht es nur dort', async () => {
		await db.update(benutzer).set({ passwortHash: null }).where(eq(benutzer.id, anna.id));
		await db.insert(passkey).values({ id: 'pk', benutzerId: anna.id, oeffentlich: new Uint8Array([1]), zaehler: 0, name: 'iPhone', seite: 'hus.test' });
		expect((await schluessel()).daten.fehler).toBe('Das geht nur mit Passkey und nur unter hus.test. Öffne Hus bitte dort.');
	});
	it('wer draußen über den Anbieter hereinkommt, bestätigt es dort: Der lässt sich hier nicht einbetten', async () => {
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test/', OIDC_CLIENT_ID: 'hus', OIDC_NAME: 'Mein SSO' }));
		direkte_origin_setzen('https://hus.test');
		await db.update(benutzer).set({ oidcIssuer: 'https://sso.test/', oidcSub: 's' }).where(eq(benutzer.id, anna.id));
		for (const r of [await schluessel(), await dort('person_einladen'), await rufen('POST', '/passkey', { ...IN_HA('anna'), body: { was: 'beginnen' } })]) expect(r.daten.fehler).toBe('Bestätigen geht für dich nur über Mein SSO, und das nicht hier in Home Assistant. Öffne Hus dafür direkt unter https://hus.test.');
	});
	it('wer nur hier ist, hat nichts Weiteres zu zeigen', async () => {
		await db.update(benutzer).set({ passwortHash: null }).where(eq(benutzer.id, anna.id));
		expect((await schluessel()).daten.klartext).toMatch(/^hus_/);
	});
	it('ein Passwort für den direkten Weg gibt es nur, wenn es den gibt', async () => {
		await db.update(benutzer).set({ passwortHash: null }).where(eq(benutzer.id, anna.id));
		const moeglich = async () => (await rufen('GET', '/einstellungen', IN_HA('anna'))).daten.ich.passwort_moeglich;
		direkte_origin_setzen(null);
		expect(await moeglich()).toBe(false);
		direkte_origin_setzen('https://hus.test');
		expect(await moeglich()).toBe(true);
	});
});

describe('Das erste Konto', () => {
	beforeEach(leeren);

	async function einrichten() {
		const r = await rufen('POST', '/einrichten', { aktion: 'default', felder: konto('Anna') });
		return { hus_sitzung: r.cookies.get('hus_sitzung')! };
	}
	const beginnen = (cookies: Record<string, string>, basis?: string) => rufen('POST', '/passkey', { cookies, basis, body: { was: 'beginnen' } });

	it('das eben vergebene Passwort genügt einmal für das erste Face ID', async () => {
		const cookies = await einrichten();
		expect((await beginnen(cookies)).daten.anlegen?.challenge).toBeTruthy();
		expect((await beginnen(cookies)).daten.frage).toEqual({ art: 'passwort' });
	});
	it('das gilt nur in dieser Sitzung und unter dieser Adresse', async () => {
		const cookies = await einrichten();
		const { benutzer } = (await sitzung_pruefen(cookies.hus_sitzung))!;
		expect((await beginnen({ hus_sitzung: (await sitzung_anlegen(benutzer.id)).id })).daten.frage).toEqual({ art: 'passwort' });
		expect((await beginnen(cookies, 'https://anders.test')).daten.frage).toEqual({ art: 'passwort' });
		expect((await beginnen(cookies)).daten.anlegen?.challenge).toBeTruthy();
	});
	it('gibt es unter einer anderen Adresse schon einen Passkey, fragt Hus nach', async () => {
		const cookies = await einrichten();
		const { benutzer } = (await sitzung_pruefen(cookies.hus_sitzung))!;
		await db.insert(passkey).values({ id: 'pk', benutzerId: benutzer.id, oeffentlich: new Uint8Array([1]), name: 'iPhone', seite: 'anders.test' });
		expect((await beginnen(cookies)).daten.frage).toEqual({ art: 'passwort' });
	});
	it('eine Einladung braucht auch während der Einrichtung das Passwort', async () => {
		const cookies = await einrichten();
		expect((await tun(cookies, 'person_einladen')).daten.frage).toEqual({ art: 'passwort' });
	});
	it('nach zehn Minuten fragt Hus wieder, auch wenn gerade etwas anderes bestätigt wurde', async () => {
		const cookies = await einrichten();
		vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 60_000);
		await db.update(sitzung).set({ bestaetigtAm: new Date(Date.now()) });
		expect((await beginnen(cookies)).daten.frage).toEqual({ art: 'passwort' });
	});

	it('gehört in Home Assistant dem, der es dort öffnet, nicht dem schnellsten Container daneben', async () => {
		ingress_konfig_setzen({});
		const draussen = await rufen('POST', '/einrichten', { aktion: 'default', felder: konto('Fremd') });
		expect([draussen.status, draussen.daten.fehler]).toEqual([400, expect.stringContaining('Öffne es dort zuerst')]);
		expect((await rufen('GET', '/einrichten')).daten.in_ha).toBe(true);
		await expect(oidc_zulassen({ issuer: 'https://sso.test/', sub: 's', benutzername: 's', anzeigename: 's', email: null, email_bestaetigt: true, gruppen: [], bild_url: null })).rejects.toMatchObject({ grund: 'zuerst_in_ha' });
		expect(await db.$count(benutzer)).toBe(0);
		expect((await rufen('GET', '/jetzt', IN_HA('anna'))).status).toBe(200);
		expect((await db.select().from(benutzer))[0]).toMatchObject({ haBenutzerId: 'id-anna', rolle: 'alles' });
	});
	it('gehört keinem Kind, sonst käme danach niemand mehr herein', async () => {
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test/', OIDC_CLIENT_ID: 'hus', OIDC_GRUPPEN_KIND: ['kinder'] }));
		const wer = (sub: string, gruppen: string[]) => oidc_zulassen({ issuer: 'https://sso.test/', sub, benutzername: sub, anzeigename: sub, email: null, email_bestaetigt: true, gruppen, bild_url: null });
		await expect(wer('ida', ['kinder'])).rejects.toMatchObject({ grund: 'erwachsene_zuerst' });
		expect((await wer('anna', [])).rolle).toBe('alles');
	});
});

describe('Was ein Fremder erreicht', () => {
	it('die Fehlerseite verrät nicht, wer hineindarf', async () => {
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test/', OIDC_CLIENT_ID: 'hus', OIDC_EMAILS: ['anna@example.net'], OIDC_GRUPPEN: ['familie'] }));
		expect(JSON.stringify((await rufen('GET', '/anmelden/fehler?grund=verboten')).daten)).not.toMatch(/anna@|familie/);
	});
	it('geratene Passwörter sperren die Anmeldung, aber niemanden, der drinnen etwas bestätigt', async () => {
		for (let i = 0; i < 5; i++) await rufen('POST', '/anmelden', { aktion: 'default', felder: { benutzername: 'anna', passwort: 'geraten' } });
		expect((await rufen('POST', '/anmelden', { aktion: 'default', felder: { benutzername: 'anna', passwort: PW } })).status).toBe(429);
		expect((await tun(a, 'person_einladen', mit())).status).toBe(200);
	});
	it('erfundene Links und ein längst eingerichtetes Hus kosten keine Rechenzeit', async () => {
		vi.mocked(argon2id).mockClear();
		expect((await rufen('POST', '/einrichten', { aktion: 'default', felder: konto('Fremd') })).daten.fehler).toContain('schon eingerichtet');
		expect((await rufen('POST', `/passwort/${'a'.repeat(32)}`, { aktion: 'default', felder: { passwort: PW } })).status).toBe(404);
		expect(argon2id).not.toHaveBeenCalled();
	});
	it('ins Log schreibt niemand eigene Zeilen', async () => {
		const zeilen: string[] = [];
		vi.spyOn(console, 'error').mockImplementation((...x) => void zeilen.push(x.join(' ')));
		await rufen('GET', `/anmelden/rueckruf?error=x&error_description=${encodeURIComponent('y\n[passkey] anna hat einen Passkey eingerichtet.')}`);
		expect(zeilen.join('|')).toContain('[passkey] anna');
		expect(zeilen.join('|')).not.toContain('\n');
	});
});
