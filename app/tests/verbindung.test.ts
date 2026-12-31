/**
 * Die Leitung zu Home Assistant über Monate: Der Token gilt nicht mehr, Home Assistant ist zu alt oder zu neu, und im Register ändert sich
 * dauernd etwas, das Hus nichts angeht. Es sagt, was wirklich los ist, sperrt niemanden aus und fragt nicht mehr, als es braucht.
 */
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { zugang } from '#lib/server/db/schema';
import { TAKT } from '#lib/server/ha/leitung';
import { eilig, folge, HAEUFUNG_MS, SAMMELN_MS, sammeln_ms } from '#lib/server/ha/register';
import { haus, haus_beenden, neu_bauen, neu_einlesen, reichweite, stromquellen, verbinden, wetter_zur_wahl } from '#lib/server/haus';
import { band, getrennt, halb, kurz, nach_versuch } from '#lib/leitungssatz';
import { ha_deuten, hindernis, MINDESTENS, zu_alt } from '#lib/zugang';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, h, leeren, mithoeren, person, rufen } from './hilfe';

/** Als App in Home Assistant kommt der Zugang vom Supervisor, sonst manchmal aus der `.env`. */
const env = vi.hoisted(() => ({ HA_APP_SLUG: undefined as string | undefined, HA_URL: undefined as string | undefined, HA_TOKEN: undefined as string | undefined }));
vi.mock('./umgebung', async (echt) => {
	const m = { ...((await echt()) as object) };
	for (const k of ['HA_APP_SLUG', 'HA_URL', 'HA_TOKEN'] as const) Object.defineProperty(m, k, { get: () => env[k], enumerable: true });
	return m;
});

const sonst = { ...TAKT };
let s: Spielhaus;
let sitzung: string;
let key: string;
const g = (id: string) => haus().geraete[id];
const warten = (ms: number) => new Promise((f) => setTimeout(f, ms));
const technik = async () => (await rufen('GET', '/einstellungen/technik', { cookies: { hus_sitzung: sitzung } })).daten.verbindung;
const erneut = () => rufen('POST', '/einstellungen/home-assistant', { aktion: 'erneut', cookies: { hus_sitzung: sitzung } });
/** Das Blatt „Adresse und Token“, abgeschickt mit dem, was im Feld für den Token steht. */
const eintragen = (schluessel: string) => rufen('POST', '/einstellungen/home-assistant', { aktion: 'verbinden', felder: { url: s.url, schluessel }, cookies: { hus_sitzung: sitzung } });
const verbund = async () => (await rufen('GET', '/api/v1/verbund', { kopf: { authorization: `Bearer ${key}` }, herkunft: null })).daten.home_assistant.stand;
const seite = async () => mithoeren((await rufen('GET', '/live', { cookies: { hus_sitzung: sitzung } })).antwort);
/** Was davon im Log steht. */
const im_log = (art: 'log' | 'warn' | 'error', was: string) => vi.mocked(console[art]).mock.calls.map((z) => z.map(String).join(' ')).filter((z) => z.includes(was));
/** Wie oft Hus seitdem das ganze Haus gelesen hat, und was es sonst fragte. */
const gelesen = () => s.gefragt.filter((x) => x === 'get_states' || x.endsWith('_registry/list'));

async function neues_haus(o: Parameters<typeof spielhaus>[0] = {}) {
	haus_beenden();
	await s?.schliessen();
	s = await spielhaus({ tempo: 0.02, zeit: 'weg', ...o });
	await db.delete(zugang);
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
}
const da = async () => (await verbinden(), await bis(() => haus().leitung === 'ja'));

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	const anna = await person('Anna');
	sitzung = (await sitzung_anlegen(anna.id)).id;
	key = (await schluessel_anlegen({ name: 'Home Assistant', bereich: 'haushalt', von: anna.id })).klartext;
});
beforeEach(() => void Object.assign(TAKT, { puls: 200, zweiter: 40 }));
afterEach(() => void Object.assign(TAKT, sonst));
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

it('nur die erste erfolgreiche Verbindung führt von „Technik“ zu „Jetzt“', async () => {
	await neues_haus();
	await db.delete(zugang);
	expect((await eintragen('')).status).toBe(400);
	expect((await eintragen(TOKEN)).daten.erstmals).toBe(true);
	expect((await eintragen('')).daten.erstmals).toBe(false);
	await rufen('POST', '/einstellungen/home-assistant', { aktion: 'trennen', cookies: { hus_sitzung: sitzung } });
	expect((await eintragen(TOKEN)).daten.erstmals).toBe(false);
});

