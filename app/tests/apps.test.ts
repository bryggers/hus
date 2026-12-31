/** Apps in der Fernbedienung: aussuchen und tauschen, was davon auf welchem Fernseher steht, und woher ihre Bilder kommen. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, isNotNull, sql } from 'drizzle-orm';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { alle_apps, app_zu, appbild_adresse, appwahl_lesbar, bereinigt, gleich, GROSSE, PLAETZE, platz_von, regal, setzen, sortiert, was_geschah, zum_aendern, type App, type Apps, type Appwahl } from '#lib/apps';
import { einarbeiten } from '#lib/haus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { APPLE, apps_vergessen } from '#lib/server/apps';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { einstellung, fernsehapp, zugang } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { apps_pruefen, haus, haus_beenden, neu_bauen, verbinden } from '#lib/server/haus';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, g, h, leeren, mithoeren, person, rufen } from './hilfe';
import { GEDULD, gewuerfelt } from './zufall';

const TV = 'media_player.apple_tv';
const app = (id: string, name = id, art?: 'breit' | 'quadrat'): App => ({ id, name, ...(art ? { bild: { art, stand: 'x' } } : {}) });
const NETFLIX = app('com.netflix.Netflix', 'Netflix', 'breit');
const DISNEY = app('com.disney.disneyplus', 'Disney+', 'breit');
const ZDF = app('de.zdf', 'ZDF', 'breit');
const w = (gross: string[], klein: string[] = []): Appwahl => ({ gross, klein });

describe('Was in der Fernbedienung steht', () => {
	const apps = (wahl: Appwahl | null, bekannt = [NETFLIX, DISNEY, ZDF]): Apps => ({ bekannt, wahl, stand: 1 });
	const namen = (r: ReturnType<typeof regal>) => r && [r.gross, r.klein].map((l) => l.map((a) => a.name));

	it('alles, solange niemand gewählt hat, die Einstellungen und dergleichen hinten', () => {
		expect(regal(apps(null), ['Netflix'])).toBeNull();
		expect(sortiert(['Suchen', 'ZDF', 'App\u00a0Store', 'ARD', 'Einstellungen'])).toEqual(['ARD', 'ZDF', 'App\u00a0Store', 'Einstellungen', 'Suchen']);
	});
	it('nur das Gewählte, in der Reihenfolge, in der es jemand hingestellt hat', () => {
		expect(namen(regal(apps(w([ZDF.id, NETFLIX.id], [DISNEY.id])), ['Disney+', 'Netflix', 'Twitch', 'ZDF']))).toEqual([['ZDF', 'Netflix'], ['Disney+']]);
	});
	it('was dieser Fernseher nicht hat, fehlt dort, und hat er nichts davon, stehen alle da', () => {
		const a = apps(w([NETFLIX.id, DISNEY.id], [ZDF.id]));
		expect(namen(regal(a, ['Disney+', 'ZDF']))).toEqual([['Disney+'], ['ZDF']]);
		expect(namen(regal(a, ['ZDF']))).toEqual([[], ['ZDF']]);
		expect(regal(a, ['Twitch'])).toBeNull();
		expect(regal(a, [])).toBeNull();
	});
	it('heißt eine App inzwischen anders, steht sie noch da und startet unter dem neuen Namen', () => {
		expect(namen(regal(apps(w([ZDF.id]), [app(ZDF.id, 'ZDFstream')]), ['ZDFstream']))).toEqual([['ZDFstream'], []]);
	});
	it('nennt eine Datei sie beim Namen oder doppelt, steht sie genau einmal da', () => {
		const a = apps(w(['Netflix', NETFLIX.id], ['Netflix', 'Twitch']));
		expect(namen(regal(a, ['Netflix', 'Twitch']))).toEqual([['Netflix'], ['Twitch']]);
		expect(zum_aendern(a)).toEqual(w([NETFLIX.id], ['Twitch']));
	});
	it('zur Auswahl stehen die Apps aller Fernseher, jede einmal, die ohne Bild zuletzt', () => {
		const haus = h([g('media_player.a', 'tv', { apps: ['Suchen', 'ZDF', 'Netflix'] }), g('media_player.b', 'tv', { apps: ['Netflix', 'Disney+', 'Arcade'] }), g('media_player.c', 'tv', {}), g('light.a', 'licht')], [], { apps: apps(null) });
		expect(alle_apps(haus).map((a) => a.name)).toEqual(['Disney+', 'Netflix', 'ZDF', 'Arcade', 'Suchen']);
		// Was gewählt und gerade auf keinem ist, lässt sich trotzdem herausnehmen.
		expect(alle_apps(haus, [app('com.weg', 'Weg'), NETFLIX]).map((a) => a.name)).toEqual(['Disney+', 'Netflix', 'ZDF', 'Arcade', 'Weg', 'Suchen']);
	});
	it('heißt eine App auf zwei Fernsehern verschieden, ist es eine, und jeder startet sie unter seinem Namen', () => {
		const bekannt = [app('com.apple.TVMusic', 'Music'), app('com.apple.TVMusic', 'Musik')];
		const a = apps(w(['com.apple.TVMusic']), bekannt);
		expect([namen(regal(a, ['Musik', 'ZDF'])), namen(regal(a, ['Music']))]).toEqual([[['Musik'], []], [['Music'], []]]);
		expect(alle_apps(h([g('media_player.a', 'tv', { apps: ['Musik'] }), g('media_player.b', 'tv', { apps: ['Music'] })], [], { apps: a }))).toHaveLength(1);
	});
	it('lernt Hus die Kennung erst, während jemand aussucht, bleibt es dieselbe App und steht nicht doppelt da', () => {
		expect(bereinigt(w(['ZDF', NETFLIX.id], [ZDF.id, 'Netflix', 'Neu']), [NETFLIX, ZDF])).toEqual(w([ZDF.id, NETFLIX.id], ['Neu']));
		expect(bereinigt(null, [])).toEqual(w([]));
	});
	it('gleich ist nur, was in derselben Reihenfolge am selben Platz steht', () => {
		const a = w(['1', '2'], ['3']);
		expect([w(['1', '2'], ['3']), w(['2', '1'], ['3']), w(['1'], ['2', '3']), w(['1', '2']), w(['1', '2'], ['4'])].map((b) => gleich(a, b))).toEqual([true, false, false, false, false]);
	});
	it('das Bild steht unter einer Adresse, die sich mit ihm ändert, und ohne Bild unter keiner', () => {
		expect(appbild_adresse(app('com.a+b', 'A', 'breit'))).toBe('/fernbedienung/bilder/com.a%2Bb?v=x');
		expect(appbild_adresse(app('com.a'))).toBeNull();
	});
	it('ändert es jemand, erfährt es jede offene Seite', () => {
		const neu = apps(w([NETFLIX.id]));
		expect(einarbeiten(h([]), { apps: neu }).apps).toBe(neu);
		expect(einarbeiten(h([], [], { apps: neu }), {}).apps).toBe(neu);
	});
});

describe('Aussuchen', () => {
	const folge = (...ids: string[]) => ids.reduce<Appwahl>((x, id) => setzen(x, id, null) ?? x, w([]));

	it('der Reihe nach angetippt, füllen sich erst zwei große, dann vier kleine. Danach ist kein Platz mehr', () => {
		const voll = folge('1', '2', '3', '4', '5', '6');
		expect(voll).toEqual(w(['1', '2'], ['3', '4', '5', '6']));
		expect(setzen(voll, '7', null)).toBeNull();
		// Wer dabei ist, geht mit demselben Tipp wieder heraus, und der nächste rückt an die freie Stelle.
		expect(setzen(voll, '4', null)).toEqual(w(['1', '2'], ['3', '5', '6']));
		expect(setzen(w(['2'], ['3']), '1', null)).toEqual(w(['2', '1'], ['3']));
	});
	it('die dritte große gibt es nur auf ihrem eigenen Platz', () => {
		expect(setzen(w(['1', '2'], ['3']), '9', { reihe: 'gross', nr: 2 })).toEqual(w(['1', '2', '9'], ['3']));
		expect(setzen(w(['1', '2'], ['3']), '3', { reihe: 'gross', nr: 2 })).toEqual(w(['1', '2', '3']));
	});
	it('auf einen belegten Platz: ersetzt, oder die beiden tauschen', () => {
		const da = w(['1', '2'], ['3', '4']);
		expect(setzen(da, '9', { reihe: 'klein', nr: 1 })).toEqual(w(['1', '2'], ['3', '9']));
		expect(setzen(da, '4', { reihe: 'gross', nr: 0 })).toEqual(w(['4', '2'], ['3', '1']));
		expect(setzen(da, '2', { reihe: 'gross', nr: 0 })).toEqual(w(['2', '1'], ['3', '4']));
		expect(setzen(da, '1', { reihe: 'gross', nr: 0 }), 'sie selbst: heraus').toEqual(w(['2'], ['3', '4']));
		expect(da, 'das Alte bleibt, wie es war').toEqual(w(['1', '2'], ['3', '4']));
	});
	it('auf einen freien Platz weiter hinten: rückt auf, eine Lücke gibt es nie', () => {
		expect(setzen(w(['1']), '2', { reihe: 'klein', nr: 3 })).toEqual(w(['1'], ['2']));
		expect(setzen(w([], ['1', '2']), '1', { reihe: 'klein', nr: 2 })).toEqual(w([], ['2', '1']));
	});
	it('gewürfelt: nie doppelt, nie zu viele, und was gesagt wird, stimmt', { timeout: GEDULD }, () => gewuerfelt(1, (z) => {
		const ids = Array.from({ length: 9 }, (_, i) => `app${i}`);
		const gesehen = new Set<string>();
		let jetzt = w([]);
		for (let i = 0; i < 5000; i++) {
			const reihe = z.eins(['gross', 'klein'] as const);
			const platz = z.mal(0.5) ? { reihe, nr: z.ganz(0, PLAETZE[reihe] - 1) } : null;
			const id = z.eins(ids);
			const neu = setzen(jetzt, id, platz);
			if (!neu) {
				expect([platz, platz_von(jetzt, id), jetzt.gross.length >= GROSSE, jetzt.klein.length]).toEqual([null, null, true, PLAETZE.klein]);
				gesehen.add('voll');
				continue;
			}
			expect(appwahl_lesbar(JSON.parse(JSON.stringify(neu))), JSON.stringify([jetzt, id, platz, neu])).toEqual(neu);
			const [davor, danach] = [jetzt, neu].map((x) => x.gross.length + x.klein.length);
			expect(Math.abs(danach - davor)).toBeLessThanOrEqual(1);
			const satz = was_geschah(jetzt, neu, id, (x) => x);
			const p = platz_von(neu, id);
			expect(satz.startsWith(p ? `${id}: ${p.reihe === 'gross' ? 'groß' : 'klein'}, Platz\u00a0${p.nr + 1}.` : `${id} ist nicht mehr dabei.`), satz).toBe(true);
			gesehen.add(p ? (satz.split(':').length > 2 ? 'getauscht' : danach > davor ? 'dazu' : 'ersetzt') : 'heraus');
			jetzt = neu;
		}
		expect([...gesehen].sort()).toEqual(['dazu', 'ersetzt', 'getauscht', 'heraus', 'voll']);
	}));
	it('ist etwas daran falsch, gilt nichts davon', () => {
		for (const falsch of [null, 5, 'x', [], { gross: 'a' }, w(['a', 'a']), w(['a'], ['a']), w(['1', '2', '3', '4']), w([], ['1', '2', '3', '4', '5']), w(['']), w([' a']), w(['a\0']), w(['x'.repeat(156)]), w([5 as never]), { gross: [], klein: [], mittel: [] }]) expect(appwahl_lesbar(falsch), JSON.stringify(falsch)).toBeUndefined();
		expect(appwahl_lesbar({ gross: ['Netflix'] })).toEqual(w(['Netflix']));
	});
	it('kennt Hus eine gewählte App nicht mehr, nennt es sie, wie sie gespeichert ist', () => {
		expect(app_zu('com.weg', [NETFLIX])).toEqual({ id: 'com.weg', name: 'com.weg' });
	});
});

/* ------------------------------------------------------------------ */

