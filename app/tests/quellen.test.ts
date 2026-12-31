/** Messwerte für „Energie“: in jeder Einheit, aus mehreren Quellen, und wenn eine ausfällt, halb antwortet oder die Uhr umgestellt wird. Aus Home Assistant und aus VictoriaMetrics. */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { kurve, strom_bereit, woche } from '#lib/server/strom';
import { HaFehler } from '#lib/server/ha/leitung';
import { OHNE_STROM, type Stromquellen, type Verbraucher } from '#lib/server/stromquellen';
import { verbraucht } from '#lib/strom';
import { STANDARDZONE, zone_setzen } from '#lib/zeit';

type Frage = Record<string, unknown> & { type: string };
const da = vi.hoisted(() => ({ vm: undefined as string | undefined, antworten: (_: unknown): unknown => ({}), quellen: {} as Record<string, unknown>, einheiten: {} as Record<string, string | undefined> }));
vi.mock('./umgebung', async (echt) => Object.defineProperty({ ...((await echt()) as object) }, 'VM_URL', { get: () => da.vm, enumerable: true }));
vi.mock('../src/lib/server/haus', () => ({ noetig: () => ({ frage: async (m: unknown) => da.antworten(m) }), stromquellen: () => da.quellen, einheit_von: (id: string) => (id in da.einheiten ? da.einheiten[id] : 'W') }));
// Jede Anfrage neu, sonst sähe der zweite Test die Kurve des ersten.
vi.mock('../src/lib/server/abruf', async (echt) => ({ ...((await echt()) as object), gemerkt: (_: string, holen: () => unknown) => holen() }));

type Verlauf = Record<string, { s: string; lu: number }[]>;
const s = (zeit: string) => Date.parse(zeit) / 1000;
const ZAEHLER = { ...OHNE_STROM.zaehler, sonne: ['sensor.pv'], bezug: ['sensor.bezug'] };
const quellen = (werte: Partial<Stromquellen> = {}, einheiten: Record<string, string | undefined> = {}) => {
	da.quellen = { ...OHNE_STROM, netz: ['sensor.netz'], sonne: ['sensor.sonne'], zaehler: ZAEHLER, ...werte };
	da.einheiten = { 'sensor.pv': 'kWh', 'sensor.bezug': 'kWh', ...einheiten };
};
const verlauf = (v: Verlauf | ((m: Frage) => Verlauf)) => (da.antworten = (m) => (typeof v === 'function' ? v(m as Frage) : v));
const MITTAG = new Date('2026-12-22T12:00:00+01:00');

beforeAll(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterAll(() => void vi.restoreAllMocks());
beforeEach(() => {
	da.vm = undefined;
	quellen();
});

describe('Aus dem Verlauf von Home Assistant', () => {
	it('fehlt eine Reihe ganz, steht dort nichts, statt null Watt zu behaupten', async () => {
		verlauf({ 'sensor.netz': [] });
		const k = await kurve('1h', MITTAG);
		expect([k.n, k.min.every((x) => x === null), k.sonne.every((x) => x === null), k.spuren]).toEqual([720, true, true, []]);
	});
	it('„unavailable“ und Unsinn sind keine Messwerte', async () => {
		const start = MITTAG.getTime() / 1000 - 3600;
		verlauf({ 'sensor.netz': [{ s: '300', lu: start }, { s: 'unavailable', lu: start + 60 }, { s: '', lu: start + 65 }, { s: 'unknown', lu: start + 70 }, { s: '900', lu: start + 1800 }] });
		const k = await kurve('1h', MITTAG);
		expect([...new Set(k.min)]).toEqual([300, 900]);
	});
	it('eine lange Lücke bleibt eine Lücke', async () => {
		const ende = MITTAG.getTime() / 1000;
		verlauf({ 'sensor.netz': [{ s: '300', lu: ende - 12 * 3600 }, { s: '500', lu: ende - 60 }] });
		const k = await kurve('12h', MITTAG);
		expect(k.min[10]).toBe(300);
		expect(k.min[700]).toBeNull();
		expect(k.max.at(-1)).toBe(500);
	});
	it('zwei Geräte mit demselben Namen lassen sich auseinanderhalten: Sonst bricht die Seite ab', async () => {
		const start = MITTAG.getTime() / 1000 - 12 * 3600;
		const geraet = (n: number, name: string): Verbraucher => ({ entity: `sensor.g${n}`, name, schalter: null });
		quellen({ verbraucher: [geraet(1, 'Steckdose'), geraet(2, 'Steckdose'), geraet(3, 'Rest'), geraet(4, 'Sonne'), geraet(5, 'Steckdose')] });
		verlauf(Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`sensor.g${n}`, Array.from({ length: 144 }, (_, i) => ({ s: String(n * 100), lu: start + i * 300 }))])));
		const namen = (await kurve('12h', MITTAG)).spuren.map((x) => x.name);
		expect(namen).toHaveLength(5);
		expect(new Set(namen).size).toBe(5);
		expect(namen.every((x) => x !== 'Rest' && x !== 'Sonne')).toBe(true);
	});
	it('fällt der Verlauf aus, sagt Hus das, statt eine leere Kurve zu zeigen', async () => {
		da.antworten = () => {
			throw new HaFehler('Home Assistant antwortet nicht.', 'zeit');
		};
		await expect(kurve('12h', MITTAG)).rejects.toThrow('antwortet nicht');
	});
});

