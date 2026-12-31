/** Von Türkontakt, Klingel, Kamera und Pumpe bis aufs Handy: wer es bekommt, was nach einem Ausfall geschieht, und die Schalter im eigenen Konto. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { WebPushError } from 'web-push';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { alle_weg, wer_ist_da } from '#lib/jetzt';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { abwesend_nachholen } from '#lib/server/abwesend';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { fertigMeldung, geraet, pushAnmeldung, zugang, type Benutzer } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { haus, haus_beenden, kandidaten, meldende_anlaesse, verbinden } from '#lib/server/haus';
import { zuletzt_gemeldet } from '#lib/server/zuletzt';
import { gestellte_zeit } from './gestellte_zeit';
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
gestellte_zeit();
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
	// „Jetzt“ sagt dann auch nicht, dass keiner da ist.
	expect([wer_ist_da(haus()), alle_weg(haus())]).toEqual([null, false]);
	s.setzen(HAUSTUER, 'off');
	s.setzen('zone.home', '0');
	s.dazu('cover.dachfenster', 'closed', { friendly_name: 'Dachfenster', device_class: 'window', current_position: 0 }, 'dachboden', 'velux');
	await bis(() => !!haus().geraete['cover.dachfenster']);
	expect(wer_ist_da(haus())).toBe('Keiner zu Hause.');
	s.setzen('binary_sensor.badtuer', 'off');
	s.setzen('binary_sensor.badtuer', 'on');
	s.setzen('cover.garagentor', 'closed');
	s.setzen('cover.garagentor', 'open');
	// Ein Fenster mit Antrieb öffnet oft eine Automation, gerade wenn niemand da ist.
	s.setzen('cover.dachfenster', 'open', { current_position: 100 });
	await gleich();
	expect(post).toEqual([]);
	s.setzen(HAUSTUER, 'on');
	expect(await kam(2)).toHaveLength(2);
});
it('hat jemand in Home Assistant keine Ortung, heißt es „vermutlich“, auch auf „Jetzt“, bis ihn jemand selbst ausblendet', async () => {
	s.dazu('person.oma', 'unknown', { friendly_name: 'Oma', device_trackers: [], user_id: null }, null, 'person');
	await bis(() => kandidaten().some((k) => k.id === 'person.oma') && haus().anwesend === 'wohl_niemand');
	expect([haus().geraete['person.oma'], wer_ist_da(haus()), alle_weg(haus())]).toEqual([undefined, 'Vermutlich keiner zu Hause.', true]);
	s.setzen(HAUSTUER, 'on');
	expect((await kam(2)).map((p) => p.text)).toEqual(Array(2).fill('Vermutlich ist niemand zu Hause.'));
	await einrichtung_laden(JSON.stringify({ geraete: { 'person.oma': { sichtbar: false } } }));
	expect([haus().anwesend, wer_ist_da(haus())]).toEqual(['niemand', 'Keiner zu Hause.']);
	s.entfernen('person.oma');
});
describe('eine Tür, die nur noch ihr Schloss kennt, meldet sich auch', () => {
	it('mit einem Kontakt, den jemand ausgeblendet hat', async () => {
		const KONTAKT = 'binary_sensor.garagentuer';
		await einrichtung_laden(JSON.stringify({ geraete: { [KONTAKT]: { sichtbar: false }, 'lock.garagentuer': { angaben: { tuer: KONTAKT } } } }));
		s.setzen(KONTAKT, 'off');
		await gleich();
		s.setzen(KONTAKT, 'on');
		expect((await kam(2)).map((p) => [p.titel, p.pfad])).toEqual(Array(2).fill(['Garagentür geöffnet', '/tueren']));
		s.setzen(KONTAKT, 'off');
		await einrichtung_laden(JSON.stringify({ geraete: { [KONTAKT]: { sichtbar: null } } }));
	});
	it('ohne Kontakt, sobald das Schloss die Falle zieht', async () => {
		const NUKI = 'lock.nuki';
		s.dazu(NUKI, 'locked', { friendly_name: 'Kellertür Nuki', supported_features: 1 }, 'flur', 'nuki');
		await bis(() => !!haus().geraete[NUKI]);
		// Aufgeschlossen ist noch nicht offen.
		s.setzen(NUKI, 'unlocked');
		await gleich();
		expect(post).toEqual([]);
		s.setzen(NUKI, 'open');
		expect((await kam(2)).map((p) => p.titel)).toEqual(Array(2).fill('Kellertür Flur geöffnet'));
		s.entfernen(NUKI);
	});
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
	s.setzen(GARTENTUER, 'on');
	await gleich();
	await gleich(100_000);
	await gleich();
	expect(post).toEqual([]);
	await gleich(21_000);
	expect((await kam(2)).map((p) => p.titel)).toEqual(['Fenster Garage geöffnet', 'Fenster Garage geöffnet']);
});
it('war die Leitung weg, als sie aufging, kommt es, sobald sie wieder steht', async () => {
	s.abreissen();
	await bis(() => haus().leitung !== 'ja');
	s.setzen(HAUSTUER, 'on');
	await bis(() => haus().leitung === 'ja');
	expect((await kam(2)).map((p) => p.titel)).toEqual(['Haustür geöffnet', 'Haustür geöffnet']);
});

describe('Es klingelt, und jemand ist da', () => {
	const FIREFOX = 'https://updates.push.services.mozilla.com/wpush/v2/ben-mac';
	const stellen = (b: Benutzer, was: string) => db.insert(fertigMeldung).values({ benutzerId: b.id, geraetId: was, an: false });
	beforeEach(async () => {
		s.setzen('person.ben', 'home');
		await bis(() => haus().geraete['person.ben'].da === true);
	});
	afterEach(async () => {
		await db.delete(pushAnmeldung).where(eq(pushAnmeldung.endpunkt, FIREFOX));
		s.setzen('person.ben', 'not_home');
	});
	it('kommt es ohne Satz über das Haus und gilt nur kurz', async () => {
		klingeln();
		const l = await kam(2);
		expect(l.map((p) => p.an)).toEqual(['anna', 'ben']);
		expect(l[0]).toMatchObject({ titel: 'Es hat geklingelt', spaet: { text: expect.stringMatching(/^Um \d\d:\d\d Uhr\.$/) }, marke: 'klingel', pfad: '/jetzt', TTL: 360 });
		expect(l[0]).not.toHaveProperty('text');
	});
	it('wer abwarten will, hört erst davon, wenn nach zwanzig Sekunden niemand aufgemacht hat, und wer es dann nicht will, nie', async () => {
		await stellen(ben, 'klingel_sofort');
		klingeln();
		expect((await kam(1)).map((p) => p.an)).toEqual(['anna']);
		await stellen(anna, 'klingel_da');
		await gleich(20_500);
		expect((await kam(1)).map((p) => p.an)).toEqual(['ben']);

		await gleich(130_000);
		klingeln();
		await gleich();
		s.setzen(HAUSTUER, 'on');
		await gleich();
		await gleich(25_000);
		await gleich();
		expect(post, 'Ben hat aufgemacht').toEqual([]);
	});
	it('macht jemand auf, verschwindet es in Firefox, woanders räumt die nächste Mitteilung auf', async () => {
		await db.insert(pushAnmeldung).values({ benutzerId: ben.id, endpunkt: FIREFOX, p256dh: 'p', auth: 'a' });
		klingeln();
		expect(await kam(3)).toHaveLength(3);
		s.setzen(HAUSTUER, 'on');
		expect((await kam(1)).map(({ an, marke, nur_weg, text }) => ({ an, marke, nur_weg, text })), 'der Satz steht nur da, solange ein alter Service Worker läuft').toEqual([{ an: 'ben-mac', marke: 'klingel', nur_weg: true, text: 'Jemand hat aufgemacht.' }]);
		s.setzen('person.ben', 'not_home');
		await bis(() => haus().geraete['person.ben'].da === false);
		// So kurz nach dem Klingeln ist das ein Bote.
		for (const z of ['on', 'off']) s.setzen(GARTENTUER, z);
		expect((await kam(3)).map((p) => [p.titel, p.weg?.includes('klingel')])).toEqual(Array(3).fill(['Paket in der Garage', true]));
	});
	it('ist jemand schneller an der Tür als die Mitteilung in Firefox, verschwindet sie gleich nach dem Ankommen', async () => {
		await db.insert(pushAnmeldung).values({ benutzerId: ben.id, endpunkt: FIREFOX, p256dh: 'p', auth: 'a' });
		dienst.sagt = () => gleich(300);
		klingeln();
		await gleich(50);
		s.setzen(HAUSTUER, 'on');
		const l = await kam(4);
		expect(l.filter((p) => p.an === 'ben-mac').map((p) => !!p.nur_weg)).toEqual([false, true]);
	});
});

describe('Eine Person vor der Kamera', () => {
	/** Je Test eine Stunde später: Sonst gehörte sie noch zum Besuch davor oder zum Klingeln. */
	beforeEach(() => gleich(3600_000));
	const bild = (wer: string, pfad: string, nr = 0) => rufen('GET', `${pfad.replace('?um=', '/moment/')}/${nr}`, { cookies: kekse[wer] ?? {} });
	it('führt zu den Bildern von genau diesem Moment, auch wenn die Kamera inzwischen aus ist. Kinder und Fremde sehen sie nicht', async () => {
		s.setzen(PERSON, 'on');
		const l = await kam(2);
		expect(l[0]).toMatchObject({ titel: 'Person im Garten', text: 'Niemand ist zu Hause.', marke: `person-${GARTEN}` });
		const { pfad } = l[0];
		expect(pfad).toMatch(/^\/kameras\/camera\.garten\?um=\d+$/);
		await bis(async () => (await bild('anna', pfad, 2)).status === 200);
		const r = await bild('anna', pfad, 1);
		expect([r.status, r.kopf.get('content-type'), r.kopf.get('cache-control')]).toEqual([200, 'image/png', 'no-store']);
		s.setzen(GARTEN, 'unavailable');
		await bis(() => haus().geraete[GARTEN].weg);
		expect((await bild('ben', pfad)).status).toBe(200);
		expect([(await bild('ida', pfad)).status, (await bild('wand', pfad)).status, (await bild('niemand', pfad)).status]).toEqual([403, 403, 401]);
		expect([(await bild('anna', pfad, 3)).status, (await bild('anna', pfad.replace(/\d+$/, '1'))).status, (await bild('anna', pfad.replace('garten', 'garage'))).status]).toEqual([404, 404, 404]);
		s.setzen(GARTEN, 'idle');
		await bis(() => !haus().geraete[GARTEN].weg);
	});
	it('nach einem Tag gibt es sie nicht mehr', async () => {
		s.setzen(PERSON, 'on');
		const [{ pfad }] = await kam(2);
		await bis(async () => (await bild('anna', pfad, 2)).status === 200);
		vi.setSystemTime(Date.now() + 24 * 3600_000);
		expect((await bild('anna', pfad)).status).toBe(404);
	});
	it('meldet sich ihr Sensor nach einem Aussetzer zurück, ist niemand gekommen', async () => {
		s.setzen(PERSON, 'unavailable');
		s.setzen(PERSON, 'on');
		await gleich();
		expect(post).toEqual([]);
	});
});

