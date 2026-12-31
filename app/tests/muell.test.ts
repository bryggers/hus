/** „Der Müll steht schon draußen“ (lib/server/muell.ts): woran Hus es erkennt, und dass der Hinweis an der Wand dann weggeht. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { db } from '#lib/server/db';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren } from './hilfe';
import { zugang } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { aenderung_fuer_die_wand, fuer_die_wand } from '#lib/server/fuer_die_wand';
import type { HaZustand } from '#lib/server/ha/modell';
import { TAKT } from '#lib/server/ha/leitung';
import { haus, haus_beenden, verbinden } from '#lib/server/haus';
import { muell_lesbar, steht_draussen } from '#lib/server/muell';
import { LEER, einarbeiten } from '#lib/haus';
import { tonnen, zeilen } from '#lib/wand';

const z = (state: string): HaZustand => ({ state, attributes: {}, seit: 0 });
const ABENDS = new Date('2026-12-15T18:00:00+01:00');
const MORGEN = tonnen([{ tag: '2026-12-16', was: 'Papier' }], '2026-12-15', 18);

describe('Woran Hus es erkennt', () => {
	it.each([
		['ein Sensor', { entity: 'binary_sensor.muell_draussen' }, true],
		['ein Helfer, andersherum', { entity: 'input_boolean.muell_offen', bei: 'off' }, true],
		['ein Schalter', { entity: 'switch.muell', bei: 'on' }, true],
		['eine Zahl', { entity: 'sensor.muell' }, false],
		['etwas anderes als an oder aus', { entity: 'switch.muell', bei: 'ja' }, false],
		['ein Tippfehler', { entity: 'switch.muell', wann: 'on' }, false],
		['nichts', null, false]
	])('%s', (_, w, ja) => {
		expect(!!muell_lesbar(w)).toBe(ja);
	});
	it('nur wenn er es wirklich sagt: Schweigt er oder fehlt er, bleibt der Hinweis stehen', () => {
		const m = { entity: 'binary_sensor.muell_draussen' };
		expect([z('on'), z('off'), z('unavailable'), z('unknown'), undefined].map((x) => steht_draussen(m, x))).toEqual([true, false, false, false, false]);
		expect([z('on'), z('off'), z('unavailable'), undefined].map((x) => steht_draussen({ ...m, bei: 'off' }, x))).toEqual([false, true, false, false]);
		expect(steht_draussen(null, z('on'))).toBe(false);
	});
});

describe('An der Wand', () => {
	const texte = (muell_draussen: boolean) => zeilen({ ...LEER, leitung: 'ja', muell_draussen }, MORGEN, ABENDS).gross.map((x) => x.text);
	it('geht der Hinweis weg, sobald alles draußen steht', () => {
		expect([texte(false), texte(true)]).toEqual([['Altpapier rausstellen'], []]);
	});
	it('erfährt der Bildschirm es, sofort und auch, wenn es jemand zurücknimmt', () => {
		expect(fuer_die_wand({ ...LEER, muell_draussen: true }).muell_draussen).toBe(true);
		for (const muell_draussen of [true, false]) {
			const a = aenderung_fuer_die_wand({ muell_draussen }, LEER);
			expect(einarbeiten({ ...LEER, muell_draussen: !muell_draussen }, a!).muell_draussen).toBe(muell_draussen);
		}
	});
});

describe('Am Haus', () => {
	const sonst = { ...TAKT };
	const E = 'binary_sensor.muell_draussen';
	let s: Spielhaus;
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		Object.assign(TAKT, { puls: 300 });
		await leeren();
		s = await spielhaus({ tempo: 0.02 });
		s.dazu(E, 'on', { friendly_name: 'Müll steht draußen' });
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
	const laden = (muell: unknown) => einrichtung_laden(JSON.stringify({ einstellungen: { muell } }));

	it('ohne Eintrag weiß Hus davon nichts', () => {
		expect(haus().muell_draussen).toBe(false);
	});
	it('mit Eintrag gilt, was jetzt ist, und danach jede Änderung', async () => {
		await laden({ entity: E });
		await bis(() => haus().muell_draussen);
		for (const [stand, draussen] of [['off', false], ['on', true], ['unavailable', false], ['on', true]] as const) {
			s.setzen(E, stand);
			await bis(() => haus().muell_draussen === draussen);
		}
	});
	it('auch nach einem Neustart von Home Assistant', async () => {
		s.setzen(E, 'off');
		await bis(() => !haus().muell_draussen);
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		expect(haus().muell_draussen).toBe(false);
		s.setzen(E, 'on');
		await bis(() => haus().muell_draussen);
	});
	it('steht in der Datei zum Sichern, wie es hineinkam, und etwas Falsches kommt nicht hinein', async () => {
		expect((await einrichtung_ausgeben()).einstellungen).toEqual({ muell: { entity: E } });
		await expect(laden({ entity: 'light.sofa' })).rejects.toThrow('Müll');
	});
});