describe('Einheiten', () => {
	const start = MITTAG.getTime() / 1000 - 3600;
	/** Eine Stunde lang gleich viel, alle fünf Minuten gemeldet. */
	const gleich = (wert: number | string) => Array.from({ length: 12 }, (_, i) => ({ s: String(wert), lu: start + i * 300 }));
	it('ein Zähler in Kilowatt, ein Dach in Megawatt: „Energie“ zeigt Watt', async () => {
		quellen({ verbraucher: [{ entity: 'sensor.ofen', name: 'Ofen', schalter: null }] }, { 'sensor.netz': 'kW', 'sensor.sonne': 'MW', 'sensor.ofen': 'kW' });
		verlauf({ 'sensor.netz': gleich('0.450'), 'sensor.sonne': gleich('0.0012'), 'sensor.ofen': gleich('1.5') });
		const k = await kurve('1h', MITTAG);
		expect([k.min[100], k.max[100], k.sonne[100], k.spuren.map((x) => [x.name, x.kwh])]).toEqual([450, 450, 1200, [['Ofen', 1.5]]]);
		expect(k.summen.bezug).toBeCloseTo(0.45, 2);
	});
	it('was in etwas anderem misst, zeigt Hus nicht, auch nicht als Teil einer Summe', async () => {
		quellen({ sonne: ['sensor.dach', 'sensor.balkon'], verbraucher: [{ entity: 'sensor.ofen', name: 'Ofen', schalter: null }] }, { 'sensor.balkon': '%', 'sensor.ofen': 'A' });
		verlauf({ 'sensor.netz': gleich(300), 'sensor.dach': gleich(900), 'sensor.balkon': gleich(80), 'sensor.ofen': gleich(6) });
		const k = await kurve('1h', MITTAG);
		expect([k.max[100], k.sonne.every((x) => x === null), k.summen.sonne, k.spuren]).toEqual([300, true, undefined, []]);
	});
});

