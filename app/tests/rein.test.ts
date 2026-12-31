/** Alles, was ohne Server auskommt: Sätze, Hausbild, Abläufe, Vorwegnahme, Türen, Tasten, Adressen. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { auswerten, ist_dran, lauf_ende_s, pruefen, type Pruefung } from '#lib/ablauf';
import { dauer_text, gewaehlt, punkt_text, stufen, waehlbar, wann_text, ZEICHEN, zur_wahl_zeichen } from '#lib/ablauf_form';
import { Reihe, wischen, type Wisch } from '#lib/fernbedienung';
import { auffaellig, einarbeiten, im_raum, leuchten, offene, type Geraet, type Haus } from '#lib/haus';
import { raum_stand, raum_zeile, rollladen_text } from '#lib/hausbild';
import { abgeschlossene, meldungen, standsatz, tag_in_worten } from '#lib/jetzt';
import { letzter_wunsch } from '#lib/letzter_wunsch';
import { darf_oeffnen, darf_schalten } from '#lib/rollen';
import type { Ablauf } from '#lib/server/db/schema';
import { Laeufe } from '#lib/server/lauf';
import { haus_json } from '#lib/server/uebersicht';
import { ohne_doppelte, gruppen, tueren_satz } from '#lib/tueren';
import { bleibt_oben, losgefahren, steht_wieder, stumm_text, vorab } from '#lib/vorab';
import { adresse_glatt, ha_deuten } from '#lib/zugang';
import { g, h, r } from './hilfe';

const satz = (x: ReturnType<typeof h>) => standsatz(x).map((t) => t.text).join('');
const licht = (id: string, raum: string, an = true, hell: number | null = 80) => g(id, 'licht', { raum, an, hell: an ? hell : null, dimmbar: true });
const JETZT = new Date('2026-12-22T21:30:00+01:00');

it('fährt das Tor, hält man es auch auf „Jetzt“ an, in beide Richtungen und am selben Knopf', () => {
	const m = (faehrt: 'auf' | 'zu' | null) => meldungen(h([g('cover.t', 'tor', { stand: 'offen', faehrt })]), JETZT, 12)[0];
	expect([m('zu'), m('auf'), m(null)].map((x) => [x.neben, x.tun?.text, x.tun?.was])).toEqual([['schließt gerade', 'Stopp', 'stopp'], ['öffnet gerade', 'Stopp', 'stopp'], ['offen', 'Schließen', 'zu']]);
});

it('hat jemand „Stopp“ getippt, und niemand weiß, ob das Tor schon steht, heißt es weder „schließt“ noch „öffnet“', () => {
	const m = (faehrt: 'auf' | 'zu') => meldungen(h([g('cover.t', 'tor', { stand: 'offen', faehrt, haelt: true })]), JETZT, 12)[0].neben;
	expect([m('zu'), m('auf')]).toEqual(Array(2).fill('wird angehalten …'));
});

it('sortiert nur die Geräte des Zimmers nach Rang, deutschem Namen und Zahl', () => {
	const andere = licht('light.nebenan', 'y');
	let gelesen = 0;
	Object.defineProperty(andere, 'rang', { get: () => ++gelesen });
	const lampen = ['Öl 10', 'Öl 2', 'Zelt', 'Öl 2'].map((name, i) => g(String(i), 'licht', { raum: 'x', name }));
	const haus = h([andere, ...lampen, g('z', 'schalter', { raum: 'x', rang: 1 }), g('tv', 'tv', { raum: 'x' })]);
	expect(im_raum(haus, 'x', 'licht', 'schalter').map((x) => x.id)).toEqual(['z', '1', '3', '0', '2']);
	expect(gelesen).toBe(0);
});

describe('„abgeschlossen“, wenn keiner da ist,', () => {
	const x = (schloss: Partial<Geraet>, tuer: Partial<Geraet> | null, da = false) =>
		h([g('person.a', 'person', { da }), g('lock.s', 'schloss', { zu: true, lang: 'Garagentür', ...(tuer ? { tuer: 'b.t' } : {}), ...schloss }), ...(tuer ? [g('b.t', 'oeffnung', { lang: 'Garagentür', form: 'tuer', ...tuer })] : [])]);
	const steht = (y: Haus) => abgeschlossene(y).map((z) => [z.g.id, z.sicher]);
	it('steht grün da, wenn auch der Kontakt „zu“ sagt. Ohne Kontakt ist sie abgeschlossen, aber ob sie zu ist, weiß niemand', () => {
		expect(steht(x({}, { stand: 'zu' }))).toEqual([['lock.s', true]]);
		expect(steht(x({}, null))).toEqual([['lock.s', false]]);
	});
	it('nicht grün, wenn sich der Kontakt nicht meldet', () => {
		expect(steht(x({}, { stand: null, weg: true }))).toEqual([['lock.s', false]]);
		// Einer von zweien meldet sich nicht: Der andere sagt nur, dass sein Flügel zu ist.
		const einer = x({}, { stand: 'zu' });
		einer.geraete['lock.s'].kontakt!.fehlt = 'Türflügel';
		expect(steht(einer)).toEqual([['lock.s', false]]);
	});
	it('gar nicht, wenn die Tür offen steht. Dann nennt ihre Zeile beides', () => {
		const offen = x({}, { stand: 'offen' });
		expect(steht(offen)).toEqual([]);
		expect(meldungen(offen, JETZT, 12)).toMatchObject([{ titel: 'Garagentür', neben: 'offen, der Riegel ist ausgefahren' }]);
		expect(meldungen(x({ zu: false }, { stand: 'offen' }), JETZT, 12)[0].neben).toBe('offen');
	});
	it('nicht, solange der Riegel noch fährt, und nicht, solange jemand da ist', () => {
		expect([steht(x({ faehrt: 'zu' }, { stand: 'zu' })), steht(x({}, { stand: 'zu' }, true))]).toEqual([[], []]);
	});
});

describe('der Satz über das Haus', () => {
	const anna = g('person.anna', 'person', { da: true });
	it('nennt, was offen und an ist', () => {
		expect(satz(h([anna, licht('light.a', 'x')]))).toBe('Einer zu Hause. Ein Licht an.');
		expect(satz(h([anna, g('cover.t', 'tor', { stand: 'offen', lang: 'Garagentor' }), licht('light.a', 'x'), licht('light.b', 'x')]))).toBe('Einer zu Hause. Garagentor offen, 2\u00a0Lichter an.');
		expect(satz(h([anna, g('b.t', 'oeffnung', { stand: 'zu' })]))).toBe('Einer zu Hause. Alles zu, alles aus.');
	});
	it('zählt Innentüren nicht und ab drei zusammen', () => {
		const f = (n: number) => g(`sensor.${n}`, 'oeffnung', { stand: 'gekippt', lang: `Fenster ${n}` });
		expect(satz(h([g('b.i', 'oeffnung', { stand: 'offen', innen: true }), g('b.t', 'oeffnung', { stand: 'zu' })]))).toBe('Alles zu, alles aus.');
		expect(satz(h([f(1), f(2), f(3)]))).toBe('Fenster 1 gekippt und 2\u00a0mehr, alles aus.');
	});
});

describe('Meldungen', () => {
	it('mahnt das Schloss nur nachts oder wenn keiner da ist', () => {
		const x = h([g('person.a', 'person', { da: true }), g('lock.s', 'schloss', { zu: false, lang: 'Garagentür' })]);
		expect(meldungen(x, JETZT, 12)).toHaveLength(0);
		expect(meldungen(x, JETZT, 22)[0]).toMatchObject({ titel: 'Garagentür', tun: { was: 'ab' } });
		const weg = h([g('person.a', 'person', { da: false }), g('lock.s', 'schloss', { zu: false })]);
		expect(meldungen(weg, JETZT, 12)).toHaveLength(1);
	});
	it('schickt den Riegel nicht zweimal los: Solange er fährt, steht der Knopf da, nimmt aber nichts an', () => {
		const m = (werte: Partial<Geraet>) => meldungen(h([g('person.a', 'person', { da: false }), g('lock.s', 'schloss', { zu: false, ...werte })]), JETZT, 12)[0];
		expect(m({})).toMatchObject({ neben: 'nicht abgeschlossen', tun: { was: 'ab', laeuft: false } });
		expect(m({ faehrt: 'zu' })).toMatchObject({ neben: 'schließt ab …', tun: { was: 'ab', laeuft: true } });
	});
	it('nennt Licht erst, wenn alle weg sind oder es niemand weiß: Zu Hause brennt eben welches', () => {
		const l = [licht('light.a', 'x'), licht('light.b', 'x')];
		const m = (...wer: Geraet[]) => meldungen(h([...l, ...wer], [r('x', { name: 'Flur' })]), JETZT, 22);
		const anna = (da: boolean, weg = false) => g('person.a', 'person', { da, weg });
		const ben = (da: boolean, weg = false) => g('person.b', 'person', { da, weg });
		expect([m(anna(true)), m(anna(true), ben(false)), m(anna(true), ben(false, true))]).toEqual([[], [], []]);
		for (const x of [m(anna(false), ben(false)), m(anna(false), ben(false, true)), m()]) expect(x).toMatchObject([{ titel: '2\u00a0Lichter an', neben: 'Flur', tun: { text: 'Alle aus', id: 'haus', was: 'licht_aus' } }]);
		expect(satz(h([...l, anna(true)])), 'der Satz oben sagt es weiter').toBe('Einer zu Hause. 2\u00a0Lichter an.');
	});
	it('mahnt Kameras, die aus sind, obwohl keiner da ist', () => {
		const k = g('input_boolean.k', 'schalter', { zweck: 'kameras', an: false, lang: 'Kameras' });
		expect(meldungen(h([g('person.a', 'person', { da: false }), k]), JETZT, 12)[0].titel).toBe('Kameras aus');
		expect(meldungen(h([g('person.a', 'person', { da: true }), k]), JETZT, 12)).toHaveLength(0);
	});
});

describe('Die Tür zum Garten', () => {
	const tuer = g('binary_sensor.garten', 'oeffnung', { raum: 'garage', form: 'tuer', stand: 'offen', name: 'Tür', lang: 'Garagentür', nur_weg: true });
	const schloss = g('lock.garten', 'schloss', { raum: 'garage', zu: false, lang: 'Garagentür', tuer: tuer.id });
	const fenster = g('sensor.ida', 'oeffnung', { raum: 'ida', form: 'fenster', stand: 'gekippt', lang: 'Fenster Ida' });
	const anna = (da: boolean, weg = false) => g('person.anna', 'person', { da, weg });
	const mit = (...l: Geraet[]) => h([tuer, ...l], [r('garage', { temperatur: 9 }), r('ida')]);
	const text = (x: Haus) => tueren_satz(x).map((t) => t.text).join('');

	it('fällt nicht auf, solange jemand da ist. „Alles zu“ sagt Hus dann aber auch nicht', () => {
		const x = mit(anna(true));
		expect(satz(x)).toBe('Einer zu Hause. Alles aus.');
		expect([auffaellig(x), meldungen(x, JETZT, 12)]).toEqual([[], []]);
		expect(raum_stand(x, x.raeume[0])).toMatchObject({ text: '9,0°', offen: null });
		expect(raum_stand(x, x.raeume[0]).vorlesen, 'vorgelesen wird es').toContain('Tür offen');
		expect(raum_zeile(x, x.raeume[0]).map((t) => t.text)).toEqual(['9,0°']);
		expect(satz(mit(anna(true), fenster)), 'was sonst offen ist, schon').toBe('Einer zu Hause. Fenster Ida gekippt, alles aus.');
	});
	it('fällt auf, sobald alle weg sind, und auch, wenn es niemand weiß', () => {
		for (const x of [mit(anna(false)), mit(anna(true, true)), mit()]) {
			expect(auffaellig(x).map((y) => y.id)).toEqual([tuer.id]);
			expect(satz(x)).toContain('Garagentür offen');
			expect(meldungen(x, JETZT, 12)).toHaveLength(1);
		}
	});
	it('ist auch nachts keine Meldung, solange jemand da ist, weder offen noch nicht abgeschlossen', () => {
		const zu = { ...tuer, stand: 'zu' as const };
		for (const stunde of [12, 21, 23, 0, 4]) {
			expect(meldungen(mit(anna(true), schloss), JETZT, stunde), `offen, ${stunde} Uhr`).toEqual([]);
			expect(meldungen(h([zu, schloss, anna(true)]), JETZT, stunde), `zu, ${stunde} Uhr`).toEqual([]);
		}
	});
	it('muss abgeschlossen sein, sobald alle weg sind, zu jeder Stunde, mit dem Knopf dazu', () => {
		const zu = { ...tuer, stand: 'zu' as const };
		for (const stunde of [12, 23]) expect(meldungen(h([zu, schloss, anna(false)]), JETZT, stunde)).toEqual([expect.objectContaining({ id: schloss.id, neben: 'nicht abgeschlossen', tun: expect.objectContaining({ was: 'ab' }) })]);
	});
	it('weiß niemand, wer da ist, gehört sie nachts zu', () => {
		const zu = { ...tuer, stand: 'zu' as const };
		for (const wer of [[anna(false, true)], []]) expect([12, 23].map((stunde) => meldungen(h([zu, schloss, ...wer]), JETZT, stunde).map((m) => m.id))).toEqual([[], [schloss.id]]);
	});
	it('klemmt ihr Schloss nachts, steht das da, auch wenn jemand zu Hause ist', () => {
		const zu = { ...tuer, stand: 'zu' as const };
		expect(meldungen(h([zu, { ...schloss, stoerung: true }, anna(true)]), JETZT, 23)).toMatchObject([{ id: schloss.id, neben: 'klemmt', art: 'warnung', tun: { was: 'ab' } }]);
	});
	it('klemmt es bei offener Tür, auch, aber ohne Knopf: Abschließen lehnt Hus da ab', () => {
		const klemmt = { ...schloss, stoerung: true as const };
		for (const stand of ['offen', 'gekippt'] as const) {
			const m = meldungen(h([{ ...tuer, stand }, klemmt, anna(true)]), JETZT, 23);
			expect(m).toMatchObject([{ id: schloss.id, neben: 'klemmt', art: 'warnung', geraet: schloss.id }]);
			expect(m[0].tun).toBeUndefined();
		}
		// Sind alle weg, steht die Tür selbst da, wie bisher.
		expect(meldungen(mit(anna(false), klemmt), JETZT, 23).map((m) => m.id)).toEqual([tuer.id]);
	});
	it('steht unter „Türen“ trotzdem, nur ohne Farbe', () => {
		expect(text(mit(anna(true)))).toBe('Garagentür offen, sonst alles zu.');
		expect(tueren_satz(mit(anna(true))).some((t) => t.art)).toBe(false);
		expect(text(mit(anna(true), fenster))).toBe('Fenster Ida gekippt, Garagentür offen, sonst alles zu.');
		expect(text(mit(anna(false), fenster))).toBe('Garagentür offen, Fenster Ida gekippt, sonst alles zu.');
		const zu = h([{ ...tuer, stand: 'zu' }, schloss, anna(true)], [r('garage')]);
		expect(text(zu)).toBe('Alles zu, aber nicht alles abgeschlossen.');
		expect(gruppen(zu).flatMap((x) => x.eintraege)).toMatchObject([{ art: 'einzeln', g: { id: schloss.id } }]);
	});
	it('Programme erfahren es immer: Vor dem Losfahren sind noch alle da', () => {
		expect(haus_json(mit(anna(true)))).toMatchObject({ alles_zu: false, offen: [{ id: tuer.id }], zahlen: { offen: 1 } });
	});
});

it('Tage in Worten', () => {
	expect(['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-27', '2027-01-04'].map((t) => tag_in_worten(t, '2026-12-22'))).toEqual(['heute', 'morgen', 'übermorgen, Donnerstag', 'Sonntag', 'Montag, 4.\u00a0Januar']);
});

describe('Hausbild', () => {
	it('leuchtet nach Helligkeit und Zahl der Lampen', () => {
		expect(leuchten([licht('a', 'x', false)])).toBe(0);
		expect(leuchten([licht('a', 'x', true, 20)])).toBe(1);
		expect(leuchten([licht('a', 'x', true, 100)])).toBe(3);
		expect(leuchten([licht('a', 'x', true, 60), licht('b', 'x', true, 60)])).toBe(2);
	});
	it('zeigt in der Zelle zuerst, was offen ist', () => {
		const x = h([g('s', 'oeffnung', { raum: 'ida', stand: 'gekippt', form: 'fenster', name: 'Fenster' }), licht('l', 'ida')], [r('ida', { temperatur: 21.7 })]);
		expect(raum_stand(x, x.raeume[0])).toMatchObject({ text: 'gekippt', offen: { symbol: 'fenster-gekippt' }, licht: true });
		expect(raum_zeile(x, x.raeume[0]).map((t) => t.text)).toEqual(['Fenster gekippt', '21,7°']);
	});
	it('fasst Rollläden zusammen', () => {
		const c = (pos: number) => g(`c${pos}`, 'rollladen', { pos });
		expect(rollladen_text([c(100), c(99)])).toBe('Rollläden offen');
		expect(rollladen_text([c(100), c(30)])).toBe('Rollläden teils zu');
		expect(rollladen_text([c(30)])).toBe('Rollladen 30\u00a0%');
		expect(rollladen_text([])).toBeNull();
	});
});

describe('Abläufe', () => {
	const p = { soll: 'licht_aus' as const, text: 'Lichter aus', raeume: ['garage'], frist: 20 };
	it('wartet erst, dann hängt es', () => {
		const x = h([licht('light.g', 'garage')]);
		expect(pruefen(p, x, 5).stand).toBe('wartet');
		expect(pruefen(p, x, 25)).toMatchObject({ stand: 'haengt', schuld: [{ id: 'light.g' }] });
		expect(pruefen(p, h([licht('light.g', 'garage', false)]), 5).stand).toBe('gut');
	});
	it('zählt herunter, was später dran ist', () => {
		expect(pruefen({ ...p, nach: 180 }, h([licht('light.g', 'garage')]), 48)).toMatchObject({ stand: 'wartet', noch: 132 });
	});
	it('nimmt ein stummes Schloss ernst, eine stumme Lampe nicht', () => {
		expect(pruefen({ soll: 'ab', text: '', ids: ['lock.s'] }, h([g('lock.s', 'schloss', { zu: null, weg: true })]), 60).stand).toBe('haengt');
		expect(pruefen(p, h([{ ...licht('light.g', 'garage'), weg: true }]), 60).stand).toBe('gut');
	});
	it('steht auch über Mitternacht oben', () => {
		expect([20, 21, 23, 0, 1, 2].map((s) => ist_dran({ von: 21, bis: 2 }, s))).toEqual([false, true, true, true, true, false]);
	});
});

describe('Vorwegnehmen', () => {
	const x = h([licht('light.a', 'x', false), g('cover.r', 'rollladen', { raum: 'x', pos: 100, tuer: 'sensor.t' }), g('sensor.t', 'oeffnung', { stand: 'gekippt' })], [r('x')]);
	it('Licht gilt als an, bis Home Assistant es sagt', () => {
		const v = vorab(x, { id: 'light.a', was: 'hell', wert: 40 })['light.a'];
		expect(v.werte).toEqual({ an: true, hell: 40 });
		expect(v.fertig(licht('light.a', 'x', true, 41))).toBe(true);
		expect(v.fertig(licht('light.a', 'x', true, 90))).toBe(false);
		// Nicht die gewünschte Helligkeit, aber an: Das ist keine stumme Lampe.
		expect(v.regt_sich(licht('light.a', 'x', true, 90))).toBe(true);
	});
	it('ein Rollladen ist fertig, wenn er steht', () => {
		const v = vorab(x, { id: 'raum:x', was: 'pos', wert: 0 })['cover.r'];
		expect(v.werte).toEqual({ ziel: 0, faehrt: 'zu' });
		expect(v.fertig(g('cover.r', 'rollladen', { pos: 0, faehrt: 'zu' }))).toBe(false);
		expect(v.fertig(g('cover.r', 'rollladen', { pos: 0, faehrt: null }))).toBe(true);
	});
	it('stellt ihn jemand unterwegs genau auf die Höhe, die gerade dasteht, bleibt zu sehen, dass er fährt, sonst fehlte „Stopp“', () => {
		const werte = (pos: number | null, wert: number) => vorab(h([g('cover.r', 'rollladen', { pos, faehrt: 'auf' })]), { id: 'cover.r', was: 'pos', wert })['cover.r'].werte;
		expect([werte(70, 70), werte(null, 0), werte(60, 70), werte(80, 70)]).toEqual([{ ziel: 70 }, { ziel: 0 }, { ziel: 70, faehrt: 'auf' }, { ziel: 70, faehrt: 'zu' }]);
	});
	it('ein Tor ist fertig, wenn es zu ist. Meldet es sich nicht, fährt es vielleicht weiter', () => {
		const v = vorab(h([g('cover.t', 'tor', { stand: 'offen' })]), { id: 'cover.t', was: 'zu' })['cover.t'];
		expect([{ stand: 'offen' as const }, { stand: 'zu' as const }, { stand: null, weg: true }].map((w) => v.fertig(g('cover.t', 'tor', w)))).toEqual([false, true, false]);
	});
	it('eine Fahrt ist vorbei, wenn jeder Antrieb darin wieder steht. Einer, der noch nie eine meldete, fährt vielleicht noch', () => {
		const unterwegs = { meldet: true, nach: { a: 3, b: 5 } };
		const nach = (fahrten?: Record<string, number>) => [losgefahren, steht_wieder].map((f) => f(g('cover.t', 'tor', { fahrten }), unterwegs));
		// Der erste fährt noch die davor, steht, fährt jetzt, der zweite auch, der erste steht wieder, beide.
		expect([nach({ a: 2.5, b: 5 }), nach({ a: 3, b: 5 }), nach({ a: 3.5, b: 5 }), nach({ a: 3.5, b: 5.5 }), nach({ a: 4, b: 5.5 }), nach({ a: 4, b: 6 })]).toEqual([[false, false], [false, false], [false, false], [true, false], [true, false], [true, true]]);
		expect([nach({ b: 6 }), nach()]).toEqual([[false, false], [false, false]]);
	});
	it('gekippt sperrt nicht, offen schon', () => {
		const mit = (stand: Geraet['stand'] & string | null) => einarbeiten(x, { geraete: [{ ...x.geraete['cover.r'], kontakt: { name: 'Tür', stand, seit: 0 } }] });
		const oben = (stand: Parameters<typeof mit>[0], ziel = 0) => bleibt_oben(mit(stand).geraete['cover.r'], ziel);
		expect([oben('gekippt'), oben('zu'), oben('offen'), oben('offen', 100), bleibt_oben(g('cover.r', 'rollladen', { pos: 100 }), 0)]).toEqual([null, null, 'offen', null, null]);
		const offen = mit('offen');
		expect(vorab(offen, { id: 'raum:x', was: 'pos', wert: 0 })).toEqual({});
	});
	it('und fährt er vor der offenen Tür gerade hoch, ist er nicht mehr unten, auch wenn er noch 0 % meldet', () => {
		const unten = (faehrt: Geraet['faehrt'], ziel: number, pos = 0) => bleibt_oben(g('cover.r', 'rollladen', { pos, faehrt, kontakt: { name: 'Tür', stand: 'offen', seit: 0 } }), ziel);
		expect([unten('auf', 0), unten(null, 0), unten('zu', 0), unten('auf', 100), unten('auf', 100, 100), unten('auf', 60, 40)]).toEqual(['offen', null, null, null, null, null]);
	});
	it('meldet sich keiner der Kontakte, bleibt er bei „Alle zu“ oben. Allein fährt er: Wer genau den schließt, sieht hin', () => {
		const stumm = einarbeiten(x, { geraete: [{ ...x.geraete['cover.r'], kontakt: { name: 'Tür', stand: null, seit: 0, fehlt: 'Tür' } }] });
		expect(vorab(stumm, { id: 'raum:x', was: 'pos', wert: 0 })).toEqual({});
		expect(Object.keys(vorab(stumm, { id: 'cover.r', was: 'pos', wert: 0 }))).toEqual(['cover.r']);
		expect(Object.keys(vorab(stumm, { id: 'raum:x', was: 'pos', wert: 100 })), 'Hochfahren geht immer').toEqual(['cover.r']);
	});
	it('nennt, wer nicht reagiert hat', () => {
		expect(stumm_text([g('a', 'licht', { lang: 'Lampe Garage' })])).toBe('Lampe Garage hat nicht reagiert.');
		expect(stumm_text([g('a', 'licht', { lang: 'A' }), g('b', 'licht'), g('c', 'licht')])).toBe('A und 2 mehr haben nicht reagiert.');
	});
	it('Unbekanntes aus dem Live-Kanal legt nichts an', () => expect(Object.keys(einarbeiten(x, { geraete: [g('light.neu', 'licht')] }).geraete)).toHaveLength(3));
});

describe('Türen', () => {
	const tuer = (id: string, werte = {}) => g(id, 'oeffnung', { raum: 'wohnen', form: 'terrasse', stand: 'zu', ...werte });
	const x = h([tuer('t1'), tuer('t2'), tuer('t3'), tuer('t4', { stand: 'offen', lang: 'Terrassentür 4' }), g('lock.s', 'schloss', { raum: 'garage', tuer: 'k', zu: true }), g('k', 'oeffnung', { raum: 'garage', stand: 'zu' }), tuer('innen', { innen: true, stand: 'offen' })], [r('wohnen', { name: 'Wohnen' }), r('garage', { name: 'Garage', etage: 'draussen' })], {
		etagen: [{ id: 'eg', name: 'Unten', art: 'haus', rang: 0 }, { id: 'draussen', name: 'Draußen', art: 'draussen', rang: -90 }]
	});
	it('das Schloss zuerst, sein Kontakt nicht noch einmal, viele geschlossene zusammen', () => {
		const l = gruppen(x);
		expect(l.map((y) => y.name)).toEqual(['Garage', 'Unten', 'Drinnen']);
		expect(l[0].eintraege).toHaveLength(1);
		expect(l[1].eintraege[0]).toMatchObject({ art: 'einzeln', g: { id: 't4' } });
		expect(l[1].eintraege[1]).toMatchObject({ art: 'viele', titel: 'Wohnen', neben: 'drei Terrassentüren' });
		expect(ohne_doppelte(x, Object.values(x.geraete)).map((y) => y.id)).not.toContain('k');
	});
	it('der Satz zählt nur die Außenhaut', () => {
		expect(offene(x).map((y) => y.id)).toEqual(['t4']);
		expect(tueren_satz(x).map((t) => t.text).join('')).toBe('Terrassentür 4 offen, sonst alles zu.');
	});
});

describe('Fernbedienung', () => {
	const los: Wisch = { x: 100, y: 100, begonnen: false };
	it('ein kurzer Wisch ist ein Schritt, ein langer mehrere', () => {
		expect(wischen(los, 110, 100).schritte).toEqual([]);
		expect(wischen(los, 130, 104).schritte).toEqual(['rechts']);
		expect(wischen(los, 100 - 24 - 54 - 54, 100).schritte).toEqual(['links', 'links', 'links']);
		expect(wischen(los, 100, 40).schritte).toEqual(['hoch']);
	});
	it('zählt über mehrere Bewegungen hinweg weiter und läuft nicht davon', () => {
		const a = wischen(los, 130, 100);
		expect(wischen(a.w, 160, 100).schritte).toEqual([]);
		expect(wischen(a.w, 180, 100).schritte).toEqual(['rechts']);
		expect(wischen(los, 5000, 100).schritte).toHaveLength(6);
	});
});

describe('Tasten für den Fernseher', () => {
	afterEach(() => void vi.useRealTimers());
	/** Drückt mit Namen, antwortet auf Zuruf. */
	const los = () => {
		vi.useFakeTimers();
		const hinaus: string[] = [];
		const antworten: ((gut: boolean) => void)[] = [];
		const gesagt = { mal: 0 };
		const reihe = new Reihe(() => gesagt.mal++);
		const senden = (t: string) => () => (hinaus.push(t), new Promise<boolean>((f) => antworten.push(f)));
		return { hinaus, gesagt, druecken: (t: string) => reihe.taste(senden(t)), text: (t: string) => reihe.text(senden(t)), streichen: () => reihe.streichen(), antwort: (n: number, gut = true) => (antworten[n](gut), vi.advanceTimersByTimeAsync(0)) };
	};
	it('gehen eine nach der anderen hinaus', async () => {
		const { hinaus, druecken, antwort } = los();
		for (const t of ['a', 'b', 'c']) druecken(t);
		await vi.advanceTimersByTimeAsync(1000);
		expect(hinaus).toEqual(['a']);
		await antwort(0);
		await antwort(1);
		expect(hinaus).toEqual(['a', 'b', 'c']);
	});
	it('wechselt jemand die App, gilt nicht mehr, was in der alten noch wartete. Was danach kommt, schon', async () => {
		const { hinaus, gesagt, druecken, streichen, antwort } = los();
		druecken('rechts');
		druecken('ok');
		await vi.advanceTimersByTimeAsync(0);
		streichen();
		druecken('runter');
		await antwort(0);
		expect([hinaus, gesagt.mal]).toEqual([['rechts', 'runter'], 0]);
	});
	it('verfällt eine, gilt auch das „OK“ danach nicht mehr, selbst wenn es noch jung genug wäre. Und Hus sagt es, einmal', async () => {
		const { hinaus, gesagt, druecken, text, antwort } = los();
		druecken('rechts');
		druecken('runter');
		await vi.advanceTimersByTimeAsync(1300);
		druecken('ok');
		druecken('ok');
		text('Ida');
		await vi.advanceTimersByTimeAsync(5700);
		await antwort(0);
		expect([hinaus, gesagt.mal]).toEqual([['rechts', 'Ida'], 1]);
		// Neue gehen wieder.
		await antwort(1);
		druecken('links');
		await vi.advanceTimersByTimeAsync(0);
		expect(hinaus).toEqual(['rechts', 'Ida', 'links']);
	});
	it('kommt eine beim Fernseher nicht an, gelten die wartenden auch nicht. Gesagt hat das schon jemand', async () => {
		const { hinaus, gesagt, druecken, antwort } = los();
		for (const t of ['rechts', 'runter', 'ok']) druecken(t);
		await vi.advanceTimersByTimeAsync(0);
		await antwort(0, false);
		expect([hinaus, gesagt.mal]).toEqual([['rechts'], 0]);
	});
	it('mehr als acht sammeln sich nicht an, und solange die unterwegs sind, kommt nichts dazu: Mittendrin fehlte sonst etwas', async () => {
		const { hinaus, druecken, antwort } = los();
		expect(Array.from({ length: 10 }, (_, i) => druecken(String(i)))).toEqual([...Array(8).fill(true), false, false]);
		await vi.advanceTimersByTimeAsync(0);
		await antwort(0);
		expect(druecken('ok')).toBe(false);
		for (let i = 1; i < 8; i++) await antwort(i);
		expect(druecken('neu')).toBe(true);
		await vi.advanceTimersByTimeAsync(0);
		expect(hinaus).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', 'neu']);
	});
});

