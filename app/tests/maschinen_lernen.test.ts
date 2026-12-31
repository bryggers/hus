/** Eine Maschine, die anders ist als die Regel: Nach jedem Lauf sieht Hus im Verlauf nach, was an ihr anders ist, und solange es sie kaum kennt, wartet die Mitteilung. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { zu_melden, type Messpunkt } from '#lib/durchgang';
import { ergaenzen, gemessen, laeuft_gerade, maschinen_einrichten, maschinen_lesen, rechnen, verlauf_aus_strom, vorbilder_lesen, wartezeit, zu_ende } from '#lib/server/durchgaenge';
import type { Leitung } from '#lib/server/ha/leitung';
import type { Def, HaZustand } from '#lib/server/ha/modell';
import { g } from './hilfe';

const [WM, STROM] = ['binary_sensor.waschmaschine', 'sensor.waschmaschine_leistung'];
const JETZT = Date.parse('2027-02-20T14:00:00+01:00') / 1000;
const TAG = 86_400;
const DEF = { id: WM, art: 'maschine', name: 'Waschmaschine', lang: 'Waschmaschine', raum: 'hwr', symbol: 'waschmaschine', rang: 1, begleiter: { leistung: STROM } } as Def;
const z = (watt: number, seit: number): HaZustand => ({ state: String(watt), attributes: {}, seit });
type Abschnitt = [minuten: number, watt: number];
const WASCHEN: Abschnitt[] = [[4, 90], [16, 1900], [45, 110], [12, 60], [8, 400]];
const EINWEICHEN: Abschnitt[] = [[4, 90], [16, 1900], [12, 110], [5, 2.4], [28, 110], [12, 60], [8, 400]];
/** Ein Durchgang ab `ab`, danach `danach` Watt. */
function waesche(ab: number, danach: number, programm = WASCHEN): Messpunkt[] {
	const l: Messpunkt[] = [];
	let t = ab;
	for (const [min, watt] of programm) {
		if (watt < 10) l.push([t, watt]);
		else for (let i = 0; i < min * 4; i++) l.push([t + i * 15, watt * (1 + ((i % 5) - 2) / 100)]);
		t += min * 60;
	}
	return [...l, [t, danach]];
}
/** Home Assistant mit diesem Verlauf. Gefragt wird mal nach zehn Stunden, mal nach zehn Tagen. */
const verlauf = { punkte: [] as Messpunkt[], ruhe: 0.2, gefragt: 0 };
const leitung = {
	frage: async (m: { start_time: string; end_time: string }) => {
		const [von, bis] = [Date.parse(m.start_time) / 1000, Date.parse(m.end_time) / 1000];
		if (bis - von > TAG) verlauf.gefragt++;
		// Zuerst nennt es, was am Anfang galt.
		const davor = verlauf.punkte.findLast(([t]) => t < von)?.[1] ?? verlauf.ruhe;
		return { [STROM]: [[von, davor] as Messpunkt, ...verlauf.punkte.filter(([t]) => t >= von && t <= bis)].map(([lu, w]) => ({ s: String(w), lu })) };
	}
} as unknown as Leitung;
/** Eine Minute im Leben von Hus, mit allem, was bis dahin gemeldet wurde. */
let zuletzt = 0;
async function minute(jetzt: number) {
	for (const [t, w] of verlauf.punkte) if (t > zuletzt && t <= jetzt) gemessen(STROM, z(w, t));
	zuletzt = jetzt;
	rechnen(jetzt);
	if (await vorbilder_lesen(leitung, jetzt)) rechnen(jetzt);
}
async function anfangen(jetzt: number, einheit?: string, symbol = 'waschmaschine') {
	maschinen_einrichten([], undefined);
	maschinen_einrichten([{ ...DEF, symbol }], () => einheit);
	zuletzt = jetzt;
	await maschinen_lesen(leitung, jetzt);
	await minute(jetzt);
}
const da = (mehr: object = {}) => ergaenzen(g(WM, 'maschine', { symbol: 'waschmaschine', an: true, seit: 5, ...mehr }), z(0, JETZT));

