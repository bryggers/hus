/** Was jeder Antrieb gerade tut (lib/server/fahrten.ts): was er meldet, wohin Hus ihn schickte, wann „Stopp“ hinausgeht und wie es ausging. */
import { describe, expect, it } from 'vitest';
import { Fahrten, type Ende, type Wunsch } from '#lib/server/fahrten';

const TOR = 'cover.t';
const ja = () => Promise.resolve();
const stand = (f: Fahrten, um: number) => [f.vielleicht(TOR, um), f.steht(TOR, um)];
const zu = (f: Fahrten, um: number, pos: number | null = 50) => f.gemeldet(TOR, 'closing', pos, um);
const steht = (f: Fahrten, um: number, pos: number | null = 50) => !!f.gemeldet(TOR, 'open', pos, um);
/** Schickt ein „Stopp“, und sagt, ob es wirklich hinausging. */
const stopp = (f: Fahrten, um: number, rufen: () => Promise<unknown> = ja, von = '') => f.anhalten(TOR, () => um, rufen, von);
/** Steht es schon fest? */
const bekannt = <T>(p: Promise<T>) => Promise.race([p, new Promise<'offen'>((r) => setTimeout(() => r('offen'), 1))]);

describe('Ob er fährt,', () => {
	it('sagt er selbst, wenn er seine Fahrten meldet. Losgeschickt fährt er vielleicht, bis er sich dazu meldet', () => {
		const f = new Fahrten();
		expect(stand(f, 0), 'Von dem war noch nichts zu hören').toEqual([false, false]);
		f.losgeschickt(TOR, 'zu', 1000);
		expect(stand(f, 1500)).toEqual([true, false]);
		zu(f, 2000);
		expect(stand(f, 200_000), 'Solange er sagt, dass er fährt').toEqual([true, false]);
		steht(f, 201_000);
		expect(stand(f, 201_500)).toEqual([false, true]);
		// Das nächste Mal, bevor er sich meldet. Rührt er sich gar nicht, steht irgendwann fest, dass er steht.
		f.losgeschickt(TOR, 'zu', 300_000);
		expect([stand(f, 300_400), stand(f, 374_000), stand(f, 376_000)]).toEqual([[true, false], [true, false], [false, true]]);
	});
	it('weiß niemand, wenn er sie nie meldet. Nach dem Losschicken fährt er vielleicht, danach sagt Hus nicht, dass er steht', () => {
		const f = new Fahrten();
		f.losgeschickt(TOR, 'zu', 0);
		steht(f, 500);
		expect([stand(f, 30_000), stand(f, 76_000)]).toEqual([[true, false], [false, false]]);
	});
	it('ist auch in einer Meldelücke nicht vergessen, und danach auch nicht', () => {
		const f = new Fahrten();
		zu(f, 0);
		for (const stumm of ['unavailable', 'unknown', '']) f.gemeldet(TOR, stumm, null, 500);
		expect(stand(f, 1000)).toEqual([true, false]);
		zu(f, 1500);
		expect(stand(f, 2000)).toEqual([true, false]);
	});
	it.each<[string, Wunsch]>([['noch einmal dorthin', 'zu'], ['auf eine Stellung weiter unten', 10], ['auf eine weiter oben', 80], ['zurück', 'auf']])('ändert ein neues Ziel nichts daran, was er meldet. Fährt er weiter, geht jedes „Stopp“ hinaus: %s', async (_, wunsch) => {
		const f = new Fahrten();
		zu(f, 0, 70);
		f.losgeschickt(TOR, wunsch, 500);
		for (const um of [1300, 2800, 4300, 5800, 7300, 8800, 20_000]) {
			zu(f, um - 100, 70 - um / 500);
			expect(f.vielleicht(TOR, um), String(um)).toBe(true);
			const s = stopp(f, um);
			expect(s.neu, String(um)).toBe(true);
			await s.antwort;
		}
	});
	it('lehnt Home Assistant das zweite ab, fährt er vielleicht noch wegen des ersten', () => {
		const f = new Fahrten();
		f.gemeldet(TOR, 'open', 60, 0);
		f.losgeschickt(TOR, 'zu', 1000);
		f.doch_nicht(TOR, f.losgeschickt(TOR, 30, 1200));
		expect(f.vielleicht(TOR, 1500)).toBe(true);
	});
});

