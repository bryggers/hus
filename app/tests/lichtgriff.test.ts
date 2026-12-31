/** Was ein Finger an einer Ecke oder einem Regler tut: Das Verhältnis der Lampen übersteht Ziehen, Aus und wieder An. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Geraet } from '#lib/haus';
import { lichtgriff } from '#lib/lichtgriff';
import { dimmbar, stand, takt } from '#lib/raumlicht';
import type { Auftrag } from '#lib/vorab';
import { g } from './hilfe';
import { GEDULD, gewuerfelt } from './zufall';

beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-29T18:00:00+01:00') }));
afterEach(() => void vi.useRealTimers());
const spaeter = (s: number) => vi.setSystemTime(Date.now() + s * 1000);

let nr = 0;
/**
 * Lampen, die tun, was man ihnen sagt, wie Home Assistant: Ohne Angabe brennen sie so hell wie zuletzt. `true` und `false`: Diese kann nur
 * an und aus. `traege`: Angemacht sagt sie erst nach `melden()`, wie hell sie ist.
 */
function haus(hell: Record<string, number | boolean | null>, { alle = false, traege = false } = {}) {
	const id = `ecke:raum/${++nr}`;
	const zuletzt = new Map<string, number>(Object.entries(hell).map(([k, w]) => [k, Number(w ?? 80)]));
	let l: Geraet[] = Object.entries(hell).map(([k, w]) => g(k, 'licht', typeof w === 'boolean' ? { dimmbar: false, an: w } : { dimmbar: true, an: w !== null, hell: w }));
	const auftraege: Auftrag[] = [];
	const setzen = (k: string, w: number | true | null) => {
		if (typeof w === 'number' && w) zuletzt.set(k, w);
		l = l.map((x) => (x.id !== k ? x : { ...x, an: !!w, hell: !w || !x.dimmbar || (w === true && traege) ? null : w === true ? zuletzt.get(k)! : w, seit: !!x.an === !!w ? x.seit : Date.now() / 1000 }));
	};
	const tun = (a: Auftrag) => {
		auftraege.push(a);
		for (const k of a.werte ? Object.keys(a.werte) : (a.ziele ?? [a.id])) setzen(k, a.werte ? a.werte[k] : a.was === 'hell' ? (a.wert ?? null) : a.was === 'an' ? true : null);
	};
	const live = { tun, uhrzeit: () => new Date() };
	const hand = lichtgriff(() => id, () => (alle ? [l] : l.map((x) => [x])), live, alle);
	return {
		hand,
		/** Der Regler einer einzelnen Lampe daraus, wie im Blatt der Ecke. */
		einzeln: (k: string) => lichtgriff(() => k, () => [l.filter((x) => x.id === k)], live, true),
		auftraege,
		setzen,
		melden: () => (l = l.map((x) => (x.an && x.dimmbar ? { ...x, hell: x.hell ?? zuletzt.get(x.id)! } : x))),
		weg: (k: string) => (l = l.map((x) => (x.id === k ? { ...x, weg: true } : x))),
		da: (k: string) => (l = l.map((x) => (x.id === k ? { ...x, weg: false } : x))),
		jetzt: () => Object.fromEntries(l.map((x) => [x.id, x.dimmbar ? (x.an ? x.hell : 0) : !!x.an])),
		stand: () => stand(l.map((x) => [x])),
		dimmbar: () => dimmbar(l.map((x) => [x]))
	};
}
const ziehen = (h: ReturnType<typeof haus>, ...werte: number[]) => {
	h.hand.beginnen();
	for (const w of werte) h.hand.stellen(w);
	h.hand.fertig();
};

