/**
 * Das Haus im Browser (lib/live.svelte.ts): die Leitung, wenn der Server neu startet oder
 * schweigt oder die App im Hintergrund ist, was ein verspätetes Neuladen anrichtet, in welcher
 * Reihenfolge Regler schicken, was dasteht, wenn nie eine Antwort kommt, und wann nach „Alle aus“
 * „Rückgängig“.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Haus } from '#lib/haus';
import { handgriffe } from '#lib/handgriffe';
import type { Live } from '#lib/live.svelte';
import { AUFTRAG_KOPF, zettel_lesen } from '#lib/reihenfolge';
import { ZEIT_KOPF } from '#lib/serveruhr';
import { zugaenge_ansagen } from '#lib/zugang_ansage.svelte';
import { im_browser, kit } from './browser';
import { g, h, r } from './hilfe';

const gesagt = vi.hoisted(() => [] as string[]);
vi.mock('#lib/ansage', () => ({ ansagen: (text: string) => gesagt.push(text) }));

const browser = im_browser();
let Klasse: typeof Live;
let unten: typeof import('#lib/hinweis.svelte');
beforeAll(async () => {
	Klasse = (await browser.laden<{ Live: typeof Live }>('/src/lib/live.svelte.ts')).Live;
	unten = await browser.laden('/src/lib/hinweis.svelte.ts');
	// Sonst lädt `live` es erst beim ersten Schloss, und darauf wartet eine angehaltene Uhr nicht.
	await browser.laden('/src/lib/passkey.ts');
});

/* ---------- Attrappen ---------- */

class Quelle {
	static alle: Quelle[] = [];
	static OPEN = 1;
	static CLOSED = 2;
	readyState = 1;
	onerror: (() => void) | null = null;
	#hoerer = new Map<string, (e: { data: string; lastEventId: string }) => void>();
	constructor(readonly adresse: string) {
		Quelle.alle.push(this);
	}
	addEventListener(art: string, f: (e: { data: string; lastEventId: string }) => void) {
		this.#hoerer.set(art, f);
	}
	close() {
		this.readyState = 2;
	}
	/** Der Server schickt etwas. `los`: wann es bei ihm losging. Ohne Angabe wie eine Fassung, die das noch nicht dazusagt. */
	schickt(art: 'haus' | 'aenderung' | 'puls' | 'uhr', daten: unknown = 1, los?: number) {
		if (this.readyState !== 2) this.#hoerer.get(art)?.({ data: JSON.stringify(daten), lastEventId: los ? String(los) : '' });
	}
	/** Der Browser gibt auf, wie nach dem 502 eines Proxys. */
	faellt_zu() {
		this.readyState = 2;
		this.onerror?.();
	}
}
const letzte = () => Quelle.alle.at(-1)!;

type Anfrage = { weg: string; koerper: Record<string, unknown>; kopf: Record<string, string>; antworten: (status: number, daten?: object | string, kopf?: Record<string, string>) => void; abreissen: () => void; halt?: AbortSignal };
/** Was dem Server über die Reihenfolge gesagt wird. */
const zettel = (a: Anfrage) => zettel_lesen(a.kopf[AUFTRAG_KOPF])!;
let anfragen: Anfrage[] = [];
let aufraeumen = () => {};
/** Alles, was auf Zusagen wartet, einmal drankommen lassen. */
const gleich = () => vi.advanceTimersByTimeAsync(0);

/** Zuletzt beendete es seine siebte Fahrt. */
const tor = (stand: 'zu' | 'offen') => g('cover.t', 'tor', { stand, lang: 'Garagentor', fahrten: { 'cover.t': 7 } });
const haus = (stand: 'zu' | 'offen', hell = 80): Haus => h([tor(stand), g('light.a', 'licht', { an: true, hell, dimmbar: true })]);
/** `uhr`: Die Leitung hat gleich gesagt, wie spät es beim Server ist. */
function starten(anfang = haus('zu'), uhr = true) {
	const live = new Klasse(anfang, Date.now());
	const stopp = live.starten();
	aufraeumen = stopp;
	if (uhr) letzte().schickt('uhr', Date.now());
	return { live, stopp };
}
/** Ein Tipp, dessen Klick schon so lange her ist. iOS hielt die App dazwischen an. */
function getippt_vor<T>(ms: number, tun: () => T): T {
	Object.assign(window, { event: { timeStamp: performance.now() - ms } });
	try {
		return tun();
	} finally {
		Object.assign(window, { event: undefined });
	}
}
const steht_da = () => unten.hinweis.aktuell?.text ?? null;

beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2026-12-23T18:00:00+01:00') });
	Quelle.alle = [];
	anfragen = [];
	kit.neu = 0;
	vi.stubGlobal('EventSource', Quelle);
	vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
	vi.stubGlobal('window', new EventTarget());
	vi.stubGlobal(
		'fetch',
		(weg: string, o: { body?: string; signal?: AbortSignal; headers?: Record<string, string> } = {}) =>
			new Promise((fertig, scheitert) => {
				o.signal?.addEventListener('abort', () => scheitert(new DOMException('abgebrochen', 'AbortError')));
				anfragen.push({ weg, koerper: JSON.parse(o.body ?? '{}'), kopf: o.headers ?? {}, antworten: (status, daten = {}, headers = {}) => fertig(new Response(typeof daten === 'string' ? daten : JSON.stringify(daten), { status, headers })), abreissen: () => scheitert(new TypeError('Load failed')), halt: o.signal });
			})
	);
});
afterEach(() => {
	aufraeumen();
	unten.hinweis_weg();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

/* ---------- Mehrere Lampen auf einmal ---------- */

describe('Eine Ecke', () => {
	const drei = () => h(['a', 'b', 'c'].map((x) => g(`light.${x}`, 'licht', { raum: 'eg', an: true, hell: 60, dimmbar: true, lang: `Lampe ${x}` })), [r('eg')]);
	const auftrag = (wert: number) => ({ id: 'ecke:eg/Sofa', was: 'hell', werte: { 'light.a': wert, 'light.b': wert } });
	const hell = (live: Live) => ['a', 'b', 'c'].map((x) => live.haus.geraete[`light.${x}`].hell);
	it('zeigt es sofort, schickt einen Auftrag für alle und reiht die nächsten Werte ein, von denen nur der jüngste zählt', async () => {
		const { live } = starten(drei());
		const erster = live.tun(auftrag(50));
		await gleich();
		expect([hell(live), anfragen.map((a) => a.koerper)]).toEqual([[50, 50, 60], [auftrag(50)]]);
		void live.tun(auftrag(40));
		void live.tun(auftrag(30));
		await gleich();
		expect([hell(live), anfragen.length], 'Es wartet, bis der davor beantwortet ist').toEqual([[30, 30, 60], 1]);
		anfragen[0].antworten(200, { ok: true });
		expect(await erster).toBe(true);
		await gleich();
		expect(anfragen.map((a) => (a.koerper.werte as Record<string, number>)['light.a'])).toEqual([50, 30]);
	});
	it('nimmt Hus es nicht an, steht wieder da, was vorher galt', async () => {
		const { live } = starten(drei());
		void live.tun(auftrag(20));
		await gleich();
		anfragen[0].antworten(400, { fehler: 'Diese Lampen kennt Hus nicht.' });
		await gleich();
		expect([hell(live), steht_da()]).toEqual([[60, 60, 60], 'Diese Lampen kennt Hus nicht.']);
	});
	it('reagiert eine davon nicht, steht da, welche', async () => {
		const { live } = starten(drei());
		letzte().schickt('haus', drei(), Date.now());
		void live.tun({ id: 'ecke:eg/Sofa', was: 'aus', ziele: ['light.a', 'light.b'] });
		await gleich();
		anfragen[0].antworten(200, { ok: true });
		await gleich();
		letzte().schickt('aenderung', { geraete: [{ ...drei().geraete['light.a'], an: false, hell: null }] }, Date.now());
		await vi.advanceTimersByTimeAsync(6100);
		expect(steht_da()).toBe('Lampe b hat nicht reagiert.');
	});
	it('fällt einer weg, ohne je hinauszugehen, steht an keiner Lampe mehr, was er wollte', async () => {
		const { live } = starten(drei());
		letzte().schickt('haus', drei(), Date.now());
		void live.tun(auftrag(50));
		await gleich();
		void live.tun({ id: 'ecke:eg/Sofa', was: 'hell', werte: { 'light.a': 0, 'light.b': 0, 'light.c': 0 } });
		void live.tun(auftrag(40));
		await gleich();
		expect(hell(live)).toEqual([40, 40, 60]);
		for (const nr of [0, 1]) {
			anfragen[nr].antworten(200, { ok: true });
			await gleich();
		}
		letzte().schickt('aenderung', { geraete: ['a', 'b'].map((x) => ({ ...drei().geraete[`light.${x}`], hell: 40 })) }, Date.now());
		await vi.advanceTimersByTimeAsync(6100);
		expect([anfragen.length, steht_da()], 'An die dritte ging nichts, also hat sie auch nicht „nicht reagiert“').toEqual([2, null]);
	});
});

describe('Helligkeit und Farbe kurz nacheinander', () => {
	const bunt = (id: string) => g(`light.${id}`, 'licht', { raum: 'eg', an: true, hell: 60, dimmbar: true, farbig: true, weiss: [2000, 6500], kelvin: 2700 });
	const zwei = () => h([bunt('a'), bunt('b')], [r('eg')]);
	const beide = ['light.a', 'light.b'];
	const hell = (w: number) => ({ id: 'regler:eg/Zwei', was: 'hell', werte: Object.fromEntries(beide.map((x) => [x, w])) });
	const farbe = (wert: number) => ({ id: 'regler:eg/Zwei', was: 'farbe', wert, ziele: beide });
	const hinaus = () => anfragen.map((a) => [a.koerper.was, (a.koerper.werte as Record<string, number>)?.['light.a'] ?? a.koerper.wert]);
	const alle_beantworten = async () => {
		for (let i = 0; i < 4; i++) {
			for (const a of anfragen) a.antworten(200, { ok: true });
			await gleich();
		}
	};
	it('kommt beides an, von jedem das jüngste und in der Reihenfolge der Tipps', async () => {
		const { live } = starten(zwei());
		for (const a of [hell(50), hell(40), farbe(100), hell(30), farbe(275)]) {
			void live.tun(a);
			await gleich();
		}
		await alle_beantworten();
		expect(hinaus()).toEqual([['hell', 50], ['hell', 30], ['farbe', 275]]);
	});
	it('„aus“ wartet nicht auf eine Farbe, und die macht danach nichts wieder an', async () => {
		const { live } = starten(zwei());
		for (const a of [hell(50), farbe(275), { id: 'regler:eg/Zwei', was: 'aus', ziele: beide }]) {
			void live.tun(a);
			await gleich();
		}
		expect(live.haus.geraete['light.a'].an).toBe(false);
		await alle_beantworten();
		expect(hinaus()).toEqual([['hell', 50], ['aus', undefined]]);
	});
	it('steht beides da, bis die Lampe beides meldet', async () => {
		const { live } = starten(zwei());
		letzte().schickt('haus', zwei(), Date.now());
		const da = () => (({ farbe, hell, kelvin }) => ({ farbe, hell, kelvin }))(live.haus.geraete['light.a']);
		void live.tun(farbe(275));
		void live.tun(hell(30));
		await gleich();
		expect(da()).toEqual({ farbe: [275, 100], hell: 30, kelvin: undefined });
		letzte().schickt('aenderung', { geraete: beide.map((x) => ({ ...zwei().geraete[x], kelvin: undefined, farbe: [276, 99] })) }, Date.now());
		expect(da(), 'Die Farbe ist da, die Helligkeit noch nicht').toMatchObject({ hell: 30 });
		letzte().schickt('aenderung', { geraete: beide.map((x) => ({ ...zwei().geraete[x], kelvin: undefined, farbe: [276, 99], hell: 31 })) }, Date.now());
		expect(da(), 'Ab jetzt gilt, was sie meldet').toEqual({ farbe: [276, 99], hell: 31, kelvin: undefined });
	});
});

/* ---------- Leitung ---------- */

it('ging der Server auf eine ältere Fassung zurück, bricht eine offene Seite nicht an dem, was sie noch nicht kennt', () => {
	const { live } = starten();
	const { apps: _, ...alt } = haus('zu');
	// Neu geladen, oder über die Leitung.
	for (const kommt of [() => live.ersetzen(alt as Haus), () => letzte().schickt('haus', alt)]) {
		kommt();
		expect([live.haus.apps, live.haus.leitung]).toEqual([{ bekannt: [], wahl: null, stand: 0 }, 'ja']);
	}
});
it('welche Apps gewählt sind, weiß sie aus der Antwort, und die Leitung bringt nicht zurück, was davor galt', () => {
	const { live } = starten();
	const wahl = (stand: number) => ({ wahl: { gross: [`Stand ${stand}`], klein: [] }, stand });
	const apps = (stand: number, name = 'Eins'): Haus['apps'] => ({ bekannt: [{ id: 'eins', name }], ...wahl(stand) });
	letzte().schickt('haus', { ...haus('zu'), apps: apps(5) });
	live.apps_gesichert(wahl(7));
	expect(live.haus.apps).toEqual(apps(7));
	// Alles andere daran ist neu: der Name einer App, das Tor.
	letzte().schickt('aenderung', { apps: apps(6, 'Neu') });
	expect(live.haus.apps).toEqual(apps(7, 'Neu'));
	letzte().schickt('haus', { ...haus('offen'), apps: apps(6) });
	expect([live.haus.apps, live.haus.geraete['cover.t'].stand]).toEqual([apps(7), 'offen']);
	letzte().schickt('aenderung', { apps: apps(8) });
	expect(live.haus.apps).toEqual(apps(8));
	// War die Leitung schneller als die Antwort, gilt sie.
	for (const stand of [7, 8]) live.apps_gesichert(wahl(stand));
	expect(live.haus.apps).toEqual(apps(8));
	// Hat sie einmal aufgeholt, gilt immer, was sie sagt, auch nach einem Server mit falscher Uhr oder einer älteren Fassung.
	letzte().schickt('haus', { ...haus('zu'), apps: apps(3) });
	expect(live.haus.apps).toEqual(apps(3));
	const { apps: _, ...alt } = haus('zu');
	live.apps_gesichert(wahl(4));
	letzte().schickt('haus', alt);
	expect(live.haus.apps.wahl).toBeNull();
});

describe('Startet Hus hinter einem Proxy neu,', () => {
	it('lädt die Seite nichts neu und verbindet sich, sobald es wieder da ist', async () => {
		const { live } = starten();
		letzte().schickt('haus', haus('zu'));
		letzte().faellt_zu();
		await vi.advanceTimersByTimeAsync(3000);
		expect(anfragen.map((a) => a.weg)).toEqual(['/live']);
		anfragen[0].antworten(502);
		await gleich();
		letzte().faellt_zu();
		await vi.advanceTimersByTimeAsync(3000);
		expect(live.steht).toBe(false);
		anfragen[1].antworten(200);
		await gleich();
		letzte().schickt('haus', haus('offen'));
		expect([live.steht, live.haus.geraete['cover.t'].stand, kit.neu]).toEqual([true, 'offen', 0]);
	});
	it('ist aber die Sitzung vorbei, geht es zur Anmeldung', async () => {
		starten();
		letzte().faellt_zu();
		await vi.advanceTimersByTimeAsync(3000);
		anfragen[0].antworten(401);
		await gleich();
		expect(kit.neu).toBe(1);
	});
});

describe('Schweigt der Server, ohne aufzulegen,', () => {
	it('sagt Hus nach einer Minute, dass der Stand alt sein kann', async () => {
		const { live } = starten();
		letzte().schickt('haus', haus('zu'));
		await vi.advanceTimersByTimeAsync(45_000);
		expect(live.steht).toBe(true);
		await vi.advanceTimersByTimeAsync(20_000);
		expect(live.steht).toBe(false);
	});
	it('solange er sich meldet, steht nichts da', async () => {
		const { live } = starten();
		letzte().schickt('haus', haus('zu'));
		for (let i = 0; i < 30; i++) {
			await vi.advanceTimersByTimeAsync(20_000);
			letzte().schickt('puls');
		}
		expect([live.steht, Quelle.alle.length]).toEqual([true, 1]);
	});
});

it('nach dem Abmelden fragt niemand weiter, und wer sich wieder anmeldet, hört wieder mit', async () => {
	const { live, stopp } = starten();
	letzte().schickt('haus', haus('zu'));
	letzte().faellt_zu();
	stopp();
	await vi.advanceTimersByTimeAsync(120_000);
	expect([anfragen.length, Quelle.alle.length]).toEqual([0, 1]);
	aufraeumen = live.starten();
	letzte().schickt('haus', haus('offen'));
	expect(live.haus.geraete['cover.t'].stand).toBe('offen');
	letzte().faellt_zu();
	await vi.advanceTimersByTimeAsync(5000);
	expect(live.steht).toBe(false);
});

it('hängt auch die Nachfrage, verbindet sich Hus nach einer halben Minute von selbst', async () => {
	starten();
	letzte().faellt_zu();
	await vi.advanceTimersByTimeAsync(3000);
	expect([anfragen.map((a) => a.weg), Quelle.alle.length]).toEqual([['/live'], 1]);
	await vi.advanceTimersByTimeAsync(25_000);
	expect([anfragen[0].halt?.aborted, Quelle.alle.length]).toEqual([true, 2]);
});

describe('Im Hintergrund', () => {
	const sicht = (visibilityState: 'visible' | 'hidden') => {
		Object.assign(document, { visibilityState });
		document.dispatchEvent(new Event('visibilitychange'));
	};
	const offen = () => Quelle.alle.filter((q) => q.readyState !== Quelle.CLOSED).length;
	const lampe = (an: boolean) => h([tor('zu'), g('light.a', 'licht', { an, hell: an ? 80 : null, dimmbar: true, lang: 'Deckenlicht' })]);

	it('ruht nach drei Sekunden alles: keine Leitung, keine Uhr, auch nicht, wenn das Netz wiederkommt', async () => {
		starten();
		letzte().schickt('haus', haus('zu'));
		sicht('hidden');
		await vi.advanceTimersByTimeAsync(2900);
		expect(offen()).toBe(1);
		await vi.advanceTimersByTimeAsync(200);
		expect([offen(), vi.getTimerCount()]).toEqual([0, 0]);
		window.dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(600_000);
		expect([offen(), Quelle.alle.length, anfragen.length]).toEqual([0, 1, 0]);
	});
	it('fragt auch niemand nach, wenn die Leitung kurz davor abriss', async () => {
		starten();
		letzte().schickt('haus', haus('zu'));
		letzte().faellt_zu();
		sicht('hidden');
		await vi.advanceTimersByTimeAsync(60_000);
		expect([Quelle.alle.length, vi.getTimerCount()]).toEqual([1, 0]);
	});
	it('gilt beim Wiederkommen sofort die richtige Zeit, und das Haus kommt über eine neue Leitung', async () => {
		const { live } = starten();
		letzte().schickt('haus', haus('zu'));
		sicht('hidden');
		await vi.advanceTimersByTimeAsync(600_000);
		sicht('visible');
		expect([live.jetzt.getTime(), offen(), Quelle.alle.length, live.steht]).toEqual([Date.now(), 1, 2, true]);
		letzte().schickt('haus', haus('offen'));
		expect(live.haus.geraete['cover.t'].stand).toBe('offen');
		// Und die Uhr läuft wieder.
		await vi.advanceTimersByTimeAsync(10_000);
		expect(live.jetzt.getTime()).toBe(Date.now());
	});
	it('kommt sie nicht zustande, steht nach vier Sekunden da, dass der Stand alt sein kann', async () => {
		const { live } = starten();
		letzte().schickt('haus', haus('zu'));
		sicht('hidden');
		await vi.advanceTimersByTimeAsync(600_000);
		sicht('visible');
		await vi.advanceTimersByTimeAsync(3900);
		expect(live.steht).toBe(true);
		await vi.advanceTimersByTimeAsync(200);
		expect(live.steht).toBe(false);
	});
	it('bleibt sie nach einem kurzen Blick in die Mitteilungen dieselbe, aber nur, wenn sie noch steht', async () => {
		starten();
		letzte().schickt('haus', haus('zu'));
		sicht('hidden');
		await vi.advanceTimersByTimeAsync(1000);
		sicht('visible');
		await vi.advanceTimersByTimeAsync(5000);
		expect([offen(), Quelle.alle.length]).toEqual([1, 1]);
		sicht('hidden');
		letzte().readyState = Quelle.CLOSED;
		await vi.advanceTimersByTimeAsync(1000);
		sicht('visible');
		expect([offen(), Quelle.alle.length]).toEqual([1, 2]);
	});
	it('hielt iOS die App an, ehe die drei Sekunden um waren, verrät es die Uhr', async () => {
		starten();
		letzte().schickt('haus', haus('zu'));
		sicht('hidden');
		vi.setSystemTime(Date.now() + 600_000);
		sicht('visible');
		expect([offen(), Quelle.alle.length]).toEqual([1, 2]);
	});
	it('getippt und gleich weggesteckt: Beim Wiederkommen urteilt Hus erst, wenn es das Haus gesehen hat', async () => {
		const { live } = starten(lampe(true));
		letzte().schickt('haus', lampe(true));
		void live.tun({ id: 'light.a', was: 'aus' });
		await gleich();
		anfragen[0].antworten(200, { ok: true });
		sicht('hidden');
		await vi.advanceTimersByTimeAsync(600_000);
		expect(steht_da()).toBeNull();
		sicht('visible');
		await vi.advanceTimersByTimeAsync(300);
		expect(steht_da()).toBeNull();
		// Ging die Lampe inzwischen aus, ist alles gut.
		letzte().schickt('haus', lampe(false));
		await vi.advanceTimersByTimeAsync(20_000);
		expect([steht_da(), live.haus.geraete['light.a'].an]).toEqual([null, false]);
		// Blieb sie an, steht es da.
		letzte().schickt('haus', lampe(true));
		void live.tun({ id: 'light.a', was: 'aus' });
		await gleich();
		anfragen[1].antworten(200, { ok: true });
		sicht('hidden');
		await vi.advanceTimersByTimeAsync(600_000);
		sicht('visible');
		letzte().schickt('haus', lampe(true));
		await vi.advanceTimersByTimeAsync(4100);
		expect([steht_da(), live.haus.geraete['light.a'].an]).toEqual(['Deckenlicht hat nicht reagiert.', true]);
	});
	it('ist bis zum ersten ganzen Haus nichts sicher, auch nicht, dass eine Lampe nicht reagiert hat', async () => {
		const { live } = starten(lampe(true));
		letzte().schickt('haus', lampe(true));
		void live.tun({ id: 'light.a', was: 'aus' });
		await gleich();
		anfragen[0].antworten(200, { ok: true });
		sicht('hidden');
		await vi.advanceTimersByTimeAsync(6500);
		sicht('visible');
		expect(live.sicher).toBe(false);
		// Die Leitung kommt erst nach fünf Sekunden zustande.
		await vi.advanceTimersByTimeAsync(5000);
		letzte().schickt('puls', Date.now());
		expect([live.sicher, steht_da()]).toEqual([false, null]);
		letzte().schickt('haus', lampe(true));
		expect([live.sicher, steht_da()]).toEqual([true, 'Deckenlicht hat nicht reagiert.']);
	});
	it('auch nicht, wenn jemand in diesem Augenblick schon etwas anderes tippt', async () => {
		const zwei = (an: boolean) => h([g('light.a', 'licht', { an, lang: 'Deckenlicht' }), g('light.b', 'licht', { an: true, lang: 'Stehlampe' })]);
		const { live } = starten(zwei(true));
		letzte().schickt('haus', zwei(true));
		void live.tun({ id: 'light.a', was: 'aus' });
		await gleich();
		sicht('hidden');
		await vi.advanceTimersByTimeAsync(6500);
		sicht('visible');
		await vi.advanceTimersByTimeAsync(1);
		void live.tun({ id: 'light.b', was: 'aus' });
		await gleich();
		expect(steht_da()).toBeNull();
		letzte().schickt('haus', zwei(false));
		expect([steht_da(), live.haus.geraete['light.b'].an]).toEqual([null, false]);
	});
	it('reagiert sie danach doch noch, geht die Meldung weg', async () => {
		const { live } = starten(lampe(true));
		letzte().schickt('haus', lampe(true));
		void live.tun({ id: 'light.a', was: 'aus' });
		await vi.advanceTimersByTimeAsync(6100);
		expect(steht_da()).toBe('Deckenlicht hat nicht reagiert.');
		letzte().schickt('aenderung', { geraete: [g('light.a', 'licht', { an: false, dimmbar: true, lang: 'Deckenlicht' })] });
		expect(steht_da()).toBeNull();
	});
	it('nach einem kurzen Blick woandershin gilt die alte Frist weiter', async () => {
		const { live } = starten(lampe(true));
		letzte().schickt('haus', lampe(true));
		void live.tun({ id: 'light.a', was: 'aus' });
		await vi.advanceTimersByTimeAsync(4000);
		sicht('hidden');
		await vi.advanceTimersByTimeAsync(2500);
		expect(steht_da()).toBeNull();
		sicht('visible');
		expect(steht_da()).toBe('Deckenlicht hat nicht reagiert.');
	});
});

describe('Neu geladen', () => {
	it('überschreibt ein verspäteter Stand nicht, was die Leitung inzwischen brachte', () => {
		const { live } = starten();
		letzte().schickt('haus', haus('zu'));
		const gefragt = haus('zu');
		letzte().schickt('aenderung', { geraete: [tor('offen')] });
		live.ersetzen(gefragt);
		expect(live.haus.geraete['cover.t'].stand).toBe('offen');
		// Dafür schickt die Leitung alles noch einmal, falls doch sie es ist, die nichts mehr weiß.
		expect(Quelle.alle).toHaveLength(2);
		letzte().schickt('haus', haus('zu'));
		expect(live.haus.geraete['cover.t'].stand).toBe('zu');
	});
	it('gilt er, solange die Leitung noch nichts gesagt hat', () => {
		const { live } = starten();
		const neu = haus('offen');
		live.ersetzen(neu);
		expect([live.haus.geraete['cover.t'].stand, Quelle.alle.length]).toEqual(['offen', 1]);
		// Das kommt auch beim ersten Laden jeder Seite. Eine Kopie davon hieße, alles noch einmal zu rechnen.
		expect(live.haus).toBe(neu);
	});
});

/* ---------- Schalten ---------- */

it('zeigt sofort, was man schaltet, aber als bestätigt gilt es erst, wenn Home Assistant es sagt', async () => {
	const { live } = starten();
	const lampe = () => [live.haus.geraete['light.a'].an, live.bestaetigt.geraete['light.a'].an];
	letzte().schickt('haus', haus('zu'));
	void live.tun({ id: 'light.a', was: 'aus' });
	await gleich();
	expect(lampe()).toEqual([false, true]);
	letzte().schickt('aenderung', { geraete: [g('light.a', 'licht', { an: false, dimmbar: true })] });
	expect(lampe()).toEqual([false, false]);
});

describe('Beim Dimmen', () => {
	const werte = () => anfragen.map((a) => a.koerper.wert ?? a.koerper.was);
	it('hängt der erste Wert im Netz, überholt ihn keiner: Es wartet nur der letzte', async () => {
		const { live } = starten();
		for (const wert of [70, 50, 30, 20]) void live.tun({ id: 'light.a', was: 'hell', wert });
		await gleich();
		expect(werte()).toEqual([70]);
		expect(live.haus.geraete['light.a'].hell).toBe(20);
		anfragen[0].antworten(200, { ok: true });
		await gleich();
		expect(werte()).toEqual([70, 20]);
		anfragen[1].antworten(200, { ok: true });
		await gleich();
		void live.tun({ id: 'light.a', was: 'aus' });
		await gleich();
		expect(werte()).toEqual([70, 20, 'aus']);
	});
	it('gilt „aus“ auch dann, wenn davor noch ein Wert wartet', async () => {
		const { live } = starten();
		for (const a of [{ was: 'hell', wert: 70 }, { was: 'hell', wert: 50 }, { was: 'aus' }]) void live.tun({ id: 'light.a', ...a });
		await gleich();
		anfragen[0].antworten(200, { ok: true });
		await gleich();
		expect(werte()).toEqual([70, 'aus']);
	});
	it('scheitert einer, geht der nächste trotzdem hinaus, und seine Anzeige bleibt', async () => {
		const { live } = starten();
		void live.tun({ id: 'light.a', was: 'hell', wert: 70 });
		void live.tun({ id: 'light.a', was: 'hell', wert: 20 });
		await gleich();
		anfragen[0].antworten(502, { fehler: 'ging nicht' });
		await gleich();
		expect([werte(), live.haus.geraete['light.a'].hell]).toEqual([[70, 20], 20]);
		anfragen[1].antworten(502, { fehler: 'ging nicht' });
		await gleich();
		expect(live.haus.geraete['light.a'].hell).toBe(80);
	});
	it('hängt der davor, wartet der nächste höchstens zwei Sekunden: Überholt er ihn, lässt der Server den alten liegen', async () => {
		const { live } = starten();
		void live.tun({ id: 'light.a', was: 'hell', wert: 70 });
		void live.tun({ id: 'light.a', was: 'hell', wert: 20 });
		await vi.advanceTimersByTimeAsync(1900);
		expect(werte()).toEqual([70]);
		await vi.advanceTimersByTimeAsync(200);
		expect(werte()).toEqual([70, 20]);
		expect(anfragen.map((a) => zettel(a).nr)).toEqual([1, 2]);
		// Und ist er am Gerät zu sehen, muss auf die Antwort niemand warten.
		letzte().schickt('aenderung', { geraete: [g('light.a', 'licht', { an: true, hell: 20, dimmbar: true })] });
		void live.tun({ id: 'light.a', was: 'aus' });
		await gleich();
		expect(werte()).toEqual([70, 20, 'aus']);
	});
	it('„Stopp“ am Tor wartet auf nichts', async () => {
		const { live } = starten(haus('offen'));
		void live.tun({ id: 'cover.t', was: 'zu' });
		void live.tun({ id: 'cover.t', was: 'stopp' });
		await gleich();
		expect(werte()).toEqual(['zu', 'stopp']);
	});
});

/* ---------- Reihenfolge ---------- */

describe('Jeder Tipp trägt einen Zettel für den Server,', () => {
	const ZEIT = new Date('2026-12-23T18:00:00+01:00').getTime();
	it('mit seiner Nummer in der Reihenfolge des Tippens und immer derselben Seite', async () => {
		const { live } = starten(haus('offen'));
		for (const a of [{ id: 'cover.t', was: 'zu' }, { id: 'cover.t', was: 'stopp' }, { id: 'light.a', was: 'aus' }]) void live.tun(a);
		void live.ablauf('nacht');
		await gleich();
		const l = anfragen.map((a) => [a.koerper.was ?? a.koerper.ablauf, zettel(a).nr]);
		expect(l.sort((a, b) => Number(a[1]) - Number(b[1]))).toEqual([['zu', 1], ['stopp', 2], ['aus', 3], ['nacht', 4]]);
		expect(new Set(anfragen.map((a) => zettel(a).seite)).size).toBe(1);
		aufraeumen();
		const { live: andere } = starten(haus('offen'));
		void andere.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		expect(zettel(anfragen.at(-1)!)).toMatchObject({ nr: 1 });
		expect(zettel(anfragen.at(-1)!).seite).not.toBe(zettel(anfragen[0]).seite);
	});
	it('und gilt fünf Sekunden nach der Uhr des Servers. Wie die des Geräts geht und ob sie springt, ist egal', async () => {
		const { live } = starten(haus('offen'), false);
		letzte().schickt('uhr', ZEIT - 3_600_000);
		await vi.advanceTimersByTimeAsync(700);
		void live.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		expect(zettel(anfragen[0]).bis).toBe(ZEIT - 3_600_000 + 700 + 5000);
		// Jemand stellt sie um eine Minute vor.
		vi.setSystemTime(ZEIT + 60_700);
		void live.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		expect(zettel(anfragen[1]).bis).toBe(ZEIT - 3_600_000 + 700 + 5000);
	});
	it('kommt er zu spät an, steht das da. Hat ihn die Seite selbst überholt, nicht', async () => {
		const { live } = starten(haus('offen'));
		void live.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		anfragen[0].antworten(409, { fehler: 'Garagentor: Der Tipp kam zu spät an.', verfallen: 'zu_alt' });
		await gleich();
		expect([unten.hinweis.aktuell?.text, live.haus.geraete['cover.t'].faehrt]).toEqual(['Garagentor: Der Tipp kam zu spät an.', undefined]);
		unten.hinweis_weg();
		for (const stopp_zuerst of [true, false]) {
			void live.tun({ id: 'cover.t', was: 'zu' });
			void live.tun({ id: 'cover.t', was: 'stopp' });
			await gleich();
			const [zu, stopp] = anfragen.slice(-2);
			const antworten = () => (stopp.antworten(200, { ok: true }), gleich());
			if (stopp_zuerst) await antworten();
			// „Schließen“ hängt noch, aber darauf wartet niemand mehr.
			expect(live.unterwegs.has('cover.t')).toBe(!stopp_zuerst);
			zu.antworten(409, { fehler: 'Inzwischen gilt etwas Neueres.', verfallen: 'ueberholt' });
			await gleich();
			expect(unten.hinweis.aktuell).toBeNull();
			// Auf „Stopp“ schon.
			expect(live.unterwegs.has('cover.t')).toBe(!stopp_zuerst);
			await antworten();
			expect(live.unterwegs.has('cover.t')).toBe(false);
		}
	});
});

it('Bei der Heizung gibt der bestätigte Wert die Reihe frei, auch wenn die Antwort noch hängt', async () => {
	const bad = (soll: number) => g('climate.b', 'klima', { soll, schritt: 0.5, an: true, lang: 'Heizung Bad' });
	const { live } = starten(h([bad(23)]));
	letzte().schickt('haus', h([bad(23)]));
	void live.tun({ id: 'climate.b', was: 'soll', wert: 23.5 });
	await vi.advanceTimersByTimeAsync(300);
	letzte().schickt('aenderung', { geraete: [bad(23.5)] });
	void live.tun({ id: 'climate.b', was: 'soll', wert: 24 });
	await gleich();
	expect(anfragen.map((a) => a.koerper.wert)).toEqual([23.5, 24]);
	expect(live.haus.geraete['climate.b'].soll).toBe(24);
	// Die späte erste Antwort ändert daran nichts.
	anfragen[0].antworten(200, { ok: true });
	await gleich();
	expect(live.haus.geraete['climate.b'].soll).toBe(24);
});

it('„An“ gleich nach „Alle aus“: Was noch brennt, steht wieder als hell da, und niemand behauptet danach, es habe nicht reagiert', async () => {
	const licht = (id: string, an: boolean) => g(id, 'licht', { raum: 'kueche', an, hell: an ? 80 : null, dimmbar: true, lang: id });
	const kueche = h([licht('light.a', true), licht('light.b', true), licht('light.c', false)], [r('kueche', { name: 'Küche' })]);
	const { live } = starten(kueche);
	letzte().schickt('haus', kueche);
	const an = () => ['light.a', 'light.b', 'light.c'].map((id) => live.haus.geraete[id].an);
	void live.tun({ id: 'raum:kueche', was: 'licht_aus' });
	expect(an()).toEqual([false, false, false]);
	await vi.advanceTimersByTimeAsync(220);
	void live.tun({ id: 'raum:kueche', was: 'licht_an' });
	expect(an()).toEqual([true, true, false]);
	await gleich();
	anfragen[1].antworten(200, { ok: true });
	anfragen[0].antworten(409, { fehler: 'Inzwischen gilt etwas Neueres.', verfallen: 'ueberholt' });
	await vi.advanceTimersByTimeAsync(10_000);
	expect([an(), unten.hinweis.aktuell]).toEqual([[true, true, false], null]);
});

/* ---------- Nie eine Antwort ---------- */

describe('Antwortet Hus auf einen Tipp nie,', () => {
	const AUS = 'raum:wohnen';
	const KEINE = 'Hus antwortet nicht. Ob es ankam, ist noch unklar.';
	const lampe = (id: string, an = true) => g(id, 'licht', { raum: 'wohnen', an, hell: an ? 80 : null, dimmbar: true, lang: id });
	const laden = g('cover.l', 'rollladen', { raum: 'wohnen', pos: 100, lang: 'Rollladen' });
	const wohnzimmer = (an = true) => h([lampe('light.a', an), lampe('light.b', an), laden, g('lock.s', 'schloss', { zu: true, freigabe: true, lang: 'Haustür' })], [r('wohnen', { name: 'Wohnzimmer' })]);
	const los = (an = true) => {
		const { live } = starten(wohnzimmer(an));
		letzte().schickt('haus', wohnzimmer(an));
		return live;
	};
	const meldet = (...l: Haus['geraete'][string][]) => letzte().schickt('aenderung', { geraete: l });

	it('pulsiert der Knopf bis zur Frist, dann steht es da, das Haus wird neu gelesen und nichts noch einmal geschickt', async () => {
		const live = los(false);
		const gut = live.tun({ id: AUS, was: 'licht_an' });
		await vi.advanceTimersByTimeAsync(24_900);
		expect([live.wartet(AUS), steht_da()]).toEqual([true, null]);
		await vi.advanceTimersByTimeAsync(200);
		expect([live.wartet(AUS), steht_da(), await gut]).toEqual([false, KEINE, false]);
		expect([anfragen.length, Quelle.alle.length]).toEqual([1, 2]);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(anfragen).toHaveLength(1);
	});
	it('hört das Pulsieren auf, sobald „hat nicht reagiert“ dasteht. Danach sagt Hus es nicht noch einmal', async () => {
		const live = los();
		void live.tun({ id: AUS, was: 'licht_aus' });
		await vi.advanceTimersByTimeAsync(5900);
		expect([live.wartet(AUS), live.haus.geraete['light.a'].an]).toEqual([true, false]);
		await vi.advanceTimersByTimeAsync(200);
		expect([live.wartet(AUS), live.unterwegs.has(AUS), live.haus.geraete['light.a'].an]).toEqual([false, true, true]);
		expect(steht_da()).toBe('light.a und 1 mehr haben nicht reagiert.');
		await vi.advanceTimersByTimeAsync(19_000);
		expect([live.unterwegs.has(AUS), steht_da(), Quelle.alle.length]).toEqual([false, null, 2]);
	});
	it('ist aber erst eine von zwei Lampen aus, pulsiert er weiter', async () => {
		const live = los();
		void live.tun({ id: AUS, was: 'licht_aus' });
		await gleich();
		meldet(lampe('light.a', false));
		expect(live.wartet(AUS)).toBe(true);
		meldet(lampe('light.b', false));
		expect(live.wartet(AUS)).toBe(false);
	});
	it('das Licht ging aber aus: Dann behauptet Hus nicht, es sei unklar', async () => {
		const live = los();
		void live.tun({ id: AUS, was: 'licht_aus' });
		await gleich();
		meldet(lampe('light.a', false), lampe('light.b', false));
		await vi.advanceTimersByTimeAsync(25_100);
		expect([live.unterwegs.size, steht_da()]).toEqual([0, null]);
	});
	it('und auch nicht, wenn der Rollladen schon fährt', async () => {
		const live = los();
		void live.tun({ id: 'cover.l', was: 'pos', wert: 0 });
		await gleich();
		meldet({ ...laden, faehrt: 'zu', pos: 90 });
		await vi.advanceTimersByTimeAsync(20_000);
		letzte().schickt('puls');
		await vi.advanceTimersByTimeAsync(5100);
		expect([live.unterwegs.size, steht_da()]).toEqual([0, null]);
	});
	it('ein zweiter Tipp auf denselben Raum pulsiert wieder', async () => {
		const live = los();
		void live.tun({ id: AUS, was: 'licht_aus' });
		await vi.advanceTimersByTimeAsync(6100);
		expect(live.wartet(AUS)).toBe(false);
		void live.tun({ id: AUS, was: 'licht_aus' });
		expect(live.wartet(AUS)).toBe(true);
	});
	it('wer es noch einmal versucht, liest nicht weiter „hat nicht reagiert“. Ein Tipp auf etwas anderes ändert daran nichts', async () => {
		const live = los();
		void live.tun({ id: 'light.a', was: 'aus' });
		await vi.advanceTimersByTimeAsync(6100);
		void live.tun({ id: 'light.b', was: 'aus' });
		expect(steht_da()).toBe('light.a hat nicht reagiert.');
		void live.tun({ id: 'light.a', was: 'aus' });
		expect(steht_da()).toBeNull();
	});
	it('sperrt das die Lampe nicht: Ein neuer Tipp geht gleich hinaus', async () => {
		const live = los();
		void live.tun({ id: 'light.a', was: 'hell', wert: 70 });
		await vi.advanceTimersByTimeAsync(7000);
		void live.tun({ id: 'light.a', was: 'aus' });
		await gleich();
		expect(anfragen.map((a) => a.koerper.wert ?? a.koerper.was)).toEqual([70, 'aus']);
		expect([steht_da(), live.haus.geraete['light.a'].an]).toEqual([null, false]);
		// Läuft die Frist des ersten ab, ist das keine Meldung mehr wert: Er ist überholt.
		letzte().schickt('aenderung', { geraete: [lampe('light.a', false)] });
		anfragen[1].antworten(200, { ok: true });
		await vi.advanceTimersByTimeAsync(20_000);
		expect([steht_da(), live.unterwegs.size, Quelle.alle.length]).toEqual([null, 0, 1]);
	});
	it('zählt die Zeit für Face ID nicht mit: Jeder der beiden Aufrufe hat seine eigene Frist', async () => {
		let zustimmen = () => {};
		const b = new Uint8Array([1]).buffer;
		vi.stubGlobal('PublicKeyCredential', class {});
		vi.stubGlobal('navigator', { credentials: { get: () => new Promise((ja) => (zustimmen = () => ja({ id: 'x', rawId: b, type: 'public-key', response: { authenticatorData: b, clientDataJSON: b, signature: b }, getClientExtensionResults: () => ({}) }))) } });
		const live = los();
		letzte().schickt('uhr', Date.now());
		const gut = live.tun({ id: 'lock.s', was: 'auf' });
		await vi.advanceTimersByTimeAsync(20_000);
		anfragen[0].antworten(200, { freigabe: { challenge: 'AQ', rpId: 'hus.test' } });
		for (let i = 0; i < 5; i++) {
			await vi.advanceTimersByTimeAsync(10_000);
			letzte().schickt('puls', Date.now());
		}
		expect([live.wartet('lock.s'), steht_da(), anfragen.length]).toEqual([true, null, 1]);
		const um = Date.now();
		zustimmen();
		await vi.advanceTimersByTimeAsync(19_000);
		expect([anfragen.length, anfragen[1].koerper.was, anfragen[1].halt?.aborted]).toEqual([2, 'auf', false]);
		// Es ist derselbe Tipp, aber er gilt ab der Zustimmung.
		expect(anfragen.map((a) => zettel(a).nr)).toEqual([1, 1]);
		expect(zettel(anfragen[1]).bis).toBe(um + 5000);
		anfragen[1].antworten(200, { ok: true });
		expect(await gut).toBe(true);
		expect(steht_da()).toBeNull();
	});
});

/* ---------- Rückgängig ---------- */

describe('Nach „Alle aus“', () => {
	const lampe = (id: string, raum: string, hell: number | null, werte: Partial<Haus['geraete'][string]> = {}) => g(id, 'licht', { raum, an: true, hell, dimmbar: hell !== null, lang: id, ...werte });
	const AN = [lampe('light.a', 'wohnen', 80), lampe('light.b', 'wohnen', null), lampe('light.c', 'flur', 40)];
	const dunkel = (id: string) => ({ ...AN.find((x) => x.id === id)!, an: false, hell: null });
	const meldet = (...l: Haus['geraete'][string][]) => letzte().schickt('aenderung', { geraete: l });
	const zurueck = (...ids: string[]) => ({ ok: true, zurueck: { nr: 7, lampen: Object.fromEntries(AN.filter((x) => ids.includes(x.id)).map((x) => [x.id, x.hell])) } });
	const da = () => unten.hinweis.aktuell && [unten.hinweis.aktuell.text, !!unten.hinweis.aktuell.rueckgaengig];
	/** Der Tipp auf „Rückgängig“, wie in components/Hinweis.svelte. */
	const tippen = () => {
		const { rueckgaengig } = unten.hinweis.aktuell!;
		unten.hinweis_weg();
		void rueckgaengig!();
	};
	const haus_mit_licht = () => {
		const da = h(AN, [r('wohnen', { name: 'Wohnzimmer' }), r('flur', { name: 'Flur' })]);
		const { live } = starten(da);
		letzte().schickt('haus', da);
		return live;
	};
	/** Alles aus, angenommen und von Home Assistant bestätigt. */
	async function alles_aus(id = 'haus', ...ids: string[]) {
		const live = haus_mit_licht();
		const lampen = ids.length ? ids : AN.map((x) => x.id);
		void live.tun({ id, was: 'licht_aus' });
		await gleich();
		anfragen[0].antworten(200, zurueck(...lampen));
		await gleich();
		meldet(...lampen.map(dunkel));
		return live;
	}
	const brennt = (live: Live) => AN.map(({ id }) => (live.haus.geraete[id].an ? (live.haus.geraete[id].hell ?? 'an') : 'aus'));

	it('steht „Rückgängig“ erst da, wenn Home Assistant es angenommen hat, und dann zehn Sekunden', async () => {
		const live = haus_mit_licht();
		void live.tun({ id: 'haus', was: 'licht_aus' });
		await vi.advanceTimersByTimeAsync(800);
		expect(da()).toBeNull();
		anfragen[0].antworten(200, zurueck('light.a', 'light.b', 'light.c'));
		await gleich();
		meldet(dunkel('light.a'), dunkel('light.b'), dunkel('light.c'));
		expect(da()).toEqual(['3\u00a0Lichter aus', true]);
		await vi.advanceTimersByTimeAsync(9900);
		expect(da()).toEqual(['3\u00a0Lichter aus', true]);
		await vi.advanceTimersByTimeAsync(200);
		expect(da()).toBeNull();
		expect(anfragen).toHaveLength(1);
	});
	it('steht der Raum dabei, und bei einer einzigen Lampe nicht „alle“', async () => {
		await alles_aus('raum:wohnen', 'light.a', 'light.b');
		expect(da()).toEqual(['Licht aus: Wohnzimmer', true]);
		anfragen = [];
		await alles_aus('haus', 'light.c');
		expect(da()).toEqual(['Licht aus', true]);
	});
	it('steht nichts da, wenn nichts an war, und bei einem Fehler nur der', async () => {
		const live = haus_mit_licht();
		void live.tun({ id: 'raum:wohnen', was: 'licht_aus' });
		await gleich();
		anfragen[0].antworten(200, { ok: true });
		await gleich();
		expect(da()).toBeNull();
		void live.tun({ id: 'raum:wohnen', was: 'licht_aus' });
		await gleich();
		anfragen[1].antworten(502, { fehler: 'Home Assistant hat das nicht angenommen.' });
		await gleich();
		expect(da()).toEqual(['Home Assistant hat das nicht angenommen.', false]);
	});
	it('holt ein Tipp alles sofort wieder, so hell wie vorher, und schickt dafür nur die Nummer', async () => {
		const live = await alles_aus();
		expect(brennt(live)).toEqual(['aus', 'aus', 'aus']);
		tippen();
		await gleich();
		expect(anfragen[1].koerper).toEqual({ id: 'haus', was: 'licht_zurueck', wert: 7 });
		expect([brennt(live), da()]).toEqual([[80, 'an', 40], null]);
		anfragen[1].antworten(200, { ok: true, an: ['light.a', 'light.b', 'light.c'] });
		await gleich();
		meldet(...AN);
		await vi.advanceTimersByTimeAsync(20_000);
		expect([brennt(live), da()]).toEqual([[80, 'an', 40], null]);
	});
	it('nimmt es zurück, was der Server ausließ, weil dort jemand war, und alles, wenn es nicht ging', async () => {
		const live = await alles_aus();
		tippen();
		await gleich();
		anfragen[1].antworten(200, { ok: true, an: ['light.a', 'light.c'] });
		await gleich();
		expect(brennt(live)).toEqual([80, 'aus', 40]);
		aufraeumen();
		anfragen = [];
		const anders = await alles_aus();
		tippen();
		await gleich();
		anfragen[1].antworten(404, { fehler: 'Das lässt sich nicht mehr zurückholen.' });
		await gleich();
		expect([brennt(anders), da()]).toEqual([['aus', 'aus', 'aus'], ['Das lässt sich nicht mehr zurückholen.', false]]);
	});
	it('sagt der Handgriff, ob es geklappt hat: Nur dann ist „Rückgängig gemacht.“ zu hören (components/Hinweis.svelte)', async () => {
		/** Tippen und nehmen, was er antwortet. `vor`: Der Tipp ist schon so lange her. */
		const sagt = async (status: number, vor = 0) => {
			anfragen = [];
			await vi.advanceTimersByTimeAsync(20_000);
			await alles_aus();
			const { rueckgaengig } = unten.hinweis.aktuell!;
			unten.hinweis_weg();
			const antwort = getippt_vor(vor, () => rueckgaengig!());
			await gleich();
			anfragen[1]?.antworten(status, status === 200 ? { ok: true, an: ['light.a', 'light.b', 'light.c'] } : { fehler: 'Das lässt sich nicht mehr zurückholen.' });
			await gleich();
			aufraeumen();
			return [await antwort, anfragen.length - 1];
		};
		expect([await sagt(200), await sagt(404)]).toEqual([[true, 1], [false, 1]]);
		// Hielt iOS die App im Tipp an, gilt er nicht mehr, und es geht nichts hinaus.
		expect(await sagt(200, 9000)).toEqual([false, 0]);
	});
	it('verschwindet es, sobald alles wieder brennt, etwa vom anderen iPhone aus. Bei einer davon noch nicht', async () => {
		await alles_aus();
		meldet(AN[0]);
		expect(da()).toEqual(['3\u00a0Lichter aus', true]);
		meldet(AN[1], { ...AN[2], weg: true });
		expect(da()).toBeNull();
	});
	it('kommt es nicht mehr, wenn man gleich danach wieder „An“ getippt hat, und geht dann weg', async () => {
		const live = haus_mit_licht();
		void live.tun({ id: 'raum:wohnen', was: 'licht_aus' });
		void live.tun({ id: 'raum:wohnen', was: 'licht_an' });
		await gleich();
		anfragen[0].antworten(200, zurueck('light.a', 'light.b'));
		anfragen[1].antworten(200, { ok: true });
		await gleich();
		expect(da()).toBeNull();
		aufraeumen();
		anfragen = [];
		const anders = await alles_aus('raum:wohnen', 'light.a', 'light.b');
		void anders.tun({ id: 'raum:flur', was: 'licht_an' });
		expect(da()).toEqual(['Licht aus: Wohnzimmer', true]);
		void anders.tun({ id: 'raum:wohnen', was: 'licht_an' });
		expect(da()).toBeNull();
	});
	it('bleibt es nach einem Doppeltipp stehen, auch wenn die erste Antwort zuletzt kommt', async () => {
		const live = haus_mit_licht();
		void live.tun({ id: 'haus', was: 'licht_aus' });
		void live.tun({ id: 'haus', was: 'licht_aus' });
		await gleich();
		anfragen[1].antworten(200, zurueck('light.a', 'light.b', 'light.c'));
		await gleich();
		anfragen[0].antworten(200, zurueck('light.a', 'light.b', 'light.c'));
		await gleich();
		expect(da()).toEqual(['3\u00a0Lichter aus', true]);
		tippen();
		await gleich();
		expect(anfragen.map((a) => a.koerper.was)).toEqual(['licht_aus', 'licht_aus', 'licht_zurueck']);
	});
	it('kommt die Antwort auf den zweiten Tipp erst nach „Rückgängig“, steht es nicht noch einmal da', async () => {
		const live = haus_mit_licht();
		void live.tun({ id: 'haus', was: 'licht_aus' });
		void live.tun({ id: 'haus', was: 'licht_aus' });
		await gleich();
		anfragen[0].antworten(200, zurueck('light.a', 'light.b', 'light.c'));
		await gleich();
		tippen();
		anfragen[1].antworten(200, zurueck('light.a', 'light.b', 'light.c'));
		await gleich();
		expect(da()).toBeNull();
	});
	it('reagiert eine Lampe nicht, steht das da und „Rückgängig“ daneben. War es die einzige, nicht', async () => {
		const live = haus_mit_licht();
		void live.tun({ id: 'haus', was: 'licht_aus' });
		await gleich();
		anfragen[0].antworten(200, zurueck('light.a', 'light.b', 'light.c'));
		await gleich();
		meldet(dunkel('light.a'), dunkel('light.b'));
		await vi.advanceTimersByTimeAsync(6100);
		expect(da()).toEqual(['light.c hat nicht reagiert.', true]);
		tippen();
		await gleich();
		expect(anfragen[1].koerper.was).toBe('licht_zurueck');
		aufraeumen();
		anfragen = [];
		const anders = haus_mit_licht();
		void anders.tun({ id: 'raum:flur', was: 'licht_aus' });
		await gleich();
		anfragen[0].antworten(200, zurueck('light.c'));
		await vi.advanceTimersByTimeAsync(6100);
		expect(da()).toEqual(['light.c hat nicht reagiert.', false]);
	});
	it('ersetzt die späte Antwort für einen anderen Raum das jüngere „Rückgängig“ nicht: Es wechselte sonst unter dem Finger', async () => {
		const live = haus_mit_licht();
		void live.tun({ id: 'raum:wohnen', was: 'licht_aus' });
		void live.tun({ id: 'raum:flur', was: 'licht_aus' });
		await gleich();
		anfragen[1].antworten(200, zurueck('light.c'));
		await gleich();
		expect(da()).toEqual(['Licht aus: Flur', true]);
		anfragen[0].antworten(200, zurueck('light.a', 'light.b'));
		await gleich();
		expect(da()).toEqual(['Licht aus: Flur', true]);
		tippen();
		await gleich();
		expect(anfragen[2].koerper).toMatchObject({ id: 'raum:flur', was: 'licht_zurueck' });
	});
	it('reagiert die Lampe doch noch, steht wieder nur „Rückgängig“ da', async () => {
		const live = haus_mit_licht();
		void live.tun({ id: 'haus', was: 'licht_aus' });
		await gleich();
		anfragen[0].antworten(200, zurueck('light.a', 'light.b', 'light.c'));
		await gleich();
		meldet(dunkel('light.a'), dunkel('light.b'));
		await vi.advanceTimersByTimeAsync(6100);
		expect(da()).toEqual(['light.c hat nicht reagiert.', true]);
		meldet(dunkel('light.c'));
		expect(da()).toEqual(['3\u00a0Lichter aus', true]);
	});
	it('fror iOS die App ein, steht danach kein altes „Rückgängig“ mehr da', async () => {
		await alles_aus();
		// Die Uhr geht weiter, die Zeitgeber nicht.
		vi.setSystemTime(Date.now() + 60_000);
		meldet(dunkel('light.a'));
		expect(da()).toBeNull();
	});
	it('ein Satz über etwas anderes bekommt kein „Rückgängig“ und bleibt stehen, wenn das Licht wieder brennt', async () => {
		await alles_aus();
		unten.hinweis_zeigen({ text: 'Kopiert' });
		meldet(...AN);
		expect(da()).toEqual(['Kopiert', false]);
	});
});

/* ---------- Wie alt ein Tipp ist ---------- */

describe('Hielt iOS die App mitten im Tipp an,', () => {
	it('zählt die Zeit ab dem Loslassen: Danach ist die Frist entsprechend kürzer oder schon um', async () => {
		const { live } = starten(haus('offen'));
		await vi.advanceTimersByTimeAsync(10_000);
		const T = Date.now();
		void getippt_vor(3000, () => live.tun({ id: 'cover.t', was: 'zu' }));
		await gleich();
		expect(zettel(anfragen[0]).bis).toBe(T - 3000 + 5000);
		expect(await getippt_vor(6500, () => live.tun({ id: 'cover.t', was: 'zu' }))).toBe(false);
		expect([anfragen.length, steht_da()]).toEqual([1, 'Garagentor: Der Tipp kam zu spät an und gilt nicht mehr. Bitte noch einmal.']);
		// Auch ein Ablauf und das Licht. „Stopp“ geht immer.
		expect(await getippt_vor(6500, () => live.ablauf('nacht'))).toBe(false);
		expect(await getippt_vor(6500, () => live.tun({ id: 'light.a', was: 'aus' }))).toBe(false);
		void getippt_vor(6500, () => live.tun({ id: 'cover.t', was: 'stopp' }));
		await gleich();
		expect(anfragen.map((a) => a.koerper.was)).toEqual(['zu', 'stopp']);
	});
	it('gilt er nach dem Aufwachen auch dann nicht, wenn die Uhr der Seite im Schlaf stand', async () => {
		const { live } = starten(haus('offen'));
		const davor = live.tipp();
		Object.assign(document, { visibilityState: 'hidden' });
		document.dispatchEvent(new Event('visibilitychange'));
		await vi.advanceTimersByTimeAsync(3100);
		Object.assign(document, { visibilityState: 'visible' });
		document.dispatchEvent(new Event('visibilitychange'));
		letzte().schickt('uhr', Date.now() + 600_000);
		expect([await live.tun({ id: 'cover.t', was: 'zu' }, davor), anfragen.length]).toEqual([false, 0]);
	});
	it('wer erst später schickt, wie die Heizung, gibt den Tipp mit: Nummer und Frist sind von da', async () => {
		const bad = g('climate.b', 'klima', { soll: 22, schritt: 0.5, an: true, lang: 'Heizung Bad' });
		const { live } = starten(h([bad, tor('offen')]));
		const T = Date.now();
		const tipp = live.tipp();
		void live.tun({ id: 'cover.t', was: 'zu' });
		await vi.advanceTimersByTimeAsync(700);
		void live.tun({ id: 'climate.b', was: 'soll', wert: 23 }, tipp);
		await gleich();
		expect(anfragen.map((a) => [a.koerper.was, zettel(a).nr, zettel(a).bis])).toEqual([['zu', 2, T + 5000], ['soll', 1, T + 5000]]);
	});
	it('kommt ein älterer Tipp erst nach einem jüngeren dran, hinterlässt er nichts: Der Knopf wartet nicht ewig', async () => {
		const tv = g('media_player.a', 'tv', { an: true, lang: 'Apple TV', apps: ['Eins'] });
		const { live } = starten(h([tv]));
		const ok = live.tipp();
		void live.tun({ id: tv.id, was: 'app', text: 'Eins' });
		await gleich();
		anfragen[0].antworten(200, { ok: true });
		await gleich();
		const alt = live.tun({ id: tv.id, was: 'taste', text: 'ok' }, ok);
		await gleich();
		anfragen[1].antworten(409, { fehler: 'Inzwischen gilt etwas Neueres.', verfallen: 'ueberholt' });
		expect([await alt, live.unterwegs.size, steht_da()]).toEqual([false, 0, null]);
	});
});

describe('Weiß die Seite nicht, wie spät es beim Server ist,', () => {
	it('geht Licht sofort hinaus und „Stopp“ auch, eine Fahrt erst mit der nächsten Ansage', async () => {
		const { live } = starten(haus('offen'), false);
		void live.tun({ id: 'light.a', was: 'aus' });
		void live.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		// Nebenbei fragt sie, wie spät es ist.
		expect(anfragen.map((a) => a.koerper.was ?? a.weg).sort()).toEqual(['/gesundheit', 'aus']);
		expect(zettel(anfragen.find((a) => a.koerper.was)!).bis).toBeNull();
		await vi.advanceTimersByTimeAsync(400);
		const um = Date.now();
		letzte().schickt('uhr', um);
		await gleich();
		expect([anfragen[2].koerper.was, zettel(anfragen[2]).bis]).toEqual(['zu', um - 400 + 5000]);
		void live.tun({ id: 'cover.t', was: 'stopp' });
		await gleich();
		expect(anfragen[3].koerper.was).toBe('stopp');
	});
	it('fragt sie nebenbei nach, falls die Leitung noch braucht', async () => {
		const { live } = starten(haus('offen'), false);
		void live.tun({ id: 'cover.t', was: 'zu' });
		await vi.advanceTimersByTimeAsync(100);
		anfragen[0].antworten(200, {}, { [ZEIT_KOPF]: String(Date.now() - 50) });
		await gleich();
		expect(anfragen[1].koerper.was).toBe('zu');
	});
	it('geht eine Fahrt nach zwei Sekunden nicht mehr hinaus, und das steht da', async () => {
		const { live } = starten(haus('offen'), false);
		const zu = live.tun({ id: 'cover.t', was: 'zu' });
		await vi.advanceTimersByTimeAsync(2100);
		expect([await zu, steht_da(), live.haus.geraete['cover.t'].faehrt, live.unterwegs.size]).toEqual([false, 'Hus ist gerade nicht erreichbar. Es ist nichts geschehen, bitte gleich noch einmal.', undefined, 0]);
		letzte().schickt('uhr', Date.now());
		await gleich();
		expect(anfragen.filter((a) => a.weg === '/schalten')).toEqual([]);
	});
	it('hängt die Frage davor noch im toten Netz, fragt der nächste Tipp selbst', async () => {
		const { live } = starten(haus('offen'), false);
		void live.tun({ id: 'cover.t', was: 'zu' });
		await vi.advanceTimersByTimeAsync(2100);
		void live.tun({ id: 'cover.t', was: 'zu' });
		await vi.advanceTimersByTimeAsync(50);
		expect(anfragen.map((a) => a.weg)).toEqual(['/gesundheit', '/gesundheit']);
		anfragen[1].antworten(200, {}, { [ZEIT_KOPF]: String(Date.now()) });
		await gleich();
		expect(anfragen[2].koerper.was).toBe('zu');
	});
	it('wollte jemand inzwischen „Stopp“, geht die Fahrt davor gar nicht erst hinaus', async () => {
		const { live } = starten(haus('offen'), false);
		void live.tun({ id: 'cover.t', was: 'zu' });
		void live.tun({ id: 'cover.t', was: 'stopp' });
		letzte().schickt('uhr', Date.now());
		await gleich();
		expect([anfragen.filter((a) => a.weg === '/schalten').map((a) => a.koerper.was), steht_da()]).toEqual([['stopp'], null]);
	});
	it('und hält der Server die Zeit auf dem Zettel für unmöglich, lässt sie sich die Uhrzeit neu sagen', async () => {
		const { live } = starten(haus('offen'));
		void live.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		anfragen[0].antworten(409, { fehler: 'Garagentor: Wann der Tipp war, ist unklar.', verfallen: 'zeitlos' });
		await gleich();
		expect([Quelle.alle.length, steht_da()]).toEqual([2, 'Garagentor: Wann der Tipp war, ist unklar.']);
		letzte().schickt('uhr', Date.now() - 5000);
		void live.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		expect(zettel(anfragen.at(-1)!).bis).toBe(Date.now() - 5000 + 5000);
		// Genauso, wenn ihm ein Tipp von eben zu alt ist.
		anfragen.at(-1)!.antworten(409, { fehler: 'Garagentor: Der Tipp kam zu spät an.', verfallen: 'zu_alt' });
		await gleich();
		expect(Quelle.alle.length).toBe(3);
		// War er aber wirklich lange unterwegs, liegt es nicht an der Uhr.
		letzte().schickt('uhr', Date.now());
		void live.tun({ id: 'cover.t', was: 'zu' });
		await vi.advanceTimersByTimeAsync(5100);
		anfragen.at(-1)!.antworten(409, { fehler: 'Garagentor: Der Tipp kam zu spät an.', verfallen: 'zu_alt' });
		await gleich();
		expect(Quelle.alle.length).toBe(3);
	});
});

/* ---------- Was fährt ---------- */

describe('„Stopp“ bleibt da, bis das Tor steht:', () => {
	const steht = () => [steht_am_tor(), live_.haus.geraete['cover.t'].faehrt ?? null];
	let live_: Live;
	const steht_am_tor = () => live_.haus.geraete['cover.t'].stand;
	/** Fährt es, ist es die achte. */
	const meldet = (werte: object) => letzte().schickt('aenderung', { geraete: [{ ...tor('offen'), ...('faehrt' in werte ? fahrt(7.5) : {}), ...werte }] });
	/** Das Tor fährt los oder hält an, und das ist seine achte Fahrt. */
	const unterwegs = (meldet = true) => ({ 'cover.t': { meldet, nach: { 'cover.t': 7 } } });
	const fahrt = (nr: number) => ({ fahrten: { 'cover.t': nr } });
	const los = async () => {
		live_ = starten(haus('offen')).live;
		letzte().schickt('haus', haus('offen'));
		void live_.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		anfragen[0].antworten(200, { ok: true, fahrten: unterwegs() });
		await gleich();
	};
	it('auch wenn das erste „Stopp“ im Netz hängt oder scheitert', async () => {
		await los();
		expect(steht()).toEqual(['offen', 'zu']);
		void live_.tun({ id: 'cover.t', was: 'stopp' });
		await vi.advanceTimersByTimeAsync(1500);
		expect([steht(), live_.haelt.has('cover.t')], 'Es hängt').toEqual([['offen', 'zu'], true]);
		void live_.tun({ id: 'cover.t', was: 'stopp' });
		await gleich();
		anfragen[1].antworten(409, { fehler: 'Inzwischen gilt etwas Neueres.', verfallen: 'ueberholt' });
		await gleich();
		expect(live_.haelt.has('cover.t'), 'Das zweite ist noch unterwegs').toBe(true);
		anfragen[2].antworten(503, { fehler: 'Home Assistant ist gerade nicht erreichbar.' });
		await gleich();
		expect([steht(), live_.haelt.size], 'Es kam nicht durch').toEqual([['offen', 'zu'], 0]);
		void live_.tun({ id: 'cover.t', was: 'stopp' });
		await gleich();
		anfragen[3].antworten(200, { ok: true, fahrten: unterwegs() });
		await gleich();
		expect([steht(), live_.haelt.has('cover.t')], 'Angenommen heißt nicht, dass es steht').toEqual([['offen', 'zu'], true]);
	});
	/** Nach „Schließen“ jetzt „Stopp“, und Hus sagt, ob das Tor noch meldet, wie es ausgeht. */
	const stopp = async (fahrten?: object) => {
		void live_.tun({ id: 'cover.t', was: 'stopp' });
		await gleich();
		anfragen.at(-1)!.antworten(200, { ok: true, ...(fahrten ? { fahrten } : {}) });
		await gleich();
	};
	it('bis es das selbst sagt, auch wenn die Leitung stockt und dreißig Sekunden nichts davon ankommt', async () => {
		await los();
		await stopp(unterwegs());
		await vi.advanceTimersByTimeAsync(30_000);
		expect([steht(), live_.haelt.has('cover.t')]).toEqual([['offen', 'zu'], true]);
		meldet({ faehrt: 'zu' });
		expect(live_.haelt.has('cover.t'), 'Es fährt trotzdem weiter').toBe(true);
		meldet(fahrt(8));
		expect([steht(), live_.haelt.size]).toEqual([['offen', null], 0]);
	});
	it('pulsiert der Knopf höchstens 75 Sekunden: Sagt es dann immer noch, dass es fährt, kommt da nichts mehr. Tippen lässt er sich weiter', async () => {
		live_ = starten(haus('offen')).live;
		letzte().schickt('haus', h([{ ...tor('offen'), faehrt: 'zu' }]));
		await stopp(unterwegs());
		const puls = async (ms: number) => {
			for (let i = 0; i < ms; i += 10_000) await vi.advanceTimersByTimeAsync(10_000), letzte().schickt('puls', Date.now(), Date.now());
		};
		await puls(70_000);
		expect([steht(), live_.haelt.has('cover.t')]).toEqual([['offen', 'zu'], true]);
		await vi.advanceTimersByTimeAsync(5100);
		expect([steht(), live_.haelt.has('cover.t')]).toEqual([['offen', 'zu'], false]);
		void live_.tun({ id: 'cover.t', was: 'stopp' });
		expect(live_.haelt.has('cover.t')).toBe(true);
	});
	it('auch bei jemandem, der das „Schließen“ gar nicht getippt hat', async () => {
		live_ = starten(haus('offen')).live;
		letzte().schickt('haus', haus('offen'));
		meldet({ faehrt: 'zu' });
		await stopp(unterwegs());
		expect(live_.haelt.has('cover.t')).toBe(true);
		meldet({ stand: 'zu', faehrt: null });
		expect([steht(), live_.haelt.size]).toEqual([['zu', null], 0]);
	});
	it.each([{ weg: true }, { vermutet: 'unbekannt' }])('Fällt es mitten in der Fahrt aus, bleibt „Stopp“ da: Vielleicht fährt es weiter. Kommt es wieder und steht, geht er (%j)', async (aus) => {
		await los();
		meldet({ faehrt: 'zu' });
		meldet({ stand: null, ...aus, ...fahrt(7.5) });
		expect(steht()).toEqual([null, 'zu']);
		meldet({ faehrt: 'zu' });
		expect(steht()).toEqual(['offen', 'zu']);
		meldet({ stand: null, ...aus, ...fahrt(7.5) });
		meldet(fahrt(8));
		expect(steht()).toEqual(['offen', null]);
	});
	describe('Ein Tor ohne Rückmeldung', () => {
		const funk = () => h([{ ...tor('offen'), lang: 'Hoftor', vermutet: 'offen', fahrten: undefined }]);
		const knoepfe = () => handgriffe(live_.haus.geraete['cover.t'], { darf: true, darf_auf: true }).map((k) => k.text);
		/** „Schließen“, mit Face ID, und es ging hinaus. */
		const zu = async () => {
			const b = new Uint8Array([1]).buffer;
			vi.stubGlobal('PublicKeyCredential', class {});
			vi.stubGlobal('navigator', { credentials: { get: async () => ({ id: 'x', rawId: b, type: 'public-key', response: { authenticatorData: b, clientDataJSON: b, signature: b }, getClientExtensionResults: () => ({}) }) } });
			live_ = starten(funk()).live;
			letzte().schickt('haus', funk());
			void live_.tun({ id: 'cover.t', was: 'zu' });
			await gleich();
			expect(knoepfe(), 'Vor Face ID geschieht nichts').toEqual(['Öffnen', 'Schließen']);
			anfragen[0].antworten(200, { freigabe: { challenge: 'AQ', rpId: 'hus.test' } });
			await vi.advanceTimersByTimeAsync(10);
			anfragen[1].antworten(200, { ok: true, fahrten: { 'cover.t': { meldet: false, nach: { 'cover.t': 7 } } } });
			await gleich();
		};
		it('sieht zwanzig Sekunden unterwegs aus. Danach lässt es sich wieder schicken und, solange es noch fahren könnte, auch anhalten', async () => {
			await zu();
			expect([knoepfe(), live_.haus.geraete['cover.t'].vorab]).toEqual([['Stopp'], true]);
			await vi.advanceTimersByTimeAsync(20_100);
			expect([knoepfe(), live_.haus.geraete['cover.t'].vorab, steht_da()]).toEqual([['Öffnen', 'Schließen', 'Stopp'], undefined, null]);
			for (let i = 0; i < 6; i++) await vi.advanceTimersByTimeAsync(9000), letzte().schickt('puls', Date.now(), Date.now());
			expect(knoepfe()).toEqual(['Öffnen', 'Schließen', 'Stopp']);
			await vi.advanceTimersByTimeAsync(1500);
			expect([knoepfe(), steht_da()], 'Dass es nicht reagiert habe, weiß niemand').toEqual([['Öffnen', 'Schließen'], null]);
		});
		it.each([5000, 30_000])('Nach „Stopp“ bleibt der Knopf noch zehn Sekunden, nicht bis zum Ende der Fahrt (nach %i ms)', async (ms) => {
			await zu();
			await vi.advanceTimersByTimeAsync(ms);
			void live_.tun({ id: 'cover.t', was: 'stopp' });
			await gleich();
			anfragen.at(-1)!.antworten(200, { ok: true, fahrten: { 'cover.t': { meldet: false, nach: { 'cover.t': 7 } } } });
			await vi.advanceTimersByTimeAsync(9000);
			expect(knoepfe()).toContain('Stopp');
			await vi.advanceTimersByTimeAsync(1500);
			expect([knoepfe(), steht_da()]).toEqual([['Öffnen', 'Schließen'], null]);
		});
	});
	it('Sagt ein Relais nach der Fahrt nicht, wie das Tor steht, geht „Stopp“ trotzdem: Es steht', async () => {
		await los();
		meldet({ faehrt: 'zu' });
		meldet({ stand: null, vermutet: 'unbekannt', ...fahrt(8) });
		expect(steht()).toEqual([null, null]);
	});
	it.each([[unterwegs(false)], [undefined]])('Meldet es seine Fahrten nie, weiß es niemand: Zehn Sekunden bleibt der Knopf noch, dann kommt der gewöhnliche (%s)', async (fahrten) => {
		await los();
		await stopp(fahrten);
		await vi.advanceTimersByTimeAsync(9500);
		expect([steht(), live_.haelt.has('cover.t')]).toEqual([['offen', 'zu'], true]);
		await vi.advanceTimersByTimeAsync(700);
		expect([steht(), live_.haelt.size, steht_da()], 'Dass es nicht reagiert habe, weiß auch niemand').toEqual([['offen', null], 0, 'Garagentor steht offen.']);
	});
	const haelt = () => !!live_.haus.geraete['cover.t'].haelt;
	it('Solange nicht feststeht, ob es steht, „wird es angehalten“. Meldet es nach drei Sekunden immer noch, dass es fährt, steht wieder das da', async () => {
		await los();
		meldet({ faehrt: 'zu' });
		expect(haelt()).toBe(false);
		await stopp(unterwegs());
		await vi.advanceTimersByTimeAsync(2900);
		expect([haelt(), live_.haelt.has('cover.t')]).toEqual([true, true]);
		await vi.advanceTimersByTimeAsync(200);
		expect([haelt(), live_.haelt.has('cover.t')], 'Der Knopf pulsiert weiter').toEqual([false, true]);
		void live_.tun({ id: 'cover.t', was: 'stopp' });
		expect(haelt(), 'Noch einmal getippt').toBe(true);
	});
	it('Ein Doppeltipp auf „Schließen“, und das Tor meldet gar nichts: „Wird angehalten“ steht bis zuletzt da, dann, dass es offen steht', async () => {
		await los();
		expect(haelt()).toBe(false);
		await stopp(unterwegs(false));
		await vi.advanceTimersByTimeAsync(9500);
		expect([haelt(), steht(), steht_da()]).toEqual([true, ['offen', 'zu'], null]);
		await vi.advanceTimersByTimeAsync(700);
		expect([haelt(), steht(), steht_da()]).toEqual([false, ['offen', null], 'Garagentor steht offen.']);
	});
	it.each<[string, () => Promise<unknown> | void, string | null]>([
		['blieb es unterwegs stehen', () => meldet(fahrt(8)), 'Garagentor steht offen.'],
		['war es schon unten', () => meldet({ stand: 'zu', ...fahrt(8) }), null],
		['meldet es sich nicht mehr', () => meldet({ stand: null, weg: true, ...fahrt(8) }), null],
		['will inzwischen wieder jemand schließen', async () => (void live_.tun({ id: 'cover.t', was: 'zu' }), meldet(fahrt(8))), null]
	])('Am Ende sagt der Hinweis, dass es offen steht, wenn es so ist: Hier %s', async (_, dann, satz) => {
		await los();
		meldet({ faehrt: 'zu' });
		await stopp(unterwegs());
		await dann();
		expect(steht_da()).toBe(satz);
	});
	it.each<[string, () => Promise<unknown> | void]>([
		['tippt jemand wieder auf „Schließen“', () => void live_.tun({ id: 'cover.t', was: 'zu' })],
		['meldet es selbst, dass es fährt', () => meldet({ faehrt: 'zu', ...fahrt(8.5) })],
		['ist es inzwischen zu', () => meldet({ stand: 'zu', ...fahrt(9) })]
	])('Der Satz geht wieder weg, sobald er nicht mehr stimmt: Hier %s', async (_, dann) => {
		await los();
		meldet({ faehrt: 'zu' });
		await stopp(unterwegs());
		meldet(fahrt(8));
		letzte().schickt('aenderung', { geraete: [g('light.a', 'licht', { an: false })] });
		expect(steht_da(), 'Das Licht hat damit nichts zu tun').toBe('Garagentor steht offen.');
		await dann();
		expect(steht_da()).toBeNull();
	});
	it('Ging es gerade auf, als jemand es anhielt, sagt er nichts', async () => {
		live_ = starten(haus('offen')).live;
		letzte().schickt('haus', h([{ ...tor('offen'), faehrt: 'auf' }]));
		await stopp(unterwegs());
		expect(haelt()).toBe(true);
		meldet(fahrt(8));
		expect([steht(), steht_da()]).toEqual([['offen', null], null]);
	});
	it('Fuhr gar nichts, ist gleich Ruhe', async () => {
		await los();
		await stopp({});
		expect([steht(), live_.haelt.size]).toEqual([['offen', null], 0]);
	});
	it('Kam es zu spät, weil das Tor schon wieder fahren soll, steht das da', async () => {
		await los();
		void live_.tun({ id: 'cover.t', was: 'stopp' });
		void live_.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		anfragen[1].antworten(409, { fehler: 'Garagentor wurde nicht angehalten, dafür gilt schon etwas Neueres.', verfallen: 'ueberholt' });
		await gleich();
		expect([steht_da(), steht(), live_.haelt.size]).toEqual(['Garagentor wurde nicht angehalten, dafür gilt schon etwas Neueres.', ['offen', 'zu'], 0]);
	});
	it.each([
		['vor', 'davor'],
		['vor', 'danach'],
		['zurück', 'davor'],
		['zurück', 'danach']
	])('Springt die Uhr des Geräts %s, und das %s, ändert es nichts', async (wohin, wann) => {
		const springen = () => vi.setSystemTime(Date.now() + (wohin === 'vor' ? 90_000 : -90_000));
		if (wann === 'davor') springen();
		await los();
		if (wann === 'danach') springen();
		letzte().schickt('aenderung', { geraete: [g('light.a', 'licht', { an: false })] });
		expect([steht(), steht_da()]).toEqual([['offen', 'zu'], null]);
	});
	it.each([
		['Kommen Losfahren und Halt in einer Meldung an, steht es', 8, null],
		['Ist sie noch von vor dem Tipp, fährt es vielleicht gerade los', 7, 'zu']
	])('%s', async (_, nr, danach) => {
		await los();
		await stopp(unterwegs());
		meldet(fahrt(nr));
		expect([steht(), live_.haelt.has('cover.t')]).toEqual([['offen', danach], danach !== null]);
	});
	it('Fährt es, während der Tipp noch im Netz hängt, war das jemand anders: Zu sehen ist so lange das, und danach wieder „Stopp“, bis die Antwort da ist', async () => {
		live_ = starten(haus('offen')).live;
		letzte().schickt('haus', haus('offen'));
		void live_.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		meldet({ faehrt: 'auf' });
		expect(steht()).toEqual(['offen', 'auf']);
		meldet(fahrt(8));
		expect(steht(), 'Vielleicht geht er erst jetzt hinaus').toEqual(['offen', 'zu']);
		anfragen[0].antworten(200, { ok: true, fahrten: { 'cover.t': { meldet: true, nach: { 'cover.t': 8 } } } });
		await gleich();
		expect(steht(), 'Er ging hinaus, gemeldet hat es sich noch nicht').toEqual(['offen', 'zu']);
		meldet({ faehrt: 'zu', ...fahrt(8.5) });
		meldet(fahrt(9));
		expect(steht()).toEqual(['offen', null]);
	});
	it('Fährt in einer Gruppe erst einer und steht schon wieder, bleibt „Stopp“ da, bis sich auch der andere gemeldet hat', async () => {
		const beide = (links: number, rechts: number) => ({ fahrten: { 'cover.links': links, 'cover.rechts': rechts } });
		live_ = starten(haus('offen')).live;
		letzte().schickt('haus', h([{ ...tor('offen'), ...beide(3, 5) }]));
		void live_.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		anfragen[0].antworten(200, { ok: true, fahrten: { 'cover.t': { meldet: true, nach: beide(3, 5).fahrten } } });
		await gleich();
		meldet({ faehrt: 'zu', ...beide(3.5, 5) });
		meldet(beide(4, 5));
		expect(steht()).toEqual(['offen', 'zu']);
		meldet({ faehrt: 'zu', ...beide(4, 5.5) });
		meldet(beide(4, 6));
		expect(steht()).toEqual(['offen', null]);
	});
	it.each([
		['', 3, 5],
		[', auch wenn Hus eben erst startete und noch von keiner Fahrt weiß', 0, 0]
	])('Auch wenn dabei die Antwort verloren geht: Links ist schon unten, rechts sagte noch nichts%s', async (_, links, rechts) => {
		const beide = (l: number, r: number) => ({ fahrten: { 'cover.links': links + l, 'cover.rechts': rechts + r } });
		live_ = starten(haus('offen')).live;
		letzte().schickt('haus', h([{ ...tor('offen'), ...beide(0, 0) }]));
		void live_.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		anfragen[0].abreissen();
		await gleich();
		letzte().schickt('haus', h([{ ...tor('offen'), faehrt: 'zu', ...beide(0.5, 0) }]));
		meldet(beide(1, 0));
		expect(steht()).toEqual(['offen', 'zu']);
		meldet({ faehrt: 'zu', ...beide(1, 0.5) });
		meldet(beide(1, 1));
		expect(steht()).toEqual(['offen', null]);
	});
	it('Dasselbe gilt, wenn die Meldung die Antwort überholt', async () => {
		live_ = starten(haus('offen')).live;
		letzte().schickt('haus', haus('offen'));
		void live_.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		meldet(fahrt(8));
		expect(steht(), 'Welche Fahrt das war, sagt erst die Antwort').toEqual(['offen', 'zu']);
		anfragen[0].antworten(200, { ok: true, fahrten: unterwegs() });
		await gleich();
		expect(steht()).toEqual(['offen', null]);
	});
	it('In einer Gruppe muss jeder losgefahren sein, an den es ging', async () => {
		const beide = (links: number, rechts: number) => ({ 'cover.links': links, 'cover.rechts': rechts });
		live_ = starten(haus('offen')).live;
		letzte().schickt('haus', h([{ ...tor('offen'), fahrten: beide(3, 5) }]));
		void live_.tun({ id: 'cover.t', was: 'zu' });
		await stopp({ 'cover.t': { meldet: true, nach: beide(3, 5) } });
		meldet({ fahrten: beide(4, 5) });
		expect(steht()).toEqual(['offen', 'zu']);
		meldet({ fahrten: beide(4, 6) });
		expect(steht()).toEqual(['offen', null]);
	});
	const schlafen = async (ms: number, uhr_steht = false) => {
		const sicht = (visibilityState: string) => (Object.assign(document, { visibilityState }), document.dispatchEvent(new Event('visibilitychange')));
		sicht('hidden');
		await vi.advanceTimersByTimeAsync(uhr_steht ? 4000 : ms);
		// So geht es auf dem iPhone: Die Uhr des Geräts läuft weiter, die der Seite nicht.
		if (uhr_steht) vi.setSystemTime(Date.now() + ms - 4000);
		sicht('visible');
		await gleich();
	};
	it.each([
		['fuhr es und steht wieder', 8, 4000, null],
		['meldete es noch gar nichts', 7, 4000, 'zu'],
		['auch nach langem nichts, kam es nicht los', 7, 90_000, null]
	])('Nach dem Schlafen zählt, was es inzwischen tat: %s', async (_, nr, ms, danach) => {
		live_ = starten(haus('offen'), false).live;
		letzte().schickt('uhr', Date.now(), Date.now());
		letzte().schickt('haus', haus('offen'), Date.now());
		void live_.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		anfragen[0].antworten(200, { ok: true, fahrten: unterwegs() });
		await gleich();
		await schlafen(ms, true);
		expect(steht(), 'Noch weiß es niemand').toEqual(['offen', 'zu']);
		letzte().schickt('uhr', Date.now(), Date.now());
		letzte().schickt('haus', h([{ ...tor('offen'), ...fahrt(nr) }]), Date.now());
		expect([steht(), steht_da()]).toEqual([['offen', danach], null]);
	});
	it('sagt Hus, dass es schon zu ist, gibt es nichts mehr anzuhalten', async () => {
		await los();
		void live_.tun({ id: 'cover.t', was: 'stopp' });
		await gleich();
		anfragen[1].antworten(400, { fehler: 'Garagentor ist schon zu.' });
		await gleich();
		expect(steht()).toEqual(['offen', null]);
	});
	it('Hat es sich einmal bewegt, gilt nur noch, was es selbst meldet: wenn jemand anders es anhält oder umkehren lässt', async () => {
		await los();
		meldet({ faehrt: 'zu' });
		meldet(fahrt(8));
		expect(steht()).toEqual(['offen', null]);
		await vi.advanceTimersByTimeAsync(80_000);
		expect(steht_da(), 'Reagiert hat es ja').toBeNull();
		aufraeumen();
		await los();
		meldet({ faehrt: 'auf' });
		expect(steht()).toEqual(['offen', 'auf']);
	});
	it('Ging dafür nichts mehr hinaus, weil es eben schon jemand anders losschickte, gilt das zehn Sekunden. Rührt sich das Tor nicht, steht dann da, was es meldet', async () => {
		live_ = starten(haus('offen')).live;
		letzte().schickt('haus', haus('offen'));
		void live_.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		anfragen[0].antworten(200, { ok: true, fahrten: { 'cover.t': { ...unterwegs()['cover.t'], schon: true } } });
		await gleich();
		await vi.advanceTimersByTimeAsync(9500);
		expect([steht(), steht_da()]).toEqual([['offen', 'zu'], null]);
		await vi.advanceTimersByTimeAsync(700);
		expect([steht(), steht_da()]).toEqual([['offen', null], 'Garagentor steht offen.']);
	});
	it('Kam der Tipp zweimal an, und es ging der andere hinaus, ist er es trotzdem: „Stopp“ bleibt da, und niemand liest eine Meldung', async () => {
		live_ = starten(haus('offen')).live;
		letzte().schickt('haus', haus('offen'));
		const gut = live_.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		anfragen[0].antworten(409, { fehler: 'Garagentor: Das ging schon hinaus.', verfallen: 'doppelt' });
		expect(await gut).toBe(true);
		expect([steht(), steht_da()]).toEqual([['offen', 'zu'], null]);
		void live_.tun({ id: 'cover.t', was: 'stopp' });
		await gleich();
		anfragen[1].antworten(409, { fehler: 'Garagentor: Das ging schon hinaus.', verfallen: 'doppelt' });
		await gleich();
		expect([steht(), live_.haelt.has('cover.t'), steht_da()]).toEqual([['offen', 'zu'], true, null]);
	});
	it('Meldet Home Assistant einen Fehler, fährt es vielleicht trotzdem: Zehn Sekunden bleibt „Stopp“ noch da, dann ist Ruhe', async () => {
		live_ = starten(haus('offen')).live;
		letzte().schickt('haus', haus('offen'));
		void live_.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		anfragen[0].antworten(502, { fehler: 'Home Assistant meldet einen Fehler. Sieh nach, ob es trotzdem geklappt hat.', ungewiss: true });
		await gleich();
		expect([steht(), steht_da()]).toEqual([['offen', 'zu'], 'Home Assistant meldet einen Fehler. Sieh nach, ob es trotzdem geklappt hat.']);
		await vi.advanceTimersByTimeAsync(9000);
		expect(steht()).toEqual(['offen', 'zu']);
		await vi.advanceTimersByTimeAsync(1200);
		expect([steht(), steht_da()]).toEqual([['offen', null], null]);
	});
	it.each<[string, (a: Anfrage) => void, string]>([
		['reißt die Verbindung ab', (a) => a.abreissen(), 'Keine Verbindung zu Hus.'],
		['antwortet nur der Proxy davor', (a) => a.antworten(502, '<html>Bad Gateway</html>'), 'Hus antwortet nicht. Ob es ankam, ist noch unklar.'],
		['kommt nur die halbe Antwort an', (a) => a.antworten(200, '{"ok":tr'), 'Hus antwortet nicht. Ob es ankam, ist noch unklar.']
	])('Auf dem Rückweg %s: Vielleicht fährt es. „Stopp“ bleibt da, bis die Seite das ganze Haus neu gelesen hat, und nichts geht noch einmal hinaus', async (_, verloren, satz) => {
		live_ = starten(haus('offen')).live;
		letzte().schickt('haus', haus('offen'));
		void live_.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		verloren(anfragen[0]);
		await gleich();
		expect([steht(), steht_da(), Quelle.alle.length]).toEqual([['offen', 'zu'], satz, 2]);
		await vi.advanceTimersByTimeAsync(20_000);
		expect(steht(), 'Das Haus kam noch nicht').toEqual(['offen', 'zu']);
		letzte().schickt('haus', h([{ ...tor('offen'), faehrt: 'zu' }]));
		expect(steht(), 'Es fährt wirklich').toEqual(['offen', 'zu']);
		meldet({ faehrt: null });
		expect([steht(), anfragen.filter((a) => a.koerper.was).length]).toEqual([['offen', null], 1]);
	});
	it('Kam es nicht an, ist es zehn Sekunden nach der verlorenen Antwort wieder wie vorher', async () => {
		live_ = starten(haus('offen')).live;
		letzte().schickt('haus', haus('offen'));
		void live_.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		anfragen[0].abreissen();
		await gleich();
		letzte().schickt('haus', haus('offen'));
		await vi.advanceTimersByTimeAsync(9500);
		expect(steht()).toEqual(['offen', 'zu']);
		await vi.advanceTimersByTimeAsync(700);
		expect(steht()).toEqual(['offen', null]);
	});
	it('Hat Home Assistant es abgelehnt, ist gleich wieder alles wie vorher', async () => {
		live_ = starten(haus('offen')).live;
		void live_.tun({ id: 'cover.t', was: 'zu' });
		await gleich();
		anfragen[0].antworten(502, { fehler: 'Home Assistant hat das nicht angenommen.' });
		await gleich();
		expect(steht()).toEqual(['offen', null]);
	});
});

describe('Lamellen', () => {
	const eins = (n: number, werte: object = {}) => g(`cover.r${n}`, 'rollladen', { raum: 'x', pos: 0, faehrt: null, neigung: 0, neigbar: 'genau', lang: `Raffstore ${n}`, ...werte });
	const zimmer = (...l: Haus['geraete'][string][]) => h(l, [r('x')]);
	const los = (...l: Haus['geraete'][string][]) => {
		const { live } = starten(zimmer(...l));
		letzte().schickt('haus', zimmer(...l));
		return live;
	};
	const meldet = (...l: Haus['geraete'][string][]) => letzte().schickt('aenderung', { geraete: l });
	const wie = (live: Live, n = 1) => (({ neigung, faehrt, ziel }) => [neigung, faehrt, ziel])(live.haus.geraete[`cover.r${n}`]);
	const warten = async (ms: number) => {
		for (let i = 0; i < ms / 20_000; i++) {
			await vi.advanceTimersByTimeAsync(20_000);
			letzte().schickt('puls', Date.now(), Date.now());
		}
	};

	it('stehen gleich dort, wo der Finger losließ, ohne dass der Behang aussieht, als führe er', async () => {
		const live = los(eins(1));
		void live.tun({ id: 'cover.r1', was: 'neigung', wert: 40 });
		expect(wie(live)).toEqual([40, null, undefined]);
		await gleich();
		expect(anfragen[0].koerper).toEqual({ id: 'cover.r1', was: 'neigung', wert: 40 });
		anfragen[0].antworten(200, { ok: true, fahrten: {} });
		await gleich();
		expect(wie(live), 'Angenommen ist noch nicht gemeldet').toEqual([40, null, undefined]);
		meldet(eins(1, { neigung: 41 }));
		expect(wie(live)).toEqual([41, null, undefined]);
		await warten(80_000);
		expect(steht_da()).toBeNull();
	});
	it('rührt sich nichts, stehen sie wieder wie davor, und Hus sagt es', async () => {
		const live = los(eins(1));
		void live.tun({ id: 'cover.r1', was: 'neigung', wert: 40 });
		await gleich();
		anfragen[0].antworten(200, { ok: true, fahrten: {} });
		await warten(80_000);
		expect([wie(live), steht_da()]).toEqual([[0, null, undefined], 'Raffstore 1 hat nicht reagiert.']);
	});
	it('lehnt Home Assistant es ab, stehen sie sofort wieder wie davor', async () => {
		const live = los(eins(1));
		void live.tun({ id: 'cover.r1', was: 'neigung', wert: 40 });
		await gleich();
		anfragen[0].antworten(502, { fehler: 'Home Assistant hat das nicht angenommen.' });
		await gleich();
		expect([wie(live), steht_da()]).toEqual([[0, null, undefined], 'Home Assistant hat das nicht angenommen.']);
	});
	it.each([['sagt er nie, wie sie stehen', { neigung: null }], ['nimmt Home Assistant es nur an', { vermutet: 'offen' }]])('%s, heißt es auch nicht „hat nicht reagiert“', async (_, werte) => {
		const live = los(eins(1, werte));
		const davor = wie(live);
		void live.tun({ id: 'cover.r1', was: 'neigung', wert: 40 });
		await gleich();
		anfragen[0].antworten(200, { ok: true, fahrten: {} });
		await gleich();
		expect(wie(live)).toEqual([40, null, undefined]);
		await warten(80_000);
		expect([wie(live), steht_da()]).toEqual([davor, null]);
	});
	it('im ganzen Raum nennt der Auftrag die, die es können', async () => {
		const live = los(eins(1), eins(2, { neigbar: 'ganz' }), eins(3, { neigung: undefined, neigbar: undefined }), eins(4, { weg: true }));
		void live.tun({ id: 'raum:x', was: 'neigung', wert: 40 });
		void live.tun({ id: 'raum:x', was: 'neigung', wert: 100 });
		await gleich();
		expect(anfragen.map((a) => a.koerper.ziele)).toEqual([['cover.r1'], ['cover.r1', 'cover.r2']]);
	});
	it('wer es im ganzen Raum noch einmal versucht, liest nicht weiter „haben nicht reagiert“', async () => {
		const live = los(eins(1), eins(2));
		void live.tun({ id: 'raum:x', was: 'neigung', wert: 40 });
		await gleich();
		anfragen[0].antworten(200, { ok: true, fahrten: {} });
		await warten(80_000);
		expect(steht_da()).toBe('Raffstore 1 und 1 mehr haben nicht reagiert.');
		void live.tun({ id: 'raum:x', was: 'neigung', wert: 60 });
		expect(steht_da()).toBeNull();
	});
	it('drehen sich im Raum nur Lamellen, ist ein neuer Wert auch die Antwort auf „Stopp“. Mit einem Behang darin sagt er darüber nichts', async () => {
		const nur = (n: number) => eins(n, { nur_lamellen: true, ohne_stellung: true, faehrt: 'auf', neigung: 50 });
		for (const [zweiter, haelt] of [[nur(2), false], [eins(2, { pos: 50, faehrt: 'zu' }), true]] as const) {
			const live = los(nur(1), zweiter);
			void live.tun({ id: 'raum:x', was: 'stopp' });
			expect(live.haelt.has('raum:x')).toBe(true);
			void live.tun({ id: 'raum:x', was: 'neigung', wert: 20 });
			expect(live.haelt.has('raum:x'), String(haelt)).toBe(haelt);
		}
	});
	it('gestellt, während der Behang noch fährt: „Stopp“ bleibt da, und danach gilt, was gemeldet wird', async () => {
		const live = los(eins(1, { pos: 100, neigung: 100 }));
		void live.tun({ id: 'cover.r1', was: 'pos', wert: 0 });
		await gleich();
		anfragen[0].antworten(200, { ok: true, fahrten: { 'cover.r1': { meldet: true, nach: { 'cover.r1': 2 } } } });
		await gleich();
		void live.tun({ id: 'cover.r1', was: 'neigung', wert: 40 });
		expect(wie(live)).toEqual([40, 'zu', 0]);
		await gleich();
		anfragen[1].antworten(200, { ok: true, fahrten: {} });
		await gleich();
		meldet(eins(1, { pos: 60, faehrt: 'zu', neigung: 100, fahrten: { 'cover.r1': 2.5 } }));
		expect(wie(live)).toEqual([40, 'zu', 0]);
		meldet(eins(1, { pos: 0, neigung: 0, fahrten: { 'cover.r1': 3 } }));
		expect([wie(live), steht_da()], 'Ganz unten schloss er sie wieder').toEqual([[0, null, undefined], null]);
	});
	it('ging nur das mit den Lamellen nicht, fährt der Behang weiter, und an ihnen steht wieder, was gemeldet ist', async () => {
		const live = los(eins(1, { pos: 100, neigung: 100 }));
		void live.tun({ id: 'cover.r1', was: 'pos', wert: 0 });
		void live.tun({ id: 'cover.r1', was: 'neigung', wert: 40 });
		await gleich();
		anfragen[1].antworten(400, { fehler: 'Das geht bei Raffstore 1 nicht.' });
		await gleich();
		expect([wie(live), steht_da()]).toEqual([[100, 'zu', 0], 'Das geht bei Raffstore 1 nicht.']);
	});
	it('scheitert „Stopp“, steht das auch dann da, wenn jemand danach schon die Lamellen stellte', async () => {
		const live = los(eins(1, { pos: 60, faehrt: 'zu' }));
		void live.tun({ id: 'cover.r1', was: 'stopp' });
		void live.tun({ id: 'cover.r1', was: 'neigung', wert: 40 });
		expect(live.haelt.has('cover.r1')).toBe(true);
		await gleich();
		anfragen[1].antworten(200, { ok: true, fahrten: {} });
		anfragen[0].antworten(502, { fehler: '„Stopp“ kam bei Raffstore 1 nicht an.', ungewiss: true });
		await gleich();
		expect([steht_da(), live.haelt.has('cover.r1'), wie(live)[1]]).toEqual(['„Stopp“ kam bei Raffstore 1 nicht an.', false, 'zu']);
	});
	it('hat er nur Lamellen, sind „Auf“ und der Schieber eine Fahrt, die sich anhalten lässt', async () => {
		const nur = (werte: object = {}) => eins(1, { nur_lamellen: true, ohne_stellung: true, ...werte });
		const live = los(nur());
		void live.tun({ id: 'cover.r1', was: 'pos', wert: 100 });
		expect(wie(live)).toEqual([100, 'auf', undefined]);
		await gleich();
		anfragen[0].antworten(200, { ok: true, fahrten: { 'cover.r1': { meldet: true, nach: { 'cover.r1': 2 } } } });
		await gleich();
		meldet(nur({ neigung: 50, faehrt: 'auf', fahrten: { 'cover.r1': 2.5 } }));
		expect(wie(live), 'Das Band bleibt, wo es hin soll').toEqual([100, 'auf', undefined]);
		void live.tun({ id: 'cover.r1', was: 'neigung', wert: 20 });
		expect(wie(live)).toEqual([20, 'zu', undefined]);
		await gleich();
		anfragen[1].antworten(200, { ok: true, fahrten: { 'cover.r1': { meldet: true, nach: { 'cover.r1': 3 } } } });
		await gleich();
		meldet(nur({ neigung: 60, fahrten: { 'cover.r1': 3 } }));
		meldet(nur({ neigung: 20, fahrten: { 'cover.r1': 4 } }));
		expect([wie(live), steht_da()]).toEqual([[20, null, undefined], null]);
	});
});

describe('Rollläden für den ganzen Raum', () => {
	const laden = (n: number, werte: object = {}) => g(`cover.r${n}`, 'rollladen', { raum: 'x', pos: 100, faehrt: null, lang: `Rollladen ${n}`, ...(n === 2 ? { tuer: 'binary_sensor.t' } : {}), ...werte });
	const zimmer = (...l: Haus['geraete'][string][]) => h([...l, g('binary_sensor.t', 'oeffnung', { stand: 'offen', lang: 'Terrassentür' })], [r('x')]);
	it('nennen, um welche es beim Tippen ging, und „Stopp“ nimmt alle zurück', async () => {
		const { live } = starten(zimmer(laden(1), laden(2), laden(3)));
		void live.tun({ id: 'raum:x', was: 'pos', wert: 0 });
		await gleich();
		expect(anfragen[0].koerper).toEqual({ id: 'raum:x', was: 'pos', wert: 0, ziele: ['cover.r1', 'cover.r3'] });
		expect([1, 2, 3].map((n) => live.haus.geraete[`cover.r${n}`].faehrt)).toEqual(['zu', null, 'zu']);
		void live.tun({ id: 'raum:x', was: 'stopp' });
		await gleich();
		// Der erste kam noch nicht los, der dritte meldet gleich selbst, dass er steht.
		anfragen[1].antworten(200, { ok: true, fahrten: { 'cover.r3': { meldet: true, nach: { 'cover.r3': 0 } } } });
		await gleich();
		const wie = () => [1, 2, 3].map((n) => [live.haus.geraete[`cover.r${n}`].faehrt, live.haus.geraete[`cover.r${n}`].ziel]);
		expect([wie(), live.haelt.has('raum:x')]).toEqual([[[null, undefined], [null, undefined], ['zu', 0]], true]);
		letzte().schickt('aenderung', { geraete: [laden(3, { pos: 90, faehrt: 'zu', fahrten: { 'cover.r3': 0.5 } })] });
		letzte().schickt('aenderung', { geraete: [laden(3, { pos: 88, fahrten: { 'cover.r3': 1 } })] });
		expect([wie(), live.haelt.size]).toEqual([Array(3).fill([null, undefined]), 0]);
	});
	it('Ließ der Server einen stehen, weil die Tür davor inzwischen aufging, fährt er auch auf der Seite nicht', async () => {
		const { live } = starten(zimmer(laden(1), laden(3)));
		letzte().schickt('haus', zimmer(laden(1), laden(3)));
		void live.tun({ id: 'raum:x', was: 'pos', wert: 0 });
		await gleich();
		anfragen[0].antworten(200, { ok: true, fahrten: { 'cover.r1': { meldet: true, nach: { 'cover.r1': 2 } } } });
		await gleich();
		expect([1, 3].map((n) => live.haus.geraete[`cover.r${n}`].faehrt)).toEqual(['zu', null]);
	});
	it('Meldet einer länger als 75 Sekunden, dass er fährt, steht nur noch das da, und die Seite stellt sich dafür keinen Wecker mehr', async () => {
		const { live } = starten(zimmer(laden(1)));
		letzte().schickt('haus', zimmer(laden(1)));
		void live.tun({ id: 'cover.r1', was: 'pos', wert: 0 });
		await gleich();
		anfragen[0].antworten(200, { ok: true, fahrten: { 'cover.r1': { meldet: true, nach: { 'cover.r1': 2 } } } });
		letzte().schickt('aenderung', { geraete: [laden(1, { pos: 60, faehrt: 'zu' })] });
		const steht = () => [live.haus.geraete['cover.r1'].faehrt, live.haus.geraete['cover.r1'].ziel];
		const puls = async (ms: number) => {
			for (let i = 0; i < ms / 20_000; i++) {
				await vi.advanceTimersByTimeAsync(20_000);
				letzte().schickt('puls', Date.now(), Date.now());
			}
		};
		await puls(60_000);
		expect(steht()).toEqual(['zu', 0]);
		await puls(20_000);
		expect(steht()).toEqual(['zu', undefined]);
		const wecker = vi.spyOn(globalThis, 'setTimeout');
		await vi.advanceTimersByTimeAsync(9000);
		expect(wecker.mock.calls.length).toBe(0);
		wecker.mockRestore();
	});
	it('Wer einen fahrenden umkehren lässt, sieht das sofort, auch wenn er erst noch die alte Richtung meldet', async () => {
		const { live } = starten(zimmer(laden(1, { pos: 60, faehrt: 'zu' })));
		letzte().schickt('haus', zimmer(laden(1, { pos: 60, faehrt: 'zu' })));
		void live.tun({ id: 'cover.r1', was: 'pos', wert: 100 });
		const steht = () => [live.haus.geraete['cover.r1'].faehrt, live.haus.geraete['cover.r1'].ziel];
		const meldet = (pos: number, faehrt: string | null, nr: number) => letzte().schickt('aenderung', { geraete: [laden(1, { pos, faehrt, fahrten: { 'cover.r1': nr } })] });
		expect(steht()).toEqual(['auf', 100]);
		meldet(55, 'zu', 2.5);
		await gleich();
		anfragen[0].antworten(200, { ok: true, fahrten: { 'cover.r1': { meldet: true, nach: { 'cover.r1': 3 } } } });
		await gleich();
		meldet(55, null, 3);
		expect(steht()).toEqual(['auf', 100]);
		meldet(60, 'auf', 3.5);
		expect(steht()).toEqual(['auf', 100]);
		meldet(80, null, 4);
		expect(steht()).toEqual([null, undefined]);
	});
	it.each([['davor'], ['danach']])('„Stopp“ und gleich wieder „Zu“: Er hält erst, dann fährt er weiter, und die ganze Zeit steht „Stopp“ da. Der Halt kommt %s, vor oder nach der Antwort', async (wann) => {
		const eins = (werte: object, nr: number) => laden(1, { pos: 60, ...werte, fahrten: { 'cover.r1': nr } });
		const { live } = starten(zimmer(eins({ faehrt: 'zu' }, 4.5)));
		letzte().schickt('haus', zimmer(eins({ faehrt: 'zu' }, 4.5)));
		const steht = () => [live.haus.geraete['cover.r1'].faehrt, live.haus.geraete['cover.r1'].ziel];
		const meldet = (werte: object, nr: number) => letzte().schickt('aenderung', { geraete: [eins(werte, nr)] });
		void live.tun({ id: 'cover.r1', was: 'stopp' });
		void live.tun({ id: 'cover.r1', was: 'pos', wert: 0 });
		await gleich();
		meldet({ pos: 58, faehrt: 'zu' }, 4.5);
		if (wann === 'davor') meldet({ pos: 55 }, 5);
		expect(steht()).toEqual(['zu', 0]);
		anfragen[1].antworten(200, { ok: true, fahrten: { 'cover.r1': { meldet: true, nach: { 'cover.r1': 5 } } } });
		await gleich();
		if (wann === 'danach') meldet({ pos: 55 }, 5);
		expect(steht(), 'Er fährt wieder, sagt es aber noch nicht').toEqual(['zu', 0]);
		meldet({ pos: 50, faehrt: 'zu' }, 5.5);
		expect(steht()).toEqual(['zu', 0]);
		meldet({ pos: 30 }, 6);
		expect(steht(), 'Jemand anders hat ihn angehalten').toEqual([null, undefined]);
	});
	it('Kommt er an der Stelle vorbei, während der Tipp noch im Netz hängt, ist der damit nicht erledigt', async () => {
		const eins = (pos: number, nr: number) => laden(1, { pos, fahrten: { 'cover.r1': nr } });
		const { live } = starten(zimmer(eins(50, 4)));
		letzte().schickt('haus', zimmer(eins(50, 4)));
		const faehrt = () => !!live.haus.geraete['cover.r1'].faehrt;
		void live.tun({ id: 'cover.r1', was: 'pos', wert: 30 });
		await gleich();
		letzte().schickt('aenderung', { geraete: [eins(30, 5)] });
		expect(faehrt(), 'Er steht dort').toBe(false);
		letzte().schickt('aenderung', { geraete: [eins(10, 6)] });
		expect(faehrt(), 'Jemand holte ihn weiter herunter, und der Tipp kommt erst noch an').toBe(true);
		anfragen[0].antworten(200, { ok: true, fahrten: { 'cover.r1': { meldet: true, nach: { 'cover.r1': 6 } } } });
		await gleich();
		expect(faehrt()).toBe(true);
		letzte().schickt('aenderung', { geraete: [eins(30, 7)] });
		expect(faehrt()).toBe(false);
	});
	it('Stellt ihn jemand genau dorthin, wo er gerade ist, fährt er darüber hinaus und kommt zurück. „Stopp“ steht dabei die ganze Zeit da', async () => {
		const eins = (werte: object, nr: number) => laden(1, { pos: 10, ...werte, fahrten: { 'cover.r1': nr } });
		const { live } = starten(zimmer(eins({ faehrt: 'zu' }, 4.5)));
		letzte().schickt('haus', zimmer(eins({ faehrt: 'zu' }, 4.5)));
		void live.tun({ id: 'cover.r1', was: 'pos', wert: 10 });
		await gleich();
		expect(live.haus.geraete['cover.r1'].faehrt).toBe('zu');
		anfragen[0].antworten(200, { ok: true, fahrten: { 'cover.r1': { meldet: true, nach: { 'cover.r1': 5 } } } });
		await gleich();
		letzte().schickt('aenderung', { geraete: [eins({ pos: 0, faehrt: null }, 5)] });
		expect(live.haus.geraete['cover.r1'].faehrt, 'Er sagt es noch nicht').toBe('auf');
	});
	it('Unterwegs zeigt ein Rollladen, was er meldet, und das Ziel bleibt, bis er steht', async () => {
		const { live } = starten(zimmer(laden(1)));
		letzte().schickt('haus', zimmer(laden(1)));
		void live.tun({ id: 'cover.r1', was: 'pos', wert: 0 });
		await gleich();
		anfragen[0].antworten(200, { ok: true });
		await gleich();
		const steht = () => [live.haus.geraete['cover.r1'].pos, live.haus.geraete['cover.r1'].faehrt, live.haus.geraete['cover.r1'].ziel];
		letzte().schickt('aenderung', { geraete: [laden(1, { pos: 60, faehrt: 'zu' })] });
		expect(steht()).toEqual([60, 'zu', 0]);
		letzte().schickt('aenderung', { geraete: [laden(1, { pos: 40, faehrt: null })] });
		expect(steht(), 'Jemand anders hat ihn angehalten').toEqual([40, null, undefined]);
	});
});

/* ---------- Alles kommt, nur zu spät ---------- */

describe('Stockt die Leitung und liefert alles nach, nur zu spät,', () => {
	const wieder = async (weg = 6500) => {
		Object.assign(document, { visibilityState: 'hidden' });
		document.dispatchEvent(new Event('visibilitychange'));
		await vi.advanceTimersByTimeAsync(weg);
		Object.assign(document, { visibilityState: 'visible' });
		document.dispatchEvent(new Event('visibilitychange'));
	};
	const stand = (live: Live) => [live.steht, live.sicher, live.haus.geraete['cover.t'].stand];
	it('bleibt nach dem Aufwachen das Band stehen, und nichts gilt als sicher, bis etwas von eben kommt', async () => {
		const { live } = starten();
		letzte().schickt('haus', haus('zu'), Date.now());
		await wieder();
		const los = Date.now();
		await vi.advanceTimersByTimeAsync(4500);
		expect(stand(live)).toEqual([false, false, 'zu']);
		await vi.advanceTimersByTimeAsync(3500);
		letzte().schickt('uhr', los, los);
		letzte().schickt('haus', haus('zu'), los);
		expect(stand(live)).toEqual([false, false, 'zu']);
		// Wie spät es ist, sagt ihr die Leitung nicht. Sie fragt einmal nach, nicht bei jedem Ereignis.
		letzte().schickt('aenderung', { geraete: [tor('offen')] }, los + 1000);
		expect(anfragen.map((a) => a.weg)).toEqual(['/gesundheit']);
		anfragen[0].antworten(200, {}, { [ZEIT_KOPF]: String(Date.now()) });
		await gleich();
		expect(stand(live), 'Sieben Sekunden alt').toEqual([false, false, 'offen']);
		letzte().schickt('puls', Date.now() - 200, Date.now() - 200);
		expect(stand(live)).toEqual([true, true, 'offen']);
	});
	it('mit gutem Netz ist beim Aufwachen sofort alles sicher, ohne dass jemand nachfragt', async () => {
		const { live } = starten();
		await wieder();
		expect(stand(live)).toEqual([true, false, 'zu']);
		await vi.advanceTimersByTimeAsync(150);
		letzte().schickt('uhr', Date.now() - 40, Date.now() - 40);
		letzte().schickt('haus', haus('offen'), Date.now() - 40);
		expect([stand(live), anfragen.length]).toEqual([[true, true, 'offen'], 0]);
	});
	it('kam die Leitung nur langsam zustande, klärt es die Nachfrage', async () => {
		const { live } = starten();
		await wieder();
		await vi.advanceTimersByTimeAsync(5000);
		letzte().schickt('uhr', Date.now() - 40, Date.now() - 40);
		letzte().schickt('haus', haus('offen'), Date.now() - 40);
		expect(live.sicher).toBe(false);
		await vi.advanceTimersByTimeAsync(80);
		anfragen[0].antworten(200, {}, { [ZEIT_KOPF]: String(Date.now() - 40) });
		await gleich();
		expect(stand(live)).toEqual([true, true, 'offen']);
	});
	it('kommt auch darauf keine brauchbare Antwort, fragt sie von selbst wieder: erst nach einer Sekunde, dann immer seltener, und nicht bei jedem Ereignis', async () => {
		const { live } = starten();
		await wieder();
		await vi.advanceTimersByTimeAsync(5000);
		const los = Date.now();
		const gefragt: number[] = [];
		while (Date.now() - los < 40_000) {
			letzte().schickt('haus', haus('offen'), Date.now() - 200);
			if (anfragen.length > gefragt.length) {
				gefragt.push(Math.round((Date.now() - los) / 1000));
				anfragen.at(-1)!.antworten(502);
			}
			await vi.advanceTimersByTimeAsync(100);
		}
		expect([gefragt, stand(live)]).toEqual([[0, 1, 3, 7, 15, 25, 35], [false, false, 'offen']]);
		// Sobald eine durchkommt, ist alles sicher. Darauf, dass sich am Haus etwas tut, wartet sie nicht.
		while (anfragen.length === gefragt.length) await vi.advanceTimersByTimeAsync(100);
		anfragen.at(-1)!.antworten(200, {}, { [ZEIT_KOPF]: String(Date.now()) });
		await gleich();
		expect(stand(live)).toEqual([true, true, 'offen']);
		await vi.advanceTimersByTimeAsync(30_000);
		expect(anfragen.length).toBe(gefragt.length + 1);
	});
	it('hängt die Frage, fragt sie daneben noch einmal, und die späte Antwort auf die erste schadet nicht', async () => {
		const { live } = starten();
		await wieder();
		await vi.advanceTimersByTimeAsync(5000);
		letzte().schickt('haus', haus('offen'), Date.now() - 40);
		await vi.advanceTimersByTimeAsync(4100);
		expect([anfragen.length, live.sicher]).toEqual([2, false]);
		anfragen[0].antworten(200, {}, { [ZEIT_KOPF]: String(Date.now() - 4000) });
		await gleich();
		expect(live.sicher, 'Die war vier Sekunden unterwegs').toBe(false);
		anfragen[1].antworten(200, {}, { [ZEIT_KOPF]: String(Date.now() - 30) });
		await gleich();
		expect(stand(live)).toEqual([true, true, 'offen']);
	});
	it('kommt auf einer stillen Leitung ein einzelnes Ereignis zu spät, sieht sie gleich nach, statt bis zum nächsten Puls „Keine Verbindung“ zu zeigen', async () => {
		const { live } = starten();
		letzte().schickt('haus', haus('zu'), Date.now());
		await vi.advanceTimersByTimeAsync(10_000);
		letzte().schickt('aenderung', { geraete: [g('light.a', 'licht', { an: false })] }, Date.now() - 3600);
		await vi.advanceTimersByTimeAsync(1100);
		expect(Quelle.alle.length).toBe(2);
		letzte().schickt('uhr', Date.now() - 40, Date.now() - 40);
		letzte().schickt('haus', haus('offen'), Date.now() - 40);
		await vi.advanceTimersByTimeAsync(8000);
		expect([stand(live), Quelle.alle.length]).toEqual([[true, true, 'offen'], 2]);
	});
	it('kommt gleich danach eins rechtzeitig, bleibt es bei dieser Leitung', async () => {
		const { live } = starten();
		letzte().schickt('haus', haus('zu'), Date.now());
		await vi.advanceTimersByTimeAsync(10_000);
		letzte().schickt('aenderung', { geraete: [tor('offen')] }, Date.now() - 3600);
		await vi.advanceTimersByTimeAsync(300);
		letzte().schickt('aenderung', { geraete: [tor('zu')] }, Date.now() - 50);
		await vi.advanceTimersByTimeAsync(15_000);
		expect([stand(live), Quelle.alle.length]).toEqual([[true, true, 'zu'], 1]);
	});
	it('ist jede neue Leitung genauso langsam, holt sie sie immer seltener neu', async () => {
		const { live } = starten();
		letzte().schickt('haus', haus('zu'), Date.now());
		await vi.advanceTimersByTimeAsync(10_000);
		letzte().schickt('puls', Date.now() - 5000, Date.now() - 5000);
		const pausen: number[] = [];
		for (let i = 0; i < 6; i++) {
			const [davor, seit] = [Quelle.alle.length, Date.now()];
			while (Quelle.alle.length === davor) await vi.advanceTimersByTimeAsync(100);
			pausen.push(Math.round((Date.now() - seit) / 1000));
			const los = Date.now();
			await vi.advanceTimersByTimeAsync(5000);
			letzte().schickt('haus', haus('offen'), los);
		}
		expect([pausen, live.steht]).toEqual([[1, 2, 4, 8, 10, 10], false]);
	});
	it('verbindet sich der Browser nach dem Aufwachen erst beim zweiten Mal, zählt die Zeit ab da', async () => {
		const { live } = starten();
		await wieder();
		await vi.advanceTimersByTimeAsync(2000);
		letzte().readyState = 0;
		letzte().onerror!();
		await vi.advanceTimersByTimeAsync(2100);
		letzte().readyState = 1;
		letzte().schickt('uhr', Date.now() - 40, Date.now() - 40);
		letzte().schickt('haus', haus('offen'), Date.now() - 40);
		expect([live.sicher, anfragen.length]).toEqual([true, 0]);
	});
	it('reißt sie ab und verbindet sich von selbst neu, räumt die Uhrzeit allein nichts weg, sondern erst das ganze Haus', async () => {
		const { live } = starten();
		letzte().schickt('haus', haus('zu'), Date.now());
		expect(stand(live)).toEqual([true, true, 'zu']);
		letzte().readyState = 0;
		letzte().onerror!();
		expect(stand(live), 'Was da steht, ist von davor').toEqual([true, false, 'zu']);
		await vi.advanceTimersByTimeAsync(4500);
		letzte().readyState = 1;
		const los = Date.now();
		letzte().schickt('uhr', los, los);
		expect(stand(live)).toEqual([false, false, 'zu']);
		await vi.advanceTimersByTimeAsync(8000);
		letzte().schickt('haus', haus('offen'), los);
		expect(stand(live), 'Und das muss von eben sein').toEqual([false, false, 'offen']);
		letzte().schickt('puls', Date.now(), Date.now());
		expect(stand(live)).toEqual([true, true, 'offen']);
	});
	it('stockt sie mitten am Tag, steht nach vier Sekunden da, dass der Stand alt sein kann', async () => {
		const { live } = starten();
		letzte().schickt('haus', haus('zu'), Date.now());
		await vi.advanceTimersByTimeAsync(20_000);
		letzte().schickt('puls', Date.now() - 8000, Date.now() - 8000);
		expect(live.steht).toBe(true);
		await vi.advanceTimersByTimeAsync(4100);
		expect(live.steht).toBe(false);
	});
	it('aus dem Verlauf des Browsers geholt, ist der Stand auch erst mit dem ganzen Haus sicher', async () => {
		const { live } = starten();
		window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
		expect([live.sicher, Quelle.alle.length]).toEqual([false, 2]);
		aufraeumen();
		vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'back_forward' }] as never);
		const alt = starten().live;
		expect(alt.sicher).toBe(false);
		letzte().schickt('haus', haus('offen'), Date.now());
		expect(alt.sicher).toBe(true);
	});
});

