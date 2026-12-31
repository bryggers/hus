/** Konten, Einladungen, Rollen und Einlass. Aus Styr übernommen, hier die Regeln, auf die es ankommt. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db';
import { benutzer, sitzung } from '#lib/server/db/schema';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen, sitzung_beenden, sitzung_pruefen, sitzungs_hash, weiter_lesen } from '#lib/server/auth';
import { einladung_anlegen } from '#lib/server/einladung';
import { stroeme_schliessen } from '#lib/server/live';
import { erstes_konto_anlegen, konto_mit_einladung, oidc_zulassen, KontoFehler } from '#lib/server/konten';
import { bremse_groesse, bremse_zuruecksetzen, lokal_anmelden, passwort_hashen } from '#lib/server/passwort';
import { passwort_link_anlegen, passwort_link_lesen, passwort_neu_setzen, person_entfernen, rolle_setzen } from '#lib/server/personen';
import { passwort_aendern } from '#lib/server/profil';
import { leeren, person, rufen } from './hilfe';

const ANNA = { anzeigename: 'Anna', benutzername: 'anna', passwort: 'ein langes Passwort' };
const BEN = { anzeigename: 'Ben', benutzername: 'ben', passwort: 'noch ein Passwort' };
const oidc = (sub: string) => ({ issuer: 'https://sso.test/', sub, benutzername: sub, anzeigename: sub, email: null, email_bestaetigt: true, gruppen: [], bild_url: null });

async function zwei() {
	const anna = await erstes_konto_anlegen(ANNA);
	const ben = await konto_mit_einladung((await einladung_anlegen(anna.id)).token, BEN);
	return { anna, ben };
}

beforeEach(async () => {
	await leeren();
	bremse_zuruecksetzen();
	konfig_setzen(konfig_bilden({}));
	vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

describe('Lokale Konten', () => {
	it('das erste Konto, dann keins mehr ohne Einladung', async () => {
		await erstes_konto_anlegen(ANNA);
		await expect(erstes_konto_anlegen({ ...ANNA, benutzername: 'ben' })).rejects.toThrow(KontoFehler);
		expect((await lokal_anmelden('ANNA', ANNA.passwort, '1')).ok).toBe(true);
		expect((await lokal_anmelden('anna', 'falsch', '1')).ok).toBe(false);
	});
	it('zwei gleichzeitige Versuche ergeben genau ein Konto', async () => {
		const r = await Promise.allSettled([erstes_konto_anlegen(ANNA), erstes_konto_anlegen({ ...ANNA, benutzername: 'ben' })]);
		expect(r.filter((x) => x.status === 'fulfilled').length).toBe(1);
		expect((await db.select().from(benutzer)).length).toBe(1);
	});
	it('nach fünf Fehlversuchen ist Pause, auch mit dem richtigen Passwort', async () => {
		await erstes_konto_anlegen(ANNA);
		for (let i = 0; i < 5; i++) await lokal_anmelden('anna', 'falsch', '1');
		expect(await lokal_anmelden('anna', ANNA.passwort, '1')).toMatchObject({ ok: false, grund: 'gesperrt' });
	});
	it('kurze Passwörter und doppelte Namen gehen nicht', async () => {
		await expect(erstes_konto_anlegen({ ...ANNA, passwort: 'kurz' })).rejects.toThrow('mindestens 10');
		const a = await erstes_konto_anlegen(ANNA);
		const { token } = await einladung_anlegen(a.id);
		await expect(konto_mit_einladung(token, { ...ANNA, benutzername: 'Anna' })).rejects.toThrow('gibt es schon');
	});
	it('eine Einladung gilt einmal', async () => {
		const a = await erstes_konto_anlegen(ANNA);
		const { token } = await einladung_anlegen(a.id);
		await konto_mit_einladung(token, { ...ANNA, benutzername: 'ben' });
		await expect(konto_mit_einladung(token, { ...ANNA, benutzername: 'carla' })).rejects.toThrow('schon benutzt');
	});
	it('wer entfernt wurde, ist sofort draußen', async () => {
		const a = await erstes_konto_anlegen(ANNA);
		const b = await konto_mit_einladung((await einladung_anlegen(a.id)).token, { ...ANNA, benutzername: 'ben', anzeigename: 'Ben' });
		const { id } = await sitzung_anlegen(b.id);
		expect((await rufen('GET', '/jetzt', { cookies: { hus_sitzung: id } })).kopf.get('x-benutzer')).toBe('Ben');
		await person_entfernen(b.id, a.id);
		expect((await rufen('GET', '/jetzt', { cookies: { hus_sitzung: id } })).status).toBe(303);
		expect((await lokal_anmelden('ben', ANNA.passwort, '1')).ok).toBe(false);
	});
	it('wer entfernt wurde, kommt auch nicht über das zurück, was er vorher ausgestellt hat', async () => {
		const { anna, ben } = await zwei();
		const einladung = (await einladung_anlegen(ben.id)).token;
		const link = (await passwort_link_anlegen(anna.id, ben.id)).token;
		await person_entfernen(ben.id, anna.id);
		await expect(konto_mit_einladung(einladung, { ...BEN, benutzername: 'ben2' })).rejects.toThrow('gibt es nicht');
		await expect(passwort_neu_setzen(link, 'von Ben gewählt')).rejects.toThrow();
		expect((await lokal_anmelden('anna', ANNA.passwort, '1')).ok).toBe(true);
	});
	it('was genau während des Entfernens noch entsteht, gilt auch nicht', async () => {
		const { anna, ben } = await zwei();
		const [, einladung, link] = await Promise.allSettled([person_entfernen(ben.id, anna.id), einladung_anlegen(ben.id), passwort_link_anlegen(anna.id, ben.id)]);
		await expect(konto_mit_einladung((einladung as PromiseFulfilledResult<{ token: string }>).value.token, { ...BEN, benutzername: 'ben2' })).rejects.toThrow('gibt es nicht');
		// Der Link entsteht gar nicht mehr, oder er entstand davor.
		if (link.status === 'rejected') return expect(link.reason.message).toContain('nicht mehr zu den Erwachsenen');
		expect((await passwort_link_lesen(link.value.token)).stand).toBe('unbekannt');
		await expect(passwort_neu_setzen(link.value.token, 'von Ben gewählt')).rejects.toThrow();
	});
	it('entfernen sich zwei gleichzeitig gegenseitig, bleibt eine Person übrig', async () => {
		const { anna, ben } = await zwei();
		const r = await Promise.allSettled([person_entfernen(ben.id, anna.id), person_entfernen(anna.id, ben.id)]);
		expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
		expect((await db.select().from(benutzer)).filter((b) => !b.entferntAm).length).toBe(1);
	});
	it('offene Ereignisströme enden mit dem Entfernen und dem Abmelden', async () => {
		const { anna, ben } = await zwei();
		const offen = async (person: string) => {
			const { id } = await sitzung_anlegen(person);
			const l = (await rufen('GET', '/live', { cookies: { hus_sitzung: id } })).antwort.body!.getReader();
			// `retry` und das ganze Haus.
			await l.read();
			await l.read();
			return { id, l };
		};
		const [von_ben, von_anna] = [await offen(ben.id), await offen(anna.id)];
		await person_entfernen(ben.id, anna.id);
		expect((await von_ben.l.read()).done).toBe(true);
		stroeme_schliessen(sitzungs_hash(von_anna.id));
		expect((await von_anna.l.read()).done).toBe(true);
	});
	it('Passwort geändert: Ein offener Link gilt nicht mehr, andere Sitzungen enden, die eigene bleibt', async () => {
		const { anna, ben } = await zwei();
		const { token } = await passwort_link_anlegen(anna.id, ben.id);
		const [hier, dort] = [await sitzung_anlegen(anna.id), await sitzung_anlegen(anna.id)];
		expect(await passwort_aendern(anna, ANNA.passwort, 'ganz neues Passwort', hier.id)).toBe(1);
		expect((await passwort_link_lesen(token)).stand).toBe('unbekannt');
		expect([await sitzung_pruefen(hier.id), await sitzung_pruefen(dort.id)]).toEqual([expect.objectContaining({ benutzer: expect.objectContaining({ id: anna.id }) }), null]);
	});
	it('das bisherige Passwort lässt sich nicht endlos raten, auch nicht gleichzeitig', async () => {
		const { anna } = await zwei();
		for (let i = 0; i < 5; i++) await passwort_aendern(anna, `falsch ${i}`, 'ganz neues Passwort', undefined).catch(() => undefined);
		await expect(passwort_aendern(anna, ANNA.passwort, 'ganz neues Passwort', undefined)).rejects.toThrow('Zu viele Fehlversuche');
		bremse_zuruecksetzen();
		const raten = await Promise.all(Array.from({ length: 30 }, (_, i) => lokal_anmelden('anna', i === 20 ? ANNA.passwort : `falsch ${i}`, '203.0.113.9')));
		expect(raten.some((r) => r.ok)).toBe(false);
	});
	it('ein Ausfall der Datenbank zählt nicht als falsches Passwort', async () => {
		await erstes_konto_anlegen(ANNA);
		const weg = vi.spyOn(db, 'select').mockImplementation(() => {
			throw new Error('Datenbank weg');
		});
		for (let i = 0; i < 6; i++) await expect(lokal_anmelden('anna', ANNA.passwort, '1')).rejects.toThrow('Datenbank weg');
		weg.mockRestore();
		expect((await lokal_anmelden('anna', ANNA.passwort, '1')).ok).toBe(true);
	});
	it('der fünfte Versuch darf noch stimmen', async () => {
		await erstes_konto_anlegen(ANNA);
		for (let i = 0; i < 4; i++) await lokal_anmelden('anna', 'falsch', '1');
		expect((await lokal_anmelden('anna', ANNA.passwort, '1')).ok).toBe(true);
		for (let i = 0; i < 4; i++) await lokal_anmelden('anna', 'falsch', '1');
		expect((await lokal_anmelden('anna', ANNA.passwort, '1')).ok).toBe(true);
	});
	it('Link zum neuen Passwort nur, solange es lokale Konten gibt', async () => {
		const { anna, ben } = await zwei();
		const { token } = await passwort_link_anlegen(anna.id, ben.id);
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test', OIDC_CLIENT_ID: 'hus' }));
		expect((await passwort_link_lesen(token)).stand).toBe('unbekannt');
	});
	it('in der Datenbank steht nur der Hash der Sitzung', async () => {
		const a = await erstes_konto_anlegen(ANNA);
		const { id } = await sitzung_anlegen(a.id);
		const [z] = await db.select().from(sitzung);
		expect(z.id).toMatch(/^[0-9a-f]{64}$/);
		expect((await rufen('GET', '/jetzt', { cookies: { hus_sitzung: z.id } })).status).toBe(303);
		await sitzung_beenden(id);
		expect(await db.select().from(sitzung)).toEqual([]);
	});
	it('ein leeres Hus schickt zum Einrichten nur über die Anmeldung, nie an der Sperre vorbei', async () => {
		expect((await rufen('GET', '/raeume')).kopf.get('location')).toBe('/anmelden?weiter=%2Fraeume');
		expect(['//boese.test', '/\\boese.test', '/\t/boese.test', '/\n/boese.test', 'https://boese.test', '/raeume/bad'].map((w) => weiter_lesen(w))).toEqual(['/', '/', '/', '/', '/', '/raeume/bad']);
	});
});

describe('Die Bremse gegen Passwortraten', () => {
	it('sperrt, wer rät, und nicht die Person: Wer nur ihren Namen kennt, sperrte sie sonst auch zu Hause aus', async () => {
		await erstes_konto_anlegen(ANNA);
		for (let i = 0; i < 6; i++) await lokal_anmelden('anna', 'falsch', '203.0.113.9');
		expect(await lokal_anmelden('anna', ANNA.passwort, '203.0.113.9')).toMatchObject({ ok: false, grund: 'gesperrt' });
		expect((await lokal_anmelden('anna', ANNA.passwort, '192.168.1.20')).ok).toBe(true);
	});
	it('von immer neuen Adressen aus sind es fünfzig Versuche, dann ist für den Namen überall Pause', async () => {
		await person('Anna', { passwortHash: await passwort_hashen(ANNA.passwort) });
		for (let i = 0; i < 50; i++) await lokal_anmelden('anna', 'falsch', `203.0.113.${i}`);
		expect(await lokal_anmelden('anna', ANNA.passwort, '192.168.1.20')).toMatchObject({ ok: false, grund: 'gesperrt' });
	});
	it('nach einem neuen Passwort über einen Link geht es auf demselben Gerät gleich weiter, auch wenn man sich dort vorher ausgesperrt hat', async () => {
		const { anna, ben } = await zwei();
		for (let i = 0; i < 5; i++) await lokal_anmelden('ben', 'vergessen', '192.168.1.20');
		expect(await lokal_anmelden('ben', BEN.passwort, '192.168.1.20')).toMatchObject({ ok: false, grund: 'gesperrt' });
		const neu = 'das merke ich mir';
		await passwort_neu_setzen((await passwort_link_anlegen(ben.id, anna.id)).token, neu);
		expect((await lokal_anmelden('ben', neu, '192.168.1.20')).ok).toBe(true);
	});
	it('merkt sich keinen Namen, der keiner sein kann', async () => {
		expect(await lokal_anmelden('x'.repeat(500_000), 'falsch', '192.0.2.1')).toEqual({ ok: false, grund: 'falsch' });
		expect(bremse_groesse()).toBe(0);
	});
	it('wächst mit immer neuen Namen und Adressen nicht weiter, und eine Sperre überlebt das', async () => {
		const t = Date.now();
		for (let i = 0; i < 5; i++) await lokal_anmelden('berta', 'falsch-falsch', 'drinnen', t);
		// Ohne Datenbank kostet kein Versuch einen Hash. Gemerkt wird er trotzdem.
		const weg = vi.spyOn(db, 'select').mockImplementation(() => {
			throw new Error('Datenbank weg');
		});
		for (let i = 0; i < 3400; i++) await lokal_anmelden(`name-${i}`, 'falsch-falsch', `2001:db8:0:${i.toString(16)}::1`, t).catch(() => {});
		expect(bremse_groesse()).toBe(10_000);
		expect(await lokal_anmelden('berta', 'egal-egal-egal', 'drinnen', t)).toMatchObject({ ok: false, grund: 'gesperrt' });
		weg.mockRestore();
	});
	it('zählt bei IPv6 den ganzen Anschluss: Eine neue Adresse je Versuch hülfe sonst', async () => {
		for (let i = 0; i < 20; i++) await lokal_anmelden(`name-${i}`, 'falsch-falsch', `2001:db8:1:2::${i.toString(16)}`);
		expect(await lokal_anmelden('noch-einer', 'falsch-falsch', '2001:db8:1:2:ffff::1')).toMatchObject({ ok: false, grund: 'gesperrt' });
		expect(await lokal_anmelden('noch-einer', 'falsch-falsch', '2001:db8:1:3::1')).toEqual({ ok: false, grund: 'falsch' });
	});
	it('kommt jemand am Proxy vorbei, zählt die Verbindung selbst: Sonst sperrte ein Gerät alle, die so kommen', async () => {
		await person('Anna', { passwortHash: await passwort_hashen(ANNA.passwort) });
		const seite = (await import('../src/routes/anmelden/+page.server')).actions.default as unknown as (e: unknown) => Promise<{ status?: number }>;
		const von = (ip: string, benutzername: string, passwort: string) => {
			const felder = new FormData();
			felder.set('benutzername', benutzername);
			felder.set('passwort', passwort);
			return seite({
				request: { formData: async () => felder },
				cookies: { set() {} },
				url: new URL('http://hus.test/anmelden'),
				getClientAddress: () => {
					throw new Error('Address header was specified with ADDRESS_HEADER=x-forwarded-for but is absent from request');
				},
				platform: { req: { socket: { remoteAddress: ip } } }
			}).catch((x: { status?: number }) => x);
		};
		for (let i = 0; i < 20; i++) await von('192.168.1.50', `fremd${i}`, 'falsch');
		expect((await von('192.168.1.50', 'anna', ANNA.passwort)).status).toBe(429);
		expect((await von('192.168.1.51', 'anna', ANNA.passwort)).status).toBe(303);
	});
});

describe('Anmeldung über OIDC', () => {
	it('bekannte Personen immer, neue nur wie eingestellt', async () => {
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test', OIDC_CLIENT_ID: 'hus' }));
		await oidc_zulassen(oidc('anna'));
		await oidc_zulassen(oidc('anna'));
		await expect(oidc_zulassen(oidc('ben'))).rejects.toMatchObject({ grund: 'verboten' });
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test', OIDC_CLIENT_ID: 'hus', OIDC_GRUPPEN: ['haushalt'] }));
		await expect(oidc_zulassen(oidc('ben'))).rejects.toMatchObject({ grund: 'verboten' });
		expect((await oidc_zulassen({ ...oidc('ben'), gruppen: ['haushalt'] })).benutzername).toBe('ben');
	});
	it('halb eingerichtet startet Hus gar nicht erst', () => {
		expect(() => konfig_bilden({ OIDC_ISSUER: 'https://sso.test' })).toThrow('OIDC_CLIENT_ID fehlt');
		expect(() => konfig_bilden({ LOKALE_KONTEN: false })).toThrow('Keine Anmeldung möglich');
	});
});

describe('Rollen', () => {
	const mit = (mehr: object = {}) => konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test', OIDC_CLIENT_ID: 'hus', OIDC_ANMELDUNG: 'alle', OIDC_GRUPPEN_KIND: ['kinder'], ...mehr }));
	it('wer beim Anbieter in der Kindergruppe ist, fängt als Kind an; danach gilt, was in Hus steht', async () => {
		mit();
		const anna = await oidc_zulassen(oidc('anna'));
		const ida = await oidc_zulassen({ ...oidc('ida'), gruppen: ['kinder'] });
		expect([anna.rolle, ida.rolle]).toEqual(['alles', 'kind']);
		await rolle_setzen(ida.id, 'alles', anna.id);
		expect((await oidc_zulassen({ ...oidc('ida'), gruppen: ['kinder'] })).rolle).toBe('alles');
	});
	it('die eigene Rolle ändert jemand anderes', async () => {
		mit();
		const anna = await oidc_zulassen(oidc('anna'));
		await expect(rolle_setzen(anna.id, 'kind', anna.id)).rejects.toThrow('jemand anderes');
	});
});

describe('Einlass', () => {
	it('eine Anfrage zählt erst, wenn sie ganz da ist: Wer inzwischen entfernt wurde, ist draußen', async () => {
		const { anna, ben } = await zwei();
		const { id } = await sitzung_anlegen(ben.id);
		let los!: () => void;
		const body = new ReadableStream({
			start(s) {
				s.enqueue(new TextEncoder().encode('{"id":"haus",'));
				los = () => (s.enqueue(new TextEncoder().encode('"was":"licht_aus"}')), s.close());
			}
		});
		const antwort = rufen('POST', '/schalten', { cookies: { hus_sitzung: id }, body });
		await new Promise((f) => setTimeout(f, 50));
		await person_entfernen(ben.id, anna.id);
		los();
		expect((await antwort).status).toBe(401);
	});
	it('niemand rahmt Hus ein', async () => {
		const { kopf } = await rufen('GET', '/anmelden/fehler?grund=verboten');
		expect([kopf.get('x-frame-options'), kopf.get('content-security-policy')]).toEqual(['SAMEORIGIN', "frame-ancestors 'self'"]);
	});
	it('ohne Anmeldung: Seiten leiten um, Skripte bekommen 401', async () => {
		expect((await rufen('GET', '/jetzt')).status).toBe(303);
		for (const [m, w] of [['GET', '/live'], ['GET', '/strom?bereich=12h'], ['POST', '/schalten'], ['POST', '/passkey'], ['GET', '/api/v1/info'], ['POST', '/api/v1/schalten'], ['GET', '/metrics']]) expect((await rufen(m, w)).status, w).toBe(401);
		expect((await rufen('GET', '/gesundheit')).status).toBe(200);
	});
	it('und das gilt für jeden Weg, den eine Seite im Hintergrund abruft: Sonst läse sie die Anmeldeseite als Antwort', async () => {
		const wege = Object.entries(import.meta.glob<Record<string, unknown>>('../src/routes/**/+server.ts')).map(([datei, laden]) => ({ weg: datei.slice('../src/routes'.length, -'/+server.ts'.length), laden }));
		const offen = /^\/(anmelden|gesundheit|manifest\.webmanifest)(\/|$)/;
		for (const { weg, laden } of wege) {
			if (offen.test(weg) || !('GET' in (await laden()))) continue;
			// Diese Datei lädt man mit einem Link. Wer nicht mehr angemeldet ist, soll dann auf der Anmeldeseite landen.
			const { status } = await rufen('GET', weg.replace(/\[[^\]]+\]/g, 'x'));
			expect(status, weg).toBe(weg === '/einstellungen/einrichtung' ? 303 : 401);
		}
	});
	it('von einer fremden Seite aus schaltet niemand, auch nicht mit gültiger Sitzung', async () => {
		const a = await erstes_konto_anlegen(ANNA);
		const { id } = await sitzung_anlegen(a.id);
		for (const herkunft of ['https://boese.test', null]) {
			expect((await rufen('POST', '/schalten', { cookies: { hus_sitzung: id }, body: { id: 'haus', was: 'licht_aus' }, herkunft })).status).toBe(403);
		}
	});
});
