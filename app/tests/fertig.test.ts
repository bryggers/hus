/** „Spülmaschine ist fertig“: wer es wann erfährt, was in der Nachtruhe geschieht, und was jede Person für sich einstellt. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { generateVAPIDKeys, WebPushError } from 'web-push';
import type { Ende } from '#lib/durchgang';
import { db } from '#lib/server/db';
import { benutzer, fertigMeldung, pushAnmeldung, type Benutzer } from '#lib/server/db/schema';
import { fertig_melden, maschine_waehlen, ruhe_setzen, ruhe_von, stumme } from '#lib/server/fertig';
import { zuletzt_gemeldet } from '#lib/server/zuletzt';
import { leeren, person } from './hilfe';

const dienst = vi.hoisted(() => ({ env: {} as Record<string, string | undefined>, post: [] as { an: string; titel: string; text?: string; pfad: string; marke: string }[], sagt: (_an: string, _leitung: { stand: boolean }): Promise<unknown> => Promise.resolve() }));
vi.mock('./umgebung', async (echt) => {
	const m = { ...((await echt()) as object) };
	for (const k of ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT']) Object.defineProperty(m, k, { get: () => dienst.env[k], enumerable: true });
	return m;
});
vi.mock('web-push', async (echt) => ({
	...((await echt()) as object),
	sendNotification: async (abo: { endpoint: string }, inhalt: string, o: { agent: { stand: boolean } }) => {
		dienst.post.push({ an: abo.endpoint.split('/').at(-1)!, ...JSON.parse(inhalt) });
		return dienst.sagt(abo.endpoint, o.agent);
	}
}));
const VAPID = generateVAPIDKeys();

const s = (wann: string) => Date.parse(`2027-01-12T${wann}:00+01:00`) / 1000;
const morgen = (wann: string) => s(wann) + 86_400;
/** Je Test eine andere: Was Hus schon vorgemerkt hat, weiß es, solange es läuft. */
let nr = 0;
let maschine: string;
let laeuft: Set<string>;
const ende = (von: string, um: string, gesehen = true): Ende => ({ von: s(von), um: s(um), gesehen });
/** Eine Minute im Leben von Hus. */
const minute = (jetzt: number, ...e: Ende[]) => fertig_melden(e.map((x) => ({ id: maschine, ende: x })), { name: () => 'Spülmaschine', laeuft: (id) => laeuft.has(id), jetzt });
const kam = () => dienst.post.splice(0).map((p) => `${p.an}: ${p.titel}${p.text ? `. ${p.text}` : ''}`).sort();
const geraet = (b: Benutzer, name: string) => db.insert(pushAnmeldung).values({ benutzerId: b.id, endpunkt: `https://push.example.net/${name}`, p256dh: 'p', auth: 'a' });

let anna: Benutzer;
let ben: Benutzer;
beforeEach(async () => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
	await leeren();
	Object.assign(dienst, { env: { VAPID_PUBLIC_KEY: VAPID.publicKey, VAPID_PRIVATE_KEY: VAPID.privateKey, VAPID_SUBJECT: 'mailto:anna@example.net' }, sagt: () => Promise.resolve() });
	dienst.post.length = 0;
	[maschine, laeuft] = [`binary_sensor.spuelmaschine_${++nr}`, new Set()];
	[anna, ben] = [await person('Anna'), await person('Ben')];
	await geraet(anna, 'anna-iphone');
	await geraet(anna, 'anna-mac');
	await geraet(ben, 'ben-iphone');
});
afterEach(() => void vi.restoreAllMocks());