/** Apple, wie es antwortet. Alles, was nicht hier steht, gibt es dort nicht. */
function nachgespielt(o: { suche?: () => Response | Promise<Response>; seite?: (nr: string) => Response | Promise<Response>; bild?: (weg: string) => Response } = {}) {
	const NUMMERN: Record<string, number> = { 'com.netflix.Netflix': 363590051, 'com.disney.disneyplus': 1446075923, 'com.apple.Music': 1108187390, 'com.apple.tv': 1174078549 };
	const bilder = 'https://is1-ssl.mzstatic.com/image/thumb/Purple';
	const gefragt: string[] = [];
	const webp = (inhalt: string) => new Response(inhalt, { headers: { 'content-type': 'image/webp' } });
	const abruf = async (adresse: string | URL | Request, init?: RequestInit) => {
		const url = new URL(String(adresse));
		gefragt.push(String(adresse));
		expect(init?.signal, 'mit Frist').toBeInstanceOf(AbortSignal);
		expect([...new Headers(init?.headers)], 'ohne alles, was Hus verriete').toEqual([]);
		expect(init?.redirect, 'nur die Seite im Store darf weiterleiten').toBe(url.host === 'apps.apple.com' ? 'follow' : 'error');
		if (url.host === 'itunes.apple.com') {
			if (o.suche) return o.suche();
			const results = url.searchParams.get('bundleId')!.split(',').flatMap((k) => (NUMMERN[k] ? [{ bundleId: k, trackId: NUMMERN[k], artworkUrl512: `${bilder}/${NUMMERN[k]}/AppIcon-0-1x.png/512x512bb.jpg` }] : []));
			return new Response(JSON.stringify({ resultCount: results.length, results }), { headers: { 'content-type': 'text/javascript; charset=utf-8' } });
		}
		if (url.host === 'apps.apple.com') {
			const nr = /id(\d+)$/.exec(url.pathname)![1];
			// Apples eigene Apps haben auch dort nur das Bild vom iPhone.
			return o.seite?.(nr) ?? seite(`${bilder}/${nr}/${nr.startsWith('11') ? 'Placeholder.mill' : 'App_Icon-marketing.lsr'}/1200x630wa.jpg`);
		}
		if (url.host === 'is1-ssl.mzstatic.com') return o.bild?.(url.pathname) ?? webp(`Bild ${url.pathname}`);
		throw new Error(`Danach darf Hus nicht fragen: ${adresse}`);
	};
	return { abruf: abruf as typeof fetch, gefragt, wege: () => gefragt.map((x) => new URL(x)) };
}
const seite = (bild: string | null) => new Response(`<!doctype html><html><head><title>App</title>${bild ? `<meta property="og:image" content="${bild}">` : ''}</head><body>…</body></html>`, { headers: { 'content-type': 'text/html' } });

