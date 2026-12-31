/** Die Sonne im Grundriss: wo sie steht, ob sie scheint und wohin sie fällt. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { blaetter, type Grundriss } from '#lib/grundriss';
import { einarbeiten, type Geraet } from '#lib/haus';
import { offen } from '#lib/schein';
import { bei_klarem_himmel, blick, flecken, schatten, scheint, sonnenstand, type Sonnenstand } from '#lib/sonne';
import { db } from '#lib/server/db';
import { zugang } from '#lib/server/db/schema';
import { einstellung_setzen } from '#lib/server/einstellung';
import { grundriss_fehler } from '#lib/server/grundriss_pruefen';
import { haus, haus_beenden, himmel_sehen, verbinden } from '#lib/server/haus';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, g, h, leeren, r } from './hilfe';

const ORT: [number, number] = [50, 10];
const zeit = (s: string) => Date.parse(s);

describe('Wo sie steht', () => {
	/** Der höchste Stand eines Tages, auf die Minute. */
	const mittag = (tag: string, ort = ORT) => Array.from({ length: 1440 }, (_, m) => sonnenstand(zeit(`${tag}T00:00:00Z`) + m * 60_000, ort)).reduce((a, b) => (b.hoehe > a.hoehe ? b : a));
	it('mittags im Süden, so hoch wie es das Datum will', () => {
		expect(mittag('2026-12-21').hoehe).toBeCloseTo(90 - 50 - 23.44, 1);
		expect(mittag('2027-06-21').hoehe).toBeCloseTo(90 - 50 + 23.44, 1);
		expect(mittag('2026-12-21').azimut).toBeCloseTo(180, 0);
	});
	it('zur Tagundnachtgleiche geht sie im Osten auf und im Westen unter', () => {
		const am = (s: string) => sonnenstand(zeit(s), ORT);
		for (const [wann, wo] of [['2027-03-20T05:28:00Z', 90], ['2027-03-20T17:28:00Z', 270]] as const) {
			expect(Math.abs(am(wann).hoehe)).toBeLessThan(0.5);
			expect(Math.abs(am(wann).azimut - wo)).toBeLessThan(1);
		}
	});
	it('jenseits des Polarkreises geht sie im Juni nicht unter', () => {
		expect(Math.min(...Array.from({ length: 24 }, (_, n) => sonnenstand(zeit('2027-06-21T00:00:00Z') + n * 3_600_000, [70, 10]).hoehe))).toBeGreaterThan(0);
	});
});

describe('Ob sie scheint', () => {
	const m = { kwp: 5, neigung: 30, azimut: 180 };
	const s: Sonnenstand = { azimut: 180, hoehe: 40 };
	it('die Module wissen es besser als das Wetter', () => {
		const voll = bei_klarem_himmel(s, m);
		expect(voll).toBeGreaterThan(3000);
		expect(voll).toBeLessThan(5000);
		expect([scheint(s, voll, m, 'cloudy'), scheint(s, voll * 0.3, m, 'sunny')]).toEqual([1, 0]);
		expect(scheint(s, voll * 0.62, m, null)).toBeCloseTo(0.5, 1);
	});
	it('hinter dem Dach und ohne Module zählt das Wetter, und ohne beides weiß es niemand', () => {
		const abends: Sonnenstand = { azimut: 300, hoehe: 12 };
		expect([scheint(abends, 200, m, 'sunny'), scheint(abends, 200, m, 'rainy'), scheint(s, null, m, 'partlycloudy'), scheint(s, null, null, 'sunny')]).toEqual([1, 0, 0.6, 1]);
		expect([scheint(abends, 200, m, null), scheint(s, null, null, null)]).toEqual([null, null]);
	});
	it('eine Wolke blendet sie aus und knipst sie nicht, und unten ist sie weg', () => {
		const p = { norden: 0 };
		const mittags = zeit('2027-06-21T11:22:00Z');
		const erst = blick(mittags, ORT, p, null, 'sunny', null);
		expect(erst.himmel).toMatchObject({ azimut: 180, scheint: 1 });
		const dann = blick(mittags, ORT, p, null, 'cloudy', erst.genau);
		expect(dann.himmel!.scheint).toBe(0.7);
		expect(blick(zeit('2027-06-21T23:00:00Z'), ORT, p, null, 'sunny', 1)).toEqual({ genau: null, himmel: null });
		expect(blick(mittags, ORT, p, null, null, 1).himmel).toBeNull();
		expect(blick(mittags, ORT, p, null, 'rainy', null).himmel, 'kommt nichts durch, geht auch nicht hinaus, wo sie stünde').toBeNull();
	});
});

