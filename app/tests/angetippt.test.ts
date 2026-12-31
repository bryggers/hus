/**
 * Mitteilungen antippen (aus Vink): was der Service Worker der Mitteilung mitgibt, was
 * der Server sich merkt, und was die Seite anbietet, wenn iOS den Tipp verschluckt.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateVAPIDKeys } from 'web-push';
import type { Gemeldet } from '#lib/angetippt';
import type { Hinweis } from '#lib/hinweis.svelte';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { pushAnmeldung } from '#lib/server/db/schema';
import { an_person, probe } from '#lib/server/push';
import { erledigt, fertig, gemeldet, zuletzt_gemeldet } from '#lib/server/zuletzt';
import { leeren, person, rufen } from './hilfe';

const sendNotification = vi.hoisted(() => vi.fn(async (_g: { endpoint: string }, _inhalt: string) => ({ statusCode: 201 })));
vi.mock('./umgebung', async (echt) => {
	const { publicKey, privateKey } = generateVAPIDKeys();
	return { ...((await echt()) as object), VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: 'mailto:anna@example.net' };
});
vi.mock('web-push', async (echt) => ({ ...((await echt()) as object), sendNotification }));
const hinweis_zeigen = vi.hoisted(() => vi.fn((_h: Hinweis) => undefined));
vi.mock('../src/lib/hinweis.svelte', () => ({ hinweis_zeigen }));

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	hinweis_zeigen.mockClear();
});

describe('Der Service Worker', () => {
	type Angaben = { body?: string; tag: string; data: { pfad: string } };
	type Hoerer = (e: unknown) => void;
	const zeigen = vi.fn(async (_titel: string, _a: Angaben): Promise<void> => undefined);
	const hoerer: Record<string, Hoerer> = {};
	/** Was in der Mitteilungszentrale liegt, wie auf iOS: Gleiche Marke ersetzt dort nichts. */
	let zentrale: { tag: string; titel: string }[];
	let nachsehen: () => Promise<{ tag: string; close: () => void }[]>;
	let fenster: { url: string; focus: () => Promise<void>; postMessage: (d: unknown) => void }[];
	const openWindow = vi.fn(async () => null);
	// Einmal geladen, nicht je Test neu: Danach hätten Server und Wege jeder seine eigene Datenbank.
	beforeAll(async () => {
		vi.stubGlobal('self', {
			addEventListener: (n: string, h: Hoerer) => (hoerer[n] = h),
			location: { origin: 'https://hus.example.net' },
			registration: { showNotification: zeigen, getNotifications: async (nur?: { tag: string }) => (await nachsehen()).filter((n) => !nur || n.tag === nur.tag) },
			clients: { matchAll: async () => fenster, openWindow }
		});
		await import('../src/service-worker');
	});
	beforeEach(() => {
		[zentrale, fenster] = [[], []];
		openWindow.mockClear();
		nachsehen = async () => zentrale.map((z) => ({ tag: z.tag, close: () => (zentrale = zentrale.filter((x) => x !== z)) }));
		zeigen.mockReset().mockImplementation(async (titel, a) => void zentrale.push({ tag: a.tag, titel }));
	});
	const melden = async (art: string, e: object) => {
		let p: Promise<unknown> = Promise.resolve();
		hoerer[art]({ ...e, waitUntil: (x: Promise<unknown>) => (p = x) });
		await p;
	};
	const push = (daten: unknown) => melden('push', { data: { json: () => daten } });
	const tippen = (pfad?: string) => melden('notificationclick', { notification: { close: () => {}, data: pfad && { pfad } } });

	it('nennt der Mitteilung ihr Ziel, damit iOS die Seite selbst öffnet', async () => {
		await push({ titel: 'A', text: 'b', pfad: '/ablauf/ins-bett', marke: 'm', nr: 'n1' });
		expect(zeigen).toHaveBeenCalledTimes(1);
		expect(zeigen.mock.calls[0]).toMatchObject(['A', { body: 'b', tag: 'm', navigate: 'https://hus.example.net/ablauf/ins-bett', data: { pfad: '/ablauf/ins-bett', nr: 'n1' } }]);
	});
	it('nimmt weg, was sich erledigt hat, mit der nächsten Mitteilung oder, wo es erlaubt ist, ohne etwas zu zeigen', async () => {
		for (const marke of ['klingel', 'offen-tuer', 'bleibt']) await push({ titel: marke, marke });
		await push({ titel: 'Trockner ist fertig', marke: 'fertig', weg: ['offen-tuer', 'gibt-es-nicht'] });
		expect(zentrale.map((z) => z.titel)).toEqual(['klingel', 'bleibt', 'Trockner ist fertig']);
		zeigen.mockClear();
		await push({ titel: 'Es hat geklingelt', text: 'Jemand hat aufgemacht.', marke: 'klingel', nur_weg: true });
		expect(zentrale.map((z) => z.titel)).toEqual(['bleibt', 'Trockner ist fertig']);
		expect(zeigen).not.toHaveBeenCalled();
	});
	it('kommt sie erst viel später an, sagt sie, wann es war', async () => {
		const um = Date.now() / 1000;
		for (const ab of [um + 60, um - 1]) await push({ titel: 'A', text: 'jetzt', marke: `m${ab}`, spaet: { ab, text: 'vorhin' } });
		expect(zeigen.mock.calls.map((c) => c[1].body)).toEqual(['jetzt', 'vorhin']);
	});
	it('zeigt sie auch, wenn der Browser das Ziel ablehnt, das Aufräumen hängt oder nichts Lesbares kam', async () => {
		zeigen.mockRejectedValueOnce(new TypeError('navigate'));
		await push({ titel: 'A', marke: 'm' });
		expect(zeigen).toHaveBeenCalledTimes(2);
		expect(zeigen.mock.calls[1][1]).not.toHaveProperty('navigate');
		nachsehen = () => new Promise(() => {});
		await push({ titel: 'B', marke: 'm' });
		expect(zeigen).toHaveBeenCalledTimes(3);
		await melden('push', { data: { json: () => JSON.parse('<'), text: () => 'roh' } });
		await melden('push', { data: null });
		expect(zeigen.mock.calls.slice(3).map((c) => c[0])).toEqual(['Hus', 'Hus']);
	});
	it('nimmt die vorige derselben Marke weg, iOS ließe beide liegen', async () => {
		await push({ titel: 'Bleibt', marke: 'a' });
		await push({ titel: 'Tor offen', marke: 'b' });
		await push({ titel: 'Tor zu', marke: 'b' });
		expect(zentrale.map((z) => z.titel)).toEqual(['Bleibt', 'Tor zu']);
	});
	it('holt beim Tippen ein offenes Hus nach vorn, auch wenn sich das nicht holen lässt, sonst öffnet er eins', async () => {
		await tippen('/tueren');
		expect(openWindow).toHaveBeenCalledWith('/tueren');
		const postMessage = vi.fn();
		fenster = [{ url: 'https://hus.example.net/jetzt', focus: () => Promise.reject(new Error('nein')), postMessage }];
		await tippen('/tueren');
		await tippen();
		expect(postMessage.mock.calls).toEqual([[{ art: 'oeffnen', pfad: '/tueren' }], [{ art: 'oeffnen', pfad: '/jetzt' }]]);
		expect(openWindow).toHaveBeenCalledTimes(1);
	});
});

