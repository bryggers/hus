/** Tagesgrenze, Zeitumstellung und Messwerte, wie sie kein Zähler schicken sollte. */
import { describe, expect, it } from 'vitest';
import { achse, eimer, laeufe, wer_zieht, type Kurve } from '#lib/strom';
import { balken, stunden, zeichnen } from '#lib/stromgraph';
import { tag_name, tag_plus, tag_schluessel, zeitpunkt } from '#lib/zeit';

const kurve = (start: string, n: number, schritt = 60, werte: Partial<Kurve> = {}): Kurve => {
	const l = Array<number | null>(n).fill(500);
	return { bereich: 'tag', start: Date.parse(start) / 1000, schritt, n, min: l, max: l, sonne: l.map(() => null), spuren: [], spur_schritt: 60, summen: { sonne: 0, bezug: 0, einspeisung: 0 }, ...werte };
};
const doppelte = <T>(l: T[]) => l.filter((x, i) => l.indexOf(x) !== i);

describe('Wenn die Uhr umgestellt wird', () => {
	it('hat jede Stunde in der Tabelle ihren eigenen Namen, auch wenn es zweimal zwei Uhr ist: Sonst bricht „Energie“ ab', () => {
		const herbst = stunden(kurve('2027-10-31T00:00:00+02:00', 25 * 60));
		expect(herbst).toHaveLength(25);
		expect(doppelte(herbst.map((s) => s.ab))).toEqual([]);
		expect(herbst.slice(1, 5).map((s) => s.ab)).toEqual(['01:00', '02:00', '02:00 Winterzeit', '03:00']);
		// Zwölf Stunden, die darüber hinweggehen: die Seite, wie sie am Sonntagmorgen aufgeht.
		expect(doppelte(stunden(kurve('2027-10-30T22:10:00+02:00', 1440, 30)).map((s) => s.ab))).toEqual([]);
		expect(stunden(kurve('2027-03-28T00:00:00+01:00', 23 * 60)).slice(1, 3).map((s) => s.ab)).toEqual(['01:00', '03:00']);
	});
	it('ist „morgen“ der nächste Tag, auch in der Nacht vor dem kurzen, und „gestern“ der letzte', () => {
		const kurz_vor = new Date('2027-03-27T23:30:00+01:00');
		expect(tag_plus(tag_schluessel(kurz_vor), 1)).toBe('2027-03-28');
		const danach = new Date('2027-03-29T00:30:00+02:00');
		expect(tag_name(new Date('2027-03-28T14:00:00+02:00'), danach)).toBe('Gestern');
		expect(zeitpunkt(new Date('2027-03-27T23:30:00+01:00'), danach)).toBe('Sa., 27.\u00a0März, 23:30');
		// Der lange Tag im Herbst.
		expect(tag_name(new Date('2027-10-31T00:10:00+02:00'), new Date('2027-11-01T00:20:00+01:00'))).toBe('Gestern');
	});
	it('rechnet über Monats- und Jahresende', () => {
		expect([tag_plus('2026-12-31', 1), tag_plus('2027-03-01', -1), tag_plus('2028-02-28', 1)]).toEqual(['2027-01-01', '2027-02-28', '2028-02-29']);
	});
});

describe('Unsinnige Messwerte', () => {
	it('ein Ausreißer, wie ihn mancher Wechselrichter statt „weiß nicht“ schickt, legt den Browser nicht lahm', () => {
		for (const w of [2 ** 31, 65_535_000, -32_768_000, 40_000]) {
			const k = kurve('2026-12-22T06:00:00+01:00', 100, 30);
			k.max = k.max.map((x, i) => (i === 50 ? Math.max(500, w) : x));
			k.min = k.min.map((x, i) => (i === 50 ? Math.min(500, w) : x));
			const { oben, unten, takt } = achse(k);
			expect((oben + unten) / takt, String(w)).toBeLessThan(16);
			expect(zeichnen(k, 361, 280).waagerecht.length, String(w)).toBeLessThan(18);
		}
	});
	it('im gewöhnlichen Haus bleibt die Achse, wie sie war', () => {
		const takt = (bezug: number, plus: number) => achse({ max: [bezug], min: [-plus], sonne: [0] }).takt;
		expect([takt(300, 0), takt(1500, 800), takt(4000, 1500), takt(9000, 5000), takt(11_000, 9000)]).toEqual([0.25, 0.5, 1, 2, 2]);
	});
	it('leere und halbe Reihen zeichnen sich ohne NaN', () => {
		for (const l of [[], [null], [null, null, 5], [0, 0], [500]] as (number | null)[][]) {
			const k = kurve('2026-12-22T06:00:00+01:00', l.length, 30, { min: l, max: l, sonne: l });
			expect(JSON.stringify(zeichnen(k, 361, 280)) + JSON.stringify(stunden(k)), String(l)).not.toMatch(/NaN|Infinity|undefined/);
		}
		expect(JSON.stringify(balken([], 270))).not.toMatch(/NaN|:null/);
		expect(JSON.stringify(balken([{ tag: '2026-12-22', sonne: 0, bezug: 0, einspeisung: 0 }], 270))).not.toMatch(/NaN|:null/);
		expect(laeufe([])).toEqual([]);
		expect(wer_zieht(kurve('2026-12-22T06:00:00+01:00', 1), 0, 500)).toEqual([{ name: 'Rest', watt: 500 }]);
	});
	it('was vor dem Anfang, nach dem Ende oder gar nicht gemessen wurde, verschiebt nichts', () => {
		expect(eimer([], 0, 30, 3)).toEqual({ min: [null, null, null], max: [null, null, null], letzter: [null, null, null] });
		expect(eimer([[-5000, 9], [100, 7]], 0, 30, 3, 60).letzter).toEqual([null, null, null]);
	});
});
