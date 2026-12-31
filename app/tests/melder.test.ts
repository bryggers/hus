/**
 * Rauch, Wasser, Gas, Kohlenmonoxid und die Alarmanlage (lib/melder.ts): Solange nichts ist, steht davon nirgends etwas. Schlägt
 * einer an, steht es überall zuerst. Was in Home Assistant ein Melder ist, steht in tests/fremde_geraete.test.ts.
 */
import { describe, expect, it } from 'vitest';
import type { Etage, Geraet } from '#lib/haus';
import { raum_stand, raum_zeile } from '#lib/hausbild';
import { meldungen, standsatz } from '#lib/jetzt';
import { alarm_satz, anschlagende, in_dem_raum, melder_text, type Melderart } from '#lib/melder';
import { aenderung_fuer_die_wand, fuer_die_wand } from '#lib/server/fuer_die_wand';
import { zeilen } from '#lib/wand';
import { g, h, r } from './hilfe';

const JETZT = new Date('2026-12-22T14:20:00+01:00');
const um = (zeit: string) => Date.parse(`2026-12-22T${zeit}:00+01:00`) / 1000;
const melder = (art: Melderart, raum: string | null, werte: Partial<Geraet> = {}): Geraet => g(`binary_sensor.${art}_${raum}`, 'melder', { melder: art, raum, name: 'Melder', lang: melder_text(art, raum, 'Melder'), an: true, seit: um('14:12'), ...werte });
const wasser = melder('wasser', 'Keller');
const [zu, licht, auf] = [g('b.z', 'oeffnung', { stand: 'zu' }), g('light.a', 'licht', { an: true }), g('b.a', 'oeffnung', { stand: 'offen', lang: 'Haustür' })];
const satz = (...l: Geraet[]) => standsatz(h(l), JETZT).map((t) => t.text).join('');

it('Wo etwas ist, steht da, wie man es sagt', () => {
	expect(['Keller', 'Küche', 'Garage', 'Bad', 'Gästebad', 'Flur oben', 'Hauswirtschaftsraum', 'Dachboden', 'Terrasse', 'Schlafzimmer Eltern', 'HWR', 'Eingang'].map(in_dem_raum)).toEqual(['im Keller', 'in der Küche', 'in der Garage', 'im Bad', 'im Gästebad', 'im Flur oben', 'im Hauswirtschaftsraum', 'auf dem Dachboden', 'auf der Terrasse', 'im Schlafzimmer Eltern', 'im HWR', 'im Eingang']);
	// Bei einem Namen, den Hus nicht einordnen kann, ist nichts falsch.
	expect(['Ida', 'Technik', 'Kitchen', 'EG'].map(in_dem_raum)).toEqual(['im Raum Ida', 'im Raum Technik', 'im Raum Kitchen', 'im Raum EG']);
});

