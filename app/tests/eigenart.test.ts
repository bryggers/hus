/** Andere Maschinen, andere Steckdosen: Was an ihnen anders ist, liest Hus aus ihrem Verlauf (lib/eigenart.ts). Danach stimmen Ende, Uhrzeit und Mitteilung auch dort. */
import { describe, expect, it } from 'vitest';
import { anzeige, durchgaenge, minuten, stand, vorbild, zu_melden, type Anzeige, type Messpunkt, type Sorte } from '#lib/durchgang';
import { eigenart, etwa_dasselbe, vertraut, type Spanne } from '#lib/eigenart';

type Abschnitt = [minuten: number, watt: number];
type Dose = { /** Darunter meldet sie null. */ null_unter?: number; /** Sie kennt nur ganze Watt. */ ganze?: true };
const MORGENS = Date.parse('2027-03-01T08:00:00+01:00') / 1000;
const lang = (l: Abschnitt[]) => l.reduce((s, [m]) => s + m, 0);
/** Über 10 W schwankt der Wert und kommt alle Viertelminute, darunter steht er. */
function messen(l: Abschnitt[], ab: number, { null_unter = 0, ganze }: Dose = {}): Messpunkt[] {
	const p: Messpunkt[] = [];
	let t = ab;
	for (const [min, watt] of l) {
		const w = watt < null_unter ? 0 : ganze ? Math.round(watt) : watt;
		if (w < 10) p.push([t, w]);
		else for (let i = 0; i < min * 4; i++) p.push([t + i * 15, w * (1 + (((i * 7) % 5) - 2) / 100)]);
		t += min * 60;
	}
	return p;
}
/** An `tage` Tagen je ein Durchgang, danach zieht sie `danach` Watt bis zum nächsten Morgen. */
const tage = (programm: Abschnitt[], danach: number, n: number, dose: Dose = {}): Messpunkt[] =>
	Array.from({ length: n }, (_, d) => messen([[30, danach], ...programm.map(([m, w], i): Abschnitt => [m, w * (1 + ((d * (i + 3)) % 5) / 100)]), [24 * 60 - 30 - lang(programm), danach]], MORGENS + d * 86_400, dose)).flat();
/** Was Hus aus `n` Tagen lernt, und wie es ihm am Tag danach ergeht: wann nach dem Start es sich meldet und ab wann eine Uhrzeit dasteht. */
function erleben(sorte: Sorte, programm: Abschnitt[], danach: number, dose: Dose = {}, n = 9) {
	const heute = MORGENS + n * 86_400;
	const frueher = tage(programm, danach, n, dose);
	const eigen = eigenart(frueher, heute, sorte);
	const m = minuten(frueher, MORGENS, heute, sorte, eigen);
	const vorbilder = durchgaenge(m, sorte, durchgaenge(m, sorte, [], eigen).map(vorbild), eigen).map(vorbild);
	const p = [...frueher.slice(-1), ...messen([[30, danach], ...programm, [600, danach]], heute, dose)];
	const gemeldet: number[] = [];
	let [a, zuletzt, uhrzeit]: [Anzeige | null, number, number | null] = [null, 0, null];
	for (let min = 1; min < lang(programm) + 300; min++) {
		const jetzt = heute + (30 + min) * 60;
		const s = stand(minuten(p.filter(([t]) => t <= jetzt), heute, jetzt, sorte, eigen), sorte, vorbilder, eigen);
		a = anzeige(a, s);
		if (a.bis || a.etwa) uhrzeit ??= min;
		if (!s.laeuft && s.ende && zu_melden(s.ende, jetzt) && s.ende.von >= zuletzt) [zuletzt] = [s.ende.um, gemeldet.push(min)];
	}
	return { eigen, vorbilder: vorbilder.length, gemeldet, uhrzeit };
}

const SPUELEN: Abschnitt[] = [[3, 30], [12, 2100], [40, 45], [18, 2100], [30, 45], [15, 2100], [3, 12]];
const TROCKNEN: Abschnitt[] = [[42, 1.8], [1, 18]];
const WASCHEN: Abschnitt[] = [[4, 90], [16, 1900], [45, 110], [12, 60], [8, 400]];
/** Dasselbe Waschprogramm, das nach 32 Minuten stillsteht. */
const einweichen = (pause: Abschnitt): Abschnitt[] => [[4, 90], [16, 1900], [12, 110], pause, [28, 110], [12, 60], [8, 400]];
const bald = (ende: number) => [expect.toSatisfy((m: number) => m >= ende && m <= ende + 5, `kurz nach Minute ${ende}`)];