describe('Eins, das Hus auffährt, gilt gleich als offen, auch wenn Home Assistant noch „zu“ sagt,', () => {
	const geschlossen = () => {
		const f = new Fahrten();
		f.gemeldet(TOR, 'closed', 0, 0);
		return f;
	};
	it('nach zehn Sekunden nicht mehr, und auch nicht, wenn Home Assistant ablehnte', () => {
		const f = geschlossen();
		const l = f.losgeschickt(TOR, 'auf', 1000);
		expect([f.geht_auf(TOR, 1500), f.geht_auf(TOR, 11_500)]).toEqual([100, null]);
		f.doch_nicht(TOR, l);
		expect([f.geht_auf(TOR, 1600), ...stand(f, 1600)]).toEqual([null, false, false]);
	});
	it('bis zu der Stellung, auf die es soll. Nach unten ist das nichts', () => {
		const f = geschlossen();
		f.losgeschickt(TOR, 30, 1000);
		expect(f.geht_auf(TOR, 1100)).toBe(30);
		const g = new Fahrten();
		steht(g, 0, 60);
		g.losgeschickt(TOR, 30, 1000);
		expect(g.geht_auf(TOR, 1100)).toBe(null);
	});
	it('fährt er hoch und sagt unterwegs nicht, wie weit er ist, zählt sein Ziel als Höhe. Sagt er es, zählt das', () => {
		for (const [ziel, hoch] of [['auf', 100], [40, 40]] as const) {
			const f = geschlossen();
			f.losgeschickt(TOR, ziel, 1000);
			f.gemeldet(TOR, 'opening', 0, 1500);
			expect(f.geht_auf(TOR, 9000)).toBe(hoch);
			f.gemeldet(TOR, 'opening', 10, 9100);
			expect(f.geht_auf(TOR, 9200)).toBe(null);
		}
		// Schickte ihn etwas anderes als Hus los, vielleicht ganz nach oben.
		const f = geschlossen();
		f.gemeldet(TOR, 'opening', 0, 1500);
		expect(f.geht_auf(TOR, 1600)).toBe(100);
	});
	it('auch wenn es dasselbe noch einmal sagt, etwa unter einem neuen Namen oder nach einer Lücke', () => {
		const f = geschlossen();
		f.losgeschickt(TOR, 'auf', 1000);
		for (const [stand, pos] of [['closed', 0], ['unavailable', null], ['closed', null]] as const) f.gemeldet(TOR, stand, pos, 1200);
		expect([f.geht_auf(TOR, 1300), ...stand(f, 1300)]).toEqual([100, true, false]);
	});
	it.each([100, 50])('aber nicht, wenn es bei %s %% stand und danach zufiel', (pos) => {
		const f = new Fahrten();
		steht(f, 0, pos);
		f.losgeschickt(TOR, 'auf', 1000);
		f.gemeldet(TOR, 'closed', 0, 1500);
		expect(f.geht_auf(TOR, 1600)).toBe(null);
	});
});

describe('Steht er schon, wo er hin soll,', () => {
	const nach = (stand: string, pos: number | null, wunsch: Wunsch) => {
		const f = new Fahrten();
		f.gemeldet(TOR, 'open', 100, 0);
		f.gemeldet(TOR, stand, pos, 10);
		f.losgeschickt(TOR, wunsch, 1000);
		return f.vielleicht(TOR, 1100);
	};
	it.each<[string, number | null, Wunsch, boolean]>([
		['open', 100, 'auf', false],
		['open', 97, 'auf', false],
		['closed', null, 'zu', false],
		['open', 52, 50, false],
		['open', 60, 'auf', true],
		['open', 60, 50, true],
		['open', 60, 'zu', true],
		['open', null, 'auf', true],
		// Gerade noch war er oben, jetzt meldet er sich nicht oder fährt.
		['unavailable', 100, 'auf', true],
		['closing', 100, 'auf', true]
	])('fährt er nicht los: %s, %s, nach %s: %s', (stand, pos, wunsch, faehrt) => expect(nach(stand, pos, wunsch)).toBe(faehrt));
	it.each<[number, Wunsch, Ende, number]>([[40, 'auf', 'oben', 100], [80, 50, 'halt', 51]])('und sagt er nur, dass er angekommen ist, von %s nach %s, ist die Fahrt damit zu Ende: %s', async (von, wunsch, ende, pos) => {
		const f = new Fahrten();
		steht(f, 0, von);
		const { ausgang } = f.losgeschickt(TOR, wunsch, 1000);
		steht(f, 2000, von + 1);
		expect([f.vielleicht(TOR, 2100), await bekannt(ausgang)], 'Noch steht er etwa da, wo er war').toEqual([true, 'offen']);
		steht(f, 9000, pos);
		expect([f.vielleicht(TOR, 9100), await bekannt(ausgang)]).toEqual([false, ende]);
	});
	it('und wie die Fahrt ausging, steht gleich fest', async () => {
		const f = new Fahrten();
		f.gemeldet(TOR, 'locked', null, 0);
		expect(await bekannt(f.losgeschickt(TOR, 'zu', 1000).ausgang)).toBe('zu');
	});
});

