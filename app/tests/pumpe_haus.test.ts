/** Von Türkontakt, Klingel, Kamera und Pumpe bis aufs Handy: wer es bekommt, was nach einem Ausfall geschieht, und die Schalter im eigenen Konto. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { WebPushError } from 'web-push';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { abwesend_nachholen } from '#lib/server/abwesend';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { benutzer, fertigMeldung, geraet, pushAnmeldung, zugang, type Benutzer } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { haus, haus_beenden, meldende_anlaesse, meldende_schalter, verbinden } from '#lib/server/haus';
import { zuletzt_gemeldet } from '#lib/server/zuletzt';
import { bis, leeren, person, rufen } from './hilfe';

type Post = { an: string; titel: string; text?: string; weg?: string[]; nur_weg?: true; spaet?: { ab: number; text: string }; pfad: string; marke: string; urgency: string };
const dienst = vi.hoisted(() => ({ post: [] as unknown[], sagt: (_an: string): Promise<unknown> => Promise.resolve() }));
const post = dienst.post as Post[];
vi.mock('web-push', async (echt) => ({
	...((await echt()) as object),
	sendNotification: async (abo: { endpoint: string }, inhalt: string, o: { urgency: string; TTL: number }) => {
		const an = abo.endpoint.split('/').at(-1)!;
		await dienst.sagt(an);
		dienst.post.push({ an, urgency: o.urgency, TTL: o.TTL, ...JSON.parse(inhalt) });
	}
}));
vi.mock('./umgebung', async (echt) => {
	const { publicKey, privateKey } = (await vi.importActual<typeof import('web-push')>('web-push')).generateVAPIDKeys();
	return { ...((await echt()) as object), VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: 'mailto:anna@example.net' };
});

const [HAUSTUER, GARTENTUER, KLINGEL, PERSON, GARTEN] = ['binary_sensor.haustuer', 'binary_sensor.garage_fenster', 'binary_sensor.klingel', 'binary_sensor.garten_person', 'camera.garten'];
const gleich = (ms = 80) => new Promise((f) => setTimeout(f, ms));
let s: Spielhaus;
let anna: Benutzer;
let ben: Benutzer;
let ida: Benutzer;
const kekse: Record<string, Record<string, string>> = {};
beforeAll(async () => {
	for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ zeit: 'weg' });
	s.zaehler_anhalten();
	s.dazu(KLINGEL, 'on', { friendly_name: 'Klingel', device_class: 'door' });
	s.dazu(PERSON, 'off', { friendly_name: 'Garten Person erkannt' });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	// Nachtruhe den ganzen Tag bis auf eine Stunde: Hier zählt sie nicht.
	[anna, ben] = [await person('Anna', { ruheVon: 1, ruheBis: 0 }), await person('Ben')];
	ida = await person('Ida', { rolle: 'kind' });
	const wand = await person('Küche', { rolle: 'anzeige' });
	for (const [name, b] of [['anna', anna], ['ben', ben], ['ida', ida], ['wand', wand]] as const) {
		kekse[name] = { hus_sitzung: (await sitzung_anlegen(b.id)).id };
		await db.insert(pushAnmeldung).values({ benutzerId: b.id, endpunkt: `https://push.example.net/${name}`, p256dh: 'p', auth: 'a' });
	}
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	await einrichtung_laden(JSON.stringify({ geraete: { [HAUSTUER]: { angaben: { lang: 'Haustür' } }, [GARTENTUER]: { angaben: { lang: 'Fenster Garage', paket: 'in der Garage' } }, [GARTEN]: { sichtbar: true, name: 'Garten', angaben: { person: PERSON, ort: 'im Garten' } } }, einstellungen: { klingel: { entity: KLINGEL, bei: 'off', tuer: HAUSTUER } } }));
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
/** Alles zu, alle weg, und was davor war, ist vergessen: Jemand war da und hat aufgemacht, falls es noch klingelte. */
beforeEach(async () => {
	for (const id of [HAUSTUER, GARTENTUER, PERSON]) s.setzen(id, 'off');
	s.setzen('person.anna', 'home');
	await bis(() => haus().geraete['person.anna'].da === true);
	for (const z of ['on', 'off']) s.setzen(HAUSTUER, z);
	await bis(() => haus().geraete[HAUSTUER].stand === 'zu');
	await gleich(30);
	s.setzen('person.anna', 'not_home');
	await bis(() => haus().geraete['person.anna'].da === false);
	post.length = 0;
	dienst.sagt = () => Promise.resolve();
	await db.delete(fertigMeldung);
});
afterEach(() => void vi.useRealTimers());