describe('Ein Name, der sich ändert, während der davor noch unterwegs ist,', () => {
	const los = () => {
		const gesichert: string[] = [];
		const antworten: (() => void)[] = [];
		const w = letzter_wunsch((was, wert) => (gesichert.push(`${was}: ${wert}`), new Promise<void>((f) => antworten.push(f))));
		return { gesichert, w, antwort: async () => (antworten.shift()!(), await new Promise((f) => setTimeout(f))) };
	};
	it('gilt am Ende, auch wenn es der alte ist', async () => {
		const { gesichert, w, antwort } = los();
		void w.sichern('bad', 'Bad neu');
		expect([w.laeuft('bad'), w.laeuft('flur')]).toEqual([true, false]);
		for (const n of ['Bad oben', 'Bad']) void w.sichern('bad', n);
		void w.sichern('flur', 'Diele');
		expect(gesichert).toEqual(['bad: Bad neu', 'flur: Diele']);
		await antwort();
		expect(gesichert.at(-1)).toBe('bad: Bad');
		await antwort();
		await antwort();
		expect([w.laeuft('bad'), gesichert.length]).toEqual([false, 3]);
	});
	it('geht nicht zweimal hinaus, wenn es derselbe ist, und nach einem Fehler geht es weiter', async () => {
		const { gesichert, w, antwort } = los();
		void w.sichern('bad', 'Bad neu');
		void w.sichern('bad', 'Bad');
		void w.sichern('bad', 'Bad neu');
		await antwort();
		expect([gesichert, w.laeuft('bad')]).toEqual([['bad: Bad neu'], false]);
		const kaputt = letzter_wunsch(() => Promise.reject(new Error('weg')));
		await kaputt.sichern('bad', 'x').catch(() => undefined);
		expect(kaputt.laeuft('bad')).toBe(false);
	});
});