describe('Mehrere Quellen', () => {
	const start = MITTAG.getTime() / 1000 - 12 * 3600;
	const um = (h: number) => start + h * 3600;
	const stufen = (...l: [h: number, wert: number | string][]) => l.map(([h, w]) => ({ s: String(w), lu: um(h) }));
	/** Alle fünf Minuten derselbe Wert: Ein Zähler, der lebt. */
	const lebt = (wert: number, von = 0, ende = 12) => Array.from({ length: (ende - von) * 12 }, (_, i) => ({ s: String(wert + (i % 2)), lu: um(von) + i * 300 }));
	const bei = (l: (number | null)[], h: number) => l[h * 120 + 20];

	it('zwei Dächer zählen zusammen. Schweigt eins, zählt das andere', async () => {
		quellen({ sonne: ['sensor.dach', 'sensor.balkon'] });
		verlauf({ 'sensor.netz': lebt(100), 'sensor.dach': lebt(800), 'sensor.balkon': [...lebt(300, 0, 5), { s: 'unavailable', lu: um(5) }] });
		const k = await kurve('12h', MITTAG);
		expect([3, 9].map((h) => bei(k.sonne, h)! >= 1100)).toEqual([true, false]);
		expect(bei(k.sonne, 9)).toBeGreaterThanOrEqual(800);
	});
	it('zwei Zähler zählen zusammen, mit jeder Spitze. Schweigt einer länger, weiß es niemand', async () => {
		quellen({ netz: ['sensor.a', 'sensor.b'] });
		verlauf({ 'sensor.a': [...lebt(200), { s: '3200', lu: um(2) + 601 }, { s: '200', lu: um(2) + 603 }].sort((x, y) => x.lu - y.lu), 'sensor.b': [...lebt(-900, 0, 6), { s: 'unavailable', lu: um(6) }, ...lebt(-900, 8)] });
		const k = await kurve('12h', MITTAG);
		expect([Math.round(bei(k.max, 4)! / 100), Math.max(...k.max.map((x) => x ?? 0)) >= 2300]).toEqual([-7, true]);
		expect([bei(k.max, 7), bei(k.max, 9) !== null]).toEqual([null, true]);
	});
	it('ein Speicher: Laden und Entladen zählen getrennt, und der Verbrauch stimmt', async () => {
		quellen({ speicher: ['sensor.akku'] }, { 'sensor.akku': 'kW' });
		// Mittags drei Stunden lang genau gleich viel hinein. Dazwischen meldet er nichts Neues.
		verlauf({ 'sensor.netz': lebt(0), 'sensor.sonne': [...stufen([0, 0]), ...lebt(2500, 4, 7), ...stufen([7, 0])], 'sensor.akku': stufen([0, 1], [3, 0], [4, -2], [7, 0], [11, 0.5]) });
		const k = await kurve('12h', MITTAG);
		expect([1, 3, 5, 6, 9, 11].map((h) => bei(k.speicher!, h))).toEqual([1000, 0, -2000, -2000, 0, 500]);
		expect([k.summen.entladen, k.summen.geladen].map((x) => Math.round(x! * 10) / 10)).toEqual([3.5, 6]);
		// 3 h je 1 kW aus dem Speicher, 3 h je 0,5 kW von der Sonne daneben, 1 h je 0,5 kW.
		expect(verbraucht(k.summen)).toBeCloseTo(5, 0);
	});
	it('meldet er sich nicht, ist da eine Lücke und keine Null', async () => {
		quellen({ speicher: ['sensor.akku'] });
		verlauf({ 'sensor.netz': lebt(0), 'sensor.akku': stufen([0, 800], [4, 'unavailable'], [8, 300]) });
		const k = await kurve('12h', MITTAG);
		expect([2, 6, 9].map((h) => bei(k.speicher!, h))).toEqual([800, null, 300]);
	});
	it('ohne Solaranlage und Speicher fehlen ihre Zahlen, statt null zu sein', async () => {
		quellen({ sonne: [] });
		verlauf({ 'sensor.netz': lebt(500) });
		const k = await kurve('12h', MITTAG);
		expect([Object.keys(k.summen), 'speicher' in k]).toEqual([['bezug', 'einspeisung'], false]);
	});
	it('ein Schalter, der aus ist, nimmt nur dem Gerät den Strom, das daran hängt', async () => {
		const geraet = (entity: string) => ({ entity, name: entity, schalter: 'switch.dose' });
		quellen({ verbraucher: [geraet('sensor.verloren'), geraet('sensor.lebt'), geraet('sensor.spaet')] });
		// Bei allen steht um vier noch die alte Zahl. Einer sagt danach nichts mehr, einer misst weiter, und einer schickt nur noch, was unterwegs war.
		verlauf({ 'sensor.netz': lebt(500), 'switch.dose': stufen([0, 'on'], [4, 'off']), 'sensor.verloren': lebt(1000, 0, 4), 'sensor.lebt': lebt(1000), 'sensor.spaet': [...lebt(500, 0, 4), { s: '700', lu: um(4) + 70 }] });
		expect((await kurve('12h', MITTAG)).spuren.map((x) => [x.name, Math.round(x.kwh)])).toEqual([['sensor.lebt', 12], ['sensor.verloren', 4], ['sensor.spaet', 2]]);
	});
});