describe('In den Einstellungen ändert sich, was klingelt oder jemanden sieht', () => {
	const taster = { entity: KLINGEL, bei: 'off', tuer: HAUSTUER };
	const einrichten = (k: unknown, person: string | null = PERSON) => einrichtung_laden(JSON.stringify({ geraete: { [GARTEN]: { angaben: { person, ort: 'im Garten' } } }, einstellungen: { klingel: k } }));
	beforeEach(() => gleich(3600_000));
	afterEach(() => einrichten(taster));

	it('bleibt alles beim Alten, bleibt auch das Klingeln stehen und wartet weiter', async () => {
		s.setzen('person.ben', 'home');
		await bis(() => haus().geraete['person.ben'].da === true);
		klingeln();
		await kam(2);
		await einrichten(taster);
		expect(haus().geklingelt).not.toBeNull();
		await db.insert(fertigMeldung).values({ benutzerId: ben.id, geraetId: 'klingel_sofort', an: false });
		await gleich(20_500);
		expect((await kam(1)).map((p) => p.an)).toEqual(['ben']);
		s.setzen('person.ben', 'not_home');
	});
	it.each([['eine andere Klingel', { entity: 'binary_sensor.klingel_hinten', tuer: HAUSTUER }], ['keine Klingel mehr', null]])('%s: nichts vom alten Klingeln an der Wand, auf dem Handy oder als Paket', async (_, neu) => {
		await db.insert(fertigMeldung).values({ benutzerId: ben.id, geraetId: 'klingel_sofort', an: false });
		s.setzen('person.ben', 'home');
		await bis(() => haus().geraete['person.ben'].da === true);
		klingeln();
		await kam(1);
		await einrichten(neu);
		expect(haus().geklingelt).toBeNull();
		await gleich(20_500);
		await gleich();
		expect(post).toEqual([]);
		s.setzen('person.ben', 'not_home');
		await bis(() => haus().geraete['person.ben'].da === false);
		for (const z of ['on', 'off']) s.setzen(GARTENTUER, z);
		expect((await kam(2)).map((p) => p.titel)).toEqual(Array(2).fill('Fenster Garage geöffnet'));
	});
	it('was der Push-Dienst noch nicht angenommen hat, kommt nach dem Wechsel nicht mehr', async () => {
		dienst.sagt = () => Promise.reject(new WebPushError('nein', 400, {}, '', ''));
		klingeln();
		s.setzen(PERSON, 'on');
		await gleich(200);
		await einrichten(null, null);
		dienst.sagt = () => Promise.resolve();
		await abwesend_nachholen();
		await gleich();
		expect(post).toEqual([]);
	});
	it('auch während Home Assistant neu startet, verwirft Hus ausstehende Meldungen einer abgewählten Kamera', async () => {
		let versuche = 0;
		dienst.sagt = () => { versuche++; return Promise.reject(new WebPushError('nein', 400, {}, '', '')); };
		s.setzen(PERSON, 'on');
		await bis(() => versuche === 2);
		s.neustart();
		await bis(() => haus().leitung === 'getrennt');
		await einrichten(taster, null);
		dienst.sagt = () => Promise.resolve();
		await abwesend_nachholen();
		await bis(() => haus().leitung === 'ja', 6000);
		expect(post).toEqual([]);
	});
	it('eine abgewählte Kamera meldet auch die wartende Person nicht mehr', async () => {
		klingeln();
		await kam(2);
		s.setzen(PERSON, 'on');
		await gleich();
		await einrichten(taster, null);
		await gleich(91_000);
		await gleich();
		expect(post).toEqual([]);
	});
});