describe('Passt die Regel, ändert sich nichts', () => {
	it.each<[string, Sorte, Abschnitt[], number]>([
		['eine Spülmaschine, die abpumpt', 'spuelmaschine', [...SPUELEN, ...TROCKNEN], 0.8],
		['eine Waschmaschine', 'waschmaschine', WASCHEN, 1.6],
		['ein Trockner, der auflockert', 'trockner', [[80, 650], [10, 140], ...Array.from({ length: 5 }, (): Abschnitt[] => [[5, 4], [1, 90]]).flat()], 3.9]
	])('%s', (_, sorte, programm, danach) => {
		const r = erleben(sorte, programm, danach);
		expect(r).toMatchObject({ eigen: {}, vorbilder: 9 });
		expect(r.gemeldet).toHaveLength(1);
	});
	it('auch nicht, wenn die Steckdose ein paarmal stehen bleibt: Das sieht jedes Mal anders aus', () => {
		const p = tage(WASCHEN, 1.6, 20);
		for (const [tag, watt] of [[2, 4.8], [3, 16], [9, 4.1]]) {
			const ab = MORGENS + tag * 86_400 + (31 + lang(WASCHEN)) * 60;
			p.splice(0, p.length, ...p.filter(([t]) => t < ab || t > ab + 12 * 3600), [ab, watt]);
			p.sort((a, b) => a[0] - b[0]);
		}
		expect(eigenart(p, MORGENS + 20 * 86_400, 'waschmaschine')).toEqual({});
	});
	it('und nicht, wenn jemand zügig nachlegt: mal nach vier Minuten, mal nach zehn', () => {
		const waschen = (tag: number, luecken: number[]) => luecken.reduce<number[]>((l, n) => [...l, l.at(-1)! + (lang(WASCHEN) + n) * 60], [MORGENS + tag * 86_400]).flatMap((ab) => messen([...WASCHEN, [1, 1.6]], ab));
		const nach = (...l: number[][]) => eigenart([[MORGENS - 3600, 1.6], ...l.flatMap((luecken, tag) => waschen(tag, luecken))], MORGENS + l.length * 86_400, 'waschmaschine');
		expect(nach([6, 7], [9], [7, 6, 8])).toEqual({});
		// Auch wenn von zehn vier genau gleich waren.
		expect(nach([6, 9], [7, 6], [6, 11], [10, 6], [8, 5])).toEqual({});
	});
	it('auch nicht, wenn sie zum Schluss eine Viertelstunde lang mal mehr und mal weniger zieht: Das ist keine Anzeige', () => {
		const sanft = Array.from({ length: 15 }, (_, i): Abschnitt => [1, i % 2 ? 5 : 9]);
		expect(eigenart(tage([...WASCHEN, ...sanft], 1.6, 9), MORGENS + 9 * 86_400, 'waschmaschine')).toEqual({});
	});
	it('und nicht, wenn jemand die Spülmaschine nach dem Ende irgendwann aufmacht: Das Abpumpen kommt jedes Mal nach gleich vielen Minuten', () => {
		const auf = [12, 47, 71, 23, 90, 35, 58, 80, 15, 64];
		const p = auf.flatMap((min, d) => messen([[30, 0.8], ...SPUELEN, ...TROCKNEN, [min, 0.8], [2, 14], [1, 0.8]], MORGENS + d * 86_400));
		expect(eigenart(p, MORGENS + 10 * 86_400, 'spuelmaschine')).toEqual({});
		// Kommt nach dem Trocknen noch einmal etwas Längeres, ist sie auch keine, die nie abpumpt.
		expect(eigenart(tage([...SPUELEN, [42, 1.8], [8, 30]], 2.5, 9), MORGENS + 9 * 86_400, 'spuelmaschine')).toEqual({});
	});
	it('ohne Verlauf weiß es nichts', () => expect(eigenart([], MORGENS, 'waschmaschine')).toEqual({}));
});