describe('Adresse von Home Assistant', () => {
	it('wird glatt gemacht oder abgelehnt', () => {
		expect(adresse_glatt('ha.example.net/lovelace/0')).toBe('https://ha.example.net');
		expect(adresse_glatt('http://ha.local:8123/')).toBe('http://ha.local:8123');
		for (const x of ['', 'javascript:alert(1)', 'ftp://x', 'https://a:b@ha.example.net', 'zwei worte']) expect(adresse_glatt(x)).toBeNull();
	});
	it('Antworten werden zu Sätzen', () => {
		const deuten = (status: number, daten: unknown = null) => ha_deuten(status, daten, 'http://ha.lan:8123');
		expect(deuten(200, { version: '2026.12.3', components: [], location_name: 'Zuhause' })).toEqual({ stand: 'verbunden', version: '2026.12.3', name: 'Zuhause' });
		expect(deuten(401)).toMatchObject({ stand: 'fehler', abgelehnt: true });
		for (const status of [400, 403, 502]) expect(deuten(status)).toMatchObject({ fehler: expect.stringContaining(`(${status})`) });
		for (const [status, daten] of [[200, { hallo: 1 }], [404, null]] as const) expect(deuten(status, daten)).toEqual({ stand: 'fehler', fehler: 'Unter http://ha.lan:8123 antwortet kein Home Assistant.' });
	});
});

