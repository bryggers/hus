/** Regler, die erst nach kurzem Halten greifen (lib/halten.ts). In WebKit und Chromium mit dem Finger geprobt ist components/Rolllaeden.svelte. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Halten, HALTEN_MS, RUHIG_PX } from '#lib/halten';

const an = (clientX: number, clientY: number, pointerType = 'touch') => ({ pointerType, clientX, clientY });
let [griffe, abbrueche] = [0, 0];
let seite: EventTarget;
let aufhoeren: () => void;
let h: Halten;
const rollt = () => seite.dispatchEvent(new Event('scroll'));
const finger = (isPrimary: boolean) => seite.dispatchEvent(Object.assign(new Event('pointerdown'), { isPrimary }));
beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2026-12-25T18:00:00+01:00') });
	[griffe, abbrueche] = [0, 0];
	seite = new EventTarget();
	h = new Halten({ greift: () => griffe++, abbruch: () => abbrueche++ });
	aufhoeren = h.mithoeren(seite);
});
afterEach(() => vi.useRealTimers());

describe('Mit dem Finger', () => {
	it('zählt beim Vorhang nur der Weg zur Seite ab dem Greifen', () => {
		h.runter(an(25, 50));
		expect(h.bewegt(an(28, 50), 'waagerecht')).toBeNull();
		vi.advanceTimersByTime(HALTEN_MS);
		expect(h.bewegt(an(5, 85), 'waagerecht')).toBe(-23);
	});
	it('greift er, wenn der Finger kurz ruht, und folgt ihm dann', () => {
		h.runter(an(50, 300));
		vi.advanceTimersByTime(HALTEN_MS - 1);
		expect([griffe, h.bewegt(an(50, 300))]).toEqual([0, null]);
		vi.advanceTimersByTime(1);
		expect(griffe).toBe(1);
		expect([h.bewegt(an(50, 380)), h.bewegt(an(90, 260))]).toEqual([80, -40]);
	});
	it.each([['nach oben', 0, -1], ['nach unten', 0, 1], ['zur Seite', 1, 0], ['schräg', 0.7, 0.7]])('wer gleich %s zieht, scrollt, auch wenn der Finger danach stehen bleibt', (_, x, y) => {
		h.runter(an(50, 300));
		vi.advanceTimersByTime(60);
		expect(h.bewegt(an(50 + x * 20, 300 + y * 20))).toBeNull();
		vi.advanceTimersByTime(2000);
		expect([griffe, h.bewegt(an(50 + x * 90, 300 + y * 90))]).toEqual([0, null]);
	});
	it('zittern darf er dabei, und verstellt ist davon nichts: Es zählt ab dort, wo er beim Greifen ist', () => {
		h.runter(an(50, 300));
		for (const [x, y] of [[52, 303], [47, 298], [50, 300 + RUHIG_PX]]) {
			vi.advanceTimersByTime(50);
			h.bewegt(an(x, y));
		}
		vi.advanceTimersByTime(50);
		expect(griffe).toBe(1);
		expect([h.bewegt(an(50, 309)), h.bewegt(an(50, 288))]).toEqual([1, -20]);
	});
	it('auch was daneben sofort greift, etwa das Band für die Lamellen, kann fragen, ob die Seite eben noch rollte', () => {
		expect(h.rollt()).toBe(false);
		rollt();
		vi.advanceTimersByTime(100);
		expect(h.rollt()).toBe(true);
		vi.advanceTimersByTime(100);
		expect(h.rollt()).toBe(false);
	});
	it('ein kurzer Tipp greift nicht, und nach einem Abbruch auch später nichts', () => {
		h.runter(an(50, 300));
		vi.advanceTimersByTime(120);
		h.los();
		vi.advanceTimersByTime(2000);
		expect(griffe).toBe(0);
	});
	it('hält er eine rollende Seite an, ist der Regler darunter nicht gemeint, danach schon', () => {
		rollt();
		vi.advanceTimersByTime(30);
		h.runter(an(50, 300));
		vi.advanceTimersByTime(2000);
		expect([griffe, h.bewegt(an(50, 200))]).toEqual([0, null]);
		h.los();
		h.runter(an(50, 300));
		vi.advanceTimersByTime(HALTEN_MS);
		expect(griffe).toBe(1);
	});
	it('rollt die Seite, während er wartet, greift nichts. Hat er ihn schon, lässt ihn das nicht los', () => {
		h.runter(an(50, 300));
		rollt();
		vi.advanceTimersByTime(2000);
		expect(griffe).toBe(0);
		h.runter(an(50, 300));
		vi.advanceTimersByTime(HALTEN_MS);
		rollt();
		expect(h.bewegt(an(50, 340))).toBe(40);
	});
	it('ein zweiter Finger irgendwo auf der Seite bricht ab, vor dem Greifen und danach', () => {
		h.runter(an(50, 300));
		finger(false);
		vi.advanceTimersByTime(2000);
		expect([griffe, abbrueche, h.bewegt(an(50, 340))]).toEqual([0, 1, null]);
		finger(true);
		h.runter(an(50, 300));
		vi.advanceTimersByTime(HALTEN_MS);
		expect(h.bewegt(an(50, 340))).toBe(40);
		finger(false);
		expect([griffe, abbrueche, h.bewegt(an(50, 380))]).toEqual([1, 2, null]);
	});
	it('ein Stift zählt wie ein Finger: Auch mit ihm scrollt man', () => {
		h.runter(an(50, 300, 'pen'));
		expect(h.bewegt(an(50, 340, 'pen'))).toBeNull();
	});
	it('ist die Seite zu, greift nichts mehr, und niemand hört noch mit', () => {
		h.runter(an(50, 300));
		aufhoeren();
		finger(false);
		vi.advanceTimersByTime(2000);
		expect([griffe, abbrueche]).toEqual([0, 0]);
	});
});

it('Mit der Maus greift er sofort, auch gleich nach dem Rollen, und ohne eigenes Zeichen', () => {
	rollt();
	h.runter(an(50, 300, 'mouse'));
	expect(h.bewegt(an(50, 301, 'mouse'))).toBe(1);
	vi.advanceTimersByTime(2000);
	expect(griffe).toBe(0);
	h.los();
	expect(h.bewegt(an(50, 340, 'mouse'))).toBeNull();
});
