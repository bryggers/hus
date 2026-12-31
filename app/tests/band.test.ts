/** Was ein Finger auf einem Band tut (lib/band.ts): Farbe und Weißton gehen beim Ziehen mit, Lamellen erst beim Loslassen. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { am_band } from '#lib/band';

let ging: string[];
let zu_sehen: (number | null)[];
let lage: number;
beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2027-01-12T14:00:00+01:00') });
	[ging, zu_sehen, lage] = [[], [], 0];
});
afterEach(() => void vi.useRealTimers());

const band = (takt: number) => am_band({ takt, hier: () => lage, zeigen: (n) => void zu_sehen.push(n), beginnen: () => void ging.push('beginnt'), stellen: (n) => void ging.push(`${n}`), abbrechen: () => void ging.push('abgebrochen') });
/** Zehn Schritte je hundert Millisekunden. */
function ziehen(b: ReturnType<typeof am_band>) {
	b.greift();
	for (let i = 1; i <= 10; i++) {
		lage = i / 10;
		vi.advanceTimersByTime(100);
		b.bewegt();
	}
}

it('beim Ziehen geht alle paar Augenblicke etwas hinaus, und am Ende, wo der Finger losließ', () => {
	const b = band(450);
	ziehen(b);
	b.los();
	expect([ging, zu_sehen.length, zu_sehen.at(-1)]).toEqual([['beginnt', '0.5', '1', '1'], 11, null]);
});
it('erst beim Loslassen: Dazwischen folgt nur der Griff dem Finger', () => {
	const b = band(Infinity);
	ziehen(b);
	expect(ging).toEqual(['beginnt']);
	b.los();
	expect(ging).toEqual(['beginnt', '1']);
});
it('ein Tipp stellt dorthin, und mitten darin abgebrochen ist es wieder wie davor, wenn schon etwas hinausging', () => {
	lage = 0.3;
	band(450).nichts(true);
	expect(ging).toEqual(['0.3']);
	for (const [takt, ab] of [[450, true], [Infinity, false]] as const) {
		ging = [];
		const b = band(takt);
		ziehen(b);
		b.nichts(false);
		expect([ging.at(-1) === 'abgebrochen', zu_sehen.at(-1)], String(takt)).toEqual([ab, null]);
	}
});
it('wer nur ansetzt und nicht zieht, ändert nichts', () => {
	band(450).nichts(false);
	expect(ging).toEqual([]);
});