it('Fährt er schon dorthin, wohin Hus ihn schickt, und hält ihn dann jemand am Taster an, steht er. Ein „Stopp“ ließe ihn wieder losfahren', () => {
	const f = new Fahrten();
	zu(f, 0);
	f.losgeschickt(TOR, 'zu', 1000);
	expect(stand(f, 1100)).toEqual([true, false]);
	expect(steht(f, 1200)).toBe(true);
	expect(stand(f, 1300)).toEqual([false, true]);
});
it('Fährt er auf „Schließen“ in die andere Richtung, war das seine Antwort. Steht er danach, steht er. Und vor Schreck zweimal „Stopp“ bleibt eins', () => {
	const f = new Fahrten();
	steht(f, 0, 60);
	f.losgeschickt(TOR, 'zu', 1000);
	expect(stopp(f, 1100).neu).toBe(true);
	f.gemeldet(TOR, 'opening', 60, 1300);
	expect(stopp(f, 1400).neu).toBe(false);
	steht(f, 5000, 80);
	expect(stand(f, 5100)).toEqual([false, true]);
});
it('Schickt Hus ihn zurück und er steht dabei kurz, fährt er gleich weiter: „Stopp“ geht. Nach einem „Stopp“ steht er', () => {
	const f = new Fahrten();
	const auf = (um: number, pos: number) => f.gemeldet(TOR, 'opening', pos, um);
	auf(0, 40);
	f.losgeschickt(TOR, 'zu', 1000);
	auf(1200, 45);
	steht(f, 1500, 45);
	expect(stand(f, 1600)).toEqual([true, false]);
	zu(f, 1900, 45);
	steht(f, 3000, 20);
	expect(stand(f, 3100)).toEqual([false, true]);
	f.losgeschickt(TOR, 'auf', 4000);
	auf(4500, 25);
	f.losgeschickt(TOR, 'zu', 5000);
	stopp(f, 5100);
	steht(f, 5400, 30);
	expect(stand(f, 5500)).toEqual([false, true]);
});

describe('Blieb er unterwegs stehen? Dann gilt nicht mehr, was davor getippt wurde:', () => {
	/** Was Home Assistant nacheinander meldet, je eine Sekunde. Nach einer halben schickt Hus vielleicht etwas. */
	const nach = (l: [stand: string, pos: number | null][], hus?: Wunsch | 'stopp') => {
		const f = new Fahrten();
		f.gemeldet(TOR, l[0][0], l[0][1], 0);
		if (hus === 'stopp') stopp(f, 500);
		else if (hus !== undefined) f.losgeschickt(TOR, hus, 500);
		return l.slice(1).map(([z, pos], i) => f.gemeldet(TOR, z, pos, (i + 1) * 1000)).some((x) => x !== null);
	};
	it.each<[string, boolean, [string, number | null][], (Wunsch | 'stopp')?]>([
		['bleibt beim Zufahren stehen', true, [['closing', 60], ['open', 50]]],
		['auch ohne zu sagen, wie weit er ist', true, [['closing', null], ['open', null]]],
		['auch ganz oben, wenn er eben erst losfuhr', true, [['closing', 99], ['open', 98]]],
		['bleibt beim Auffahren stehen', true, [['opening', 30], ['open', 40]]],
		['kommt oben an oder blieb unterwegs stehen: Wie weit er ist, sagt er nicht', true, [['opening', null], ['open', null]]],
		['kehrt um', true, [['closing', 60], ['opening', 60]]],
		['Hus schickte ihn zu, und er blieb trotzdem stehen', true, [['closing', 60], ['closing', 50], ['open', 50]], 'zu'],
		['Er fuhr schon zu, als Hus ihn zuschickte, und blieb gleich danach stehen', true, [['closing', 60], ['open', 55]], 'zu'],
		['meldete sich dazwischen kurz nicht', true, [['closing', 80], ['unavailable', null], ['open', 60]]],
		['Hus sagte „Stopp“, als gar nichts fuhr. Dann fuhr ihn jemand am Taster und hielt an', true, [['open', 100], ['closing', 80], ['open', 60]], 'stopp'],
		['Hus hielt ihn an', true, [['closing', 60], ['closing', 55], ['open', 50]], 'stopp'],
		['Hus sagte „Stopp“, er fuhr weiter, und dann hielt ihn jemand am Taster an', true, [['closing', 80], ['closing', 60], ['closing', 55], ['open', 50]], 'stopp'],
		['Hus lenkte ihn um, und dabei steht er kurz', true, [['opening', 40], ['opening', 45], ['open', 45], ['closing', 45]], 'zu'],
		['Hus schickte ihn auf eine Stellung, und er blieb davor stehen', true, [['closing', 60], ['open', 45]], 30],
		['Hus schickte ihn auf eine Stellung, und da ist er', false, [['closing', 60], ['open', 31]], 30],
		['kommt unten an', false, [['closing', 10], ['closed', 0]]],
		['kommt oben an', false, [['opening', 90], ['open', 98]]],
		['meldet sich nicht mehr', false, [['closing', 60], ['unavailable', null]]],
		['fährt weiter', false, [['closing', 60], ['closing', 50]]],
		['steht und bleibt stehen', false, [['open', 60], ['open', 61]]],
		['Hus lenkte ihn um, ohne dass er dazwischen steht', false, [['opening', 40], ['closing', 45]], 'zu']
	])('%s: %s', (_, erwartet, l, hus) => expect(nach(l, hus)).toBe(erwartet));
	it('Hielt er kurz nach einem „Stopp“, zählt das nicht für den, der es tippte, auch nicht für den zweiten, der es gleich danach tat. Später schon', () => {
		const f = new Fahrten();
		zu(f, 0, 90);
		stopp(f, 1000, ja, 'anna');
		stopp(f, 1300, ja, 'ben');
		expect(f.gemeldet(TOR, 'open', 80, 1900)).toEqual(new Set(['anna', 'ben']));
		zu(f, 5000, 80);
		stopp(f, 5100, ja, 'anna');
		zu(f, 7000, 60);
		expect(f.gemeldet(TOR, 'open', 50, 8200), 'Das war wohl jemand am Taster').toEqual(new Set());
	});
});
describe('Ging eben „Stopp“ hinaus, ist die Fahrt davor zu Ende, auch wenn er noch nicht sagt, dass er steht:', () => {
	it('„Zu“ schickt ihn neu los, und es ist die nächste Fahrt', async () => {
		const f = new Fahrten();
		zu(f, 0, 90);
		stopp(f, 1000);
		expect(f.erledigt(TOR, 'zu', 1300)).toBe(null);
		const neu = f.losgeschickt(TOR, 'zu', 1300);
		steht(f, 1900, 80);
		expect([f.vielleicht(TOR, 2000), f.nummer(TOR) > neu.nach!, await bekannt(neu.ausgang)], 'Bis er wieder losfährt, geht „Stopp“ hinaus').toEqual([true, false, 'offen']);
		expect(stopp(f, 2100).neu).toBe(true);
		zu(f, 2500, 80);
		f.gemeldet(TOR, 'closed', 0, 9000);
		expect([await bekannt(neu.ausgang), f.nummer(TOR) > neu.nach!]).toEqual(['zu', true]);
	});
	it('und der Halt gehört trotzdem noch zu dem „Stopp“ davor. Der nächste nicht mehr', () => {
		const f = new Fahrten();
		zu(f, 0, 90);
		stopp(f, 1000, ja, 'anna');
		f.losgeschickt(TOR, 'zu', 1100);
		expect(f.gemeldet(TOR, 'open', 80, 1400)).toEqual(new Set(['anna']));
		zu(f, 1600, 80);
		expect(f.gemeldet(TOR, 'open', 70, 2500), 'Das war der Taster').toEqual(new Set());
	});
	it('meldet er die Fahrt davor erst jetzt, steht die neue noch aus. Nach drei Sekunden ist es die neue', () => {
		const nach = (um: number) => {
			const f = new Fahrten();
			steht(f, 0, 100);
			f.losgeschickt(TOR, 'zu', 1000);
			stopp(f, 1900);
			f.losgeschickt(TOR, 'zu', 2000);
			zu(f, um, 95);
			steht(f, um + 150, 90);
			return f.vielleicht(TOR, um + 200);
		};
		expect([nach(2050), nach(5000)]).toEqual([true, false]);
	});
	it('sollte er vor dem „Stopp“ zuletzt in die andere Richtung, ist es gleich die neue. Kehrt ihn danach jemand um, gilt nicht mehr, was davor getippt wurde', () => {
		const f = new Fahrten();
		steht(f, 0, 100);
		// Zweimal rührte er sich nicht.
		f.losgeschickt(TOR, 'zu', 1000);
		f.losgeschickt(TOR, 'auf', 3400);
		stopp(f, 4200);
		f.losgeschickt(TOR, 'zu', 6200);
		zu(f, 6500, 100);
		expect(f.gemeldet(TOR, 'opening', 60, 10_700)).toEqual(new Set());
	});
	it('half das „Stopp“ nichts, fährt er nach drei Sekunden immer noch dorthin', () => {
		const f = new Fahrten();
		zu(f, 0, 90);
		stopp(f, 1000);
		zu(f, 4100, 50);
		expect(f.erledigt(TOR, 'zu', 4200)).not.toBe(null);
	});
});