describe('Passt sie nicht, lernt Hus dazu', () => {
	it('eine Anzeige, die nach dem Programm an bleibt: Sie arbeitet nicht mehr', () => {
		const spuel = erleben('spuelmaschine', [...SPUELEN, ...TROCKNEN], 12);
		expect(spuel).toMatchObject({ eigen: { ab: 16 }, vorbilder: 9, gemeldet: bald(164) });
		expect(spuel.uhrzeit).toBeLessThan(30);
		expect(erleben('waschmaschine', WASCHEN, 4.5)).toMatchObject({ eigen: { ab: 7 }, vorbilder: 9, gemeldet: bald(85) });
	});
	it('auch wenn sie jemand nach zwei Stunden ausschaltet', () => {
		expect(erleben('waschmaschine', [...WASCHEN, [120, 4.5]], 0.3)).toMatchObject({ eigen: { ab: 7 }, vorbilder: 9, gemeldet: bald(85) });
	});
	it('ein Ende unter einem halben Watt ist bei einer, die sich selbst ausschaltet, keins von Hand', () => {
		const spuel = erleben('spuelmaschine', [...SPUELEN, ...TROCKNEN], 0.2);
		expect(spuel).toMatchObject({ eigen: { geht_aus: true }, vorbilder: 9, gemeldet: bald(164) });
		expect(spuel.uhrzeit).toBeLessThan(30);
		const wasch = erleben('waschmaschine', WASCHEN, 0.2);
		expect(wasch).toMatchObject({ eigen: { geht_aus: true }, vorbilder: 9, gemeldet: bald(85) });
		expect(wasch.uhrzeit).toBeLessThan(40);
	});
	it('wer sie dann mittendrin ausschaltet, macht daraus kein Vorbild', () => {
		const p = [...tage(WASCHEN, 0.2, 5), ...messen([[30, 0.2], [4, 90], [16, 1900], [900, 0.2]], MORGENS + 5 * 86_400, {})];
		const bis = MORGENS + 6 * 86_400;
		const eigen = eigenart(p, bis, 'waschmaschine');
		expect([eigen, durchgaenge(minuten(p, MORGENS, bis, 'waschmaschine', eigen), 'waschmaschine', [], eigen).map((d) => d.dauer)]).toEqual([{ geht_aus: true }, Array(5).fill(85)]);
	});
	it('ein kurzes Programm ist kein Abbruch: Es dauert jedes Mal gleich lang', () => {
		const [lang_, kurz, abbruch]: Abschnitt[][] = [[[14, 35], [12, 1950], [110, 70], [25, 40], [14, 380]], [[3, 80], [8, 1900], [23, 95], [10, 50], [10, 350]], [[14, 35], [12, 1950], [9, 70]]];
		const dauer = (...l: Abschnitt[][]) => durchgaenge(minuten(l.flatMap((p, d) => messen([[30, 0.2], ...p, [1, 0.2]], MORGENS + d * 86_400)), MORGENS, MORGENS + l.length * 86_400, 'waschmaschine', { geht_aus: true }), 'waschmaschine', [], { geht_aus: true }).map((d) => d.dauer);
		expect(dauer(lang_, kurz, lang_, abbruch, lang_, kurz, lang_, lang_, kurz)).toEqual([175, 54, 175, 175, 54, 175, 175, 54]);
		expect(dauer(lang_, kurz, lang_, abbruch, lang_, lang_), 'was erst einmal vorkam, weiß niemand').toEqual([175, 175, 175, 175]);
	});
	it('auch nicht dort, wo sie sonst einweicht: Da wartet Hus nur länger', () => {
		const p = [...tage(einweichen([5, 2.4]), 1.6, 4), ...messen([[30, 1.6], [4, 90], [16, 1900], [900, 0.2]], MORGENS + 4 * 86_400)];
		const [bis, eigen] = [MORGENS + 5 * 86_400, eigenart(p, MORGENS + 5 * 86_400, 'waschmaschine')];
		expect([eigen, durchgaenge(minuten(p, MORGENS, bis, 'waschmaschine', eigen), 'waschmaschine', [], eigen).map((d) => d.dauer)]).toEqual([{ pause: { bis: 42, still: 7 } }, Array(4).fill(85)]);
	});
	it('schaltet dagegen meistens jemand von Hand aus, bleibt es ein Abbruch', () => {
		const p = [...tage(WASCHEN, 1.6, 4), ...messen([[30, 1.6], [4, 90], [16, 1900], [900, 0.2]], MORGENS + 4 * 86_400, {})];
		expect(eigenart(p, MORGENS + 5 * 86_400, 'waschmaschine')).toEqual({});
	});
	it('zeigt sie nur eine Viertelstunde lang etwas an und geht dann aus, ist das auch keine Arbeit und kein Aussetzer der Steckdose', () => {
		const r = erleben('waschmaschine', [...WASCHEN, [15, 4.5]], 0.2);
		expect(r).toMatchObject({ eigen: { ab: 7 }, vorbilder: 9, gemeldet: bald(85) });
		expect(r.uhrzeit).toBeLessThan(40);
	});
	it.each<[string, number, Dose]>([['', 2.4, {}], [' bei weniger als in Bereitschaft', 0.8, {}], [' und die Steckdose meldet dabei null', 2.4, { null_unter: 5 }]])('weicht sie fünf Minuten lang ein%s, gehört das dazu, und am Schluss ist sie trotzdem gleich fertig', (_, watt, dose) => {
		expect(erleben('waschmaschine', einweichen([5, watt]), 1.6, dose)).toMatchObject({ eigen: { pause: { bis: 42, still: 7 } }, vorbilder: 9, gemeldet: bald(85) });
	});
	it('auch zweimal im selben Programm und verschieden lang', () => {
		expect(erleben('waschmaschine', [[4, 90], [16, 1900], [10, 110], [4, 2.4], [18, 110], [6, 2.4], [19, 110], [8, 400]], 1.6)).toMatchObject({ eigen: { pause: { bis: 62, still: 8 } }, vorbilder: 9, gemeldet: bald(85) });
	});
	it('steht nur die Trommel zwei Minuten lang still, heißt fast kein Strom nicht, dass sie fertig ist', () => {
		const zwei: Abschnitt[] = [[4, 90], [16, 1900], [12, 110], [2, 1], [28, 110], [2, 1], [12, 60], [8, 400]];
		for (const dose of [{ null_unter: 5 }, { ganze: true as const }]) expect(erleben('waschmaschine', zwei, 1.6, dose), JSON.stringify(dose)).toMatchObject({ eigen: { leise: true }, vorbilder: 9, gemeldet: bald(84) });
	});
	it('trocknet die Spülmaschine mit null oder fast keinem Strom und pumpt danach ab, ist sie erst dann fertig', () => {
		for (const [watt, dose] of [[1.8, { null_unter: 5 }], [0.8, {}]] as const) expect(erleben('spuelmaschine', [...SPUELEN, [42, watt], [1, 18]], 0.8, dose), `${watt} W`).toMatchObject({ eigen: { leise: true, pumpt: { von: 25, bis: 47 } }, vorbilder: 9, gemeldet: bald(164) });
	});
	it('auch wenn ein kurzes Programm schon nach zwanzig Minuten abpumpt', () => {
		const [kurz, eco]: Abschnitt[][] = [[[3, 30], [10, 2100], [20, 45], [8, 2100], [3, 12], [20, 0.8], [1, 18]], [...SPUELEN, [84, 0.8], [1, 18]]];
		const p = Array.from({ length: 8 }, (_, d) => messen([[30, 0.8], ...(d % 2 ? eco : kurz), [1, 0.8]], MORGENS + d * 86_400)).flat();
		const bis = MORGENS + 8 * 86_400;
		const eigen = eigenart(p, bis, 'spuelmaschine');
		expect([eigen, durchgaenge(minuten(p, MORGENS, bis, 'spuelmaschine', eigen), 'spuelmaschine', [], eigen).map((d) => d.dauer)]).toEqual([{ leise: true, pumpt: { von: 18, bis: 89 } }, Array.from({ length: 8 }, (_, d) => (d % 2 ? 206 : 65))]);
	});
	it('zeigt sie nach dem Abpumpen noch eine Weile etwas an, war das Abpumpen trotzdem der Schluss', () => {
		expect(erleben('spuelmaschine', [...SPUELEN, ...TROCKNEN, [20, 12]], 0.2)).toMatchObject({ eigen: { ab: 17 }, vorbilder: 9, gemeldet: bald(164) });
		// Beim ersten Hinsehen sah es aus, als pumpe sie nie ab. Weiß Hus es besser, gilt das nicht weiter, auch wenn es erst drei Durchgänge kennt.
		expect(eigenart(tage([...SPUELEN, ...TROCKNEN, [20, 12]], 0.2, 3), MORGENS + 3 * 86_400, 'spuelmaschine', { pumpt_nicht: true })).toEqual({ ab: 17 });
	});
	it('eine Spülmaschine, die nicht abpumpt, ist eine halbe Stunde nach der letzten Arbeit fertig und nicht erst nach hundert Minuten', () => {
		expect(erleben('spuelmaschine', [...SPUELEN, [20, 2.6]], 2.5)).toMatchObject({ eigen: { pumpt_nicht: true }, vorbilder: 9, gemeldet: bald(121 + 30) });
	});
	it('an 120 Volt heizt sie mit 780 Watt', () => {
		const us = SPUELEN.map(([m, w]): Abschnitt => (w === 2100 ? [m + 13, 780] : [m, w]));
		const r = erleben('spuelmaschine', [...us, ...TROCKNEN], 0.8);
		expect(r).toMatchObject({ eigen: { heizt: expect.toSatisfy((w: number) => w > 400 && w < 600) }, vorbilder: 9, gemeldet: bald(lang(us) + 43) });
	});
	it('drei Durchgänge genügen dafür, zwei nicht', () => {
		expect([2, 3].map((n) => eigenart(tage(WASCHEN, 0.2, n), MORGENS + n * 86_400, 'waschmaschine'))).toEqual([{}, { geht_aus: true }]);
	});
});

