/** Kein Geheimnis im Log (lib/server/log.ts). */
import { expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { handleError } from '../src/hooks.server';
import { fuers_log, grund } from '#lib/server/log';
import { pruefen } from '#lib/server/ha/zugang';

it('eine gescheiterte Abfrage steht ohne ihre Werte da, aber mit Ursache und Stelle', async () => {
	const e = await db.execute(sql`select * from gibt_es_nicht where schluessel = ${'GEHEIM'}`).then(
		() => null,
		(x: Error) => x
	);
	expect(e!.message).toContain('GEHEIM');
	for (const text of [fuers_log(e), grund(e)]) {
		expect(text).not.toContain('GEHEIM');
		expect(text).toContain('gibt_es_nicht');
	}
	expect(fuers_log(e)).toMatch(/\n\s+at /);
});
it('ein Fehler nennt den Weg, nicht den Token aus der Adresse', () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const event = { request: new Request('http://hus.test/'), url: new URL('http://hus.test/einladung/GEHEIM'), route: { id: '/einladung/[token]' } };
	void handleError({ kind: 'unknown', error: new Error('Datenbank weg'), event } as never);
	expect(log.mock.calls.flat().join(' ')).toMatch(/GET \/einladung\/\[token\]: .*Datenbank weg/);
	expect(JSON.stringify(log.mock.calls)).not.toContain('GEHEIM');
	log.mockRestore();
});
it('ein Schlüssel mit Zeilenumbruch steht nicht in der Meldung', async () => {
	const warnen = vi.spyOn(console, 'warn').mockImplementation(() => {});
	expect((await pruefen({ url: 'http://127.0.0.1:9', schluessel: 'eyJ.GEHEIM\nTEIL2' })).stand).toBe('fehler');
	expect(JSON.stringify(warnen.mock.calls)).not.toContain('GEHEIM');
	warnen.mockRestore();
});
it('„fetch failed“ sagt nichts: Was dahintersteckt, steht dabei', () => {
	const f = new TypeError('fetch failed', { cause: Object.assign(new Error('unable to get local issuer certificate'), { code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }) });
	expect(grund(f)).toBe('fetch failed, unable to get local issuer certificate, UNABLE_TO_GET_ISSUER_CERT_LOCALLY');
	expect(fuers_log(f)).toMatch(/fetch failed[^]*\n\s+at [^]*\n    Ursache: unable to get local issuer certificate/);
});
it('Benutzer und Passwort aus einer Adresse stehen nicht da', async () => {
	const f = await fetch('http://metrik:GEHEIM@127.0.0.1:9/import').catch((e) => e);
	expect(f.message).toContain('GEHEIM');
	for (const text of [grund(f), fuers_log(f)]) {
		expect(text).not.toContain('GEHEIM');
		expect(text).toContain('http://…@127.0.0.1:9/import');
	}
});
it('anderes bleibt, wie es ist', () => {
	expect([grund(new Error('fetch failed')), grund('so nicht')]).toEqual(['fetch failed', 'so nicht']);
	expect(fuers_log(new Error('kaputt'))).toContain('kaputt');
});
