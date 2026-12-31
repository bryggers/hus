/** Spülmaschine, Waschmaschine und Trockner am echten Weg entlang: Meldungen der Steckdose, frühere Durchgänge, was das Haus davon zeigt. */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import type { Messpunkt } from '#lib/durchgang';
import { stand_um } from '#lib/rueckblick';
import { db } from '#lib/server/db';
import { geraet, zugang } from '#lib/server/db/schema';
import { aus_dem_strom, ergaenzen, gemessen, laeuft_gerade, maschinen_einrichten, maschinen_lesen, rechnen, vorbilder_lesen, zu_ende } from '#lib/server/durchgaenge';
import { aenderung_fuer_die_wand, fuer_die_wand } from '#lib/server/fuer_die_wand';
import { einrichtung_laden } from '#lib/server/einrichtung';
import type { Leitung } from '#lib/server/ha/leitung';
import { bauplan, zuhoeren, type Def, type HaZustand, type Register } from '#lib/server/ha/modell';
import { def_von, haus, haus_beenden, maschinen_pruefen, neu_einlesen, verbinden } from '#lib/server/haus';
import { rueckblick } from '#lib/server/rueckblick';
import { was_war } from '#lib/server/was_war';
import { tag_schluessel } from '#lib/zeit';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, g, h, leeren } from './hilfe';

const env = vi.hoisted(() => ({ vm: undefined as string | undefined, url: undefined as string | undefined }));
vi.mock('./umgebung', async (echt) => Object.defineProperties({ ...((await echt()) as object) }, { VM_URL: { get: () => env.vm, enumerable: true } }));

const WM = 'binary_sensor.waschmaschine';
const STROM = 'sensor.waschmaschine_leistung';
const JETZT = Date.parse('2026-12-26T14:00:00+01:00') / 1000;
const maschine = (mehr: Partial<Def> = {}): Def => ({ id: WM, art: 'maschine', name: 'Waschmaschine', lang: 'Waschmaschine', raum: 'hwr', symbol: 'waschmaschine', rang: 1, begleiter: { leistung: STROM }, ...mehr });
const z = (state: string, seit = 0): HaZustand => ({ state, attributes: {}, seit });

/** Eine Wäsche von 90 Minuten, die `vor` Minuten vor jetzt anfing, und danach 1,6 W. */
const waesche = (vor: number, jetzt = JETZT): Messpunkt[] => {
	const ab = jetzt - vor * 60;
	const watt = (m: number) => (m < 4 ? 90 : m < 20 ? 1900 : m < 82 ? 110 : 400);
	return [[ab - 600, 1.6], ...Array.from({ length: 360 }, (_, i): Messpunkt => [ab + i * 15, watt(i / 4) * (1 + ((i % 5) - 2) / 100)]), [ab + 5400, 1.6]];
};
/** Home Assistant, das nur diese Messwerte kennt. */
const leitung = (punkte: Messpunkt[], gefragt: string[] = []) =>
	({
		frage: async (m: { entity_ids: string[]; start_time: string; end_time: string }) => {
			gefragt.push(m.start_time);
			const [von, ende] = [Date.parse(m.start_time) / 1000, Date.parse(m.end_time) / 1000];
			return Object.fromEntries(m.entity_ids.map((e) => [e, e === STROM ? punkte.filter(([t]) => t >= von && t <= ende).map(([lu, w]) => ({ s: String(w), lu })) : []]));
		}
	}) as unknown as Leitung;
const einrichten = async (l: Leitung, defs: Def[]) => {
	maschinen_einrichten(defs);
	await maschinen_lesen(l, JETZT);
};
const so = (werte: object = {}, ende?: HaZustand) => ergaenzen(g(WM, 'maschine', { symbol: 'waschmaschine', an: true, seit: 5, ...werte }), z('1.6', JETZT), ende);
const spielen = (von: number, ende: number) => { for (let t = von; t <= ende; t += 60) rechnen(t); };

