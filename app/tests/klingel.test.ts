/** Die Klingel (lib/server/klingel.ts): woran Hus sie erkennt, was kein Klingeln ist, und wann es vorbei ist. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { db } from '#lib/server/db';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren } from './hilfe';
import { zugang } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import type { HaZustand } from '#lib/server/ha/modell';
import { TAKT } from '#lib/server/ha/leitung';
import { haus, haus_beenden, verbinden } from '#lib/server/haus';
import { geht_auf, juengstes, klingel_lesbar, klingelt, type Klingel } from '#lib/server/klingel';

const z = (state: string, attributes: Record<string, unknown> = {}): HaZustand => ({ state, attributes, seit: 0 });
const JETZT = Date.parse('2026-12-15T14:00:00Z');

describe('Was ein Klingeln ist', () => {
	const kontakt: Klingel = { entity: 'binary_sensor.klingel' };
	const umgekehrt: Klingel = { ...kontakt, bei: 'off' };
	const ereignis: Klingel = { entity: 'event.klingel', bei: 'ring' };
	it.each<[string, Klingel, HaZustand | undefined, HaZustand | undefined, boolean]>([
		['ein Kontakt geht an', kontakt, z('off'), z('on'), true],
		['er geht wieder aus', kontakt, z('on'), z('off'), false],
		['einer, der in Ruhe an ist, geht aus', umgekehrt, z('on'), z('off'), true],
		['und wieder an', umgekehrt, z('off'), z('on'), false],
		['es ändert sich nur etwas daneben, etwa der Empfang', kontakt, z('on'), z('on'), false],
		['er meldet sich nach einem Aussetzer zurück', umgekehrt, z('unavailable'), z('off'), false],
		['er setzt aus', umgekehrt, z('on'), z('unavailable'), false],
		['Hus sieht ihn zum ersten Mal', umgekehrt, undefined, z('off'), false],
		['er verschwindet', umgekehrt, z('on'), undefined, false],
		['ein Ereignis von eben', ereignis, z('2026-12-15T09:00:00.000+00:00', { event_type: 'ring' }), z('2026-12-15T13:59:59.000+00:00', { event_type: 'ring' }), true],
		['das allererste', ereignis, z('unknown'), z('2026-12-15T13:59:59.000+00:00', { event_type: 'ring' }), true],
		['eins von früher, nach einem Neustart noch einmal', ereignis, z('unavailable'), z('2026-12-15T09:00:00.000+00:00', { event_type: 'ring' }), false],
		['ein anderes, etwa Bewegung', ereignis, z('2026-12-15T09:00:00.000+00:00', { event_type: 'ring' }), z('2026-12-15T13:59:59.000+00:00', { event_type: 'motion' }), false]
	])('%s', (_, k, alt, neu, ja) => {
		expect(klingelt(k, alt, neu, 0, JETZT)).toBe(ja);
	});
	it('ein Ereignis, das nach einem kurzen Aussetzer noch einmal kommt, ist dasselbe Klingeln', () => {
		const [eben, bewegung] = [z('2026-12-15T13:59:48.000+00:00', { event_type: 'ring' }), z('2026-12-15T13:59:52.000+00:00', { event_type: 'motion' })];
		expect(klingelt(ereignis, z('unavailable'), eben, juengstes(0, eben), JETZT)).toBe(false);
		expect(klingelt(ereignis, z('unavailable'), eben, juengstes(juengstes(0, eben), bewegung, z('unavailable')), JETZT), 'auch wenn dazwischen etwas anderes war').toBe(false);
		expect(klingelt(ereignis, z('unavailable'), z('2026-12-15T13:59:59.000+00:00', { event_type: 'ring' }), juengstes(0, eben, bewegung), JETZT)).toBe(true);
		expect(juengstes(7, z('on'), undefined)).toBe(7);
	});
	it.each<[string, HaZustand | undefined, HaZustand | undefined, boolean]>([
		['sie geht auf', z('off'), z('on'), true],
		['eine, die „open“ sagt', z('closed'), z('open'), true],
		['sie war schon offen', z('on'), z('on'), false],
		['sie geht zu', z('on'), z('off'), false],
		['sie meldet sich offen zurück: Wann sie aufging, weiß niemand', z('unavailable'), z('on'), false],
		['Hus sieht sie zum ersten Mal', undefined, z('on'), false]
	])('die Tür: %s', (_, alt, neu, ja) => {
		expect(geht_auf(alt, neu)).toBe(ja);
	});
	it.each<[string, unknown, boolean]>([
		['ein Kontakt', { entity: 'binary_sensor.klingel' }, true],
		['mit allem', { entity: 'binary_sensor.klingel', bei: 'off', tuer: 'binary_sensor.haustuer' }, true],
		['ein Ereignis', { entity: 'event.klingel', bei: 'ring' }, true],
		['ohne Entity', { bei: 'off' }, false],
		['ein Licht', { entity: 'light.klingel' }, false],
		['ein Kontakt, der „ring“ meldet', { entity: 'binary_sensor.klingel', bei: 'ring' }, false],
		['ein Tippfehler', { entity: 'binary_sensor.klingel', tür: 'binary_sensor.haustuer' }, false],
		['eine Tür, die keine Entity ist', { entity: 'binary_sensor.klingel', tuer: 'Haustür' }, false],
		['nichts', null, false],
		['ein Wort', 'klingel', false]
	])('eintragen lässt sich: %s', (_, w, ja) => {
		expect(!!klingel_lesbar(w)).toBe(ja);
	});
});

describe('Am Haus', () => {
	const sonst = { ...TAKT };
	let s: Spielhaus;
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		Object.assign(TAKT, { puls: 300 });
		await leeren();
		s = await spielhaus({ tempo: 0.02 });
		s.dazu('binary_sensor.klingel', 'on', { friendly_name: 'Klingel', device_class: 'door' });
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		Object.assign(TAKT, sonst);
		vi.restoreAllMocks();
	});
	const laden = async (klingel: unknown) => einrichtung_laden(JSON.stringify({ einstellungen: { klingel } }));

	it('ohne Eintrag klingelt nichts', async () => {
		s.setzen('binary_sensor.klingel', 'off');
		s.setzen('binary_sensor.klingel', 'on');
		await new Promise((f) => setTimeout(f, 80));
		expect(haus().geklingelt).toBeNull();
	});
	it('mit Eintrag steht da, wann, und geht die Tür auf, ist es vorbei', async () => {
		await laden({ entity: 'binary_sensor.klingel', bei: 'off', tuer: 'binary_sensor.haustuer' });
		expect(haus().geklingelt).toBeNull();
		s.setzen('binary_sensor.klingel', 'off');
		await bis(() => haus().geklingelt !== null);
		expect(Math.abs(haus().geklingelt! - Date.now() / 1000)).toBeLessThan(5);
		s.setzen('binary_sensor.klingel', 'on');
		s.setzen('binary_sensor.haustuer', 'on');
		await bis(() => haus().geklingelt === null);
		s.setzen('binary_sensor.haustuer', 'off');
	});
	it('stand die Tür beim Klingeln schon offen, bleibt es stehen, bis sie noch einmal aufgeht', async () => {
		s.setzen('binary_sensor.haustuer', 'on');
		s.setzen('binary_sensor.klingel', 'off');
		await bis(() => haus().geklingelt !== null);
		s.setzen('binary_sensor.klingel', 'on');
		s.setzen('binary_sensor.haustuer', 'on', { linkquality: 80 });
		await new Promise((f) => setTimeout(f, 80));
		expect(haus().geklingelt).not.toBeNull();
		s.setzen('binary_sensor.haustuer', 'off');
		s.setzen('binary_sensor.haustuer', 'on');
		await bis(() => haus().geklingelt === null);
		s.setzen('binary_sensor.haustuer', 'off');
	});
	it('die Tür muss Hus nicht zeigen, und ein Ereignis gilt einmal, auch wenn es wiederkommt', async () => {
		s.dazu('event.klingel', 'unknown', { friendly_name: 'Klingel' });
		s.dazu('binary_sensor.versteckt', 'off', { friendly_name: 'Versteckt', device_class: 'door' });
		await laden({ entity: 'event.klingel', bei: 'ring', tuer: 'binary_sensor.versteckt' });
		expect(haus().geraete['binary_sensor.versteckt']).toBeUndefined();
		const eben = new Date().toISOString();
		s.setzen('event.klingel', eben, { event_type: 'ring' });
		await bis(() => haus().geklingelt !== null);
		s.setzen('binary_sensor.versteckt', 'on');
		await bis(() => haus().geklingelt === null);
		s.setzen('event.klingel', 'unavailable');
		s.setzen('event.klingel', eben, { event_type: 'ring' });
		await new Promise((f) => setTimeout(f, 80));
		expect(haus().geklingelt).toBeNull();
		await laden({ entity: 'binary_sensor.klingel', bei: 'off', tuer: 'binary_sensor.haustuer' });
	});
	it('steht in der Datei zum Sichern, wie sie hineinkam, und etwas Falsches kommt nicht hinein', async () => {
		expect((await einrichtung_ausgeben()).einstellungen).toEqual({ klingel: { entity: 'binary_sensor.klingel', bei: 'off', tuer: 'binary_sensor.haustuer' } });
		await expect(laden({ entity: 'light.sofa' })).rejects.toThrow('Klingel');
	});
});