/** Zwei Zimmer übereinander, vier mal vier Meter, unten ein Fenster nach Süden, dazwischen eine Tür. Auf dem Blatt ist unten Süden. */
const WAND = 0.3;
const plan = (mehr: Partial<Grundriss> = {}, fenster: object = {}): Grundriss => ({
	wand: WAND,
	himmel: { norden: 0 },
	etagen: { eg: { raeume: { oben: { feld: [[0, 0, 4, 4]] }, unten: { feld: [[0, 4.2, 4, 4]] } }, tueren: [{ feld: [1, 4, 1, 0.2], auf: 'n', id: 'binary_sensor.tuer' }], fenster: [{ feld: [1, 8.2, 2, WAND], hoehe: [0, 2.1], id: 'cover.r', ...fenster }], moebel: [] } },
	...mehr
} as Grundriss);
const am_haus = (p: Grundriss, geraete: Geraet[] = []) => h([g('binary_sensor.tuer', 'oeffnung', { innen: true, form: 'tuer', stand: 'offen' }), ...geraete], [r('oben'), r('unten')], { etagen: [{ id: 'eg', name: 'Unten', art: 'haus', rang: 0 }], grundriss: p });
const auf = (haus: ReturnType<typeof am_haus>, s: Sonnenstand) => {
	const b = blaetter(haus)[0];
	return flecken(b, haus, s, haus.grundriss!.himmel!.norden, (o) => offen(haus, o));
};
/** Je Vieleck, von wo bis wo es reicht. */
const kaesten = (l: ReturnType<typeof auf>) => l.flatMap((f) => f.d.split('M').slice(1)).map((d) => {
	const p = d.replace('z', '').split('L').map((x) => x.split(' ').map(Number));
	return { x: [Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[0]))], y: [Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[1]))] };
});