describe('Ein Lauf im Ganzen', () => {
	const P: Pruefung[] = [
		{ soll: 'zu', text: 'Tor zu', ids: ['cover.tor'], frist: 40 },
		{ soll: 'licht_aus', text: 'Flur aus', raeume: ['flur'], nach: 240 }
	];
	const stand = (tor: 'zu' | 'offen', flur: boolean) => h([g('cover.tor', 'tor', { stand: tor }), g('light.flur', 'licht', { raum: 'flur', an: flur })]);
	const lauf = (haus: Haus, s: number, geschafft: number[] = []) => {
		const r = auswerten(P, haus, s, new Set(geschafft));
		return [r.stand, r.wartet, [...r.geschafft]];
	};

	it('läuft, solange etwas aussteht, und ist erst dann fertig', () => {
		expect(lauf(stand('zu', false), 1)).toEqual(['laeuft', 1, []]);
		// Der Flur ist schon dunkel, dran ist er erst nach vier Minuten. Bis dahin kann dort noch jemand Licht machen.
		expect(lauf(stand('zu', false), 60)).toEqual(['laeuft', 1, [0]]);
		expect(lauf(stand('offen', true), 20)).toEqual(['laeuft', 2, []]);
		expect(lauf(stand('zu', true), 60)).toEqual(['laeuft', 1, [0]]);
		expect(lauf(stand('zu', false), 250)).toEqual(['fertig', 0, [0, 1]]);
	});
	it('hängt, sobald eine Frist um ist, auch wenn anderes noch aussteht', () => {
		expect(lauf(stand('offen', true), 41)).toEqual(['haengt', 1, []]);
		expect(lauf(stand('zu', true), 265)).toEqual(['haengt', 0, [0]]);
	});
	it('was einmal gestimmt hat, als es dran war, bleibt geschafft', () => {
		expect(lauf(stand('offen', false), 400, [0])).toEqual(['fertig', 0, [0, 1]]);
		// Vor seiner Zeit zählt es noch nicht: Das Licht im Flur geht erst nach vier Minuten aus.
		expect(lauf(stand('zu', false), 60)[2]).toEqual([0]);
	});
	it('was Hus nicht (mehr) kennt, gilt nie als zu', () => {
		expect(pruefen({ soll: 'zu', text: 'x', ids: ['cover.weg'] }, h([]), 100)).toMatchObject({ stand: 'haengt', schuld: [{ id: 'cover.weg', weg: true }] });
		expect(pruefen({ soll: 'licht_aus', text: 'x', ids: ['light.weg'] }, h([]), 100).stand).toBe('gut');
	});
	it('für Programme ist in den ersten Sekunden nichts endgültig, auch wenn alles schon stimmt', () => {
		const l = new Laeufe();
		const a = { id: 'a', name: 'A', pruefungen: P } as unknown as Ablauf;
		const zahl = (jetzt: number) => {
			const { stand: s, wartet } = l.json(a, stand('zu', false), jetzt, () => null);
			return [s, wartet];
		};
		expect(zahl(100)).toEqual(['ruht', 0]);
		l.beginnen(a, 100, null);
		// Das Licht im Flur ist erst nach vier Minuten dran. Bis dahin kann es noch angehen.
		expect([zahl(101), zahl(104), zahl(345)]).toEqual([['laeuft', 2], ['laeuft', 1], ['fertig', 0]]);
	});
	it('„fertig“ kommt je Start einmal und erst, wenn jeder Punkt dran war', () => {
		const l = new Laeufe();
		const a = { id: 'a', name: 'A', pruefungen: P } as unknown as Ablauf;
		l.beginnen(a, 100, null);
		const kam = ([[104, false], [110, true], [120, false], [341, false], [350, true], [360, false]] as const).map(([um, licht]) => l.pruefen([a], stand('zu', licht), um).ereignisse.map((e) => e.stand));
		expect(kam).toEqual([[], [], [], ['fertig'], [], []]);
	});
	it('ohne Home Assistant hängt nichts von selbst: Hus weiß es nicht', () => {
		const l = new Laeufe();
		const a = { id: 'a', name: 'A', pruefungen: P } as unknown as Ablauf;
		const s = (jetzt: number, leitung: Haus['leitung']) => l.json(a, { ...stand('offen', true), leitung }, jetzt, () => null).stand;
		l.beginnen(a, 100, null);
		l.pruefen([a], stand('offen', true), 110);
		l.pruefen([a], { ...stand('offen', true), leitung: 'getrennt' }, 150);
		expect([s(150, 'getrennt'), s(150, 'ja')]).toEqual(['laeuft', 'haengt']);
	});
	it('was herauskam, steht beim nächsten Lauf daneben, auch wenn der gleich danach beginnt', () => {
		const l = new Laeufe();
		const a = { id: 'a', name: 'A', pruefungen: P } as unknown as Ablauf;
		const zuletzt = () => l.json(a, stand('zu', false), 0, () => null).zuletzt;
		const pruefe = (tor: 'zu' | 'offen', jetzt: number) => l.pruefen([a], stand(tor, false), jetzt);
		l.beginnen(a, 100, null);
		// Noch einmal gedrückt, bevor etwas herauskam.
		l.beginnen(a, 102, null);
		expect(zuletzt()).toBeNull();
		pruefe('offen', 150);
		l.beginnen(a, 160, null);
		expect(zuletzt()).toMatchObject({ stand: 'haengt', haengt: ['Tor zu'] });
		pruefe('zu', 170);
		pruefe('zu', 160 + 245);
		pruefe('zu', 160 + 901);
		expect(zuletzt()).toMatchObject({ stand: 'fertig', haengt: [] });
		expect(l.zaehler.get('a')).toEqual({ fertig: 1, haengt: 1 });
	});
	it('endet nach einer Viertelstunde, oder nach dem letzten Punkt', () => {
		expect(lauf_ende_s(P)).toBe(900);
		expect(lauf_ende_s([{ soll: 'an', text: 'x', nach: 1800 }])).toBe(1880);
	});
});