describe('„Stopp“', () => {
	const haengt = () => new Promise<void>(() => undefined);
	it('geht so kurz nach dem ersten nicht noch einmal hinaus. Danach schon', async () => {
		const f = new Fahrten();
		zu(f, 0);
		const eins = stopp(f, 1000);
		await eins.antwort;
		expect([eins.neu, stopp(f, 1900).neu, stopp(f, 2000).neu]).toEqual([true, false, true]);
	});
	it('eine späte Antwort auf das erste hält das nächste nicht noch einmal auf', async () => {
		const f = new Fahrten();
		zu(f, 0);
		let antworten = () => {};
		let um = 1000;
		f.anhalten(TOR, () => um, () => new Promise<void>((r) => (antworten = r)));
		um = 3300;
		antworten();
		await Promise.resolve();
		expect(stopp(f, 3600).neu).toBe(true);
	});
	it('gilt nur seiner Fahrt. Für die nächste geht sofort ein neues hinaus, auch wenn Home Assistant auf das alte noch nicht geantwortet hat', () => {
		const f = new Fahrten();
		zu(f, 0);
		expect([stopp(f, 100, haengt).neu, stopp(f, 200).neu]).toEqual([true, false]);
		steht(f, 300);
		f.losgeschickt(TOR, 'zu', 400);
		expect(stopp(f, 500, haengt).neu).toBe(true);
		// Meldet er erst jetzt, dass er losfuhr, ist es noch dieselbe.
		zu(f, 600);
		expect(stopp(f, 700).neu).toBe(false);
		// Hält jemand am Taster an und fährt wieder los, nicht.
		steht(f, 800);
		zu(f, 900, 49);
		expect(stopp(f, 1000).neu).toBe(true);
	});
	it('wartet nicht ewig auf die Antwort zum ersten, und nach einem Fehler gar nicht', async () => {
		const f = new Fahrten();
		zu(f, 0);
		stopp(f, 0, haengt);
		expect([stopp(f, 1900).neu, stopp(f, 2100, () => Promise.reject(new Error('nein'))).neu]).toEqual([false, true]);
		await Promise.resolve();
		expect(stopp(f, 2200).neu).toBe(true);
	});
	it('schickt niemanden los. Rührt er sich nach „Schließen“ und „Stopp“ nicht, kam er wohl gar nicht erst los', async () => {
		const f = new Fahrten();
		stopp(f, 0);
		expect(stand(f, 500)).toEqual([false, false]);
		zu(f, 1000);
		steht(f, 2000);
		f.losgeschickt(TOR, 'zu', 3000);
		await stopp(f, 3100).antwort;
		expect([stand(f, 4000), stand(f, 13_000), stand(f, 13_500)]).toEqual([[true, false], [true, false], [false, true]]);
	});
	it('antwortet Home Assistant darauf nicht, kam er vielleicht doch los', () => {
		const f = new Fahrten();
		f.losgeschickt(TOR, 'zu', 0);
		stopp(f, 100, haengt);
		expect(f.vielleicht(TOR, 30_000)).toBe(true);
	});
});