describe('Wohin sie fällt', () => {
	const mittags = (hoehe: number): Sonnenstand => ({ azimut: 180, hoehe });
	it('durchs Fenster gerade hinein, so weit wie es hoch ist', () => {
		const [k, ...rest] = kaesten(auf(am_haus(plan()), mittags(45)));
		expect(rest).toEqual([]);
		// Ohne den Rahmen; oben wirft der Sturz außen noch etwas Schatten.
		expect(k.x).toEqual([1.09, 2.91]);
		expect(k.y[1]).toBeCloseTo(8.35 - 0.09, 1);
		expect(k.y[0]).toBeCloseTo(8.35 - (2.1 - 0.15), 1);
	});
	it('ein Fenster mit Brüstung lässt davor einen Streifen dunkel', () => {
		const [k] = kaesten(auf(am_haus(plan({}, { hoehe: [0.9, 2.1] })), mittags(45)));
		expect(k.y[1]).toBeCloseTo(8.35 - 0.99, 1);
	});
	it('steht sie tief, geht es durch die offene Tür weiter, aber nur dort', () => {
		const l = kaesten(auf(am_haus(plan()), mittags(15)));
		expect(l).toHaveLength(1);
		const d = auf(am_haus(plan()), mittags(15))[0].d;
		// Neben der Tür endet es an der Wand bei 4,2 m, durch die Tür (1 bis 2 m) reicht es bis nach oben.
		expect(d).toContain('2 4.2');
		expect(l[0].y[0]).toBeLessThan(1);
		const zu = am_haus(plan(), [g('binary_sensor.tuer', 'oeffnung', { innen: true, form: 'tuer', stand: 'zu' })]);
		expect(kaesten(auf(zu, mittags(15)))[0].y[0]).toBeCloseTo(4.2, 2);
	});
	it('der Rollladen kürzt sie, und zu ist zu', () => {
		const mit = (pos: number) => kaesten(auf(am_haus(plan(), [g('cover.r', 'rollladen', { pos })]), mittags(45)));
		expect(mit(50)[0].y[0]).toBeCloseTo(8.35 - (1.05 - 0.075), 1);
		expect(mit(0)).toEqual([]);
	});
	it('durch offene Lamellen fällt sie, als wäre er halb oben, durch geschlossene nicht', () => {
		const mit = (pos: number, neigung?: number) => kaesten(auf(am_haus(plan(), [g('cover.r', 'rollladen', { pos, neigung })]), mittags(45)));
		expect([mit(0, 100), mit(0, 0)]).toEqual([mit(50), []]);
	});
	it('zwischen zwei Flügeln steht der Schatten des Rahmens', () => {
		const l = kaesten(auf(am_haus(plan({}, { fluegel: 2 })), mittags(45)));
		expect(l.map((k) => k.x)).toEqual([[1.09, 1.93], [2.07, 2.91]]);
	});
	it('liegt Norden nicht oben, dreht sich alles mit', () => {
		const gerade = auf(am_haus(plan()), { azimut: 180, hoehe: 30 });
		expect(auf(am_haus(plan({ himmel: { norden: 35 } })), { azimut: 145, hoehe: 30 })).toEqual(gerade);
	});
	it('von hinten kommt sie nicht herein, und knapp über dem Horizont steht ihr alles im Weg', () => {
		expect(auf(am_haus(plan()), { azimut: 0, hoehe: 30 })).toEqual([]);
		expect(auf(am_haus(plan()), { azimut: 90, hoehe: 30 })).toEqual([]);
		expect(auf(am_haus(plan()), mittags(2))).toEqual([]);
	});
	it('von der Seite trifft sie erst die Leibung', () => {
		const [k] = kaesten(auf(am_haus(plan()), { azimut: 225, hoehe: 20 }));
		// 15 cm Wand vor dem Glas: Bei 45 Grad fehlen sie an der Seite, von der sie kommt. Bis zum Boden rückt der Fleck noch 15 cm weiter.
		expect(k.x[0]).toBeCloseTo(1 + 0.15 + 0.15, 1);
	});
	it('ein Fenster zwischen zwei Zimmern leuchtet nicht von selbst', () => {
		const p = plan();
		(p.etagen!.eg as { fenster: object[] }).fenster = [{ feld: [1, 4, 2, 0.2], hoehe: [0, 2.1] }];
		expect(auf(am_haus(p), mittags(45))).toEqual([]);
	});
	it('kommt über die Leitung an und geht auch wieder', () => {
		const himmel = { azimut: 180, hoehe: 30, scheint: 1 };
		const an = einarbeiten(am_haus(plan()), { himmel });
		expect([an.himmel, einarbeiten(an, { leistung: { netz: 1, sonne: 1, haus: 1 } }).himmel, einarbeiten(an, { himmel: null }).himmel]).toEqual([himmel, himmel, null]);
	});
	it('nichts davon liegt je außerhalb der Räume', () => {
		for (let n = 0; n < 72; n++) for (const hoehe of [4, 12, 33, 60]) for (const k of kaesten(auf(am_haus(plan({}, { fluegel: (n % 2) + 1 })), { azimut: n * 5, hoehe }))) {
			expect(k.x[0]).toBeGreaterThan(-0.01);
			expect(k.x[1]).toBeLessThan(4.01);
			expect(k.y[0]).toBeGreaterThan(-0.01);
			expect(k.y[1]).toBeLessThan(8.5);
		}
	});
});

describe('Draußen', () => {
	const lage = (hoehe?: number | [number, number]) => {
		const p: Grundriss = { himmel: { norden: 0 }, etagen: { draussen: { raeume: { garten: { feld: [[-20, -20, 40, 40]], boden: true }, haus: { feld: [[0, 0, 10, 10]], dach: 'quer', ...(hoehe ? { hoehe } : {}) } } } } };
		const x = h([], [r('garten', { etage: 'draussen' }), r('haus', { etage: 'draussen' })], { etagen: [{ id: 'draussen', name: 'Draußen', art: 'draussen', rang: 0 }], grundriss: p });
		return blaetter(x)[0];
	};
	const y = (d: string) => d.replaceAll('z', '').split(/[ML]/).filter(Boolean).map((x) => Number(x.split(' ')[1]));
	it('fällt der Schatten von der Sonne weg, so lang wie das Haus hoch ist', () => {
		// Traufe 4 m, First 8 m in der Mitte: Bei 45 Grad reicht der First weiter.
		const d = schatten(lage([4, 9.5]), { azimut: 180, hoehe: 45 }, 0);
		expect([Math.min(...y(d)), Math.max(...y(d))]).toEqual([5 - 9.5, 10]);
		expect(Math.min(...y(schatten(lage([4, 8]), { azimut: 180, hoehe: 45 }, 0)))).toBe(-4);
	});
	it('ohne Angabe schätzt Hus die Höhe, und ohne Garten gibt es keinen Schatten', () => {
		expect(schatten(lage(), { azimut: 180, hoehe: 30 }, 0)).toMatch(/^M/);
		expect(schatten(blaetter(am_haus(plan()))[0], { azimut: 180, hoehe: 30 }, 0)).toBe('');
	});
});