describe('Gilt der Token nicht mehr,', () => {
	beforeEach(async () => {
		await neues_haus();
		await da();
	});
	afterEach(() => void Object.assign(env, { HA_APP_SLUG: undefined, HA_URL: undefined, HA_TOKEN: undefined }));
	/** In Home Assistant hat jemand den Benutzer gelöscht, und Hus versuchte es noch zweimal. */
	async function geloescht() {
		s.tokens.delete(TOKEN);
		s.anmeldungen.falsch = 0;
		s.abreissen();
		await bis(() => s.anmeldungen.falsch === 2);
		await bis(() => haus().woran !== undefined);
	}
	it('steht das da, und Hus meldet sich damit nicht wieder: weder von selbst noch beim Öffnen von „Technik“, noch wenn die Integration nachfragt', async () => {
		const l = await seite();
		await geloescht();
		await bis(() => l.von('aenderung').some((x) => x.woran === 'token'));
		expect(haus()).toMatchObject({ leitung: 'getrennt', woran: 'token' });
		expect(await technik()).toMatchObject({ leitung: 'getrennt', herkunft: 'hand', fehler: null });
		await technik();
		expect([await verbund(), await verbund()]).toEqual(['fehler', 'fehler']);
		await warten(400);
		expect(s.anmeldungen.falsch).toBe(2);
		await l.schliessen();
	});
	it('löst die Integration ihn ab, ohne dass Hus den alten dafür noch einmal zeigt', async () => {
		await geloescht();
		s.tokens.add('neuer');
		const r = await rufen('POST', '/api/v1/verbund', { kopf: { authorization: `Bearer ${key}` }, herkunft: null, body: { app: 'home_assistant', url: s.url, schluessel: 'neuer', ersetzen: true } });
		expect([r.status, s.anmeldungen.falsch]).toEqual([200, 2]);
		await bis(() => haus().leitung === 'ja');
		expect(haus().woran).toBeUndefined();
	});
	it('versucht Hus es auf Wunsch genau einmal, und danach steht da, was herauskam', async () => {
		await geloescht();
		expect(await erneut()).toMatchObject({ status: 200, daten: { text: 'Home Assistant kennt den Token immer noch nicht.' } });
		await warten(300);
		expect([s.anmeldungen.falsch, haus().woran]).toEqual([3, 'token']);
		s.tokens.add(TOKEN);
		expect((await erneut()).daten.text).toBe('Die Verbindung steht wieder.');
		expect([haus().leitung, haus().woran, await verbund()]).toEqual(['ja', undefined, 'verbunden']);
		expect(g('light.esstisch')).toBeTruthy();
	});
	it('gilt dasselbe für einen aus der .env, und als App in Home Assistant kommt der Rat, der dort hilft', async () => {
		Object.assign(env, { HA_URL: s.url, HA_TOKEN: TOKEN });
		await db.delete(zugang);
		await da();
		await geloescht();
		expect(await technik()).toMatchObject({ herkunft: 'umgebung', fehler: null });
		await warten(300);
		expect([haus().woran, s.anmeldungen.falsch]).toEqual(['token', 2]);

		s.tokens.add(TOKEN);
		env.HA_APP_SLUG = '58ade7f9_hus';
		await da();
		await geloescht();
		expect([haus().woran, (await technik()).herkunft]).toEqual(['token_app', 'app']);
	});
	it('sagt das auch die Antwort auf „Verbinden“, solange niemand einen neuen einträgt. Den alten zeigt Hus dafür nicht noch einmal', async () => {
		await geloescht();
		expect(await eintragen('')).toMatchObject({ status: 400, daten: { fehler: 'Den alten Token kennt Home Assistant nicht mehr. Bitte einen neuen eingeben.' } });
		expect(s.anmeldungen.falsch).toBe(2);
		s.tokens.add('neuer');
		expect((await eintragen('neuer')).status).toBe(200);
		await bis(() => haus().leitung === 'ja');
	});
	it('und dann doch wieder, vergisst Hus, dass er abgelehnt war', async () => {
		await geloescht();
		s.tokens.add(TOKEN);
		await erneut();
		expect((await eintragen('')).status).toBe(200);
		await bis(() => haus().leitung === 'ja');
		// Ein Proxy, der eine Weile nur noch Seiten durchreicht: Der Token gilt weiter.
		s.einfrieren();
		await bis(() => haus().leitung === 'getrennt', 20_000);
		expect([(await technik()).fehler, await verbund()]).toEqual([null, 'verbunden']);
		s.auftauen();
	});
	it('und sieht jemand unter „Technik“ nach, ehe die Leitung es selbst merkt, zählt das mit: Es bleibt bei zweimal', async () => {
		// Home Assistant war eine Weile weg und kommt mit einer älteren Sicherung wieder.
		s.einfrieren();
		await bis(() => haus().leitung === 'getrennt', 20_000);
		s.tokens.delete(TOKEN);
		s.anmeldungen.falsch = 0;
		vi.mocked(console.error).mockClear();
		expect((await technik()).fehler).toBe('Home Assistant kennt diesen Token nicht.');
		s.auftauen();
		await bis(() => haus().woran === 'token', 60_000);
		await warten(300_000);
		expect(s.anmeldungen.falsch).toBe(2);
		expect(im_log('error', 'versucht es nicht weiter')).toHaveLength(1);
	});
	it('und sperrt Home Assistant den ganzen Rechner aus, heißt es nicht „antwortet nicht“, sondern unter „Technik“ steht, dass es ihn abweist', async () => {
		s.stoerung.abweisen = { status: 403, ab: 3 };
		await geloescht();
		await erneut();
		expect([s.anmeldungen.falsch, haus().woran]).toEqual([3, 'token']);
		vi.mocked(console.warn).mockClear();
		expect((await erneut()).daten.text).toBe('Hus kann Home Assistant nicht lesen.');
		expect(haus()).toMatchObject({ leitung: 'getrennt', woran: 'unlesbar' });
		expect((await technik()).fehler).toBe('Home Assistant weist Hus ab (403), oft nach zu vielen falschen Versuchen.');
		await warten(200_000);
		expect(im_log('warn', 'weist Hus ab (403)')).toHaveLength(1);
		// Hebt jemand die Sperre auf, und die richtige Sicherung ist zurück, geht es ohne Zutun weiter.
		s.stoerung.abweisen = null;
		s.tokens.add(TOKEN);
		await bis(() => haus().leitung === 'ja', 31_000);
		expect((await technik()).fehler).toBeNull();
	});
	it('und ist Home Assistant inzwischen ganz weg, steht unter „Technik“ das. Von einer neuen Adresse aus gibt die Integration trotzdem einen neuen', async () => {
		await geloescht();
		const alt = s;
		s = await spielhaus({ tempo: 0.02, zeit: 'weg' });
		s.tokens.add('neuer');
		await alt.schliessen();
		expect((await erneut()).daten.text).toBe('Home Assistant antwortet nicht.');
		expect((await technik()).fehler).toMatch(/^Mit 127\.0\.0\.1 meint Hus sich selbst\./);
		expect((await rufen('POST', '/api/v1/verbund', { kopf: { authorization: `Bearer ${key}` }, herkunft: null, body: { app: 'home_assistant', url: s.url, schluessel: 'neuer', ersetzen: true } })).status).toBe(200);
		await bis(() => haus().leitung === 'ja');
	});
	it('erfährt ein Schalter nicht, Home Assistant sei nicht erreichbar', async () => {
		await geloescht();
		expect((await rufen('POST', '/schalten', { cookies: { hus_sitzung: sitzung }, body: { id: 'light.esstisch', was: 'an' } })).daten.fehler).toBe('Hus kommt gerade nicht an Home Assistant heran.');
	});
});