describe('Einen Punkt zusammenstellen', () => {
	it('heißt von selbst, was er prüft; ab vier nur die Zahl', () => {
		expect(punkt_text('zu', ['Garagentor'])).toBe('Garagentor zu');
		expect(punkt_text('ab', ['Haustür', 'Garagentür'])).toBe('Haustür und Garagentür abgeschlossen');
		expect(punkt_text('licht_aus', ['Küche', 'Flur', 'Bad'])).toBe('Licht aus: Küche, Flur und Bad');
		expect(punkt_text('licht_aus', ['a', 'b', 'c', 'd'])).toBe('Licht aus in 4 Räumen');
		expect(punkt_text('zu', ['a', 'b', 'c', 'd'])).toBe('4 Türen und Fenster zu');
		expect(punkt_text('aus', ['Kameras'])).toBe('Kameras aus');
		expect(punkt_text('an', [])).toBe('');
	});
	it('bietet an, was dazu passt', () => {
		const x = h([g('cover.t', 'tor'), g('sensor.f', 'oeffnung'), g('lock.s', 'schloss'), g('switch.k', 'schalter'), g('light.a', 'licht', { raum: 'kueche' }), g('cover.r', 'rollladen', { raum: 'bad' })], [r('kueche'), r('bad')]);
		const ids = (soll: Pruefung['soll']) => waehlbar(x, soll).map((w) => w.id);
		expect(ids('zu')).toEqual(['cover.t', 'sensor.f']);
		expect(ids('ab')).toEqual(['lock.s']);
		expect(ids('licht_aus')).toEqual(['kueche']);
		expect(ids('aus')).toEqual(['switch.k']);
	});
	it('findet wieder, was gewählt war, und wann er dran ist', () => {
		expect(gewaehlt({ soll: 'licht_aus', text: 'x', raeume: ['kueche'], ids: ['light.a'] })).toEqual(['kueche']);
		expect(gewaehlt({ soll: 'zu', text: 'x' })).toEqual([]);
		expect([wann_text({ soll: 'zu', text: 'x' }), wann_text({ soll: 'zu', text: 'x', nach: 300 })]).toEqual(['', 'erst 5\u00a0Minuten nach dem Start']);
		expect([20, 60, 90, 120].map(dauer_text)).toEqual(['20\u00a0Sekunden', '1\u00a0Minute', '90\u00a0Sekunden', '2\u00a0Minuten']);
		// Krumme Werte aus einer Datei bleiben wählbar, sonst gingen sie beim Sichern verloren.
		expect(stufen([20, 60], 45)).toEqual([20, 45, 60]);
	});
	it('beim Zeichen springt nichts: Welches gerade gewählt ist, ändert die Reihe nicht', () => {
		expect(zur_wahl_zeichen('sonne')).toEqual([...ZEICHEN]);
		expect(zur_wahl_zeichen()).toEqual([...ZEICHEN]);
		// Eins aus einer eingespielten Einrichtung, das hier nicht angeboten wird, geht nicht verloren.
		expect(zur_wahl_zeichen('usv')).toEqual(['usv', ...ZEICHEN]);
	});
});

