/** Wann sich eine Pumpe meldet, die sich selbst abgeschaltet hat oder viel zu lange läuft (lib/aufsicht.ts). Die Zeiten kommen aus einem echten Herbst. */
import { describe, expect, it } from 'vitest';
import { zeitzone, zone_setzen } from '#lib/zeit';
import { Aufsicht, not_aus_text, type Fuehler, type Maschine } from '#lib/aufsicht';

const T0 = Date.parse('2026-09-24T08:00:00+02:00') / 1000;
const MIN = 60;
const H = 3600;
const an = (seit: number): Fuehler => ({ an: true, seit });
const aus = (seit = 0): Fuehler => ({ an: false, seit });
const pumpe = (mehr: Partial<Maschine> = {}): Maschine => ({ id: 'switch.pumpe', lang: 'Gartenpumpe', stoerung: aus(), laeuft: aus(), stunden: 3, ...mehr });
/** Eine Aufsicht, die sie schon kennt. */
const kennt = () => {
	const a = new Aufsicht();
	a.sehen([pumpe()], T0);
	return a;
};
const arten = (r: ReturnType<Aufsicht['sehen']>) => [r.neu.map((x) => x.art), r.vorbei.map((x) => x.art)];

describe('Not-Aus', () => {
	it('meldet sich sofort und einmal, und ist zwei Minuten nach dem Ende vorbei', () => {
		const a = kennt();
		expect(a.sehen([pumpe({ stoerung: an(T0 + 5) })], T0 + 5).neu).toEqual([{ art: 'stoerung', id: 'switch.pumpe', titel: 'Gartenpumpe: Not-Aus', um: T0 + 5 }]);
		expect(arten(a.sehen([pumpe({ stoerung: an(T0 + 5) })], T0 + H))).toEqual([[], []]);
		expect(arten(a.sehen([pumpe()], T0 + 2 * H))).toEqual([[], []]);
		expect(a.naechste()).toBe(T0 + 2 * H + 120);
		expect(arten(a.sehen([pumpe()], T0 + 2 * H + 120))).toEqual([[], ['stoerung']]);
		expect(a.naechste()).toBeNull();
		expect(arten(a.sehen([pumpe({ stoerung: an(T0 + 3 * H) })], T0 + 3 * H))).toEqual([['stoerung'], []]);
	});
	it('springt er hin und her, bleibt es bei einer Mitteilung', () => {
		const a = kennt();
		const kam = [[0, 1], [4990, 0], [4995, 1], [4998, 0], [5005, 1], [5553, 0], [5555, 1], [5557, 0], [5560, 1], [9000, 1]].map(([s, z]) => arten(a.sehen([pumpe({ stoerung: z ? an(T0 + s) : aus(T0 + s) })], T0 + s)));
		expect(kam.flat(2)).toEqual(['stoerung']);
	});
	it('meldet sich der Sensor nicht, gilt weiter, was er zuletzt sagte', () => {
		const a = kennt();
		a.sehen([pumpe({ stoerung: an(T0) })], T0);
		expect(arten(a.sehen([pumpe({ stoerung: null })], T0 + H))).toEqual([[], []]);
		expect(arten(a.sehen([pumpe({ stoerung: an(T0 + H + 9) })], T0 + H + 9))).toEqual([[], []]);
	});
	it('riss die Leitung ab, während er weg war, ist der nächste nach zwei Minuten ein neuer', () => {
		for (const [pause, erwartet] of [[300, ['stoerung']], [60, []]] as const) {
			const a = kennt();
			a.sehen([pumpe({ stoerung: an(T0) })], T0);
			a.sehen([pumpe()], T0 + H);
			expect(a.schwankt('switch.pumpe')).toBe(true);
			expect(arten(a.sehen([pumpe({ stoerung: an(T0 + H + pause) })], T0 + H + 600)), String(pause)).toEqual([erwartet, []]);
			expect(a.schwankt('switch.pumpe')).toBe(false);
		}
	});
	it('nach einem Neustart von Hus kommt nur, was eben erst anfing', () => {
		expect(arten(new Aufsicht().sehen([pumpe({ stoerung: an(T0 - H) })], T0))).toEqual([[], []]);
		expect(arten(new Aufsicht().sehen([pumpe({ stoerung: an(T0 - MIN) })], T0))).toEqual([['stoerung'], []]);
	});
	it('wird sie eingewintert, hat er sich erledigt', () => {
		const a = kennt();
		a.sehen([pumpe({ stoerung: an(T0) })], T0);
		expect(arten(a.sehen([], T0 + H))).toEqual([[], ['stoerung']]);
	});
	it('nimmt jemand den Sensor aus der Einrichtung, auch. Schweigt er nur, nicht', () => {
		const a = kennt();
		a.sehen([pumpe({ stoerung: an(T0), laeuft: an(T0) })], T0);
		a.sehen([pumpe({ stoerung: an(T0), laeuft: an(T0) })], T0 + 3 * H);
		expect(arten(a.sehen([pumpe({ stoerung: null, laeuft: null })], T0 + 3 * H))).toEqual([[], []]);
		expect(arten(a.sehen([pumpe({ stoerung: undefined, laeuft: an(T0) })], T0 + 3 * H))).toEqual([[], ['stoerung']]);
		expect(arten(a.sehen([pumpe({ stoerung: undefined, laeuft: an(T0), stunden: undefined })], T0 + 3 * H))).toEqual([[], ['dauerlauf']]);
	});
	it('nennt den Tag, wenn er seit gestern dauert', () => {
		expect(not_aus_text(T0, T0 + MIN)).toBe('Seit 08:00 Uhr.');
		expect(not_aus_text(T0, T0 + 23 * H)).toMatch(/^Seit gestern, 08:00 Uhr\./);
	});
});