describe('Kommt Hus gar nicht erst zur Anmeldung,', () => {
	it('sagt „Technik“, dass der Token nicht gilt, und fragt beim nächsten Öffnen nicht noch einmal', async () => {
		await neues_haus();
		await db.update(zugang).set({ schluessel: 'falsch' });
		// Ein Proxy, der Seiten durchreicht, aber keine Leitung: Dort zeigt es sich nur über HTTP.
		s.einfrieren();
		await verbinden();
		for (const _ of [1, 2, 3]) expect((await technik()).fehler).toBe('Home Assistant kennt diesen Token nicht.');
		expect(s.anmeldungen.falsch).toBe(1);
		s.auftauen();
	});
	it.each(['192.168.1.10:8123', 'homeassistant.local:8123', 'ftp://ha.lan'])('und steht in HA_URL nur %s, steht dort, was fehlt', async (url) => {
		Object.assign(env, { HA_URL: url, HA_TOKEN: TOKEN });
		await db.delete(zugang);
		await verbinden();
		expect((await technik()).fehler).toBe(`„${url}“ ist keine Adresse. Sie beginnt mit http:// oder https://.`);
		Object.assign(env, { HA_URL: undefined, HA_TOKEN: undefined });
	});
});

describe('Lässt sich Home Assistant nicht lesen,', () => {
	it('heißt es nicht „antwortet nicht“, und „Technik“ nennt den Grund', async () => {
		await neues_haus();
		s.stoerung.unbekannt.add('config/device_registry/list');
		await verbinden();
		await bis(() => haus().woran === 'unlesbar');
		expect((await technik()).fehler).toBe('Home Assistant 2026.12.3 kennt „config/device_registry/list“ nicht. Vielleicht gibt es für Hus schon eine neuere Fassung.');
		s.gefragt.length = 0;
		await warten(600_000);
		// Fünfmal kurz hintereinander, dann nach fünf Minuten: Jeder Versuch holt dort das ganze Haus.
		expect(gelesen().filter((x) => x === 'get_states')).toHaveLength(6);
		expect((await erneut()).daten.text).toBe('Hus kann Home Assistant nicht lesen.');
		s.stoerung.unbekannt.clear();
		expect((await erneut()).daten.text).toBe('Die Verbindung steht wieder.');
		expect((await technik()).fehler).toBeNull();
	});
	it('weil es zu alt ist, steht dort, welche Fassung Hus braucht', async () => {
		await neues_haus({ version: '2022.3.8' });
		await verbinden();
		await bis(() => haus().woran === 'unlesbar');
		expect((await technik()).fehler).toBe('Home Assistant 2022.3.8 ist zu alt. Hus braucht mindestens 2022.9.');
	});
	it.each(['schon gesichert ist', 'aus der .env kommt'])('gilt das auch für eins, das jede Frage beantwortet, wenn der Zugang %s. Gelesen wird dort dann nichts', async (woher) => {
		await neues_haus({ version: '2022.8.7' });
		if (woher !== 'schon gesichert ist') {
			Object.assign(env, { HA_URL: s.url, HA_TOKEN: TOKEN });
			await db.delete(zugang);
		}
		vi.mocked(console.warn).mockClear();
		await verbinden();
		await bis(() => haus().woran === 'unlesbar');
		expect((await technik()).fehler).toBe('Home Assistant 2022.8.7 ist zu alt. Hus braucht mindestens 2022.9.');
		await warten(60_000);
		expect([gelesen(), im_log('warn', '2022.8.7 ist zu alt').length]).toEqual([[], 1]);
		Object.assign(env, { HA_URL: undefined, HA_TOKEN: undefined });
	});
	it('weil es dem Proxy davor nicht mehr traut, steht unter „Technik“, wo der dort hingehört, und danach dauert es nur noch eine halbe Minute', async () => {
		await neues_haus();
		await da();
		s.stoerung.abweisen = { status: 400 };
		s.abreissen();
		await bis(() => haus().woran === 'unlesbar');
		expect((await technik()).fehler).toBe(`Unter ${s.url} kommt nur ein Fehler (400). Steht ein Proxy vor Home Assistant, gehört er dort unter Einstellungen › System › Netzwerk zu den vertrauenswürdigen Proxys (trusted_proxies).`);
		await warten(300_000);
		s.stoerung.abweisen = null;
		await bis(() => haus().leitung === 'ja', 31_000);
	});
	it('und steht die Leitung dabei, bleibt das Haus, wie es war. Hus versucht es immer seltener, sagt im Log einmal, an welcher Frage es lag, und unter „Technik“ steht es auch', async () => {
		await neues_haus();
		await da();
		s.gefragt.length = 0;
		vi.mocked(console.warn).mockClear();
		vi.mocked(console.log).mockClear();
		s.stoerung.unbekannt.add('config/device_registry/list');
		s.anders('switch.kaffeemaschine', { hidden_by: null });
		await warten(600_000);
		const versuche = gelesen().filter((x) => x === 'get_states').length;
		// Alle drei Sekunden wären es zweihundert.
		expect([versuche >= 10, versuche <= 18], String(versuche)).toEqual([true, true]);
		expect(im_log('warn', 'Neu einlesen')).toEqual([expect.stringContaining('config/device_registry/list: Unknown command.')]);
		// Es ändert sich dort ja nichts.
		expect(im_log('log', 'ändert sich ständig etwas')).toEqual([]);
		expect([haus().leitung, haus().woran, !!g('light.esstisch')]).toEqual(['ja', undefined, true]);
		const GRUND = 'Home Assistant 2026.12.3 kennt „config/device_registry/list“ nicht. Vielleicht gibt es für Hus schon eine neuere Fassung.';
		expect((await technik()).fehler).toBe(GRUND);
		// Was jemand in Hus umstellt, geht weiter, und der Grund bleibt stehen.
		await neu_bauen();
		expect((await technik()).fehler).toBe(GRUND);
		s.stoerung.unbekannt.clear();
		await warten(61_000);
		expect((await technik()).fehler).toBeNull();
		// Kommt es wieder vor, steht es wieder im Log.
		s.stoerung.unbekannt.add('config/device_registry/list');
		s.anders('switch.kaffeemaschine', { hidden_by: null });
		await warten(61_000);
		expect(im_log('warn', 'Neu einlesen')).toHaveLength(2);
		s.stoerung.unbekannt.clear();
	});
	it('scheitert „Neu lesen“ daran, steht auch das da', async () => {
		await neues_haus();
		await da();
		s.stoerung.unbekannt.add('config/entity_registry/list');
		const r = await rufen('POST', '/einstellungen/home-assistant', { aktion: 'einlesen', cookies: { hus_sitzung: sitzung } });
		expect(r).toMatchObject({ status: 400, daten: { fehler: expect.stringContaining('kennt „config/entity_registry/list“ nicht') } });
		// Was schon da ist, bleibt, und mitgehört wird weiter.
		expect(haus().leitung).toBe('ja');
	});
	it('nimmt nur die Datenbank nichts an, liegt es nicht an Home Assistant, und die Abfrage steht nirgends', async () => {
		await neues_haus();
		const { sql } = await import('drizzle-orm');
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		await db.execute(sql.raw('alter table geraet rename to geraet_weg'));
		try {
			s.abreissen();
			await bis(() => haus().leitung === 'getrennt');
			await warten(1400);
			expect([haus().leitung, haus().woran]).toEqual(['getrennt', undefined]);
		} finally {
			await db.execute(sql.raw('alter table geraet_weg rename to geraet'));
		}
		await bis(() => haus().leitung === 'ja', 9000);
	});
});

