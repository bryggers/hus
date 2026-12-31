/** Mitteilungen: wer sie bekommt, was beim Verschicken schiefgeht, wann sie enden und wer an die Wege darf. */
import { createECDH, createHash, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { generateVAPIDKeys, WebPushError } from 'web-push';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { benutzer, passwortLink, pushAnmeldung, sitzung, type Benutzer } from '#lib/server/db/schema';
import { ingress_konfig_setzen } from '#lib/server/ingress';
import { bremse_zuruecksetzen, passwort_hashen } from '#lib/server/passwort';
import { person_zurueckholen, rolle_setzen } from '#lib/server/personen';
import { an_person, probe, push_bereit } from '#lib/server/push';
import * as push_geraet from '#lib/server/push_geraet';
import { leeren, person, rufen } from './hilfe';

type Post = { an: string; titel: string; text?: string; pfad: string; marke: string; nr: string };
/** Der Push-Dienst zum Nachstellen: Nichts hier geht nach draußen. */
const dienst = vi.hoisted(() => ({
	env: {} as Record<string, string | undefined>,
	post: [] as unknown[],
	optionen: [] as { TTL?: number; urgency?: string }[],
	/** Was er zu einem Gerät sagt, je Versuch. `leitung.stand`: Die Verbindung kam zustande. */
	sagt: (_an: string, _versuch: number, _leitung: { stand: boolean }): Promise<unknown> => Promise.resolve({ statusCode: 201 })
}));
vi.mock('./umgebung', async (echt) => {
	const m = { ...((await echt()) as object) };
	for (const k of ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT']) Object.defineProperty(m, k, { get: () => dienst.env[k], enumerable: true });
	return m;
});
vi.mock('web-push', async (echt) => ({
	...((await echt()) as object),
	sendNotification: async (abo: { endpoint: string }, inhalt: string, o: { TTL?: number; agent: { stand: boolean } }) => {
		const versuch = dienst.post.push({ an: abo.endpoint, ...JSON.parse(inhalt) });
		dienst.optionen.push(o);
		return dienst.sagt(abo.endpoint, versuch, o.agent);
	}
}));
const post = dienst.post as Post[];
const an_wen = () => post.map((p) => p.an.split('/').at(-1)).sort();

const PW = 'ein langes Passwort';
const HA = { von: '172.30.32.2', herkunft: 'http://ha.test:8123', kopf: { 'x-ingress-path': '/api/hassio_ingress/abc', 'x-remote-user-id': 'id-anna', 'x-remote-user-name': 'anna', 'x-forwarded-host': 'ha.test:8123', 'x-forwarded-proto': 'http' } };
const adresse = (name: string) => `https://web.push.apple.com/${name}`;
const p256dh = createECDH('prime256v1').generateKeys().toString('base64url');
const auth = randomBytes(16).toString('base64url');
/** Was `PushSubscription.toJSON()` im Browser nennt. */
const abo = (name: string) => ({ endpoint: adresse(name), expirationTime: null, keys: { p256dh, auth } });
const zeile = (b: Benutzer, name: string) => db.insert(pushAnmeldung).values({ benutzerId: b.id, endpunkt: adresse(name), p256dh, auth, geraetename: name });
const geraete = async () => (await db.select().from(pushAnmeldung)).map((g) => g.endpunkt.split('/').at(-1)).sort();
const keks = async (b: Benutzer) => ({ hus_sitzung: (await sitzung_anlegen(b.id)).id });
const einschalten = (cookies: Record<string, string>, name: string) => rufen('POST', '/push/anmelden', { cookies, body: { anmeldung: abo(name), geraetename: name } });

let anna: Benutzer;
let ben: Benutzer;
let ida: Benutzer;
let log: string[];
beforeEach(async () => {
	log = [];
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation((...t) => void log.push(t.join(' ')));
	await leeren();
	bremse_zuruecksetzen();
	konfig_setzen(konfig_bilden({}));
	const { publicKey, privateKey } = generateVAPIDKeys();
	Object.assign(dienst, { env: { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: 'mailto:anna@example.net' }, sagt: () => Promise.resolve({ statusCode: 201 }) });
	dienst.post.length = dienst.optionen.length = 0;
	const hash = await passwort_hashen(PW);
	[anna, ben] = [await person('Anna', { passwortHash: hash }), await person('Ben', { passwortHash: hash })];
	ida = await person('Ida', { rolle: 'kind' });
});
afterEach(() => {
	konfig_setzen(undefined);
	ingress_konfig_setzen(undefined);
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('Verschickt wird', () => {
	it('an jedes Gerät der Person, auch eines Kindes, nie an Entfernte und Bildschirme, auch wenn ihre Zeile noch da ist', async () => {
		const [weg, wand] = [await person('Carla', { entferntAm: new Date() }), await person('Küche', { rolle: 'anzeige' })];
		for (const [b, n] of [[anna, 'anna-iphone'], [anna, 'anna-mac'], [ben, 'ben-iphone'], [ida, 'ida-ipad'], [weg, 'carla-iphone'], [wand, 'wand']] as const) await zeile(b, n);
		expect(await an_person(anna.id, { titel: 'Waschmaschine ist fertig' })).toEqual({ geraete: 2, angekommen: 2, ungewiss: 0 });
		expect(an_wen()).toEqual(['anna-iphone', 'anna-mac']);
		post.length = 0;
		for (const b of [weg, wand]) expect(await an_person(b.id, { titel: 'x' })).toEqual({ geraete: 0, angekommen: 0, ungewiss: 0 });
		expect(await an_person(ida.id, { titel: 'x' })).toEqual({ geraete: 1, angekommen: 1, ungewiss: 0 });
		expect(an_wen()).toEqual(['ida-ipad']);
	});
	it('was darin steht, und nur so lange, wie es nützt', async () => {
		await zeile(anna, 'iphone');
		await an_person(anna.id, { titel: 'Trockner ist fertig', text: 'Seit 17:25 Uhr.', pfad: '/geraet/trockner', marke: 'fertig-trockner', stunden: 0.25 });
		await an_person(anna.id, { titel: 'Ohne alles' });
		expect(post[0]).toMatchObject({ titel: 'Trockner ist fertig', text: 'Seit 17:25 Uhr.', pfad: '/geraet/trockner', marke: 'fertig-trockner' });
		expect(post[1]).toMatchObject({ pfad: '/jetzt', marke: post[1].nr });
		expect(dienst.optionen).toMatchObject([{ TTL: 900, urgency: 'normal' }, { TTL: 43_200, urgency: 'normal' }]);
	});
	it('ein endloser Text kommt gekürzt an: Zu Großes lehnt der Push-Dienst ganz ab', async () => {
		await zeile(anna, 'iphone');
		await an_person(anna.id, { titel: 'x'.repeat(500), text: '😀'.repeat(5000) });
		expect(Buffer.byteLength(JSON.stringify(post[0]))).toBeLessThan(3000);
		expect(post[0].text!.isWellFormed()).toBe(true);
	});
	it('kennt der Push-Dienst ein Gerät nicht mehr, verschwindet es, und die anderen bekommen sie', async () => {
		for (const n of ['a', 'b', 'c']) await zeile(anna, n);
		dienst.sagt = (an) => (an.endsWith('/c') ? Promise.resolve() : Promise.reject(new WebPushError('weg', an.endsWith('/a') ? 410 : 404, {}, '', an)));
		expect(await an_person(anna.id, { titel: 'x' })).toEqual({ geraete: 3, angekommen: 1, ungewiss: 0, abgelehnt: 2 });
		expect(await geraete()).toEqual(['c']);
	});
	it('kann er nur kurz nicht, klappt der zweite Versuch; lehnt er ab, bleibt es bei einem, und man erfährt, warum', async () => {
		await zeile(anna, 'iphone');
		const fehler = (code: number, body = '') => Promise.reject(new WebPushError('Received unexpected response code', code, {}, body, ''));
		dienst.sagt = (_, versuch) => (versuch === 1 ? fehler(503) : Promise.resolve());
		expect(await probe(anna.id)).toBe(1);
		dienst.sagt = () => fehler(403, '{"reason":"BadJwtToken"}\nund mehr');
		expect(await an_person(anna.id, { titel: 'x' })).toEqual({ geraete: 1, angekommen: 0, ungewiss: 0, abgelehnt: 1 });
		expect(post).toHaveLength(3);
		const [g] = await db.select().from(pushAnmeldung);
		expect(g.letzterFehler).toBe('HTTP 403 {"reason":"BadJwtToken"} und mehr');
		// Dieselbe Störung steht einmal im Log, nicht bei jedem Versuch.
		await an_person(anna.id, { titel: 'x' });
		expect(log.filter((z) => z.includes('BadJwtToken'))).toHaveLength(1);
		dienst.sagt = () => Promise.resolve();
		await an_person(anna.id, { titel: 'x' });
		expect((await db.select().from(pushAnmeldung))[0]).toMatchObject({ letzterFehler: null, zuletztBenutztAm: expect.any(Date) });
	});
	it('reißt seine Antwort mittendrin ab, wartet niemand für immer', async () => {
		await zeile(anna, 'stumm');
		await zeile(anna, 'gut');
		dienst.sagt = (an, _, leitung) => (an.endsWith('/stumm') ? ((leitung.stand = true), new Promise(() => {})) : Promise.resolve());
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const lauf = an_person(anna.id, { titel: 'x' });
		while (post.length < 2) await new Promise((f) => setImmediate(f));
		await vi.advanceTimersByTimeAsync(8000);
		expect(await lauf).toEqual({ geraete: 2, angekommen: 1, ungewiss: 1 });
		expect(await geraete()).toEqual(['gut', 'stumm']);
	});
	it('unterscheidet, ob sie sicher nicht ankam oder ob es niemand weiß: Stand die Verbindung, hat der Push-Dienst sie vielleicht', async () => {
		await zeile(anna, 'iphone');
		const wie = async (stand: boolean, f: unknown) => {
			post.length = 0;
			dienst.sagt = (_, __, leitung) => ((leitung.stand = stand), Promise.reject(f));
			return [(await an_person(anna.id, { titel: 'x' })).ungewiss, post.length];
		};
		const netz = (code: string) => Object.assign(new Error(code), { code });
		// Ohne Verbindung und bei einer klaren Absage ging nichts hinaus. Wer nur kurz nicht konnte, bekommt gleich einen zweiten Versuch.
		for (const f of [netz('ENOTFOUND'), netz('ECONNREFUSED'), netz('ECONNRESET'), netz('CERT_HAS_EXPIRED')]) expect(await wie(false, f), String(f)).toEqual([0, 2]);
		expect(await wie(false, new Error('Socket timeout'))).toEqual([0, 1]);
		expect([await wie(true, new WebPushError('voll', 503, {}, '', '')), await wie(true, new WebPushError('nein', 400, {}, '', ''))]).toEqual([[0, 2], [0, 1]]);
		// Danach bleibt es bei dem einen: Ein zweiter könnte dieselbe noch einmal bringen.
		for (const f of [new Error('Socket timeout'), netz('ECONNRESET'), new Error('Response did not complete')]) expect(await wie(true, f), String(f)).toEqual([1, 1]);
	});
	it('nichts ohne Schlüssel', async () => {
		await zeile(anna, 'iphone');
		for (const fehlt of ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT']) {
			const vorher = dienst.env;
			dienst.env = { ...vorher, [fehlt]: undefined };
			expect([push_bereit(), await an_person(anna.id, { titel: 'x' }), await probe(anna.id)], fehlt).toEqual([false, { geraete: 0, angekommen: 0, ungewiss: 0 }, 0]);
			dienst.env = vorher;
		}
		expect(post).toEqual([]);
	});
	it('antwortet die Datenbank nicht, wirft das nicht, gilt aber auch nicht als gemeldet', async () => {
		await zeile(anna, 'iphone');
		vi.spyOn(db, 'select').mockImplementationOnce(() => {
			throw new Error('Verbindung weg');
		});
		expect(await an_person(anna.id, { titel: 'x' })).toEqual({ geraete: 1, angekommen: 0, ungewiss: 0 });
		// Und lässt sich danach nur nicht aufschreiben, dass sie ankam, kam sie trotzdem an.
		vi.spyOn(db, 'update').mockImplementationOnce(() => ({ set: () => ({ where: () => Promise.reject(new Error('Verbindung weg')) }) }) as never);
		expect(await an_person(anna.id, { titel: 'x' })).toEqual({ geraete: 1, angekommen: 1, ungewiss: 0 });
	});
});

describe('Es endet', () => {
	let a: Record<string, string>;
	let b: Record<string, string>;
	beforeEach(async () => {
		[a, b] = [await keks(anna), await keks(ben)];
		expect((await einschalten(b, 'ben-iphone')).status).toBe(200);
		expect((await einschalten(a, 'anna-iphone')).status).toBe(200);
	});
	const tun = (aktion: string, felder: Record<string, string>, cookies = a) => rufen('POST', '/einstellungen', { aktion, felder: { ...felder, bestaetigung: PW }, cookies });

	it('mit der Person, und nach dem Zurückholen fängt es nicht von selbst wieder an', async () => {
		expect((await tun('person_entfernen', { id: ben.id })).status).toBe(200);
		expect(await geraete()).toEqual(['anna-iphone']);
		await person_zurueckholen(ben.id, anna.id);
		expect(await an_person(ben.id, { titel: 'x' })).toEqual({ geraete: 0, angekommen: 0, ungewiss: 0 });
	});
	it('wenn aus ihr ein Bildschirm an der Wand wird, nicht wenn ein Kind', async () => {
		await rolle_setzen(ben.id, 'kind', anna.id);
		expect(await geraete()).toEqual(['anna-iphone', 'ben-iphone']);
		await rolle_setzen(ben.id, 'anzeige', anna.id);
		expect(await geraete()).toEqual(['anna-iphone']);
		expect((await einschalten(b, 'ben-iphone')).status).toBe(403);
	});
	it('auf dem Gerät, auf dem sich jemand abmeldet, und nur dort', async () => {
		await einschalten(await keks(ben), 'ben-mac');
		expect((await rufen('POST', '/abmelden', { cookies: b })).status).toBe(303);
		expect(await geraete()).toEqual(['anna-iphone', 'ben-mac']);
	});
	it('auch wenn man sich dort inzwischen neu angemeldet hat', async () => {
		const neu = await keks(ben);
		expect((await rufen('POST', '/push/stand', { cookies: neu, body: { endpunkt: adresse('ben-iphone') } })).daten.bekannt).toBe(true);
		await rufen('POST', '/abmelden', { cookies: neu });
		expect(await geraete()).toEqual(['anna-iphone']);
	});
	it('auch wenn das Gerät sie in diesem Augenblick noch einschaltet: Die Anfrage war schon durch, da endete die Sitzung', async () => {
		const noch = (c: Record<string, string>, name: string) => push_geraet.einschalten({ locals: { benutzer: ben }, cookies: { get: () => c.hus_sitzung } } as never, { anmeldung: abo(name) });
		const [mac, ipad] = [await keks(ben), await keks(ben)];
		await noch(mac, 'ben-mac');
		expect(await geraete()).toEqual(['anna-iphone', 'ben-iphone', 'ben-mac']);
		await rufen('POST', '/abmelden', { cookies: mac });
		await expect(noch(mac, 'ben-mac')).rejects.toThrow('nicht mehr angemeldet');
		await tun('passwort', { alt: PW, neu: 'noch ein anderes Passwort' }, b);
		await expect(noch(ipad, 'ben-ipad')).rejects.toThrow('nicht mehr angemeldet');
		expect(await geraete()).toEqual(['anna-iphone', 'ben-iphone']);
	});
	it('überall, wenn das Gerät verloren ist und jemand Face ID zurücksetzt', async () => {
		await tun('person_passkeys', { id: ben.id });
		expect(await geraete()).toEqual(['anna-iphone']);
	});
	it('nach einem neuen Passwort überall außer hier', async () => {
		await einschalten(await keks(ben), 'ben-mac');
		expect((await tun('passwort', { alt: PW, neu: 'noch ein anderes Passwort' }, b)).status).toBe(200);
		expect(await geraete()).toEqual(['anna-iphone', 'ben-iphone']);
	});
	it('nach einem neuen Passwort über einen Link überall', async () => {
		const token = 'n'.repeat(32);
		await db.insert(passwortLink).values({ tokenHash: createHash('sha256').update(token).digest('hex'), benutzerId: ben.id, laeuftAbAm: new Date(Date.now() + 60_000) });
		expect((await rufen('POST', `/passwort/${token}`, { aktion: 'default', felder: { passwort: 'ein neues Passwort' } })).status).toBe(303);
		expect(await geraete()).toEqual(['anna-iphone']);
	});
	it('nicht, wenn die Sitzung nur abläuft: Wer sich auf die Mitteilung verlässt, öffnet Hus vielleicht monatelang nicht', async () => {
		await db.update(sitzung).set({ laeuftAbAm: new Date(0) }).where(eq(sitzung.benutzerId, ben.id));
		expect((await rufen('POST', '/push/stand', { cookies: b, body: {} })).status).toBe(401);
		expect(await an_person(ben.id, { titel: 'x' })).toEqual({ geraete: 1, angekommen: 1, ungewiss: 0 });
	});
});

describe('Die Wege', () => {
	const WEGE = ['/push/anmelden', '/push/abmelden', '/push/stand', '/push/probe', '/push/zuletzt'];
	const body = { anmeldung: abo('neu'), endpunkt: adresse('anna-iphone'), seit_ms: 1000 };

	it('gehen nur mit eigener Sitzung und von der eigenen Seite, mit einem Schlüssel für Programme nie', async () => {
		await zeile(anna, 'anna-iphone');
		const cookies = await keks(anna);
		const { klartext } = await schluessel_anlegen({ name: 'Home Assistant', bereich: 'haushalt', von: anna.id });
		for (const weg of WEGE) {
			const status = async (o: Parameters<typeof rufen>[2]) => (await rufen('POST', weg, { body, ...o })).status;
			expect(await status({}), weg).toBe(401);
			expect(await status({ kopf: { authorization: `Bearer ${klartext}` } }), weg).toBe(401);
			expect(await status({ cookies, herkunft: 'https://fremd.example.net' }), weg).toBe(403);
			expect(await status({ cookies, herkunft: null }), weg).toBe(403);
			expect((await rufen('GET', weg, { cookies })).status, weg).toBe(405);
		}
		expect([await geraete(), post]).toEqual([['anna-iphone'], []]);
	});
	it('nicht für einen Bildschirm an der Wand und nicht in Home Assistant, für Kinder schon', async () => {
		ingress_konfig_setzen({});
		await db.update(benutzer).set({ haBenutzerId: 'id-anna' }).where(eq(benutzer.id, anna.id));
		const wand = await keks(await person('Küche', { rolle: 'anzeige' }));
		for (const weg of WEGE) expect((await rufen('POST', weg, { cookies: wand, body })).status, weg).toBe(403);
		for (const weg of WEGE.filter((w) => w !== '/push/abmelden')) expect((await rufen('POST', weg, { ...HA, body })).daten.fehler, weg).toContain('In Home Assistant');
		expect(await geraete()).toEqual([]);
		expect((await einschalten(await keks(ida), 'ida-ipad')).status).toBe(200);
		expect(await geraete()).toEqual(['ida-ipad']);
	});
	it('nehmen nur ein richtiges Gerät und nur einen Push-Dienst draußen, sonst fragte Hus bald die Nachbarn im Haus', async () => {
		const cookies = await keks(anna);
		const antwort = async (anmeldung: unknown) => (await rufen('POST', '/push/anmelden', { cookies, body: { anmeldung } })).status;
		for (const endpoint of ['http://push.example.net/x', 'https://192.168.1.20/x', 'https://[::1]/x', 'https://nas.local/x', 'https://hass.internal/x', 'https://localhost/x', 'https://web.push.apple.com:8443/x', 'https://a:b@web.push.apple.com/x', 'https://web.push.apple.com/\0', `https://web.push.apple.com/${'x'.repeat(3000)}`, 'https://fritz.box/x', 'https://nas.fritz.box/x', 'https://nas.localdomain/x', 'https://192.168.1.20.nip.io/x', 'https://push.apple.com.example.net/x', 'https://xpush.apple.com.fritz.box/x', 'https://example.net/web.push.apple.com', 'https://storage.googleapis.com/x', 'x', 7]) {
			expect(await antwort({ ...abo('x'), endpoint }), String(endpoint).slice(0, 60)).toBe(400);
		}
		for (const keys of [undefined, null, {}, { p256dh, auth: 'x' }, { p256dh: 'kurz', auth }, { p256dh: 1, auth }]) expect(await antwort({ endpoint: adresse('x'), keys }), JSON.stringify(keys)).toBe(400);
		for (const weg of WEGE.filter((w) => w !== '/push/probe' && w !== '/push/stand')) for (const b of [null, 5, 'x', [], {}]) expect((await rufen('POST', weg, { cookies, body: b })).status, `${weg} ${JSON.stringify(b)}`).toBe(400);
		expect(await geraete()).toEqual([]);
		for (const endpoint of ['https://web.push.apple.com/a', 'https://fcm.googleapis.com/fcm/send/b', 'https://updates.push.services.mozilla.com/wpush/v2/c', 'https://wns2-par02p.notify.windows.com/w/d']) expect(await antwort({ ...abo('x'), endpoint }), endpoint).toBe(200);
	});
	it('jede Person schaltet nur ihr eigenes Gerät aus; schaltet auf einem geteilten jemand anderes ein, gehört es dem', async () => {
		const [a, b] = [await keks(anna), await keks(ben)];
		await einschalten(a, 'ipad');
		await rufen('POST', '/push/abmelden', { cookies: b, body: { endpunkt: adresse('ipad') } });
		const stand = async (cookies: Record<string, string>) => (await rufen('POST', '/push/stand', { cookies, body: { endpunkt: adresse('ipad') } })).daten;
		expect([await geraete(), (await stand(a)).bekannt, (await stand(b)).bekannt]).toEqual([['ipad'], true, false]);
		await einschalten(b, 'ipad');
		expect([await geraete(), (await stand(a)).bekannt, (await stand(b)).bekannt]).toEqual([['ipad'], false, true]);
		await rufen('POST', '/push/abmelden', { cookies: b, body: { endpunkt: adresse('ipad') } });
		expect(await geraete()).toEqual([]);
	});
	it('die Probe geht an die eigenen Geräte und sagt, wie viele sie bekamen', async () => {
		const cookies = await keks(anna);
		for (const [b, n] of [[anna, 'iphone'], [anna, 'mac'], [ben, 'ben']] as const) await zeile(b, n);
		dienst.sagt = (an) => (an.endsWith('/mac') ? Promise.reject(new WebPushError('weg', 410, {}, '', '')) : Promise.resolve());
		expect((await rufen('POST', '/push/probe', { cookies })).daten).toEqual({ angekommen: 1 });
		expect(an_wen()).toEqual(['iphone', 'mac']);
		dienst.env = {};
		expect((await rufen('POST', '/push/probe', { cookies })).status).toBe(409);
	});
	it('der Stand nennt den öffentlichen Schlüssel, ob das Gerät bekannt ist, und ob zuletzt etwas nicht ankam', async () => {
		const cookies = await keks(anna);
		const stand = async (endpunkt?: string) => (await rufen('POST', '/push/stand', { cookies, body: { endpunkt } })).daten;
		expect(await stand()).toEqual({ schluessel: dienst.env.VAPID_PUBLIC_KEY, bekannt: false, gescheitert: false });
		await einschalten(cookies, 'iphone');
		dienst.sagt = () => Promise.reject(new WebPushError('nein', 400, {}, '', ''));
		await probe(anna.id);
		expect(await stand(adresse('iphone'))).toMatchObject({ bekannt: true, gescheitert: true });
		dienst.env = {};
		expect((await stand(adresse('iphone'))).schluessel).toBeNull();
	});
	it('ins Log schreibt mit dem Namen seines Geräts niemand eigene Zeilen', async () => {
		await rufen('POST', '/push/anmelden', { cookies: await keks(anna), body: { anmeldung: abo('x'), geraetename: 'iPhone\n[passkey] anna hat einen Passkey eingerichtet.' } });
		dienst.sagt = () => Promise.reject(new WebPushError('weg', 410, {}, '', ''));
		await an_person(anna.id, { titel: 'x' });
		expect(log.join('|')).toContain('iPhone [passkey]');
		expect(log.join('|')).not.toContain('\n');
	});
});
