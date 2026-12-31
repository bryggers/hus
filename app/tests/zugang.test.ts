/**
 * Die Adresse von Home Assistant (lib/zugang.ts, lib/server/ha/zugang.ts): Zu Hause tippt sie kaum jemand mit „http://“ davor, und warum
 * dort niemand antwortet, soll dastehen.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { db } from '#lib/server/db';
import { zugang, type Benutzer } from '#lib/server/db/schema';
import { abgewiesen, pruefen, verbinden, zugang_lesen } from '#lib/server/ha/zugang';
import { adresse_glatt, adressen } from '#lib/zugang';
import { leeren, person } from './hilfe';

/** Als App in Home Assistant kommt der Zugang vom Supervisor. */
const app = vi.hoisted(() => ({ HA_APP_SLUG: undefined as string | undefined, HA_URL: undefined as string | undefined }));
vi.mock('./umgebung', async (echt) => {
	const m = { ...((await echt()) as object) };
	for (const k of ['HA_APP_SLUG', 'HA_URL'] as const) Object.defineProperty(m, k, { get: () => app[k], enumerable: true });
	return m;
});

/** Namen löst hier niemand wirklich auf: `homeassistant.local` führte in manchem Netz zu einem echten. */
const dns = vi.hoisted(() => ({ lookup: vi.fn() }));
vi.mock('node:dns/promises', async (echt) => ({ ...(await echt<object>()), lookup: dns.lookup }));