describe('Ist alles zu? Für Programme', () => {
	const t = (id: string, werte: Partial<Geraet>) => g(id, 'oeffnung', { stand: 'zu', ...werte });
	const frage = (l: Geraet[], werte = {}) => haus_json(h(l, [], werte)).alles_zu;

	it('ja, nein, oder ehrlich: weiß ich nicht', () => {
		expect(frage([t('a', {}), g('t', 'tor', { stand: 'zu' })])).toBe(true);
		expect(frage([t('a', { stand: 'gekippt' }), t('b', { weg: true, stand: null })])).toBe(false);
		expect(frage([t('a', {}), t('b', { weg: true, stand: null })])).toBeNull();
		expect(frage([t('a', {}), t('b', { innen: true, stand: 'offen' })])).toBe(true);
		expect(frage([])).toBeNull();
		expect(frage([t('a', {})], { leitung: 'getrennt' })).toBeNull();
	});
	it('eine Person, deren Ort niemand kennt, ist kein stummes Gerät', () => {
		const { stumm, zahlen } = haus_json(h([g('person.a', 'person', { weg: true }), g('light.a', 'licht', { weg: true })]));
		expect([stumm.map((x) => x.id), zahlen.stumm]).toEqual([['light.a'], 1]);
	});
	it('Schlösser genauso', () => {
		const s = (l: Partial<Geraet>[]) => haus_json(h(l.map((w, i) => g(`lock.${i}`, 'schloss', w)))).abgeschlossen;
		expect([s([{ zu: true }]), s([{ zu: true }, { zu: false }]), s([{ zu: true }, { zu: null }]), s([{ zu: true, weg: true }]), s([])]).toEqual([true, false, null, null, null]);
	});
});