describe('Ziehen', () => {
	it('rechnet immer vom Anfang: Zwischenwerte verschieben das Verhältnis nicht, auch nicht ganz unten', () => {
		const h = haus({ a: 90, b: 45, c: 9 });
		ziehen(h, 40, 12, 3, 1, 7, 30, 48);
		expect(h.jetzt()).toEqual({ a: 90, b: 45, c: 9 });
		ziehen(h, 24);
		expect(h.jetzt()).toEqual({ a: 45, b: 23, c: 5 });
	});
	it('auf 0 gehen alle aus, und danach kommen sie im selben Verhältnis wieder', () => {
		const h = haus({ a: 80, b: 40, c: null });
		ziehen(h, 30, 0);
		expect(h.jetzt()).toEqual({ a: 0, b: 0, c: 0 });
		ziehen(h, 30);
		expect(h.jetzt(), 'Was aus war, bleibt aus').toEqual({ a: 40, b: 20, c: 0 });
	});
	it('sagt, was dasteht, wenn der Finger dort ist', () => {
		const h = haus({ a: 80, b: 40 });
		expect([h.hand.nachher(30), h.hand.nachher(0), h.hand.nachher(100)]).toEqual([30, 0, 100]);
	});
	it('fiel eine aus und kommt aus zurück, bleibt sie aus', () => {
		const h = haus({ a: 60, b: 30, c: 90 });
		ziehen(h, 40);
		h.weg('c');
		ziehen(h, 20);
		h.setzen('c', null);
		h.da('c');
		ziehen(h, 40);
		expect(h.jetzt()).toEqual({ a: 53, b: 27, c: 0 });
		const k = haus({ a: 60, b: 30, c: 90 });
		ziehen(k, 40);
		k.weg('c');
		k.hand.schalten();
		k.hand.schalten();
		k.setzen('c', null);
		k.da('c');
		ziehen(k, 15);
		expect(k.jetzt(), 'Auch nach Aus und An').toEqual({ a: 20, b: 10, c: 0 });
	});
	it('mitten im Ziehen meldet sich eine nicht mehr: Für die anderen geht es weiter', () => {
		const h = haus({ a: 80, b: 40 });
		h.hand.beginnen();
		h.weg('b');
		h.hand.stellen(30);
		expect(h.jetzt().a).toBe(40);
	});
	it('mit Pfeiltasten geht es ohne Finger, jeder Schritt vom Stand davor', () => {
		const h = haus({ a: 50 });
		h.hand.stellen(55);
		h.hand.stellen(60);
		expect([h.jetzt(), h.auftraege.at(-1)]).toEqual([{ a: 60 }, { id: 'a', was: 'hell', wert: 60 }]);
	});
	it('das System nahm den Finger weg: Es ist wieder wie davor, und ohne Zwischenwert geht nichts hinaus', () => {
		const h = haus({ a: 60, b: null, stern: true });
		h.hand.beginnen();
		h.hand.abbrechen();
		expect(h.auftraege).toEqual([]);
		h.hand.beginnen();
		h.hand.stellen(20);
		h.hand.stellen(0);
		h.hand.abbrechen();
		expect(h.jetzt()).toEqual({ a: 60, b: 0, stern: true });
		for (const w of [9, 60]) ziehen(h, w);
		expect(h.jetzt(), 'Und das Verhältnis gilt weiter').toEqual({ a: 60, b: 0, stern: true });
	});
	it('zurück geht dabei nur, was von hier etwas bekam: Eine, die inzwischen jemand anmachte, bleibt an', () => {
		const h = haus({ a: 60, b: null });
		h.hand.beginnen();
		h.hand.stellen(20);
		h.setzen('b', 70);
		h.hand.abbrechen();
		expect(h.jetzt()).toEqual({ a: 60, b: 70 });
	});
	it('aus dem Dunkeln hochgezogen und abgebrochen: Es ist wieder aus, und ein Tipp bringt das Licht von vorher', () => {
		const h = haus({ a: 60, b: 30, stern: true });
		h.hand.schalten();
		h.hand.beginnen();
		h.hand.stellen(7);
		h.hand.abbrechen();
		expect(h.jetzt()).toEqual({ a: 0, b: 0, stern: false });
		h.hand.schalten();
		expect(h.jetzt()).toEqual({ a: 60, b: 30, stern: true });
	});
});

