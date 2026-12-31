/** Spülmaschine, Waschmaschine und Trockner: Aus dem Strom an der Steckdose liest Hus, ob sie laufen und bis wann. */
import { describe, expect, it } from 'vitest';
import { an_und_aus, anzeige, durchgaenge, laeufe, minuten, nach_luecke, schaetzen_gedehnt, stand, vorbild, zu_melden, type Anzeige, type Ende, type Messpunkt, type Sorte, type Stand } from '#lib/durchgang';

const START = Date.parse('2026-12-26T09:00:00+01:00') / 1000;
/** Aus Abschnitten „so viele Minuten so viel Watt“ die Meldungen einer Steckdose: Arbeitet die Maschine, schwankt der Wert alle paar Sekunden. Steht er, meldet sie nichts. */
type Abschnitt = [min: number, watt: number];
function strom(l: Abschnitt[], ab = START, wackeln = 7): Messpunkt[] {
	const p: Messpunkt[] = [];
	let t = ab;
	for (const [min, watt] of l) {
		if (watt < 10) p.push([t, watt]);
		else for (let i = 0; i < min * 4; i++) p.push([t + i * 15, watt * (1 + (((i * wackeln) % 5) - 2) / 100)]);
		t += min * 60;
	}
	return p;
}
const lang = (l: Abschnitt[]) => l.reduce((s, [m]) => s + m, 0);
const alle = (sorte: Sorte, l: Abschnitt[]) => laeufe(minuten(strom(l), START, START + lang(l) * 60, sorte), sorte).map((x) => [x.von, x.bis, x.fertig, x.ganz]);

const DANACH: Abschnitt = [60, 1.6];
const WAESCHE: Abschnitt[] = [[4, 90], [16, 1900], [45, 110], [12, 60], [8, 400]]; // 85 min
const KOCHWAESCHE: Abschnitt[] = [[4, 90], [35, 1900], [90, 110], [50, 60], [15, 400]]; // 194 min
const SPUELEN: Abschnitt[] = [[3, 30], [6, 2100], [25, 35], [5, 2100], [40, 35], [15, 2100], [3, 9.7], [42, 1.8], [1, 18]]; // 140 min
const ECO: Abschnitt[] = [[12, 30], [8, 2150], [100, 35], [15, 2100], [55, 4.9], [28, 1.8], [1, 18]]; // 219 min
const TROCKNEN: Abschnitt[] = [[2, 110], [80, 650], [10, 140]];

describe('Je Minute', () => {
	it('das Mittel über die Zeit, nicht über die Meldungen', () => {
		const m = minuten([[START, 100], [START + 45, 500], [START + 50, 500], [START + 60, 1.6]], START, START + 180, 'waschmaschine');
		expect(m.mittel).toEqual([200, 1.6, 1.6]);
		expect(m.spitze).toEqual([500, 1.6, 1.6]);
	});
	it('die letzte Minute zählt erst, wenn sie um ist', () => {
		expect(minuten([[START, 100]], START + 20, START + 119, 'waschmaschine').mittel).toHaveLength(1);
	});
	it('steht ein hoher Wert zehn Minuten still, ist die Meldung danach verloren gegangen', () => {
		const verloren = [...strom([[20, 400]]), [START + 20 * 60, 248]] as Messpunkt[];
		expect(laeufe(minuten(verloren, START, START + 38 * 60, 'waschmaschine'), 'waschmaschine')).toMatchObject([{ fertig: false }]);
		expect(laeufe(minuten(verloren, START, START + 9 * 3600, 'waschmaschine'), 'waschmaschine'), 'und taugt nicht als Vorbild').toMatchObject([{ von: 0, bis: 21, fertig: true, ganz: false }]);
		expect(minuten([[START, 4.9]], START, START + 3600, 'spuelmaschine').mittel.at(-1), 'in Bereitschaft darf er stehen').toBeCloseTo(4.9);
	});
});

