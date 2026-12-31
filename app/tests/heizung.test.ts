/** Wann sich eine Heizung meldet, die sonst aus ist (lib/heizung.ts). */
import { describe, expect, it } from 'vitest';
import { ANLAUF_S, dauer_text, Heizwache, PAUSE_S, type Heizung } from '#lib/heizung';
import { will } from '#lib/abwesend';

const T0 = Date.parse('2026-12-31T06:00:00+01:00') / 1000;
const MIN = 60;
const buero = (mehr: Partial<Heizung> = {}): Heizung => ({ id: 'climate.heizkreis_a', lang: 'Heizung im Büro', laeuft: false, ...mehr });
/** Eine Wache, die sie schon kennt. */
const kennt = () => {
	const w = new Heizwache();
	w.sehen([buero()], T0 - 3600);
	return w;
};
const arten = (l: ReturnType<Heizwache['sehen']>) => l.map((a) => a.art);

describe('an', () => {
	it('wartet nach dem Meldetermin auf ein Lebenszeichen, wenn das Thermostat fehlt', () => {
		const w = kennt();
		w.sehen([buero({ laeuft: true })], T0);
		expect(w.sehen([buero({ laeuft: null })], T0 + ANLAUF_S)).toEqual([]);
		expect(w.naechste()).toBeNull();
		expect(arten(w.sehen([buero({ laeuft: true })], T0 + ANLAUF_S + 1))).toEqual(['heizung']);
	});
	it('meldet sich erst, wenn sie ein paar Minuten läuft, und nur einmal', () => {
		const w = kennt();
		expect(w.sehen([buero({ laeuft: true, watt: 1104 })], T0)).toEqual([]);
		expect(w.naechste()).toBe(T0 + ANLAUF_S);
		const [a, ...rest] = w.sehen([buero({ laeuft: true, watt: 1104 })], T0 + ANLAUF_S);
		expect(rest).toEqual([]);
		expect(a).toMatchObject({ art: 'heizung', id: 'climate.heizkreis_a', titel: 'Heizung im Büro ist an', um: T0 });
		expect(a.text).toBe('Seit 06:00 Uhr, 1.100\u00a0W.');
		expect(w.sehen([buero({ laeuft: true })], T0 + 3600)).toEqual([]);
		expect(w.naechste()).toBeNull();
	});
	it('nimmt die Zeit vom Sensor, wenn er sie kennt', () => {
		const w = kennt();
		const [a] = w.sehen([buero({ laeuft: true, seit: T0 - 10 * MIN })], T0);
		expect(a).toMatchObject({ art: 'heizung', um: T0 - 10 * MIN });
		expect(a.text).toBe('Seit 05:50 Uhr.');
	});
	it('meldet kurzes Takten nicht, auch nicht das Ende', () => {
		const w = kennt();
		w.sehen([buero({ laeuft: true })], T0);
		expect(arten(w.sehen([buero()], T0 + 60))).toEqual([]);
		expect(arten(w.sehen([buero()], T0 + 60 + PAUSE_S))).toEqual([]);
		expect(w.naechste()).toBeNull();
		// Danach fängt sie von vorn an.
		expect(arten(w.sehen([buero({ laeuft: true })], T0 + 3600))).toEqual([]);
		expect(arten(w.sehen([buero({ laeuft: true })], T0 + 3600 + ANLAUF_S))).toEqual(['heizung']);
	});
	it('zählt eine Pause unter fünf Minuten nicht als Ende', () => {
		const w = kennt();
		w.sehen([buero({ laeuft: true })], T0);
		w.sehen([buero({ laeuft: true })], T0 + ANLAUF_S);
		expect(arten(w.sehen([buero()], T0 + 30 * MIN))).toEqual([]);
		expect(w.naechste()).toBe(T0 + 30 * MIN + PAUSE_S);
		expect(arten(w.sehen([buero({ laeuft: true })], T0 + 32 * MIN))).toEqual([]);
		expect(arten(w.sehen([buero()], T0 + 40 * MIN))).toEqual([]);
		const [aus] = w.sehen([buero()], T0 + 40 * MIN + PAUSE_S);
		expect(aus).toMatchObject({ art: 'heizung_aus', titel: 'Heizung im Büro ist aus' });
		expect(aus.text).toBe('Lief 40\u00a0Minuten.');
	});
});