describe('Am Tag', () => {
	it('kommt sie einmal, auf jedes Gerät, und ein Tipp führt zur Maschine', async () => {
		await minute(s('11:38'), ende('09:20', '11:35'));
		expect(dienst.post[0]).toMatchObject({ pfad: `/geraet/${maschine}`, marke: `fertig-${maschine}` });
		expect(kam()).toEqual(['anna-iphone', 'anna-mac', 'ben-iphone'].map((g) => `${g}: Spülmaschine ist fertig. Seit 11:35 Uhr.`));
		for (const t of ['11:39', '12:05', '12:33', '13:05']) await minute(s(t), ende('09:20', '11:35'));
		expect(kam()).toEqual([]);
	});
	it('auch wenn Hus den Schluss später anders rechnet oder sie doch noch abpumpt: Es ist derselbe Lauf', async () => {
		await minute(s('11:11'), ende('09:20', '10:50', false));
		expect(kam()).toHaveLength(3);
		await minute(s('11:38'), ende('09:20', '11:35'));
		await minute(s('11:39'), ende('09:21', '11:36'));
		expect(kam()).toEqual([]);
		await minute(s('14:23'), ende('12:00', '14:20'));
		expect(kam()).toHaveLength(3);
	});
	it('nach einem Neustart nicht noch einmal, aber was Hus dabei verpasst hat, kommt nach', async () => {
		await minute(s('11:38'), ende('09:20', '11:35'));
		kam();
		vi.resetModules();
		const neu = await import('#lib/server/fertig');
		const weiter = (jetzt: number, e: Ende) => neu.fertig_melden([{ id: maschine, ende: e }], { name: () => 'Spülmaschine', laeuft: () => false, jetzt });
		await weiter(s('11:45'), ende('09:20', '11:35'));
		expect(kam()).toEqual([]);
		await weiter(s('15:05'), ende('12:20', '14:30'));
		expect(kam()).toHaveLength(3);
		await weiter(s('18:45'), ende('16:00', '17:30'));
		expect(kam(), 'nach mehr als einer Stunde ist es keine Nachricht mehr').toEqual([]);
	});
	it('sah Hus das Ende nicht, wartet es zwanzig Minuten und nennt keine Uhrzeit', async () => {
		for (const t of ['10:51', '11:01', '11:09']) await minute(s(t), ende('09:20', '10:50', false));
		expect(kam()).toEqual([]);
		await minute(s('11:10'), ende('09:20', '10:50', false));
		expect(kam()).toContain('ben-iphone: Spülmaschine ist fertig');
	});
	it('niemandem ohne Gerät, der entfernt ist oder an der Wand hängt, Kindern schon', async () => {
		const [weg, wand, ida] = [await person('Carla', { entferntAm: new Date() }), await person('Küche', { rolle: 'anzeige' }), await person('Ida', { rolle: 'kind' })];
		for (const [b, n] of [[weg, 'carla'], [wand, 'wand'], [ida, 'ida']] as const) await geraet(b, n);
		await person('Ohne Gerät');
		await minute(s('11:38'), ende('09:20', '11:35'));
		expect(kam().map((x) => x.split(':')[0])).toEqual(['anna-iphone', 'anna-mac', 'ben-iphone', 'ida']);
		expect(await db.$count(fertigMeldung)).toBe(3);
	});
	it('ist kein Gerät zu erreichen, versucht es Hus jede Minute wieder, höchstens einen Tag', async () => {
		dienst.sagt = (an) => (an.includes('ben') ? Promise.reject(new Error('Socket timeout')) : Promise.resolve());
		await minute(s('08:04'), ende('06:00', '08:01'));
		expect(kam()).toHaveLength(3);
		await minute(s('08:05'));
		expect(kam()).toEqual(['ben-iphone: Spülmaschine ist fertig. Seit 08:01 Uhr.']);
		await minute(morgen('08:02'));
		expect(kam()).toEqual([]);
		dienst.sagt = () => Promise.resolve();
		await minute(morgen('08:03'));
		expect(kam()).toEqual([]);
	});
	it('lehnt der Push-Dienst ab, etwa nach neuen Schlüsseln, fragt Hus ihn nicht jede Minute wieder', async () => {
		dienst.sagt = () => Promise.reject(new WebPushError('nein', 403, {}, '', ''));
		await minute(s('08:04'), ende('06:00', '08:01'));
		expect(kam()).toHaveLength(3);
		await minute(s('08:05'));
		expect(kam()).toEqual([]);
		// Die nächste Ladung versucht es wieder: Vielleicht hat inzwischen jemand die Mitteilungen neu eingeschaltet.
		dienst.sagt = () => Promise.resolve();
		await minute(s('11:38'), ende('09:20', '11:35'));
		expect(kam()).toHaveLength(3);
	});
	it('antwortet der Push-Dienst nicht zu Ende, hat er sie vielleicht: Dann kommt sie nicht jede Minute noch einmal', async () => {
		dienst.sagt = (_, leitung) => ((leitung.stand = true), Promise.reject(new Error('Socket timeout')));
		await minute(s('11:38'), ende('09:20', '11:35'));
		expect(kam()).toHaveLength(3);
		for (const t of ['11:39', '11:40']) await minute(s(t), ende('09:20', '11:35'));
		expect(kam()).toEqual([]);
		// Kam die Verbindung gar nicht zustande, etwa weil das Internet weg ist, schon.
		dienst.sagt = () => Promise.reject(new Error('Socket timeout'));
		await minute(s('18:04'), ende('16:00', '18:01'));
		dienst.sagt = () => Promise.resolve();
		await minute(s('18:05'));
		expect(kam()).toHaveLength(6);
		await minute(s('18:06'));
		expect(kam()).toEqual([]);
	});
	it('ohne Schlüssel für den Push-Dienst merkt sich Hus auch nichts', async () => {
		dienst.env = {};
		await minute(s('11:38'), ende('09:20', '11:35'));
		expect([kam(), await db.$count(fertigMeldung)]).toEqual([[], 0]);
	});
	it('fehlt die Maschine in Home Assistant, kommt sie, sobald es sie wieder gibt, und sonst nach einem Tag nicht mehr', async () => {
		const ohne = (jetzt: number) => fertig_melden([], { name: () => null, laeuft: () => false, jetzt });
		await fertig_melden([{ id: maschine, ende: ende('09:20', '11:35') }], { name: () => null, laeuft: () => false, jetzt: s('11:38') });
		await ohne(s('11:39'));
		expect(kam()).toEqual([]);
		await minute(s('11:40'));
		expect(kam()).toHaveLength(3);
		await fertig_melden([{ id: maschine, ende: ende('17:00', '19:00') }], { name: () => null, laeuft: () => false, jetzt: s('19:03') });
		await ohne(morgen('19:01'));
		expect((await db.select().from(fertigMeldung)).filter((z) => z.offen)).toEqual([]);
	});
	it('läuft sie wieder, bietet Hus die alte auch nach einem verschluckten Tipp nicht mehr an', async () => {
		await minute(s('11:38'), ende('09:20', '11:35'));
		const da = () => zuletzt_gemeldet('https://push.example.net/anna-iphone', 60_000).map((m) => m.pfad);
		expect(da()).toContain(`/geraet/${maschine}`);
		laeuft.add(maschine);
		await minute(s('11:54'));
		expect(da()).not.toContain(`/geraet/${maschine}`);
	});
});