describe('Wann sie fertig ist', () => {
	it('die Waschmaschine drei Minuten nach der letzten Arbeit, auch wenn sie noch 1,6 W zieht', () => {
		expect(alle('waschmaschine', [...WAESCHE, [2, 1.6]])).toEqual([[0, 87, false, false]]);
		expect(alle('waschmaschine', [...WAESCHE, [4, 1.6]])).toEqual([[0, 85, true, true]]);
	});
	it('räumt jemand gleich nach, ist es die nächste Ladung', () => {
		expect(alle('waschmaschine', [...WAESCHE, [5, 1.6], ...WAESCHE, DANACH])).toEqual([[0, 85, true, true], [90, 175, true, true]]);
	});
	it('der Trockner nach dem Abkühlen, nicht erst nach dem Auflockern', () => {
		const lockern: Abschnitt[] = Array.from({ length: 6 }, (): Abschnitt[] => [[1, 30], [4, 9]]).flat();
		expect(alle('trockner', [...TROCKNEN, ...lockern, [30, 3.9]])).toEqual([[0, 92, true, true]]);
	});
	it('die Spülmaschine erst nach dem Trocknen, auch wenn sie dabei fast nichts zieht', () => {
		expect(alle('spuelmaschine', SPUELEN.slice(0, -1))).toEqual([[0, 139, false, false]]);
		expect(alle('spuelmaschine', [...SPUELEN, [60, 4.6]])).toEqual([[0, 140, true, true]]);
		expect(alle('spuelmaschine', [...ECO, [60, 4.6]])).toEqual([[0, 219, true, true]]);
	});
	it('pumpt sie zum Schluss zu schwach, verrät es die Bereitschaft: So wenig zieht sie im Programm nie', () => {
		expect(alle('spuelmaschine', [...SPUELEN.slice(0, -1), [1, 9.2], [30, 0.9]])).toEqual([[0, 140, true, true]]);
	});
	it('schaltet sie jemand vorher aus, ist sie fertig, aber kein Vorbild', () => {
		const l: Abschnitt[] = [...SPUELEN.slice(0, 7), [20, 1.8], [30, 0]];
		expect(alle('spuelmaschine', l)).toEqual([[0, 117, true, false]]);
		const mit_anlauf = strom([[10, 1.8], ...l], START - 600);
		expect(durchgaenge(minuten(mit_anlauf, START - 600, START + lang(l) * 60, 'spuelmaschine'), 'spuelmaschine')).toEqual([]);
	});
	it('was schon lief, als die Werte anfingen, hat keinen Anfang und ist kein Vorbild', () => {
		const p = strom([...WAESCHE, [10, 1.6], ...WAESCHE, DANACH]);
		expect(durchgaenge(minuten(p, START + 1200, START + 240 * 60, 'waschmaschine'), 'waschmaschine').map((d) => d.dauer)).toEqual([85]);
		expect(durchgaenge(minuten(p, START - 1200, START + 240 * 60, 'waschmaschine'), 'waschmaschine').map((d) => d.dauer), 'auch wenn davor gar nichts kam').toEqual([85]);
	});
	it('fängt gleich danach die nächste an, sind es zwei', () => {
		expect(alle('spuelmaschine', [...SPUELEN, [10, 4.6], ...ECO, DANACH])).toEqual([[0, 140, true, true], [150, 369, true, true]]);
		expect(alle('spuelmaschine', [...SPUELEN.slice(0, 7), [40, 1.8], ...ECO, DANACH]), 'auch ohne Abpumpen dazwischen').toEqual([[0, 94, true, false], [137, 356, true, true]]);
	});
	it('nur eingeschaltet und nachgesehen ist kein Durchgang', () => {
		expect(alle('waschmaschine', [[2, 6], [40, 1.6]])).toEqual([]);
		expect(alle('spuelmaschine', [[25, 30], [120, 1.8]]), 'ohne zu heizen').toEqual([]);
	});
	it('auch im Rückblick, wie aus dem Verlauf eines Schalters', () => {
		const p = strom([[10, 1.6], ...WAESCHE, [5, 1.6], ...WAESCHE.slice(0, 3)]);
		const um = (min: number) => START + min * 60;
		expect(an_und_aus(p, 'waschmaschine', START, um(165))).toEqual([{ s: 'off', lu: START }, { s: 'on', lu: um(10) }, { s: 'off', lu: um(95) }, { s: 'on', lu: um(100) }]);
		expect(an_und_aus(strom(WAESCHE), 'waschmaschine', START, um(40)), 'lief sie da schon').toEqual([{ s: 'on', lu: START }]);
	});
});

/** Frühere Durchgänge, jeden Tag einer, der letzte vor `vor` Tagen. */
const frueher = (sorte: Sorte, l: Abschnitt[][], vor = 1) =>
	l.flatMap((x, i) => {
		const ab = START - (vor + l.length - i) * 86_400;
		return durchgaenge(minuten(strom([[10, 1.6], ...x, DANACH], ab - 600, i + 3), ab - 600, ab + (lang(x) + 60) * 60, sorte), sorte).map(vorbild);
	});
const nach = (sorte: Sorte, l: Abschnitt[], min: number, vorbilder: ReturnType<typeof frueher>): Stand => stand(minuten(strom([[60, 1.6], ...l, DANACH], START - 3600), START - 3600, START + min * 60, sorte), sorte, vorbilder);
const fertig_nach = (s: Stand) => (s.laeuft && s.bis ? Math.round((s.bis - START) / 60) : null);
/** Dasselbe Programm, aber das Wasser war kälter oder wärmer. */
const mal = (l: Abschnitt[], um: number): Abschnitt[] => l.map(([m, w]) => [w > 1000 ? m + um : m, w]);