describe('Wie es ausging,', () => {
	it.each<[string, Ende, [string, number | null][]]>([
		['unten', 'zu', [['closing', 50], ['closed', 0]]],
		['unten, ohne dass er die Fahrt meldet', 'zu', [['open', 100], ['closed', 0]]],
		['unterwegs stehen geblieben', 'halt', [['closing', 50], ['open', 40]]],
		['auch ohne Stellung', 'halt', [['closing', null], ['open', null]]],
		['umgelenkt', 'andere', [['closing', 50], ['opening', 50]]]
	])('steht fest, sobald er es sagt: %s', async (_, ende, l) => {
		const f = new Fahrten();
		const fahrt = f.losgeschickt(TOR, 'zu', 0);
		expect(await bekannt(fahrt.ausgang)).toBe('offen');
		l.forEach(([z, pos], i) => f.gemeldet(TOR, z, pos, (i + 1) * 500));
		expect(await bekannt(fahrt.ausgang)).toBe(ende);
	});
	it('fuhr er erst noch zurück, zählt die Fahrt danach. Und schickte ihn zweimal jemand, jede für sich', async () => {
		const f = new Fahrten();
		f.gemeldet(TOR, 'opening', 40, 0);
		const eins = f.losgeschickt(TOR, 'zu', 100);
		const zwei = f.losgeschickt(TOR, 'auf', 200);
		steht(f, 500, 42);
		zu(f, 900, 42);
		expect([await bekannt(eins.ausgang), await bekannt(zwei.ausgang)]).toEqual(['offen', 'offen']);
		f.gemeldet(TOR, 'opening', 40, 1500);
		f.gemeldet(TOR, 'open', 100, 9000);
		expect([await bekannt(eins.ausgang), await bekannt(zwei.ausgang)]).toEqual(['andere', 'oben']);
	});
	it('erfährt auch, wer „Stopp“ sagte: Er steht, oder er fährt weiter', async () => {
		const [steht_dann, faehrt_weiter] = [new Fahrten(), new Fahrten()];
		const [a, b] = [steht_dann, faehrt_weiter].map((f) => (zu(f, 0), stopp(f, 100).ausgang));
		steht(steht_dann, 900);
		zu(faehrt_weiter, 2900, 30);
		expect([await bekannt(a), await bekannt(b)], 'Er läuft vielleicht nur noch aus').toEqual(['halt', 'offen']);
		zu(faehrt_weiter, 3200, 20);
		expect(await bekannt(b)).toBe('weiter');
	});
	it('hielt jemand ein Tor an, das auffuhr und nicht sagt, wie weit es ist, weiß es niemand', async () => {
		const f = new Fahrten();
		f.gemeldet(TOR, 'opening', null, 0);
		const { ausgang } = stopp(f, 100);
		steht(f, 900, null);
		expect(await bekannt(ausgang)).toBe('unklar');
	});
	it('sagt eine späte Antwort zur alten Fahrt nichts über die neue', async () => {
		const f = new Fahrten();
		zu(f, 0);
		let antworten = () => {};
		const alt = f.anhalten(TOR, () => 100, () => new Promise<void>((r) => (antworten = r)));
		steht(f, 900);
		f.losgeschickt(TOR, 'zu', 2000);
		zu(f, 2500, 49);
		const neu = stopp(f, 3000);
		antworten();
		zu(f, 6500, 20);
		expect([await bekannt(alt.ausgang), await bekannt(neu.ausgang), neu.neu]).toEqual(['halt', 'weiter', true]);
	});
});

