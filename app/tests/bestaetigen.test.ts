/**
 * Was anderen Zugang gibt, braucht mehr als eine offene Sitzung. Der Fall
 * dahinter: Jemand findet ein entsperrtes iPhone auf dem Tisch und will sich
 * selbst einladen, um danach mit eigenem Face ID aufzuschließen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen, sitzungs_hash } from '#lib/server/auth';
import { bestaetigen } from '#lib/server/bestaetigen';
import { db } from '#lib/server/db';
import { ablauf, apiSchluessel, benutzer, einladung, passkey, raum, sitzung, type Benutzer } from '#lib/server/db/schema';
import { bremse_zuruecksetzen, lokal_anmelden, passwort_hashen } from '#lib/server/passwort';
import { leeren, person, rufen } from './hilfe';
import { nachgebautes_geraet } from './passkey_geraet';

const HERKUNFT = 'https://hus.test';
const PASSWORT = 'ein langes Passwort';
let anna: Benutzer;
let ben: Benutzer;
let keks: Record<string, string>;

const tun = (aktion: string, felder: Record<string, string> = {}, weg = '/einstellungen') => rufen('POST', weg, { aktion, felder, cookies: keks });
async function face_id() {
	const g = nachgebautes_geraet(HERKUNFT);
	const { daten } = await rufen('POST', '/passkey', { cookies: keks, body: { was: 'beginnen', bestaetigung: PASSWORT } });
	await rufen('POST', '/passkey', { cookies: keks, body: { was: 'abschliessen', name: 'iPhone', antwort: g.anlegen(daten.anlegen) } });
	await altern();
	return g;
}
/** Die letzte Bestätigung ist eine Stunde her. */
const altern = () => db.update(sitzung).set({ bestaetigtAm: new Date(Date.now() - 3_600_000) });
const zuletzt = async () => (await db.select().from(sitzung).where(eq(sitzung.id, sitzungs_hash(keks.hus_sitzung))))[0].bestaetigtAm;