describe('Bis wann', () => {
	const WASCHTAGE = frueher('waschmaschine', [0, 1, -1, 2, 0, 1].flatMap((n) => [mal(WAESCHE, n), mal(KOCHWAESCHE, n)]));
	it('es geht aus wie bei den ähnlichsten', () => {
		const kurz = nach('waschmaschine', WAESCHE, 40, WASCHTAGE);
		expect(kurz).toMatchObject({ laeuft: true, seit: START, sicher: true });
		expect(Math.abs(fertig_nach(kurz)! - 85)).toBeLessThanOrEqual(3);
		expect(Math.abs(fertig_nach(nach('waschmaschine', KOCHWAESCHE, 60, WASCHTAGE))! - 194)).toBeLessThanOrEqual(4);
	});
	it('solange beide Programme gleich aussehen, ist sie sich nicht sicher', () => {
		expect(nach('waschmaschine', KOCHWAESCHE, 10, WASCHTAGE)).toMatchObject({ laeuft: true, sicher: false });
	});
	it('ohne Vorbilder weiß sie nur, dass etwas läuft', () => {
		expect(nach('waschmaschine', WAESCHE, 40, [])).toEqual({ laeuft: true, seit: START, bis: null, sicher: false });
		expect(nach('waschmaschine', WAESCHE, 40, WASCHTAGE.slice(0, 4))).toMatchObject({ bis: null, sicher: false });
	});
	it('ändert sich ein Programm, gelten bald die neuen', () => {
		const alt = frueher('waschmaschine', Array.from({ length: 12 }, () => KOCHWAESCHE), 150);
		const neu = frueher('waschmaschine', Array.from({ length: 5 }, () => [...KOCHWAESCHE.slice(0, 2), [110, 110], ...KOCHWAESCHE.slice(3)] as Abschnitt[]));
		expect(fertig_nach(nach('waschmaschine', KOCHWAESCHE, 60, alt))).toBeCloseTo(194, -1);
		expect(fertig_nach(nach('waschmaschine', KOCHWAESCHE, 60, [...alt, ...neu]))).toBeCloseTo(214, -1);
	});
	const SPUELTAGE = frueher('spuelmaschine', [0, 1, -1, 1, 0, -1].flatMap((n) => [mal(SPUELEN, n), mal(ECO, n)]));
	it('während die Spülmaschine still trocknet, bleibt es bei der Zeit davor', () => {
		const l = [100, 110, 125, 136].map((min) => nach('spuelmaschine', SPUELEN, min, SPUELTAGE));
		for (const s of l) expect(s).toMatchObject({ laeuft: true, sicher: true });
		for (const s of l) expect(Math.abs(fertig_nach(s)! - 140)).toBeLessThanOrEqual(2);
	});
	it('ist sie fertig, steht dabei, seit wann', () => {
		expect(nach('waschmaschine', WAESCHE, 120, [])).toMatchObject({ laeuft: false, seit: START + 85 * 60 });
		expect(stand(minuten(strom([[600, 1.6]]), START, START + 36_000, 'waschmaschine'), 'waschmaschine', [])).toEqual({ laeuft: false, seit: null });
	});
	it('kommt das Abpumpen nicht, hat jemand vorher aufgemacht: Sechs Minuten danach läuft sie nicht mehr', () => {
		const auf = SPUELEN.slice(0, -1);
		expect(nach('spuelmaschine', auf, 143, SPUELTAGE)).toMatchObject({ laeuft: true });
		const zu_ende = nach('spuelmaschine', auf, 152, SPUELTAGE);
		expect(zu_ende.laeuft).toBe(false);
		expect(Math.abs((zu_ende.seit! - START) / 60 - 140), 'und zwar seit dem Ende, das die Vorbilder nennen').toBeLessThanOrEqual(2);
	});
	it('ein Durchgang mit einem Loch in den Werten ist kein Vorbild: Zu ihm ließe sich kein Abstand messen', () => {
		const ab = START - 86_400;
		const mit_loch = (von: number, ende: number) => durchgaenge(minuten(strom([[10, 1.6], ...WAESCHE, DANACH], ab - 600).filter(([t]) => t < ab + von * 60 || t > ab + ende * 60), ab - 600, ab + 145 * 60, 'waschmaschine'), 'waschmaschine');
		expect([mit_loch(30, 45), mit_loch(30, 35).map((d) => d.dauer)]).toEqual([[], [85]]);
	});
	it('schwieg die Steckdose, während sie schon arbeitete, fehlt der Anfang: dann keine Uhrzeit', () => {
		const davor = (watt: number) => stand(minuten([[START - 3600, 1.6], [START - 1500, watt], ...strom([...KOCHWAESCHE, DANACH])], START - 3600, START + 60 * 60, 'waschmaschine'), 'waschmaschine', WASCHTAGE);
		expect(davor(1900)).toMatchObject({ laeuft: true, bis: null, sicher: false });
		expect(fertig_nach(davor(4.1)), 'stand sie davor nur da, gilt er').toBeCloseTo(194, -1);
	});
	it('mit einem Loch in den Werten weiß Hus nur, dass sie läuft', () => {
		const p = strom([[60, 1.6], ...KOCHWAESCHE, DANACH], START - 3600).filter(([t]) => t < START + 50 * 60 || t > START + 65 * 60);
		expect(stand(minuten(p, START - 3600, START + 90 * 60, 'waschmaschine'), 'waschmaschine', WASCHTAGE)).toEqual({ laeuft: true, seit: START, bis: null, sicher: false });
	});
	it('wer nur eingeschaltet hat, sieht drei Minuten lang nichts', () => {
		expect([2, 3].map((min) => nach('waschmaschine', WAESCHE, min, []).laeuft)).toEqual([false, true]);
	});
});