const klingeln = () => ['off', 'on'].forEach((z) => s.setzen(KLINGEL, z));
const kam = async (n: number) => {
	await bis(() => post.length >= n);
	await gleich();
	return post.splice(0).sort((a, b) => a.an.localeCompare(b.an));
};

it('geht die Haustür auf, erfahren es alle Erwachsenen sofort, auch in der Nachtruhe, und ein Tipp öffnet „Türen“', async () => {
	s.setzen(HAUSTUER, 'on');
	const l = await kam(2);
	expect(l.map((p) => p.an)).toEqual(['anna', 'ben']);
	expect(l[0]).toMatchObject({ titel: 'Haustür geöffnet', text: 'Niemand ist zu Hause.', spaet: { text: expect.stringMatching(/^Um \d\d:\d\d Uhr, als niemand zu Hause war\.$/) }, pfad: '/tueren', marke: `offen-${HAUSTUER}`, urgency: 'high' });
	expect(l[0].spaet!.ab - Date.now() / 1000).toBeGreaterThan(590);
});
it('nichts, solange jemand da ist, auch ein Gast, den Hus nicht zeigt, und nichts von Innentüren und Toren', async () => {
	s.dazu('zone.home', '1', { friendly_name: 'Zuhause' });
	await einrichtung_laden(JSON.stringify({ geraete: { 'binary_sensor.badtuer': { angaben: { innen: true } } } }));
	s.setzen('zone.home', '1', { persons: ['person.gast'] });
	await gleich();
	s.setzen(HAUSTUER, 'on');
	await gleich();
	expect(post).toEqual([]);
	s.setzen(HAUSTUER, 'off');
	s.setzen('zone.home', '0');
	s.setzen('binary_sensor.badtuer', 'off');
	s.setzen('binary_sensor.badtuer', 'on');
	s.setzen('cover.garagentor', 'closed');
	s.setzen('cover.garagentor', 'open');
	await gleich();
	expect(post).toEqual([]);
	s.setzen(HAUSTUER, 'on');
	expect(await kam(2)).toHaveLength(2);
});
it('ein Paket: geklingelt, die Tür kurz auf und wieder zu. Der Taster der Klingel ist selbst ein Türkontakt, aber keine Tür', async () => {
	klingeln();
	expect((await kam(2)).map((p) => [p.titel, p.text, p.pfad])).toEqual(Array(2).fill(['Es hat geklingelt', 'Niemand ist zu Hause.', '/jetzt']));
	s.setzen(GARTENTUER, 'on');
	await gleich();
	expect(post).toEqual([]);
	s.setzen(GARTENTUER, 'off');
	const l = await kam(2);
	expect(l.map((p) => [p.an, p.titel, p.marke])).toEqual(['anna', 'ben'].map((an) => [an, 'Paket in der Garage', `paket-${GARTENTUER}`]));
	expect(l[0].text).toMatch(/^Um \d\d:\d\d Uhr geklingelt, danach ging die Tür kurz auf\.$/);
	expect(l[0]).not.toHaveProperty('spaet');
});
it('bleibt sie offen, meldet sie sich nach zwei Minuten von selbst, ohne dass sich am Haus etwas rührt', async () => {
	klingeln();
	await kam(2);
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], shouldAdvanceTime: true });
	s.setzen(GARTENTUER, 'on');
	await gleich();
	vi.advanceTimersByTime(100_000);
	await gleich();
	expect(post).toEqual([]);
	vi.advanceTimersByTime(21_000);
	expect((await kam(2)).map((p) => p.titel)).toEqual(['Fenster Garage geöffnet', 'Fenster Garage geöffnet']);
});
it('war die Leitung weg, als sie aufging, kommt es, sobald sie wieder steht', async () => {
	s.abreissen();
	await bis(() => haus().leitung !== 'ja');
	s.setzen(HAUSTUER, 'on');
	await bis(() => haus().leitung === 'ja');
	expect((await kam(2)).map((p) => p.titel)).toEqual(['Haustür geöffnet', 'Haustür geöffnet']);
});

