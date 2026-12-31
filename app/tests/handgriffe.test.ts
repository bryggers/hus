/** Welche Knöpfe an Tor, Schloss und Markise stehen (lib/handgriffe.ts), und was der Browser davon schon vor der Antwort zeigt. */
import { describe, expect, it } from 'vitest';
import type { Geraet } from '#lib/haus';
import { handgriffe, mitte } from '#lib/handgriffe';
import { tor_tut } from '#lib/jetzt';
import { gruppe_text } from '#lib/rollen';
import { planen } from '#lib/server/plan';
import { fragt_nach, vorab } from '#lib/vorab';
import { g, h } from './hilfe';

const ALLES = { darf: true, darf_auf: true };
const texte = (x: Geraet, darf = ALLES) => handgriffe(x, darf).map((k) => k.text);
const tor = (werte: Partial<Geraet>) => g('cover.t', 'tor', { stand: 'zu', ...werte });
const schloss = (werte: Partial<Geraet>) => g('lock.s', 'schloss', { zu: true, ...werte });
const markise = (werte: Partial<Geraet>) => g('cover.m', 'markise', { pos: 0, ...werte });

describe('Knöpfe', () => {
	it('am Tor: der eine, der gerade etwas tut', () => {
		expect([texte(tor({})), texte(tor({ stand: 'offen' })), texte(tor({ stand: 'offen', faehrt: 'zu' })), texte(tor({ weg: true, stand: null }))]).toEqual([['Öffnen'], ['Schließen'], ['Stopp'], []]);
		// Fällt es unterwegs aus, fährt es vielleicht weiter.
		expect(texte(tor({ weg: true, stand: null, faehrt: 'zu' }))).toEqual(['Stopp']);
	});
	it('kann es nicht anhalten, steht auch kein „Stopp“ da', () => expect([texte(tor({ stand: 'offen', faehrt: 'zu', ohne_stopp: true })), texte(markise({ faehrt: 'auf', ohne_stopp: true }))]).toEqual([[], []]));
	it('weiß niemand, wie es steht, beide, und nur für den, der öffnen darf', () => {
		for (const vermutet of ['zu', 'offen', 'unbekannt'] as const) {
			expect(texte(tor({ vermutet, stand: vermutet === 'offen' ? 'offen' : null })), vermutet).toEqual(['Öffnen', 'Schließen']);
			expect(texte(schloss({ vermutet, zu: vermutet === 'offen' ? false : null })), vermutet).toEqual(['Aufschließen', 'Abschließen']);
			expect([texte(tor({ vermutet }), { darf: true, darf_auf: false }), texte(schloss({ vermutet }), { darf: true, darf_auf: false })], vermutet).toEqual([[], []]);
		}
	});
	it('und „Stopp“ dazu, solange es vielleicht noch fährt: weil es hier eben jemand losschickte, oder weil es mitten in der Fahrt nur noch „unbekannt“ sagt', () => {
		const unklar = { vermutet: 'unbekannt', stand: null } as const;
		expect([texte(tor({ ...unklar, faehrt_wohl: true })), texte(tor({ ...unklar, fahrten: { 'cover.t': 7.5 } })), texte(tor({ ...unklar, fahrten: { 'cover.t': 8 } }))]).toEqual([['Öffnen', 'Schließen', 'Stopp'], ['Öffnen', 'Schließen', 'Stopp'], ['Öffnen', 'Schließen']]);
		expect([texte(tor({ ...unklar, faehrt_wohl: true, ohne_stopp: true })), texte(tor({ ...unklar, faehrt_wohl: true }), { darf: true, darf_auf: false }), texte(markise({ pos: null, faehrt_wohl: true }))]).toEqual([['Öffnen', 'Schließen'], ['Stopp'], ['Ausfahren', 'Einfahren', 'Stopp']]);
	});
	it('am Schloss: „Abschließen“ nicht vor einer offenen Tür', () => {
		const offen = { kontakt: { name: 'Tür', stand: 'offen' as const, seit: 0 } };
		expect([texte(schloss({})), texte(schloss({ zu: false })), texte(schloss({ zu: false, ...offen })), texte(schloss({ zu: null, vermutet: 'zu', ...offen })), texte(schloss({ faehrt: 'zu' })), texte(schloss({}), { darf: true, darf_auf: false })]).toEqual([['Aufschließen'], ['Abschließen'], [], ['Aufschließen'], [], []]);
	});
	it('an der Markise: aus und ein, halb draußen beides', () => {
		expect([texte(markise({})), texte(markise({ pos: 100 })), texte(markise({ pos: 40 })), texte(markise({ pos: null })), texte(markise({ pos: 40, faehrt: 'auf' }))]).toEqual([['Ausfahren'], ['Einfahren'], ['Ausfahren', 'Einfahren'], ['Ausfahren', 'Einfahren'], ['Stopp']]);
	});
	it('Wer es nicht bedienen darf, sieht keinen', () => expect([tor({}), schloss({}), markise({})].map((x) => texte(x, { darf: false, darf_auf: false }))).toEqual([[], [], []]));

	it('zwischen „Auf“ und „Zu“ steht, was die Rollläden können', () => {
		const r = (werte: Partial<Geraet> = {}) => g('cover.r', 'rollladen', { pos: 40, ...werte });
		const nur_ganz = { ohne_stellung: true } as const;
		expect([mitte([r()]), mitte([r({ faehrt: 'zu' })])]).toEqual([{ was: 'mitte' }, { was: 'stopp', ruht: false }]);
		// Ohne Prozente bleibt „Stopp“ stehen, blass, solange er sagt, dass er steht. Von einem Funkmotor weiß es niemand.
		expect([mitte([r(nur_ganz)]), mitte([r({ ...nur_ganz, faehrt: 'auf' })]), mitte([r({ ...nur_ganz, pos: null })])]).toEqual([{ was: 'stopp', ruht: true }, { was: 'stopp', ruht: false }, { was: 'stopp', ruht: false }]);
		// Genügt einer im Raum, gilt es für alle. Die anderen lässt der Server aus.
		expect([mitte([r(), r({ ...nur_ganz, pos: null })]), mitte([])]).toEqual([{ was: 'mitte' }, { was: 'mitte' }]);
		expect([mitte([r({ ...nur_ganz, ohne_stopp: true })]), mitte([r({ ohne_stopp: true, faehrt: 'auf' })])]).toEqual([null, { was: 'mitte' }]);
	});
	it('jeder Knopf geht auch, und braucht er Face ID, zeigt der Browser vorher nichts', () => {
		const lagen: Geraet[] = [tor({}), tor({ stand: 'offen' }), tor({ stand: 'offen', faehrt: 'zu' }), tor({ form: 'fenster' }), schloss({}), schloss({ zu: false }), markise({}), markise({ pos: 100 }), markise({ pos: 40 }), markise({ pos: null })];
		for (const vermutet of ['zu', 'offen', 'unbekannt'] as const) lagen.push(tor({ vermutet, stand: vermutet === 'offen' ? 'offen' : null }), schloss({ vermutet, zu: vermutet === 'offen' ? false : null }), markise({ vermutet, pos: null }));
		for (const x of lagen) for (const k of handgriffe(x, ALLES)) {
			const v = planen(h([x]), 'alles', { id: x.id, was: k.was, wert: k.wert });
			expect(v.rufe.length, `${k.text} ${JSON.stringify(x)}`).toBe(1);
			expect(fragt_nach(x, k.was), `${k.text} ${JSON.stringify(x)}`).toBe(v.freigabe);
		}
	});
	it('Darf Hus hier nicht öffnen, steht dabei, dass dann auch das Schließen fehlt, aber nur, wo es ein solches Tor gibt', () => {
		expect([gruppe_text('oeffnen', false, 'Touch ID'), gruppe_text('oeffnen', true, 'Touch ID'), gruppe_text('heizung', true, 'Touch ID')]).toEqual(['nur mit Touch ID. Schließen geht immer', 'nur mit Touch ID. Schließen geht immer, außer wo sich nichts zurückmeldet', undefined]);
		expect(() => planen(h([tor({ vermutet: 'zu', stand: null })], [], { nur_zeigen: ['oeffnen'] }), 'alles', { id: 'cover.t', was: 'zu' })).toThrow('zeigt das hier nur an');
	});
	it('Was sich nicht zurückmeldet, sieht kurz unterwegs aus und hat nie „nicht reagiert“', () => {
		const eins = (x: Geraet, was: string, wert?: number) => vorab(h([x]), { id: x.id, was, wert })[x.id];
		for (const [x, was, wert, faehrt] of [[tor({ vermutet: 'zu', stand: null }), 'auf', undefined, 'auf'], [schloss({ vermutet: 'offen', zu: false }), 'ab', undefined, 'zu'], [g('cover.r', 'rollladen', { pos: null }), 'pos', 0, 'zu'], [g('cover.r', 'rollladen', { pos: null }), 'pos', 100, 'auf'], [markise({ pos: null }), 'pos', 100, 'auf']] as const) {
			const v = eins(x, was, wert);
			expect([v.werte.faehrt, v.fertig(x), v.regt_sich(x), v.frist, v.nachlauf], `${x.art} ${was}`).toEqual([faehrt, false, true, 20_000, x.art === 'tor' || x.art === 'markise' ? 75_000 : undefined]);
		}
		// Dass es schließt, weiß dann niemand.
		const nach_dem_tipp = (x: Geraet, was: string) => tor_tut({ ...x, ...eins(x, was).werte, vorab: true });
		expect([nach_dem_tipp(tor({ vermutet: 'offen', stand: 'offen' }), 'zu'), nach_dem_tipp(tor({ vermutet: 'zu', stand: null }), 'auf'), nach_dem_tipp(tor({ stand: 'offen' }), 'zu')]).toEqual(['soll schließen …', 'soll öffnen …', 'schließt gerade']);
		// Einer, der sich meldet, hat so lange Zeit wie immer.
		expect(eins(tor({ stand: 'offen' }), 'zu').frist).toBe(75_000);
	});
});