describe('Ein Home Assistant von früher', () => {
	it('kennt keine Etagen: Alles andere ist da, und die Räume liegen auf einer', async () => {
		await neues_haus({ version: '2022.9.0' });
		await da();
		expect(Object.keys(haus().geraete).length).toBeGreaterThan(50);
		expect(haus().raeume.find((r) => r.id === 'kueche')).toBeTruthy();
		expect(haus().etagen.filter((e) => e.art === 'haus').map((e) => e.name)).toEqual(['Zuhause']);
	});
	it.each([
		['2026.2.3', ['sensor.netz_leistung'], ['sensor.pv_leistung']],
		['2025.11.0', [], []]
	])('führt den Zähler im Energie-Dashboard anders (%s): Bezug und Einspeisung kennt Hus trotzdem, und seit es dort Leistung gibt, auch die', async (version, netz, sonne) => {
		await neues_haus({ version });
		await da();
		expect(stromquellen()).toMatchObject({ netz, sonne, zaehler: { bezug: ['sensor.bezug'], einspeisung: ['sensor.einspeisung'], sonne: ['sensor.pv_energie'] } });
	});
	it('scheitert die Frage nach den Etagen an etwas anderem, stellt Hus nicht das ganze Haus um', async () => {
		await neues_haus();
		await da();
		const vorher = haus().etagen;
		s.stoerung.bei = { frage: 'config/floor_registry/list', tun: () => { throw Object.assign(new Error('Unknown error'), { code: 'unknown_error' }); } };
		await expect(neu_einlesen()).rejects.toThrow('Unknown error');
		expect(haus().etagen).toEqual(vorher);
	});
	it.each([['2022.8.7', true], ['2022.9.0', false], ['2022.12.1', false], ['2023.1.0', false], ['2026.12.4', false], ['2027.1.0b1', false], ['0.118.5', true], ['', false], ['dev', false]])('%s ist zu alt: %s', (version, ja) => expect(zu_alt(version)).toBe(ja));
	it('wird beim Verbinden abgelehnt, mit der Fassung, die Hus braucht', () => {
		const sagt = (version: string) => ha_deuten(200, { version, components: [] }, 'http://ha.lan:8123');
		expect(sagt('2022.8.7')).toEqual({ stand: 'fehler', fehler: 'Home Assistant 2022.8.7 ist zu alt. Hus braucht mindestens 2022.9.' });
		expect(sagt('2022.9.0').stand).toBe('verbunden');
	});
});