type Ladung = { ab: number; programm: Abschnitt[] };
const lang = (l: Abschnitt[]) => l.reduce((s, [m]) => s + m, 0);
/** Ladungen an diesem Tag, jede so viele Minuten nach dem Ende der vorigen. */
const waschtag = (tag: number, programm: Abschnitt[], luecken: number[] = []): Ladung[] => luecken.reduce((l, n) => [...l, { ab: l.at(-1)!.ab + (lang(programm) + n) * 60, programm }], [{ ab: JETZT + tag * TAG, programm }]);
/**
 * Spielt sie nach, jede Minute darum herum, von einer Maschine, die Hus noch nie sah. Je Ladung: wann nach ihrem Start eine Mitteilung kam, seit wie
 * vielen Minuten sie laut Hus kurz vor Schluss lief, und um wie viele Minuten die Uhrzeit dabei danebenlag. `weit`: so viele Minuten lang stand unterwegs
 * eine da, die mehr als zwanzig danebenlag.
 */
async function nachspielen(ladungen: Ladung[], danach: number, symbol?: string) {
	Object.assign(verlauf, { ruhe: danach, punkte: ladungen.flatMap(({ ab, programm }, i) => waesche(ab, danach, programm).filter(([t]) => t < (ladungen[i + 1]?.ab ?? Infinity))) });
	await anfangen(ladungen[0].ab - 3600, undefined, symbol);
	const ergebnis = [];
	let bekannt = 0;
	for (const [i, { ab, programm }] of ladungen.entries()) {
		const ende = ab + lang(programm) * 60;
		const gemeldet: number[] = [];
		let [kurz_vorher, weit] = [da(), 0];
		for (let t = Math.max(zuletzt + 60, ab - 300); t < Math.min(ladungen[i + 1]?.ab ?? Infinity, ende + 7200); t += 60) {
			await minute(t);
			if (t < ende) kurz_vorher = da();
			if (t > ab && t < ende && kurz_vorher.an && kurz_vorher.fertig_um && Math.abs(kurz_vorher.fertig_um - ende) > 1200) weit++;
			for (const { ende: e } of zu_ende(t)) if (zu_melden(e, t, wartezeit(WM)) && e.von >= bekannt) [bekannt] = [e.um, gemeldet.push(Math.round((t - ab) / 60))];
		}
		ergebnis.push({ gemeldet, weit, lief: Math.round((ende - kurz_vorher.seit) / 60), daneben: kurz_vorher.fertig_um ? Math.round((kurz_vorher.fertig_um - ende) / 60) : null });
	}
	return ergebnis;
}
/** Was zuletzt im Log stand, wenn es an ihr etwas anders fand. */
const anders = () => vi.mocked(console.log).mock.calls.map(([x]) => String(x)).filter((x) => x.includes('Vorbild')).at(-1)?.split('Anders als üblich: ')[1];

