/** Der kurze Zwischenspeicher: Wer dasselbe fragt, bekommt dieselbe Antwort, auch solange sie noch unterwegs ist. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { gemerkt } from '#lib/server/abruf';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const warten = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Eine Frage, die sich von Hand beantworten lässt, und wie oft sie gestellt wurde. */
function frage() {
	const offen: { ok: (w: string) => void; nein: (f: Error) => void }[] = [];
	return { offen, stellen: () => new Promise<string>((ok, nein) => offen.push({ ok, nein })) };
}

it('dauert die Antwort länger, als sie gilt, teilen sich alle die laufende', async () => {
	const f = frage();
	const erste = gemerkt('langsam', f.stellen, 10);
	await warten(30);
	const zweite = gemerkt('langsam', f.stellen, 10);
	expect(f.offen).toHaveLength(1);
	f.offen[0].ok('da');
	expect(await Promise.all([erste, zweite])).toEqual(['da', 'da']);
	// Sie galt ab dem Fragen, nicht ab der Antwort: Jetzt ist sie alt.
	void gemerkt('langsam', f.stellen, 10);
	expect(f.offen).toHaveLength(2);
	f.offen[1].ok('neu');
});

it('scheitert sie, erfahren es alle, die warten, und der Nächste fragt neu', async () => {
	const f = frage();
	const a = gemerkt('stoerung', f.stellen, 10);
	await warten(30);
	const b = gemerkt('stoerung', f.stellen, 60_000);
	expect(f.offen).toHaveLength(1);
	f.offen[0].nein(new Error('weg'));
	await expect(a).rejects.toThrow('weg');
	await expect(b).rejects.toThrow('weg');
	const c = gemerkt('stoerung', f.stellen, 60_000);
	expect(f.offen).toHaveLength(2);
	f.offen[1].ok('wieder da');
	expect([await c, await gemerkt('stoerung', f.stellen, 60_000)]).toEqual(['wieder da', 'wieder da']);
	expect(f.offen).toHaveLength(2);
});

it('eine schnelle Antwort gilt so lange wie bisher', async () => {
	let n = 0;
	const holen = () => Promise.resolve(++n);
	expect([await gemerkt('schnell', holen, 40), await gemerkt('schnell', holen, 40)]).toEqual([1, 1]);
	await warten(60);
	expect(await gemerkt('schnell', holen, 40)).toBe(2);
});