describe('Im Register', () => {
	const [KISTE, TV] = ['media_player.wohnzimmer_cast', 'media_player.apple_tv'];
	const lang = [...SAMMELN_MS];
	/** So lange, dass alles geschehen ist, was noch ansteht: Gesammelt wird hier nur 150 Millisekunden lang. */
	const ruhe = () => warten(500);
	afterAll(() => void Object.assign(SAMMELN_MS, lang));
	beforeAll(async () => {
		Object.assign(SAMMELN_MS, lang.map((ms) => ms / 20));
		await neues_haus();
		// Einer wie ein Chromecast: Hus zeigt ihn nicht.
		s.dazu(KISTE, 'idle', { friendly_name: 'Cast', supported_features: 152_449 }, 'wohnzimmer', 'cast');
		s.dazu('sensor.kellergriff', 'open', { friendly_name: 'Kellergriff' }, 'keller', 'mqtt');
		await da();
	});
	beforeEach(async () => {
		await da();
		// Was der Test davor ausgelöst hat, soll hier nicht mitzählen.
		await ruhe();
		s.gefragt.length = 0;
	});
	it('ändert sich, was etwas kann, das Hus nicht zeigt: Es geschieht nichts, auch auf den offenen Seiten nicht', async () => {
		const l = await seite();
		await bis(() => l.von('haus').length === 1);
		for (const [kann, tut] of [[152_463, 'playing'], [152_449, 'idle'], [152_463, 'playing'], [152_449, 'idle']] as const) s.anders(KISTE, { supported_features: 0 }, tut, { supported_features: kann });
		s.anders(KISTE, { capabilities: { source_list: [] } });
		s.anders(KISTE, { icon: null, original_icon: null, aliases: [], categories: {} });
		s.anders('sensor.netz_leistung', { options: {} });
		await ruhe();
		expect(gelesen()).toEqual([]);
		expect(l.von('haus')).toHaveLength(1);
		await l.schliessen();
	});
	it('ändert sich, was ein Rollladen kann, steht das gleich da, ohne dass Hus etwas nachliest', async () => {
		expect(g('cover.rollladen_1').ohne_stopp).toBeUndefined();
		s.anders('cover.rollladen_1', { supported_features: 15 }, undefined, { supported_features: 7 });
		await bis(() => g('cover.rollladen_1').ohne_stopp === true);
		await ruhe();
		expect(gelesen()).toEqual([]);
	});
	it('sagt ein Apple TV erst, wenn er sich verbindet, was er kann: Er kommt, er geht, und gelesen wird dafür nichts', async () => {
		const alles = s.zustand(TV)!.attributes.supported_features as number;
		s.anders(TV, { supported_features: alles }, 'off', { supported_features: alles - 2048 });
		await bis(() => !g(TV), 5000);
		s.anders(TV, { supported_features: alles - 2048 }, 'idle', { supported_features: alles });
		await bis(() => g(TV)?.an === true, 5000);
		expect(gelesen()).toEqual([]);
	});
	it('ist ein Apple TV beim Einlesen noch nicht verbunden, steht er da, sobald er es ist. Ein HomePod bleibt einer', async () => {
		s.setzen(TV, 'off', { supported_features: 448_439 });
		await neu_einlesen();
		expect(g(TV)).toBeUndefined();
		s.gefragt.length = 0;
		s.anders('media_player.kueche', { supported_features: 0 }, 'playing', { supported_features: 448_435 });
		s.anders(TV, { supported_features: 448_439 }, 'idle', { supported_features: 450_487 });
		await bis(() => g(TV)?.art === 'tv', 5000);
		expect(g('media_player.kueche')).toMatchObject({ art: 'homepod', an: true });
		expect(gelesen()).toEqual([]);
	});
	it('hängen zwei Einträge am selben Fernseher, steht der da, der ihn einschalten kann, auch wenn sich das mit jedem Ausschalten ändert', async () => {
		const [BEIDES, NUR_AUS] = [128 + 256, 256];
		const tv = (id: string, kann: number, platform: string) => s.dazu(`media_player.${id}`, 'on', { friendly_name: 'Fernseher', device_class: 'tv', supported_features: kann }, 'schlafzimmer', platform, 'd_philips');
		tv('philips', BEIDES, 'philips_js');
		tv('philips_cast', BEIDES, 'cast');
		await bis(() => !!g('media_player.philips'), 5000);
		await ruhe();
		s.gefragt.length = 0;
		s.anders('media_player.philips', { supported_features: BEIDES }, 'off', { supported_features: NUR_AUS });
		await bis(() => !!g('media_player.philips_cast') && !g('media_player.philips'), 5000);
		// Auf den anderen hört Hus weiter, obwohl es ihn nicht zeigt.
		s.anders('media_player.philips', { supported_features: NUR_AUS }, 'on', { supported_features: BEIDES });
		await bis(() => !!g('media_player.philips') && !g('media_player.philips_cast'), 5000);
		expect(gelesen()).toEqual([]);
	});
	it('nennt ein Sensor seine drei Stellungen erst später, ist er von da an ein Fenster', async () => {
		expect(g('sensor.kellergriff')).toBeUndefined();
		s.anders('sensor.kellergriff', { capabilities: null }, 'open', { device_class: 'enum', options: ['closed', 'tilted', 'open'] });
		await bis(() => g('sensor.kellergriff')?.stand === 'offen', 6000);
	});
	it('kann eine Heizung auf einmal auch kühlen, sieht sie so aus', async () => {
		expect(g('climate.bad').symbol).toBe('heizung');
		s.anders('climate.bad', { capabilities: {} }, 'heat', { hvac_modes: ['off', 'heat', 'cool'] });
		await bis(() => g('climate.bad').symbol === 'wind', 5000);
		expect(gelesen()).toEqual([]);
	});
	it('kann ein anderer Wetterdienst auf einmal ganze Tage vorhersagen, nimmt Hus ihn', async () => {
		s.dazu('weather.a', 'cloudy', { friendly_name: 'Station', supported_features: 0 }, null, 'demo');
		s.dazu('weather.b', 'cloudy', { friendly_name: 'Dienst', supported_features: 0 }, null, 'demo');
		await neu_einlesen();
		expect(wetter_zur_wahl().von_selbst).toBe('Station');
		s.gefragt.length = 0;
		s.anders('weather.b', { supported_features: 0 }, 'cloudy', { supported_features: 1 });
		await bis(() => wetter_zur_wahl().von_selbst === 'Dienst', 5000);
		expect(gelesen()).toEqual([]);
	});
	it('bekommt ein Schloss ein Label, das ein Skript meint, kommt der Ablauf von da an an das Schloss. Dafür genügt diese eine Frage', async () => {
		s.beruehrt.set('script.gute_nacht', { label: ['tueren'] });
		expect(await reichweite('script.gute_nacht')).toEqual({ immer: false, nahe: [] });
		s.gefragt.length = 0;
		s.beschriften('lock.garagentuer', ['tueren']);
		await bis(async () => (await reichweite('script.gute_nacht')).nahe?.length === 1);
		expect((await reichweite('script.gute_nacht')).nahe).toEqual(['Garagentür']);
		// Und nimmt jemand es wieder weg, fragt auch der Ablauf nicht mehr.
		s.beschriften('lock.garagentuer', []);
		await bis(async () => (await reichweite('script.gute_nacht')).nahe?.length === 0);
		await ruhe();
		expect(s.gefragt.filter((x) => x === 'config/entity_registry/get')).toHaveLength(2);
		expect(gelesen()).toEqual([]);
	});
	it('geschieht das, während Hus gerade alles liest, oder lässt sich die eine nicht lesen, liest es noch einmal alles', async () => {
		s.beruehrt.set('script.gute_nacht', { label: ['tueren'] });
		// Das Register ist schon unterwegs, wenn das Label dazukommt.
		s.stoerung.bei = { frage: 'get_states', tun: () => s.beschriften('lock.garagentuer', ['tueren']) };
		await neu_einlesen();
		await bis(async () => (await reichweite('script.gute_nacht')).nahe?.length === 1);
		await ruhe();
		s.gefragt.length = 0;
		s.stoerung.unbekannt.add('config/entity_registry/get');
		s.beschriften('lock.garagentuer', []);
		await bis(async () => (await reichweite('script.gute_nacht')).nahe?.length === 0);
		expect(gelesen()).toHaveLength(5);
		s.stoerung.unbekannt.clear();
	});
	it('zählt jede Änderung, an der etwas hängt, auch wenn daneben etwas Belangloses steht', async () => {
		s.anders('switch.kaffeemaschine', { supported_features: 0, hidden_by: null });
		await bis(() => gelesen().length === 5);
	});
});