describe('„Heute“', () => {
	const tag = async (jetzt: string) => {
		let von = '';
		verlauf((m) => ((von = String(m.start_time)), {}));
		const k = await kurve('tag', new Date(jetzt));
		return { n: k.n, start: k.start, von };
	};
	it('fängt um Mitternacht in Berlin an, auch an den Tagen, an denen die Uhr umgestellt wird', async () => {
		expect(await tag('2026-12-22T00:00:30+01:00')).toMatchObject({ n: 1, start: s('2026-12-22T00:00:00+01:00') });
		expect(await tag('2026-12-22T00:00:00+01:00')).toMatchObject({ n: 1, start: s('2026-12-22T00:00:00+01:00') });
		expect(await tag('2027-07-01T00:30:00+02:00')).toMatchObject({ n: 30, start: s('2027-07-01T00:00:00+02:00') });
		expect(await tag('2027-03-28T23:59:00+02:00')).toMatchObject({ n: 23 * 60 - 1, start: s('2027-03-28T00:00:00+01:00') });
		expect(await tag('2027-10-31T23:59:00+01:00')).toMatchObject({ n: 25 * 60 - 1, start: s('2027-10-31T00:00:00+02:00') });
	});
});

describe('Sieben Tage', () => {
	/** Wie Home Assistant: je Tag eine Zeile, ab Mitternacht vor Ort, in Millisekunden. */
	const statistik = (tage: [string, number | null][]) => ({ 'sensor.bezug': tage.map(([start, change]) => ({ start: Date.parse(start), change })) });
	it('fällt die Statistik aus, sagt Hus das: Sieben Tage ohne Strom gab es nicht', async () => {
		da.antworten = () => {
			throw new HaFehler('Home Assistant antwortet nicht.', 'zeit');
		};
		await expect(woche(MITTAG)).rejects.toThrow('antwortet gerade nicht');
	});
	it.each([
		['im Frühling', '2027-03-30T10:00:00+02:00', ['2027-03-24', '2027-03-25', '2027-03-26', '2027-03-27', '2027-03-28', '2027-03-29', '2027-03-30'], '2027-03-24T00:00:00+01:00'],
		['im Herbst', '2027-11-02T10:00:00+01:00', ['2027-10-27', '2027-10-28', '2027-10-29', '2027-10-30', '2027-10-31', '2027-11-01', '2027-11-02'], '2027-10-27T00:00:00+02:00'],
		['am Tag der Umstellung', '2027-10-31T02:30:00+01:00', ['2027-10-25', '2027-10-26', '2027-10-27', '2027-10-28', '2027-10-29', '2027-10-30', '2027-10-31'], '2027-10-25T00:00:00+02:00']
	])('jeder Tag einmal und am richtigen Platz, %s', async (_, jetzt, tage, ab) => {
		let von = '';
		// Um Mitternacht gilt am Tag der Umstellung noch die alte Zeit.
		const versatz = (t: string) => (t > '2027-03-28' && t <= '2027-10-31' ? '+02:00' : '+01:00');
		da.antworten = (m) => ((von = (m as { start_time: string }).start_time), statistik(tage.map((t, i) => [`${t}T00:00:00${versatz(t)}`, i + 1])));
		const w = await woche(new Date(jetzt));
		expect(w.map((t) => t.tag)).toEqual(tage);
		expect(w.map((t) => t.bezug)).toEqual([1, 2, 3, 4, 5, 6, 7]);
		expect(Date.parse(von)).toBe(Date.parse(ab));
	});
	it('ein Zähler, der zurückspringt, gibt keinen Strom zurück; ein Tag ohne Zeile ist null', async () => {
		da.antworten = () => statistik([['2026-12-20T00:00:00+01:00', -4000], ['2026-12-21T00:00:00+01:00', null], ['2026-12-22T00:00:00+01:00', 5]]);
		expect((await woche(MITTAG)).map((t) => t.bezug)).toEqual([0, 0, 0, 0, 0, 0, 5]);
	});
	it('mehrere Tarife, Dächer und ein Speicher: Alle zählen', async () => {
		quellen({ zaehler: { bezug: ['sensor.ht', 'sensor.nt'], einspeisung: ['sensor.raus'], sonne: ['sensor.dach', 'sensor.balkon'], entladen: ['sensor.heraus'], geladen: ['sensor.hinein'] } }, { 'sensor.ht': 'kWh', 'sensor.nt': 'Wh', 'sensor.raus': 'MWh', 'sensor.dach': 'kWh', 'sensor.balkon': 'kWh', 'sensor.heraus': 'kWh', 'sensor.hinein': 'kWh' });
		let gefragt: unknown;
		const am = (n: number) => [{ start: Date.parse('2026-12-22T00:00:00+01:00'), change: n }];
		da.antworten = (m) => ((gefragt = m), { 'sensor.ht': am(3), 'sensor.nt': am(7), 'sensor.raus': am(1), 'sensor.dach': am(4), 'sensor.balkon': am(4), 'sensor.heraus': am(2), 'sensor.hinein': am(5) });
		const heute = (await woche(MITTAG)).at(-1)!;
		expect(heute).toEqual({ tag: '2026-12-22', bezug: 10, einspeisung: 1, sonne: 8, entladen: 2, geladen: 5 });
		expect(verbraucht(heute)).toBe(14);
		// Umgerechnet wird in Home Assistant.
		expect(gefragt).toMatchObject({ units: { energy: 'kWh' } });
	});
	it('ein Zähler, der keine Energie misst, bleibt weg. Weiß niemand, was er misst, rechnet Home Assistant', async () => {
		quellen({ zaehler: { ...OHNE_STROM.zaehler, bezug: ['sensor.gas', 'anbieter:verbrauch'] } }, { 'sensor.gas': 'm³', 'anbieter:verbrauch': undefined });
		da.antworten = (m) => Object.fromEntries((m as { statistic_ids: string[] }).statistic_ids.map((id) => [id, [{ start: Date.parse('2026-12-22T00:00:00+01:00'), change: 3 }]]));
		expect((await woche(MITTAG)).at(-1)).toEqual({ tag: '2026-12-22', bezug: 3, einspeisung: 0 });
	});
	it('geht Hus nach einer anderen Uhr als Home Assistant, steht jeder Tag trotzdem am richtigen Platz', async () => {
		zone_setzen('Europe/London');
		da.antworten = () => statistik([['2026-12-21T00:00:00+01:00', 6], ['2026-12-22T00:00:00+01:00', 7]]);
		expect((await woche(MITTAG)).slice(-3).map((t) => [t.tag, t.bezug])).toEqual([['2026-12-20', 0], ['2026-12-21', 6], ['2026-12-22', 7]]);
		zone_setzen(STANDARDZONE);
	});
	it('ohne Zähler im Energie-Dashboard gibt es keine', async () => {
		quellen({ zaehler: OHNE_STROM.zaehler });
		expect(await woche(MITTAG)).toEqual([]);
	});
});