describe('Öffnet beim Trocknen jemand die Tür', () => {
	/** Wie `SPUELEN`, aber `nach` Minuten Trocknen schlägt der Strom kurz aus, und die Anzeige leuchtet wieder oder geht aus. Das Abpumpen kommt trotzdem zur selben Zeit. */
	const mit_tuer = (nach: number, dann: number): Abschnitt[] => [...SPUELEN.slice(0, 7), [nach, 1.8], [1, 16], [41 - nach, dann], [1, 18]];
	/** So geht es meistens: Eine Weile leuchtet die Anzeige noch, dann geht sie aus. */
	const HELL: Abschnitt[] = [...SPUELEN.slice(0, 7), [20, 6.3], [22, 1.8], [1, 18]];
	/** Fertig zieht sie etwas anderes als beim Trocknen, mal so viel, mal so viel. An einem von zwölf Tagen ging die Tür auf. */
	const TAGE = [2.6, 0.9, 2.6, 4.9, 2.6, 0.9, 2.6, 2.6, 4.9, 0.9, 2.6, 2.6].map((watt, i): [number, Messpunkt[]] => {
		const l: Abschnitt[] = [[10, 1.6], ...(i === 3 ? mit_tuer(30, 6.3) : i % 2 ? HELL : SPUELEN), [60, watt]];
		return [START - (i + 1) * 86_400, strom(l, START - (i + 1) * 86_400 - 600, i + 3)];
	});
	const gelernt = (v: ReturnType<typeof frueher> = []) => TAGE.flatMap(([ab, p]) => durchgaenge(minuten(p, ab - 600, ab + 200 * 60, 'spuelmaschine'), 'spuelmaschine', v).map(vorbild));
	const FRUEHER = gelernt(gelernt());
	const jetzt = (l: Abschnitt[], min: number, v = FRUEHER) => stand(minuten(strom([[30, 0.9], ...l], START - 1800), START - 1800, START + min * 60, 'spuelmaschine'), 'spuelmaschine', v);
	const enden = (l: Abschnitt[], v = FRUEHER) => laeufe(minuten(strom(l), START, START + lang(l) * 60, 'spuelmaschine'), 'spuelmaschine', v).map((x) => [x.von, x.bis, x.ganz]);

	it('gilt es ohne Vorbilder als das Abpumpen, mit ihnen lernt Hus die ganze Dauer', () => {
		expect(gelernt().map((v) => v.dauer)).toEqual([140, 140, 140, 128, 140, 140, 140, 140, 140, 140, 140, 140]);
		expect(FRUEHER.map((v) => v.dauer)).toEqual(Array(12).fill(140));
		expect(enden([...SPUELEN.slice(0, 7), [12, 1.8], [1, 16], [13, 6.3], [1, 14], [15, 1.8], [1, 18], [60, 2.6]]), 'auch zweimal, und bald danach').toEqual([[0, 140, true]]);
	});
	it('läuft sie weiter, und die Uhrzeit bleibt: Sie zieht noch, was sie beim Trocknen zieht', () => {
		for (const dann of [6.3, 1.8]) for (const min of [126, 128, 131, 138]) {
			const s = jetzt([...mit_tuer(30, dann), [60, 2.6]], min);
			expect(s, `${dann} W, Minute ${min}`).toMatchObject({ laeuft: true, sicher: true });
			expect(Math.abs(fertig_nach(s)! - 140)).toBeLessThanOrEqual(1);
		}
	});
	it('ist sie nach dem Abpumpen fertig, und bis das feststeht, bleibt die Uhrzeit auch noch stehen', () => {
		const l: Abschnitt[] = [...mit_tuer(30, 6.3), [60, 2.6]];
		expect([140, 141, 142].map((min) => fertig_nach(jetzt(l, min)))).toEqual([140, 141, 142]);
		expect(jetzt(l, 143)).toEqual({ laeuft: false, seit: START + 140 * 60, ende: { von: START, um: START + 140 * 60, gesehen: true } });
	});
	it('schaltet sie dann jemand aus, ist sie gleich fertig, aber kein Vorbild', () => {
		const l: Abschnitt[] = [...SPUELEN.slice(0, 7), [30, 1.8], [1, 16], [5, 6.3], [60, 0]];
		expect(jetzt(l, 136)).toMatchObject({ laeuft: false, ende: { gesehen: true } });
		expect(enden([[30, 0.9], ...l])).toEqual([[30, 163, false]]);
	});
	it('räumt sie jemand aus und lädt gleich neu, sind es zwei', () => {
		expect(enden([...SPUELEN.slice(0, 7), [30, 1.8], [1, 16], [9, 6.3], ...ECO, [60, 2.6]])).toEqual([[0, 128, false], [137, 356, true]]);
	});
	it('kennt Hus nicht, was sie dann zieht, oder zieht sie das beim Trocknen wie danach, gilt der Ausschlag als das Abpumpen', () => {
		expect(jetzt([...mit_tuer(30, 8.8), [60, 2.6]], 131)).toMatchObject({ laeuft: false, seit: START + 128 * 60 });
		const gleich = Array.from({ length: 12 }, (_, i) => vorbild({ von: START - (i + 1) * 86_400, dauer: 140, arbeit: 95, watt: [...minuten(strom(SPUELEN), START, START + 140 * 60, 'spuelmaschine').mittel, ...Array<number>(20).fill(1.8)] }));
		expect(enden([...SPUELEN, [1, 1.8], [2, 16], [30, 5], [60, 1.8]], gleich)[0], 'drei Minuten später, weil da noch die Tür aufging').toEqual([0, 143, true]);
	});
	it('räumt jemand nach dem Ende aus, bleibt es beim Ende, auch beim Lernen', () => {
		const l: Abschnitt[] = [...SPUELEN, [15, 2.6], [2, 14], [20, 4.9], ...ECO, [60, 2.6]];
		for (const v of [[], FRUEHER]) expect(enden(l, v)).toEqual([[0, 140, true], [177, 396, true]]);
	});
	it('steht danach doch niemand mehr davor und kein Abpumpen kommt, war es das Ende', () => {
		expect(enden([...SPUELEN.slice(0, 7), [42, 1.8], [1, 18], [120, 1.8]])).toEqual([[0, 140, false]]);
	});
});