describe('Eine Meldung aus dem Register', () => {
	it.each<[string, string, ReturnType<typeof folge>, Record<string, unknown> | undefined]>([
		['was etwas kann', 'entity', 'nichts', { action: 'update', entity_id: 'media_player.x', changes: { supported_features: 1, capabilities: null } }],
		['Zeichen und Beschriftung', 'entity', 'nichts', { action: 'update', entity_id: 'light.x', changes: { icon: null, original_icon: 'x', aliases: [], categories: {} } }],
		['ein Label', 'entity', 'labels', { action: 'update', entity_id: 'light.x', changes: { icon: null, labels: [] } }],
		['ein Label und ein anderer Raum', 'entity', 'alles', { action: 'update', entity_id: 'light.x', changes: { area_id: null, labels: [] } }],
		['ein Label an einem ganzen Gerät', 'device', 'alles', { action: 'update', device_id: 'd', changes: { labels: [] } }],
		['wie viele Stellen ein Messwert hat', 'entity', 'nichts', { action: 'update', entity_id: 'sensor.x', changes: { options: {} } }],
		['der Code an einem Schloss', 'entity', 'alles', { action: 'update', entity_id: 'lock.x', changes: { options: {} } }],
		['welcher Schalter hinter einem Tor steckt', 'entity', 'alles', { action: 'update', entity_id: 'cover.x', changes: { options: {} } }],
		['ein anderer Name', 'entity', 'alles', { action: 'update', entity_id: 'light.x', changes: { name: 'Alt' } }],
		['eine andere Kennung, auch zusammen mit etwas anderem', 'entity', 'alles', { action: 'update', entity_id: 'cover.neu', old_entity_id: 'cover.alt', changes: { entity_id: 'cover.alt', supported_features: 3 } }],
		['ein anderer Raum', 'entity', 'alles', { action: 'update', entity_id: 'light.x', changes: { area_id: null } }],
		['eine andere Klasse', 'entity', 'alles', { action: 'update', entity_id: 'cover.x', changes: { device_class: 'shutter' } }],
		['etwas, das es heute noch nicht gibt', 'entity', 'alles', { action: 'update', entity_id: 'light.x', changes: { ein_neues_feld: 1 } }],
		['etwas Neues', 'entity', 'alles', { action: 'create', entity_id: 'light.x' }],
		['etwas, das geht', 'entity', 'alles', { action: 'remove', entity_id: 'light.x' }],
		['eine neue Firmware', 'device', 'nichts', { action: 'update', device_id: 'd', changes: { sw_version: '1' } }],
		['ein Gerät in einem anderen Raum', 'device', 'alles', { action: 'update', device_id: 'd', changes: { sw_version: '1', area_id: null } }],
		['ein Raum, von dem niemand sagt, was anders ist', 'area', 'alles', { action: 'update', area_id: 'bad' }],
		['nichts', 'entity', 'alles', undefined],
		['etwas, von dem nicht dasteht, was es ist', 'entity', 'alles', { action: 'update', entity_id: 'light.x', changes: {} }]
	])('%s (%s): Neu zu lesen ist %s', (_, register, erwartet, data) => expect(folge(register, { data })).toBe(erwartet));
});

