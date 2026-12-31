import { describe, expect, it } from 'vitest';
import { achse, am_finger, eimer, gesamt, kw, kwh, laeufe, mengen_text, verbraucht, wer_zieht, zahlen, zusammen, type Kurve, kwh_je_tag, type Mengen } from '#lib/strom';
import { ABSTAND, balken, stunde_satz, stunden, zeichnen } from '#lib/stromgraph';

const START = Date.parse('2026-12-22T06:00:00+01:00') / 1000;
const kurve = (min: (number | null)[], max = min, mehr: Partial<Kurve> = {}): Kurve => ({ bereich: '12h', start: START, schritt: 30, n: min.length, min, max, sonne: min.map(() => null), spuren: [], spur_schritt: 60, summen: { sonne: 0, bezug: 0, einspeisung: 0 }, ...mehr });

describe('eimer', () => {
	it('behält die Spitze, auch wenn viele Werte in einen Schritt fallen', () => {
		const e = eimer([[0, 500], [5, 6400], [10, 520], [40, 480]], 0, 30, 2);
		expect(e.max).toEqual([6400, 520]);
		expect(e.min).toEqual([500, 480]);
		expect(e.letzter).toEqual([520, 480]);
	});
	it('trägt den letzten Wert weiter, aber nicht ewig', () => {
		expect(eimer([[0, 100]], 0, 30, 4, 60).letzter).toEqual([100, 100, 100, null]);
	});
	it('kennt den Wert von vor dem Anfang', () => expect(eimer([[-10, 7]], 0, 30, 1).letzter).toEqual([7]));
	it('weiß jemand ausdrücklich nichts, gilt der alte nicht weiter', () => {
		expect(eimer([[0, 100], [35, NaN], [100, 50]], 0, 30, 4)).toEqual({ min: [100, 100, null, 50], max: [100, 100, null, 50], letzter: [100, null, null, 50] });
		expect(eimer([[-20, 7], [-10, NaN]], 0, 30, 1).letzter).toEqual([null]);
	});
});

describe('zusammen', () => {
	it('zu jeder Meldung steht da, was alle gerade sagen, jede Spitze auch', () => {
		expect(zusammen([[[0, 100], [20, 900], [21, 100]], [[5, 50], [20, 60]]], 600)).toEqual([[0, NaN], [5, 150], [20, 960], [21, 160]]);
	});
	it('ein kurzer Aussetzer zählt nicht, ein langer schon', () => {
		const mit = (weiter: number) => zusammen([[[0, 1], [100, NaN], [weiter, 3]], [[0, 10], [400, 10], [2000, 10]]], 600);
		expect(mit(500)).toEqual([[0, 11], [400, 11], [500, 13], [2000, 13]]);
		expect(mit(1000)).toEqual([[0, 11], [400, 11], [700, NaN], [1000, 13], [2000, 13]]);
	});
	it('reicht eine, zählen die übrigen weiter. Erst wenn alle schweigen, weiß es niemand', () => {
		expect(zusammen([[[0, 1], [100, NaN]], [[0, 10], [3000, NaN]]], 600, true)).toEqual([[0, 11], [700, 10], [3600, NaN]]);
	});
});

describe('Welche Zahlen dastehen', () => {
	const was = (m: Mengen) => zahlen(m).map((z) => `${z.kwh} ${z.text}${z.nur_breit ? ' (breit)' : ''}`);
	it('mit Solaranlage wie immer', () => {
		expect(was({ sonne: 5, bezug: 4, einspeisung: 1 })).toEqual(['5 Sonne', '4 aus dem Netz', '1 ins Netz', '8 verbraucht (breit)']);
		expect(was({ sonne: 0, bezug: 4, einspeisung: 0 })[0], 'auch im Winter').toBe('0 Sonne');
	});
	it('ohne steht vorn, was das Haus verbraucht. Es kam alles aus dem Netz, also genügt das', () => {
		expect(was({ bezug: 7, einspeisung: 0 })).toEqual(['7 verbraucht']);
		expect(was({ bezug: 7, einspeisung: 0.04 }), 'auf eine Stelle gerundet null').toEqual(['6.96 verbraucht']);
		expect(was({ bezug: 7, einspeisung: 2 }), 'eine Anlage, die Home Assistant nicht kennt').toEqual(['7 aus dem Netz', '2 ins Netz']);
	});
	it('ein Speicher stellt sich dazu, und der Verbrauch rechnet ihn mit', () => {
		expect(was({ sonne: 9, bezug: 2, einspeisung: 1, geladen: 5, entladen: 3 })).toEqual(['9 Sonne', '2 aus dem Netz', '1 ins Netz', '5 geladen', '3 entladen', '8 verbraucht']);
		expect(was({ bezug: 9, einspeisung: 0, geladen: 5, entladen: 4 })).toEqual(['8 verbraucht', '9 aus dem Netz', '5 geladen', '4 entladen']);
	});
	it('vorgelesen in einem Satz, und über Tage zusammengezählt', () => {
		expect(mengen_text({ bezug: 7, einspeisung: 0 })).toBe('7,0\u00a0kWh verbraucht');
		const tage = [{ sonne: 1, bezug: 2, einspeisung: 3 }, { sonne: 4, bezug: 5, einspeisung: 6 }];
		expect([gesamt(tage), gesamt([{ bezug: 2, einspeisung: 0 }, { bezug: 3, einspeisung: 0 }])]).toEqual([{ sonne: 5, bezug: 7, einspeisung: 9 }, { bezug: 5, einspeisung: 0 }]);
		expect(verbraucht(gesamt([{ bezug: 1, einspeisung: 0, geladen: 3, entladen: 1 }, { bezug: 5, einspeisung: 0, geladen: 0, entladen: 1 }]))).toBe(5);
	});
});