beforeAll(() => { for (const m of ['log', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {}); });
afterAll(() => void vi.restoreAllMocks());
beforeEach(() => {
	Object.assign(verlauf, { punkte: [], ruhe: 0.2, gefragt: 0 });
	vi.mocked(console.log).mockClear();
});

it('schaltet sie sich selbst ab, steht nach fünf Durchgängen eine Uhrzeit da', async () => {
	verlauf.punkte = [1, 2, 3, 4, 5, 6].flatMap((n) => waesche(JETZT - n * TAG, 0.2)).concat(waesche(JETZT - 40 * 60, 0.2)).sort((a, b) => a[0] - b[0]);
	await anfangen(JETZT);
	expect(da()).toMatchObject({ an: true, seit: JETZT - 2400 });
	expect(Math.abs(da().fertig_um! - (JETZT + 45 * 60))).toBeLessThanOrEqual(600);
	expect(wartezeit(WM)).toBe(0);
});
it('kennt Hus sie kaum, wartet die Mitteilung, und es sieht nach jedem Lauf noch einmal nach', async () => {
	const beginn = JETZT - 30 * 60;
	verlauf.punkte = [2, 1].flatMap((n) => waesche(JETZT - n * TAG, 0.2)).concat(waesche(beginn, 0.2));
	await anfangen(JETZT);
	expect([laeuft_gerade(WM), wartezeit(WM), verlauf.gefragt], 'zwei sind noch zu wenige, um zu sagen, dass sie immer so aufhört').toEqual([true, 600, 1]);
	const ende = beginn + 85 * 60;
	for (let t = JETZT + 60; t <= ende + 360; t += 60) await minute(t);
	expect([laeuft_gerade(WM), verlauf.gefragt]).toEqual([false, 2]);
	expect(zu_ende(ende + 360)).toEqual([{ id: WM, ende: { von: beginn, um: ende, gesehen: true } }]);
	const noch_eine = async (tage: number) => {
		verlauf.punkte.push(...waesche(beginn + tage * TAG, 0.2));
		for (let t = ende + tage * TAG - 3600; t <= ende + tage * TAG + 360; t += 60) await minute(t);
	};
	// Mit dem dritten zählen sie alle, und zwei später kennt es sie.
	for (const n of [1, 2]) await noch_eine(n);
	expect(wartezeit(WM)).toBe(0);
	for (const n of [2.3, 2.6, 3, 3.3, 3.6]) await noch_eine(n);
	const gefragt = verlauf.gefragt;
	for (const n of [4, 4.3, 4.6, 5.3]) await noch_eine(n);
	expect(verlauf.gefragt - gefragt, 'nach zehn nur noch einmal am Tag: Vielleicht war es ein Irrtum').toBe(2);
});
it('passt die Regel, sieht es nur noch jede Woche nach', async () => {
	// Nach zehn weiß es genug. Zuletzt nachgesehen hat es dann nach dem neunten, am fünften Tag.
	await nachspielen([0, 1, 2, 3, 4].flatMap((tag) => waschtag(tag, WASCHEN, [90])), 1.6);
	const [davor, gefragt] = [verlauf.gefragt, [] as number[]];
	for (const tag of [6, 10, 11, 14, 17, 18]) {
		verlauf.punkte.push(...waesche(JETZT + tag * TAG, 1.6));
		for (let t = JETZT + tag * TAG; t <= JETZT + tag * TAG + 6000; t += 60) await minute(t);
		gefragt.push(verlauf.gefragt - davor);
	}
	expect(gefragt).toEqual([0, 0, 1, 1, 1, 2]);
});
it('war sie zwei Wochen lang aus, weiß Hus noch, dass sie sich selbst abschaltet', async () => {
	verlauf.punkte = [3, 2, 1].flatMap((n) => waesche(JETZT - n * TAG, 0.2));
	await anfangen(JETZT);
	const spaeter = JETZT + 14 * TAG;
	verlauf.punkte.push(...waesche(spaeter, 0.2), ...waesche(spaeter + TAG, 0.2));
	for (const ab of [spaeter, spaeter + TAG]) for (let t = ab - 600; t <= ab + 92 * 60; t += 60) await minute(t);
	expect(wartezeit(WM), 'drei von damals und zwei von jetzt').toBe(0);
});
describe('Von der ersten Ladung an', () => {
	const KURZ: Abschnitt[] = [[3, 80], [8, 1900], [23, 95], [10, 50], [10, 350]];
	const jeden_zweiten_tag = (...l: Abschnitt[][]) => l.flatMap((programm, i) => waschtag(i * 2, programm));

	it('wer am Waschtag zügig nachlegt, dem läuft nichts zusammen, und jede Ladung hat ihre Uhrzeit und ihre Mitteilung', async () => {
		const r = await nachspielen([[0, [6, 7]], [3, [9]], [7, [7, 6]], [10, [8]], [14, [7, 8]], [21, [10, 7]]].flatMap(([tag, luecken]) => waschtag(tag as number, WASCHEN, luecken as number[])), 1.6);
		expect(r.map((x) => x.lief)).toEqual(Array(16).fill(85));
		expect(r.slice(4).map((x) => x.gemeldet)).toEqual(Array(12).fill([88]));
		expect(r.slice(5).filter((x) => x.daneben === null || Math.abs(x.daneben) > 5)).toEqual([]);
		expect(anders()).toBeUndefined();
	});
	it('weicht sie nur in jeder zweiten Wäsche ein, kommt keine mitten im Programm', async () => {
		const r = await nachspielen(jeden_zweiten_tag(...Array.from({ length: 10 }, (_, i) => (i % 2 ? KURZ : EINWEICHEN))), 1.6);
		expect(r.map((x) => x.gemeldet.length)).toEqual(Array(10).fill(1));
		expect(r.filter((x, i) => x.gemeldet[0] < lang(i % 2 ? KURZ : EINWEICHEN))).toEqual([]);
		// Ab der dritten weiß es Hus, und dann läuft sie auch nicht mehr erst seit der Pause.
		expect(r.slice(5).map((x) => x.lief)).toEqual([54, 85, 54, 85, 54]);
		expect(anders()).toBe('{"pause":{"bis":42,"still":7}}.');
	});
	it('auch nicht mit zwei verschieden langen Pausen, und wenn das andere Programm genau dort zu Ende ist', async () => {
		const zwei: Abschnitt[] = [[4, 90], [16, 1900], [10, 110], [4, 2.4], [18, 110], [6, 2.4], [19, 110], [8, 400]];
		const r = await nachspielen(jeden_zweiten_tag(...Array.from({ length: 10 }, (_, i) => (i % 2 ? KURZ : zwei))), 1.6);
		expect(r.map((x) => x.gemeldet.length)).toEqual(Array(10).fill(1));
		expect(r.filter((x, i) => x.gemeldet[0] < lang(i % 2 ? KURZ : zwei))).toEqual([]);
		// Zu den zehn Tagen, die Home Assistant aufhebt, gehören hier nie vier davon. Bis Hus es weiß, steht keine Uhrzeit da, statt einer falschen.
		expect(r.map((x) => x.weit)).toEqual(Array(10).fill(0));
	});
	it('zieht sie dabei weniger als in Bereitschaft, auch nicht', async () => {
		const r = await nachspielen(jeden_zweiten_tag(...Array(8).fill(EINWEICHEN.with(3, [5, 0.8]))), 1.6);
		expect(r.map((x) => x.gemeldet)).toEqual([...Array(4).fill([95]), ...Array(4).fill([88])]);
	});
	it('hört Hus einmal auf eine Eigenart, die es nicht mehr gibt, merkt es das nach ein paar Tagen', async () => {
		const spuelen: Abschnitt[] = [[3, 30], [12, 2100], [40, 45], [18, 2100], [30, 45], [15, 2100], [3, 12]];
		// Vier Tage lang macht jemand die Tür auf, bevor sie abpumpt. Danach nie wieder.
		const r = await nachspielen(Array.from({ length: 12 }, (_, i) => waschtag(i, i < 4 ? [...spuelen, [25, 1.8]] : [...spuelen, [42, 1.8], [1, 18]])).flat(), 2.5, 'spuelmaschine');
		expect(r[4].gemeldet, 'da glaubt es noch, sie pumpe nie ab').toEqual([151]);
		// Danach kennt es sie erst von vier Durchgängen und wartet einmal noch zehn Minuten.
		expect(r.slice(7).map((x) => x.gemeldet)).toEqual([[174], ...Array(4).fill([167])]);
		expect(anders()).toBeUndefined();
	});
	it('bleibt die Anzeige an und schwankt, hört sie für Hus nie auf. Nach sechs Stunden sieht es nach, warum', async () => {
		const an: Abschnitt[] = Array.from({ length: 271 }, (_, i) => [5, i % 2 ? 4.4 : 4.6]);
		Object.assign(verlauf, { ruhe: 4.5, punkte: [0, 1, 2].flatMap((tag) => waesche(JETZT + tag * TAG, 4.5, [...WASCHEN, ...an])) });
		await anfangen(JETZT + 600);
		const laeuft: boolean[] = [];
		for (let t = JETZT + 900; t < JETZT + 2.5 * TAG; t += 300) {
			await minute(t);
			if (t % 21_600 === 0) laeuft.push(laeuft_gerade(WM));
		}
		expect(anders()).toBe('{"ab":7}.');
		// Davor stand sie schon so da, und nach der ersten und der zweiten Wäsche: Das sind drei.
		expect(laeuft).toEqual([...Array(4).fill(true), ...Array(6).fill(false)]);
	});
});
it('sagt die Maschine selbst, wann sie fertig ist, gilt das und nicht die Schätzung', async () => {
	verlauf.ruhe = 1.6;
	verlauf.punkte = [1, 2, 3, 4, 5, 6].flatMap((n) => waesche(JETZT - n * TAG, 1.6)).concat(waesche(JETZT - 40 * 60, 1.6)).sort((a, b) => a[0] - b[0]);
	await anfangen(JETZT);
	expect(da().fertig_um).toBeGreaterThan(JETZT);
	expect(da({ fertig_um: JETZT + 7 })).toMatchObject({ an: true, seit: JETZT - 2400, fertig_um: JETZT + 7 });
});
it('lernte es erst halbe Durchgänge, weil sie einweicht, merkt es das und fängt noch einmal an', async () => {
	const beginn = JETZT - 90 * 60;
	verlauf.ruhe = 1.6;
	verlauf.punkte = [2, 1].flatMap((n) => waesche(JETZT - n * TAG, 1.6, EINWEICHEN)).concat(waesche(beginn, 1.6, EINWEICHEN));
	await anfangen(JETZT - 60 * 60);
	const fertig: number[] = [];
	for (let t = JETZT - 59 * 60; t <= JETZT + 20 * 60; t += 60) {
		await minute(t);
		fertig.push(...zu_ende(t).filter(({ ende }) => t - ende.um >= wartezeit(WM)).map(({ ende }) => ende.um));
	}
	expect([...new Set(fertig)], 'gemeldet nur am Schluss, nicht in der Pause').toEqual([beginn + 85 * 60]);
	expect(verlauf_aus_strom({ entity: STROM, sorte: 'waschmaschine' }, verlauf.punkte.filter(([t]) => t >= beginn - 60).map(([lu, w]) => ({ s: String(w), lu })), JETZT + 1200)!.filter((x) => x.s === 'on')).toHaveLength(1);
});
it('misst die Steckdose in Kilowatt, ist es dasselbe. In einer fremden Einheit gilt, was Home Assistant sagt', async () => {
	verlauf.ruhe = 0.0016;
	const watt = [1, 2, 3, 4, 5, 6].flatMap((n) => waesche(JETZT - n * TAG, 1.6)).concat(waesche(JETZT - 40 * 60, 1.6)).sort((a, b) => a[0] - b[0]);
	verlauf.punkte = watt;
	await anfangen(JETZT);
	const in_watt = da();
	verlauf.punkte = watt.map(([t, w]) => [t, w / 1000]);
	await anfangen(JETZT, 'kW');
	expect([da(), in_watt.fertig_um !== undefined]).toEqual([in_watt, true]);
	await anfangen(JETZT, 'A');
	expect(da()).toMatchObject({ an: true, seit: 5 });
	expect(zu_ende(JETZT)).toEqual([]);
});
