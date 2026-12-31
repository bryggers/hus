/** Die Leitung zu Home Assistant gegen eine Attrappe, die jedes Wort einzeln sagt: verstummen, abreißen, durcheinander, Flut. */
import { createServer } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocketServer, type WebSocket as Draht } from 'ws';
import { HaFehler, Leitung, pause_ms, TAKT } from '#lib/server/ha/leitung';
import { bis } from './hilfe';

type Frage = { id: number; type: string };
const sonst = { ...TAKT };
const aufraeumen: (() => void)[] = [];

/** `dran` bekommt jede Verbindung mit ihrer Nummer, von 1 an. Solange `stand.zu` gilt, kommt gar keine zustande: 403, wie nach zu vielen falschen Anmeldungen. */
async function attrappe(dran: (w: Draht, nr: number) => void) {
	const server = createServer();
	const stand = { nr: 0, zu: false };
	const wss = new WebSocketServer({ server, path: '/api/websocket', verifyClient: (_, weiter) => weiter(!stand.zu, 403) });
	wss.on('connection', (w) => dran(w, ++stand.nr));
	await new Promise<void>((f) => server.listen(0, '127.0.0.1', f));
	aufraeumen.push(() => (wss.clients.forEach((c) => c.terminate()), server.close()));
	return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, stand };
}
const sagen = (w: Draht, m: unknown) => w.send(JSON.stringify(m));
/** Benimmt sich wie Home Assistant. `antworten` bekommt alles nach der Anmeldung. */
function artig(w: Draht, antworten: (m: Frage) => void = (m) => sagen(w, { id: m.id, type: 'result', success: true, result: { state: 'RUNNING' } })) {
	sagen(w, { type: 'auth_required' });
	w.on('message', (roh) => {
		const m = JSON.parse(String(roh)) as Frage;
		if (m.type === 'auth') return sagen(w, { type: 'auth_ok' });
		if (m.type === 'ping') return sagen(w, { id: m.id, type: 'pong' });
		antworten(m);
	});
}
function oeffnen(url: string) {
	// Nur beim ersten Mal so knapp: Auf einem vollen Rechner kappte Hus sonst auch eine Leitung, an der nichts fehlt.
	const ruf = { bereit: vi.fn(async () => {}), getrennt: vi.fn((_woran?: string, _fehler?: unknown) => void Object.assign(TAKT, sonst)), startet: vi.fn() };
	const l = new Leitung({ url, schluessel: 'x' }, ruf);
	aufraeumen.push(() => l.beenden());
	l.oeffnen();
	return { l, ruf };
}

/** Was die Leitung jedes Mal dazu sagte, warum sie weg ist. */
const woran = (ruf: ReturnType<typeof oeffnen>['ruf']) => ruf.getrennt.mock.calls.map(([w]) => w);
const warten = (ms: number) => new Promise((f) => setTimeout(f, ms));

