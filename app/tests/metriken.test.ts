/** VictoriaMetrics hinter einem Passwort: Name und Passwort stehen in der Adresse, gehen in die Kopfzeile und nie ins Log. */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { json_holen, mit_zugang } from '#lib/server/abruf';
import { metriken_starten } from '#lib/server/metriken';
import { variables } from '../src/env';
import { bis } from './hilfe';

const env = vi.hoisted(() => ({ metrik: undefined as string | undefined }));
vi.mock('./umgebung', async (echt) => Object.defineProperty({ ...((await echt()) as object) }, 'METRIK_URL', { get: () => env.metrik, enumerable: true }));

const ERLAUBT = `Basic ${Buffer.from('hus:ge heim%').toString('base64')}`;
let server: Server;
let gekommen: { weg: string; wer?: string; text: string }[] = [];
const adresse = (weg: string, wer = 'hus:ge%20heim%25@') => `http://${wer}127.0.0.1:${(server.address() as AddressInfo).port}${weg}`;

beforeAll(async () => {
	server = createServer((q, a) => {
		let text = '';
		q.on('data', (d) => (text += d)).on('end', () => {
			gekommen.push({ weg: q.url!, wer: q.headers.authorization, text });
			a.writeHead(q.headers.authorization === ERLAUBT ? 200 : 401).end('{"da":true}');
		});
	});
	await new Promise<void>((f) => server.listen(0, '127.0.0.1', f));
});
afterAll(() => void server.close());
beforeEach(() => void (gekommen = []));
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it('Abfragen melden sich damit an', async () => {
	expect(await json_holen(adresse('/api/v1/query_range?x=1'), { headers: { accept: 'application/json' } })).toEqual({ da: true });
	expect(gekommen).toMatchObject([{ weg: '/api/v1/query_range?x=1', wer: ERLAUBT }]);
	await expect(json_holen(adresse('/', 'hus:falsch@'))).rejects.toThrow(/^401 von 127\.0\.0\.1/);
});

it('die Zahlen über Hus auch, und scheitert es, steht das Passwort nicht im Log', async () => {
	const gewarnt = vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] });
	env.metrik = adresse('/api/v1/import/prometheus');
	metriken_starten();
	vi.advanceTimersByTime(15_000);
	vi.useRealTimers();
	await bis(() => gekommen.length > 0);
	expect(gekommen[0]).toMatchObject({ weg: '/api/v1/import/prometheus', wer: ERLAUBT });
	expect(gekommen[0].text).toContain('hus_info');
	expect(gewarnt).not.toHaveBeenCalled();

	vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] });
	env.metrik = 'http://hus:ge%20heim@127.0.0.1:9/import';
	metriken_starten();
	vi.advanceTimersByTime(15_000);
	vi.useRealTimers();
	await bis(() => gewarnt.mock.calls.length > 0);
	expect(gewarnt.mock.calls.flat().join(' ')).not.toMatch(/heim/);
});

it('ohne beides bleibt die Adresse, wie sie ist, und was im Passwort keine Kodierung ist, gilt, wie es dasteht', () => {
	expect(mit_zugang('http://vm:8428/x?y=1')).toEqual({ url: 'http://vm:8428/x?y=1', kopf: {} });
	for (const passwort of ['100%', 'a%abc', 'ge heim%', 'ü%'])
		expect(mit_zugang(`http://hus:${passwort}@vm:8428/x`)).toEqual({ url: 'http://vm:8428/x', kopf: { authorization: `Basic ${Buffer.from(`hus:${passwort}`).toString('base64')}` } });
});

describe.each(['VM_URL', 'METRIK_URL'] as const)('%s hält den Start auf und sagt, was hilft, ohne die Adresse zu nennen', (name) => {
	const pruefen = (wert: string) => {
		const r = variables[name].schema['~standard'].validate(wert) as { value?: string; issues?: { message: string }[] };
		return r.issues ? r.issues[0].message : r.value;
	};
	it('nur, wenn sie nicht stimmt', () => {
		for (const gut of ['http://vm:8428', 'http://hus:geheim@vm:8428/x', 'https://hus:ge%2Fheim@vm.example.net']) expect(pruefen(gut)).toBe(gut);
		expect(pruefen('')).toBeUndefined();
	});
	it('ohne http://', () => {
		for (const falsch of ['vm:8428', 'hus:geheim@vm:8428', 'ftp://hus:geheim@vm']) {
			expect(pruefen(falsch)).toBe(`${name} ist keine http(s)-Adresse. Sie fängt mit http:// oder https:// an.`);
		}
	});
	it('mit einem Zeichen im Passwort, das kodiert sein müsste', () => {
		// Vor dem / nur Ziffern oder noch ein @: Für sich ist sie dann gültig, nur der Server ein anderer.
		for (const falsch of ['ge/heim', 'ge#heim', 'ge?heim', 'ge\\heim', '12/heim', '12\\heim', 'g@e/heim']) {
			const sagt = pruefen(`http://hus:${falsch}@vm:8428`);
			expect(sagt).toMatch(new RegExp(`^${name} lässt sich nicht lesen\\..* / als %2F`));
			expect(sagt).not.toMatch(/heim|8428/);
		}
	});
});