describe('nach einem Neustart von Hus', () => {
	it('sagt nichts, wenn sie schon lief, und auch kein „aus“ mit falscher Dauer', () => {
		const w = new Heizwache();
		expect(arten(w.sehen([buero({ laeuft: true, seit: T0 - 3600 })], T0))).toEqual([]);
		expect(arten(w.sehen([buero({ laeuft: true, seit: T0 - 3600 })], T0 + ANLAUF_S))).toEqual([]);
		expect(arten(w.sehen([buero()], T0 + 2 * 3600))).toEqual([]);
		expect(arten(w.sehen([buero()], T0 + 2 * 3600 + PAUSE_S))).toEqual([]);
		// Die nächste Runde meldet sich wieder.
		w.sehen([buero({ laeuft: true })], T0 + 3 * 3600);
		expect(arten(w.sehen([buero({ laeuft: true })], T0 + 3 * 3600 + ANLAUF_S))).toEqual(['heizung']);
	});
});

describe('wenn der Sensor sich nicht meldet', () => {
	it('gilt, was er zuletzt sagte, und es kommt nichts doppelt', () => {
		const w = kennt();
		w.sehen([buero({ laeuft: true })], T0);
		expect(arten(w.sehen([buero({ laeuft: null })], T0 + MIN))).toEqual([]);
		expect(w.naechste()).toBe(T0 + ANLAUF_S);
		expect(arten(w.sehen([buero({ laeuft: true })], T0 + ANLAUF_S))).toEqual(['heizung']);
		expect(arten(w.sehen([buero({ laeuft: null })], T0 + 2 * 3600))).toEqual([]);
		expect(arten(w.sehen([buero({ laeuft: true })], T0 + 2 * 3600 + MIN))).toEqual([]);
	});
});

describe('Heizungen nebeneinander', () => {
	it('melden sich je für sich', () => {
		const w = new Heizwache();
		const bad = (laeuft: boolean): Heizung => ({ id: 'climate.heizkreis_b', lang: 'Heizung im Bad', laeuft });
		w.sehen([buero(), bad(false)], T0 - 60);
		w.sehen([buero({ laeuft: true }), bad(false)], T0);
		expect(w.sehen([buero({ laeuft: true }), bad(true)], T0 + ANLAUF_S).map((a) => a.id)).toEqual(['climate.heizkreis_a']);
		expect(w.sehen([buero({ laeuft: true }), bad(true)], T0 + 2 * ANLAUF_S).map((a) => a.id)).toEqual(['climate.heizkreis_b']);
	});
	it('vergisst eine, die aus der Einrichtung verschwand', () => {
		const w = new Heizwache();
		w.sehen([buero({ laeuft: true })], T0);
		w.sehen([], T0 + MIN);
		expect(w.naechste()).toBeNull();
		w.sehen([buero({ laeuft: false })], T0 + 2 * MIN);
		expect(w.naechste()).toBeNull();
	});
});

describe('wer es bekommt', () => {
	it('wer eine Heizung abstellt, bekommt weder „an“ noch „aus“ von ihr, aber von den anderen', () => {
		const aus = new Set(['climate.heizkreis_c']);
		expect(will(aus, { art: 'heizung', id: 'climate.heizkreis_c' })).toBe(false);
		expect(will(aus, { art: 'heizung_aus', id: 'climate.heizkreis_c' })).toBe(false);
		expect(will(aus, { art: 'heizung', id: 'climate.heizkreis_a' })).toBe(true);
		expect(will(aus, { art: 'heizung_aus', id: 'climate.heizkreis_a' })).toBe(true);
	});
	it('hat nichts mit den Schaltern für Türen und Klingel zu tun', () => {
		expect(will(new Set(['tueren', 'klingel', 'person']), { art: 'heizung', id: 'climate.heizkreis_a' })).toBe(true);
	});
});

describe('Dauer', () => {
	it.each([
		[30, '1\u00a0Minute'],
		[40 * 60, '40\u00a0Minuten'],
		[3600, '1\u00a0Stunde'],
		[2 * 3600 + 28 * 60, '2\u00a0Stunden 28\u00a0Minuten'],
		[3 * 3600, '3\u00a0Stunden']
	])('%i Sekunden sind %s', (s, text) => expect(dauer_text(s)).toBe(text));
});