describe('Dauerlauf', () => {
	it('nach drei Stunden ohne Pause, ohne dass sich etwas rührt, und einmal', () => {
		const a = kennt();
		a.sehen([pumpe({ laeuft: an(T0) })], T0);
		expect(a.naechste()).toBe(T0 + 3 * H);
		expect(a.sehen([pumpe({ laeuft: an(T0) })], T0 + 3 * H).neu).toEqual([expect.objectContaining({ art: 'dauerlauf', titel: 'Gartenpumpe läuft seit 3\u00a0Stunden', text: 'Ohne Pause seit 08:00 Uhr.' })]);
		expect(arten(a.sehen([pumpe({ laeuft: an(T0) })], T0 + 4 * H))).toEqual([[], []]);
		expect(arten(a.sehen([pumpe()], T0 + 5 * H))).toEqual([[], ['dauerlauf']]);
	});
	it('meldet beim Lüfter nur den Dauerlauf und nennt den Beginn in der Zeitzone des Hauses', () => {
		const vorher = zeitzone();
		try {
			zone_setzen('America/Los_Angeles');
			const luefter = { id: 'switch.luefter', lang: 'Lüfter', laeuft: an(T0), stunden: 3 };
			const { neu } = new Aufsicht().sehen([luefter], T0 + 3 * H);
			expect(neu[0].text).toBe('Ohne Pause seit gestern, 23:00 Uhr.');
		} finally {
			zone_setzen(vorher);
		}
	});
	it('mit Pausen nie, auch nicht, wenn der Sensor zwischendurch weg war', () => {
		const a = kennt();
		a.sehen([pumpe({ laeuft: an(T0) })], T0);
		a.sehen([pumpe({ laeuft: null })], T0 + 2 * H);
		expect(arten(a.sehen([pumpe({ laeuft: an(T0 + 2 * H + 5) })], T0 + 3 * H))).toEqual([[], []]);
		expect(a.naechste()).toBe(T0 + 5 * H + 5);
	});
	it('stand sie nach der Mitteilung kurz, ohne dass Hus es sah, zählt der neue Lauf', () => {
		const a = kennt();
		a.sehen([pumpe({ laeuft: an(T0) })], T0);
		a.sehen([pumpe({ laeuft: an(T0) })], T0 + 3 * H);
		expect(arten(a.sehen([pumpe({ laeuft: an(T0 + 4 * H) })], T0 + 5 * H))).toEqual([[], ['dauerlauf']]);
		expect(arten(a.sehen([pumpe({ laeuft: an(T0 + 4 * H) })], T0 + 7 * H))).toEqual([['dauerlauf'], []]);
	});
	it('auch, wenn sie trotz Not-Aus weiterläuft', () => {
		const a = kennt();
		a.sehen([pumpe({ laeuft: an(T0) })], T0);
		a.sehen([pumpe({ laeuft: an(T0), stoerung: an(T0 + H) })], T0 + H);
		const { neu } = a.sehen([pumpe({ laeuft: an(T0), stoerung: an(T0 + H) })], T0 + 3 * H);
		expect(neu.map((x) => [x.art, x.text])).toEqual([['dauerlauf', 'Ohne Pause seit 08:00 Uhr.']]);
	});
	it('ohne Grenze nie', () => {
		const a = kennt();
		expect(arten(a.sehen([pumpe({ laeuft: an(T0), stunden: undefined })], T0 + 48 * H))).toEqual([[], []]);
		expect(a.naechste()).toBeNull();
	});
});