describe('Noch einmal dorthin schicken muss ihn niemand,', () => {
	const muss = (f: Fahrten, um: number) => ['auf', 'zu'].map((hin) => f.erledigt(TOR, hin as 'auf' | 'zu', um) === null);
	it('wenn er schon dorthin fährt. Schickte ihn Hus eben zurück, doch', () => {
		const f = new Fahrten();
		zu(f, 0);
		expect(muss(f, 100)).toEqual([true, false]);
		f.losgeschickt(TOR, 'auf', 200);
		expect(muss(f, 300)).toEqual([false, true]);
	});
	it('wenn Hus ihn eben erst dorthin schickte und er dazu noch nichts sagte, fünf Sekunden lang', () => {
		const f = new Fahrten();
		steht(f, 0, 60);
		const eins = f.losgeschickt(TOR, 'zu', 1000);
		expect(f.erledigt(TOR, 'zu', 5900)).toBe(eins);
		expect([muss(f, 5900), muss(f, 6000)]).toEqual([[true, false], [true, true]]);
		// Lehnte Home Assistant ab oder hielt inzwischen jemand an, gilt das nicht.
		f.doch_nicht(TOR, eins);
		expect(muss(f, 1500)).toEqual([true, true]);
		f.losgeschickt(TOR, 'zu', 2000);
		stopp(f, 2300);
		expect(muss(f, 2400)).toEqual([true, true]);
	});
	it.each<[string, [string, number | null], boolean]>([
		['ganz oben', ['open', 98], false],
		['offen, und wie weit, sagt er nie', ['open', null], false],
		['halb offen', ['open', 60], true],
		['zu', ['closed', 0], true],
		['meldet sich nicht', ['unavailable', null], true]
	])('zum Öffnen, wenn er schon oben steht: %s', (_, [stand, pos], erwartet) => {
		const f = new Fahrten();
		steht(f, 0, 50);
		f.gemeldet(TOR, stand, pos, 100);
		expect(muss(f, 200)[0]).toBe(erwartet);
	});
	it.each<[string, (f: Fahrten) => void]>([
		['Zu, Stopp, Zu, ehe er sich meldet', (f) => (f.losgeschickt(TOR, 'zu', 1000), stopp(f, 1500), f.losgeschickt(TOR, 'zu', 1700), zu(f, 3000, 95))],
		['Das „Stopp“ half nichts, und jemand sagte noch einmal „Zu“', (f) => (f.losgeschickt(TOR, 'zu', 1000), zu(f, 1500, 95), stopp(f, 2500), f.losgeschickt(TOR, 'zu', 3000))]
	])('wenn er meldet, dass er dorthin fährt, auch wenn noch ein älterer Auftrag dorthin aussteht: %s', (_, davor) => {
		const f = new Fahrten();
		steht(f, 0, 100);
		davor(f);
		zu(f, 8500, 40);
		expect(muss(f, 8600)).toEqual([true, false]);
	});
	it('scheiterte es in Home Assistant, doch: Vielleicht fährt er trotzdem, deshalb lässt er sich anhalten, aber der nächste Versuch geht hinaus', () => {
		const f = new Fahrten();
		steht(f, 0, 60);
		const eins = f.losgeschickt(TOR, 'zu', 1000);
		eins.gescheitert = true;
		expect([muss(f, 1200), f.vielleicht(TOR, 1200)]).toEqual([[true, true], true]);
		zu(f, 1500, 55);
		expect(muss(f, 1600), 'Er fährt wirklich').toEqual([true, false]);
	});
	it('hielt ihn eben jemand an und schickte Hus ihn danach wieder los, zählt dieser Auftrag, nicht was er noch von der Fahrt davor sagt. Sonst hieße es beim Zweiten „ja“, und der Auftrag scheitert', () => {
		const f = new Fahrten();
		zu(f, 0, 90);
		stopp(f, 2000);
		const neu = f.losgeschickt(TOR, 'zu', 3300);
		zu(f, 3500, 70);
		expect(f.erledigt(TOR, 'zu', 3600)).toBe(neu);
		neu.gescheitert = true;
		expect(muss(f, 3700)[1]).toBe(true);
		expect(muss(f, 5100)[1], 'Das „Stopp“ half nichts, er fährt weiter').toBe(false);
	});
	it('fuhr ihn nach einem „Stopp“ jemand am Taster los, fährt er schon', () => {
		const f = new Fahrten();
		steht(f, 0, 80);
		stopp(f, 1000);
		zu(f, 1500, 80);
		expect(muss(f, 1600)[1]).toBe(false);
	});
	it('zum Öffnen auch keinen, der nie sagt, dass er fährt: Er ist offen, und der zweite Impuls führe ihn zu. Schickte Hus ihn danach zurück, muss es ihn auch wieder herschicken', () => {
		const f = new Fahrten();
		f.gemeldet(TOR, 'closed', null, 0);
		f.losgeschickt(TOR, 'auf', 1000);
		f.gemeldet(TOR, 'open', null, 1500);
		expect([1600, 9000, 60_000].map((um) => muss(f, um)[0])).toEqual([false, false, false]);
		f.losgeschickt(TOR, 'zu', 61_000);
		expect(muss(f, 61_500)[0]).toBe(true);
	});
});