describe('Eine Pumpe braucht Hilfe', () => {
	const [PUMPE, NOT_AUS, LAEUFT, SAISON] = ['switch.pumpe', 'binary_sensor.pumpe_not_aus', 'binary_sensor.pumpe_laeuft', 'input_boolean.pumpe_saison'];
	const FIREFOX = 'https://updates.push.services.mozilla.com/wpush/v2/ben-mac';
	const JETZT = new Date('2027-06-12T14:30:00+02:00').getTime();
	const ruhe = (b: Benutzer, ruheVon: number | null, ruheBis: number | null) => db.update(benutzer).set({ ruheVon, ruheBis }).where(eq(benutzer.id, b.id));
	const angaben = { stoerung: NOT_AUS, laeuft: LAEUFT, dauerlauf: 3, nur_wenn: SAISON };
	beforeAll(async () => {
		s.dazu(PUMPE, 'on', { friendly_name: 'Gartenpumpe' }, 'garten');
		for (const [id, z] of [[NOT_AUS, 'off'], [LAEUFT, 'off'], [SAISON, 'on']]) s.dazu(id, z);
		await einrichtung_laden(JSON.stringify({ geraete: { [PUMPE]: { sichtbar: true, name: 'Gartenpumpe', symbol: 'pumpe', angaben } } }));
		await bis(() => meldende_schalter().length === 1, 8000);
	});
	beforeEach(async () => {
		await ruhe(anna, null, null);
		await ruhe(ben, null, null);
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], shouldAdvanceTime: true, now: JETZT });
	});
	afterEach(async () => {
		for (const id of [NOT_AUS, LAEUFT]) s.setzen(id, 'off');
		await gleich();
		if (vi.isFakeTimers()) vi.advanceTimersByTime(121_000);
		await gleich();
	});
	it('der Not-Aus kommt an alle Erwachsenen, auch wenn jemand da ist, und führt nach „Jetzt“', async () => {
		s.setzen('person.ben', 'home');
		s.setzen(NOT_AUS, 'on');
		const l = await kam(2);
		expect(l.map((p) => p.an)).toEqual(['anna', 'ben']);
		expect(l[0]).toMatchObject({ titel: 'Gartenpumpe: Not-Aus', text: expect.stringMatching(/^Seit \d\d:\d\d Uhr\.$/), pfad: '/jetzt', marke: `stoerung-${PUMPE}`, urgency: 'high' });
		s.setzen('person.ben', 'not_home');
	});
	it('wer Nachtruhe hat, erfährt ihn danach, und gar nicht, wenn er bis dahin weg ist', async () => {
		await ruhe(anna, 14, 16);
		s.setzen(NOT_AUS, 'on');
		expect((await kam(1)).map((p) => p.an)).toEqual(['ben']);
		await abwesend_nachholen();
		expect(post).toEqual([]);
		await ruhe(anna, 13, 14);
		await abwesend_nachholen();
		expect(post.splice(0).map((p) => p.an)).toEqual(['anna']);

		s.setzen(NOT_AUS, 'off');
		await gleich();
		vi.advanceTimersByTime(121_000);
		await gleich();
		await ruhe(anna, 14, 16);
		s.setzen(NOT_AUS, 'on');
		expect((await kam(1)).map((p) => p.an)).toEqual(['ben']);
		s.setzen(NOT_AUS, 'off');
		await gleich();
		await ruhe(anna, null, null);
		await abwesend_nachholen();
		expect(post, 'die Ruhe endet, während der Not-Aus eben weg ging').toEqual([]);
		vi.advanceTimersByTime(121_000);
		await gleich();
		await abwesend_nachholen();
		expect(post).toEqual([]);
	});
	it('speichert jemand denselben Zugang neu, geht nichts verloren und nichts kommt doppelt', async () => {
		await ruhe(anna, 14, 16);
		s.setzen(NOT_AUS, 'on');
		expect((await kam(1)).map((p) => p.an)).toEqual(['ben']);
		vi.advanceTimersByTime(15 * 60_000);
		await verbinden();
		await bis(() => haus().leitung === 'ja' && meldende_schalter().length === 1);
		await gleich();
		expect(post).toEqual([]);
		await ruhe(anna, null, null);
		await abwesend_nachholen();
		expect((await kam(1)).map((p) => p.an)).toEqual(['anna']);
	});
	it('ohne Leitung wartet er: Vielleicht ist er schon vorbei', async () => {
		await ruhe(anna, 14, 16);
		s.setzen(NOT_AUS, 'on');
		await kam(1);
		await ruhe(anna, null, null);
		s.abreissen();
		await bis(() => haus().leitung !== 'ja');
		await abwesend_nachholen();
		await gleich();
		expect(post).toEqual([]);
		s.setzen(NOT_AUS, 'off');
		await bis(() => haus().leitung === 'ja');
		await abwesend_nachholen();
		await gleich();
		expect(post).toEqual([]);
	});
	it('ist er weg, verschwindet die Mitteilung in Firefox', async () => {
		await db.insert(pushAnmeldung).values({ benutzerId: ben.id, endpunkt: FIREFOX, p256dh: 'p', auth: 'a' });
		s.setzen(NOT_AUS, 'on');
		await kam(3);
		s.setzen(NOT_AUS, 'off');
		await gleich();
		expect(post).toEqual([]);
		vi.advanceTimersByTime(121_000);
		expect((await kam(1)).map((p) => [p.an, p.marke, p.nur_weg])).toEqual([['ben-mac', `stoerung-${PUMPE}`, true]]);
		await db.delete(pushAnmeldung).where(eq(pushAnmeldung.endpunkt, FIREFOX));
	});
	it('der Dauerlauf kommt nach drei Stunden von selbst, auch in der Nachtruhe', async () => {
		await ruhe(anna, 1, 0);
		s.setzen(LAEUFT, 'on');
		await gleich();
		vi.advanceTimersByTime(3 * 3600_000 - 60_000);
		await gleich();
		expect(post).toEqual([]);
		vi.advanceTimersByTime(61_000);
		expect((await kam(2)).map((p) => [p.an, p.titel, p.marke])).toEqual(['anna', 'ben'].map((an) => [an, 'Gartenpumpe läuft seit 3\u00a0Stunden', `dauerlauf-${PUMPE}`]));
	});
	it('jede Person stellt sie für sich ab, Kinder sehen sie nicht, im Winter niemand', async () => {
		// Mit der gestellten Uhr wären die Anmeldungen abgelaufen.
		vi.useRealTimers();
		const sehen = async (wer: string) => (await rufen('GET', '/einstellungen/konto', { cookies: kekse[wer], daten: 'rahmen' })).daten.mitteilungen.stoerung;
		const melden = (wer: string) => rufen('POST', '/einstellungen', { aktion: 'melden', felder: { id: PUMPE, an: 'aus' }, cookies: kekse[wer] });
		expect(await sehen('ben')).toEqual([{ id: PUMPE, name: 'Gartenpumpe', symbol: 'pumpe', not_aus: true, dauerlauf: true, an: true }]);
		expect((await melden('ben')).status).toBe(200);
		expect([(await sehen('ben'))[0].an, (await sehen('anna'))[0].an, await sehen('ida')]).toEqual([false, true, []]);
		expect((await melden('ida')).daten.fehler).toContain('gibt es nicht mehr');
		s.setzen(NOT_AUS, 'on');
		expect((await kam(1)).map((p) => p.an)).toEqual(['anna']);
		s.setzen(NOT_AUS, 'off');
		await gleich();
		s.setzen(SAISON, 'off');
		await gleich();
		s.setzen(NOT_AUS, 'on');
		await gleich();
		expect(post, 'schon bevor Hus neu eingelesen hat').toEqual([]);
		await bis(() => !meldende_schalter().length, 8000);
		s.setzen(NOT_AUS, 'on');
		await gleich();
		expect([post, await sehen('anna')]).toEqual([[], []]);
	});
});