/* ---------- Was VoiceOver hört ---------- */

describe('Zu Tor und Schloss ist nur zu hören, was Home Assistant meldet (lib/zugang_ansage.svelte.ts),', () => {
	const schloss = (werte: object) => g('lock.a', 'schloss', { lang: 'Garagentür', tuer: 'b.a', ...werte });
	const kontakt = g('b.a', 'oeffnung', { lang: 'Garagentür', form: 'tuer', stand: 'zu' });
	const offen = () => h([tor('offen'), schloss({ zu: false }), kontakt, g('light.a', 'licht', { an: true })]);
	/** Svelte ruft einen Effekt nach jeder Änderung auf. */
	let effekte: (() => void)[];
	const dann = () => effekte.forEach((f) => f());
	const meldet = (...geraete: object[]) => (letzte().schickt('aenderung', { geraete }, Date.now()), dann());
	const antwortet = async (status: number, daten: object = { ok: true }) => (anfragen.at(-1)!.antworten(status, daten), await gleich(), dann());
	const tippt = async (live: Live, id: string, was: string) => (void live.tun({ id, was }), await gleich(), dann());
	const sicht = (visibilityState: string) => (Object.assign(document, { visibilityState }), document.dispatchEvent(new Event('visibilitychange')));
	function mithoeren() {
		[effekte, gesagt.length] = [[], 0];
		vi.stubGlobal('$effect', (f: () => void) => (effekte.push(f), f()));
		const { live } = starten(offen());
		letzte().schickt('haus', offen(), Date.now());
		zugaenge_ansagen(live);
		return live;
	}
	it('auch wenn der Knopf schon mit dem Tipp „Stopp“ zeigt', async () => {
		const live = mithoeren();
		await tippt(live, 'cover.t', 'zu');
		expect([live.haus.geraete['cover.t'].faehrt, gesagt]).toEqual(['zu', []]);
		await antwortet(200);
		expect(gesagt, 'Angenommen ist nicht geschehen').toEqual([]);
		meldet({ ...tor('offen'), faehrt: 'zu' });
		meldet(tor('zu'));
		expect(gesagt).toEqual(['Garagentor schließt gerade.', 'Garagentor zu.']);
	});
	it('auch wenn es nach einem Fehler noch zehn Sekunden so aussieht, als führe es', async () => {
		const live = mithoeren();
		await tippt(live, 'cover.t', 'zu');
		await antwortet(502, { fehler: 'Home Assistant meldet einen Fehler.', ungewiss: true });
		expect([live.haus.geraete['cover.t'].faehrt, gesagt]).toEqual(['zu', []]);
		await vi.advanceTimersByTimeAsync(11_000);
		dann();
		expect([live.haus.geraete['cover.t'].faehrt ?? null, gesagt]).toEqual([null, []]);
	});
	it('„abgeschlossen“ erst mit dem Riegel', async () => {
		const live = mithoeren();
		await tippt(live, 'lock.a', 'ab');
		await antwortet(200);
		expect(gesagt).toEqual([]);
		meldet(schloss({ zu: false, faehrt: 'zu' }));
		meldet(schloss({ zu: true }));
		expect(gesagt).toEqual(['Garagentür schließt ab.', 'Garagentür abgeschlossen.']);
	});
	it('und nach einer Pause erst, wenn das ganze Haus wieder da ist. Altes aus einer stockenden Leitung zählt nicht', async () => {
		const live = mithoeren();
		await tippt(live, 'cover.t', 'zu');
		await antwortet(200);
		meldet({ ...tor('offen'), faehrt: 'zu' });
		sicht('hidden');
		await vi.advanceTimersByTimeAsync(6500);
		sicht('visible');
		await vi.advanceTimersByTimeAsync(8000);
		const los = Date.now() - 8000;
		letzte().schickt('uhr', los, los);
		letzte().schickt('haus', h([tor('zu'), schloss({ zu: false }), kontakt]), los);
		dann();
		expect([live.bestaetigt.geraete['cover.t'].stand, live.sicher, gesagt]).toEqual(['zu', false, ['Garagentor schließt gerade.']]);
		anfragen.at(-1)!.antworten(200, {}, { [ZEIT_KOPF]: String(Date.now()) });
		await gleich();
		letzte().schickt('puls', Date.now(), Date.now());
		dann();
		expect([live.sicher, gesagt]).toEqual([true, ['Garagentor schließt gerade.', 'Garagentor zu.']]);
	});
	it('auch mitten am Tag: Steht „Keine Verbindung“ da, bleibt es still, bis wieder etwas von eben kommt', async () => {
		const live = mithoeren();
		await vi.advanceTimersByTimeAsync(20_000);
		await tippt(live, 'cover.t', 'zu');
		await antwortet(200);
		letzte().schickt('puls', Date.now() - 8000, Date.now() - 8000);
		await vi.advanceTimersByTimeAsync(4100);
		// Inzwischen hat sie die Leitung neu geholt, und die stockt genauso.
		letzte().schickt('haus', h([tor('zu'), schloss({ zu: false }), kontakt]), Date.now() - 3050);
		dann();
		expect([live.steht, live.bestaetigt.geraete['cover.t'].stand, gesagt]).toEqual([false, 'zu', []]);
		letzte().schickt('puls', Date.now(), Date.now());
		dann();
		expect([live.steht, gesagt]).toEqual([true, ['Garagentor zu.']]);
	});
});