/** Je Tag eins dieser Programme, danach 1,6 W. */
const gelernt = (programme: Abschnitt[][], kennt = {}) => eigenart([[MORGENS - 3600, 1.6], ...programme.flatMap((p, d) => messen([...p, [1, 1.6]], MORGENS + d * 86_400))], MORGENS + programme.length * 86_400, 'waschmaschine', kennt);

describe('Pause oder nächste Ladung', () => {
	const [MIT, OHNE] = [einweichen([5, 2.4]), [[3, 80], [8, 1900], [23, 95], [10, 50], [10, 350]] as Abschnitt[]];
	it('auch wenn sie nur in jeder dritten Wäsche einweicht, genügen drei', () => {
		expect(gelernt([MIT, OHNE, WASCHEN, MIT, OHNE, WASCHEN])).toEqual({});
		expect(gelernt([MIT, OHNE, WASCHEN, MIT, OHNE, WASCHEN, MIT])).toEqual({ pause: { bis: 42, still: 7 } });
	});
	it('ist ein anderes Programm zufällig genau dort zu Ende, braucht es viermal, und es muss auf die Sekunde stimmen', () => {
		const spaet: Abschnitt[] = [[4, 90], [16, 1900], [33, 110], [5, 2.4], [20, 60], [8, 400]];
		expect([5, 7].map((n) => gelernt(Array.from({ length: n }, (_, i) => (i % 2 ? OHNE : spaet))))).toEqual([{}, { pause: { bis: 63, still: 7 } }]);
		// Eine halbe Minute mehr oder weniger, und sie hört dort auch auf: Dann hat eher jemand nachgelegt.
		const ungefaehr = (min: number) => spaet.with(3, [min, 2.4]);
		expect(gelernt([ungefaehr(5), OHNE, ungefaehr(5.5), OHNE, ungefaehr(4.5), OHNE, ungefaehr(5), OHNE, ungefaehr(5.5)])).toEqual({});
	});
	it('auch wenn der Rest so lang ist wie der Anfang und oft gleich die nächste Ladung folgt', () => {
		const rest: Abschnitt[] = [[4, 90], [16, 1900], [12, 110], [5, 2.4], [14, 110], [12, 60], [7, 400]];
		const waschtag = (...luecken: number[]): Abschnitt[] => luecken.reduce<Abschnitt[]>((l, n) => [...l, [n, 1.6], ...rest], rest);
		expect(gelernt([waschtag(7), waschtag(), waschtag(9, 6.4)])).toEqual({ pause: { bis: 42, still: 7 } });
	});
	it('dreimal zufällig genau gleich schnell nachgelegt ist keine Pause, wenn sie dort sonst meistens fertig ist', () => {
		const zwei: Abschnitt[] = [...WASCHEN, [5, 1.6], ...WASCHEN];
		expect(gelernt([zwei, ...Array(5).fill(WASCHEN), zwei, ...Array(5).fill(WASCHEN), zwei])).toEqual({});
	});
	it('dauert sie mal eine halbe Minute länger, braucht es fünf', () => {
		const l = [5, 5.5, 4.5, 5.5, 4.5].map((min) => einweichen([min, 2.4]));
		expect([4, 5].map((n) => gelernt(l.slice(0, n)))).toEqual([{}, { pause: { bis: 42, still: 8 } }]);
	});
});