describe('In der Nachtruhe', () => {
	beforeEach(async () => void (await ruhe_setzen(ben, null)));

	it('wartet sie bis zum Morgen, auch über einen Neustart. Wer keine hat, bekommt sie gleich', async () => {
		await minute(morgen('00:55'), { von: s('22:50'), um: morgen('00:52'), gesehen: true });
		expect(kam()).toEqual(['ben-iphone: Spülmaschine ist fertig. Seit 00:52 Uhr.']);
		await minute(morgen('06:59'));
		expect(kam()).toEqual([]);
		vi.resetModules();
		const neu = await import('#lib/server/fertig');
		for (const t of ['07:00', '07:01']) await neu.fertig_melden([], { name: () => 'Spülmaschine', laeuft: () => false, jetzt: morgen(t) });
		expect(kam()).toEqual(['anna-iphone: Spülmaschine ist fertig. Seit 00:52 Uhr.', 'anna-mac: Spülmaschine ist fertig. Seit 00:52 Uhr.']);
	});
	it('auch wenn die Ruhe elf Stunden und länger dauert, und war es gestern, steht es dabei', async () => {
		for (const [von, bis, um] of [[18, 7, '18:30'], [19, 8, '19:20'], [20, 10, '21:30'], [19, 7, '18:58'], [22, 7, '23:40'], [8, 7, '08:30']] as const) {
			maschine = `${maschine}x`;
			await ruhe_setzen(anna, { von, bis });
			await minute(s(um) + 200, { von: s(um) - 7200, um: s(um), gesehen: true });
			kam();
			const morgens = morgen(`${String(bis).padStart(2, '0')}:00`);
			await minute(morgens - 60);
			expect(kam(), `${von}–${bis} zu früh`).toEqual([]);
			await minute(morgens);
			expect(kam(), `${von}–${bis}`).toEqual(['anna-iphone', 'anna-mac'].map((g) => `${g}: Spülmaschine ist fertig. Seit gestern, ${um} Uhr.`));
		}
	});
	it('läuft sie bis dahin schon wieder, war jemand da, und es kommt nichts', async () => {
		await minute(morgen('00:55'), { von: s('22:50'), um: morgen('00:52'), gesehen: true });
		kam();
		laeuft.add(maschine);
		await minute(morgen('06:40'));
		laeuft.clear();
		await minute(morgen('07:00'));
		expect(kam()).toEqual([]);
	});
	it('schaltet jemand die Maschine nachts ab, kommt auch am Morgen nichts', async () => {
		await minute(morgen('00:55'), { von: s('22:50'), um: morgen('00:52'), gesehen: true });
		kam();
		await maschine_waehlen(anna, maschine, false);
		await minute(morgen('07:00'));
		expect(kam()).toEqual([]);
	});
	it('die Stunden zählen in Berlin, auch im Sommer', async () => {
		const juli = (t: string) => Date.parse(`2027-07-12T${t}:00+02:00`) / 1000;
		await minute(juli('21:59'), { von: juli('20:00'), um: juli('21:56'), gesehen: true });
		expect(kam()).toHaveLength(3);
		maschine = `${maschine}_b`;
		await minute(juli('22:03'), { von: juli('20:00'), um: juli('22:00'), gesehen: true });
		expect(kam()).toEqual(['ben-iphone: Spülmaschine ist fertig. Seit 22:00 Uhr.']);
	});
});

