/**
 * Die Werte für Mitteilungen (lib/server/push.ts): Ein Kontakt, den der Push-Dienst nicht nimmt, hält keine auf, und mit unbrauchbaren
 * Schlüsseln gibt es keine, während alles andere weiterläuft. `web-push` prüft hier wirklich, nur verschickt wird nichts.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { generateVAPIDKeys } from 'web-push';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { db } from '#lib/server/db';
import { pushAnmeldung, type Benutzer } from '#lib/server/db/schema';
import { leeren, person } from './hilfe';

const { env, setVapidDetails, sendNotification } = vi.hoisted(() => ({ env: {} as Record<string, string>, setVapidDetails: vi.fn(), sendNotification: vi.fn(async () => ({ statusCode: 201 })) }));
vi.mock('./umgebung', async (echt) => {
	const m = { ...((await echt()) as object) };
	for (const k of ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT']) Object.defineProperty(m, k, { get: () => env[k], enumerable: true });
	return m;
});
vi.mock('web-push', async (echt) => {
	const w = (await echt()) as typeof import('web-push');
	setVapidDetails.mockImplementation(w.setVapidDetails);
	return { ...w, setVapidDetails, sendNotification };
});

const PROJEKT = 'https://github.com/bryggers/hus';
let gesagt: string[] = [];
let anna: Benutzer;
beforeEach(async () => {
	const { publicKey, privateKey } = generateVAPIDKeys();
	Object.assign(env, { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: '' });
	await leeren();
	konfig_setzen(konfig_bilden({}));
	anna = await person('Anna');
	await db.insert(pushAnmeldung).values({ benutzerId: anna.id, endpunkt: 'https://push.example.net/a', p256dh: 'p', auth: 'a' });
	gesagt = [];
	for (const wie of ['warn', 'error'] as const) vi.spyOn(console, wie).mockImplementation((...t) => void gesagt.push(t.join(' ')));
	setVapidDetails.mockClear();
	sendNotification.mockClear();
	// Hus prüft sie einmal. Jeder Test beginnt wie nach einem Neustart.
	vi.resetModules();
});
afterEach(() => {
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

/** Zwei Mitteilungen nach einem Start mit diesem Kontakt: was ankam und welcher Kontakt dabei galt. */
async function mit(kontakt: string) {
	env.VAPID_SUBJECT = kontakt;
	const { an_person, push_bereit } = await import('#lib/server/push');
	const kamen = [await an_person(anna.id, { titel: 'x' }), await an_person(anna.id, { titel: 'y' })].map((r) => r.angekommen);
	return { bereit: push_bereit(), kamen, kontakt: setVapidDetails.mock.calls.at(-1)?.[0] };
}

it.each(['mailto:anna@example.net', 'https://hus.example.net'])('%s bleibt, wie es ist', async (kontakt) => {
	expect(await mit(kontakt)).toEqual({ bereit: true, kamen: [1, 1], kontakt });
	expect(gesagt).toEqual([]);
});
it('eine reine E-Mail-Adresse bekommt mailto: davor, leicht vergessen', async () => {
	expect(await mit('anna@example.net')).toEqual({ bereit: true, kamen: [1, 1], kontakt: 'mailto:anna@example.net' });
	expect(gesagt).toEqual([]);
});
it.each(['Anna', 'hus.example.net', 'http://hus.example.net', 'https://localhost', 'https://nas.local:3200', 'https://hus.lan', 'https://192.168.1.20:3200', 'anna@localhost', 'anna@nas.local', 'mailto:', 'mailto:Anna <anna@example.net>'])('statt „%s“ gilt die Projektseite, und das steht einmal im Log', async (kontakt) => {
	expect(await mit(kontakt)).toEqual({ bereit: true, kamen: [1, 1], kontakt: PROJEKT });
	expect(gesagt).toEqual([expect.stringContaining('VAPID_SUBJECT')]);
	expect(gesagt[0]).toContain(PROJEKT);
});
it('mit unbrauchbaren Schlüsseln gibt es keine, das steht einmal im Log ohne den Schlüssel, und auf der Seite, dass es am Server liegt', async () => {
	env.VAPID_PRIVATE_KEY = 'kaputt-und-geheim';
	expect(await mit('mailto:anna@example.net')).toMatchObject({ bereit: false, kamen: [0, 0] });
	expect(sendNotification).not.toHaveBeenCalled();
	expect(gesagt).toEqual([expect.stringContaining('VAPID')]);
	expect(gesagt[0]).not.toContain('geheim');
	const { sitzung_anlegen } = await import('#lib/server/auth');
	const { rufen } = await import('./hilfe');
	expect((await rufen('POST', '/push/stand', { cookies: { hus_sitzung: (await sitzung_anlegen(anna.id)).id }, body: {} })).daten.schluessel).toBeNull();
});
