/** Ränder der Wege: Anfragen, die niemand so schickt, und ein sehr großes Haus. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { bauplan, zuhoeren, type HaZustand, type Register } from '#lib/server/ha/modell';
import { planen } from '#lib/server/plan';
import { g, h, leeren, person, rechenzeit, rufen } from './hilfe';

describe('Anfragen', () => {
	let cookies: Record<string, string>;
	beforeEach(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		await leeren();
		konfig_setzen(konfig_bilden({}));
		cookies = { hus_sitzung: (await sitzung_anlegen((await person('Anna')).id)).id };
	});
	afterEach(() => {
		konfig_setzen(undefined);
		vi.restoreAllMocks();
	});
	it('mit `null`, einer Zahl oder einer Liste statt eines Objekts sind falsch, kein Fehler im Server', async () => {
		for (const weg of ['/schalten', '/passkey']) for (const body of [null, 5, 'x', [], true]) expect((await rufen('POST', weg, { cookies, body })).status, `${weg} ${JSON.stringify(body)}`).toBe(400);
	});
	it('nach einem Profilbild mit einer Kennung, die nur fast eine ist: gibt es nicht', async () => {
		for (const id of ['-'.repeat(36), 'a'.repeat(36), '00000000-0000-0000-0000-00000000000-']) {
			await expect(rufen('GET', `/benutzerbild/${id}`, { cookies }), id).rejects.toMatchObject({ status: 404 });
		}
	});
});

describe('Text für den Apple TV', () => {
	const haus = h([g('media_player.tv', 'tv', { an: true, tippt: true })]);
	const text = (roh: string) => planen(haus, 'alles', { id: 'media_player.tv', was: 'text', text: roh }, { fern: () => ({ remote: 'remote.tv', eintrag: 'e' }) }).rufe[0].daten?.text as string;
	it('wird nicht mitten in einem Zeichen abgeschnitten: Ein halbes nimmt Home Assistant nicht und legt ganz auf', () => {
		expect(text('a'.repeat(300))).toBe('a'.repeat(200));
		expect(text(`${'a'.repeat(199)}😀 mehr`).isWellFormed()).toBe(true);
		expect(text('kaputt \ud83d hier').isWellFormed()).toBe(true);
		expect(text('Krimi 🔪')).toBe('Krimi 🔪');
	});
});

describe('Ein sehr großes Haus', () => {
	it('mit 6000 Entities ist in einem Augenblick gebaut: So lange schaltet niemand', () => {
		const zustaende = new Map<string, HaZustand>();
		const register: Register = { bereiche: Array.from({ length: 40 }, (_, i) => ({ area_id: `raum_${i}`, name: `Raum ${i}`, floor_id: `e${i % 4}` })), etagen: [0, 1, 2, 3].map((i) => ({ floor_id: `e${i}`, name: `Etage ${i}`, level: i })), geraete: [], entities: [] };
		for (let i = 0; i < 6000; i++) {
			const id = `${['light', 'sensor', 'binary_sensor', 'switch', 'cover', 'scene'][i % 6]}.x_${i}`;
			// Zweihundert Gruppen zu je neun.
			const mitglieder = i % 60 === 2 || i % 60 === 4 ? { entity_id: Array.from({ length: 9 }, (_, n) => `${id.split('.')[0]}.x_${(i + 6 * (n + 1)) % 6000}`) } : {};
			zustaende.set(id, { state: 'off', attributes: { friendly_name: `Ding ${i}`, device_class: ['window', 'temperature', 'door', 'garage', 'shutter'][i % 5], ...mitglieder }, seit: 0 });
			register.entities.push({ entity_id: id, area_id: `raum_${i % 40}` });
		}
		const ms = rechenzeit();
		const p = bauplan(register, zustaende, { geraete: new Map(), raeume: new Map() });
		zuhoeren(p);
		expect(p.geraete.size).toBeGreaterThan(2000);
		expect(ms()).toBeLessThan(1500);
	});
});