describe('Auf dem Apple TV', () => {
	let s: Spielhaus;
	let kekse: Record<string, Record<string, string>>;
	const vorgabe: Record<string, string> = {};
	const bekannt = (name: string) => haus().apps.bekannt.find((a) => a.name === name);
	/** `vorher`: der Stand, von dem die Seite weiß, und was sie danach ohne Antwort geschickt hat. Ohne Angabe weiß sie alles. */
	const waehlen = (wer: string, wahl: unknown, vorher: unknown = { stand: haus().apps.stand, auch: [] }) => rufen('POST', '/einstellungen/geraete', { aktion: 'apps', felder: { wahl: typeof wahl === 'string' ? wahl : JSON.stringify(wahl), vorher: JSON.stringify(vorher) }, cookies: kekse[wer] });
	const gespeichert = async () => (await db.select().from(einstellung).where(eq(einstellung.schluessel, 'apps')))[0]?.wert ?? null;
	/** Von vorn, als hätte Hus eben angefangen, mit diesem Apple. Fertig, sobald es alles geholt hat, was es holen kann. */
	async function anfangen(apple: ReturnType<typeof nachgespielt> | null) {
		apps_vergessen();
		await db.delete(fernsehapp);
		APPLE.abruf = apple?.abruf ?? null;
		await neu_bauen();
		await apps_pruefen();
	}

	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		konfig_setzen(konfig_bilden({}));
		await leeren();
		s = await spielhaus({ zeit: 'abend', tempo: 0.02 });
		s.zaehler_anhalten();
		Object.assign(vorgabe, s.apps);
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		const [anna, ida] = [await person('Anna'), await person('Ida', { rolle: 'kind' })];
		kekse = { anna: { hus_sitzung: (await sitzung_anlegen(anna.id)).id }, ida: { hus_sitzung: (await sitzung_anlegen(ida.id)).id }, niemand: {} };
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		APPLE.abruf = null;
		konfig_setzen(undefined);
		vi.restoreAllMocks();
	});
	beforeEach(async () => {
		for (const k of Object.keys(s.apps)) delete s.apps[k];
		Object.assign(s.apps, vorgabe);
		s.setzen(TV, 'playing', { source_list: Object.keys(s.apps) });
		await db.delete(einstellung).where(eq(einstellung.schluessel, 'apps'));
		await bis(() => haus().geraete[TV].apps?.length === Object.keys(vorgabe).length);
	});
	let davor = 0;
	beforeEach(() => void (davor = Date.now()));
	afterEach(() => void vi.setSystemTime(davor));

	describe('Bilder', () => {
		it('Home Assistant nennt die Kennungen, Apple die Bilder. Hinaus geht nichts als Kennungen und Nummern', async () => {
			const apple = nachgespielt();
			await anfangen(apple);
			expect(haus().apps.bekannt).toHaveLength(Object.keys(s.apps).length);
			expect(bekannt('Netflix')).toEqual({ id: 'com.netflix.Netflix', name: 'Netflix', bild: { art: 'breit', stand: expect.stringMatching(/^[0-9a-f]{8}$/) } });
			// Musik heißt auf dem Fernseher anders als im App Store, und ein breites Bild gibt es davon nicht.
			expect([bekannt('Musik'), bekannt('TV')]).toMatchObject([{ id: 'com.apple.TVMusic', bild: { art: 'quadrat' } }, { id: 'com.apple.TVWatchList', bild: { art: 'quadrat' } }]);
			expect(bekannt('Einstellungen')).toEqual({ id: 'com.apple.TVSettings', name: 'Einstellungen' });
			const suche = apple.wege().filter((x) => x.host === 'itunes.apple.com');
			expect(suche).toHaveLength(1);
			expect([...suche[0].searchParams.keys()]).toEqual(['country', 'bundleId']);
			expect(suche[0].searchParams.get('bundleId')!.split(',')).toContain('com.apple.Music');
			for (const x of apple.wege().filter((x) => x.host === 'apps.apple.com')) expect(x.pathname + x.search).toMatch(/^\/de\/app\/id\d+\?platform=tv$/);
		});
		it('kommen von selbst, sobald Hus mit Home Assistant verbunden ist, aus dem App Store des Landes, das dort steht', async () => {
			apps_vergessen();
			await db.delete(fernsehapp);
			const apple = nachgespielt();
			APPLE.abruf = apple.abruf;
			s.stoerung.land = 'AT';
			await verbinden();
			await bis(() => bekannt('Netflix')?.bild?.art === 'breit' && bekannt('Musik')?.bild?.art === 'quadrat');
			s.stoerung.land = 'DE';
			expect(new Set(apple.wege().flatMap((x) => x.searchParams.get('country') ?? (x.host === 'apps.apple.com' ? x.pathname.slice(1, 3) : [])))).toEqual(new Set(['AT', 'at']));
		});
		it('danach fragt Hus nicht wieder, auch nicht nach denen ohne Bild und nicht nach einem Neustart', async () => {
			const apple = nachgespielt();
			await anfangen(apple);
			const zahl = apple.gefragt.length;
			await neu_bauen();
			await apps_pruefen();
			apps_vergessen();
			await neu_bauen();
			await apps_pruefen();
			expect(apple.gefragt).toHaveLength(zahl);
			expect(bekannt('Netflix')?.bild?.art).toBe('breit');
		});
		it('kommt eine App dazu, holt es nur ihr Bild, und jede offene Seite erfährt es', async () => {
			delete s.apps['Disney+'];
			s.setzen(TV, 'playing', { source_list: Object.keys(s.apps) });
			await bis(() => !haus().geraete[TV].apps?.includes('Disney+'));
			const apple = nachgespielt();
			await anfangen(apple);
			expect(bekannt('Disney+')).toBeUndefined();
			const strom = mithoeren((await rufen('GET', '/live', { cookies: kekse.anna })).antwort);
			apple.gefragt.length = 0;
			s.apps['Disney+'] = vorgabe['Disney+'];
			s.setzen(TV, 'playing', { source_list: Object.keys(s.apps) });
			await bis(() => strom.von('aenderung').some((a) => a.apps?.bekannt.find((x: App) => x.name === 'Disney+')?.bild?.art === 'breit'));
			expect(apple.wege()[0].searchParams.get('bundleId')).toBe('com.disney.disneyplus');
			expect(apple.gefragt).toHaveLength(3);
			await strom.schliessen();
		});
		it('antwortet Apple nicht, stehen die Namen da, und nach ein paar Stunden versucht Hus es wieder', async () => {
			for (const suche of [() => Promise.reject(new TypeError('fetch failed')), () => new Response('zu viel', { status: 403 }), () => new Response('<html>'), () => new Response('{}')]) {
				await anfangen(nachgespielt({ suche }));
				expect(haus().apps.bekannt.filter((a) => a.bild)).toEqual([]);
				expect(bekannt('Netflix')?.id).toBe('com.netflix.Netflix');
			}
			const apple = nachgespielt();
			APPLE.abruf = apple.abruf;
			await apps_pruefen();
			expect(apple.gefragt, 'nicht gleich').toEqual([]);
			vi.setSystemTime(Date.now() + 7 * 3_600_000);
			await apps_pruefen();
			expect(bekannt('Netflix')?.bild?.art).toBe('breit');
		});
		it('wer kein Bild hat, ist am nächsten Tag wieder dran: Vielleicht stand in Home Assistant das falsche Land', async () => {
			await anfangen(nachgespielt({ suche: () => new Response('{"resultCount":0,"results":[]}') }));
			expect(bekannt('Netflix')?.bild).toBeUndefined();
			const apple = nachgespielt();
			APPLE.abruf = apple.abruf;
			vi.setSystemTime(Date.now() + 25 * 3_600_000);
			await apps_pruefen();
			expect(bekannt('Netflix')?.bild?.art).toBe('breit');
			// Wer eins hat, wird dabei nicht mit gefragt.
			vi.setSystemTime(Date.now() + 25 * 3_600_000);
			apple.gefragt.length = 0;
			await apps_pruefen();
			expect(apple.wege()[0].searchParams.get('bundleId')).not.toContain('Netflix');
			expect(apple.gefragt).toHaveLength(1);
		});
		it('weiß Home Assistant das Land gerade nicht, war Apple nicht gefragt, und beim nächsten Mal geht es gleich weiter', async () => {
			const apple = nachgespielt();
			await anfangen(null);
			APPLE.abruf = apple.abruf;
			s.stoerung.bei = { frage: 'get_config', tun: () => { throw new Error('gerade nicht'); } };
			await apps_pruefen();
			expect(apple.gefragt).toEqual([]);
			await apps_pruefen();
			expect(bekannt('Netflix')?.bild?.art).toBe('breit');
		});
		it('nimmt die Datenbank eins nicht, sind die anderen trotzdem da', async () => {
			await anfangen(null);
			APPLE.abruf = nachgespielt().abruf;
			vi.spyOn(db, 'update').mockImplementationOnce(() => { throw new Error('voll'); });
			await apps_pruefen();
			const [mit, da] = [haus().apps.bekannt.filter((a) => a.bild).map((a) => a.id), await db.select({ id: fernsehapp.kennung }).from(fernsehapp).where(isNotNull(fernsehapp.daten))];
			expect(mit.length).toBeGreaterThanOrEqual(3);
			expect(mit.sort(), 'was in der Datenbank liegt, ist auch zu sehen').toEqual(da.map((x) => x.id).sort());
		});
		it('sind sie gar nicht lesbar, steht das Haus trotzdem', async () => {
			await db.execute(sql`alter table fernsehapp rename to weg`);
			try {
				apps_vergessen();
				await verbinden();
				await bis(() => haus().leitung === 'ja');
				expect(Object.keys(haus().geraete).length).toBeGreaterThan(20);
			} finally {
				await db.execute(sql`alter table weg rename to fernsehapp`);
			}
			await anfangen(nachgespielt());
			expect(bekannt('Netflix')?.bild?.art).toBe('breit');
		});
		it('darf Hus die Fernseher nur zeigen, kommt niemand zur Fernbedienung, und Apple erfährt nichts', async () => {
			await db.insert(einstellung).values({ schluessel: 'nur_zeigen', wert: '["fernseher"]' });
			const apple = nachgespielt();
			await anfangen(apple);
			await db.delete(einstellung).where(eq(einstellung.schluessel, 'nur_zeigen'));
			await neu_bauen();
			expect(apple.gefragt).toEqual([]);
			await apps_pruefen();
			expect(bekannt('Netflix')?.bild?.art).toBe('breit');
		});
		it('kommt nur die Seite im App Store nicht, nimmt es so lange das Bild vom iPhone', async () => {
			await anfangen(nachgespielt({ seite: () => new Response('gesperrt', { status: 429 }) }));
			expect(bekannt('Netflix')?.bild?.art).toBe('quadrat');
			APPLE.abruf = nachgespielt().abruf;
			vi.setSystemTime(Date.now() + 7 * 3_600_000);
			await apps_pruefen();
			expect(bekannt('Netflix')?.bild?.art).toBe('breit');
		});
		it('baut Apple die Seite um, bleibt das breite Bild, das Hus schon hat. Ein neues ersetzt es, ein gleiches ändert nichts', async () => {
			await anfangen(nachgespielt());
			const vorher = bekannt('Netflix')!.bild!;
			const spaeter = async (o: Parameters<typeof nachgespielt>[0], tage: number) => {
				const apple = nachgespielt(o);
				APPLE.abruf = apple.abruf;
				vi.setSystemTime(davor + tage * 86_400_000);
				await apps_pruefen();
				vi.setSystemTime(davor);
				return apple.wege().flatMap((x) => x.searchParams.get('bundleId') ?? []).join();
			};
			expect(await spaeter({}, 20), 'noch frisch').not.toContain('Netflix');
			expect(await spaeter({ seite: () => seite(null) }, 31)).toContain('Netflix');
			expect(bekannt('Netflix')!.bild).toEqual(vorher);
			await spaeter({}, 70);
			expect(bekannt('Netflix')!.bild).toEqual(vorher);
			await spaeter({ bild: (weg) => new Response(`neu ${weg}`, { headers: { 'content-type': 'image/webp' } }) }, 110);
			expect(bekannt('Netflix')!.bild).toEqual({ art: 'breit', stand: expect.not.stringMatching(vorher.stand) });
		});
		it('nimmt nur Bilder, und nur von dort, wo Apple sie hat', async () => {
			const boese = ['https://evil.example/image/thumb/a.lsr/1.jpg', 'https://is1-ssl.mzstatic.com.evil.example/image/thumb/a.lsr/1.jpg', 'http://is1-ssl.mzstatic.com/image/thumb/a.lsr/1.jpg', 'https://is1-ssl.mzstatic.com@evil.example/image/thumb/a.lsr/1.jpg', 'https://127.0.0.1/image/thumb/a.lsr/1.jpg', 'x'];
			for (const b of boese) {
				const apple = nachgespielt({ seite: () => seite(b) });
				await anfangen(apple);
				expect(new Set(apple.wege().map((x) => x.host)), b).toEqual(new Set(['itunes.apple.com', 'apps.apple.com', 'is1-ssl.mzstatic.com']));
				expect(bekannt('Netflix')?.bild?.art, b).toBe('quadrat');
			}
			for (const falsch of [() => new Response('<svg onload="…">', { headers: { 'content-type': 'image/svg+xml' } }), () => new Response('<html>', { headers: { 'content-type': 'text/html' } }), () => new Response('', { headers: { 'content-type': 'image/webp' } }), () => new Response('x'.repeat(600_000), { headers: { 'content-type': 'image/webp' } })]) {
				await anfangen(nachgespielt({ bild: falsch }));
				expect(haus().apps.bekannt.filter((a) => a.bild)).toEqual([]);
			}
		});
		it('liest von der Seite im App Store nur den Anfang', async () => {
			let stuecke = 0;
			const endlos = () => {
				let n = 0;
				return new Response(new ReadableStream({ pull: (c) => (stuecke++, c.enqueue(new TextEncoder().encode(n++ === 1 ? '<meta content="https://is1-ssl.mzstatic.com/image/thumb/P/A.lsr/1200x630wa.jpg" property="og:image"/>' : ' '.repeat(10_000)))) }));
			};
			await anfangen(nachgespielt({ seite: endlos }));
			expect(bekannt('Netflix')?.bild?.art).toBe('breit');
			expect(stuecke).toBeLessThan(20);
		});
		it('fragt Hus Apple nie, gelten die Namen, und die Kennungen kennt es trotzdem (der Schalter: apps_ohne_bilder.test.ts)', async () => {
			await anfangen(null);
			expect(haus().apps.bekannt.map((a) => a.bild).filter(Boolean)).toEqual([]);
			expect(bekannt('ZDF')?.id).toBe('de.zdf.mediathek.universal');
		});
		it('wer schon Bilder hat, behält sie auch ohne den Schalter. Neue Apps stehen mit ihrem Namen da', async () => {
			await anfangen(nachgespielt());
			await db.delete(fernsehapp).where(eq(fernsehapp.kennung, vorgabe['Disney+']));
			apps_vergessen();
			APPLE.abruf = null;
			await neu_bauen();
			await apps_pruefen();
			expect(bekannt('Netflix')?.bild?.art).toBe('breit');
			expect(bekannt('Disney+')).toEqual({ id: 'com.disney.disneyplus', name: 'Disney+' });
		});
		it('nennt Home Assistant keine Kennungen, gelten die Namen', async () => {
			for (const k of Object.keys(s.apps)) delete s.apps[k];
			await anfangen(nachgespielt());
			expect(haus().apps.bekannt).toEqual([]);
			expect(alle_apps(haus()).map((a) => a.id)).toContain('Netflix');
			expect((await waehlen('anna', w(['Netflix']))).status).toBe(200);
			// Später kennt es sie doch. Gewählt ist sie noch.
			Object.assign(s.apps, vorgabe);
			apps_vergessen();
			await neu_bauen();
			await apps_pruefen();
			expect(regal(haus().apps, haus().geraete[TV].apps!)?.gross).toMatchObject([{ id: 'com.netflix.Netflix', name: 'Netflix' }]);
		});
		it('ließ sich eine Kennung nicht merken, weil die Datenbank gerade weg war, fragt Hus beim nächsten Mal wieder', async () => {
			await anfangen(null);
			apps_vergessen();
			await db.delete(fernsehapp);
			await neu_bauen();
			vi.spyOn(db, 'insert').mockImplementationOnce(() => {
				throw new Error('Die Datenbank ist weg.');
			});
			apps_vergessen();
			await db.delete(fernsehapp);
			await apps_pruefen().catch(() => undefined);
			await apps_pruefen();
			expect((await db.select().from(fernsehapp)).length).toBe(Object.keys(s.apps).length);
		});
		it('liefert Hus selbst aus, wer angemeldet ist, bekommt sie', async () => {
			await anfangen(nachgespielt());
			const holen = (wer: string, kennung: string) => rufen('GET', `/fernbedienung/bilder/${kennung}`, { cookies: kekse[wer] });
			const r = await holen('anna', 'com.netflix.Netflix');
			expect([r.status, r.kopf.get('content-type'), r.kopf.get('cache-control'), r.kopf.get('x-content-type-options')]).toEqual([200, 'image/webp', 'private, max-age=31536000, immutable', 'nosniff']);
			expect(await r.antwort.text()).toContain('App_Icon-marketing.lsr/640x384.webp');
			expect((await holen('niemand', 'com.netflix.Netflix')).status).toBe(401);
			for (const x of ['com.apple.TVSettings', 'gibt.es.nicht', '__proto__', '%00', '..%2F..%2Fetc', 'x'.repeat(400)]) await expect(holen('anna', x), x).rejects.toMatchObject({ status: 404 });
		});
	});

	describe('Auswahl', () => {
		beforeAll(() => anfangen(nachgespielt()));
		// Eben ist die Auswahl aus der Datenbank verschwunden, ohne dass Hus davon wüsste.
		beforeEach(async () => {
			await apps_pruefen();
			await neu_bauen();
		});

		it('gilt für alle, sofort und ohne neu zu laden, und übersteht einen Neustart', async () => {
			const strom = mithoeren((await rufen('GET', '/live', { cookies: kekse.ida })).antwort);
			const wahl = w(['com.netflix.Netflix', 'com.disney.disneyplus'], ['de.zdf.mediathek.universal']);
			expect(await waehlen('anna', wahl)).toMatchObject({ status: 200, daten: { ok: true } });
			await bis(() => strom.von('aenderung').some((a) => a.apps?.wahl?.gross.length === 2));
			expect(haus().apps.wahl).toEqual(wahl);
			await neu_bauen();
			expect(haus().apps.wahl).toEqual(wahl);
			await strom.schliessen();
		});
		it('ein Tipp startet genau die App auf der Kachel, unter ihrem Namen in Home Assistant', async () => {
			await waehlen('anna', w(['com.disney.disneyplus'], ['com.apple.TVMusic']));
			const r = regal(haus().apps, haus().geraete[TV].apps!)!;
			s.aufrufe.length = 0;
			for (const a of [...r.gross, ...r.klein]) expect((await rufen('POST', '/schalten', { cookies: kekse.anna, body: { id: TV, was: 'app', text: a.name } })).status, a.name).toBe(200);
			expect(s.aufrufe.map((x) => [x.service, x.daten.source])).toEqual([['select_source', 'Disney+'], ['select_source', 'Musik']]);
			await bis(() => haus().geraete[TV].text === 'Musik');
		});
		it('ohne eine einzige App stehen wieder alle da', async () => {
			await waehlen('anna', w(['com.netflix.Netflix']));
			expect(await gespeichert()).not.toBeNull();
			await waehlen('anna', w([]));
			expect([await gespeichert(), haus().apps.wahl]).toEqual([null, null]);
		});
		it('treffen Erwachsene, sonst niemand, und Unsinn ist falsch, kein Fehler im Server', async () => {
			expect((await waehlen('niemand', w(['com.netflix.Netflix']))).status).toBe(401);
			expect(await waehlen('ida', w(['com.netflix.Netflix']))).toMatchObject({ status: 400, daten: { fehler: 'Das dürfen nur die Erwachsenen.' } });
			for (const x of ['', 'null', '5', '{', '[]', w(['a', 'a']), w(['1', '2', '3', '4']), 'x'.repeat(9000)]) expect((await waehlen('anna', x)).status, JSON.stringify(x)).toBe(400);
			// Weiß Hus nicht, wovon die Seite ausging, nimmt es nichts.
			for (const x of [undefined, null, 5, {}, { stand: 'x', auch: [] }, { stand: haus().apps.stand }, { stand: haus().apps.stand, auch: ['x'.repeat(9000)] }]) expect((await waehlen('anna', w(['a']), x === undefined ? '' : x)).status, JSON.stringify(x)).toBe(400);
			expect(await gespeichert()).toBeNull();
		});
		it('nimmt auch eine App, die gerade auf keinem Fernseher ist: Vielleicht meldet er sich nur nicht. Zu sehen ist sie dann nicht', async () => {
			expect((await waehlen('anna', w(['com.nur.drueben', 'com.netflix.Netflix']))).status).toBe(200);
			expect(regal(haus().apps, haus().geraete[TV].apps!)?.gross.map((a) => a.name)).toEqual(['Netflix']);
		});
		it('sichern zwei zugleich, geht die Auswahl des Schnelleren nicht still verloren', async () => {
			const [eins, zwei] = [w(['com.netflix.Netflix']), w(['com.disney.disneyplus'])];
			const { stand } = haus().apps;
			const beide = await Promise.all([waehlen('anna', eins), waehlen('anna', zwei)]);
			// Beide erfahren, was jetzt gilt, auch wenn ihre Leitung gerade schweigt.
			expect(beide.map((r) => [r.status, r.daten])).toEqual([true, false].map((genommen) => [200, { ok: true, genommen, wahl: eins, stand: stand + 1 }]));
			expect(haus().apps).toMatchObject({ wahl: eins, stand: stand + 1 });
			// Wer es gesehen hat, darf es ersetzen.
			expect((await waehlen('anna', zwei)).daten).toMatchObject({ genommen: true, wahl: zwei, stand: stand + 2 });
		});
		it('jede Änderung zählt genau eins, auch zurück zu dem, was davor war, und sonst zählt nichts', async () => {
			const { stand } = haus().apps;
			const [leer, netflix] = [w([]), w(['com.netflix.Netflix'])];
			for (const [wahl, n] of [[netflix, 1], [netflix, 1], [leer, 2], [w([]), 2], [netflix, 3]] as const) expect((await waehlen('anna', wahl)).daten.stand - stand, JSON.stringify([wahl, n])).toBe(n);
			await neu_bauen();
			await apps_pruefen();
			expect(haus().apps.stand - stand).toBe(3);
			// Hat jemand es geändert und wieder zurückgenommen, war trotzdem jemand da.
			expect((await waehlen('anna', leer, { stand: stand + 1, auch: [] })).daten.genommen).toBe(false);
			await einrichtung_laden(JSON.stringify({ einstellungen: { apps: { gross: ['ZDF'] } } }));
			expect(haus().apps.stand - stand).toBe(4);
		});
		it('kam nur die Antwort nicht an, war es niemand anders', async () => {
			const { stand } = haus().apps;
			const [wahl, neu] = [w(['com.netflix.Netflix']), w(['com.disney.disneyplus'])];
			// Dasselbe noch einmal geht durch, ohne noch einmal zu zählen.
			for (const mal of ['erstes', 'zweites']) expect((await waehlen('anna', wahl, { stand, auch: [] })).daten, mal).toMatchObject({ genommen: true, stand: stand + 1 });
			// Etwas anderes nur, wenn die Seite sagt, was sie davor geschickt hat.
			expect((await waehlen('anna', neu, { stand, auch: [] })).daten).toMatchObject({ genommen: false, wahl, stand: stand + 1 });
			expect((await waehlen('anna', neu, { stand, auch: [w(['tv.twitch']), wahl] })).daten).toMatchObject({ genommen: true, wahl: neu, stand: stand + 2 });
			// Öfter, als von dort etwas kam, kann es nicht von dort gewesen sein.
			await waehlen('anna', wahl);
			expect((await waehlen('anna', neu, { stand, auch: [wahl] })).daten.genommen).toBe(false);
		});
		it('kennt eine Seite erst den Namen einer App, wird trotzdem ihre Kennung gemerkt', async () => {
			const { stand } = haus().apps;
			await waehlen('anna', w(['com.netflix.Netflix']));
			expect((await waehlen('anna', w(['Netflix']), { stand, auch: [] })).daten, 'steht schon da').toMatchObject({ genommen: true, stand: stand + 1 });
			expect(JSON.parse((await gespeichert())!)).toEqual(w(['com.netflix.Netflix']));
			expect((await waehlen('anna', w(['Netflix'], ['ZDF', 'de.zdf.mediathek.universal', 'Unbekannt']))).daten.genommen).toBe(true);
			expect(JSON.parse((await gespeichert())!), 'jede einmal').toEqual(w(['com.netflix.Netflix'], ['de.zdf.mediathek.universal', 'Unbekannt']));
		});
		it('beim Namen genannt, bleibt sie da, auch wenn der Fernseher gerade fort ist, der sie so nennt', async () => {
			const ZWEI = 'media_player.zwei';
			const steht_da = () => regal(haus().apps, haus().geraete[TV].apps!)?.gross.map((a) => a.name);
			s.apps.Music = vorgabe.Musik;
			s.setzen(TV, 'playing', { source_list: ['Music', 'Netflix'] });
			s.dazu(ZWEI, 'idle', { friendly_name: 'Zwei', supported_features: 450_487, source_list: ['Musik'] }, 'schlafzimmer', 'apple_tv');
			await verbinden();
			await bis(() => bekannt('Music')?.id === 'com.apple.TVMusic' && bekannt('Musik')?.id === 'com.apple.TVMusic');
			await einrichtung_laden(JSON.stringify({ einstellungen: { apps: { gross: ['Musik'] } } }));
			expect(steht_da()).toEqual(['Music']);
			s.setzen(ZWEI, 'unavailable', { source_list: undefined });
			await bis(() => haus().geraete[ZWEI].weg);
			expect([bekannt('Musik'), steht_da()]).toEqual([undefined, ['Music']]);
			s.entfernen(ZWEI);
			await verbinden();
		});
		it('gilt auch, solange Home Assistant weg ist', async () => {
			s.abreissen();
			await bis(() => haus().leitung !== 'ja');
			expect((await waehlen('anna', w(['com.netflix.Netflix']))).status).toBe(200);
			expect([haus().leitung, haus().apps.wahl]).toEqual(['getrennt', w(['com.netflix.Netflix'])]);
			await bis(() => haus().leitung === 'ja');
			expect(haus().apps.wahl).toEqual(w(['com.netflix.Netflix']));
		});
		it('ersetzt ein Anbieter seine App durch eine neue mit demselben Namen, bleibt die Kachel, und es ist die neue', async () => {
			await waehlen('anna', w(['de.zdf.mediathek.universal'], ['com.netflix.Netflix']));
			s.apps.ZDF = 'de.zdf.neu';
			await verbinden();
			await bis(() => haus().leitung === 'ja' && bekannt('ZDF')?.id === 'de.zdf.neu');
			expect(haus().apps.wahl).toEqual(w(['de.zdf.neu'], ['com.netflix.Netflix']));
			expect(regal(haus().apps, haus().geraete[TV].apps!)?.gross.map((a) => a.name)).toEqual(['ZDF']);
			s.apps.ZDF = vorgabe.ZDF;
			await verbinden();
			await bis(() => haus().leitung === 'ja' && bekannt('ZDF')?.id === vorgabe.ZDF);
		});
		it('meldet sich der Fernseher gerade nicht oder ist die App dort gelöscht, bleibt sie gewählt und lässt sich mit sichern', async () => {
			const wahl = w(['com.netflix.Netflix'], ['com.disney.disneyplus']);
			await waehlen('anna', wahl);
			s.setzen(TV, 'unavailable', { source_list: undefined });
			await bis(() => haus().geraete[TV].weg);
			expect(zum_aendern(haus().apps)).toEqual(wahl);
			expect(bekannt('Disney+')?.bild?.art).toBe('breit');
			expect((await waehlen('anna', w(['com.disney.disneyplus'], ['com.netflix.Netflix']))).status).toBe(200);
			expect(haus().apps.wahl?.gross).toEqual(['com.disney.disneyplus']);
		});
		it('steht in der Einrichtung als Datei und kommt von dort zurück, auch beim Namen genannt', async () => {
			await waehlen('anna', w(['com.netflix.Netflix']));
			const datei = await einrichtung_ausgeben();
			expect(datei.einstellungen.apps).toEqual(w(['com.netflix.Netflix']));
			await einrichtung_laden(JSON.stringify({ einstellungen: { apps: { gross: ['ZDF'] } } }));
			expect(regal(haus().apps, haus().geraete[TV].apps!)?.gross.map((a) => a.id)).toEqual(['de.zdf.mediathek.universal']);
			await einrichtung_laden(JSON.stringify(datei));
			expect(haus().apps.wahl).toEqual(w(['com.netflix.Netflix']));
			for (const falsch of [{ gross: ['1', '2', '3', '4'] }, { gross: ['a'], klein: ['a'] }, 'x', [], 7]) await expect(einrichtung_laden(JSON.stringify({ einstellungen: { apps: falsch } })), JSON.stringify(falsch)).rejects.toThrow(/[Aa]pps/);
		});
		it('nennt eine Datei sie beim Namen, merkt sich Hus ihre Kennung, und auch dann übersteht sie eine Umbenennung', async () => {
			const heisst = async (name: string, davor: string) => {
				delete s.apps[davor];
				s.apps[name] = vorgabe.ZDF;
				s.setzen(TV, 'playing', { source_list: Object.keys(s.apps) });
				await bis(() => bekannt(name)?.id === vorgabe.ZDF);
			};
			await einrichtung_laden(JSON.stringify({ einstellungen: { apps: { gross: ['ZDF', 'Unbekannt'] } } }));
			const { stand } = haus().apps;
			await apps_pruefen();
			expect(JSON.parse((await gespeichert())!)).toEqual(w([vorgabe.ZDF, 'Unbekannt']));
			// Geändert hat damit niemand etwas.
			expect(haus().apps.stand).toBe(stand);
			await heisst('ZDFneu', 'ZDF');
			// Nach einem Neustart kennt den alten Namen niemand mehr.
			apps_vergessen();
			await neu_bauen();
			await apps_pruefen();
			expect(regal(haus().apps, haus().geraete[TV].apps!)?.gross.map((a) => a.name)).toEqual(['ZDFneu']);
			await heisst('ZDF', 'ZDFneu');
		});
		it('ist sie in der Datenbank kaputt, stehen alle da, statt dass Hus stehen bleibt', async () => {
			await db.insert(einstellung).values({ schluessel: 'apps', wert: '{"gross":5}' });
			await neu_bauen();
			expect([haus().apps.wahl, haus().leitung]).toEqual([null, 'ja']);
		});
	});
});
