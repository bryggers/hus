/** Was die Oberfläche tut, wenn das Netz weg ist, und was sie vorwegnimmt. Die Leitung selbst: live.test.ts. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { vorab } from '#lib/vorab';
import { im_browser, kit } from './browser';
import { g, h } from './hilfe';

const browser = im_browser();
beforeEach(() => Object.assign(kit, { neu: 0, was: [] }));
afterEach(() => vi.unstubAllGlobals());

it('eine Heizung mit Zehntelschritten hat reagiert, wenn 21,7 zurückkommt, wo 21,700000000000003 hinausging', () => {
	const bad = g('climate.a', 'klima', { soll: 21.6, schritt: 0.1 });
	// So rechnet components/Thermostat.svelte.
	const wert = Math.round((21.6 + 0.1) / 0.1) * 0.1;
	const v = vorab(h([bad]), { id: bad.id, was: 'soll', wert })[bad.id];
	expect(wert).not.toBe(21.7);
	expect([v.fertig({ ...bad, soll: 21.7 }), v.fertig(bad)]).toEqual([true, false]);
});

describe('Ohne Hus', () => {
	beforeEach(() => {
		vi.stubGlobal('location', new URL('https://hus.test/jetzt'));
		vi.stubGlobal('window', { fetch: () => Promise.reject(new Error('Hier holt niemand etwas.')) });
	});
	const netz = () => browser.laden<typeof import('#lib/netz')>('/src/lib/netz.ts');
	it.each([
		['antwortet niemand', () => Promise.reject(new TypeError('Failed to fetch'))],
		['sagt ein Proxy 502', () => Promise.resolve(new Response('Bad Gateway', { status: 502 }))]
	])('%s: Die Seite holt nichts neu, sonst ersetzte SvelteKit sie', async (_, fetch) => {
		vi.stubGlobal('fetch', fetch);
		expect([await (await netz()).neu_laden(), kit.neu]).toEqual([false, 0]);
	});
	it('danach versucht sie es weiter, bis es gelingt: Nach einer Änderung stünde sonst das Alte da', async () => {
		vi.useFakeTimers();
		let da = false;
		vi.stubGlobal('fetch', () => (da ? Promise.resolve(new Response('ok')) : Promise.reject(new TypeError('Failed to fetch'))));
		try {
			expect(await (await netz()).neu_laden('app:einstellungen')).toBe(false);
			await vi.advanceTimersByTimeAsync(11_000);
			expect(kit.neu).toBe(0);
			da = true;
			await vi.advanceTimersByTimeAsync(5000);
			expect([kit.neu, kit.was]).toEqual([1, [undefined]]);
			await vi.advanceTimersByTimeAsync(60_000);
			expect(kit.neu).toBe(1);
		} finally {
			vi.useRealTimers();
		}
	});
	it('blieb unklar, ob etwas angelegt ist, wartet sie auf die Liste, so lange es dauert, sonst legte der zweite Tipp es noch einmal an', async () => {
		vi.useFakeTimers();
		let da = false;
		vi.stubGlobal('fetch', () => (da ? Promise.resolve(new Response('ok')) : Promise.reject(new TypeError('Failed to fetch'))));
		try {
			const { klaeren } = await netz();
			let [klar, egal, hier] = [false, false, true];
			void klaeren(() => true).then(() => (klar = true));
			void klaeren(() => hier).then(() => (egal = true));
			await vi.advanceTimersByTimeAsync(90_000);
			expect([klar, egal, kit.neu]).toEqual([false, false, 0]);
			hier = false;
			await vi.advanceTimersByTimeAsync(3100);
			expect([klar, egal]).toEqual([false, true]);
			da = true;
			await vi.advanceTimersByTimeAsync(3100);
			expect([klar, kit.neu]).toEqual([true, 1]);
			// Wer die Seite inzwischen verließ, bekommt sie trotzdem frisch.
			await vi.advanceTimersByTimeAsync(5000);
			expect(kit.neu).toBe(2);
		} finally {
			vi.useRealTimers();
		}
	});
	it('ist es da, holt sie, was gefragt ist', async () => {
		vi.stubGlobal('fetch', () => Promise.resolve(new Response('ok')));
		const { neu_laden } = await netz();
		expect([await neu_laden('app:protokoll'), await neu_laden(), kit.was]).toEqual([true, true, ['app:protokoll', undefined]]);
	});
	it('antwortet es auf eine Änderung nie, steht das nach 25 Sekunden da, und die Seite liest neu, statt noch einmal zu senden', async () => {
		vi.useFakeTimers();
		const gesendet: string[] = [];
		vi.stubGlobal('fetch', (weg: string, o: { method?: string; signal?: AbortSignal } = {}) => {
			gesendet.push(`${o.method ?? 'GET'} ${weg}`);
			if (o.method !== 'POST') return Promise.resolve(new Response('ok'));
			return new Promise((_, scheitert) => o.signal?.addEventListener('abort', () => scheitert(new DOMException('abgebrochen', 'AbortError'))));
		});
		const { aktion } = await browser.laden<typeof import('#lib/aktion')>('/src/lib/aktion.ts');
		const offen = (r: Promise<unknown>) => {
			let was: unknown = 'offen';
			void r.then((x) => (was = x));
			return () => was;
		};
		try {
			const name = offen(aktion('/einstellungen/anzeige?/setzen', { name: 'Ida' }));
			await vi.advanceTimersByTimeAsync(24_900);
			expect(name()).toBe('offen');
			await vi.advanceTimersByTimeAsync(200);
			expect(name()).toEqual({ ok: false, fehler: 'Hus antwortet nicht. Ob es ankam, ist noch unklar.', unklar: true });
			expect([gesendet, kit.neu]).toEqual([['POST /einstellungen/anzeige?/setzen', 'GET /gesundheit'], 1]);
			// Dabei fragt Hus Home Assistant oder den Anbieter mehrmals nacheinander, das darf länger dauern.
			const gruendlich = ['/einstellungen/home-assistant?/einlesen', '/einstellungen/home-assistant?/verbinden', '/einstellungen/anmeldung?/oidc'].map((ziel) => offen(aktion(ziel, {})));
			await vi.advanceTimersByTimeAsync(80_000);
			expect(gruendlich.map((was) => was())).toEqual(['offen', 'offen', 'offen']);
			await vi.advanceTimersByTimeAsync(10_100);
			for (const was of gruendlich) expect(was()).toMatchObject({ ok: false });
		} finally {
			vi.useRealTimers();
		}
	});
	it('lehnt Hus schon vor der Aktion ab, steht sein Satz da: zu groß, fremde Adresse, nicht mehr angemeldet', async () => {
		const { aktion } = await browser.laden<typeof import('#lib/aktion')>('/src/lib/aktion.ts');
		const sagt = async (daten: unknown, status: number) => {
			vi.stubGlobal('fetch', () => Promise.resolve(Response.json(daten, { status })));
			return aktion('/einstellungen/geraete?/laden', { datei: new Blob(['{}']) });
		};
		expect(await sagt({ fehler: 'Die Anfrage ist zu groß oder kam nicht ganz an.' }, 413)).toEqual({ ok: false, fehler: 'Die Anfrage ist zu groß oder kam nicht ganz an.' });
		expect(await sagt({ fehler: 'Nicht angemeldet.' }, 401)).toEqual({ ok: false, fehler: 'Nicht angemeldet.' });
		for (const seltsam of [{}, { fehler: 7 }, { type: 'error', error: { message: 'x' } }]) expect(await sagt(seltsam, 500)).toEqual({ ok: false, fehler: 'Das ging nicht.' });
	});
	it('Abmelden: Lehnt Hus es ab, steht da, warum, etwa nach einem Umzug unter der alten Adresse. „Keine Verbindung“ heißt es nur ohne Antwort', async () => {
		const wohin: string[] = [];
		vi.stubGlobal('location', Object.assign(new URL('http://192.168.1.20:3200/einstellungen/konto'), { replace: (ziel: string) => void wohin.push(ziel) }));
		const { abmelden } = await browser.laden<typeof import('#lib/abmelden')>('/src/lib/abmelden.ts');
		const { hinweis } = await browser.laden<typeof import('#lib/hinweis.svelte')>('/src/lib/hinweis.svelte.ts');
		const gesagt = async (antwort: () => Promise<Response>) => {
			vi.stubGlobal('fetch', antwort);
			hinweis.aktuell = null;
			await abmelden();
			return hinweis.aktuell && (hinweis.aktuell as { text: string }).text;
		};
		const satz = 'Unter dieser Adresse nimmt Hus nichts an. Öffne https://hus.example.net.';
		expect(await gesagt(() => Promise.resolve(Response.json({ type: 'failure', status: 403, data: '…', fehler: satz }, { status: 403 })))).toBe(satz);
		for (const weg of [() => Promise.reject(new TypeError('Failed to fetch')), () => Promise.resolve(new Response('Bad Gateway', { status: 502 }))]) expect(await gesagt(weg)).toBe('Keine Verbindung zu Hus.');
		expect(wohin).toEqual([]);
		expect([await gesagt(() => Promise.resolve(new Response('Abgemeldet'))), wohin]).toEqual([null, ['/abgemeldet']]);
	});
	it('kam ein Formular nicht an, ist das Netz schuld, sonst Hus', async () => {
		const { am_netz } = await netz();
		// So meldet es SvelteKit 3: kein Status am Ergebnis, wenn keine Antwort von Hus da ist.
		expect(am_netz({ error: { status: 500 } })).toBe(true);
		expect(am_netz({ error: { status: 502 } })).toBe(true);
		expect(am_netz({ error: { status: 403 } })).toBe(false);
		expect(am_netz({ status: 500, error: { status: 500 } })).toBe(false);
	});
});

describe('Der Service Worker', () => {
	type Ereignis = { request: Pick<Request, 'signal' | 'url' | 'mode' | 'method'>; respondWith: (a: Promise<Response>) => void };
	let laden: (e: Ereignis) => void;
	beforeEach(async () => {
		vi.useFakeTimers();
		vi.stubGlobal('self', {
			location: { origin: 'https://hus.test' },
			addEventListener(art: string, f: (e: Ereignis) => void) {
				if (art === 'fetch') laden = f;
			}
		});
		vi.resetModules();
		await import('../src/service-worker');
	});
	afterEach(() => vi.useRealTimers());
	function anfrage(mode: RequestMode) {
		let antwort: Promise<Response> | undefined;
		laden({ request: { url: 'https://hus.test/jetzt', mode, method: 'GET', signal: new AbortController().signal }, respondWith: (a) => (antwort = a) });
		return antwort;
	}
	function oeffnen(fetch?: () => Promise<Response>) {
		if (fetch) vi.stubGlobal('fetch', fetch);
		return anfrage('navigate')!;
	}
	const leer = (status: number, kopf = {}) => () => Promise.resolve(new Response('x', { status, headers: kopf }));
	it('zeigt „Keine Verbindung“, wenn niemand antwortet oder nur der Proxy davor', async () => {
		for (const f of [() => Promise.reject(new TypeError('weg')), leer(502), leer(504), leer(502, { 'x-frame-options': 'SAMEORIGIN' })]) expect(await (await oeffnen(f)).text()).toContain('Keine Verbindung');
	});
	it('lässt durch, was von Hus selbst kommt, auch einen Fehler', async () => {
		for (const f of [leer(200), leer(500), leer(503, { 'x-sveltekit-page': 'true' })]) expect(await (await oeffnen(f)).text()).toBe('x');
		expect(anfrage('cors')).toBeUndefined();
	});
	it('bietet bei einer stummen Leitung auch ohne Verbindungsfehler einen neuen Versuch an', async () => {
		vi.stubGlobal('fetch', (_ziel: unknown, init?: RequestInit) => new Promise((_, nein) => {
			init?.signal?.addEventListener('abort', () => nein(new TypeError('Keine Antwort')));
		}));
		let antwort: Response | undefined;
		void oeffnen().then((a) => { antwort = a; });
		await vi.advanceTimersByTimeAsync(14_000);
		expect(antwort?.status).toBe(503);
		expect(await antwort?.text()).toContain('Erneut versuchen');
	});

	it('wartet auf eine langsame Seite, solange der Server antwortet', async () => {
		const langsam = Promise.withResolvers<Response>();
		vi.stubGlobal('fetch', (ziel: unknown) => typeof ziel === 'string' ? Promise.resolve(new Response('ok\n')) : langsam.promise);
		const antwort = oeffnen();
		await vi.advanceTimersByTimeAsync(20_000);
		langsam.resolve(new Response('Fertig'));
		expect(await (await antwort).text()).toBe('Fertig');
	});

	it('wartet nach der ersten erfolgreichen Probe nicht endlos, wenn danach nur eine Anmeldeseite antwortet', async () => {
		let erreichbar = true;
		let abgebrochen = false;
		vi.stubGlobal('fetch', (ziel: unknown, init?: RequestInit) => {
			if (typeof ziel === 'string') return Promise.resolve(new Response(erreichbar ? 'ok\n' : '<html>Anmelden</html>'));
			return new Promise((_, nein) => init?.signal?.addEventListener('abort', () => {
				abgebrochen = true;
				nein(new TypeError('Abgebrochen'));
			}));
		});
		const antwort = oeffnen();
		await vi.advanceTimersByTimeAsync(9000);
		expect(abgebrochen).toBe(false);
		erreichbar = false;
		await vi.advanceTimersByTimeAsync(8000);
		expect(abgebrochen).toBe(true);
		expect((await antwort).status).toBe(503);
	});

	it.each([false, true])('lädt bei der Rückkehr des Servers neu, außer die nächste Seite lädt schon (Wechsel: %s)', async (wechselt) => {
		const html = await (await oeffnen(leer(502))).text();
		const probe = Promise.withResolvers<Response>();
		const fenster = new EventTarget();
		const reload = vi.fn();
		vm.runInNewContext(html.match(/<script>([^]*?)<\/script>/)![1], {
			addEventListener: fenster.addEventListener.bind(fenster), document: new EventTarget(),
			navigator: { serviceWorker: new EventTarget(), onLine: true }, location: { reload },
			setTimeout, setInterval, clearTimeout, AbortController, fetch: () => probe.promise
		});
		await vi.advanceTimersByTimeAsync(1100);
		if (wechselt) fenster.dispatchEvent(new Event('beforeunload'));
		probe.resolve(new Response('ok\n'));
		await vi.advanceTimersByTimeAsync(2100);
		expect(reload).toHaveBeenCalledTimes(wechselt ? 0 : 1);
	});

	it('liefert die Seite sofort, wenn sie noch vor der laufenden Probe ankommt', async () => {
		const seite = Promise.withResolvers<Response>();
		let probe: AbortSignal | undefined;
		vi.stubGlobal('fetch', (ziel: unknown, init?: RequestInit) => {
			if (typeof ziel !== 'string') return seite.promise;
			probe = init?.signal ?? undefined;
			return new Promise((_, nein) => probe?.addEventListener('abort', () => nein(new TypeError('Abgebrochen'))));
		});
		const antwort = oeffnen();
		await vi.advanceTimersByTimeAsync(9000);
		seite.resolve(new Response('Fertig'));
		expect(await (await antwort).text()).toBe('Fertig');
		expect(probe?.aborted).toBe(true);
		expect(vi.getTimerCount()).toBe(0);
	});
});

describe('Was dasteht', () => {
	/** Ein Baustein als Text, so wie er beim Öffnen kommt. */
	async function gezeichnet(name: string, props: object) {
		const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
		const { default: Baustein } = await browser.laden<{ default: never }>(`/src/lib/components/${name}.svelte`);
		const html = render(Baustein, { props } as never).body.replace(/<!--.*?-->/g, '');
		return { html, text: html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') };
	}
	it('ohne Haus führt der Verweis Erwachsene dorthin, wo gleich das Blatt zum Verbinden aufgeht', async () => {
		const { page } = await browser.laden<{ page: { data: object } }>('$app/state');
		const band = async (rolle: string) => {
			page.data = { benutzer: { rolle } };
			return (await gezeichnet('Leitungsband', { live: { steht: true, haus: { leitung: 'aus' } } })).html;
		};
		const ziel = new URL(/href="([^"]+)"/.exec(await band('alles'))![1], 'https://hus.test');
		expect(ziel.pathname).toBe('/einstellungen/technik');
		const seite = Object.values(import.meta.glob<string>('../src/routes/einstellungen/technik/+page.svelte', { query: '?raw', import: 'default', eager: true }))[0];
		for (const wort of ziel.searchParams.keys()) expect(seite).toMatch(new RegExp(`searchParams\\.has\\('${wort}'\\)[^]{0,80}offen = 'verbindung'`));
		expect([...ziel.searchParams.keys()]).toHaveLength(1);
		expect(await band('kind')).not.toContain('href');
		page.data = {};
	});
	it('ein Link auf localhost sagt, dass ihn kein anderes Gerät öffnet, und was in die .env gehört', async () => {
		const link = (adresse: string) => gezeichnet('LinkBlatt', { link: { titel: 'Einladung', adresse, text: 'Der Link gilt einmal.' }, onschliessen: () => undefined });
		expect((await link('http://localhost:3200/einladung/abc')).text).toContain('Dieser Link geht nur auf dem Rechner, auf dem Hus läuft. Andere Geräte brauchen dessen Adresse im Heimnetz: Trag sie in die .env neben der docker-compose.yml ein, etwa ORIGIN=http://192.168.1.20:3200');
		expect((await link('https://hus.example.net/einladung/abc')).text).not.toContain('.env');
	});
	it('was mit einer Einrichtungsdatei wegfällt, steht vor dem Laden vollständig da: Ganz hinten kann „Nur mit Passkey“ dabei sein', async () => {
		const posten = (was: string, n: number) => Array.from({ length: n }, (_, i) => ({ titel: `${was} ${i + 1}.`, neben: 'Name' }));
		const v = { anders: posten('Neu', 19), weg: [...posten('Lampe', 30), { titel: 'switch.pumpe', neben: 'Nur mit Passkey' }], fremd: Array.from({ length: 12 }, (_, i) => ({ was: 'Entity', id: `light.weg_${i + 1}.` })), gibt: { etagen: ['eg'], raeume: ['bad'] } };
		const blatt = async (v: object) => (await gezeichnet('DateiBlatt', { ansicht: { datei: new File([], 'x.json'), v }, onschliessen: () => undefined })).text;
		const text = await blatt(v);
		for (const da of ['Neu 19.', 'Lampe 30.', 'switch.pumpe Nur mit Passkey']) expect(text).toContain(da);
		// Von dem, was es hier nicht gibt, genügen die ersten: Ist die ganze Datei aus einem anderen Haus, hilft eine lange Liste auch nicht.
		expect([text.includes('light.weg_8.'), text.includes('light.weg_9.'), text.includes('Dazu 4 weitere.')]).toEqual([true, false, true]);
		// Wer sich vertippt, dem hilft „gilt schon alles“ nicht.
		expect(await blatt({ ...v, anders: [], weg: [] })).toMatch(/Fertig.*light\.weg_1\..*Damit ändert sich nichts\./);
	});
	it('wer Schlüssel angelegt hat, bei dem steht das: Mit der Person enden sie', async () => {
		const ben = (programme: string[], ich = false) => gezeichnet('PersonBlatt', { mensch: { id: 'ben', name: 'Ben', ich, konto: { id: 'ben', rolle: 'alles', art: null, passwort: true, passkeys: 0, programme }, da: null }, fehler: null, sendet: false });
		expect((await ben(['Home Assistant'])).text).toContain('Von Ben ist der Schlüssel „Home Assistant“, und er gilt nur, solange Ben alles darf.');
		expect((await ben(['Home Assistant', 'Skript', 'Prometheus'])).text).toContain('Von Ben sind die Schlüssel „Home Assistant“, „Skript“ und „Prometheus“, und sie gelten nur, solange Ben alles darf.');
		for (const { text } of [await ben([]), await ben(['Home Assistant'], true)]) expect(text).not.toContain('Schlüssel');
	});
});