describe('Der Server', () => {
	const HIER = 'https://push.example.net/anna';
	let anna: Awaited<ReturnType<typeof person>>;
	let cookies: Record<string, string>;
	beforeEach(async () => {
		await leeren();
		konfig_setzen(konfig_bilden({}));
		anna = await person('Anna');
		cookies = { hus_sitzung: (await sitzung_anlegen(anna.id)).id };
		await db.insert(pushAnmeldung).values({ benutzerId: anna.id, endpunkt: HIER, p256dh: 'p', auth: 'a' });
	});
	afterEach(() => konfig_setzen(undefined));
	const fragen = (body: unknown, kekse = cookies) => rufen('POST', '/push/zuletzt', { cookies: kekse, body });
	const titel = async () => ((await fragen({ endpunkt: HIER, seit_ms: 60_000 })).daten.neu as Gemeldet[]).map((m) => m.titel);

	it('weiß, was zuletzt an das Gerät ging, mit derselben Nummer wie in der Mitteilung', async () => {
		sendNotification.mockClear();
		await an_person(anna.id, { titel: 'Erste', marke: 'a' });
		await an_person(anna.id, { titel: 'Zweite', pfad: '/tueren', marke: 'b' });
		const alle = (await fragen({ endpunkt: HIER, seit_ms: 60_000 })).daten.neu as Gemeldet[];
		expect(alle.slice(0, 2)).toEqual([{ nr: expect.any(String), titel: 'Zweite', pfad: '/tueren' }, { nr: expect.any(String), titel: 'Erste', pfad: '/jetzt' }]);
		expect(JSON.parse(sendNotification.mock.calls[1][1]).nr).toBe(alle[0].nr);
	});
	it('nennt nicht, was sich erledigt hat, und nie die Probe', async () => {
		await an_person(anna.id, { titel: 'Trockner ist fertig', marke: 'fertig-trockner' });
		await probe(anna.id);
		expect(await titel()).toContain('Trockner ist fertig');
		expect(await titel()).not.toContain('Probe');
		erledigt('fertig-trockner');
		expect(await titel()).not.toContain('Trockner ist fertig');
	});
	it('sagt dafür, was sich erledigt hat, auch mit der nächsten Mitteilung, bis es noch einmal kommt', async () => {
		const weg = async () => (await fragen({ endpunkt: HIER, seit_ms: 0 })).daten.weg as string[];
		sendNotification.mockClear();
		await an_person(anna.id, { titel: 'Es hat geklingelt', marke: 'klingel' });
		expect(await weg()).not.toContain('klingel');
		erledigt('klingel');
		expect(await weg()).toContain('klingel');
		await an_person(anna.id, { titel: 'Trockner ist fertig', marke: 'fertig-trockner' });
		expect(JSON.parse(sendNotification.mock.calls[1][1]).weg).toContain('klingel');
		await an_person(anna.id, { titel: 'Es hat geklingelt', marke: 'klingel' });
		expect(JSON.parse(sendNotification.mock.calls[2][1]).weg ?? [], 'die neue nimmt nicht sich selbst weg').not.toContain('klingel');
		expect(await weg()).not.toContain('klingel');
	});
	it('nennt nichts, was vor dem Weggehen kam, ersetzt wurde oder älter als zwölf Stunden ist', () => {
		vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T08:00:00Z') });
		const kam = (t: string, marke: string) => gemeldet('g', fertig({ titel: t, marke }));
		const seit = (min: number) => zuletzt_gemeldet('g', min * 60_000).map((m) => m.titel);
		kam('Früh', 'a');
		vi.setSystemTime(new Date('2027-01-10T08:10:00Z'));
		kam('Alt', 'b');
		kam('Neu', 'b');
		expect(seit(5)).toEqual(['Neu']);
		expect(seit(60)).toEqual(['Neu', 'Früh']);
		vi.setSystemTime(new Date('2027-01-10T20:05:00Z'));
		expect(seit(99 * 60)).toEqual(['Neu']);
		expect(zuletzt_gemeldet('anderes', 60_000)).toEqual([]);
	});
	it('sagt es nur dem, dem das Gerät gehört', async () => {
		const ben = { hus_sitzung: (await sitzung_anlegen((await person('Ben')).id)).id };
		expect((await fragen({ endpunkt: HIER, seit_ms: 1 }, ben)).status).toBe(404);
		expect((await fragen({ endpunkt: HIER, seit_ms: 1 }, {})).status).toBe(401);
		for (const k of [{ endpunkt: HIER }, { endpunkt: HIER, seit_ms: -1 }, { endpunkt: 7, seit_ms: 1 }]) expect((await fragen(k)).status, JSON.stringify(k)).toBe(400);
	});
});