describe('Pausen und Lücken in einem Spülgang', () => {
	/** Weicht nach dem ersten Heizen ein, dazwischen läuft kurz die Pumpe. */
	const EINWEICHEN: Abschnitt[] = [[5, 30], [10, 2100], [12, 1.8], [2, 30], [12, 1.8], [40, 35], [15, 2100], [3, 9.7], [42, 1.8], [1, 18]];
	const WEICHTAGE = frueher('spuelmaschine', Array.from({ length: 8 }, () => EINWEICHEN));
	it('weicht sie zwischendurch ein, bleibt es ein Durchgang', () => {
		expect(WEICHTAGE.map((v) => [v.dauer, v.arbeit])).toEqual(Array(8).fill([142, 96]));
		const l: Abschnitt[] = [...EINWEICHEN, [60, 2.6]];
		expect(laeufe(minuten(strom(l), START, START + lang(l) * 60, 'spuelmaschine'), 'spuelmaschine', WEICHTAGE).map((x) => [x.von, x.bis])).toEqual([[0, 142]]);
	});
	it('nur hineingesehen ist kein Anfang, auch zweimal kurz nacheinander nicht', () => {
		const vorher: Abschnitt[] = [[2, 14], [5, 1.8], [1, 14], [20, 1.8]];
		expect(alle('spuelmaschine', [...vorher, ...SPUELEN, [60, 2.6]])).toEqual([[28, 168, true, true]]);
		expect(nach('spuelmaschine', vorher, 18, [])).toMatchObject({ laeuft: false });
	});
	it('schweigt die Steckdose gleich nach dem Start, läuft sie weiter: Was in der Lücke war, weiß niemand', () => {
		const p = [[START - 3600, 2.6], ...strom([...SPUELEN, [60, 2.6]])].filter(([t]) => t < START + 170 || t > START + 34 * 60) as Messpunkt[];
		const s = (min: number) => stand(minuten(p, START - 3600, START + min * 60, 'spuelmaschine'), 'spuelmaschine', []);
		for (const min of [12, 20, 33, 60]) expect(s(min), `Minute ${min}`).toMatchObject({ laeuft: true, seit: START, bis: null });
	});
});