beforeAll(() => { for (const m of ['log', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {}); });
afterAll(() => void vi.restoreAllMocks());
beforeEach(async () => {
	env.vm = undefined;
	await einrichten(leitung([]), []);
});

describe('Aus den Meldungen der Steckdose', () => {
	it('gilt ihr Strom, nicht was Home Assistant sagt: Dort läuft sie oft noch Stunden weiter', async () => {
		await einrichten(leitung(waesche(150)), [maschine()]);
		expect(aus_dem_strom(WM, z('1.6')), 'vor dem ersten Rechnen weiß Hus es noch nicht').toBe(false);
		expect(so()).toMatchObject({ an: true, seit: 5 });
		expect(rechnen(JETZT)).toEqual([WM]);
		expect(so()).toMatchObject({ an: false, seit: JETZT - 3600 });
		expect(so().fertig, 'nach dem Start keine alte Wäsche melden').toBeUndefined();
		expect(rechnen(JETZT + 60), 'gemeldet wird nur, was sich ändert').toEqual([]);
	});
	it('ruht sie laut Strom, zeigt Hus keine Endzeit', async () => {
		await einrichten(leitung(waesche(150)), [maschine()]);
		rechnen(JETZT);
		const ende = JETZT + 1200;
		const ruhig = so({ fertig_um: ende }, z(new Date(ende * 1000).toISOString()));
		expect(ruhig.an).toBe(false);
		expect(ruhig).not.toHaveProperty('fertig_um');
	});
	it('die Wand erfährt den Schluss erst nach drei stillen Minuten, auch beim Neuladen', async () => {
		await einrichten(leitung(waesche(90)), [maschine()]);
		rechnen(JETZT);
		expect(so().an).toBe(true);
		expect(rechnen(JETZT + 180)).toEqual([WM]);
		const fertig = { von: JETZT - 5400, erkannt: JETZT + 180 };
		const ende = so();
		expect(ende).toMatchObject({ an: false, seit: JETZT, fertig });
		const haus = h([ende]);
		expect(fuer_die_wand(haus).geraete[WM].fertig).toEqual(fertig);
		expect(aenderung_fuer_die_wand({ geraete: [ende] }, haus)?.geraete?.[0].fertig).toEqual(fertig);
		expect(rechnen(JETZT + 240)).toEqual([]);
		expect(so().fertig).toEqual(fertig);
		for (const [t, w] of waesche(0, JETZT + 240)) if (t >= JETZT + 240) gemessen(STROM, z(String(w), t));
		rechnen(JETZT + 420);
		expect(so().an).toBe(true);
		expect(so().fertig).toBeUndefined();
	});
	it('kommt Neues dazu, läuft sie, und seit wann, steht dabei', async () => {
		await einrichten(leitung(waesche(150)), [maschine()]);
		rechnen(JETZT);
		for (const [t, w] of waesche(0)) gemessen(STROM, z(String(w), Math.floor(t)));
		gemessen('sensor.andere', z('2000', JETZT + 60));
		expect([rechnen(JETZT + 120), rechnen(JETZT + 180), so()]).toEqual([[], [WM], expect.objectContaining({ an: true, seit: JETZT })]);
		expect(so()).not.toHaveProperty('fertig_um');
	});
	it('meldet sich die Steckdose nicht, gilt wieder Home Assistant', async () => {
		await einrichten(leitung(waesche(150)), [maschine()]);
		rechnen(JETZT);
		for (const s of [undefined, z('unavailable'), z('unknown')]) expect(ergaenzen(g(WM, 'maschine', { an: true, seit: 5 }), s)).toMatchObject({ an: true, seit: 5 });
	});
	it('folgt gleich die nächste Ladung, zählt deren Zeit', async () => {
		await einrichten(leitung([...waesche(100), ...waesche(6)]), [maschine()]);
		spielen(JETZT - 600, JETZT);
		expect(so()).toMatchObject({ an: true, seit: JETZT - 360 });
	});
	it('reißt die Verbindung ab, rechnet es erst weiter, wenn es die Lücke kennt: Sonst sähe alles aus wie fertig', async () => {
		await einrichten(leitung(waesche(40)), [maschine()]);
		rechnen(JETZT);
		expect(so()).toMatchObject({ an: true });
		maschinen_einrichten([maschine()]);
		expect([rechnen(JETZT + 1800), so().an]).toEqual([[], true]);
		await expect(maschinen_lesen({ frage: async () => { throw new Error('zu spät'); } } as unknown as Leitung, JETZT + 1800)).rejects.toThrow('zu spät');
		expect(so({ an: false }), 'bis dahin gilt Home Assistant').toMatchObject({ an: false, seit: 5 });
		await maschinen_lesen(leitung(waesche(70, JETZT + 1800)), JETZT + 1800);
		expect([rechnen(JETZT + 1800), so().an]).toEqual([[WM], true]);
	});
	/** Vor 40 Minuten angefangen, trommelt: In jeder Minute steht sie 20 Sekunden. Seit `weg` Sekunden kam nichts, zuletzt 1,8 W. */
	const trommelt = (weg: number): Messpunkt[] => [[JETZT - 9000, 1.6], ...Array.from({ length: 40 }, (_, m): Messpunkt[] => [[JETZT - 2400 + m * 60, m < 15 ? 1900 : 110 + (m % 3)], [JETZT - 2360 + m * 60, 1.8]]).flat().filter(([t]) => t < JETZT - weg)];
	it('stand Home Assistant mitten in einer Pause der Trommel still, ist das für eine Mitteilung kein Ende', async () => {
		const lesen = async (start: number, weg_seit: number) => {
			maschinen_einrichten([maschine()]);
			await maschinen_lesen(leitung(trommelt(259)), JETZT, start, weg_seit);
			rechnen(JETZT);
			return zu_ende(JETZT);
		};
		expect(await lesen(0, 0), 'ohne Ausfall wäre es eins').toEqual([{ id: WM, ende: expect.objectContaining({ gesehen: true }) }]);
		expect(await lesen(JETZT - 10, JETZT - 250), 'Hus lief und sah die Verbindung abreißen').toEqual([]);
		expect(await lesen(JETZT - 10, 0), 'Hus startete mit').toEqual([]);
		expect(await lesen(JETZT - 10, JETZT - 86_400), 'weg war es gestern schon einmal').toEqual([]);
		// Danach steht sie wirklich still: Dann war es doch das Ende, nur wann, weiß niemand.
		gemessen(STROM, z('1.6', JETZT));
		rechnen(JETZT + 180);
		expect([zu_ende(JETZT + 179), zu_ende(JETZT + 180)]).toEqual([[], [{ id: WM, ende: expect.objectContaining({ gesehen: false }) }]]);
	});
	it('sagt die Steckdose, dass sie nichts weiß, auch nicht, weder im Verlauf noch jetzt. Was in der App steht, bleibt davon unberührt', async () => {
		const l = { frage: async () => ({ [STROM]: [...trommelt(259).map(([lu, w]) => ({ s: String(w), lu })), { s: 'unavailable', lu: JETZT - 250 }] }) } as unknown as Leitung;
		await einrichten(l, [maschine()]);
		rechnen(JETZT);
		expect([zu_ende(JETZT), so()]).toEqual([[], expect.objectContaining({ an: false })]);
		await einrichten(leitung(trommelt(60)), [maschine()]);
		gemessen(STROM, z('unavailable', JETZT - 15));
		gemessen(STROM, undefined);
		rechnen(JETZT + 240);
		expect(zu_ende(JETZT + 240)).toEqual([]);
		expect(so().fertig).toBeUndefined();
	});
	it('lief sie nur kurz, bevor die Werte lange ausblieben, rechnet Hus trotzdem weiter', async () => {
		const p: Messpunkt[] = [[JETZT - 9000, 1.6], ...Array.from({ length: 32 }, (_, i): Messpunkt => [JETZT - 480 + i * 15, 300 + (i % 5)])];
		await einrichten(leitung(p), [maschine()]);
		rechnen(JETZT);
		expect(laeuft_gerade(WM)).toBe(true);
		for (let t = JETZT + 1500; t < JETZT + 1900; t += 15) gemessen(STROM, z(String(300 + (t % 7)), t));
		// Gerechnet wird erst wieder, wenn die Verbindung steht, da läuft sie schon ein paar Minuten.
		expect(() => rechnen(JETZT + 1800)).not.toThrow();
		expect(laeuft_gerade(WM)).toBe(true);
	});
	it('nur für Maschinen, die Hus kennt, und nur, solange sie eingetragen sind', async () => {
		await einrichten(leitung(waesche(150)), [maschine({ symbol: 'usv' }), maschine({ id: 'binary_sensor.b', begleiter: undefined })]);
		expect(rechnen(JETZT)).toEqual([]);
		await einrichten(leitung(waesche(150)), [maschine()]);
		expect(rechnen(JETZT)).toEqual([WM]);
		await einrichten(leitung(waesche(150)), []);
		expect([rechnen(JETZT), aus_dem_strom(WM, z('1.6'))]).toEqual([[], false]);
	});
});

describe('Bis wann, aus früheren Durchgängen', () => {
	const TAGE = Array.from({ length: 6 }, (_, i) => waesche((6 - i) * 1440)).flat();
	it('aus Home Assistant, wenn es sonst nichts gibt. Die Uhrzeit steht gleich da, nicht erst nach fünf Minuten', async () => {
		const l = leitung([...TAGE, ...waesche(40)]);
		await einrichten(l, [maschine()]);
		rechnen(JETZT);
		expect(so()).not.toHaveProperty('fertig_um');
		await vorbilder_lesen(l, JETZT);
		expect(rechnen(JETZT)).toEqual([WM]);
		expect(so()).toMatchObject({ an: true, fertig_um: JETZT + 50 * 60 });
	});
	it('die eigene Endzeit gilt vor der Schätzung, wenn sie zum laufenden Durchgang passt', async () => {
		const l = leitung([...TAGE, ...waesche(40)]);
		await einrichten(l, [maschine()]);
		await vorbilder_lesen(l, JETZT);
		rechnen(JETZT);
		const ende = (um: number) => z(new Date(um * 1000).toISOString());
		expect(so({ an: false }, ende(JETZT + 1210))).toMatchObject({ an: true, fertig_um: JETZT + 1200 });
		for (const wert of [undefined, z('unavailable'), ende(JETZT - 2500)]) {
			expect(so({ an: false }, wert)).toMatchObject({ an: true, fertig_um: JETZT + 50 * 60 });
		}
	});
	it('aus jedem, der zu Ende geht, lernt es dazu', async () => {
		const l = leitung([...TAGE.filter(([t]) => t > JETZT - 4.5 * 86_400), ...waesche(40)]);
		await einrichten(l, [maschine()]);
		await vorbilder_lesen(l, JETZT);
		rechnen(JETZT);
		expect(so(), 'vier sind zu wenig').not.toHaveProperty('fertig_um');
		for (const p of [...waesche(40), ...waesche(-60)]) if (p[0] > JETZT) gemessen(STROM, z(String(p[1]), Math.floor(p[0])));
		spielen(JETZT, JETZT + 100 * 60);
		expect(so()).toMatchObject({ an: true, seit: JETZT + 3600, fertig_um: JETZT + 150 * 60 });
	});
	it('aus VictoriaMetrics über Monate, auch wenn es die Reihe in Stücken schickt', async () => {
		const anfragen: URL[] = [];
		const vm: Server = createServer((a, w) => {
			if (a.headers.authorization !== `Basic ${Buffer.from('hus:geheim').toString('base64')}`) return void w.writeHead(401).end();
			anfragen.push(new URL(a.url!, 'http://vm'));
			const p = [...Array.from({ length: 6 }, (_, i) => waesche((90 - i * 9) * 1440)).flat()];
			const stueck = (l: Messpunkt[]) => JSON.stringify({ metric: {}, values: l.map((x) => x[1]), timestamps: l.map((x) => x[0] * 1000) });
			w.end(`${stueck(p.slice(900))}\n${stueck(p.slice(0, 900))}\n`);
		});
		await new Promise<void>((f) => vm.listen(0, '127.0.0.1', f));
		env.vm = `http://hus:geheim@127.0.0.1:${(vm.address() as AddressInfo).port}`;
		const l = leitung(waesche(40));
		await einrichten(l, [maschine()]);
		await vorbilder_lesen(l, JETZT);
		rechnen(JETZT);
		expect(so()).toMatchObject({ an: true, fertig_um: JETZT + 50 * 60 });
		expect(anfragen[0].searchParams.get('match[]')).toBe('{__name__="W_value",entity_id="waschmaschine_leistung"}');
		await new Promise((f) => vm.close(f));
	});
	it('ist VictoriaMetrics nicht da, läuft alles weiter, und Hus fragt erst nach einer Viertelstunde wieder', async () => {
		env.vm = 'http://127.0.0.1:9';
		const l = leitung(waesche(40));
		await einrichten(l, [maschine()]);
		expect(await vorbilder_lesen(l, JETZT)).toBe(false);
		rechnen(JETZT);
		expect(so()).toMatchObject({ an: true, seit: JETZT - 2400 });
		env.vm = undefined;
		const gefragt: string[] = [];
		await vorbilder_lesen(leitung(TAGE, gefragt), JETZT + 600);
		expect(gefragt).toHaveLength(0);
		await vorbilder_lesen(leitung(TAGE, gefragt), JETZT + 900);
		expect(gefragt).toHaveLength(1);
	});
});

describe('Eine Spülmaschine, der beim Trocknen jemand die Tür öffnet', () => {
	/** 140 Minuten, `vor` Minuten vor jetzt angefangen, danach zieht sie 2,6 W. Beim Trocknen leuchtet die Anzeige noch zwanzig Minuten. Oder sie ist dunkel, bis nach `tuer` Minuten der Strom kurz ausschlägt. */
	const spuelen = (vor: number, tuer?: number): Messpunkt[] => {
		let t = JETZT - vor * 60;
		const p: Messpunkt[] = [[t - 600, 2.6]];
		for (const [min, watt] of [[3, 30], [6, 2100], [25, 35], [5, 2100], [40, 35], [15, 2100], [3, 9.7], ...(tuer ? [[tuer, 1.8], [1, 16], [41 - tuer, 6.3]] : [[20, 6.3], [22, 1.8]]), [1, 18], [60, 2.6]]) {
			for (let i = 0; i < (watt < 10 ? 1 : min * 4); i++) p.push([t + i * 15, watt < 10 ? watt : watt * (1 + ((i % 5) - 2) / 100)]);
			t += min * 60;
		}
		return p;
	};
	const spueler = () => maschine({ symbol: 'spuelmaschine' });
	const TAGE = Array.from({ length: 8 }, (_, i) => spuelen((8 - i) * 1440, i === 5 ? 30 : undefined)).flat();
	it('ist nicht fertig: Die Uhrzeit bleibt bis zum Abpumpen stehen, erst danach meldet sie sich', async () => {
		const gesagt = vi.spyOn(console, 'log');
		await einrichten(leitung([...TAGE, ...spuelen(100, 30)]), [spueler()]);
		await vorbilder_lesen(leitung(TAGE), JETZT);
		expect(gesagt).toHaveBeenLastCalledWith('Hus: Waschmaschine: 8 frühere Durchgänge als Vorbild.');
		const l = spuelen(100, 30).filter(([t]) => t > JETZT);
		const gesehen: string[] = [];
		for (let t = JETZT; t <= JETZT + 45 * 60; t += 60) {
			for (const [wann, watt] of l) if (wann > t - 60 && wann <= t) gemessen(STROM, z(String(watt), wann));
			rechnen(t);
			const { an, fertig_um } = so();
			const was = `${an ? 'läuft' : 'fertig'}${fertig_um ? ` bis ${(fertig_um - JETZT) / 60}` : ''}`;
			if (gesehen.at(-1)?.replace(/^\d+: /, '') !== was) gesehen.push(`${(t - JETZT) / 60}: ${was}`);
		}
		expect(gesehen).toEqual(['0: läuft bis 40', '43: fertig']);
		expect(so().fertig?.erkannt).toBe(JETZT + 43 * 60);
		expect(zu_ende(JETZT + 45 * 60)).toEqual([{ id: WM, ende: { von: JETZT - 6000, um: JETZT + 2400, gesehen: true } }]);
		expect(gesagt).toHaveBeenLastCalledWith('Hus: Waschmaschine fertig um 14:40 nach 140 min, zuletzt angesagt: 14:40.');
	});
	/** Spielt Minute für Minute, mit den Meldungen `l` der Steckdose. */
	const erleben = (l: Messpunkt[], von: number, ende: number) => { for (let t = von; t <= ende; t += 60) { for (const [wann, watt] of l) if (wann > t - 60 && wann <= t) gemessen(STROM, Number.isNaN(watt) ? z('unavailable', wann) : z(String(watt), wann)); rechnen(t); } };
	/** So viele Minuten vor jetzt angefangen, und so lange wäscht sie. Danach heizt sie 15 Minuten, trocknet 45 und pumpt ab. */
	const tag = (vor: number, waescht: number): Messpunkt[] => { let t = JETZT - vor * 60; const p: Messpunkt[] = [[t - 600, 2.6]]; for (const [min, watt] of [[3, 30], [6, 2100], [waescht, 35], [15, 2100], [45, 1.8], [1, 18], [60, 2.6]]) { for (let i = 0; i < (watt < 10 ? 1 : min * 4); i++) p.push([t + i * 15, watt < 10 ? watt : watt * (1 + ((i % 5) - 2) / 100)]); t += min * 60; } return p; };
	/** Minute für Minute, was Hus der Wand schickt, in Minuten ab jetzt. Ändert es sich, muss sie es erfahren. `noch_einmal`: Nach so vielen Sekunden rechnet es in derselben Minute wieder. */
	const zusehen = (l: Messpunkt[], lange: number, noch_einmal: number[] = []): string[] => {
		const gesehen: string[] = [];
		for (let t = JETZT; t <= JETZT + lange * 60; t += 60) {
			for (const [wann, watt] of l) if (wann > t - 60 && wann <= t) gemessen(STROM, z(String(watt), wann));
			const erfaehrt_es = [0, ...noch_einmal].flatMap((s) => rechnen(t + s)).length > 0;
			const { an, fertig_um: um, fertig_etwa: etwa } = so();
			const was = !an ? 'fertig' : um ? `bis ${(um - JETZT) / 60}` : etwa ? `bis ca. ${(etwa - JETZT) / 60}` : 'läuft';
			if (gesehen.at(-1)?.replace(/^\d+: /, '') === was) continue;
			gesehen.push(`${(t - JETZT) / 60}: ${was}`);
			expect(erfaehrt_es, was).toBe(true);
		}
		return gesehen;
	};
	/** Vor acht Tagen, vor sieben … so lange wusch sie. */
	const bisher = async (l: number[], heute: Messpunkt[]) => {
		const vorher = l.flatMap((w, i) => tag((l.length - i) * 1440, w));
		await einrichten(leitung([...vorher, ...heute]), [spueler()]);
		await vorbilder_lesen(leitung(vorher), JETZT);
	};
	it('weiß Hus die Uhrzeit noch nicht, steht so lange eine ungefähre da. Ändert sie sich, erfährt es die Wand', async () => {
		// Jeden Tag wäscht sie anders lang, heute 65 Minuten: fertig in 115.
		const heute = tag(20, 65);
		await bisher([40, 80, 50, 70, 45, 75, 60, 65], heute);
		expect(zusehen(heute, 80)).toEqual(['0: bis ca. 120', '48: bis 115']);
		expect(so()).not.toHaveProperty('fertig_etwa');
	});
	it('rechnet Hus in einer Minute mehrmals, zählt sie nur einmal: Sonst wären sich die früheren nach Sekunden schon fünf Minuten lang einig', async () => {
		// Das kommt vor: Nach jedem Neueinlesen rechnet es sofort, und dafür genügt in Home Assistant ein Sensor, der seinen Namen wechselt.
		const heute = tag(20, 65);
		await bisher([40, 80, 50, 70, 45, 75, 60, 65], heute);
		expect(zusehen(heute, 80, [4, 21, 26])).toEqual(['0: bis ca. 120', '48: bis 115']);
	});
	it('beim Start kommen die früheren erst nach dem ersten Rechnen dazu: Dieselbe Minute zählt dann mit ihnen noch einmal', async () => {
		const [vorher, heute, start] = [[40, 80, 50, 70, 45, 75, 60, 65].flatMap((w, i) => tag((8 - i) * 1440, w)), tag(20, 65), JETZT + 48 * 60];
		maschinen_einrichten([spueler()]);
		await maschinen_lesen(leitung([...vorher, ...heute]), start);
		rechnen(start);
		expect(so()).not.toHaveProperty('fertig_um');
		await vorbilder_lesen(leitung(vorher), start);
		rechnen(start + 1);
		expect(so()).toMatchObject({ an: true, fertig_um: JETZT + 115 * 60 });
	});
	it.each([
		// So lange lief noch keine: Am Ende weiß Hus nur, dass sie läuft.
		[100, ['69: bis 130', '82: bis ca. 130', '109: läuft', '153: fertig'], 'nichts'],
		[90, ['64: bis 125', '69: bis 130', '141: bis ca. 130', '143: fertig'], 'ca. 16:10']
	])('wäscht sie länger als sonst, %i Minuten, bekommt die Uhrzeit ein „ca.“. Auch das erfährt die Wand, und es steht im Log', async (waescht, zuletzt, angesagt) => {
		const gesagt = vi.spyOn(console, 'log');
		const heute = tag(20, waescht);
		await bisher(Array(8).fill(50), heute);
		expect(zusehen(heute, 160).slice(-4)).toEqual(zuletzt);
		expect(gesagt.mock.calls.at(-1)![0]).toMatch(new RegExp(`zuletzt angesagt: ${angesagt}\\.$`));
	});
	it('räumt jemand beim Trocknen um und startet gleich neu, steht nicht das Ende der alten Ladung da', async () => {
		// Die erste wäre in 115 Minuten fertig. Nach 99 beginnt die zweite, fertig nach weiteren 150. Dazwischen war die Maschine nie aus.
		const heute = [...tag(20, 65).filter(([t]) => t < JETZT + 99 * 60), ...tag(-99, 80).slice(1)];
		await bisher([30, 90, 40, 80, 50, 70, 60, 65], heute);
		expect(zusehen(heute, 99 + 160)).toEqual(['0: bis ca. 120', '59: bis 115', '103: läuft', '109: bis ca. 230', '179: bis 240', '185: bis 250', '252: fertig']);
	});
	it('trocknet sie länger als sonst, lernt Hus daraus, auch wenn es sie da schon für fertig hielt', async () => {
		const gesagt = vi.spyOn(console, 'log');
		const laenger = (vor: number) => { const l = spuelen(vor); const ende = JETZT - vor * 60 + 139 * 60; return l.map(([t, w]): Messpunkt => [t >= ende ? t + 1200 : t, w]); };
		const [heute, morgen] = [laenger(130), laenger(130 - 1440)];
		await einrichten(leitung([...TAGE, ...heute]), [spueler()]);
		await vorbilder_lesen(leitung(TAGE), JETZT);
		erleben(heute.filter(([t]) => t > JETZT), JETZT, JETZT + 40 * 60);
		expect(gesagt.mock.calls.slice(-2).flat()).toEqual(['Hus: Waschmaschine fertig um 14:10 nach 140 min, zuletzt angesagt: 14:10.', 'Hus: Waschmaschine fertig erst um 14:30, vermutet war 14:10.']);
		expect(zu_ende(JETZT + 40 * 60)).toEqual([{ id: WM, ende: { von: JETZT - 7800, um: JETZT + 1800, gesehen: true } }]);
		// Einer reicht noch nicht, vier weitere schon.
		for (const tag of [1, 2, 3, 4]) erleben(morgen.map(([t, w]) => [t + (tag - 1) * 86_400, w]), JETZT + tag * 86_400 - 8400, JETZT + tag * 86_400 + 2400);
		erleben(morgen.map(([t, w]) => [t + 4 * 86_400, w]), JETZT + 5 * 86_400 - 8400, JETZT + 5 * 86_400);
		expect(so()).toMatchObject({ an: true });
		expect([undefined, JETZT + 5 * 86_400 + 1800]).toContain(so().fertig_um);
	});
	it('startete Home Assistant neu, während sie still stand, steht beim nächsten Lauf trotzdem eine Uhrzeit da', async () => {
		// Der stille Wert kommt kurz vor dem gemeldeten Start wieder, danach meldet die Steckdose nichts, bis es losgeht.
		const vor_dem_start = JETZT - 9000;
		const l = [...spuelen(100, undefined).filter(([t]) => t >= JETZT - 6000), [vor_dem_start - 20, 2.6]].sort((x, y) => x[0] - y[0]) as Messpunkt[];
		maschinen_einrichten([spueler()]);
		await maschinen_lesen(leitung(l), JETZT, vor_dem_start);
		await vorbilder_lesen(leitung(TAGE), JETZT);
		rechnen(JETZT);
		expect(so()).toMatchObject({ an: true, seit: JETZT - 6000, fertig_um: JETZT + 2400 });
	});
});

describe('Eintragen', () => {
	const register: Register = { bereiche: [{ area_id: 'hwr', name: 'HWR' }], etagen: [], geraete: [], entities: [{ entity_id: WM, area_id: 'hwr' }] };
	const plan = (symbol: string) => bauplan(register, new Map([[WM, z('off')], [STROM, z('1.6')]]), { raeume: new Map(), geraete: new Map([[WM, { id: WM, sichtbar: true, name: null, symbol, raum: null, art: 'maschine', rang: null, angaben: { leistung: STROM } }]]) });
	it('bei Spülmaschine, Waschmaschine und Trockner hört Hus auf die Steckdose', () => {
		for (const s of ['spuelmaschine', 'waschmaschine', 'trockner']) expect([plan(s).geraete.get(WM)?.begleiter, zuhoeren(plan(s))]).toEqual([{ leistung: STROM }, expect.arrayContaining([STROM])]);
		expect(plan('backofen').geraete.get(WM)?.begleiter, 'ein Ofen heizt, so lange jemand kocht').toBeUndefined();
	});
	it('an einer Tür gibt es das nicht', async () => {
		await expect(einrichtung_laden(JSON.stringify({ geraete: { 'binary_sensor.tuer': { angaben: { leistung: STROM } } } }))).rejects.toThrow('gibt es nur bei Schaltern und bei „art“ maschine');
	});
});

describe('Im ganzen Haus', () => {
	const LEISTUNG = 'sensor.zweite_waschmaschine_leistung';
	const ENDE = 'sensor.zweite_waschmaschine_endzeit';
	let s: Spielhaus;
	gestellte_zeit();
	beforeAll(async () => {
		await leeren();
		s = await spielhaus({ zeit: 'tag', erlebt: true });
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await db.insert(geraet).values([
			{ id: WM, art: 'maschine', symbol: 'waschmaschine', angaben: { leistung: STROM } },
			{ id: LEISTUNG, art: 'maschine', symbol: 'waschmaschine', angaben: { leistung: LEISTUNG, fertig_um: ENDE } }
		]);
		const jetzt = Math.floor(Date.now() / 1000);
		// Home Assistant sagt seit zweieinhalb Stunden „läuft“, der Strom war nach neunzig Minuten weg.
		s.erlebt(WM, [[20 * 3600, 'off'], [150 * 60, 'on']]);
		s.erlebt(STROM, [[20 * 3600, '1.6'], ...waesche(150, jetzt).map(([t, w]): [number, string] => [jetzt - t, w.toFixed(1)])]);
		s.dazu(LEISTUNG, '110', { unit_of_measurement: 'W' }, 'hwr');
		s.dazu(ENDE, 'unknown', { device_class: 'timestamp' }, 'hwr');
		s.erlebt(LEISTUNG, waesche(40, jetzt).filter(([t]) => t <= jetzt).map(([t, w]) => [jetzt - t, String(w)]));
		await verbinden();
		await bis(() => haus().leitung === 'ja' && !haus().geraete[WM].an);
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
	});
	/** Vor so vielen Minuten, auf zehn genau: Gerechnet wird in ganzen Minuten. */
	const vor_min = (t: number) => Math.round((Date.now() / 1000 - t) / 600) * 10;

	it('steht da, was der Strom sagt, und seit wann', async () => {
		await maschinen_pruefen();
		expect(haus().geraete[WM]).toMatchObject({ an: false, weg: false });
		expect(vor_min(haus().geraete[WM].seit)).toBe(60);
	});
	it('„Was war?“ sagt dasselbe', async () => {
		const { vorgaenge } = await was_war(def_von(WM)!);
		expect(vorgaenge.map((v) => [v.titel, vor_min(v.am / 1000)])).toEqual([['hörte auf', 60], ['fing an', 150]]);
	});
	it('und der Rückblick auch', async () => {
		const jetzt = Math.floor(Date.now() / 1000);
		const film = await rueckblick(tag_schluessel(new Date()), jetzt);
		expect(stand_um(film.geraete[WM], jetzt)).toMatchObject({ an: false });
		if (film.von < jetzt - 100 * 60) expect(stand_um(film.geraete[WM], jetzt - 100 * 60)).toMatchObject({ an: true });
	});
	it('eine Maschine am Leistungssensor zeigt ihre eigene Endzeit', async () => {
		const da = () => haus().geraete[LEISTUNG];
		await neu_einlesen();
		await maschinen_pruefen();
		expect(da()).toMatchObject({ an: true });
		const gemeldet = Math.floor(Date.now() / 1000) + 1210;
		const erwartet = Math.round(gemeldet / 300) * 300;
		s.setzen(ENDE, new Date(gemeldet * 1000).toISOString());
		await bis(() => da().fertig_um === erwartet, 1500);
		expect(da()).toMatchObject({ an: true, fertig_um: erwartet });
	});
});