describe('Zwei Rückfragen auf einmal', () => {
	const frage = () => browser.laden<typeof import('#lib/bestaetigung.svelte')>('/src/lib/bestaetigung.svelte.ts');
	it('die ältere gilt als abgebrochen, statt für immer zu warten', async () => {
		const { fragen, frage: f } = await frage();
		const erste = fragen({ vorgang: 1, anbieter: null, fehler: null });
		const zweite = fragen({ vorgang: 2, anbieter: null, fehler: null });
		expect(await erste.antwort).toBeNull();
		f.offen!.antworten('geheim');
		expect(await zweite.antwort).toBe('geheim');
	});
	it('stimmt die erste, bleibt das Blatt für die zweite offen', async () => {
		const { fragen, frage: f } = await frage();
		const erste = fragen({ vorgang: 3, anbieter: null, fehler: null });
		f.offen!.antworten('geheim');
		const zweite = fragen({ vorgang: 4, anbieter: null, fehler: null });
		erste.fertig();
		expect(f.offen).not.toBeNull();
		f.offen!.antworten('geheim');
		// Auch jetzt nicht: Die zweite wird noch geprüft.
		erste.fertig();
		expect(f.offen).not.toBeNull();
		zweite.fertig();
		expect(f.offen).toBeNull();
	});
});