describe('Ist der Push-Dienst nicht zu erreichen', () => {
	const nein = () => Promise.reject(new WebPushError('nein', 400, {}, '', ''));
	it('versucht es Hus jede Minute wieder, nur bei wem es fehlt, höchstens zwölf Stunden', async () => {
		dienst.sagt = (an) => (an === 'ben' ? nein() : Promise.resolve());
		s.setzen(HAUSTUER, 'on');
		expect((await kam(1)).map((p) => p.an)).toEqual(['anna']);
		await abwesend_nachholen();
		expect(post).toEqual([]);
		dienst.sagt = () => Promise.resolve();
		await abwesend_nachholen();
		expect(post.splice(0).map((p) => p.an)).toEqual(['ben']);
		await abwesend_nachholen();
		expect(post).toEqual([]);

		dienst.sagt = nein;
		s.setzen(GARTENTUER, 'on');
		await gleich(200);
		dienst.sagt = () => Promise.resolve();
		await abwesend_nachholen(Date.now() / 1000 + 12 * 3600);
		await abwesend_nachholen();
		expect(post).toEqual([]);
	});
	it('kommt inzwischen jemand heim, hat es sich erledigt, und Hus bietet es auch nicht mehr an', async () => {
		s.setzen(HAUSTUER, 'on');
		await kam(2);
		const angeboten = () => zuletzt_gemeldet('https://push.example.net/anna', 60_000).map((m) => m.titel).filter((t) => t.startsWith('Haustür'));
		expect(angeboten()).toEqual(['Haustür geöffnet']);
		dienst.sagt = nein;
		s.setzen(GARTENTUER, 'on');
		await gleich(200);
		s.setzen('person.ben', 'home');
		await bis(() => haus().geraete['person.ben'].da === true);
		dienst.sagt = () => Promise.resolve();
		await abwesend_nachholen();
		expect(post).toEqual([]);
		expect(angeboten()).toEqual([]);
		s.setzen('person.ben', 'not_home');
	});
});

