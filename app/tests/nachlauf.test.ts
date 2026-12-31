/** Antippen, was erst nach kurzer Ruhe hinausgeht (lib/nachlauf.ts), etwa das Ziel einer Heizung. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nachlauf } from '#lib/nachlauf';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('Wer mehrmals tippt,', () => {
	const los = () => {
		const hinaus: number[] = [];
		const n = nachlauf(700);
		return { hinaus, n, tippen: (wert: number) => n.spaeter(() => hinaus.push(wert)) };
	};
	it('schickt erst, wenn der Finger ruht, und nur den letzten Wert', () => {
		const { hinaus, tippen } = los();
		for (const wert of [21.5, 22, 22.5]) {
			tippen(wert);
			vi.advanceTimersByTime(600);
		}
		expect(hinaus).toEqual([]);
		vi.advanceTimersByTime(100);
		expect(hinaus).toEqual([22.5]);
	});
	it('und dann weitergeht, schickt es gleich und nur einmal', () => {
		const { hinaus, n, tippen } = los();
		tippen(22);
		n.jetzt();
		expect(hinaus).toEqual([22]);
		n.jetzt();
		vi.advanceTimersByTime(5000);
		expect(hinaus).toEqual([22]);
	});
	it('kann danach weitertippen', () => {
		const { hinaus, n, tippen } = los();
		tippen(22);
		n.jetzt();
		tippen(23);
		vi.advanceTimersByTime(700);
		expect(hinaus).toEqual([22, 23]);
	});
	it('nichts getippt, nichts geschickt', () => {
		const { hinaus, n } = los();
		n.jetzt();
		expect([hinaus, vi.getTimerCount()]).toEqual([[], 0]);
	});
});