describe('Was der Haushalt Hus erlaubt', () => {
	it('gilt zusätzlich zur Rolle', () => {
		expect(darf_schalten('alles', 'klima', ['heizung'])).toBe(false);
		expect(darf_schalten('alles', 'klima', [])).toBe(true);
		expect(darf_schalten('kind', 'klima', [])).toBe(false);
		expect(darf_schalten('kind', 'licht', ['heizung', 'schalter', 'fernseher', 'oeffnen'])).toBe(true);
		// Schließen geht immer, nur öffnen lässt sich abschalten.
		expect(darf_schalten('alles', 'tor', ['oeffnen'])).toBe(true);
		expect(darf_oeffnen('alles', ['oeffnen'])).toBe(false);
	});
});

describe('Maschinenzeiten für Programme', () => {
	const bis = 1900000000;
	const maschine = (symbol: string, werte: Partial<Geraet> = {}) => g('sensor.' + symbol, 'maschine', { symbol, an: true, raum: 'bad', ...werte });
	it('gibt auch ruhende Maschinen aus, kennzeichnet grobe Schätzungen und lässt andere Geräte weg', () => {
		const l = [maschine('spuelmaschine', { fertig_etwa: bis }), maschine('waschmaschine', { fertig_um: bis + 300 }), maschine('trockner', { an: false, fertig_um: bis }), maschine('usv'), g('valve.a', 'ventil', { fertig_um: bis })];
		const m = haus_json(h(l, [r('bad', { name: 'Bad' })]), bis - 60).maschinen;
		expect(m).toHaveLength(3);
		expect(m).toContainEqual({ id: 'sensor.spuelmaschine', name: 'sensor.spuelmaschine', art: 'spuelmaschine', raum: 'Bad', laeuft: true, fertig_um: new Date(bis * 1000).toISOString(), ungefaehr: true });
		expect(m).toContainEqual(expect.objectContaining({ art: 'waschmaschine', fertig_um: new Date((bis + 300) * 1000).toISOString(), ungefaehr: false }));
		expect(m).toContainEqual(expect.objectContaining({ art: 'trockner', laeuft: false, fertig_um: null, ungefaehr: false }));
	});
	it('meldet bei fehlender Verbindung oder Maschine keine alte Zeit und kein vermeintliches Ende', () => {
		for (const weg of [true, false]) {
			const x = h([maschine('trockner', { weg, fertig_um: bis })], [], { leitung: weg ? 'ja' : 'getrennt' });
			expect(haus_json(x, bis - 60).maschinen).toMatchObject([{ laeuft: null, fertig_um: null, ungefaehr: false }]);
		}
	});
	it('unterscheidet ein fremdes Wort von einem am Strom erkannten Lauf', () => {
		const stand = (an: boolean) => haus_json(h([maschine('trockner', { an, text: 'Sonderprogramm', fertig_etwa: bis })]), bis - 60).maschinen[0];
		expect(stand(false).laeuft).toBeNull();
		expect(stand(true)).toMatchObject({ laeuft: true, ungefaehr: true });
	});
	it('nimmt verstrichene Zeiten zurück, auch wenn sie noch läuft', () => {
		expect(haus_json(h([maschine('spuelmaschine', { fertig_etwa: bis })]), bis).maschinen).toMatchObject([{ laeuft: true, fertig_um: null, ungefaehr: false }]);
	});
});