describe('Ein Programm, das unterwegs entscheidet, wie lange es wäscht', () => {
	/** Es wäscht 16 bis 46 Minuten und spült ein- oder zweimal, dann heizt es ein letztes Mal, und ab da steht alles fest: noch 64 Minuten. */
	const auto = (waescht: number, spuelt: number): Abschnitt[] => [[6, 8], [6, 2100], [10, 28], [4, 2100], [14, 42], [4, 2100], [waescht, 50], [spuelt * 10, 28], [15, 2100], [5, 9.7], [43, 1.8], [1, 18]];
	const TAGE = frueher('spuelmaschine', [[16, 1], [44, 2], [24, 1], [34, 1], [20, 2], [38, 1], [46, 2], [30, 1], [36, 2], [18, 1], [42, 2], [28, 1]].map(([w, s]) => auto(w, s)));
	const l = auto(37, 1);
	const letztes = 6 + 6 + 10 + 4 + 14 + 4 + 37 + 10;
	it('steht die Zeit fest, sobald es zum letzten Mal heizt, egal, wann das ist', () => {
		for (const min of [letztes + 6, letztes + 15, letztes + 40]) {
			const s = nach('spuelmaschine', l, min, TAGE);
			expect(s, `Minute ${min}`).toMatchObject({ sicher: true, fest: true });
			expect(Math.abs(fertig_nach(s)! - lang(l))).toBeLessThanOrEqual(2);
		}
	});
	it('davor ist es sich nicht sicher, und danach auch nicht, wenn es keinem ähnlich sieht', () => {
		expect(nach('spuelmaschine', l, 45, TAGE)).toMatchObject({ laeuft: true, sicher: false });
		expect(nach('spuelmaschine', l, 45, TAGE)).not.toHaveProperty('fest');
		expect(nach('spuelmaschine', [[6, 8], [120, 1950], [60, 500]], 90, TAGE)).toMatchObject({ laeuft: true, sicher: false });
	});
	/** Ungefähr fertig, in Minuten nach dem Start. `null`: Auch das weiß Hus gerade nicht. */
	const etwa = (min: number, was = l, v = TAGE) => { const s = nach('spuelmaschine', was, min, v); return s.laeuft && s.etwa ? Math.round((s.etwa - START) / 60) : null; };
	it('bis dahin gibt es eine ungefähre Uhrzeit, aber nicht vor Minute zehn und nicht für ein fremdes Programm', () => {
		// Die ersten sechs Minuten zieht sie zu wenig, um zu zählen.
		expect(etwa(15)).toBeNull();
		for (const min of [16, 30, 45]) expect(Math.abs(etwa(min)! - lang(l)), `Minute ${min}`).toBeLessThanOrEqual(15);
		expect(etwa(90, [[6, 8], [120, 1950], [60, 500]])).toBeNull();
	});
	it('was sie zuletzt brauchte, zählt dafür mehr: Im Winter dauert dasselbe Programm länger als im Sommer', () => {
		/** `n` Durchgänge, der jüngste vor `tage` Tagen, die anderen an den Tagen davor. */
		const vor_tagen = (tage: number, n: number, waescht: number) => frueher('spuelmaschine', Array.from({ length: n }, () => auto(waescht, 1))).map((v) => ({ ...v, von: v.von - (tage - 2) * 86_400 }));
		const [sommer, winter] = [vor_tagen(120, 10, 16), vor_tagen(1, 4, 46)];
		const dauer = (waescht: number) => lang(auto(waescht, 1)) - 6;
		const s = nach('spuelmaschine', l, 40, [...sommer, ...winter]);
		// Bis Minute 60 sehen alle gleich aus. Die meisten sagen: wie im Sommer.
		expect(s.laeuft && [s.bis!, s.etwa!].map((t) => Math.round((t - s.seit) / 60))).toEqual([dauer(16), dauer(46)]);
	});
	it('liegen sie mehr als eine Stunde auseinander, gibt es auch die nicht', () => {
		/** Zwölf Durchgänge davor. Ohne den kürzesten und den längsten liegen sie so viele Minuten auseinander. */
		const breit = (um: number) => etwa(30, l, frueher('spuelmaschine', [5, 10, ...Array.from({ length: 8 }, () => 40), 10 + um, 90].map((w) => auto(w, 1))));
		expect([60, 61].map((um) => breit(um) !== null)).toEqual([true, false]);
	});
	/** `n` Durchgänge mit immer gleichem Strom, der jüngste vor `tage` Tagen. */
	const gleichmaessig = (n: number, tage: number, dauer: number, watt: number) => Array.from({ length: n }, (_, i) => vorbild({ von: START - (tage + i) * 86_400, dauer, watt: Array.from({ length: dauer }, () => watt) }));
	it('dafür stimmen vierzig ab, nicht nur die ähnlichsten fünfundzwanzig, und die ähnlicheren zählen mehr', () => {
		const noch = (v: ReturnType<typeof gleichmaessig>) => { const s = schaetzen_gedehnt(Array.from({ length: 30 }, () => 40), v, START)!; return [s.rest, s.etwa]; };
		expect(noch([...gleichmaessig(25, 300, 120, 40), ...gleichmaessig(15, 1, 160, 50)]), 'die jungen stehen erst auf Platz 26 bis 40').toEqual([90, 130]);
		expect(noch([...gleichmaessig(6, 10, 120, 40), ...gleichmaessig(9, 10, 160, 60)]), 'neun ziehen anders als sechs, die genau passen').toEqual([90, 90]);
	});
	it('ist es noch lange hin, darf es mehr danebenliegen', () => {
		const gleich = (dauer: number, i: number) => vorbild({ von: START - (i + 1) * 86_400, dauer, watt: Array.from({ length: dauer }, () => 40) });
		const v = [146, 148, 160, 172, 174].map(gleich);
		const anteil = (nach: number) => schaetzen_gedehnt(Array.from({ length: nach }, () => 40), v, START)!.anteil;
		expect([anteil(30), anteil(100)].map((x) => Math.round(x * 100))).toEqual([100, 20]);
	});
	it('mit weniger als fünf Vorbildern oder einer Lücke sagt es nichts', () => {
		expect(schaetzen_gedehnt([8, 8, 2100], TAGE.slice(0, 4), START)).toBeNull();
		expect(schaetzen_gedehnt([8, NaN, 2100], TAGE, START)).toBeNull();
	});
});

