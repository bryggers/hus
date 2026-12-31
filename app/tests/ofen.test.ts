/** Ein Ofen, der heizt: Er läuft nicht, er darf nicht vergessen werden, und solange ist nicht „alles aus“. */
import { describe, expect, it } from 'vitest';
import { raum_stand, raum_zeile } from '#lib/hausbild';
import { meldungen, standsatz } from '#lib/jetzt';
import { MASCHINEN, zeichnen } from '#lib/moebel';
import { SYMBOLE } from '#lib/symbole';
import { g, h, r } from './hilfe';

const JETZT = new Date('2027-01-17T11:35:00+01:00');
const ofen = (mehr: object = {}) => g('binary_sensor.ofen', 'maschine', { raum: 'kueche', symbol: 'backofen', name: 'Backofen', lang: 'Backofen', an: true, seit: JETZT.getTime() / 1000 - 2700, ...mehr });
const licht = (id: string, raum: string) => g(id, 'licht', { raum, an: true, hell: 80 });
const wer = (da: boolean) => g('person.anna', 'person', { name: 'Anna', lang: 'Anna', da });
const fenster = (stand: 'zu' | 'offen') => g('binary_sensor.f', 'oeffnung', { raum: 'kueche', form: 'fenster', name: 'Fenster', lang: 'Fenster Küche', stand });
const satz = (...l: Parameters<typeof h>[0]) => standsatz(h(l)).map((t) => t.text).join('');
const farbig = (...l: Parameters<typeof h>[0]) => standsatz(h(l)).filter((t) => t.art === 'offen').map((t) => t.text);

describe('Der Satz auf „Jetzt“', () => {
	it('sagt „alles aus“ nur, wenn auch der Ofen aus ist', () => {
		expect(satz(wer(true), fenster('zu'), ofen())).toBe('Einer zu Hause. Alles zu, Backofen an.');
		expect(satz(wer(true), fenster('zu'), ofen({ an: false }))).toBe('Einer zu Hause. Alles zu, alles aus.');
		expect(satz(wer(true), fenster('zu'), ofen({ weg: true }))).toBe('Einer zu Hause. Alles zu, alles aus.');
	});
	it('nennt ihn auch neben Licht und offenen Fenstern', () => {
		expect(satz(fenster('zu'), licht('l', 'kueche'), ofen())).toBe('Ein Licht an, Backofen an.');
		expect(satz(fenster('offen'), ofen())).toBe('Fenster Küche offen, Backofen an.');
		expect(satz(fenster('offen'), licht('l', 'kueche'), ofen(), ofen({ id: 'b2', name: 'Dampfgarer' }))).toBe('Fenster Küche offen, ein Licht an, Backofen an, Dampfgarer an.');
	});
	it('hebt ihn hervor, wenn keiner da ist', () => {
		expect(farbig(wer(true), fenster('zu'), ofen())).toEqual([]);
		expect(farbig(wer(false), fenster('zu'), ofen())).toEqual(['Backofen an']);
	});
	it('bleibt ohne Ofen, wie er war', () => {
		expect(satz(fenster('zu'), licht('l', 'kueche'))).toBe('Ein Licht an.');
		expect(satz(fenster('offen'), licht('l', 'kueche'))).toBe('Fenster Küche offen, ein Licht an.');
		expect(satz(fenster('offen'))).toBe('Fenster Küche offen, alles aus.');
	});
});

describe('Die Zeilen darunter', () => {
	const wasche = g('binary_sensor.w', 'maschine', { raum: 'kueche', symbol: 'waschmaschine', name: 'Waschmaschine', lang: 'Waschmaschine', an: true, seit: 0 });
	it('ist jemand da, steht er ruhig dabei', () => {
		expect(meldungen(h([wer(true), wasche, ofen()]), JETZT, 11)).toEqual([expect.objectContaining({ titel: 'Backofen', art: 'ruhig', neben: 'heizt seit 10:50' }), expect.objectContaining({ titel: 'Waschmaschine', art: 'ruhig', neben: 'läuft' })]);
	});
	it('ist keiner da, steht er als Warnung ganz oben, die Wäsche nicht', () => {
		const l = meldungen(h([wer(false), wasche, licht('l', 'kueche'), ofen()]), JETZT, 11);
		expect(l[0]).toMatchObject({ titel: 'Backofen ist an', art: 'warnung', neben: 'seit 10:50, und keiner ist da' });
		expect(l.find((x) => x.titel === 'Waschmaschine')).toMatchObject({ art: 'ruhig' });
		expect(meldungen(h([wer(false), ofen({ seit: 0 })]), JETZT, 11)[0].neben).toBe('und keiner ist da');
	});
	it('weiß niemand, ob jemand da ist, ist er nicht vergessen', () => {
		expect(meldungen(h([{ ...wer(false), weg: true }, ofen()]), JETZT, 11)[0].art).toBe('ruhig');
	});
	it('beim Raum heizt er, auch vorgelesen', () => {
		const x = h([ofen()], [r('kueche')]);
		expect([raum_stand(x, x.raeume[0]).vorlesen, raum_zeile(x, x.raeume[0]).map((t) => t.text)]).toEqual([expect.stringContaining('Backofen heizt'), ['Backofen heizt']]);
	});
});

describe('Im Plan', () => {
	const scheiben = (was: 'backofen' | 'doppelofen') => zeichnen(was, 0.6, 0.6).filter((t) => t.wie === 'scheibe');
	it('hat ein Ofen eine Scheibe, die glühen kann, zwei übereinander zwei', () => {
		expect([scheiben('backofen').map((t) => t.nr), scheiben('doppelofen').map((t) => t.nr)]).toEqual([[0], [0, 1]]);
	});
	it('liegt der obere an der Wand, der untere davor', () => {
		const [oben, unten] = scheiben('doppelofen').map((t) => parseFloat(t.d.split(' ')[1]));
		expect([oben < 0.3, unten > 0.3]).toEqual([true, true]);
	});
	it('scheint keiner durch die Wand dahinter', () => {
		for (const t of [...zeichnen('backofen', 0.6, 0.6), ...zeichnen('doppelofen', 0.6, 0.6)].filter((x) => x.wie === 'hof')) {
			const [, y, , ry] = /^M(?:\S+) (\S+)a(\S+) (\S+)/.exec(t.d)!.map(Number);
			expect(y - ry).toBeGreaterThanOrEqual(-0.001);
		}
	});
	it('gibt es zu jeder Maschine ein Zeichen für die Listen', () => {
		for (const symbol of new Set(Object.values(MASCHINEN))) expect(Object.keys(SYMBOLE), symbol).toContain(symbol);
	});
});