describe('Herunter und wieder herauf ergibt dasselbe Licht', () => {
	const ANFANG = { a: 60, b: 30, c: 90 };
	it('auch in mehreren Zügen, über ganz dunkel und ganz hell', () => {
		const h = haus(ANFANG);
		for (const w of [10, 60, 100, 60, 1, 60, 85, 3, 60]) ziehen(h, w);
		expect(h.jetzt()).toEqual(ANFANG);
	});
	it('mit schnellen Pfeiltasten', () => {
		const h = haus(ANFANG);
		for (let w = 55; w >= 5; w -= 5) h.hand.stellen(w);
		for (let w = 10; w <= 60; w += 5) h.hand.stellen(w);
		expect(h.jetzt()).toEqual(ANFANG);
	});
	it('nach „aus“ und „an“, bevor eine Lampe gesagt hat, wie hell sie ist', () => {
		const h = haus({ a: 80, b: 40 }, { traege: true });
		h.hand.schalten();
		h.hand.schalten();
		expect([h.jetzt(), h.hand.steht()], 'Da steht, wie es vorher war').toEqual([{ a: null, b: null }, 60]);
		ziehen(h, 30);
		expect(h.jetzt()).toEqual({ a: 40, b: 20 });
	});
	it('auch wenn die Lampen etwas anderes melden, als ihnen gesagt wurde', () => {
		const h = haus(ANFANG);
		ziehen(h, 20);
		for (const [k, w] of Object.entries(h.jetzt())) h.setzen(k, (w as number) + (k === 'b' ? 1 : -1));
		ziehen(h, 60);
		expect(h.jetzt()).toEqual(ANFANG);
	});
	it('auch mit ganz schwachen neben einer hellen', () => {
		const lichter: Record<string, number>[] = [{ a: 5, b: 5, c: 5, d: 100 }, { a: 2, b: 100 }, { a: 3, b: 3, c: 80 }];
		for (const anfang of lichter) for (const tief of [1, 2, 3, 100]) {
			const h = haus(anfang);
			const von = h.stand();
			ziehen(h, tief);
			ziehen(h, von);
			expect(h.jetzt(), `${JSON.stringify(anfang)} über ${tief}`).toEqual(anfang);
		}
	});
	it('gewürfelt, über bis zu vier Züge', { timeout: GEDULD }, () => gewuerfelt(1500, ({ ganz, mal }) => {
		const anfang = Object.fromEntries(Array.from({ length: ganz(2, 8) }, (_, k) => [`l${k}`, mal(2 / 3) ? ganz(1, 12) : ganz(40, 100)]));
		const h = haus(anfang);
		const von = h.stand();
		for (let z = ganz(1, 4); z; z--) ziehen(h, ganz(1, 100));
		ziehen(h, von);
		expect(h.jetzt()).toEqual(anfang);
	}));
	it('ganz dunkel zählt schon ein kleiner Unterschied, gleich nach dem Handgriff noch nicht', () => {
		for (const [danach, dann] of [[1, { a: 30, b: 30 }], [5, { a: 45, b: 15 }]] as const) {
			const h = haus({ a: 40, b: 40 });
			ziehen(h, 3);
			spaeter(danach);
			h.setzen('b', 1);
			ziehen(h, 30);
			expect(h.jetzt()).toEqual(dann);
		}
	});
	it('stellt eine Szene alles auf ganz hell oder ganz dunkel, gilt sie', () => {
		for (const [szene, ziel, dann] of [[[100, 100, 100], 50, [50, 50, 50]], [[5, 6, 5], 10, [9, 11, 9]]] as const) {
			const h = haus(ANFANG);
			ziehen(h, 40);
			Object.keys(ANFANG).forEach((k, i) => h.setzen(k, szene[i]));
			ziehen(h, ziel);
			expect(Object.values(h.jetzt())).toEqual(dann);
		}
	});
	it('stellt dazwischen jemand eine Lampe anders, gilt das neue Verhältnis', () => {
		const h = haus(ANFANG);
		ziehen(h, 30);
		h.setzen('b', 45);
		ziehen(h, 15);
		expect(h.jetzt()).toEqual({ a: 11, b: 17, c: 17 });
		h.setzen('c', null);
		ziehen(h, 28);
		expect(h.jetzt()).toEqual({ a: 22, b: 34, c: 0 });
	});
});

