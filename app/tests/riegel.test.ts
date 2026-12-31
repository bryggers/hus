/** Schloss und Türkontakt (lib/riegel.ts): Der Riegel fährt nie in eine offene Tür, und „abgeschlossen“ heißt, dass sie zu ist. */
import { describe, expect, it } from 'vitest';
import { auswerten, nachholbar, was_ist, type Pruefung } from '#lib/ablauf';
import { abgeschlossene } from '#lib/jetzt';
import { abgeschlossen, riegel_bleibt, tuer_von, tuername } from '#lib/riegel';
import { stand_satz } from '#lib/was_war';
import type { Geraet, Kontakt, Stellung } from '#lib/haus';
import { g, h } from './hilfe';

const kontakt = (stand: Stellung | null, fehlt?: string): Kontakt => ({ name: 'Garagentür', stand, seit: 0, ...(fehlt ? { fehlt } : {}) });
const [ZU, OFFEN, GEKIPPT, STUMM, HALB] = [kontakt('zu'), kontakt('offen'), kontakt('gekippt'), kontakt(null, 'Garagentür'), kontakt('zu', 'Türflügel')];
const schloss = (k?: Kontakt, werte: Partial<Geraet> = {}) => g('lock.s', 'schloss', { lang: 'Garagentür', zu: true, ...(k ? { tuer: 'binary_sensor.t', kontakt: k } : {}), ...werte });
const haus = (k?: Kontakt, werte: Partial<Geraet> = {}) => h([schloss(k, werte), g('person.a', 'person', { da: false })]);

it('Abgeschlossen ist sie nur mit dem Riegel draußen und allen Kontakten auf „zu“', () => {
	expect([ZU, OFFEN, GEKIPPT, STUMM, HALB, undefined].map((k) => abgeschlossen(schloss(k)))).toEqual([true, false, false, false, false, true]);
	expect(abgeschlossen(schloss(ZU, { zu: false }))).toBe(false);
});
it('Der Riegel fährt nur aus, wenn die Tür zu ist oder es keinen Kontakt gibt. Sonst steht da, woran es liegt', () => {
	expect([ZU, undefined].map((k) => riegel_bleibt(schloss(k)))).toEqual([null, null]);
	expect([OFFEN, GEKIPPT, STUMM, HALB, kontakt('offen', 'Türflügel')].map((k) => riegel_bleibt(schloss(k)))).toEqual([
		'Garagentür steht noch offen.',
		'Garagentür ist noch gekippt.',
		'Garagentür: Hus schließt nicht ab, denn der Kontakt „Garagentür“ meldet sich nicht.',
		'Garagentür: Hus schließt nicht ab, denn der Kontakt „Türflügel“ meldet sich nicht.',
		'Garagentür steht noch offen.'
	]);
});
it('Offen ist die Tür und nicht das Schloss: Sie heißt wie es, ohne das Wort dafür', () => {
	const heisst = { Haustür: 'Haustür', 'Haustürschloss': 'Haustür', 'Haustür-Schloss': 'Haustür', 'Schloss Haustür': 'Haustür', 'Tuerschloss Keller': 'Tuer Keller', 'Hoftorschloss': 'Hoftor', 'Riegel Keller': 'Tür Keller', 'Kellerschloss': 'Tür', 'Front Door Lock': 'Front Door', 'Smart Lock': 'Tür', 'Nuki 3.0 Pro': 'Tür', 'Nuki Eingang': 'Eingang', 'Wohnung Block B': 'Wohnung Block B', 'Schlossallee': 'Schlossallee', Eingang: 'Eingang' };
	expect(Object.keys(heisst).map(tuername)).toEqual(Object.values(heisst));
	expect(riegel_bleibt(schloss(OFFEN, { lang: 'Haustürschloss Flur' }))).toBe('Haustür Flur steht noch offen.');
});
it('Zeigt Hus eine Zeile für die Tür, gilt deren „seit“, aber was alle Kontakte zusammen sagen', () => {
	const zeile = g('binary_sensor.t', 'oeffnung', { stand: 'offen', seit: 500, innen: true });
	const s = schloss({ ...OFFEN, seit: 900 });
	expect(tuer_von(h([s, zeile]), s)).toMatchObject({ stand: 'offen', seit: 500, innen: true });
	expect(tuer_von(h([s, { ...zeile, stand: 'zu' }]), s), 'Der Griff nebenan sagt „offen“').toMatchObject({ stand: 'offen', seit: 900 });
	expect(tuer_von(h([s]), s)).toMatchObject({ lang: 'Garagentür', stand: 'offen', seit: 900 });
	expect(tuer_von(h([]), schloss())).toBeUndefined();
});

describe('Im Ablauf', () => {
	const p: Pruefung = { soll: 'ab', text: 'Garagentür abgeschlossen', ids: ['lock.s'] };
	const nach_30s = (k: Kontakt) => auswerten([p], haus(k), 30, new Set());
	it('gilt „abgeschlossen“ erst, wenn auch die Tür zu ist. Sonst hängt es, und nichts davon gilt als geschafft', () => {
		expect([ZU, OFFEN, STUMM, HALB].map((t) => [nach_30s(t).stand, nach_30s(t).geschafft.size])).toEqual([['fertig', 1], ['haengt', 0], ['haengt', 0], ['haengt', 0]]);
	});
	it('steht dabei, woran es liegt, und „Erneut versuchen“ gibt es nur, wo es hilft', () => {
		const auf = { zu: false };
		expect([was_ist(p, schloss(OFFEN), 'noch'), was_ist(p, schloss(OFFEN), 'wieder'), was_ist(p, schloss(OFFEN, auf), 'noch'), was_ist(p, schloss(STUMM), 'noch'), was_ist(p, schloss(ZU, auf), 'noch')]).toEqual([
			'Tür noch offen, der Riegel ist ausgefahren',
			'Tür wieder offen, der Riegel ist ausgefahren',
			'Tür noch offen',
			'ob die Tür zu ist, meldet niemand',
			'nicht abgeschlossen'
		]);
		expect([nachholbar(p, schloss(OFFEN)), nachholbar(p, schloss(OFFEN, auf)), nachholbar(p, schloss(STUMM, auf)), nachholbar(p, schloss(ZU, auf))]).toEqual([false, false, false, true]);
	});
});

it('„Jetzt“ und die Seite des Schlosses sagen dasselbe', () => {
	expect(abgeschlossene(haus(ZU)).map((x) => x.sicher)).toEqual([true]);
	expect(abgeschlossene(haus(STUMM)).map((x) => x.sicher)).toEqual([false]);
	expect(abgeschlossene(haus(OFFEN))).toEqual([]);
	const satz = (k: Kontakt) => stand_satz(haus(k), schloss(k), new Date()).map((x) => x.text).join('');
	expect(satz(STUMM)).toBe('Abgeschlossen, ob die Tür zu ist, meldet niemand.');
	expect(satz(ZU)).toMatch(/^Abgeschlossen/);
	// Bei offener Tür ist nichts abgeschlossen.
	expect(satz(GEKIPPT)).toBe('Gekippt. Der Riegel ist ausgefahren.');
});