describe('Der Satz auf „Jetzt“', () => {
	it('ist nur noch der Alarm: kein „Alles zu“, kein Licht, keine Haustür', () => {
		expect(satz(wasser, zu)).toBe('Wasser im Keller, seit 14:12.');
		expect(satz(wasser, auf, licht, g('person.a', 'person', { da: false }))).toBe('Wasser im Keller, seit 14:12.');
		expect(standsatz(h([wasser, zu]), JETZT).map((t) => t.art)).toEqual(['alarm']);
	});
	it('nennt zwei Alarme, bei mehr nur den ersten', () => {
		const rauch = melder('rauch', 'Küche', { seit: um('14:18') });
		expect(satz(wasser, rauch), 'Rauch geht vor').toBe('Rauch in der Küche, seit 14:18. Wasser im Keller, seit 14:12.');
		expect(satz(wasser, rauch, melder('gas', 'Flur', { seit: um('14:19') }))).toBe('Rauch in der Küche, seit 14:18, und 2\u00a0mehr.');
		expect(anschlagende(h([melder('rauch', 'Küche', { id: 'b.2', seit: um('14:19') }), rauch])).map((x) => x.id), 'zwei Melder im selben Raum sagen dasselbe').toEqual([rauch.id]);
		expect(alarm_satz([{ ...wasser, seit: 0 }], JETZT), 'Seit wann, steht nur da, wenn es jemand weiß').toBe('Wasser im Keller.');
	});
	it('nennt bei Rauchalarm in mehreren Räumen keinen Brandort, egal wer zuerst meldet', () => {
		const kueche = melder('rauch', 'Küche', { seit: um('14:18') });
		const flur = melder('rauch', 'Flur', { seit: um('14:19') });
		expect(satz(wasser, kueche, flur)).toBe('Rauchalarm, Ort unbekannt, seit 14:18. Wasser im Keller, seit 14:12.');
		expect(satz({ ...flur, seit: um('14:17') }, kueche)).toBe('Rauchalarm, Ort unbekannt, seit 14:17.');
		expect(satz(kueche, { ...flur, seit: 0 })).toBe('Rauchalarm, Ort unbekannt.');
		expect(satz(kueche, { ...flur, weg: true })).toBe('Rauch in der Küche, seit 14:18.');
		expect(satz(kueche, { ...flur, an: false })).toBe('Rauch in der Küche, seit 14:18.');
	});
	it('zählt Räume auch bei gleichem Namen getrennt und ordnet einen Melder ohne Raum keinem anderen zu', () => {
		const oben = melder('rauch', 'Flur', { raum: 'oben' });
		const unten = { ...oben, id: 'b.2', raum: 'unten' };
		expect(satz(oben, unten)).toBe('Rauchalarm, Ort unbekannt, seit 14:12.');
		expect(satz(oben, melder('rauch', null))).toBe('Rauchalarm, Ort unbekannt, seit 14:12.');
		expect(satz(oben, { ...unten, raum: 'oben' })).toBe('Rauch im Flur, seit 14:12.');
		const haus = h([oben, unten], [r('oben', { name: 'Flur' }), r('unten', { name: 'Flur' })]);
		expect(meldungen(haus, JETZT, 14).map((m) => m.href).sort()).toEqual(['/raeume/oben', '/raeume/unten']);
	});
	it('nennt den nicht, der nur weitersagt, dass ein anderer anschlägt, solange jemand weiß, wo es ist', () => {
		const weiter = (art: Melderart, werte: Partial<Geraet> = {}) => melder(art, null, { id: `b.weiter_${art}`, lang: melder_text(art, null, 'Melder', true), weitergesagt: true, ...werte });
		const rauch = melder('rauch', 'Küche');
		expect(satz(weiter('rauch', { seit: um('14:11') }), rauch)).toBe('Rauch in der Küche, seit 14:12.');
		expect(satz(weiter('rauch'), zu, wasser), 'Vom Rauch weiß niemand mehr, das Wasser ändert daran nichts').toBe('Rauchalarm, Ort unbekannt, seit 14:12. Wasser im Keller, seit 14:12.');
		expect(satz(weiter('rauch'), { ...rauch, an: false }, { ...rauch, id: 'b.weg', weg: true })).toBe('Rauchalarm, Ort unbekannt, seit 14:12.');
		expect(satz(weiter('kohlenmonoxid'), rauch)).toBe('Rauch in der Küche, seit 14:12. Kohlenmonoxid im Haus, seit 14:12.');
		// Hängen im Haus fünf davon, sagen sie alle dasselbe.
		expect(satz(...[1, 2, 3, 4, 5].map((n) => weiter('rauch', { id: `b.${n}` })))).toBe('Rauchalarm, Ort unbekannt, seit 14:12.');
		const wand = (...l: Geraet[]) => zeilen(fuer_die_wand(h(l)), [], JETZT).gross.map((z) => z.text);
		expect([wand(weiter('rauch'), rauch), wand(weiter('rauch'), zu)], 'Dasselbe gilt an der Wand').toEqual([['Rauch in der Küche'], ['Rauchalarm, Ort unbekannt']]);
	});
	it('nimmt selbst bei einer eigenen Beschriftung der Weiterleitung keinen Ort an', () => {
		const weiter = melder('rauch', null, { weitergesagt: true, lang: 'Rauch im Flur' });
		expect(satz(weiter)).toBe('Rauchalarm, Ort unbekannt, seit 14:12.');
		expect(meldungen(h([weiter]), JETZT, 14)[0]).toMatchObject({ titel: 'Rauchalarm, Ort unbekannt', href: undefined });
	});
	it('fasst auch gleichnamige Rauchmelder ohne Raum nur im Satz zusammen', () => {
		const beide = [melder('rauch', null), melder('rauch', null, { id: 'b.2' })];
		expect(satz(...beide)).toBe('Rauchalarm, Ort unbekannt, seit 14:12.');
		expect(meldungen(h(beide), JETZT, 14).map((m) => m.id).sort()).toEqual(beide.map((g) => g.id).sort());
	});
	it('schweigt über Melder, die nichts melden oder sich nicht melden', () => {
		expect([satz(melder('wasser', 'Keller', { an: false }), zu), satz(melder('rauch', 'Flur', { weg: true }), zu)]).toEqual(['Alles zu, alles aus.', 'Alles zu, alles aus.']);
	});
});