describe('Eine, die nur an und aus kann', () => {
	it('kommt nach dem Ziehen auf 0 mit zurück, auch im selben Zug', () => {
		const h = haus({ sofa: 80, stern: true });
		ziehen(h, 30, 0);
		expect(h.jetzt()).toEqual({ sofa: 0, stern: false });
		ziehen(h, 40);
		expect(h.jetzt()).toEqual({ sofa: 40, stern: true });
		ziehen(h, 0, 20);
		expect(h.jetzt()).toEqual({ sofa: 20, stern: true });
		h.hand.schalten();
		ziehen(h, 40);
		expect(h.jetzt()).toEqual({ sofa: 40, stern: true });
	});
	it('war sie aus, bleibt sie es', () => {
		const h = haus({ sofa: 80, stern: false });
		ziehen(h, 0);
		ziehen(h, 40);
		expect(h.jetzt()).toEqual({ sofa: 40, stern: false });
	});
	it('brennt nur sie, gibt es nichts zu dimmen, und dunkler ziehen macht nichts an', () => {
		const h = haus({ sofa: null, stern: true });
		expect([h.stand(), h.dimmbar()]).toEqual([100, false]);
		ziehen(h, 50);
		expect([h.jetzt(), h.auftraege]).toEqual([{ sofa: 0, stern: true }, []]);
	});
	it('und brannte nur sie, geht beim Hochziehen der Rest mit an', () => {
		const nur = haus({ sofa: null, stern: true });
		nur.hand.schalten();
		nur.hand.schalten();
		expect(nur.jetzt(), 'Mit einem Tipp nicht').toEqual({ sofa: 0, stern: true });
		const h = haus({ sofa: null, stern: true });
		h.hand.schalten();
		expect(h.dimmbar()).toBe(true);
		ziehen(h, 40);
		expect(h.jetzt()).toEqual({ sofa: 40, stern: true });
	});
});