describe('Häuft es sich,', () => {
	/** Alle `takt` Sekunden meldet das Register etwas, eine Stunde lang. Wie oft liest Hus dann neu ein, in der ersten Minute und zusammen? */
	const in_einer_stunde = (takt: number, eilt: boolean) => {
		const um: number[] = [];
		for (let t = 0, dran = Infinity; t < 3600; t++) {
			if (t >= dran) (um.push(t), (dran = Infinity));
			if (t % takt === 0 && dran === Infinity) dran = t + sammeln_ms(um.filter((x) => x > t - HAEUFUNG_MS / 1000).length, eilt) / 1000;
		}
		return [um.filter((t) => t < 60).length, um.length];
	};
	it('liest Hus immer seltener neu ein, höchstens einmal in der Minute, und nach zehn ruhigen Minuten wieder gleich', () => {
		// Alle drei Sekunden wären es zwanzig in der Minute und zwölfhundert in der Stunde.
		expect(in_einer_stunde(1, false)).toEqual([6, 65]);
		expect([sammeln_ms(0, false), sammeln_ms(99, false)]).toEqual([3000, 60_000]);
	});
	it('ändert jemand Räume, Namen oder Klassen, darf es zwanzigmal gleich sein, erst dann wird es auch dabei seltener', () => {
		expect(in_einer_stunde(20, true)[0]).toBe(3);
		expect(sammeln_ms(20, true)).toBe(3000);
		expect(in_einer_stunde(1, true)[1]).toBeLessThan(200);
		expect([eilig('entity', { data: { action: 'update' } }), eilig('entity', { data: { action: 'create' } }), eilig('device', { data: { action: 'remove' } }), eilig('area', { data: { action: 'create' } })]).toEqual([true, false, false, true]);
	});
	it('wartet Hus wegen etwas, das ständig kommt und geht, hält das niemanden auf, der gerade etwas umbenennt', async () => {
		const lang = [...SAMMELN_MS];
		Object.assign(SAMMELN_MS, [30, 60_000, 60_000, 60_000, 60_000, 60_000, 60_000]);
		try {
			await neues_haus();
			await da();
			s.gefragt.length = 0;
			for (const n of [1, 2]) (s.dazu(`sensor.fluechtig_${n}`, '1', {}, null), await warten(300));
			expect(gelesen().filter((x) => x === 'get_states')).toHaveLength(1);
			s.umbenennen('light.bad', 'light.bad_spots');
			await bis(() => !!g('light.bad_spots'), 3000);
			expect(gelesen().filter((x) => x === 'get_states')).toHaveLength(2);
		} finally {
			Object.assign(SAMMELN_MS, lang);
		}
	});
	const STAENDIG = 'ändert sich ständig etwas';
	/** So viele Sekunden lang meldet jede davon das Register etwas. */
	async function flattern(sekunden: number, melden: () => void) {
		for (let i = 0; i < sekunden; i++) (melden(), await warten(1000));
	}
	it('steht das auch im Log, wenn nur ein Name ständig wechselt, und zwar einmal, bis es eine Weile ruhig war', async () => {
		await neues_haus();
		await da();
		vi.mocked(console.log).mockClear();
		const wechseln = () => s.anders('sensor.netz_leistung', { original_name: 'Netz' });
		await flattern(1000, wechseln);
		expect(im_log('log', STAENDIG)).toEqual(['Hus: In Home Assistant ändert sich ständig etwas, zuletzt sensor.netz_leistung (update). Neu eingelesen wird deshalb nur noch einmal in der Minute.']);
		await warten(HAEUFUNG_MS + 60_000);
		// Diesmal ist es etwas, das kein Register meldet: Eine Vorlage weiß nicht, was sie ist.
		let n = 0;
		await flattern(200, () => s.setzen('cover.rollladen_1', 'open', { device_class: n++ % 2 ? 'shutter' : 'awning' }));
		expect(im_log('log', STAENDIG)).toEqual([expect.stringContaining('zuletzt sensor.netz_leistung'), expect.stringContaining('zuletzt cover.rollladen_1.')]);
	});
	it('zählt nicht zusammen, was jemand ändert und was von selbst kommt und geht: Nach sieben neuen Namen ist ein neues Gerät gleich da, und im Log steht nichts', async () => {
		await neues_haus();
		await da();
		vi.mocked(console.log).mockClear();
		for (let i = 0; i < 7; i++) (s.anders('light.esstisch', { name: `Lampe ${i}` }), await warten(4000));
		s.dazu('light.neue', 'on', { friendly_name: 'Neue Lampe' }, 'kueche');
		await bis(() => !!g('light.neue'), 3500);
		expect(im_log('log', STAENDIG)).toEqual([]);
	});
	it('und schreibt einmal ins Log, wer es zuletzt war', async () => {
		const lang = [...SAMMELN_MS];
		Object.assign(SAMMELN_MS, [30, 30, 30, 60, 120, 300, 600]);
		await neues_haus();
		await da();
		s.gefragt.length = 0;
		vi.mocked(console.log).mockClear();
		// Eine Integration, die ihre Entities ständig neu anlegt.
		const takt = setInterval(() => (s.dazu('sensor.fluechtig', '1', {}, null), s.entfernen('sensor.fluechtig')), 10);
		await warten(2500);
		clearInterval(takt);
		Object.assign(SAMMELN_MS, lang);
		const n = gelesen().filter((x) => x === 'get_states').length;
		// Alle dreißig Millisekunden wären es über siebzig.
		expect([n >= 6, n <= 10], String(n)).toEqual([true, true]);
		const gesagt = vi.mocked(console.log).mock.calls.map(String).filter((z) => z.includes('ändert sich ständig etwas'));
		expect(gesagt).toEqual([expect.stringMatching(/^Hus: In Home Assistant ändert sich ständig etwas, zuletzt sensor\.fluechtig \((create|remove)\)\. Neu eingelesen wird deshalb nur noch einmal in der Minute\.$/)]);
	});
});