describe('Was darunter steht', () => {
	const zeile = (...l: Geraet[]) => meldungen(h(l, [r('Keller')]), JETZT, 14);
	it('beginnt mit dem Alarm, noch vor dem Stromausfall, und führt in seinen Raum', () => {
		const usv = g('sensor.u', 'maschine', { symbol: 'usv', an: true, seit: um('14:00') });
		expect(zeile(auf, usv, melder('rauch', 'Küche'), wasser).slice(0, 3)).toMatchObject([
			{ titel: 'Rauch in der Küche', neben: 'seit 14:12', symbol: 'rauch', art: 'warnung', href: undefined },
			{ titel: 'Wasser im Keller', symbol: 'wasser', href: '/raeume/Keller' },
			{ titel: 'Strom ist weg' }
		]);
		expect(zeile(wasser)[0].tun, 'quittieren lässt sich hier nichts').toBeUndefined();
	});
	it('zeigt bei unklarem Ort, in welchen Räumen die Melder anschlagen, auch beim Vorlesen', () => {
		const flur = r('flur', { name: 'Flur' });
		const haus = h([melder('rauch', 'Küche'), melder('rauch', 'Flur', { raum: 'flur', seit: um('14:13') })], [flur, r('Küche')]);
		expect(meldungen(haus, JETZT, 14)).toMatchObject([
			{ titel: 'Rauchmelder in der Küche', href: '/raeume/Küche', neben: 'seit 14:12' },
			{ titel: 'Rauchmelder im Flur', href: '/raeume/flur', neben: 'seit 14:13' }
		]);
		expect(raum_stand(haus, flur).vorlesen).toBe('Flur, Rauchmelder schlägt an');
		expect(raum_zeile(haus, flur)).toEqual([{ text: 'Rauchmelder schlägt an', art: 'alarm' }]);
		expect(zeilen(fuer_die_wand(haus), [], JETZT).gross).toEqual([{ art: 'alarm', symbol: 'rauch', text: 'Rauchalarm, Ort unbekannt', rechts: 'seit 14:12' }]);
	});
	it('sonst steht davon nichts da', () => expect(zeile(melder('wasser', 'Keller', { an: false }), melder('rauch', 'Keller', { weg: true }))).toEqual([]));
});

describe('Im Raum', () => {
	const [keller, kueche] = [r('Keller', { temperatur: 14.2 }), r('Küche')];
	const haus = h([wasser, melder('rauch', 'Keller'), melder('gas', 'Küche', { an: false })], [keller, kueche]);
	it('steht im Grundriss das Zeichen dafür, und vorgelesen wird es zuerst', () => {
		expect([raum_stand(haus, keller).alarm, raum_stand(haus, kueche).alarm]).toEqual(['rauch', null]);
		expect(raum_stand(haus, keller).vorlesen).toBe('Keller, Rauch gemeldet, Wasser gemeldet, 14,2 Grad');
		expect(raum_stand(haus, keller, false).vorlesen, 'auch solange Türen und Fenster geprüft werden').toContain('Rauch gemeldet');
	});
	it('steht es in der Liste vorn', () => {
		expect(raum_zeile(haus, keller)).toEqual([{ text: 'Rauch gemeldet', art: 'alarm' }, { text: 'Wasser gemeldet', art: 'alarm' }, { text: '14,2°' }]);
		expect(raum_zeile(haus, kueche)).toEqual([]);
	});
	it('die Alarmanlage sagt, was sie tut', () => {
		const alarm = melder('alarm', 'Küche', { lang: 'Alarmanlage löst gleich aus' });
		expect(raum_zeile(h([alarm], [kueche]), kueche)).toEqual([{ text: 'Alarmanlage löst gleich aus', art: 'alarm' }]);
	});
});

