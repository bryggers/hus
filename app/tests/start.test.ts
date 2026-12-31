/** Der Start: was start.sh im Container vorbereitet, und wenn die Datenbank dabei noch einmal weggeht. */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { konfig_setzen } from '#lib/server/anmeldung_konfig';
import { kalender_nachsehen, verbinden } from '#lib/server/haus';
import { init } from '../src/hooks.server';
import { bis, leeren } from './hilfe';

vi.mock('../src/lib/server/haus', async (echt) => ({ ...((await echt()) as object), verbinden: vi.fn(async () => {}), kalender_nachsehen: vi.fn() }));

beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	await leeren();
});
afterAll(() => {
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
beforeEach(() => void vi.mocked(verbinden).mockReset());

describe('Beim Start', () => {
	it('verbindet sich Hus mit Home Assistant, auch wenn die Datenbank dabei noch einmal weg ist', async () => {
		vi.mocked(verbinden).mockRejectedValueOnce(new Error('the database system is starting up')).mockResolvedValue(undefined);
		await init();
		await bis(() => vi.mocked(verbinden).mock.calls.length > 1);
	});
	it('jede Minute sieht es nach, ob ein Termin vorbei ist: Das meldet niemand', async () => {
		const takt = vi.spyOn(globalThis, 'setInterval');
		await init();
		expect(kalender_nachsehen).not.toHaveBeenCalled();
		for (const [tun, ms] of takt.mock.calls) if (ms === 60_000) (tun as () => void)();
		expect(kalender_nachsehen).toHaveBeenCalledTimes(1);
	});
});

describe('start.sh', () => {
	const ordner = mkdtempSync(join(tmpdir(), 'hus-start-'));
	const geheim = join(ordner, 'geheim');
	const vapid = join(geheim, 'vapid.json');
	/** Statt Migration und Server steht am Ende nur da, womit er liefe. */
	const node = `#!/bin/sh
case "$1" in
-e) exec "${process.execPath}" "$@" ;;
build/index.js) exec "${process.execPath}" -p 'JSON.stringify(process.env)' ;;
esac
`;
	function starten(umgebung: Record<string, string> = {}) {
		const r = spawnSync('sh', ['start.sh'], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', env: { PATH: `${ordner}:${process.env.PATH}`, HUS_GEHEIM: geheim, ...umgebung } });
		return { env: JSON.parse(r.stdout.trimEnd().split('\n').at(-1)!) as Record<string, string | undefined>, sagt: r.stdout + r.stderr };
	}
	beforeEach(() => {
		rmSync(geheim, { recursive: true, force: true });
		writeFileSync(join(ordner, 'node'), node, { mode: 0o755 });
		mkdirSync(geheim);
		writeFileSync(join(geheim, 'db_passwort'), 'geheim/mit#allem\n');
	});
	afterAll(() => rmSync(ordner, { recursive: true, force: true }));

	it('nimmt beim ersten Mal das Passwort der Datenbank und legt die Schlüssel für Mitteilungen an, nur für sich lesbar', () => {
		const { env } = starten();
		expect(env.DATABASE_URL).toBe('postgres://hus:geheim%2Fmit%23allem@db:5432/hus');
		expect(statSync(vapid).mode & 0o777).toBe(0o600);
		const erste = readFileSync(vapid, 'utf8');
		expect([env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY]).toEqual([JSON.parse(erste).publicKey, JSON.parse(erste).privateKey]);
		starten();
		expect(readFileSync(vapid, 'utf8')).toBe(erste);
	});

	// Apple nimmt keine Mitteilung mit einem Kontakt an, den es nur zu Hause gibt.
	it.each(['https://haus.lan', 'https://nas.local:3200', 'https://hus.example.net', 'http://192.168.1.20:3200'])('nennt dem Push-Dienst nie die eigene Adresse, auch nicht %s', (ORIGIN) => {
		expect(starten({ ORIGIN }).env.VAPID_SUBJECT).toBe('https://github.com/bryggers/hus');
	});
	it('ein eigener Kontakt gilt', () => {
		expect(starten({ VAPID_SUBJECT: 'mailto:anna@example.net' }).env.VAPID_SUBJECT).toBe('mailto:anna@example.net');
	});

	// Wer sie von Hand zurückkopiert, legt sie als root an.
	it.skipIf(process.getuid?.() === 0)('darf es die Schlüssel nicht lesen, sagt es, was hilft, und startet trotzdem', () => {
		starten();
		const vorher = readFileSync(vapid, 'utf8');
		chmodSync(vapid, 0o000);
		const { env, sagt } = starten();
		expect(sagt).toContain('docker compose exec -u root hus chown 1001:1001');
		expect(env).not.toHaveProperty('VAPID_PUBLIC_KEY');
		chmodSync(vapid, 0o600);
		expect(readFileSync(vapid, 'utf8')).toBe(vorher);
	});
	it('sind sie beschädigt, auch', () => {
		writeFileSync(vapid, '{"publicKey":');
		const { env, sagt } = starten();
		expect(sagt).toContain('beschädigt');
		expect(env).not.toHaveProperty('VAPID_PUBLIC_KEY');
	});
	it('ohne /geheim gilt nur die Umgebung', () => {
		const { env, sagt } = starten({ HUS_GEHEIM: join(ordner, 'gibt-es-nicht'), DATABASE_URL: 'postgres://hus:x@192.0.2.1/hus' });
		expect(env.DATABASE_URL).toBe('postgres://hus:x@192.0.2.1/hus');
		expect(existsSync(join(ordner, 'gibt-es-nicht'))).toBe(false);
		expect(sagt).not.toMatch(/vapid|VAPID_SUBJECT/i);
	});
});
