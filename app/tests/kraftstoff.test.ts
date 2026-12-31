/** Was Kraftstoff kostet und wann das günstig ist (lib/server/kraftstoff.ts): die Regel für sich, und an einem Haus, das mal zu wenig weiß. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { db } from '#lib/server/db';
import { zugang } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { TAKT } from '#lib/server/ha/leitung';
import type { HaZustand } from '#lib/server/ha/modell';
import { haus, haus_beenden, kraftstoff, verbinden } from '#lib/server/haus';
import { guenstig, kraftstoffpreis, preis_von, steht_still, type Stunde } from '#lib/server/kraftstoff';
import { gestellte_zeit } from './gestellte_zeit';
import { bald, bis, leeren } from './hilfe';

const z = (state: string, einheit?: string): HaZustand => ({ state, attributes: einheit ? { unit_of_measurement: einheit } : {}, seit: 0 });
const JETZT = new Date('2026-12-15T14:00:00+01:00');
/** Je Tag 24 Stunden, der älteste zuerst, der letzte endet jetzt. Eine Zahl gilt den ganzen Tag, zwei sind der billigste und der teuerste Preis. */
const tage_mit = (l: (number | [number, number])[], jetzt = JETZT): Stunde[] =>
	l.flatMap((p, i) => Array.from({ length: 24 }, (_, h) => ({ start: jetzt.getTime() - (l.length - i) * 86_400_000 + h * 3_600_000, min: typeof p === 'number' ? p : p[0], max: typeof p === 'number' ? p : p[1] })));
const ZWEI_WOCHEN = tage_mit(Array.from({ length: 14 }, (_, i): [number, number] => (i === 3 ? [1.539, 1.789] : [1.579, 1.759])));

describe('Was der Sensor sagt', () => {
	it.each<[string, HaZustand | undefined, number | null]>([
		['Euro', z('1.659', '€'), 1.659],
		['Euro je Liter', z('1.659', '€/L'), 1.659],
		['ausgeschrieben', z('1.659', 'EUR/l'), 1.659],
		['ohne Einheit', z('1.66'), 1.66],
		['etwas anderes', z('62', '%'), null],
		['Dollar je Gallone', z('3.199', 'USD/gal'), null],
		['Cent', z('165.9', 'ct'), null],
		['Cent ohne Einheit', z('165.9'), null],
		['nichts, wenn eine Tankstelle die Sorte nicht hat', z('0', '€'), null],
		['er schweigt', z('unavailable', '€'), null],
		['er weiß es nicht', z('unknown', '€'), null],
		['weniger als nichts', z('-1.6', '€'), null],
		['es gibt ihn nicht', undefined, null]
	])('%s', (_, x, erwartet) => {
		expect(preis_von(x)).toBe(erwartet);
	});
});

describe('Günstig', () => {
	it('ist das unterste Fünftel zwischen dem billigsten und dem teuersten Preis, die Grenze gehört dazu', () => {
		// 1,539 bis 1,789: Ein Fünftel davon sind fünf Cent.
		expect([1.529, 1.539, 1.579, 1.589, 1.59, 1.599, 1.749].map((p) => guenstig(p, ZWEI_WOCHEN))).toEqual([true, true, true, true, false, false, false]);
	});
	it('ist nichts, solange es Preise von weniger als sieben Tagen gibt', () => {
		const tage = (n: number) => guenstig(1.5, ZWEI_WOCHEN.slice(-n * 24));
		// Sechs mal 24 Stunden bis mittags berühren sieben Tage im Kalender.
		expect([1, 3, 5, 6, 7].map(tage)).toEqual([false, false, false, true, true]);
		expect(guenstig(1.5, [])).toBe(false);
	});
	it('auch dann nicht, wenn dazwischen eine Woche lang nichts kam', () => {
		expect(guenstig(1.5, [...ZWEI_WOCHEN.slice(0, 48), ...ZWEI_WOCHEN.slice(-48)])).toBe(false);
	});
	it('ist nichts, wenn der Preis kaum schwankt', () => {
		expect(guenstig(1.639, tage_mit(Array(14).fill([1.639, 1.659])))).toBe(false);
		expect(guenstig(1.639, tage_mit(Array(14).fill([1.639, 1.669])))).toBe(true);
	});
	it('eine Null in der Statistik ist kein Preis', () => {
		const mit_null = ZWEI_WOCHEN.map((s, i) => (i === 200 ? { ...s, min: 0 } : s));
		expect([1.589, 1.599].map((p) => guenstig(p, mit_null))).toEqual([true, false]);
		const still = tage_mit(Array(14).fill(1.719)).map((s, i) => (i === 14 * 24 - 50 ? { ...s, min: 0, max: 0 } : s));
		expect(steht_still(1.719, still, JETZT)).toBe(true);
	});
	it('Stunden ohne Wert zählen nicht mit', () => {
		expect(guenstig(1.5, ZWEI_WOCHEN.map((s, i) => (i < 240 ? { start: s.start, min: null, max: null } : s)))).toBe(false);
		expect(guenstig(1.589, [...ZWEI_WOCHEN, { start: JETZT.getTime() }])).toBe(true);
	});
});