describe('An der Wand', () => {
	const rest = [{ tage: 1, kurz: 'Rest', lang: 'Restmüll', platz: 1, farbe: '' }];
	const abends = new Date('2026-12-22T18:00:00+01:00');
	const gross = (l: Geraet[], werte = {}, muell = rest) => zeilen(h(l, [], werte), muell, abends).gross.map((z) => [z.art, z.text]);
	it('steht er ganz oben, und „Alles zu“ steht dann nicht da', () => {
		expect(zeilen(h([wasser, zu]), [], abends)).toEqual({ gross: [{ art: 'alarm', symbol: 'wasser', text: 'Wasser im Keller', rechts: 'seit 14:12' }], klein: [] });
	});
	it('darunter bleibt Platz für eins: die Klingel, sonst was offen steht, sonst die Tonne', () => {
		const offen = { ...auf, seit: um('14:00') };
		expect(gross([wasser, offen], { geklingelt: abends.getTime() / 1000 - 20 })).toEqual([['alarm', 'Wasser im Keller'], ['klingel', 'Es hat geklingelt']]);
		expect([gross([wasser, offen]), gross([wasser, zu]), gross([wasser, zu], { muell_draussen: true })]).toEqual([[['alarm', 'Wasser im Keller'], ['offen', 'Haustür offen']], [['alarm', 'Wasser im Keller'], ['raus', 'Restmüll rausstellen']], [['alarm', 'Wasser im Keller']]]);
	});
	it('ein zweiter geht vor allem anderen, nur nicht vor der Klingel: Vielleicht steht die Feuerwehr davor', () => {
		const [rauch, flur, bad] = [melder('rauch', 'Küche'), melder('rauch', 'Flur'), melder('wasser', 'Bad')];
		const steht = (l: Geraet[], werte = {}) => ((z) => [z.gross.map((x) => x.text), z.klein])(zeilen(h(l, [], werte), rest, abends));
		const klingel = { geklingelt: abends.getTime() / 1000 - 20 };
		expect(steht([wasser, rauch, auf])).toEqual([['Rauch in der Küche', 'Wasser im Keller'], []]);
		expect(steht([wasser, rauch, auf], klingel)).toEqual([['Rauch in der Küche', 'Es hat geklingelt'], ['Wasser im Keller']]);
		expect(steht([wasser, rauch, flur])).toEqual([['Rauchalarm, Ort unbekannt', 'Wasser im Keller'], []]);
		expect(steht([wasser, rauch, flur, bad], klingel)).toEqual([['Rauchalarm, Ort unbekannt', 'Es hat geklingelt'], ['2 weitere Melder']]);
	});
	const eg: Etage = { id: 'eg', name: 'Unten', art: 'haus', rang: 0 };
	it('geht nur hinaus, was dort steht, und nie, ob die Anlage scharf ist', () => {
		const alarm = g('alarm_control_panel.a', 'melder', { melder: 'alarm', lang: 'Alarmanlage', an: false });
		const hier = h([wasser, alarm, zu], [r('Keller')], { etagen: [eg] });
		expect(zeilen(fuer_die_wand(hier), [], abends).gross[0]).toMatchObject({ text: 'Wasser im Keller' });
		expect(fuer_die_wand(hier).geraete[alarm.id]).toEqual({ id: alarm.id, art: 'melder', melder: 'alarm', name: alarm.name, lang: 'Alarmanlage', raum: null, symbol: '', rang: 100, weg: false, seit: 0, an: false });
		// Auch, dass es vorbei ist, muss dort ankommen.
		expect(aenderung_fuer_die_wand({ geraete: [{ ...wasser, an: false }] }, hier)?.geraete).toMatchObject([{ id: wasser.id, an: false }]);
	});
});