describe('Kennt Hus sie gut genug, um gleich Bescheid zu sagen?', () => {
	/** Ladungen dieser Länge, dazwischen so viele Minuten. */
	const l = (...x: [lang: number, danach: number][]): Spanne[] => x.reduce<[Spanne[], number]>(([l, t], [n, danach]) => [[...l, { von: t, bis: t + n }], t + n + danach], [[], 0])[0];
	it('nach fünf Ladungen, auch wenn jemand sie an zwei Waschtagen nacheinander wusch', () => {
		expect([4, 5].map((n) => vertraut(l(...Array.from({ length: n }, (): [number, number] => [85, 2000]))))).toEqual([false, true]);
		expect(vertraut(l([85, 6], [85, 7], [85, 4000], [85, 9], [85, 0]))).toBe(true);
	});
	it('nicht, solange es an einer Stelle immer gleich weitergeht, an der sie sonst nie aufhört', () => {
		expect(vertraut(l([32, 5], [48, 2000], [54, 2000], [54, 2000], [32, 5], [48, 2000], [54, 2000], [54, 2000], [32, 0]))).toBe(false);
		// Kam das erst einmal vor, zählt der eine nicht mit.
		expect([5, 6].map((n) => vertraut(l([120, 5], ...Array.from({ length: n }, (): [number, number] => [54, 2000]))))).toEqual([true, true]);
		expect(vertraut(l([120, 5], [54, 2000], [54, 2000], [54, 2000], [54, 0]))).toBe(false);
	});
	it('hört ein anderes Programm dort auf, nur noch, wenn es auf die Sekunde stimmt', () => {
		const im_wechsel = (...stille: number[]) => l(...stille.flatMap((n): [number, number][] => [[53, n], [27, 2000], [54, 2000]]));
		expect([im_wechsel(5, 5, 5), im_wechsel(5, 6, 7)].map(vertraut)).toEqual([false, true]);
	});
});