let s: Spielhaus;
let anna: Benutzer;
beforeAll(async () => void (s = await spielhaus()));
afterAll(() => s.schliessen());
beforeEach(async () => {
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	dns.lookup.mockReset().mockResolvedValue({ address: '192.0.2.10', family: 4 });
	await leeren();
	konfig_setzen(konfig_bilden({}));
	anna = await person('Anna');
});
afterEach(() => {
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

it.each([
	['192.168.1.10', ['http://192.168.1.10:8123', 'https://192.168.1.10:8123', 'https://192.168.1.10', 'http://192.168.1.10']],
	['homeassistant', ['http://homeassistant:8123', 'https://homeassistant:8123', 'https://homeassistant', 'http://homeassistant']],
	// 8123 steht in jeder Anleitung, neue Installationen von Home Assistant OS haben aber 80.
	['192.168.1.10:8123', ['http://192.168.1.10:8123', 'https://192.168.1.10:8123', 'https://192.168.1.10', 'http://192.168.1.10']],
	['homeassistant.local:8123/lovelace/0', ['http://homeassistant.local:8123', 'https://homeassistant.local:8123', 'https://homeassistant.local', 'http://homeassistant.local']],
	['[fd00::10]', ['http://[fd00::10]:8123', 'https://[fd00::10]:8123', 'https://[fd00::10]', 'http://[fd00::10]']],
	['192.168.1.10:8124', ['http://192.168.1.10:8124', 'https://192.168.1.10:8124']],
	['192.168.1.10:80', ['http://192.168.1.10', 'https://192.168.1.10:80']],
	// Durchs Internet geht der Token nie ohne https, außer jemand schreibt es hin.
	['ha.example.net', ['https://ha.example.net']],
	['ha.example.net:8123', ['https://ha.example.net:8123']],
	['203.0.113.10:8123', ['https://203.0.113.10:8123']],
	['[2001:db8::10]:8123', ['https://[2001:db8::10]:8123']],
	['http://ha.example.net:8123/', ['http://ha.example.net:8123']],
	// Was dasteht, gilt.
	['http://192.168.1.10:8123', ['http://192.168.1.10:8123']],
	['https://192.168.1.10:8123', ['https://192.168.1.10:8123']],
	['', []],
	['javascript:alert(1)', []],
	['https://a:b@ha.example.net', []]
])('mit „%s“ können gemeint sein: %j', (roh, gemeint) => {
	expect(adressen(roh)).toEqual(gemeint);
	expect(adresse_glatt(roh)).toBe(gemeint[0] ?? null);
});

describe('Verbinden', () => {
	const ohne_http = () => s.url.replace('http://', '');
	const sagt = (url: string, schluessel: string | null = TOKEN) => verbinden({ url, schluessel }, anna.id).then(
		(r) => r.stand,
		(e) => (e as Error).message
	);
	const netz = (antwort: (url: string, pfad: string) => Response | string) => {
		const gefragt: { url: string; mit_token: boolean }[] = [];
		vi.spyOn(globalThis, 'fetch').mockImplementation(async (was, o) => {
			gefragt.push({ url: String(was), mit_token: new Headers(o?.headers).has('authorization') });
			const { origin, pathname } = new URL(String(was));
			const a = antwort(origin, pathname);
			if (typeof a !== 'string') return a;
			throw new TypeError('fetch failed', { cause: Object.assign(new Error(a), { code: a }) });
		});
		return gefragt;
	};

	/** Antwortet auf beide Fragen, wie Home Assistant es tut. Den Namen im Manifest kann man dort ändern. */
	const HA = (name = 'Home Assistant') => Response.json({ name, related_applications: [{ platform: 'play', id: 'io.homeassistant.companion.android' }], version: '2026.12.3', components: [], location_name: 'Zuhause' });

	it('geht ohne „http://“ davor, und gesichert ist die ganze Adresse', async () => {
		expect(await sagt(ohne_http())).toBe('verbunden');
		expect(await zugang_lesen()).toEqual({ url: s.url, schluessel: TOKEN });
		// Beim nächsten Mal genügt sie ohne den Token: Es ist dieselbe.
		expect(await sagt(ohne_http(), null)).toBe('verbunden');
		expect(await sagt('192.168.1.10:8123', null)).toContain('auch den Token');
	});
	it('ist es doch https, nimmt Hus das, und den Token sieht nur, wer gemeint ist', async () => {
		const gefragt = netz((o) => (o === 'https://192.168.1.10:8123' ? HA() : 'UND_ERR_SOCKET'));
		expect(await sagt('192.168.1.10:8123')).toBe('verbunden');
		expect(gefragt.filter((g) => g.mit_token)).toEqual([{ url: 'https://192.168.1.10:8123/api/config', mit_token: true }]);
	});
	it('ein Server, der auf http nur weiterschickt oder „400“ sagt, ist nicht gemeint', async () => {
		for (const status of [301, 400]) {
			netz((o) => (o.startsWith('https:') ? HA() : new Response(null, { status, headers: status === 301 ? { location: 'https://192.168.1.10:8123/' } : {} })));
			await db.delete(zugang);
			expect(await sagt('192.168.1.10:8123'), String(status)).toBe('verbunden');
			expect((await zugang_lesen())!.url).toBe('https://192.168.1.10:8123');
			vi.mocked(globalThis.fetch).mockRestore();
		}
	});
	it('Home Assistant geht vor, auch wenn unter derselben Adresse noch etwas anderes antwortet, und https vor http', async () => {
		const gefunden = async (wer: Record<string, () => Response>, eingabe = 'nas.lan') => {
			await db.delete(zugang);
			const gefragt = netz((o) => wer[o]?.() ?? 'ECONNREFUSED');
			const r = await sagt(eingabe);
			vi.mocked(globalThis.fetch).mockRestore();
			return [r, gefragt.filter((g) => g.mit_token).map((g) => new URL(g.url).origin)];
		};
		const nas = () => new Response('<h1>NAS</h1>');
		expect(await gefunden({ 'http://nas.lan': nas, 'http://nas.lan:8123': HA })).toEqual(['verbunden', ['http://nas.lan:8123']]);
		expect(await gefunden({ 'http://nas.lan': nas, 'http://nas.lan:8123': HA, 'https://nas.lan': HA })).toEqual(['verbunden', ['https://nas.lan']]);
		// Neue Installationen von Home Assistant OS haben Port 80, auch wenn jemand aus Gewohnheit 8123 tippt.
		for (const eingabe of ['nas.lan', 'nas.lan:8123']) expect(await gefunden({ 'http://nas.lan': HA }, eingabe)).toEqual(['verbunden', ['http://nas.lan']]);
		expect(await gefunden({ 'http://nas.lan:8123': () => HA('Unser Haus') })).toEqual(['verbunden', ['http://nas.lan:8123']]);
		// Ist es keins, bekommt auch niemand den Token: Die Adresse kann vertippt sein, und am Router antwortet auf Port 80 immer jemand.
		const tafel = () => new Response('<script>[{"name":"Home Assistant","url":"http://nas.lan:8123"}]</script>');
		const kennwort = () => new Response('Wer da?', { status: 401 });
		const weiter = () => new Response(null, { status: 302, headers: { location: 'http://nas.lan:5000/' } });
		for (const jemand of [nas, tafel, kennwort, weiter]) expect(await gefunden({ 'http://nas.lan': jemand })).toEqual(['Unter nas.lan antwortet kein Home Assistant, auch nicht unter Port 8123.', []]);
		expect(await gefunden({ 'http://nas.lan:9000': nas }, 'nas.lan:9000')).toEqual(['Unter nas.lan:9000 antwortet kein Home Assistant, weder mit http noch mit https.', []]);
	});
	it('ohne Port fragt Hus unter 8123 auch mit https: So steht es da, wenn Home Assistant sein Zertifikat selbst hat', async () => {
		netz((o) => (o === 'https://ha.lan:8123' ? HA() : 'ECONNREFUSED'));
		expect(await sagt('ha.lan')).toBe('verbunden');
		expect((await zugang_lesen())!.url).toBe('https://ha.lan:8123');
		vi.mocked(globalThis.fetch).mockRestore();
		// Gilt es für einen anderen Namen, steht das da, auch wenn unter Port 80 noch etwas anderes antwortet. Den Token bekommt niemand.
		await db.delete(zugang);
		const gefragt = netz((o) => ({ 'https://192.168.1.10:8123': 'ERR_TLS_CERT_ALTNAME_INVALID', 'http://192.168.1.10': new Response('<h1>NAS</h1>') })[o] ?? 'ECONNREFUSED');
		expect(await sagt('192.168.1.10')).toBe('Das Zertifikat unter 192.168.1.10:8123 gilt für einen anderen Namen. Nimm die Adresse, auf die es ausgestellt ist.');
		expect(gefragt.filter((g) => g.mit_token)).toEqual([]);
	});
	it('weist jemand die Anfrage ab, heißt es nicht, dort sei niemand: Mit 400 antwortet Home Assistant einem Proxy, dem es nicht traut', async () => {
		const leer = (status: number) => new Response(null, { status, headers: status === 301 ? { location: 'https://ha.lan/' } : {} });
		const proxys = 'Unter https://ha.lan kommt nur ein Fehler (400). Steht ein Proxy vor Home Assistant, gehört er dort unter Einstellungen › System › Netzwerk zu den vertrauenswürdigen Proxys (trusted_proxies).';
		const gefragt = netz((o) => ({ 'https://ha.lan': leer(400), 'http://ha.lan': leer(301) })[o] ?? 'ECONNREFUSED');
		expect(await sagt('ha.lan')).toBe(proxys);
		expect(gefragt.filter((g) => g.mit_token)).toEqual([]);
		// Genauso, wenn es dasteht, und auf der Seite „Technik“.
		expect(await sagt('https://ha.lan')).toBe(proxys);
		expect(await pruefen({ url: 'https://ha.lan', schluessel: 'x' })).toEqual({ stand: 'fehler', fehler: proxys });
		expect(await zugang_lesen()).toBeNull();
		vi.mocked(globalThis.fetch).mockRestore();
		// Nach zu vielen falschen Versuchen sperrt es Hus ganz aus, und ist nur der Proxy noch da, sagt der es.
		for (const [status, satz] of [[403, 'Home Assistant weist Hus ab (403), oft nach zu vielen falschen Versuchen.'], [502, 'Home Assistant meldet einen Fehler (502).']] as const) {
			netz((o) => (o === 'http://ha.lan:8123' ? leer(status) : 'ECONNREFUSED'));
			expect(await sagt('ha.lan')).toBe(satz);
			vi.mocked(globalThis.fetch).mockRestore();
		}
		netz(() => leer(301));
		expect(await sagt('http://ha.lan')).toBe('http://ha.lan leitet nur weiter. Bitte die Adresse von Home Assistant selbst angeben.');
	});
	it('lässt Home Assistant Hus nicht einmal bis zur Anmeldung, sieht Hus es daran, was ohne Token kommt', async () => {
		const bei = async (leitung: number | string, alles_andere: number | string) => {
			const gefragt = netz((_, pfad) => ((w) => (typeof w === 'string' ? w : new Response(null, { status: w })))(pfad === '/api/websocket' ? leitung : alles_andere));
			const r = await abgewiesen('https://ha.lan');
			vi.mocked(globalThis.fetch).mockRestore();
			expect(gefragt.filter((g) => g.mit_token)).toEqual([]);
			return r;
		};
		expect(await bei(403, 403)).toBe('Home Assistant weist Hus ab (403), oft nach zu vielen falschen Versuchen.');
		expect(await bei(400, 400)).toContain('(trusted_proxies)');
		// So antwortet es dort jedem, der ohne WebSocket fragt.
		expect(await bei(400, 200)).toBeNull();
		// Ist es nur gerade weg, antwortet vielleicht noch der Proxy davor, und mancher lässt ohne eigene Anmeldung nichts anderes sehen.
		for (const status of [502, 404, 302]) expect(await bei(status, 403)).toBeNull();
		expect(await bei('ECONNREFUSED', 'ECONNREFUSED')).toBeNull();
	});
	it('stellt jemand Home Assistant auf https um, findet Hus es wieder, auch wenn die alte Adresse noch dasteht', async () => {
		netz((o) => (o === 'http://192.168.1.10:8123' ? HA() : 'UND_ERR_SOCKET'));
		expect(await sagt('192.168.1.10:8123', 'alter-token')).toBe('verbunden');
		vi.mocked(globalThis.fetch).mockRestore();
		const gefragt = netz((o) => (o === 'https://192.168.1.10:8123' ? HA() : 'UND_ERR_SOCKET'));
		// Der alte Token geht nur an die alte Adresse.
		expect(await sagt('192.168.1.10:8123', null)).toBe('Unter http://192.168.1.10:8123 antwortet niemand.');
		expect(gefragt).toEqual([{ url: 'http://192.168.1.10:8123/api/config', mit_token: true }]);
		expect(await sagt('192.168.1.10:8123', 'neuer-token')).toBe('verbunden');
		expect(await zugang_lesen()).toEqual({ url: 'https://192.168.1.10:8123', schluessel: 'neuer-token' });
	});
	it('mit einem neuen Token bleibt es bei der Adresse, unter der Home Assistant noch antwortet, auch wenn es inzwischen https kann', async () => {
		netz((o) => (o === 'http://ha.lan:8123' ? HA() : 'ECONNREFUSED'));
		expect(await sagt('ha.lan')).toBe('verbunden');
		vi.mocked(globalThis.fetch).mockRestore();
		netz((o) => (['http://ha.lan:8123', 'https://ha.lan'].includes(o) ? HA() : 'ECONNREFUSED'));
		expect(await sagt('ha.lan', 'neuer-token')).toBe('verbunden');
		expect(await zugang_lesen()).toEqual({ url: 'http://ha.lan:8123', schluessel: 'neuer-token' });
	});
	it('ohne Token fragt Hus gar nicht erst', async () => {
		const gefragt = netz(() => 'ECONNREFUSED');
		expect(await sagt('192.168.1.10:8123', null)).toContain('Bitte den Token');
		expect(gefragt).toEqual([]);
	});

	it.each([
		['http://192.168.1.10:8123', 'ECONNREFUSED', 'Unter http://192.168.1.10:8123 antwortet niemand.'],
		['192.168.1.10', 'ECONNREFUSED', 'Unter 192.168.1.10 antwortet niemand, auch nicht unter Port 8123.'],
		['192.168.1.10:8124', 'ECONNREFUSED', 'Unter 192.168.1.10:8124 antwortet niemand, weder mit http noch mit https.'],
		['homeassistant.local', 'ENOTFOUND', 'Den Namen homeassistant.local findet der Server von Hus nicht. Solche Namen gelten in einem Container nicht. Nimm die IP-Adresse, etwa 192.168.1.10.'],
		['http://ha.lan:8123', 'EAI_AGAIN', 'Den Namen ha.lan findet der Server von Hus nicht. Nimm die IP-Adresse, etwa 192.168.1.10.'],
		['localhost:8123', 'ECONNREFUSED', 'Mit localhost meint Hus sich selbst. Nimm die Adresse des Rechners, auf dem Home Assistant läuft, etwa 192.168.1.10.'],
		['https://192.168.1.10:8123', 'ERR_SSL_WRONG_VERSION_NUMBER', 'Unter 192.168.1.10:8123 geht es nur ohne https, also mit http://192.168.1.10:8123.'],
		['https://192.168.1.10:8123', 'ERR_TLS_CERT_ALTNAME_INVALID', 'Das Zertifikat unter 192.168.1.10:8123 gilt für einen anderen Namen. Nimm die Adresse, auf die es ausgestellt ist.'],
		['https://ha.example.net', 'CERT_HAS_EXPIRED', 'Das Zertifikat unter ha.example.net ist abgelaufen.'],
		['https://ha.lan', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'Das Zertifikat unter ha.lan kommt von einer Stelle, die Hus nicht kennt. Bei einer eigenen hilft NODE_EXTRA_CA_CERTS, siehe Anleitung.']
	])('unter %s (%s) kam nichts: Es steht da, warum', async (url, code, satz) => {
		if (/^E(NOTFOUND|AI_AGAIN)$/.test(code)) dns.lookup.mockRejectedValue(Object.assign(new Error(`getaddrinfo ${code}`), { code }));
		const gefragt = netz(() => code);
		expect(await sagt(url)).toBe(satz);
		expect(gefragt.every((g) => !g.mit_token || adressen(url).length === 1)).toBe(true);
		expect(await zugang_lesen()).toBeNull();
	});
	it('nach dem Namen fragt Hus nur einmal, und sagt der DNS-Server dazu gar nichts, wie mancher bei „.local“, steht auch das da', async () => {
		const gefragt = netz(() => 'ECONNREFUSED');
		await sagt('ha.lan');
		await sagt('[fd00::10]');
		expect(dns.lookup.mock.calls.map((c) => c[0])).toEqual(['ha.lan', 'fd00::10']);
		gefragt.length = 0;
		dns.lookup.mockReturnValue(new Promise(() => undefined));
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		try {
			for (const url of ['homeassistant.local', 'http://homeassistant.local:8123']) {
				const vorher = dns.lookup.mock.calls.length;
				const r = sagt(url);
				while (dns.lookup.mock.calls.length === vorher) await new Promise((f) => setImmediate(f));
				await vi.advanceTimersByTimeAsync(5000);
				expect(await r).toBe('Den Namen homeassistant.local findet der Server von Hus nicht. Solche Namen gelten in einem Container nicht. Nimm die IP-Adresse, etwa 192.168.1.10.');
			}
		} finally {
			vi.useRealTimers();
		}
		// Jede Frage nach einem Namen, der hängt, hielte einen der vier Threads fest, in denen Node auch Dateien liest.
		expect(gefragt).toEqual([]);
	});
	it('ein fremdes Zertifikat sagt mehr als eine Tür, hinter der niemand ist', async () => {
		netz((o) => (o.startsWith('https:') ? 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' : 'UND_ERR_SOCKET'));
		expect(await sagt('192.168.1.10:8123')).toContain('NODE_EXTRA_CA_CERTS');
	});
	it('als App in Home Assistant steht keine Adresse da, die niemand eingetragen hat', async () => {
		netz(() => 'ECONNREFUSED');
		Object.assign(app, { HA_APP_SLUG: '58ade7f9_hus', HA_URL: 'http://supervisor/core' });
		try {
			expect(await pruefen({ url: 'http://supervisor/core', schluessel: 'x' })).toEqual({ stand: 'fehler', fehler: 'Home Assistant antwortet gerade nicht.' });
		} finally {
			Object.assign(app, { HA_APP_SLUG: undefined, HA_URL: undefined });
		}
	});
	it('so meldet es Node auch wirklich', async () => {
		const zu = createServer(() => undefined);
		await new Promise<void>((f) => zu.listen(0, '127.0.0.1', f));
		const port = (zu.address() as AddressInfo).port;
		await new Promise((f) => zu.close(f));
		const fehler = async (url: string) => (await pruefen({ url, schluessel: 'x' })) as { fehler: string };
		expect((await fehler(`https://${ohne_http()}`)).fehler).toContain('geht es nur ohne https');
		expect((await fehler(`http://127.0.0.1:${port}`)).fehler).toContain('Mit 127.0.0.1 meint Hus sich selbst');
		expect((await fehler('http://gibt-es-nicht.invalid:8123')).fehler).toContain('Den Namen gibt-es-nicht.invalid findet');
	});
});
