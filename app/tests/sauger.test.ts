/** Der Saugroboter in Worten (lib/sauger.ts) und mit seinen zwei Knöpfen. Was Home Assistant von ihm schickt, steht in tests/fremde_geraete.test.ts, was hinausgeht, in tests/geraete_schalten.test.ts. */
import { describe, expect, it } from 'vitest';
import { handgriffe } from '#lib/handgriffe';
import type { Geraet } from '#lib/haus';
import { raum_stand, raum_zeile } from '#lib/hausbild';
import { meldungen, standsatz } from '#lib/jetzt';
import { im_raum_text, sauger_satz } from '#lib/sauger';
import { vorab } from '#lib/vorab';
import { g, h, r } from './hilfe';

const JETZT = new Date('2026-12-22T11:00:00+01:00');
const robi = (macht: Geraet['macht'], werte: Partial<Geraet> = {}) => g('vacuum.robi', 'sauger', { name: 'Robi', lang: 'Robi', symbol: 'sauger', raum: 'kueche', macht, an: macht === 'saugt', seit: Date.parse('2026-12-22T10:30:00+01:00') / 1000, ...werte });
const HILFLOS = robi('steht', { stoerung: true });
const text = (l: { text: string }[]) => l.map((t) => t.text).join('');

it('auf „Jetzt“ steht er nur, wenn er saugt oder nicht weiterkommt', () => {
	const auf_jetzt = (x: Geraet) => meldungen(h([x], [r('kueche')]), JETZT, 11).map((m) => [m.titel, m.neben, m.art, m.href]);
	expect(auf_jetzt(robi('saugt'))).toEqual([['Robi saugt', 'seit 10:30', 'ruhig', '/sauger/vacuum.robi']]);
	expect(auf_jetzt(HILFLOS)).toEqual([['Robi braucht Hilfe', 'steht seit 10:30', 'offen', '/sauger/vacuum.robi']]);
	expect([robi('station'), robi('heim'), robi('steht'), robi('saugt', { weg: true }), { ...HILFLOS, weg: true }].map(auf_jetzt)).toEqual([[], [], [], [], []]);
});
it('kommt er nicht weiter, sagt es auch der Satz ganz oben', () => {
	const satz = (...l: Geraet[]) => text(standsatz(h(l), JETZT));
	const zu = g('b.t', 'oeffnung', { stand: 'zu' });
	expect([satz(HILFLOS, zu), satz(HILFLOS, g('light.a', 'licht', { an: true })), satz(robi('saugt'), zu)]).toEqual(['Robi braucht Hilfe, sonst alles zu und aus.', 'Robi braucht Hilfe. Ein Licht an.', 'Alles zu, alles aus.']);
});
it('in seinem Raum steht er immer, im Grundriss und in der Liste nur wie auf „Jetzt“', () => {
	expect([robi('station'), robi('saugt'), robi('heim'), robi('steht'), HILFLOS, robi('station', { weg: true })].map((x) => im_raum_text(x, JETZT))).toEqual(['in der Station', 'saugt seit 10:30', 'fährt zur Station', 'steht seit 10:30', 'braucht Hilfe, steht seit 10:30', 'meldet sich nicht']);
	const raum = r('kueche', { name: 'Küche' });
	const stand = (x: Geraet) => [raum_stand(h([x], [raum]), raum).laufend, raum_stand(h([x], [raum]), raum).vorlesen, raum_zeile(h([x], [raum]), raum)];
	expect([stand(robi('saugt')), stand(robi('station'))]).toEqual([[['sauger'], 'Küche, Robi saugt', [{ text: 'Robi saugt' }]], [[], 'Küche', []]]);
	expect(raum_zeile(h([HILFLOS], [raum]), raum)).toEqual([{ text: 'Robi braucht Hilfe', art: 'offen' }]);
});
it('auf seiner Seite steht ein Satz', () => {
	expect([robi('station'), robi('saugt'), HILFLOS, robi('saugt', { seit: 0 })].map((x) => text(sauger_satz(x, JETZT)))).toEqual(['In der Station.', 'Saugt seit 10:30.', 'Braucht Hilfe. Steht seit 10:30.', 'Saugt.']);
});

describe('Seine Knöpfe', () => {
	const knoepfe = (x: Geraet, darf = true) => handgriffe(x, { darf, darf_auf: darf }).map((k) => [k.text, k.was]);
	it('sind die, die gerade etwas tun', () => {
		expect([robi('station'), robi('saugt'), robi('heim'), robi('steht'), HILFLOS].map((x) => knoepfe(x))).toEqual([[['Starten', 'start']], [['Zur Station', 'heim']], [['Starten', 'start']], [['Starten', 'start'], ['Zur Station', 'heim']], [['Starten', 'start'], ['Zur Station', 'heim']]]);
	});
	it('fehlen, wo er es nicht kann oder sich nicht meldet, und bei allen, die nicht schalten dürfen', () => {
		expect([knoepfe(robi('steht', { ohne_an: true })), knoepfe(robi('steht', { ohne_heim: true })), knoepfe(robi('steht', { weg: true })), knoepfe(robi('steht'), false)]).toEqual([[['Zur Station', 'heim']], [['Starten', 'start']], [], []]);
	});
	it('zeigen gleich, was kommt, und nehmen es zurück, wenn er sich nicht rührt', () => {
		const x = h([HILFLOS]);
		const start = vorab(x, { id: 'vacuum.robi', was: 'start' })['vacuum.robi'];
		expect([start.werte, start.fertig(robi('saugt')), start.fertig(HILFLOS)]).toEqual([{ macht: 'saugt', an: true, stoerung: undefined, seit: 0 }, true, false]);
		const heim = vorab(x, { id: 'vacuum.robi', was: 'heim' })['vacuum.robi'];
		expect([heim.werte.macht, heim.fertig(robi('heim')), heim.fertig(robi('station')), heim.fertig(robi('saugt'))]).toEqual(['heim', true, true, false]);
	});
});