describe('Was dasteht', () => {
	const weg = (woran?: 'token' | 'token_app' | 'unlesbar') => h([], [], { leitung: 'getrennt', woran });
	const ALT = 'Was hier steht, kann alt sein, schalten geht gerade nicht.';
	it.each([
		[undefined, true, `Home Assistant antwortet nicht. ${ALT}`, undefined],
		['token', true, `Home Assistant kennt den Token von Hus nicht mehr. ${ALT}`, 'Neuen Token eintragen'],
		['token_app', true, `Home Assistant kennt den Token von Hus nicht mehr. ${ALT} Starte die App Hus in Home Assistant neu, dabei bekommt sie einen neuen.`, undefined],
		['unlesbar', true, `Hus kann Home Assistant nicht lesen. ${ALT}`, 'Nachsehen, woran es liegt'],
		['token', false, `Hus kommt nicht an Home Assistant heran. ${ALT} Da muss jemand Erwachsenes nachsehen.`, undefined],
		['token_app', false, `Hus kommt nicht an Home Assistant heran. ${ALT} Da muss jemand Erwachsenes nachsehen.`, undefined],
		['unlesbar', false, `Hus kommt nicht an Home Assistant heran. ${ALT} Da muss jemand Erwachsenes nachsehen.`, undefined]
	] as const)('bei %s, erwachsen %s: %s', (woran, erwachsen, text, technik) => expect(band(weg(woran), erwachsen)).toEqual({ text, ...(technik ? { technik } : {}) }));
	it('steht die Verbindung, steht nichts da', () => expect([band(h([]), true), band(h([], [], { leitung: 'aus' }), true)]).toEqual([null, null]));
	it('unter „Technik“ steht der Weg, der zu dem Zugang passt', () => {
		expect(getrennt('token', 'hand', null).neben).toBe('Erstell in Home Assistant einen neuen und trag ihn unter „Adresse und Token“ ein.');
		expect(getrennt('token', 'umgebung', null).neben).toBe(getrennt('token', 'hand', null).neben);
		expect(getrennt('token', 'integration', null).neben).toContain('Konfigurieren');
		expect(getrennt('token_app', 'app', null).neben).toBe('Starte die App Hus in Home Assistant neu, dabei bekommt sie einen neuen.');
		expect(getrennt(undefined, 'hand', null)).toEqual({ titel: 'Keine Verbindung', neben: 'Hus versucht es weiter' });
		expect(getrennt('unlesbar', 'hand', 'Darum.')).toEqual({ titel: 'Hus kann Home Assistant nicht lesen', neben: 'Darum.' });
		expect([kurz(weg()), kurz(weg('token_app')), kurz(weg('unlesbar')), kurz(h([]))]).toEqual(['keine Verbindung', 'Token gilt nicht mehr', 'nicht zu lesen', 'verbunden']);
		expect(nach_versuch(weg())).toBe('Home Assistant antwortet nicht.');
	});
	it('der Grund nennt die Frage, an der es lag, und bei einer abgerissenen Leitung gibt es keinen', () => {
		expect(hindernis({ message: 'x', code: 'abgerissen' }, '2026.12.4')).toBeNull();
		expect(hindernis({ message: 'x', code: 'zeit', frage: 'get_states' }, '2026.12.4')).toBe('Home Assistant 2026.12.4 braucht zu lange, auf „get_states“ kam nichts.');
		expect(hindernis({ message: 'Unknown error', code: 'unknown_error', frage: 'get_states' }, null)).toBe('Home Assistant antwortet auf „get_states“ mit einem Fehler: Unknown error');
		expect(hindernis({ message: 'x is not iterable' }, '2027.3.0')).toBe('Mit dem, was Home Assistant 2027.3.0 schickt, kann Hus nichts anfangen: x is not iterable');
	});
	it('steht mit Rat in der Anleitung, wortgleich', () => {
		const anleitung = readFileSync('../docs/installation.md', 'utf8');
		const tabelle = anleitung.slice(anleitung.indexOf('| Hus sagt |')).split('\n').map((z) => z.split(' | ')[0].replace(/^\| /, ''));
		const saetze = [undefined, 'token', 'token_app', 'unlesbar'] as const;
		for (const woran of saetze) for (const erwachsen of [true, false]) expect(tabelle).toContain(band(weg(woran), erwachsen)!.text.split('. ')[0]);
		expect(tabelle).toContain(band(h([], [], { leitung: 'startet' }), true)!.text.split('. ')[0]);
		for (const status of [400, 403]) {
			const abgewiesen = ha_deuten(status, null, '…');
			expect(tabelle).toContain(abgewiesen.stand === 'fehler' && abgewiesen.fehler.split(/[.,] /)[0]);
		}
		expect(tabelle).toContain(halb('').neben.split('. ')[0]);
		expect(anleitung).toContain(`Hus braucht Home Assistant ab ${MINDESTENS},`);
	});
	it('eine Änderung ohne Grund nimmt den alten mit weg', async () => {
		const { einarbeiten } = await import('#lib/haus');
		const mit = einarbeiten(h([]), { leitung: 'getrennt', woran: 'token' });
		expect(mit).toMatchObject({ leitung: 'getrennt', woran: 'token' });
		expect(einarbeiten(mit, { leitung: 'startet' }).woran).toBeUndefined();
		expect(einarbeiten(mit, { ablaeufe: [] }).woran).toBe('token');
	});
});