beforeEach(() => {
	for (const art of ['warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	Object.assign(TAKT, { puls: 150 });
});
afterEach(() => {
	aufraeumen.splice(0).forEach((f) => f());
	Object.assign(TAKT, sonst);
	vi.restoreAllMocks();
});

describe('Verstummt Home Assistant, ohne aufzulegen,', () => {
	beforeEach(() => void Object.assign(TAKT, { antwort: 150, begruessung: 250 }));
	it.each([
		['noch vor der Begrüßung', () => {}],
		['nach der Begrüßung, noch vor der Anmeldung', (w: Draht) => sagen(w, { type: 'auth_required' })],
		['gleich nach der Anmeldung', (w: Draht) => w.on('message', () => sagen(w, { type: 'auth_ok' })) && sagen(w, { type: 'auth_required' })]
	])('%s, versucht Hus es neu', async (_, stumm) => {
		const a = await attrappe((w, nr) => (nr === 1 ? stumm(w) : artig(w)));
		const { l, ruf } = oeffnen(a.url);
		await bis(() => ruf.bereit.mock.calls.length > 0);
		expect([a.stand.nr, l.steht]).toEqual([2, true]);
	});
});

it('eine Adresse, die keine ist, sagt Hus einmal, statt zu werfen oder es ewig zu versuchen', async () => {
	for (const url of ['homeassistant.local:8123', '', 'ftp://ha.test']) {
		const { l, ruf } = oeffnen(url);
		await new Promise((f) => setTimeout(f, 30));
		expect([l.steht, ruf.bereit.mock.calls.length]).toEqual([false, 0]);
	}
	expect(vi.mocked(console.error).mock.calls.length).toBe(3);
});

describe('Eine Antwort', () => {
	it('gehört zu ihrer Frage, auch wenn sie sich überholen oder doppelt kommen', async () => {
		const spaeter: Frage[] = [];
		const a = await attrappe((w) =>
			artig(w, (m) => {
				if (m.type === 'get_config') return sagen(w, { id: m.id, type: 'result', success: true, result: { state: 'RUNNING' } });
				spaeter.push(m);
				if (spaeter.length < 3) return;
				for (const f of [...spaeter].reverse()) for (const _ of [1, 2]) sagen(w, { id: f.id, type: 'result', success: true, result: f.type });
			})
		);
		const { l, ruf } = oeffnen(a.url);
		await bis(() => ruf.bereit.mock.calls.length > 0);
		expect(await Promise.all(['eins', 'zwei', 'drei'].map((type) => l.frage({ type })))).toEqual(['eins', 'zwei', 'drei']);
		expect(ruf.getrennt).not.toHaveBeenCalled();
	});
	it('die mitten im Satz abreißt, ist keine: Der Auftrag gilt als ungewiss', async () => {
		const a = await attrappe((w, nr) =>
			artig(w, (m) => {
				if (nr > 1 || m.type === 'get_config') return sagen(w, { id: m.id, type: 'result', success: true, result: { state: 'RUNNING' } });
				const draht = (w as unknown as { _socket: Socket })._socket;
				// Kündigt 100 Bytes an, schickt 20 und legt auf.
				draht.write(Buffer.concat([Buffer.from([0x81, 100]), Buffer.from('{"id":2,"type":"resu')]), () => draht.destroy());
			})
		);
		const { l, ruf } = oeffnen(a.url);
		await bis(() => ruf.bereit.mock.calls.length > 0);
		const f = await l.rufen('lock', 'unlock', {}, ['lock.x']).then(() => null, (e: HaFehler) => e);
		expect([f?.code, f?.ungewiss, f?.ohne_antwort]).toEqual(['abgerissen', true, true]);
		expect(ruf.getrennt).toHaveBeenCalledTimes(1);
		await bis(() => ruf.bereit.mock.calls.length > 1);
	});
	it('die nie kommt, hält nichts auf; kommt sie doch noch, stört sie nicht', async () => {
		let los = () => {};
		const a = await attrappe((w) => artig(w, (m) => (m.type === 'langsam' ? (los = () => sagen(w, { id: m.id, type: 'result', success: true, result: 'spät' })) : sagen(w, { id: m.id, type: 'result', success: true, result: { state: 'RUNNING' } }))));
		const { l, ruf } = oeffnen(a.url);
		await bis(() => ruf.bereit.mock.calls.length > 0);
		await expect(l.frage({ type: 'langsam' }, 50)).rejects.toMatchObject({ code: 'zeit' });
		los();
		expect(await l.frage({ type: 'x' })).toEqual({ state: 'RUNNING' });
	});
});

describe('Ereignisse', () => {
	it('kommen an, auch wenn das erste der Bestätigung vorausläuft, und nach dem Abbestellen keins mehr', async () => {
		let feuern = (_: number) => {};
		const a = await attrappe((w) =>
			artig(w, (m) => {
				if (m.type === 'subscribe') {
					feuern = (n) => sagen(w, { id: m.id, type: 'event', event: n });
					feuern(1);
				}
				sagen(w, { id: m.id, type: 'result', success: true, result: { state: 'RUNNING' } });
			})
		);
		const { l, ruf } = oeffnen(a.url);
		await bis(() => ruf.bereit.mock.calls.length > 0);
		const da: number[] = [];
		const weg = await l.abonnieren<number>({ type: 'subscribe' }, (n) => {
			da.push(n);
			// Eine Meldung, mit der niemand etwas anfangen kann, hält die nächsten nicht auf.
			if (n === 2) throw new Error('passt nicht');
		});
		feuern(2);
		feuern(3);
		await bis(() => da.length === 3);
		weg();
		weg();
		feuern(4);
		await l.frage({ type: 'x' });
		expect(da).toEqual([1, 2, 3]);
	});
	it('zwanzigtausend auf einmal kommen alle und in ihrer Reihenfolge', async () => {
		const a = await attrappe((w) =>
			artig(w, (m) => {
				sagen(w, { id: m.id, type: 'result', success: true, result: { state: 'RUNNING' } });
				if (m.type === 'subscribe') for (let i = 0; i < 20_000; i++) sagen(w, { id: m.id, type: 'event', event: i });
			})
		);
		const { l, ruf } = oeffnen(a.url);
		await bis(() => ruf.bereit.mock.calls.length > 0);
		const da: number[] = [];
		await l.abonnieren<number>({ type: 'subscribe' }, (n) => void da.push(n));
		await bis(() => da.length === 20_000);
		expect(da.every((n, i) => n === i)).toBe(true);
		expect(ruf.getrennt).not.toHaveBeenCalled();
	});
});

describe('Auflegen', () => {
	it('gilt sofort und endgültig, auch mitten im Verbinden', async () => {
		const a = await attrappe((w) => artig(w));
		const { l, ruf } = oeffnen(a.url);
		l.beenden();
		await new Promise((f) => setTimeout(f, 1300));
		expect([ruf.bereit.mock.calls.length, ruf.getrennt.mock.calls.length, l.steht]).toEqual([0, 0, false]);
		await expect(l.frage({ type: 'x' })).rejects.toMatchObject({ code: 'getrennt' });
	});
});

describe('Kennt Home Assistant den Token nicht,', () => {
	/** Lehnt jeden ab, bis `gilt.ja` steht. `weg`: Dort antwortet gerade niemand. */
	async function streng() {
		const gilt = { ja: false, weg: false };
		const a = await attrappe((w) => {
			if (gilt.weg) return w.terminate();
			if (gilt.ja) return artig(w);
			sagen(w, { type: 'auth_required' });
			w.on('message', () => (sagen(w, { type: 'auth_invalid', message: 'Invalid access token or password' }), w.close()));
		});
		return { ...a, gilt };
	}
	it('hämmert Hus nicht dagegen', async () => {
		const a = await streng();
		const { l, ruf } = oeffnen(a.url);
		await bis(() => ruf.getrennt.mock.calls.length > 0);
		await warten(1500);
		expect([a.stand.nr, l.steht]).toEqual([1, false]);
	});
	describe('versucht Hus es', () => {
		beforeEach(() => void Object.assign(TAKT, { zweiter: (sonst.zweiter = 40) }));
		afterEach(() => void (sonst.zweiter = 30_000));
		it('noch ein einziges Mal: Jede falsche Anmeldung zählt dort, und nach ein paar davon sperrt es den Rechner aus', async () => {
			const a = await streng();
			const { l, ruf } = oeffnen(a.url);
			await bis(() => woran(ruf).length === 2);
			await warten(600);
			expect([a.stand.nr, l.steht]).toEqual([2, false]);
			expect(woran(ruf)).toEqual(['token', 'token']);
			// Dass es dabei bleibt, steht im Log, und zwar einmal.
			expect(vi.mocked(console.error).mock.calls.map(String).filter((z) => z.includes('nicht weiter'))).toHaveLength(1);
		});
		it('auf Wunsch noch einmal, und dann gleich wieder nicht mehr', async () => {
			const a = await streng();
			const { l, ruf } = oeffnen(a.url);
			await bis(() => woran(ruf).length === 2);
			await l.nochmal();
			expect([a.stand.nr, l.steht]).toEqual([3, false]);
			await warten(300);
			expect(a.stand.nr).toBe(3);
		});
		it('und gilt der Token wieder, etwa weil jemand eine Sicherung zurückgespielt hat, geht es weiter wie immer', async () => {
			const a = await streng();
			const { l, ruf } = oeffnen(a.url);
			await bis(() => woran(ruf).length === 2);
			a.gilt.ja = true;
			await l.nochmal();
			expect([l.steht, ruf.bereit.mock.calls.length]).toEqual([true, 1]);
		});
		it('startet Home Assistant dabei gerade neu, wartet Hus darauf wie sonst auch, statt für immer aufzugeben', async () => {
			const a = await streng();
			const { l, ruf } = oeffnen(a.url);
			await bis(() => woran(ruf).length === 2);
			a.gilt.weg = true;
			await l.nochmal();
			expect(woran(ruf)).toEqual(['token', 'token', undefined]);
			a.gilt.weg = false;
			await bis(() => woran(ruf).at(-1) === 'token', 9000);
		});
	});
});

describe('Kommt gar keine Leitung zustande,', () => {
	const SATZ = 'Home Assistant weist Hus ab.';
	async function mit(abgewiesen: () => Promise<string | null>) {
		const a = await attrappe((w) => artig(w));
		const ruf = { bereit: vi.fn(async () => {}), getrennt: vi.fn(), startet: vi.fn(), abgewiesen: vi.fn(abgewiesen) };
		const l = new Leitung({ url: a.url, schluessel: 'x' }, ruf);
		aufraeumen.push(() => l.beenden());
		return { a, l, ruf };
	}
	it('fragt Hus nach, ob Home Assistant es abweist. Das steht dann einmal im Log, und ist es vorbei, geht es weiter', async () => {
		const { a, l, ruf } = await mit(async () => SATZ);
		a.stand.zu = true;
		l.oeffnen();
		await bis(() => ruf.getrennt.mock.calls.length > 1);
		expect(ruf.getrennt.mock.calls[0]).toMatchObject(['unlesbar', { code: 'abgewiesen', message: SATZ }]);
		expect(vi.mocked(console.warn).mock.calls).toEqual([['Hus:', SATZ]]);
		a.stand.zu = false;
		await l.nochmal();
		expect(l.steht).toBe(true);
	});
	it('und weiß dort niemand etwas, ist Home Assistant einfach weg', async () => {
		const { a, l, ruf } = await mit(async () => null);
		a.stand.zu = true;
		l.oeffnen();
		await bis(() => ruf.getrennt.mock.calls.length > 0);
		expect(ruf.getrennt.mock.calls[0]).toEqual([undefined, undefined]);
	});
	it('reißt dagegen eine ab, die stand, gilt sie sofort als weg', async () => {
		const { l, ruf } = await mit(() => new Promise(() => undefined));
		const [home_assistant_aus] = aufraeumen;
		l.oeffnen();
		await bis(() => l.steht);
		home_assistant_aus();
		await bis(() => ruf.getrennt.mock.calls.length > 0);
		expect(ruf.abgewiesen).not.toHaveBeenCalled();
	});
	it('und ist die Leitung bis zur Antwort beendet, geschieht nichts mehr', async () => {
		let antworten = (_: string) => {};
		const { a, l, ruf } = await mit(() => new Promise((f) => (antworten = f)));
		a.stand.zu = true;
		l.oeffnen();
		await bis(() => ruf.abgewiesen.mock.calls.length > 0);
		l.beenden();
		antworten(SATZ);
		await warten(50);
		expect([ruf.getrennt.mock.calls.length, vi.mocked(console.warn).mock.calls.length]).toEqual([0, 0]);
	});
});

it('Bis zum nächsten Versuch dauert es erst Sekunden, dann eine halbe Minute. Fünf Minuten nur, wenn jeder in Home Assistant wieder alles holt', () => {
	const pausen = (...wie: [Parameters<typeof pause_ms>[1], boolean]) => [0, 1, 2, 3, 4, 5, 99].map((n) => pause_ms(n, ...wie) / 1000);
	expect(pausen(undefined, true)).toEqual([1, 2, 5, 10, 30, 30, 30]);
	expect(pausen('unlesbar', true)).toEqual([1, 2, 5, 10, 30, 300, 300]);
	expect(pausen('unlesbar', false)).toEqual(pausen(undefined, true));
	expect(pausen('token', false)).toEqual(Array(7).fill(30));
});

describe('Scheitert der Anfang,', () => {
	const mit = async (bereit: () => Promise<void>, antworten?: (m: Frage, w: Draht) => boolean) => {
		const a = await attrappe((w) => artig(w, (m) => void (antworten?.(m, w) || sagen(w, { id: m.id, type: 'result', success: true, result: { state: 'RUNNING' } }))));
		const o = oeffnen(a.url);
		o.ruf.bereit.mockImplementation(bereit);
		return { ...o, a };
	};
	it('weil Home Assistant eine Frage nicht kennt oder etwas anderes schickt als sonst, sagt die Leitung das dazu', async () => {
		const { l, ruf } = await mit(
			async () => void (await l.frage({ type: 'config/gibt_es_nicht' })),
			(m, w) => m.type.endsWith('nicht') && (sagen(w, { id: m.id, type: 'result', success: false, error: { code: 'unknown_command', message: 'Unknown command.' } }), true)
		);
		await bis(() => ruf.getrennt.mock.calls.length > 0);
		expect(ruf.getrennt.mock.calls[0]).toMatchObject(['unlesbar', { code: 'unknown_command', frage: 'config/gibt_es_nicht' }]);
		ruf.bereit.mockImplementation(async () => void (undefined as unknown as string[]).map(String));
		await bis(() => ruf.getrennt.mock.calls.length > 1);
		expect(ruf.getrennt.mock.calls[1]).toMatchObject(['unlesbar', expect.any(TypeError)]);
		// Im Log steht jedes davon einmal, auch wenn es immer wieder scheitert.
		await bis(() => ruf.getrennt.mock.calls.length > 2);
		expect(vi.mocked(console.warn).mock.calls.filter(([z]) => String(z).includes('ging schief')).map(([, was]) => was)).toEqual(['config/gibt_es_nicht: Unknown command., unknown_command', expect.stringContaining('undefined')]);
		expect(vi.mocked(console.warn).mock.calls.map(String).join()).not.toContain('Home Assistant ist weg');
	});
	it('weil keine Antwort kommt oder die Datenbank nichts annimmt, liegt es nicht daran, was Home Assistant schickt', async () => {
		const { l, ruf } = await mit(async () => void (await l.frage({ type: 'stumm' }, 30)), (m) => m.type === 'stumm');
		await bis(() => ruf.getrennt.mock.calls.length > 0);
		expect(ruf.getrennt.mock.calls[0]).toMatchObject([undefined, { code: 'zeit', frage: 'stumm' }]);
		ruf.bereit.mockImplementation(() => Promise.reject(Object.assign(new Error('Failed query'), { query: 'select 1', params: [] })));
		await bis(() => ruf.getrennt.mock.calls.length > 1);
		expect(woran(ruf)).toEqual([undefined, undefined]);
	});
	it('kommt „Erneut versuchen“ zurück, sobald sich etwas entschieden hat, und steht sie schon, gleich', async () => {
		const { l, ruf } = await mit(() => Promise.reject(new Error('gerade nicht')));
		await bis(() => ruf.getrennt.mock.calls.length > 0);
		await l.nochmal();
		expect(ruf.getrennt.mock.calls.length).toBe(2);
		ruf.bereit.mockImplementation(async () => {});
		await l.nochmal();
		expect(l.steht).toBe(true);
		await l.nochmal();
		l.beenden();
		await l.nochmal();
	});
});