describe('Tippen', () => {
	it('macht aus, und noch einmal nur an, was vorher brannte', () => {
		const h = haus({ a: 80, b: null, c: 20 });
		h.hand.schalten();
		expect([h.stand(), h.auftraege.at(-1)!.was]).toEqual([0, 'aus']);
		h.hand.schalten();
		expect(h.jetzt()).toEqual({ a: 80, b: 0, c: 20 });
	});
	it('ein Regler für mehrere macht immer alle an', () => {
		const h = haus({ a: 80, b: null }, { alle: true });
		h.hand.schalten();
		h.hand.schalten();
		expect(h.jetzt()).toEqual({ a: 80, b: 80 });
	});
	it('auch beim Hochziehen. Brennt schon eine, bleibt aus, was aus ist', () => {
		const h = haus({ a: 80, b: null }, { alle: true });
		ziehen(h, 40);
		expect(h.jetzt()).toEqual({ a: 40, b: 0 });
		h.hand.schalten();
		ziehen(h, 40);
		expect(h.jetzt()).toEqual({ a: 40, b: 40 });
		ziehen(h, 10);
		expect(h.jetzt(), 'Und danach gehen beide zusammen').toEqual({ a: 10, b: 10 });
		for (const w of [15, 20, 25]) h.hand.stellen(w);
		expect(h.jetzt()).toEqual({ a: 25, b: 25 });
	});
	it('auch eine, die beim Ausmachen fehlte', () => {
		const h = haus({ a: 80, b: 80 }, { alle: true });
		h.weg('b');
		h.hand.schalten();
		h.setzen('b', null);
		h.da('b');
		ziehen(h, 50);
		ziehen(h, 10);
		expect(h.jetzt()).toEqual({ a: 10, b: 10 });
	});
	it('gleich danach steht keine Zahl da, die niemand kennt', () => {
		const h = haus({ a: null, b: null }, { traege: true });
		h.hand.schalten();
		expect(h.hand.steht()).toBeNull();
		h.melden();
		expect(h.hand.steht()).toBe(80);
	});
	it('sagt eine nie, wie hell sie ist, kommt trotzdem nur wieder, was brannte', () => {
		const h = haus({ stumm: null, a: null }, { traege: true });
		h.setzen('stumm', true);
		h.hand.schalten();
		h.hand.schalten();
		expect([h.jetzt(), h.hand.steht()]).toEqual([{ stumm: null, a: 0 }, null]);
	});
	it('weiß niemand, was vorher brannte, geht alles an', () => {
		const h = haus({ a: null, b: null });
		h.hand.schalten();
		expect(h.auftraege).toEqual([{ id: expect.stringContaining('ecke:'), was: 'an', ziele: ['a', 'b'] }]);
	});
	it('steht gleich da, wie es zuletzt brannte, nicht wie vor dem Dimmen', () => {
		const h = haus({ a: 60, b: 30, c: 90 }, { traege: true });
		ziehen(h, 20);
		h.hand.schalten();
		h.hand.schalten();
		expect(h.hand.steht()).toBe(20);
		ziehen(h, 10);
		expect(h.jetzt()).toEqual({ a: 10, b: 5, c: 15 });
		h.hand.schalten();
		h.hand.schalten();
		h.melden();
		expect([h.hand.steht(), h.jetzt()]).toEqual([10, { a: 10, b: 5, c: 15 }]);
	});
	it('auf 0 gezogen, bringt ein Tipp das Licht von vor dem Ziehen, nicht den letzten Zwischenwert', () => {
		const h = haus({ a: 60, b: 30, stern: true, d: null });
		ziehen(h, 40, 12, 3, 0);
		h.hand.schalten();
		expect(h.jetzt()).toEqual({ a: 60, b: 30, stern: true, d: 0 });
		expect(h.auftraege.at(-1)!.werte, 'Der Stern geht nur an').toEqual({ a: 60, b: 30, stern: true });
		const eine = haus({ a: 60 }, { alle: true });
		ziehen(eine, 5, 0);
		eine.hand.schalten();
		expect(eine.auftraege.at(-1)).toEqual({ id: 'a', was: 'hell', wert: 60 });
	});
	it('und auch der einzelne Regler im Blatt, aber nur, solange es seitdem aus ist', () => {
		const h = haus({ a: 60, b: 30 });
		ziehen(h, 40, 12, 3, 0);
		h.einzeln('a').schalten();
		expect(h.jetzt()).toEqual({ a: 60, b: 0 });
		// Dunkler gestellt, aus und wieder an: Jetzt gilt, was die Lampe selbst weiß.
		h.einzeln('a').stellen(20);
		h.einzeln('a').schalten();
		h.einzeln('a').schalten();
		expect(h.jetzt()).toEqual({ a: 20, b: 0 });
		spaeter(3600);
		h.setzen('b', 45);
		h.setzen('b', null);
		h.einzeln('b').schalten();
		expect(h.jetzt(), 'Inzwischen hat sie jemand anders gestellt').toEqual({ a: 20, b: 45 });
	});
	it('auch aus dem Dunkeln hoch und wieder herunter: Danach gilt noch, was davor brannte', () => {
		const h = haus({ a: 60, b: 30, c: null });
		h.hand.schalten();
		ziehen(h, 20, 0);
		h.hand.schalten();
		expect(h.jetzt()).toEqual({ a: 60, b: 30, c: 0 });
	});
	it('nach „Alle aus“ auf derselben Seite auch', () => {
		const h = haus({ a: 60, b: null, c: 90 });
		ziehen(h, 30);
		spaeter(3600);
		h.setzen('b', 40);
		h.setzen('a', null);
		h.hand.merken();
		for (const k of ['a', 'b', 'c']) h.setzen(k, null);
		h.hand.schalten();
		expect(h.jetzt()).toEqual({ a: 0, b: 40, c: 36 });
	});
	it('hat inzwischen jemand anders an- und ausgemacht, geht alles an: Was davor von hier aus brannte, sagt dann nichts mehr', () => {
		const h = haus({ a: 80, b: null });
		h.hand.schalten();
		spaeter(3600);
		h.setzen('b', 50);
		spaeter(3600);
		h.setzen('b', null);
		h.hand.schalten();
		expect(h.jetzt()).toEqual({ a: 80, b: 50 });
		const dunkel = haus({ a: 80, b: 40 });
		ziehen(dunkel, 30);
		spaeter(3600);
		for (const k of ['a', 'b']) dunkel.setzen(k, null);
		ziehen(dunkel, 50);
		expect(dunkel.jetzt(), 'Und hochgezogen gleich hell').toEqual({ a: 50, b: 50 });
		const kurz = haus({ a: 80, b: 40, c: null });
		ziehen(kurz, 30);
		spaeter(3600);
		for (const k of ['a', 'b']) kurz.setzen(k, null);
		ziehen(kurz, 20, 0);
		kurz.hand.schalten();
		expect(kurz.jetzt().c, 'Auch nach einem kurzen Zug gilt nicht wieder das Alte').toBeGreaterThan(0);
	});
	it('meldet sich keine, geschieht nichts', () => {
		const h = haus({ a: 80 });
		h.weg('a');
		h.hand.schalten();
		h.hand.stellen(20);
		expect(h.auftraege).toEqual([]);
	});
});

it('viele Lampen auf einmal bekommen seltener einen Zwischenwert', () => expect([1, 5, 8, 20].map(takt)).toEqual([450, 450, 480, 1200]));