describe('Die Seite', () => {
	const IPHONE = { standalone: true, maxTouchPoints: 5 };
	/** Was der Server nennt, und die Nummern, die noch in der Mitteilungszentrale liegen. */
	let kam: Gemeldet[], liegt: string[], weg: string[], sicht: () => void;
	const geschlossen = vi.fn();
	const gefragt = vi.fn();
	const oeffnen = vi.fn();
	const dokument = { visibilityState: 'visible', addEventListener: (_: string, h: () => void) => (sicht = h), removeEventListener: () => {} };
	const M = (nr: string, titel: string): Gemeldet => ({ nr, titel, pfad: `/ablauf/${nr}` });
	async function seite(geraet: object = IPHONE, pfad = '/jetzt') {
		vi.useFakeTimers({ now: new Date('2026-12-24T10:00:00Z') });
		[kam, liegt, weg, sicht] = [[], [], [], () => {}];
		geschlossen.mockClear();
		oeffnen.mockClear();
		dokument.visibilityState = 'visible';
		const dienst = { pushManager: { getSubscription: async () => ({ endpoint: 'https://push.example.net/anna' }) }, getNotifications: async () => liegt.map((nr) => ({ data: { nr }, tag: `marke-${nr}`, close: () => geschlossen(nr) })) };
		vi.stubGlobal('navigator', { ...geraet, serviceWorker: { getRegistration: async () => dienst } });
		vi.stubGlobal('document', dokument);
		vi.stubGlobal('location', { pathname: pfad, search: '' });
		vi.stubGlobal('fetch', async (_: string, o: { body: string }) => (gefragt(JSON.parse(o.body)), Response.json({ neu: kam, weg })));
		vi.doMock('../src/lib/pfad', () => ({ pfad: (p: string) => p }));
		const { nach_tipp_sehen } = await import('#lib/angetippt');
		const ende = nach_tipp_sehen(oeffnen);
		// Beim Öffnen fragt sie einmal, ob es etwas aufzuräumen gibt.
		await vi.advanceTimersByTimeAsync(0);
		gefragt.mockClear();
		return ende;
	}
	const weg_und_zurueck = async (minuten = 10) => {
		dokument.visibilityState = 'hidden';
		sicht();
		vi.setSystemTime(Date.now() + minuten * 60_000);
		dokument.visibilityState = 'visible';
		sicht();
		await vi.advanceTimersByTimeAsync(1500);
	};
	const angebot = () => hinweis_zeigen.mock.calls.map((c) => c[0].text);

	it('bietet an, was nicht mehr in der Mitteilungszentrale liegt, und der Knopf führt hin', async () => {
		await seite();
		[kam, liegt] = [[M('8', 'Trockner ist fertig'), M('7', 'Ins Bett gehen hängt')], ['8']];
		await weg_und_zurueck();
		expect(gefragt).toHaveBeenCalledWith({ endpunkt: 'https://push.example.net/anna', seit_ms: 10 * 60_000 + 900 });
		expect(angebot()).toEqual(['Zuletzt gemeldet: Ins Bett gehen hängt']);
		await hinweis_zeigen.mock.calls[0][0].ansehen!();
		expect(oeffnen).toHaveBeenCalledWith('/ablauf/7');
	});
	it('schweigt, wenn noch alles daliegt, nichts kam oder man schon dort ist', async () => {
		await seite();
		await weg_und_zurueck();
		[kam, liegt] = [[M('7', 'Ins Bett gehen hängt')], ['7']];
		await weg_und_zurueck();
		await seite(IPHONE, '/ablauf/7');
		kam = [M('7', 'Ins Bett gehen hängt')];
		await weg_und_zurueck();
		expect(angebot()).toEqual([]);
	});
	it('kommt iOS ihr zuvor oder geht man gleich wieder, fragt sie nicht', async () => {
		const ende = await seite();
		kam = [M('7', 'Ins Bett gehen hängt')];
		dokument.visibilityState = 'hidden';
		sicht();
		dokument.visibilityState = 'visible';
		sicht();
		await vi.advanceTimersByTimeAsync(300);
		ende();
		await vi.advanceTimersByTimeAsync(3000);
		expect(gefragt).not.toHaveBeenCalled();
	});
	it('nimmt weg, was sich erledigt hat, beim Öffnen und beim Wiederkommen, auch am Mac', async () => {
		for (const geraet of [IPHONE, { maxTouchPoints: 0 }]) {
			await seite(geraet);
			[liegt, weg] = [['7', '8'], ['marke-7', 'marke-9']];
			await weg_und_zurueck();
			expect(geschlossen.mock.calls).toEqual([['7']]);
		}
		expect(angebot()).toEqual([]);
	});
	it('hält still ohne Netz, und wo der Tipp ankommt, bietet sie nichts an', async () => {
		await seite();
		vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('offline')));
		await weg_und_zurueck();
		for (const geraet of [{ standalone: false, maxTouchPoints: 5 }, { maxTouchPoints: 5 }, { standalone: true, maxTouchPoints: 0 }]) {
			await seite(geraet);
			kam = [M('7', 'Ins Bett gehen hängt')];
			await weg_und_zurueck();
		}
		expect(angebot()).toEqual([]);
	});
});