describe('In der Einrichtung', () => {
	it('nimmt sie Himmel und Höhen an', () => {
		expect(grundriss_fehler(plan({ himmel: { norden: -12.5, solar: { kwp: 7.2, neigung: 25, nach: 'o' }, wetter: 'weather.zuhause' } }))).toBeNull();
	});
	it.each([
		['ohne Norden', { himmel: { solar: { kwp: 5, neigung: 30, nach: 's' } } }, 'norden'],
		['Norden als Buchstabe', { himmel: { norden: 'n' } }, 'norden'],
		['Module ohne Richtung', { himmel: { norden: 0, solar: { kwp: 5, neigung: 30 } } }, 'solar'],
		['ein Wetter, das keins ist', { himmel: { norden: 0, wetter: 'sensor.wetter' } }, 'wetter'],
		['etwas Fremdes', { himmel: { norden: 0, mond: 1 } }, 'himmel']
	])('%s', (_, mehr, wort) => expect(grundriss_fehler(plan(mehr as never))).toContain(wort));
	it('ein Fenster, das oben anfängt, und ein Haus ohne Höhe', () => {
		expect(grundriss_fehler(plan({}, { hoehe: [2, 1] }))).toContain('fenster');
		const p = plan();
		(p.etagen!.eg as { raeume: Record<string, object> }).raeume.oben = { feld: [[0, 0, 4, 4]], hoehe: -1 };
		expect(grundriss_fehler(p)).toContain('hoehe');
	});
});

describe('Am Haus', () => {
	let s: Spielhaus;
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		await leeren();
		s = await spielhaus({ zeit: 'tag' });
		s.dazu('weather.zuhause', 'sunny');
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await einstellung_setzen('grundriss', JSON.stringify({ himmel: { norden: 10, solar: { kwp: 5, neigung: 30, nach: 's' } } }));
		vi.setSystemTime(new Date('2027-06-21T13:20:00+02:00'));
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		s.zaehler_anhalten();
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		vi.restoreAllMocks();
	});
	/** Bis sich die Glättung gelegt hat. */
	const sehen = () => { for (let i = 0; i < 20; i++) himmel_sehen(); return haus().himmel; };
	const module = async (watt: number, vor_minuten = 0) => {
		const seit = Date.now() / 1000 - vor_minuten * 60;
		s.setzen('sensor.pv_leistung', String(watt), undefined, seit);
		await bis(() => haus().leistung?.sonne === watt);
	};
	it('erfahren die Seiten, wo sie steht und ob sie scheint', async () => {
		await module(4200);
		await bis(() => sehen()?.scheint === 1);
		expect(haus().himmel!.hoehe).toBeCloseTo(63.5, 0);
		await module(300);
		expect(sehen(), 'die Module sagen Wolken, auch wenn der Wetterdienst Sonne meldet').toBeNull();
	});
	it('ein Wert, der stehen blieb, sagt nichts mehr', async () => {
		s.setzen('weather.zuhause', 'rainy');
		await module(4100, 45);
		expect(sehen()).toBeNull();
		s.setzen('weather.zuhause', 'sunny');
		await bis(() => sehen()?.scheint === 1);
		await module(0, 45);
		expect(sehen(), 'auch eine Null kann stehen geblieben sein, etwa unter Schnee').toMatchObject({ scheint: 1 });
	});
	it('nachts ist sie weg', () => {
		vi.setSystemTime(new Date('2027-06-21T23:30:00+02:00'));
		expect(sehen()).toBeNull();
		vi.setSystemTime(new Date('2027-06-21T13:20:00+02:00'));
		expect(sehen()).not.toBeNull();
	});
	it('ihr Ort steht nirgends in dem, was hinausgeht', () => {
		expect(JSON.stringify(haus())).not.toMatch(/50\.04|9\.96|latitude/);
	});
});