describe('Die Nummer der letzten Fahrt', () => {
	it('verrät, dass er losfuhr und wieder steht, auch wenn die Seite beides in einer Meldung erfährt', () => {
		const f = new Fahrten();
		steht(f, 0, 100);
		const { nach } = f.losgeschickt(TOR, 'zu', 1000);
		expect(f.nummer(TOR), 'Noch rührt er sich nicht').toBe(nach);
		zu(f, 1500, 99);
		expect(stopp(f, 1600)).toMatchObject({ nach, meldet: true });
		f.gemeldet(TOR, 'unavailable', null, 1650);
		expect(f.nummer(TOR), 'Er schweigt mittendrin, losgefahren ist er').toBe(nach! + 0.5);
		steht(f, 1700, 95);
		expect(f.nummer(TOR)).toBe(nach! + 1);
	});
	it('zählt beim Umlenken erst die Fahrt danach, und fährt er schon dorthin, die von jetzt', () => {
		const f = new Fahrten();
		f.gemeldet(TOR, 'opening', 40, 0);
		const { nach } = f.losgeschickt(TOR, 'zu', 500);
		expect(f.nummer(TOR), 'Noch die alte').toBe(nach! - 0.5);
		steht(f, 900, 45);
		expect(f.nummer(TOR)).toBe(nach);
		zu(f, 1200, 45);
		expect(f.nummer(TOR)).toBe(nach! + 0.5);
		expect(f.losgeschickt(TOR, 'zu', 1300).nach).toBe(nach);
	});
	it('geht auch weiter, wenn es zu einer nicht kam, weil Ben ihn gleich zurückschickte: Sonst wartete Annas Seite darauf. Steht noch eine aus, bleibt sie', () => {
		const nach = (stand: string, pos: number) => {
			const f = new Fahrten();
			steht(f, 0, 60);
			const annas = f.losgeschickt(TOR, 'zu', 1000);
			f.losgeschickt(TOR, 'auf', 1200);
			f.gemeldet(TOR, stand, pos, 5000);
			return f.nummer(TOR) - annas.nach!;
		};
		expect([nach('open', 100), nach('closed', 0)]).toEqual([1, 0]);
	});
	it('und wenn jemand anhielt, was Ben eben noch losschickte', () => {
		const f = new Fahrten();
		zu(f, 0, 80);
		const bens = f.losgeschickt(TOR, 'auf', 1000);
		stopp(f, 1200);
		steht(f, 1900, 70);
		expect([f.nummer(TOR), f.vielleicht(TOR, 2000)]).toEqual([bens.nach! + 1, false]);
	});
	it('gibt es nach einem Neustart nicht noch einmal: Auch die erste Fahrt danach kommt nach allen davor. Und wer schon da steht, fährt keine', () => {
		const [vorher, nachher] = [new Fahrten(1_000_000), new Fahrten(2_000_000)];
		for (const um of [1_000_100, 1_000_300]) zu(vorher, um), steht(vorher, um + 100);
		steht(nachher, 2_000_100);
		expect(nachher.losgeschickt(TOR, 'zu', 2_000_200).nach).toBeGreaterThan(vorher.nummer(TOR));
		expect(stopp(nachher, 2_000_300).nach).toBeGreaterThan(vorher.nummer(TOR));
		zu(nachher, 2_000_400);
		steht(nachher, 2_001_000, 100);
		expect(nachher.losgeschickt(TOR, 'auf', 2_002_000).nach).toBe(null);
	});
});