describe('Ist sie fertig, wert, gemeldet zu werden?', () => {
	const EIN_TAG = 86_400;
	const vorbilder = (sorte: Sorte, l: Abschnitt[]) => Array.from({ length: 6 }, (_, i) => vorbild({ von: START - (i + 1) * EIN_TAG, dauer: lang(l), watt: minuten(strom(l), START, START + lang(l) * 60, sorte).mittel }));
	/** Der Schluss, den Hus `nach` Minuten sieht. */
	const schluss = (sorte: Sorte, l: Abschnitt[], nach: number, v = vorbilder(sorte, l)): Ende | undefined => ((s: Stand) => (s.laeuft ? undefined : s.ende))(stand(minuten(strom([[30, 1.6], ...l], START - 1800), START - 1800, START + nach * 60, sorte), sorte, v));
	const min = (m: number) => START + m * 60;

	it('mit Anfang und Ende, sobald Hus es gesehen hat', () => {
		expect(schluss('waschmaschine', [...WAESCHE, DANACH], 87)).toBeUndefined();
		expect(schluss('waschmaschine', [...WAESCHE, DANACH], 88)).toEqual({ von: min(0), um: min(85), gesehen: true });
		expect(schluss('spuelmaschine', [...SPUELEN, [60, 4.6]], 143, vorbilder('spuelmaschine', SPUELEN))).toEqual({ von: min(0), um: min(140), gesehen: true });
	});
	it('auch, wenn sie jemand ausschaltet: Dann steht sie sicher still', () => {
		expect(schluss('spuelmaschine', [...SPUELEN.slice(0, 7), [20, 1.8], [30, 0]], 120)).toEqual({ von: min(0), um: min(117), gesehen: true });
	});
	it('fehlt das Abpumpen, ist es nur vermutet', () => {
		const ohne: Abschnitt[] = [...SPUELEN.slice(0, -1), [90, 1.8]];
		expect(schluss('spuelmaschine', ohne, 150, vorbilder('spuelmaschine', SPUELEN))).toMatchObject({ von: min(0), gesehen: false });
	});
	it('blieb die Steckdose nach dem Schleudern bei ein paar Watt stehen, ging nur ihre letzte Meldung verloren', () => {
		const e = schluss('waschmaschine', [...WAESCHE, [120, 4.1]], 120);
		expect(e).toMatchObject({ von: min(0), gesehen: false });
		expect(e!.um).toBeLessThan(min(90));
	});
	it('fiel sie mitten in der Arbeit aus, weiß es niemand', () => {
		const l = [...strom(WAESCHE.slice(0, 2), START), [START + 20 * 60, 1900]] as Messpunkt[];
		expect(stand(minuten([[START - 1800, 1.6], ...l], START - 1800, START + 60 * 60, 'waschmaschine'), 'waschmaschine', [])).toEqual({ laeuft: false, seit: expect.any(Number) });
	});
	it('tut sich gerade wieder etwas, steht noch nicht fest, ob es das Ende war', () => {
		const l: Abschnitt[] = [...WAESCHE, [4, 1.6], ...WAESCHE];
		expect([schluss('waschmaschine', l, 88), schluss('waschmaschine', l, 90), schluss('waschmaschine', l, 91)]).toEqual([expect.anything(), undefined, undefined]);
	});
	describe('fehlten um den Schluss herum Werte', () => {
		const e: Ende = { von: min(0), um: min(85), gesehen: true };
		/** Die letzten Werte: Arbeit bis Minute 85, dann 1,6 W. Von `ab` bis `bis` weiß es niemand. */
		const werte = (ab: number, bis: number | null): Messpunkt[] => ([[80, 400], [84, 410], [85, 1.6], [ab, NaN], ...(bis === null ? [] : [[bis, 1.6]])] as [number, number][]).sort((a, b) => a[0] - b[0]).map(([m, w]) => [min(m), w]);
		it('zählt er erst, wenn sie danach noch drei Minuten still steht, und ohne Uhrzeit: Vielleicht stand nur die Trommel', () => {
			const p = werte(85.5, 91);
			expect([88, 91, 93.9].map((m) => nach_luecke(e, p, min(m)))).toEqual([null, null, null]);
			expect(nach_luecke(e, p, min(94))).toEqual({ ...e, gesehen: false });
			expect(nach_luecke(e, werte(85.5, null), min(300)), 'und nie, solange sie fehlen').toBeNull();
		});
		it('eine Lücke davor oder lange danach ändert nichts', () => {
			expect(nach_luecke(e, werte(20, 30), min(88))).toBe(e);
			expect(nach_luecke(e, werte(89, 95), min(92))).toBe(e);
			expect(nach_luecke(e, werte(89, null), min(92))).toBe(e);
		});
		it('wurde sie in der Lücke fertig, steht als Ende nur deren Schluss da: Der zählt auch nicht als gesehen', () => {
			const p = ([[80, 400], [84, 410], [84.5, NaN], [91, 1.6]] as const).map(([m, w]): Messpunkt => [min(m), w]);
			expect(nach_luecke({ ...e, um: min(91) }, p, min(94))).toEqual({ von: min(0), um: min(91), gesehen: false });
		});
	});
	it('gesehen gleich und höchstens eine Stunde lang, vermutet erst nach zwanzig Minuten', () => {
		const nach = (gesehen: boolean) => [0, 3, 19, 20, 59, 60, 124, 125].filter((m) => zu_melden({ von: 0, um: START, gesehen }, START + m * 60));
		expect(nach(true)).toEqual([0, 3, 19, 20, 59]);
		expect(nach(false)).toEqual([20, 59, 60, 124]);
	});
});