it('Kilowattstunden', () => expect(kwh([1000, 1000, null, 1000], 1200)).toBeCloseTo(1, 5));
it('Läufe, mit kurzer Pause ein Lauf', () => {
	expect(laeufe([0, 2000, 2000, 5, 5, 2000, 0, 0, 0, 0, 2000])).toEqual([[1, 6], [10, 11]]);
	expect(laeufe([3, 3, 3])).toEqual([]);
});
it('Watt und Kilowatt', () => expect([kw(989), kw(1300), kw(-2500)]).toEqual(['989\u00a0W', '1,3\u00a0kW', '-2,5\u00a0kW']));

describe('wer zieht', () => {
	const k = kurve([6400, 6400], undefined, { spuren: [{ name: 'Backofen', kwh: 1, laeufe: [], werte: [3600] }, { name: 'Uhr', kwh: 0, laeufe: [], werte: [4] }] });
	it('größte zuerst, was keiner erklärt, ist Rest', () => {
		expect(wer_zieht(k, 0, 6400)).toEqual([{ name: 'Backofen', watt: 3600 }, { name: 'Rest', watt: 2800 }]);
	});
});

describe('Am Finger', () => {
	const ofen = { name: 'Backofen', kwh: 1, laeufe: [], werte: [2000, 2000, 2000] };
	const bei = (netz: [number, number] | null, mehr: Partial<Kurve> = {}) => am_finger(kurve([netz?.[0] ?? null], [netz?.[1] ?? null], { spuren: [ofen], ...mehr }), 0);
	it('die Spitze, nicht die Mitte, und was kein Gerät erklärt, ist der Rest', () => {
		expect(bei([200, 2600])).toEqual({ netz: 2600, zeilen: [{ name: 'Backofen', watt: 2000 }, { name: 'Rest', watt: 600 }] });
		expect(bei([-900, 100], { sonne: [3000] })).toEqual({ netz: -900, zeilen: [{ name: 'Sonne', watt: 3000 }, { name: 'Backofen', watt: 2000 }, { name: 'Rest', watt: 100 }] });
	});
	it('was der Speicher abgibt, braucht das Haus auch, und was er lädt, nicht', () => {
		expect(bei([0, 0], { speicher: [2800] })?.zeilen).toEqual([{ name: 'Speicher', watt: 2800 }, { name: 'Backofen', watt: 2000 }, { name: 'Rest', watt: 800 }]);
		expect(bei([500, 500], { sonne: [4000], speicher: [-2400] })?.zeilen).toEqual([{ name: 'Sonne', watt: 4000 }, { name: 'Speicher lädt', watt: 2400 }, { name: 'Backofen', watt: 2000 }, { name: 'Rest', watt: 100 }]);
	});
	it('schweigt der Speicher, weiß niemand den Rest. Schweigt der Zähler, steht nichts da', () => {
		expect(bei([3000, 3000], { speicher: [null] })?.zeilen).toEqual([{ name: 'Backofen', watt: 2000 }]);
		expect([bei(null), am_finger(kurve([1]), 7)]).toEqual([null, null]);
	});
});