describe('Jede Person für sich', () => {
	const zeile = async (b: Benutzer) => (await db.select().from(fertigMeldung).where(and(eq(fertigMeldung.benutzerId, b.id), eq(fertigMeldung.geraetId, maschine))))[0];
	it('von selbst meldet sich jede, wer eine abschaltet, bekommt nur die nicht', async () => {
		expect([...(await stumme(anna.id))]).toEqual([]);
		await maschine_waehlen(anna, maschine, false);
		expect([[...(await stumme(anna.id))], [...(await stumme(ben.id))]]).toEqual([[maschine], []]);
		await minute(s('11:38'), ende('09:20', '11:35'));
		expect(kam()).toEqual(['ben-iphone: Spülmaschine ist fertig. Seit 11:35 Uhr.']);
	});
	it('schaltet sie wieder ein, gilt es ab dem nächsten Lauf, nicht für den, der schon vorbei ist', async () => {
		await maschine_waehlen(anna, maschine, false);
		await minute(s('11:38'), ende('09:20', '11:35'));
		kam();
		await maschine_waehlen(anna, maschine, true);
		expect(await zeile(anna)).toMatchObject({ an: true, offen: false });
		await minute(s('11:44'), ende('09:20', '11:35'));
		expect(kam()).toEqual([]);
		await minute(s('18:04'), ende('16:00', '18:01'));
		expect(kam()).toHaveLength(3);
	});
	it('die Nachtruhe steht von selbst auf 22 bis 7 Uhr und lässt sich ändern und abschalten', async () => {
		const jetzt = async () => ruhe_von((await db.select().from(benutzer).where(eq(benutzer.id, anna.id)))[0]);
		expect(await jetzt()).toEqual({ von: 22, bis: 7 });
		await ruhe_setzen(anna, { von: 0, bis: 6 });
		expect(await jetzt()).toEqual({ von: 0, bis: 6 });
		await ruhe_setzen(anna, null);
		expect(await jetzt()).toBeNull();
		for (const ruhe of [{ von: 24, bis: 7 }, { von: -1, bis: 7 }, { von: 1.5, bis: 7 }, { von: NaN, bis: 7 }, { von: 7, bis: 7 }]) await expect(ruhe_setzen(anna, ruhe), JSON.stringify(ruhe)).rejects.toThrow();
		expect(await jetzt()).toBeNull();
	});
});