describe('Einstellungen › Konto', () => {
	const sehen = async (wer: string) => (await rufen('GET', '/einstellungen/konto', { cookies: kekse[wer], daten: 'rahmen' })).daten.mitteilungen.abwesend.map((a: { id: string; an: boolean }) => [a.id, a.an]);
	const melden = (wer: string, id: string, an: string) => rufen('POST', '/einstellungen', { aktion: 'melden', felder: { id, an }, cookies: kekse[wer] });

	it('von selbst ist beides an, und jede Person stellt nur für sich um', async () => {
		expect(meldende_anlaesse()).toEqual([{ id: 'tueren', name: 'Türen und Fenster', symbol: 'tuer-offen' }, { id: 'paket', name: 'Paket in der Garage', symbol: 'paket' }]);
		expect((await melden('ben', 'tueren', 'aus')).status).toBe(200);
		expect([await sehen('anna'), await sehen('ben')]).toEqual([[['tueren', true], ['paket', true]], [['tueren', false], ['paket', true]]]);
		s.setzen(HAUSTUER, 'on');
		expect((await kam(1)).map((p) => p.an)).toEqual(['anna']);
		await melden('ben', 'tueren', 'an');
		expect(await sehen('ben')).toEqual([['tueren', true], ['paket', true]]);
	});
	it('Kinder und Bildschirme sehen es nicht und stellen es nicht um', async () => {
		expect(await sehen('ida')).toEqual([]);
		expect((await melden('ida', 'tueren', 'aus')).daten.fehler).toContain('gibt es nicht mehr');
		expect((await melden('wand', 'tueren', 'aus')).status).toBe(403);
		expect(await db.$count(fertigMeldung)).toBe(0);
	});
	it('Klingel und Kamera stehen für sich, mit dem, was gilt, wenn jemand da ist', async () => {
		const wahl = async (wer = 'anna') => (({ klingel, person }) => ({ klingel, person }))((await rufen('GET', '/einstellungen/konto', { cookies: kekse[wer], daten: 'rahmen' })).daten.mitteilungen);
		const klingel = (wer: string, wann: string) => rufen('POST', '/einstellungen', { aktion: 'klingel_da', felder: { wann }, cookies: kekse[wer] });
		expect(await wahl()).toEqual({ klingel: { warten: true, an: true, da: 'sofort' }, person: { an: true, nachts: true } });
		for (const wann of ['warten', 'nie', 'sofort']) {
			expect((await klingel('anna', wann)).status, wann).toBe(200);
			expect((await wahl()).klingel.da).toBe(wann);
		}
		await melden('anna', 'klingel', 'aus');
		await melden('anna', 'person_nachts', 'aus');
		expect(await wahl()).toEqual({ klingel: { warten: true, an: false, da: 'sofort' }, person: { an: true, nachts: false } });
		expect(await wahl('ben')).toEqual({ klingel: { warten: true, an: true, da: 'sofort' }, person: { an: true, nachts: true } });
		expect(await wahl('ida')).toEqual({ klingel: null, person: null });
		expect([(await klingel('anna', 'irgendwann')).status, (await klingel('ida', 'nie')).status, (await klingel('wand', 'nie')).status]).toEqual([400, 400, 403]);
		expect((await wahl('ida')).klingel).toBeNull();
		expect((await melden('ida', 'klingel', 'aus')).daten.fehler).toContain('gibt es nicht mehr');
	});
	it('ohne Klingel gibt es kein Paket, ohne Personen gar nichts', async () => {
		await einrichtung_laden(JSON.stringify({ geraete: { [GARTENTUER]: { angaben: { paket: null } } } }));
		expect(meldende_anlaesse().map((a) => a.id)).toEqual(['tueren']);
		await einrichtung_laden(JSON.stringify({ geraete: { 'person.anna': { sichtbar: false }, 'person.ben': { sichtbar: false } } }));
		expect(meldende_anlaesse()).toEqual([]);
		await db.delete(geraet);
	});
});