describe('Aus VictoriaMetrics', () => {
	let server: Server;
	let antwort: (abfrage: string) => { status?: number; body: string };
	const ok = (result: unknown[]) => ({ body: JSON.stringify({ status: 'success', data: { result } }) });
	beforeAll(async () => {
		server = createServer((q, a) => {
			let text = '';
			q.on('data', (d) => (text += d)).on('end', () => {
				const { status = 200, body } = antwort(new URLSearchParams(text).get('query') ?? '');
				a.writeHead(status, { 'content-type': 'application/json' }).end(body);
			});
		});
		await new Promise<void>((f) => server.listen(0, '127.0.0.1', f));
	});
	afterAll(() => void server.close());
	beforeEach(() => (da.vm = `http://127.0.0.1:${(server.address() as AddressInfo).port}`));

	it('fällt es aus oder antwortet es Unsinn, sagt Hus das', async () => {
		for (const a of [{ status: 503, body: 'zu viel' }, { body: '<html>' }, { body: '{}' }]) {
			antwort = () => a;
			await expect(kurve('12h', MITTAG), a.body).rejects.toThrow();
		}
	});
	it('kennt es eine Reihe nicht, fehlt sie, und der Rest steht da', async () => {
		antwort = (q) => ok(q.includes('"sonne"') ? [] : [{ metric: { entity_id: 'netz' }, values: [[MITTAG.getTime() / 1000, '420'], [MITTAG.getTime() / 1000 - 30, 'NaN'], [1, '9']] }]);
		const k = await kurve('12h', MITTAG);
		expect([k.max.at(-1), k.max.at(-2), k.sonne.every((x) => x === null)]).toEqual([420, null, true]);
	});
	it('dort heißt eine Reihe nach ihrer Einheit, und mehrere zählen zusammen', async () => {
		quellen({ netz: ['sensor.netz'], sonne: ['sensor.dach', 'sensor.balkon'], speicher: ['sensor.akku'], verbraucher: [{ entity: 'sensor.ofen', name: 'Ofen', schalter: null }, { entity: 'sensor.radio', name: 'Radio', schalter: null }] }, { 'sensor.netz': 'kW', 'sensor.dach': 'kW', 'sensor.ofen': 'kW' });
		const fragen: string[] = [];
		const wert: Record<string, string> = { netz: '0.45', dach: '1.2', balkon: '300', akku: '-500', ofen: '2', radio: '60' };
		antwort = (q) => {
			fragen.push(q);
			const ids = /entity_id=~?"([^"]+)"/.exec(q)![1].split('|');
			return ok(ids.map((entity_id) => ({ metric: { entity_id }, values: Array.from({ length: 720 }, (_, i) => [MITTAG.getTime() / 1000 - i * 60, wert[entity_id]]) })));
		};
		const k = await kurve('12h', MITTAG);
		expect([k.min.at(-1), k.max.at(-1), k.sonne.at(-1), k.speicher!.at(-1), k.spuren.map((x) => [x.name, x.werte.at(-1)])]).toEqual([450, 450, 1500, -500, [['Ofen', 2000], ['Radio', 60]]]);
		expect(fragen.filter((q) => q.includes('"netz"')).every((q) => q.includes('(kW_value{entity_id="netz"}'))).toBe(true);
		expect(fragen).toContain('last_over_time(W_value{entity_id=~"radio"}[90m])');
	});
	it('meldet sich der zweite Zähler seltener, bleibt jede Spitze des ersten, und steht er stundenlang auf null oder ein Speicher still, bleibt die Kurve', async () => {
		quellen({ netz: ['sensor.haus', 'sensor.pumpe'], speicher: ['sensor.akku'] });
		const [ende, fenster] = [MITTAG.getTime() / 1000, [] as string[]];
		antwort = (q) => {
			const [f, id, w] = /^(\w+)\(W_value\{entity_id="(\w+)"\}\[(\w+)\]\)$/.exec(q)!.slice(1);
			if (f === 'last_over_time') fenster.push(`${id} ${w}`);
			// Das Haus meldet sich in jedem Schritt, einmal mit einer Spitze. Die Pumpe sagte zuletzt vor vier Stunden etwas.
			const werte = id === 'haus' ? Array.from({ length: 1440 }, (_, i) => [ende - i * 30, String(f === 'max_over_time' && i === 100 ? 6400 : 500)]) : f === 'last_over_time' && w === '1d' ? Array.from({ length: 1440 }, (_, i) => [ende - i * 30, '0']) : [];
			return ok([{ metric: { entity_id: id }, values: werte }]);
		};
		const k = await kurve('12h', MITTAG);
		expect([Math.max(...k.max.map((x) => x ?? 0)), k.max.at(-1), k.max.filter((x) => x === null).length <= 1]).toEqual([6400, 500, true]);
		expect(fenster.sort()).toEqual(['akku 1d', 'haus 1d', 'pumpe 1d', 'sonne 40m']);
	});
	it('ein einzelner Zähler, der eine halbe Stunde schweigt, ist ausgefallen', async () => {
		quellen({ sonne: [] });
		const fragen: string[] = [];
		antwort = (q) => (fragen.push(q), ok([]));
		await kurve('12h', MITTAG);
		expect(fragen.filter((q) => q.startsWith('last_over_time'))).toEqual(['last_over_time(W_value{entity_id="netz"}[30m])']);
	});
});

it('ohne Stromzähler gibt es die Seite nicht', () => {
	quellen({ netz: [] });
	expect(strom_bereit()).toBe(false);
	quellen({}, { 'sensor.netz': 'A' });
	expect(strom_bereit(), 'auch nicht mit einem, der etwas anderes misst').toBe(false);
	quellen({}, { 'sensor.netz': 'kW' });
	expect(strom_bereit()).toBe(true);
});