it('Nach einer Pause wird geprüft, was offen stehen könnte. Wo Hus nur Licht kennt, gibt es nichts zu prüfen', () => {
	const lampe = g('light.a', 'licht', { an: true });
	for (const [l, geprueft] of [[[lampe], true], [[lampe, tor('zu')], false], [[g('b.f', 'oeffnung', { stand: 'zu' })], false], [[g('lock.a', 'schloss', { zu: true })], false]] as const) {
		const { live, stopp } = starten(h([...l]));
		live.sicher = false;
		expect(live.geprueft, l.map((x) => x.art).join()).toBe(geprueft);
		stopp();
	}
});

it('Die Seite geht nach der Uhr des Hauses. Sagt der Server unterwegs eine andere Zeitzone, gilt ab da die, und jede Uhrzeit rechnet neu', async () => {
	const { uhrzeit, zone_setzen } = await browser.laden<typeof import('#lib/zeit')>('/src/lib/zeit.ts');
	const um = () => uhrzeit(new Date('2027-07-12T20:30:00Z'));
	const { live } = starten({ ...haus('zu'), zeitzone: 'Europe/Lisbon' });
	expect(um()).toBe('21:30');
	const davor = live.jetzt;
	vi.advanceTimersByTime(1000);
	letzte().schickt('haus', { ...haus('zu'), zeitzone: 'Europe/Helsinki' });
	expect([um(), live.jetzt.getTime() > davor.getTime()]).toEqual(['23:30', true]);
	letzte().schickt('haus', haus('zu'));
	expect(um(), 'nennt eine ältere Fassung keine, bleibt sie').toBe('23:30');
	zone_setzen('Europe/Berlin');
});