describe('Was dasteht', () => {
	const s = (bis: number | null, sicher = true): Stand => ({ laeuft: true, seit: START, bis: bis === null ? null : START + bis * 60, sicher });
	const folge = (l: Stand[], ab: Anzeige | null = null) => l.reduce<(Anzeige | null)[]>((a, x) => [...a, anzeige(a.at(-1) ?? null, x)], [ab]).slice(1).map((a) => (a!.bis ? (a!.bis - START) / 60 : null));
	const STEHT: Anzeige = { bis: START + 85 * 60, einig: 9, etwa: null, war: START + 85 * 60, seit: START };
	it('erst nach fünf einigen Minuten, auf fünf Minuten gerundet', () => {
		expect(folge([s(84), s(83), s(84), s(84), s(83)])).toEqual([null, null, null, null, 85]);
		expect(folge([s(84), s(83), s(84, false), s(84), s(83), s(83), s(83)]), 'ein Zweifel, und es geht von vorn los').toEqual(Array(7).fill(null));
	});
	it('dann bleibt sie stehen und zappelt nicht mit', () => {
		expect(folge([s(82), s(88), s(91), s(86)], STEHT)).toEqual([85, 85, 85, 85]);
		expect(folge([s(94), s(93)], STEHT), 'erst wenn es mehr als sieben Minuten sind').toEqual([95, 95]);
	});
	it('steht das Ende fest, wird sie noch einmal genauer: ab vier Minuten statt ab sieben', () => {
		const fest = (bis: number): Stand => ({ ...s(bis), fest: true }) as Stand;
		expect(folge([s(90), fest(88), fest(90), fest(89)], STEHT)).toEqual([85, 85, 90, 90]);
	});
	it('kommen Zweifel auf, geht sie erst, wenn nichts mehr für sie spricht', () => {
		expect(folge([s(88, false), s(94, false), s(97, false), s(85)], STEHT)).toEqual([85, 85, null, null]);
		expect(folge([s(null)], STEHT)).toEqual([null]);
	});
	/** Dasselbe mit einer ungefähren Uhrzeit dazu, und was davon dasteht: „85“ oder „ca. 100“. */
	const ca = (etwa: number | null, bis = 100, sicher = false): Stand => ({ ...s(bis, sicher), etwa: etwa === null ? null : START + etwa * 60 }) as Stand;
	const steht_da = (l: Stand[], ab: Anzeige | null = null) => l.reduce<(Anzeige | null)[]>((a, x) => [...a, anzeige(a.at(-1) ?? null, x)], [ab]).slice(1).map((a) => (a!.bis ? `${(a!.bis - START) / 60}` : a!.etwa ? `ca. ${(a!.etwa - START) / 60}` : 'läuft'));
	it('sind sie sich nicht einig, eine ungefähre auf zehn Minuten', () => {
		expect([null, 104, 106].map((e) => steht_da([ca(e)])[0])).toEqual(['läuft', 'ca. 100', 'ca. 110']);
	});
	it('auch sie zappelt nicht: Sie bleibt, bis die neue mehr als eine Viertelstunde daneben liegt', () => {
		expect(steht_da([ca(104), ca(115), ca(85), ca(116), ca(101)])).toEqual(['ca. 100', 'ca. 100', 'ca. 100', 'ca. 120', 'ca. 100']);
		expect(steht_da([ca(104), ca(null), ca(112)]), 'auch wenn die Vorbilder zwischendurch weiter auseinander liegen').toEqual(['ca. 100', 'ca. 100', 'ca. 100']);
	});
	it('steht die Uhrzeit fest, fällt das „ca.“ weg', () => {
		expect(steht_da(Array.from({ length: 6 }, () => ca(98, 97, true)))).toEqual([...Array(4).fill('ca. 100'), '95', '95']);
	});
	it('kommen Zweifel auf, bleibt die Uhrzeit von eben mit „ca.“ stehen, bis wieder eine feststeht. Eine neue Schätzung stimmt dann seltener', () => {
		const zweifel = [ca(140, 97, false), ca(150, 120, false), ca(null, 120, false), ca(120, 119, true)];
		expect(steht_da([ca(90, 86, true), ...zweifel], STEHT)).toEqual(['85', ...Array(4).fill('ca. 85')]);
		expect(steht_da([...zweifel, ...Array.from({ length: 4 }, () => ca(120, 119, true)), ca(90, 140, false)], STEHT)).toEqual([...Array(4).fill('ca. 85'), '', '', '', '120', 'ca. 120'].map((x) => x || 'ca. 85'));
	});
	it('die nächste Ladung erbt nichts davon, auch wenn dazwischen nie „fertig“ dastand', () => {
		const naechste = (etwa: number | null, spaeter = 70) => ({ ...ca(etwa, 200), seit: START + spaeter * 60 }) as Stand;
		expect(steht_da([naechste(null), naechste(204)], STEHT)).toEqual(['läuft', 'ca. 200']);
		expect(steht_da([ca(104), naechste(null), naechste(112)])).toEqual(['ca. 100', 'läuft', 'ca. 110']);
		expect(steht_da([naechste(null, 10)], STEHT), 'um ein paar Minuten darf sich der Anfang verschieben').toEqual(['ca. 85']);
	});
	it('Waschmaschine und Trockner haben keine: Dort heißt es dann nur „läuft“', () => {
		expect(steht_da([s(88, false), s(97, false), s(97, false)], STEHT)).toEqual(['85', 'läuft', 'läuft']);
	});
	it('ist sie fertig, steht nichts mehr da', () => {
		expect(anzeige(STEHT, { laeuft: false, seit: START })).toEqual({ bis: null, einig: 0, etwa: null, war: null, seit: null });
	});
});