beforeEach(async () => {
	for (const art of ['log', 'warn'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	await leeren();
	bremse_zuruecksetzen();
	konfig_setzen(konfig_bilden({}));
	anna = await person('Anna', { oidcSub: null, passwortHash: await passwort_hashen(PASSWORT) });
	ben = await person('Ben', { rolle: 'kind' });
	keks = { hus_sitzung: (await sitzung_anlegen(anna.id)).id };
	await altern();
});
afterEach(() => {
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

const HEIKEL: [string, () => Record<string, string>, string?][] = [
	['person_einladen', () => ({})],
	['person_rolle', () => ({ id: ben.id, rolle: 'alles' })],
	['person_passkeys', () => ({ id: ben.id })],
	['person_zurueck', () => ({ id: ben.id })],
	['schluessel_neu', () => ({ name: 'Skript', bereich: 'haushalt' }), '/einstellungen/home-assistant'],
	['darf', () => ({ gruppe: 'oeffnen', an: 'an' }), '/einstellungen/home-assistant'],
	['darf', () => ({ gruppe: 'schalter', an: 'an' }), '/einstellungen/home-assistant'],
	['verbinden', () => ({ url: 'http://127.0.0.1:9', schluessel: 'x' }), '/einstellungen/home-assistant'],
	['trennen', () => ({}), '/einstellungen/home-assistant'],
	['lokal', () => ({ an: 'an' }), '/einstellungen/anmeldung'],
	['konto_verbinden', () => ({})]
];

describe('Mit Face ID', () => {
	it.each(HEIKEL)('%s fragt danach', async (aktion, felder, weg) => {
		await face_id();
		const r = await tun(aktion, felder(), weg);
		expect(r.status).toBe(400);
		expect(r.daten.frage).toMatchObject({ art: 'passkey', optionen: { userVerification: 'required' } });
		// Das Passwort hilft dann nicht: Es zählt das Stärkste, was da ist.
		expect((await tun(aktion, { ...felder(), bestaetigung: PASSWORT }, weg)).daten.frage.art).toBe('passkey');
	});
	it('mit Zustimmung geht es, einmal und nur für diesen Handgriff', async () => {
		const g = await face_id();
		const beweis = JSON.stringify(g.zustimmen((await tun('person_einladen')).daten.frage.optionen));
		expect((await tun('schluessel_neu', { name: 'Skript', bereich: 'haushalt', beweis }, '/einstellungen/home-assistant')).status).toBe(400);
		expect((await tun('person_einladen', { beweis })).daten.adresse).toMatch(/\/einladung\//);
		expect((await tun('person_einladen', { beweis })).status).toBe(400);
		expect(await db.select().from(einladung)).toHaveLength(1);
		expect(await db.select().from(apiSchluessel)).toHaveLength(0);
	});
	it('die Freigabe für eine Anzeige gilt nur für diese Rolle', async () => {
		const g = await face_id();
		const beweis = JSON.stringify(g.zustimmen((await tun('person_einladen', { rolle: 'anzeige' })).daten.frage.optionen));
		expect((await tun('person_einladen', { rolle: 'alles', beweis })).status).toBe(400);
		expect(await db.$count(einladung)).toBe(0);
	});
	it('ein Passkey von einer anderen Adresse zählt hier nicht, dann gilt das Passwort', async () => {
		await face_id();
		await db.update(passkey).set({ seite: 'ha.test' });
		expect((await tun('person_einladen')).daten.frage).toEqual({ art: 'passwort' });
	});
});

describe('Ohne Face ID', () => {
	it('fragt nach dem Passwort, mit derselben Bremse wie beim Anmelden', async () => {
		expect((await tun('person_einladen')).daten).toEqual({ fehler: '', frage: { art: 'passwort' } });
		expect((await tun('person_einladen', { bestaetigung: PASSWORT })).status).toBe(200);
		for (let i = 0; i < 5; i++) await tun('person_einladen', { bestaetigung: 'geraten' });
		expect((await tun('person_einladen', { bestaetigung: PASSWORT })).daten.fehler).toContain('Zu viele Fehlversuche');
	});
	it('ohne beides fragt noch einmal der Anbieter, danach sind zehn Minuten Zeit', async () => {
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test/', OIDC_CLIENT_ID: 'hus', OIDC_NAME: 'Mein SSO' }));
		await db.update(benutzer).set({ passwortHash: null, oidcSub: 's' }).where(eq(benutzer.id, anna.id));
		expect((await tun('person_einladen')).daten.frage).toEqual({ art: 'anbieter', name: 'Mein SSO' });
		await db.update(sitzung).set({ bestaetigtAm: new Date() });
		expect((await tun('person_einladen')).status).toBe(200);
		// Kennt der Anbieter die Person nicht (mehr), hilft nur neu anmelden.
		await db.update(benutzer).set({ oidcIssuer: 'https://woanders.test/' }).where(eq(benutzer.id, anna.id));
		await altern();
		expect((await tun('person_einladen')).daten.fehler).toContain('Melde dich ab und wieder an');
	});
	it('sind Passwörter aus, fragt niemand nach dem alten', async () => {
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test/', OIDC_CLIENT_ID: 'hus' }));
		await db.update(benutzer).set({ oidcSub: 's' }).where(eq(benutzer.id, anna.id));
		expect((await tun('person_einladen')).daten.frage.art).toBe('anbieter');
	});
	it('wegnehmen geht gleich, außer es trifft andere Erwachsene', async () => {
		const [carla, dora] = [await person('Carla'), await person('Dora')];
		for (const [aktion, felder] of [['person_rolle', { id: carla.id, rolle: 'kind' }], ['person_entfernen', { id: dora.id }]] as const) {
			expect((await tun(aktion, felder)).daten.frage, aktion).toEqual({ art: 'passwort' });
			expect((await tun(aktion, { ...felder, bestaetigung: PASSWORT })).status, aktion).toBe(200);
		}
		expect((await tun('person_rolle', { id: ben.id, rolle: 'kind' })).status).toBe(200);
		expect((await tun('darf', { gruppe: 'oeffnen', an: 'aus' }, '/einstellungen/home-assistant')).status).toBe(200);
		expect((await tun('person_entfernen', { id: ben.id })).status).toBe(200);
	});
});

describe('Das erste Face ID', () => {
	const beginnen = (mehr = {}) => rufen('POST', '/passkey', { cookies: keks, body: { was: 'beginnen', ...mehr } });

	it('fragt vorher, wer davorsitzt: Ab da geht die Tür damit auf', async () => {
		expect(await beginnen()).toMatchObject({ status: 409, daten: { frage: { art: 'passwort' } } });
		expect((await beginnen({ bestaetigung: 'geraten' })).daten).toMatchObject({ fehler: 'Das Passwort stimmt nicht.', frage: { art: 'passwort' } });
		expect((await beginnen({ bestaetigung: PASSWORT })).daten.anlegen.challenge).toBeTruthy();
	});
	it('auch gleich nach dem Anmelden', async () => {
		await db.update(sitzung).set({ bestaetigtAm: new Date() });
		expect((await beginnen()).daten.frage).toEqual({ art: 'passwort' });
	});
	it('nur auf diesem Gerät: Was der Browser selbst als fremdes ausweist, zählt nicht', async () => {
		const antwort = nachgebautes_geraet(HERKUNFT).anlegen((await beginnen({ bestaetigung: PASSWORT })).daten.anlegen);
		expect((await rufen('POST', '/passkey', { cookies: keks, body: { was: 'abschliessen', name: 'x', antwort: { ...antwort, authenticatorAttachment: 'cross-platform' } } })).daten.fehler).toContain('auf diesem Gerät selbst');
		expect(await db.select().from(passkey)).toEqual([]);
	});
	it('ein weiterer darf auf einem Sicherheitsschlüssel liegen, aber nur, wenn der nach einer PIN oder dem Finger fragt', async () => {
		const erster = await face_id();
		const auf_schluessel = async (geprueft: boolean) => {
			const { anlegen } = (await beginnen({ beweis: erster.zustimmen((await beginnen()).daten.zustimmen) })).daten;
			// Beim ersten steht hier „platform“, dann bietet der Browser keinen an.
			expect(anlegen.authenticatorSelection).toMatchObject({ userVerification: 'required' });
			expect(anlegen.authenticatorSelection).not.toHaveProperty('authenticatorAttachment');
			const antwort = { ...nachgebautes_geraet(HERKUNFT).anlegen(anlegen, { geprueft }), authenticatorAttachment: 'cross-platform' };
			return (await rufen('POST', '/passkey', { cookies: keks, body: { was: 'abschliessen', name: 'Schlüssel', antwort } })).status;
		};
		expect([await auf_schluessel(false), await auf_schluessel(true)]).toEqual([400, 200]);
		expect((await db.select().from(passkey)).map((p) => p.name)).toEqual(['iPhone', 'Schlüssel']);
	});
});

describe('Einrichten', () => {
	const GERAETE = '/einstellungen/geraete';
	const datei = (d: unknown) => new File([JSON.stringify(d)], 'hus.json', { type: 'application/json' });

	it('eine Datei zu laden fragt nach: Darin könnte stehen, dass das Tor ein Rollladen ist', async () => {
		const lade = (mehr = {}) => rufen('POST', GERAETE, { aktion: 'laden', felder: { datei: datei({ raeume: { bad: { name: 'Bad' } } }), ...mehr }, cookies: keks });
		expect((await lade()).daten.frage).toEqual({ art: 'passwort' });
		expect(await db.select().from(raum)).toEqual([]);
		const erst = (await lade({ bestaetigung: PASSWORT })).daten;
		expect(erst).toMatchObject({ anders: [{ titel: '1\u00a0Raum' }] });
		// Zehn Minuten lang geht es ohne, danach wieder nicht. Dieselbe Datei noch einmal ändert nichts, die Antwort bleibt dieselbe.
		expect((await lade()).daten).toEqual(erst);
		expect(Date.now() - (await zuletzt())!.getTime()).toBeLessThan(5000);
		await altern();
		expect((await lade()).daten.frage).toEqual({ art: 'passwort' });
	});
	it('ein neues Skript hinter einem Ablauf auch, ein anderer Name nicht', async () => {
		const [a] = await db.insert(ablauf).values({ id: 'nacht', name: 'Nacht', titel: 'Nacht', symbol: 'mond', entity: 'script.nacht', pruefungen: [] }).returning();
		const sichern = (mehr = {}, bestaetigung?: string) => tun('sichern', { ablauf: JSON.stringify({ id: a.id, name: a.name, entity: a.entity, ...mehr }), ...(bestaetigung ? { bestaetigung } : {}) }, '/einstellungen/ablaeufe');
		expect((await sichern({ name: 'Gute Nacht' })).daten).toEqual({ id: 'nacht' });
		expect((await sichern({ entity: 'script.haustuer_auf' })).daten.frage).toEqual({ art: 'passwort' });
		expect((await sichern({ id: undefined })).daten.frage).toEqual({ art: 'passwort' });
		// Bestätigt, und dann gelten die üblichen Regeln.
		expect((await sichern({ entity: 'script.haustuer_auf' }, PASSWORT)).daten.fehler).toContain('gibt es in Home Assistant nicht');
	});
	it('die Zustimmung zu etwas Heiklerem reicht nicht weiter als bis dahin', async () => {
		await tun('person_einladen', { bestaetigung: PASSWORT });
		expect((await tun('schluessel_neu', { name: 'Skript', bereich: 'haushalt' }, '/einstellungen/home-assistant')).daten.frage).toEqual({ art: 'passwort' });
	});
});

describe('Während Hus noch prüft', () => {
	it('entfernt oder herabgestuft: Dann hilft auch das richtige Passwort nichts mehr', async () => {
		for (const werte of [{ entferntAm: new Date() }, { rolle: 'kind' as const }]) {
			await db.update(benutzer).set({ entferntAm: null, rolle: 'alles' }).where(eq(benutzer.id, anna.id));
			const [frisch] = await db.select().from(benutzer).where(eq(benutzer.id, anna.id));
			await db.update(benutzer).set(werte).where(eq(benutzer.id, anna.id));
			const e = { locals: { benutzer: frisch, ingressPfad: '', herkunft: HERKUNFT }, cookies: { get: () => undefined } } as never;
			await expect(bestaetigen(e, { get: () => PASSWORT }, 'einladen')).rejects.toThrow('inzwischen nicht mehr');
		}
	});
});

describe('Ein Passwort dazu', () => {
	it('bekommt ein Konto, das bisher nur über den Anbieter hereinkam', async () => {
		await db.update(benutzer).set({ passwortHash: null }).where(eq(benutzer.id, anna.id));
		expect((await tun('passwort_neu', { benutzername: 'anna', neu: PASSWORT })).status).toBe(400);
		await db.update(sitzung).set({ bestaetigtAm: new Date() });
		expect((await tun('passwort_neu', { benutzername: 'anna', neu: 'kurz' })).daten.fehler).toContain('mindestens');
		expect((await tun('passwort_neu', { benutzername: 'anna', neu: PASSWORT })).status).toBe(200);
		expect((await lokal_anmelden('anna', PASSWORT, '1')).ok).toBe(true);
		expect((await tun('passwort_neu', { benutzername: 'anna', neu: PASSWORT })).status).toBe(400);
	});
});