describe('Zeichnung', () => {
	it('zeichnet jede Spitze: der höchste Bezug berührt den untersten Punkt', () => {
		const max = Array(1440).fill(900);
		max[700] = 6400;
		const z = zeichnen(kurve(Array(1440).fill(800), max), 361, 280);
		const y = Number(z.y(6400).toFixed(1));
		expect(z.linie).toContain(` ${y}`);
		expect(y).toBeLessThanOrEqual(z.H);
		// Beide Enden jedes Schritts sind da, nicht nur eine Stichprobe.
		expect(z.linie.split('L').length).toBe(1440 * 2);
	});
	it('lässt eine Lücke, wo nichts gemessen wurde', () => {
		expect(zeichnen(kurve([500, 500, null, 500, 500]), 361, 280).linie.match(/M/g)).toHaveLength(2);
	});
	it('Striche liegen auf vollen Stunden in Berlin', () => {
		const z = zeichnen(kurve(Array(1440).fill(500)), 361, 280);
		expect(z.senkrecht.map((s) => s.text)).toEqual(['09:00', '12:00', '15:00']);
	});
	it('jede Beschriftung hat rechts Platz bis zum Rand, auch „1,25 kW“ und in großer Schrift', () => {
		// So breit setzt San Francisco die Ziffern höchstens, das Komma, das Leerzeichen, k und W.
		const breite = (text: string) => [...text].reduce((s, z) => s + ({ ',': 0.28, '\u00a0': 0.26, k: 0.56, W: 0.95 }[z] ?? 0.63), 0);
		for (const watt of [150, 400, 1250, 3100, 11_000, 25_000]) for (const [rand, schrift] of [[40, 11], [52, 11], [80, 22]]) {
			const z = zeichnen(kurve([0, watt]), 361, 280, rand, schrift);
			expect(z.W + ABSTAND + Math.max(...z.waagerecht.map((x) => breite(x.text))) * schrift, `${watt} W, ${schrift} px`).toBeLessThanOrEqual(361 - 4);
			expect(z.W, 'nie breiter als bisher').toBeLessThanOrEqual(361 - rand);
		}
		expect(zeichnen(kurve([0, 5300]), 361, 280).W, 'ganze Kilowatt passen, wie es ist').toBe(321);
	});
	it('ein Speicher liegt oben, wenn er abgibt, und unten, wenn er lädt. Ruht er, ist dort keine Linie', () => {
		const z = zeichnen(kurve([0, 0, 0, 0, 0, 0], undefined, { speicher: [0, 800, 0, -4, -2000, null] }), 361, 280);
		const y = [...z.speicher.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]) - z.null_y);
		expect(y.map((n) => Math.sign(Math.round(n)))).toEqual([0, -1, 0, 0, 1]);
		expect(z.speicher.match(/M/g)).toHaveLength(1);
		const a = achse(kurve([0, 100], undefined, { speicher: [3000, -4000] }));
		expect([a.oben > 3, a.unten > 4]).toEqual([true, true]);
		expect(zeichnen(kurve([0, 100]), 361, 280).speicher).toBe('');
	});
	it('ist oben Platz für die Sonne und unten für den Bezug', () => {
		const a = achse(kurve([-3000, 100], [-2900, 2000]));
		expect(a.oben).toBeGreaterThan(3);
		expect(a.unten).toBeGreaterThan(2);
	});
	it('dieselben Zahlen Stunde für Stunde, jede ein Satz', () => {
		const t = stunden(kurve(Array(240).fill(1000)));
		expect(t.map((s) => s.ab)).toEqual(['06:00', '07:00']);
		expect(t[0].bezug).toBeCloseTo(1, 5);
		expect(stunde_satz(t[0])).toBe('Ab 06:00: 1,0 aus dem Netz');
		expect(stunde_satz({ ab: '12:00', bezug: 0.04, einspeisung: 1.25, sonne: 2 })).toBe('Ab 12:00: 1,3 ins Netz, 2,0 Sonne');
		expect(stunde_satz({ ab: '03:00', bezug: 0, einspeisung: 0, sonne: 0 })).toBe('Ab 03:00: nichts');
	});
	it('Wochenbalken: oben die Sonne, geteilt, unten das Netz', () => {
		const b = balken([{ tag: '2026-12-22', sonne: 10, bezug: 5, einspeisung: 4 }], 270);
		expect(b.balken[0].name).toBe('Di');
		expect(b.balken[0].selbst.h / b.balken[0].ins_netz.h).toBeCloseTo(1.5, 1);
		expect(b.balken[0].netz.y).toBeGreaterThan(b.null_y);
	});
});

describe('Die Vorhersage', () => {
	it('zählt je Tag, über alle Dächer', () => {
		expect(kwh_je_tag([{ '2026-12-25T10:00:00+01:00': 900, '2026-12-25T11:00:00+01:00': 1040 }, { '2026-12-25T10:00:00+01:00': 60, '2026-12-26T10:00:00+01:00': 500 }])).toEqual({ '2026-12-25': 2, '2026-12-26': 0.5 });
	});
	it('nennt einen Tag nicht, den sie noch nicht kennt: Das sind keine null Kilowattstunden', () => {
		expect(kwh_je_tag([{ '2026-12-25T10:00:00+01:00': 1600 }])).not.toHaveProperty('2026-12-26');
		expect([kwh_je_tag([]), kwh_je_tag([{}])]).toEqual([null, null]);
	});
});