describe('Sagt er nach einer Fahrt „unknown“,', () => {
	it('und wusste es schon davor nicht, wie manches Relais ohne Kalibrierung, steht er danach. Sonst ginge das nächste „Öffnen“ nie mehr hinaus: Es sähe aus, als führe er noch', async () => {
		const f = new Fahrten();
		f.gemeldet(TOR, 'unknown', null, 0);
		const l = f.losgeschickt(TOR, 'auf', 1000);
		f.gemeldet(TOR, 'opening', null, 1500);
		expect(stand(f, 20_000)).toEqual([true, false]);
		f.gemeldet(TOR, 'unknown', null, 21_000);
		expect([stand(f, 21_100), await bekannt(l.los), await bekannt(l.ausgang)]).toEqual([[false, true], true, 'stumm']);
		// Vielleicht hat es inzwischen jemand mit dem Handsender geschlossen.
		expect(f.erledigt(TOR, 'auf', 60_000)).toBe(null);
	});
	it.each([['closed', 0, 'auf', 'opening', 'open', 100, 'oben'], ['open', 100, 'zu', 'closing', 'closed', 0, 'zu']] as const)('und wusste es davor („%s“), ist das nur eine Lücke: Er fährt vielleicht weiter, „Stopp“ geht hinaus, und wie es ausgeht, steht erst danach fest', async (davor, pos, wunsch, faehrt, danach, am_ende, ende) => {
		const f = new Fahrten();
		f.gemeldet(TOR, davor, pos, 0);
		const l = f.losgeschickt(TOR, wunsch, 1000);
		f.gemeldet(TOR, faehrt, 50, 1500);
		const nummer = f.nummer(TOR);
		f.gemeldet(TOR, 'unknown', null, 3000);
		expect([stand(f, 3100), await bekannt(l.ausgang), f.nummer(TOR)]).toEqual([[true, false], 'offen', nummer]);
		const s = stopp(f, 3200);
		expect([s.neu, s.meldet]).toEqual([true, true]);
		f.gemeldet(TOR, faehrt, 40, 7000);
		f.gemeldet(TOR, danach, am_ende, 12_000);
		expect([stand(f, 12_100), await bekannt(l.ausgang), f.nummer(TOR)]).toEqual([[false, true], ende, nummer + 0.5]);
	});
	it('auch ohne dass er vor dem Ende noch einmal sagt, dass er fährt', async () => {
		const f = new Fahrten();
		steht(f, 0, 100);
		const l = f.losgeschickt(TOR, 'zu', 1000);
		for (const [s, um] of [['closing', 1500], ['unknown', 3000], ['closed', 9000]] as const) f.gemeldet(TOR, s, null, um);
		expect(await bekannt(l.ausgang)).toBe('zu');
	});
	it('glaubt Hus es höchstens so lange, wie eine Fahrt dauert: Sonst wäre ein Tor, das unterwegs stehen blieb, für immer unterwegs', async () => {
		const f = new Fahrten();
		steht(f, 0, 100);
		const l = f.losgeschickt(TOR, 'zu', 1000);
		zu(f, 1500);
		f.gemeldet(TOR, 'unknown', null, 3000);
		expect([!!f.erledigt(TOR, 'zu', 77_000), stand(f, 77_900)]).toEqual([true, [true, false]]);
		expect([stand(f, 78_100), await bekannt(l.ausgang), f.erledigt(TOR, 'zu', 78_200)]).toEqual([[false, true], 'stumm', null]);
	});
	it('nach „unavailable“ heißt es das nicht: Dann startet dort vielleicht nur etwas neu', () => {
		for (const davor of ['open', 'unknown']) {
			const f = new Fahrten();
			f.gemeldet(TOR, davor, null, 0);
			zu(f, 100);
			for (const s of ['unavailable', 'unknown']) f.gemeldet(TOR, s, null, 500);
			expect(stand(f, 1000), davor).toEqual([true, false]);
		}
	});
	it('Meldet er sich gar nicht („unavailable“), wartet Hus, bis er wieder da ist', () => {
		const f = new Fahrten();
		zu(f, 0);
		f.gemeldet(TOR, 'unavailable', null, 500);
		expect(stand(f, 200_000)).toEqual([true, false]);
	});
});

describe('Nimmt Home Assistant den Stand nur an,', () => {
	const meldet = (f: Fahrten, s: string, um: number) => f.gemeldet(TOR, s, null, um, true);
	it('heißt „offen“ nicht, dass er oben ist: „Öffnen“ geht trotzdem hinaus, und wie es ausging, weiß niemand', async () => {
		const f = new Fahrten();
		meldet(f, 'open', 0);
		expect(f.erledigt(TOR, 'auf', 100)).toBe(null);
		const l = f.losgeschickt(TOR, 'auf', 1000);
		// Das sagt Home Assistant sofort, ohne dass sich etwas bewegt haben muss.
		meldet(f, 'open', 1010);
		expect([f.vielleicht(TOR, 1500), await bekannt(l.ausgang)]).toEqual([true, 'offen']);
		expect([f.vielleicht(TOR, 77_000), await bekannt(l.los), await bekannt(l.ausgang)]).toEqual([false, false, 'stumm']);
	});
	it('auch „geschlossen“ heißt nicht, dass er zu ist', async () => {
		const f = new Fahrten();
		meldet(f, 'open', 0);
		const l = f.losgeschickt(TOR, 'zu', 1000);
		meldet(f, 'closed', 1010);
		expect([await bekannt(l.ausgang), f.geht_auf(TOR, 1100)]).toEqual(['offen', null]);
	});
	it('meldet er wenigstens, dass er fährt, stimmt das, und danach steht er. Wo, bleibt offen', async () => {
		const f = new Fahrten();
		const l = f.losgeschickt(TOR, 'zu', 1000);
		meldet(f, 'closing', 1500);
		expect([stand(f, 30_000), await bekannt(l.los)]).toEqual([[true, false], true]);
		meldet(f, 'closed', 31_000);
		expect([stand(f, 31_100), await bekannt(l.ausgang)]).toEqual([[false, true], 'stumm']);
	});
	it('gleich noch einmal dasselbe geht nicht hinaus: Manches Tor kennt nur einen Impuls und hielte damit an', () => {
		const f = new Fahrten();
		meldet(f, 'closed', 0);
		f.losgeschickt(TOR, 'auf', 1000);
		meldet(f, 'open', 1010);
		expect([!!f.erledigt(TOR, 'auf', 2000), !!f.erledigt(TOR, 'zu', 2000), !!f.erledigt(TOR, 'auf', 7000)]).toEqual([true, false, false]);
	});
});