describe('Was Hus weiß, muss nicht für immer stimmen', () => {
	it('zeigt der Verlauf fünf andere Durchgänge, gilt, was er sagt. Bei weniger bleibt es', () => {
		expect([4, 5].map((n) => gelernt(Array(n).fill(WASCHEN), { geht_aus: true }))).toEqual([{ geht_aus: true }, {}]);
	});
	it('eine Pause bleibt, solange nichts gegen sie spricht: Das Programm lief vielleicht nur gerade nicht', () => {
		const kennt = { pause: { bis: 42, still: 7 } };
		expect(gelernt(Array(8).fill(WASCHEN), kennt)).toEqual(kennt);
		// Dreimal ging es dort weiter, und jedes Mal nach anders vielen Minuten: Da hat jemand nachgelegt.
		const kurz: Abschnitt[] = [[4, 90], [16, 1900], [12, 110]];
		expect(gelernt([4, 9, 6.5].map((min) => [...kurz, [min, 1.6], ...WASCHEN]), kennt)).toEqual({});
	});
	it('nur die jüngsten dreißig zählen: Zieht eine neue Maschine ein, gilt bald sie', () => {
		const neue = (n: number) => [...tage(WASCHEN, 1.6, 40), ...tage(WASCHEN, 0.2, n).map(([t, w]): Messpunkt => [t + 40 * 86_400, w])];
		expect([19, 20].map((n) => eigenart(neue(n), MORGENS + (40 + n) * 86_400, 'waschmaschine'))).toEqual([{}, { geht_aus: true }]);
	});
	it('auf ein Watt oder eine Minute kommt es nicht an: Sonst fingen die Vorbilder nach jedem Nachlesen von vorn an', () => {
		const da = { ab: 7, pause: { bis: 42, still: 7 } };
		expect([{ ab: 6, pause: { bis: 45, still: 8 } }, { ab: 7 }, { ...da, leise: true as const }, { ab: 12, pause: da.pause }, { ab: 7, pause: { bis: 62, still: 7 } }].map((x) => etwa_dasselbe(da, x))).toEqual([true, false, false, false, false]);
	});
});

it('Kennt Hus sie erst kurz, wartet die Mitteilung zehn Minuten: Solange kann es noch eine Pause sein', () => {
	const ende = { von: MORGENS, um: MORGENS + 5400, gesehen: true };
	expect([3, 9, 10, 59, 60].map((min) => zu_melden(ende, ende.um + min * 60, 600))).toEqual([false, false, true, true, false]);
	expect([3, 9].map((min) => zu_melden(ende, ende.um + min * 60))).toEqual([true, true]);
});