describe('Späte Antworten', () => {
	it('gehören zu der Öffnung, aus der sie kamen, auch wenn danach wieder dasselbe offen ist', async () => {
		const { oeffnungen } = await browser.laden<typeof import('#lib/oeffnung')>('/src/lib/oeffnung.ts');
		const blatt = oeffnungen();
		blatt.jetzt('anna');
		const bei_anna = blatt.diese();
		blatt.jetzt('anna');
		expect(bei_anna(), 'neu geladen, dieselbe Öffnung').toBe(true);
		blatt.jetzt(null);
		expect(bei_anna(), 'geschlossen').toBe(false);
		blatt.jetzt('anna');
		expect([bei_anna(), blatt.diese()()], 'wieder geöffnet').toEqual([false, true]);
		blatt.jetzt('ben');
		expect(bei_anna(), 'eine andere').toBe(false);
	});
	it('in jedem Blatt: Wer nach dem Warten schließt oder einen Fehler zeigt, sieht vorher nach, ob es noch offen ist', () => {
		const blaetter = Object.entries(import.meta.glob<string>('../src/lib/components/*.svelte', { query: '?raw', import: 'default', eager: true })).filter(([, t]) => t.includes('<Formblatt'));
		const gesehen: string[] = [];
		for (const [datei, text] of blaetter) {
			for (const [f] of text.matchAll(/\tasync function [^]*?\n\t\}/g)) {
				const danach = f.slice(f.indexOf('await'));
				if (!/onschliessen\(\)|melden\(|fehler = r\./.test(danach)) continue;
				gesehen.push(datei);
				expect(danach, `${datei}: ${f.split('\n')[0].trim()}`).toMatch(/noch_hier\(\)|await sichern\(\)/);
				expect(danach, datei).not.toMatch(/fehler = r\./);
			}
		}
		expect(new Set(gesehen).size).toBeGreaterThan(5);
	});

	/** Ein Server, der erst fragt und dann sagt, ob das Passwort stimmt. */
	const versuch = (stimmt: boolean, dazwischen: () => void) => async (dazu: Record<string, string>) => {
		if (!dazu.bestaetigung) return { ok: false as const, fehler: '', frage: { art: 'passwort' as const } };
		dazwischen();
		return stimmt ? { ok: true as const, daten: {} } : { ok: false as const, fehler: 'Das Passwort stimmt nicht.', frage: { art: 'passwort' as const } };
	};
	const laden = async () => ({ ...(await browser.laden<typeof import('#lib/aktion')>('/src/lib/aktion.ts')), f: (await browser.laden<typeof import('#lib/bestaetigung.svelte')>('/src/lib/bestaetigung.svelte.ts')).frage });
	const bis_gefragt = async (f: { offen: unknown }) => { while (!f.offen) await new Promise((x) => setTimeout(x, 1)); };
	it('„Bist du es?“ abgebrochen, während Hus noch prüfte: Es fragt nicht von selbst noch einmal', async () => {
		const { nachfragen, f } = await laden();
		const r = nachfragen(versuch(false, () => f.offen!.antworten(null)));
		await bis_gefragt(f);
		f.offen!.antworten('falsch');
		expect(await r).toEqual({ ok: false, fehler: '' });
		expect(f.offen).toBeNull();
	});
	it('kommt die Rückfrage der älteren Änderung erst nach der neueren, gilt das Passwort trotzdem nur für die neuere', async () => {
		const { nachfragen, f } = await laden();
		const getan: string[] = [];
		const aendern = (was: string, ms: number) => nachfragen(async (dazu) => {
			if (dazu.bestaetigung) {
				getan.push(was);
				return { ok: true as const, daten: {} };
			}
			await new Promise((x) => setTimeout(x, ms));
			return { ok: false as const, fehler: '', frage: { art: 'passwort' as const } };
		});
		const [alt, neu] = [aendern('alt', 40), aendern('neu', 1)];
		await bis_gefragt(f);
		expect(await alt).toEqual({ ok: false, fehler: '' });
		f.offen!.antworten('richtig');
		expect([await neu, getan, f.offen]).toEqual([{ ok: true, daten: {} }, ['neu'], null]);
	});
	it('ohne Abbrechen fragt es bei einem falschen noch einmal, und danach ist das Blatt zu', async () => {
		const { nachfragen, f } = await laden();
		let mal = 0;
		const r = nachfragen(async (dazu) => versuch(++mal > 2, () => undefined)(dazu));
		await bis_gefragt(f);
		f.offen!.antworten('falsch');
		while (!f.offen?.fehler) await new Promise((x) => setTimeout(x, 1));
		f.offen!.antworten('richtig');
		expect(await r).toEqual({ ok: true, daten: {} });
		expect(f.offen).toBeNull();
	});
});

it('Ein Kommentar nennt nur Tests, die es gibt', () => {
	const quellen = (readdirSync('src', { recursive: true }) as string[]).filter((x) => /\.(ts|svelte)$/.test(x));
	expect(quellen.flatMap((x) => [...readFileSync(`src/${x}`, 'utf8').matchAll(/tests\/\w+\.test\.ts/g)].filter(([t]) => !existsSync(t)).map(([t]) => `${x}: ${t}`))).toEqual([]);
});
