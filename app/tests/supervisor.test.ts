/** Der Supervisor erkennt die App am Socket. Am TCP-Port lauscht niemand. */
import { createServer } from 'node:http';
import { once } from 'node:events';
import { expect, it, vi } from 'vitest';
import { WebSocketServer } from 'ws';
import { Leitung } from '#lib/server/ha/leitung';
import { pruefen, zugang_herkunft, zugang_lesen } from '#lib/server/ha/zugang';

const socket = vi.hoisted(() => `./.supervisor-${process.pid}.sock`);
vi.mock('./umgebung', async (echt) => ({ ...(await echt<object>()), HA_APP_SLUG: 'local_hus', HA_URL: 'http://127.0.0.1:0/core', HA_SOCKET: socket }));

it('liest die Konfiguration und hält die Leitung über den Socket, auch ohne Token', async () => {
	const wege: string[] = [];
	const server = createServer((anfrage, antwort) => {
		wege.push(anfrage.url!);
		antwort.end(JSON.stringify({ version: '2026.12.4', components: [] }));
	});
	const ws = new WebSocketServer({ server });
	ws.on('connection', (leitung, anfrage) => {
		wege.push(anfrage.url!);
		leitung.send(JSON.stringify({ type: 'auth_required' }));
		leitung.on('message', (daten) => {
			const { type, id } = JSON.parse(String(daten));
			if (type === 'auth') leitung.send(JSON.stringify({ type: 'auth_ok' }));
			if (type === 'get_config') leitung.send(JSON.stringify({ id, type: 'result', success: true, result: { state: 'RUNNING' } }));
		});
	});
	server.listen(socket);
	await once(server, 'listening');
	let leitung: Leitung | undefined;
	try {
		expect(await zugang_herkunft()).toBe('app');
		const z = (await zugang_lesen())!;
		expect(await pruefen(z)).toMatchObject({ stand: 'verbunden' });
		const da = Promise.withResolvers<void>();
		leitung = new Leitung(z, { bereit: async () => da.resolve(), getrennt: () => da.reject(new Error('Keine Verbindung')), startet: () => {} });
		leitung.oeffnen();
		await da.promise;
		expect(wege).toEqual(['/core/api/config', '/core/api/websocket']);
	} finally {
		leitung?.beenden();
		ws.close();
		server.close();
	}
});