describe('Der Sensor steht', () => {
	const still = tage_mit(Array(14).fill(1.719));
	it('wenn sich eine Woche lang nichts ändert, und erst dann', () => {
		expect(steht_still(1.719, still, JETZT)).toBe(true);
		expect(steht_still(1.719, still.slice(-3 * 24), JETZT), 'drei Tage sagen das noch nicht').toBe(false);
		expect(steht_still(1.719, [], JETZT)).toBe(false);
	});
	it('nicht, wenn er in dieser Woche auch nur einmal anders war oder es gerade ist', () => {
		expect(steht_still(1.719, still.map((s, i) => (i === 14 * 24 - 100 ? { ...s, max: 1.729 } : s)), JETZT)).toBe(false);
		expect(steht_still(1.699, still, JETZT)).toBe(false);
		expect(steht_still(1.579, ZWEI_WOCHEN, JETZT)).toBe(false);
	});
	it('was davor war, zählt nicht', () => {
		expect(steht_still(1.719, [...tage_mit(Array(14).fill([1.5, 1.8])).slice(0, 5 * 24), ...still.slice(-8 * 24)], JETZT)).toBe(true);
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
	/** Jede Tankstelle nur einmal: Hus merkt sich ihre Preise zehn Minuten lang. */
	async function tankstelle(name: string, preis: string, stunden: Stunde[] | null) {
		const id = `sensor.${name}`;
		if (stunden) s.stunden.set(id, stunden as { start: number; min: number; max: number }[]);
		await einrichtung_laden(JSON.stringify({ einstellungen: { auto: { entity: 'sensor.kombi_tank', name: 'Kombi', symbol: 'zapfsaeule', preis: id } } }));
		s.dazu(id, preis, { friendly_name: name, unit_of_measurement: '€' });
		// Vorher stünde „kein Preis“ da, und ein Test, der genau das erwartet, prüfte nichts.
		await bis(() => kraftstoff()?.zustand?.state === preis);
		return id;
	}
	const wochen = (l: Parameters<typeof tage_mit>[0]) => tage_mit(l, new Date());

	it('ohne Eintrag steht dort nichts, und niemand fragt danach', async () => {
		expect(await kraftstoffpreis()).toBeNull();
	});
	it('der Preis, und ob er günstig ist', async () => {
		const id = await tankstelle('eck', '1.579', wochen(Array(14).fill([1.539, 1.789])));
		await bald(async () => expect(await kraftstoffpreis()).toEqual({ wert: 1.579, guenstig: true }));
		s.setzen(id, '1.759');
		await bald(async () => expect(await kraftstoffpreis()).toEqual({ wert: 1.759, guenstig: false }));
		s.setzen(id, 'unavailable');
		await bald(async () => expect(await kraftstoffpreis()).toBeNull());
	});
	it('kennt Home Assistant noch keine Preise von früher, steht er trotzdem da', async () => {
		await tankstelle('neu', '1.619', null);
		await bald(async () => expect(await kraftstoffpreis()).toEqual({ wert: 1.619, guenstig: false }));
	});
	it('auch, wenn die Frage danach scheitert. Beim nächsten Mal fragt Hus wieder', async () => {
		await tankstelle('stoerrisch', '1.539', wochen(Array(14).fill([1.539, 1.789])));
		await bald(() => expect(haus().auto?.name).toBe('Kombi'));
		s.stoerung.bei = { frage: 'recorder/statistics_during_period', tun: () => { throw new Error('keine Statistik'); } };
		await bald(async () => expect(await kraftstoffpreis()).toMatchObject({ wert: 1.539 }));
		await bald(async () => expect(await kraftstoffpreis()).toEqual({ wert: 1.539, guenstig: true }));
	});
	it('steht er seit einer Woche, zeigt Hus ihn nicht mehr', async () => {
		await tankstelle('zu', '1.719', wochen(Array(14).fill(1.719)));
		expect(await kraftstoffpreis()).toBeNull();
		// Zehn Minuten später scheitert die Frage. Dann gilt, was Hus zuletzt wusste, und der alte Preis taucht nicht wieder auf.
		await new Promise((f) => setTimeout(f, 11 * 60_000));
		s.stoerung.bei = { frage: 'recorder/statistics_during_period', tun: () => { throw new Error('keine Statistik'); } };
		expect(await kraftstoffpreis()).toBeNull();
		expect(s.stoerung.bei, 'gefragt hat es').toBeNull();
		s.setzen('sensor.zu', '1.699');
		await bald(async () => expect(await kraftstoffpreis()).toMatchObject({ wert: 1.699 }));
	});
	it('antwortet die Statistik nie, wartet darauf niemand lange', async () => {
		await tankstelle('stumm', '1.539', wochen(Array(14).fill([1.539, 1.789])));
		s.stoerung.stumm = 'recorder/statistics_during_period';
		const von = performance.now();
		expect(await kraftstoffpreis()).toEqual({ wert: 1.539, guenstig: false });
		expect(performance.now() - von).toBeLessThan(2000);
		s.stoerung.stumm = null;
	});
	it('ohne Verbindung fragt Hus gar nicht erst, der letzte Preis bleibt', async () => {
		await tankstelle('allein', '1.539', wochen(Array(14).fill([1.539, 1.789])));
		await bald(async () => expect(await kraftstoffpreis()).toEqual({ wert: 1.539, guenstig: true }));
		s.abreissen();
		await bis(() => haus().leitung !== 'ja');
		// Auch lange danach, wenn der Zwischenspeicher nichts mehr hergibt.
		vi.setSystemTime(Date.now() + 11 * 60_000);
		const gewarnt = vi.mocked(console.warn).mock.calls.length;
		expect(await kraftstoffpreis()).toEqual({ wert: 1.539, guenstig: true });
		expect(vi.mocked(console.warn).mock.calls.slice(gewarnt).filter(([x]) => String(x).includes('Preise'))).toEqual([]);
	});
});