describe('Eine Heizung läuft, die sonst aus ist', () => {
	const [THERMOSTAT, HEIZT, STECKER] = ['climate.buro', 'binary_sensor.buro_heizt', 'sensor.heizstecker_watt'];
	const BAD = 'climate.bad';
	const wahl = (wer: string, id: string, an: 'an' | 'aus') => rufen('POST', '/einstellungen', { aktion: 'melden', felder: { id, an }, cookies: kekse[wer] });
	const heizung = async (wer: string) => (await rufen('GET', '/einstellungen/konto', { cookies: kekse[wer], daten: 'rahmen' })).daten.mitteilungen.heizung;
	beforeAll(async () => {
		s.dazu(THERMOSTAT, 'heat', { friendly_name: 'Büro Thermostat', current_temperature: 20, temperature: 20, hvac_action: 'idle' }, 'haus');
		s.dazu(BAD, 'heat', { friendly_name: 'Bad Thermostat', current_temperature: 21, temperature: 22, hvac_action: null }, 'haus');
		s.dazu(HEIZT, 'off');
		s.dazu(STECKER, '0');
		await einrichtung_laden(JSON.stringify({ geraete: { [THERMOSTAT]: { sichtbar: true, name: 'Heizung', angaben: { lang: 'Heizung Büro', ort: 'im Büro', heizt: HEIZT } }, [BAD]: { sichtbar: true, name: 'Heizung', angaben: { lang: 'Heizung Bad', ort: 'im Bad', heizt: STECKER, heizt_ab: 20 } } } }));
		await bis(() => haus().geraete[THERMOSTAT] !== undefined && haus().geraete[BAD] !== undefined, 8000);
	});
	afterEach(async () => {
		s.setzen(HEIZT, 'off');
		s.setzen(STECKER, '0');
		await gleich();
		await gleich(400_000);
		await gleich();
		post.length = 0;
	});

	it('meldet sich nach drei Minuten bei allen Erwachsenen, auch nachts und wenn jemand da ist, und führt nach „Jetzt“', async () => {
		s.setzen('person.ben', 'home');
		s.setzen(HEIZT, 'on');
		await gleich();
		await gleich(60_000);
		await gleich();
		expect(post, 'noch zu kurz').toEqual([]);
		await gleich(130_000);
		const l = await kam(2);
		expect(l.map((p) => p.an)).toEqual(['anna', 'ben']);
		expect(l[0]).toMatchObject({ titel: 'Heizung im Büro ist an', pfad: '/jetzt', marke: `heizung-${THERMOSTAT}` });
		expect(l[0].text).toMatch(/^Seit \d\d:\d\d Uhr\.$/);
		s.setzen('person.ben', 'not_home');
	});
	it('sagt danach, wenn sie wieder aus ist, mit der Dauer, und ersetzt damit die erste', async () => {
		s.setzen(HEIZT, 'on');
		await gleich();
		await gleich(190_000);
		await kam(2);
		await gleich(1_800_000);
		s.setzen(HEIZT, 'off');
		await gleich();
		await gleich(310_000);
		const l = await kam(2);
		expect(l[0]).toMatchObject({ titel: 'Heizung im Büro ist aus', marke: `heizung-${THERMOSTAT}` });
		expect(l[0].text).toMatch(/^Lief \d+\u00a0Minuten\.$/);
	});
	it('erkennt einen Stecker an der Leistung, ohne dass das Thermostat es sagt', async () => {
		s.setzen(STECKER, '750');
		await gleich();
		await gleich(190_000);
		const l = await kam(2);
		expect(l[0].titel).toBe('Heizung im Bad ist an');
		expect(l[0].text).toMatch(/, 750\u00a0W\.$/);
	});
	it('kurzes Anspringen meldet nichts', async () => {
		s.setzen(HEIZT, 'on');
		await gleich();
		await gleich(90_000);
		s.setzen(HEIZT, 'off');
		await gleich();
		await gleich(600_000);
		await gleich();
		expect(post).toEqual([]);
	});
	it('jede Person stellt jede Heizung für sich ab, Kinder sehen sie nicht', async () => {
		expect((await heizung('ben')).map((h: { name: string; an: boolean }) => [h.name, h.an])).toEqual([['Bad', true], ['Büro', true]]);
		expect((await wahl('ben', BAD, 'aus')).status).toBe(200);
		expect((await heizung('ben')).map((h: { an: boolean }) => h.an)).toEqual([false, true]);
		expect((await heizung('anna')).map((h: { an: boolean }) => h.an)).toEqual([true, true]);
		expect(await heizung('ida')).toEqual([]);
		expect((await wahl('ida', BAD, 'aus')).daten.fehler).toContain('gibt es nicht mehr');
		s.setzen(STECKER, '750');
		await gleich();
		await gleich(190_000);
		expect((await kam(1)).map((p) => p.an)).toEqual(['anna']);
		await db.delete(fertigMeldung);
	});
});
