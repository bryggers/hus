/**
 * Nur was wirklich stimmt, steht da: Meldet sich etwas nicht, heißt es weder „zu“ noch
 * „an“ noch „keiner da“. Dazu alles, was eine Seite ganz verschwinden ließe, weil zwei
 * Zeilen dieselbe Kennung haben.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { auswerten, pruefen, type Pruefung } from '#lib/ablauf';
import { einarbeiten, licht_text, offene, type Etage, type Geraet, type Haus, type Kontakt } from '#lib/haus';
import { raum_stand } from '#lib/hausbild';
import { alle_weg, meldungen, standsatz, weg_text, wer_ist_da } from '#lib/jetzt';
import { deuten, type HaZustand } from '#lib/server/ha/modell';
import { aenderung_fuer_die_wand, fuer_die_wand } from '#lib/server/fuer_die_wand';
import { haus_json } from '#lib/server/uebersicht';
import { gruppen, tueren_satz, zugang_satz } from '#lib/tueren';
import { was_offen_ist } from '#lib/wand';
import { g, h, r } from './hilfe';

const satz = (x: Haus) => standsatz(x).map((t) => t.text).join('');
const JETZT = new Date('2026-12-22T21:30:00+01:00');
const etage = (id: string, name: string, art: Etage['art'] = 'haus', rang = 0): Etage => ({ id, name, art, rang });
const doppelte = (l: string[]) => l.filter((x, i) => l.indexOf(x) !== i);

describe('„Alles aus“ auf „Jetzt“', () => {
	const [fenster, weg, da] = [g('sensor.f', 'oeffnung', { stand: 'zu' }), g('person.a', 'person', { da: false }), g('person.a', 'person', { da: true })];
	const heizluefter = (werte: Partial<Geraet> = {}) => g('switch.h', 'schalter', { lang: 'Heizlüfter Bad', an: true, ...werte });
	const [lg, apple] = [(an: boolean) => g('media_player.lg', 'tv', { lang: 'LG TV', an, laeuft: false, ohne_fernbedienung: true }), (laeuft: boolean) => g('media_player.a', 'tv', { lang: 'Apple TV', an: true, laeuft })];
	it('steht nicht da, solange noch etwas anderes an ist. Sind alle weg, steht dort, was', () => {
		expect(satz(h([fenster, weg, heizluefter()]))).toBe('Keiner zu Hause. Alles zu, Heizlüfter Bad an.');
		expect(standsatz(h([fenster, weg, heizluefter()])).map((t) => t.art)).toEqual([undefined, undefined, 'offen', undefined]);
		expect(satz(h([fenster, weg, heizluefter(), lg(true)]))).toBe('Keiner zu Hause. Alles zu, Heizlüfter Bad an, LG TV an.');
		expect(satz(h([fenster, weg, heizluefter(), lg(true), apple(true), g('switch.x', 'schalter', { an: true })]))).toBe('Keiner zu Hause. Alles zu, Heizlüfter Bad und 3\u00a0mehr an.');
		expect(satz(h([fenster, weg, heizluefter(), g('light.a', 'licht', { an: true })]))).toBe('Keiner zu Hause. Ein Licht an, Heizlüfter Bad an.');
	});
	it('zählt laufende Beregnung, Musik und Heizbetrieb, aber kein Thermostat in Bereitschaft', () => {
		for (const x of [g('valve.beet', 'ventil', { an: true }), g('media_player.bad', 'homepod', { an: true }), g('climate.bad', 'klima', { heizt: true })])
			expect(satz(h([fenster, da, x])), x.id).toBe('Einer zu Hause. Alles zu, kein Licht an.');
		expect(satz(h([fenster, da, g('climate.bad', 'klima', { an: true, heizt: false })]))).toContain('alles aus');
	});
	it('ist jemand da, läuft eben etwas. Behauptet wird dann nur, was stimmt', () => {
		for (const x of [heizluefter(), lg(true), apple(true)]) expect(satz(h([fenster, da, x])), x.lang).toBe('Einer zu Hause. Alles zu, kein Licht an.');
		expect(satz(h([fenster, g('cover.t', 'tor', { stand: null, weg: true }), da, lg(true)]))).toBe('Einer zu Hause. Eine Meldung fehlt, sonst alles zu, kein Licht an.');
		expect(satz(h([g('sensor.g', 'oeffnung', { stand: 'offen', lang: 'Fenster Ida' }), da, lg(true)]))).toBe('Einer zu Hause. Fenster Ida offen, kein Licht an.');
	});
	it('was nur bereitsteht, oft kurz läuft oder einen Zweck hat, zählt nicht, und ein Apple TV erst, wenn er etwas spielt', () => {
		for (const x of [heizluefter({ laeuft: false }), heizluefter({ leise: true }), heizluefter({ zweck: 'gaeste' }), heizluefter({ an: false }), heizluefter({ weg: true }), lg(false), apple(false)])
			expect([satz(h([fenster, weg, x])), satz(h([fenster, da, x]))], JSON.stringify(x)).toEqual(['Keiner zu Hause. Alles zu, alles aus.', 'Einer zu Hause. Alles zu, alles aus.']);
	});
});

describe('„Alles zu“ auf „Jetzt“', () => {
	const tor = (werte: Partial<Geraet>) => g('cover.tor', 'tor', { lang: 'Garagentor', ...werte });
	it('steht nicht da, wenn sich ein Tor, ein Schloss oder ein Fenster nicht meldet, auch unter „Türen“ nicht. Dann heißt es „sonst“', () => {
		const tueren = (x: Haus) => tueren_satz(x).map((t) => t.text).join('');
		expect([satz(h([tor({ stand: 'zu' })])), tueren(h([tor({ stand: 'zu' })]))]).toEqual(['Alles zu, alles aus.', 'Alles zu.']);
		const [stumm, fenster] = [tor({ stand: null, weg: true }), g('sensor.f', 'oeffnung', { stand: 'zu' })];
		expect([satz(h([stumm, fenster])), tueren(h([stumm, fenster]))]).toEqual(['Eine Meldung fehlt, sonst alles zu und aus.', 'Eine Meldung fehlt, sonst alles zu.']);
		expect([...standsatz(h([stumm, fenster])), ...tueren_satz(h([stumm, fenster]))].some((t) => t.art === 'gut'), 'Grün ist es dann auch nicht').toBe(false);
		const [auf, schloss] = [g('sensor.g', 'oeffnung', { stand: 'gekippt', lang: 'Fenster Ida' }), g('lock.s', 'schloss', { weg: true })];
		expect(tueren(h([stumm, auf]))).toBe('Fenster Ida gekippt, eine Meldung fehlt, sonst alles zu.');
		expect(tueren(h([stumm, schloss, auf]))).toBe('Fenster Ida gekippt, 2\u00a0Meldungen fehlen, sonst alles zu.');
		expect(tueren(h([stumm, fenster, g('lock.o', 'schloss', { zu: false })]))).toBe('Eine Meldung fehlt, sonst alles zu, aber nicht alles abgeschlossen.');
		// Darf eins offen stehen, solange jemand da ist, steht es ohne Farbe davor.
		const garten = g('binary_sensor.t', 'oeffnung', { stand: 'offen', lang: 'Terrassentür', nur_weg: true });
		expect(tueren(h([stumm, garten, g('person.a', 'person', { da: true })]))).toBe('Terrassentür offen, eine Meldung fehlt, sonst alles zu.');
		expect(satz(h([stumm, garten, g('person.a', 'person', { da: true })]))).toBe('Einer zu Hause. Alles aus. Eine Meldung fehlt.');
		// Behauptet der Satz gar nicht, dass alles zu ist, genügt es am Ende.
		expect(satz(h([stumm, schloss, g('light.a', 'licht', { an: true })]))).toBe('Ein Licht an. 2\u00a0Meldungen fehlen.');
		expect(satz(h([stumm, auf]))).toBe('Fenster Ida gekippt, alles aus. Eine Meldung fehlt.');
		expect(satz(h([stumm, fenster, g('sensor.o', 'maschine', { symbol: 'backofen', name: 'Backofen', an: true })]))).toBe('Eine Meldung fehlt, sonst alles zu, Backofen an.');
	});
	/* Die Integration lädt nicht, an der alle Kontakte und Lampen hängen: der häufigste Ausfall in solchen Häusern. */
	it('und auch nicht „sonst“, wenn sich gar kein Zugang meldet', () => {
		const tueren = (x: Haus) => tueren_satz(x).map((t) => t.text).join('');
		const [f1, f2, zu] = [g('b.1', 'oeffnung', { stand: null, weg: true }), g('b.2', 'oeffnung', { stand: null, weg: true }), g('b.3', 'oeffnung', { stand: 'zu' })];
		const [aus, an, stumm] = [g('light.a', 'licht'), g('light.b', 'licht', { an: true }), (n: number) => g(`light.s${n}`, 'licht', { weg: true })];
		const KEINE = 'Von keiner Tür und keinem Fenster kommt gerade eine Meldung.';
		expect([satz(h([f1, f2, aus])), satz(h([f1, f2, an])), tueren(h([f1, f2]))]).toEqual([`Alles aus. ${KEINE}`, `Ein Licht an. ${KEINE}`, KEINE]);
		expect(satz(h([f1, f2, stumm(1), stumm(2)]))).toBe('Von keiner Tür, keinem Fenster und keiner Lampe kommt gerade eine Meldung.');
		expect(satz(h([f1, f2, g('person.a', 'person', { da: false }), g('sensor.o', 'maschine', { symbol: 'backofen', name: 'Backofen', an: true })]))).toBe(`Keiner zu Hause. Backofen an. ${KEINE}`);
		expect(tueren(h([f1, f2, g('lock.s', 'schloss', { zu: false })]))).toBe(`${KEINE} Nicht alles abgeschlossen.`);
		// Ein Tor, dessen Stand Home Assistant nur annimmt, ist auch keine Meldung.
		expect(satz(h([f1, g('cover.h', 'tor', { lang: 'Hoftor', stand: null, vermutet: 'zu' })]))).toBe(`Alles aus. ${KEINE}`);
		// Von einer einzigen Tür genügt es, dass ihre Meldung fehlt. Und eine, die sich meldet, reicht für „sonst“.
		expect([satz(h([f1])), tueren(h([f1])), satz(h([f1, f2, zu]))]).toEqual(['Alles aus. Eine Meldung fehlt.', 'Eine Meldung fehlt.', '2\u00a0Meldungen fehlen, sonst alles zu und aus.']);
		expect([...standsatz(h([f1, f2, aus])), ...tueren_satz(h([f1, f2]))].some((t) => t.art), 'ohne Farbe').toBe(false);
	});
	it('„alles aus“ steht nicht da, solange sich eine Lampe nicht meldet', () => {
		const [zu, auf, aus, an, stumm] = [tor({ stand: 'zu' }), g('b.a', 'oeffnung', { stand: 'offen', lang: 'Haustür' }), g('light.a', 'licht'), g('light.b', 'licht', { an: true }), (n: number) => g(`light.s${n}`, 'licht', { weg: true })];
		expect([satz(h([zu, aus, stumm(1)])), satz(h([zu, aus, stumm(1), stumm(2)])), satz(h([zu, stumm(1), stumm(2)])), satz(h([zu, stumm(1)]))]).toEqual(['Alles zu, eine Lampe meldet sich nicht.', 'Alles zu, 2\u00a0Lampen melden sich nicht.', 'Alles zu, keine Lampe meldet sich.', 'Alles zu, eine Lampe meldet sich nicht.']);
		expect([satz(h([auf, stumm(1)])), satz(h([stumm(1), aus])), satz(h([g('b.w', 'oeffnung', { stand: null, weg: true }), zu, stumm(1)]))]).toEqual(['Haustür offen, eine Lampe meldet sich nicht.', 'Eine Lampe meldet sich nicht.', 'Eine Meldung fehlt, sonst alles zu, eine Lampe meldet sich nicht.']);
		expect(standsatz(h([zu, stumm(1)])).some((t) => t.art), 'Grün ist es dann auch nicht').toBe(false);
		// Brennt eine, behauptet der Satz nicht, dass alles aus ist.
		expect(satz(h([zu, an, stumm(1)]))).toBe('Ein Licht an.');
		// In einem Raum und auf einer Etage dasselbe.
		expect([licht_text([aus]), licht_text([aus, stumm(1)]), licht_text([stumm(1)]), licht_text([an, stumm(1)]), licht_text([])]).toEqual(['Licht aus', null, null, 'Licht an', null]);
		const bad = (...l: Geraet[]) => raum_stand(h(l.map((x) => ({ ...x, raum: 'bad' })), [r('bad')]), r('bad')).vorlesen;
		expect([bad(aus), bad(aus, stumm(1)), bad(an, stumm(1))]).toEqual(['bad, Licht aus', 'bad', 'bad, Licht an']);
	});
	it('steht nur da, wenn Hus eine Tür, ein Tor oder ein Fenster nach draußen kennt. Sonst heißt es, was Hus weiß', () => {
		const saetze = (...l: Geraet[]) => [satz(h(l)), tueren_satz(h(l)).map((t) => t.text).join('')];
		const [schloss, innen, ofen] = [(zu: boolean) => g('lock.s', 'schloss', { zu, lang: 'Haustür' }), g('b.i', 'oeffnung', { innen: true, stand: 'zu' }), g('sensor.o', 'maschine', { symbol: 'backofen', name: 'Backofen', an: true })];
		expect(saetze(g('light.a', 'licht'))).toEqual(['Alles aus.', '']);
		expect(saetze(innen)).toEqual(['Alles aus.', '']);
		expect([saetze(schloss(true)), saetze(schloss(false))]).toEqual([['Alles aus.', 'Haustür abgeschlossen.'], ['Alles aus.', 'Haustür nicht abgeschlossen.']]);
		expect([saetze(schloss(true), g('lock.t', 'schloss', { zu: true })), saetze(schloss(true), g('lock.t', 'schloss', { zu: false })), saetze(schloss(true), g('lock.t', 'schloss', { weg: true }))].map((x) => x[1])).toEqual(['Alles abgeschlossen.', 'Nicht alles abgeschlossen.', 'Eine Meldung fehlt.']);
		expect([satz(h([ofen])), satz(h([schloss(true), g('lock.t', 'schloss', { weg: true })]))]).toEqual(['Backofen an.', 'Alles aus. Eine Meldung fehlt.']);
		expect([...standsatz(h([schloss(true)])), ...tueren_satz(h([schloss(true)]))].some((t) => t.art === 'gut'), 'Grün ist es dann auch nicht').toBe(false);
	});
	it('nimmt Home Assistant den Stand nur an, weiß es niemand: „unbekannt“, nie „zu“', () => {
		const [fenster, hoftor] = [g('sensor.f', 'oeffnung', { stand: 'zu' }), g('cover.h', 'tor', { lang: 'Hoftor', stand: null, vermutet: 'zu' })];
		const saetze = (...l: Geraet[]) => [satz(h(l)), tueren_satz(h(l)).map((t) => t.text).join('')];
		expect(saetze(fenster, hoftor)).toEqual(['Hoftor unbekannt, sonst alles zu und aus.', 'Hoftor unbekannt, sonst alles zu.']);
		expect(saetze(hoftor, g('light.a', 'licht', { an: true }))).toEqual(['Ein Licht an. Hoftor unbekannt.', 'Hoftor unbekannt.']);
		const einfahrt = { ...hoftor, id: 'cover.e', lang: 'Einfahrtstor' };
		expect(tueren_satz(h([einfahrt, g('sensor.g', 'oeffnung', { stand: 'gekippt', lang: 'Fenster Ida' })])).map((t) => t.text).join(''), 'Ein Name bleibt groß').toBe('Fenster Ida gekippt, Einfahrtstor unbekannt, sonst alles zu.');
		expect(saetze(hoftor, einfahrt)).toEqual(['Alles aus. Hoftor und Einfahrtstor unbekannt.', 'Hoftor und Einfahrtstor unbekannt.']);
		expect(saetze(fenster, hoftor, einfahrt, { ...hoftor, id: 'cover.x' }, tor({ stand: null, weg: true }))[1]).toBe('Eine Meldung fehlt, Hoftor und 2\u00a0mehr unbekannt, sonst alles zu.');
		expect(was_offen_ist(h([fenster, hoftor]), JETZT)).toMatchObject({ gross: 'Nichts offen gemeldet', klein: 'Hoftor unbekannt' });
		expect(haus_json(h([fenster, hoftor])).alles_zu).toBeNull();
		// Glaubt Home Assistant, dass es offen ist, steht es vorsichtshalber so da, mit dem Knopf dazu.
		const offen = { ...hoftor, stand: 'offen', vermutet: 'offen' } as const;
		expect([satz(h([fenster, offen])), haus_json(h([fenster, offen])).alles_zu]).toEqual(['Hoftor offen, alles aus.', false]);
		expect(meldungen(h([offen]), JETZT, 12)).toMatchObject([{ titel: 'Hoftor', neben: 'zuletzt geöffnet, ob es zu ist, meldet niemand', tun: { was: 'zu' } }]);
		expect([hoftor, offen, { ...hoftor, vermutet: 'unbekannt' as const }].map((x) => zugang_satz(h([]), x))).toEqual(['Hoftor: zuletzt geschlossen, ob es zu ist, meldet niemand.', 'Hoftor: zuletzt geöffnet, ob es zu ist, meldet niemand.', 'Hoftor: Stand unbekannt.']);
	});
	it('die Tür an einem Schloss zählt, auch wenn jemand ihren Kontakt ausgeblendet hat', () => {
		const schloss = (kontakt: Partial<Kontakt>, werte: Partial<Geraet> = {}) => g('lock.s', 'schloss', { zu: true, lang: 'Garagentür', raum: 'garage', tuer: 'binary_sensor.t', kontakt: { name: 'Garagentür', stand: 'zu', seit: 0, ...kontakt }, ...werte });
		const [fenster, offen] = [g('sensor.f', 'oeffnung', { stand: 'zu' }), schloss({ stand: 'offen' })];
		expect([satz(h([fenster, offen])), haus_json(h([fenster, offen])).alles_zu, satz(h([schloss({})]))]).toEqual(['Garagentür offen, alles aus.', false, 'Alles zu, alles aus.']);
		expect(meldungen(h([fenster, offen]), JETZT, 12)).toMatchObject([{ titel: 'Garagentür', symbol: 'tuer-offen' }]);
		expect(doppelte(meldungen(h([fenster, offen, g('person.a', 'person', { da: false })]), JETZT, 12).map((m) => m.id))).toEqual([]);
		expect([satz(h([fenster, schloss({ fehlt: 'Türflügel' })])), satz(h([fenster, schloss({ stand: 'offen', innen: true })]))]).toEqual(['Eine Meldung fehlt, sonst alles zu und aus.', 'Alles zu, alles aus.']);
		// Steht sie auch für sich da, zählt sie nur einmal.
		expect(offene(h([offen, g('binary_sensor.t', 'oeffnung', { stand: 'offen' })])).map((x) => x.id)).toEqual(['binary_sensor.t']);
		// An der Wand auch. Das Schloss selbst geht nicht hinaus.
		const wand = fuer_die_wand(h([fenster, offen], [], { etagen: [etage('eg', 'Unten')] }));
		expect([was_offen_ist(wand, new Date(1e6))?.gross, Object.keys(wand.geraete).sort(), JSON.stringify(wand).includes('lock.')]).toEqual(['Garagentür offen', ['sensor.f', 'tuer:s'], false]);
		const zu = schloss({ stand: 'zu' });
		expect(aenderung_fuer_die_wand({ geraete: [zu] }, h([fenster, zu], [], { etagen: [etage('eg', 'Unten')] }))?.geraete).toMatchObject([{ id: 'tuer:s', stand: 'zu' }]);
		// Hat es keinen Kontakt, aber gerade die Falle gezogen, geht die Tür auf.
		const gezogen = g('lock.s', 'schloss', { zu: false, lang: 'Haustür', gezogen: true });
		expect(satz(h([fenster, gezogen]))).toBe('Haustür offen, alles aus.');
		// An der Wand auch, und zwar gleich: Dort kommt nach dem Laden nichts mehr dazu. Solange die Falle zu ist, zählt sie nicht und nennt nicht einmal ihren Namen.
		const eg = { etagen: [etage('eg', 'Unten')] };
		const ruht = { ...gezogen, gezogen: undefined, zu: true, seit: 500 };
		const vorher = fuer_die_wand(h([fenster, ruht], [], eg));
		expect([was_offen_ist(vorher, JETZT)?.gross, was_offen_ist(fuer_die_wand(h([ruht], [], eg)), JETZT), JSON.stringify(vorher).includes('Haustür')]).toEqual(['Alles zu', null, false]);
		const nachher = einarbeiten(vorher, aenderung_fuer_die_wand({ geraete: [gezogen] }, h([fenster, gezogen], [], eg))!);
		expect(was_offen_ist(nachher, JETZT)?.gross).toBe('Haustür offen');
		expect(was_offen_ist(einarbeiten(nachher, aenderung_fuer_die_wand({ geraete: [ruht] }, h([fenster, ruht], [], eg))!), JETZT)?.gross).toBe('Alles zu');
	});
	it('am Tor steht, wer fehlt', () => {
		const text = (fehlt?: string[]) => [weg_text(tor({ stand: null, weg: true, fehlt })), zugang_satz(h([]), tor({ stand: null, weg: true, fehlt }))];
		expect([text(), text(['Links']), text(['Links', 'Rechts'])]).toEqual([
			['meldet sich nicht', 'Garagentor meldet sich nicht.'],
			['Links meldet sich nicht', 'Garagentor: Links meldet sich nicht.'],
			['Links und Rechts melden sich nicht', 'Garagentor: Links und Rechts melden sich nicht.']
		]);
	});
	it('eine stumme Innentür ist dafür kein Grund', () => {
		expect(satz(h([tor({ stand: 'zu' }), g('b.i', 'oeffnung', { innen: true, weg: true, stand: null }), g('light.a', 'licht')]))).toBe('Alles zu, alles aus.');
	});
});

describe('Wer da ist', () => {
	const p = (id: string, werte: Partial<Geraet>) => g(`person.${id}`, 'person', werte);
	it('weiß Home Assistant es nicht, etwa gleich nach seinem Neustart, ist nicht „keiner“ da', () => {
		const unbekannt = h([p('a', { weg: true, da: false }), p('b', { weg: true, da: false })]);
		expect(wer_ist_da(unbekannt)).toBeNull();
		expect(alle_weg(unbekannt)).toBe(false);
		// Einer ist sicher weg, vom anderen weiß es niemand.
		expect(alle_weg(h([p('a', { da: false }), p('b', { weg: true, da: false })]))).toBe(false);
		expect(wer_ist_da(h([p('a', { da: true }), p('b', { weg: true, da: false })]))).toBe('Einer zu Hause.');
		expect(wer_ist_da(h([p('a', { da: false }), p('b', { da: false })]))).toBe('Keiner zu Hause.');
	});
	it('und dann mahnt Hus auch keine Kameras an', () => {
		const kameras = g('input_boolean.k', 'schalter', { zweck: 'kameras', an: false, lang: 'Kameras' });
		expect(meldungen(h([p('a', { weg: true, da: false }), kameras]), JETZT, 12)).toEqual([]);
	});
});

describe('Ein Schloss, das nicht abgeschlossen ist', () => {
	const haus = (tuer: Partial<Geraet>) => h([g('person.a', 'person', { da: true }), g('lock.s', 'schloss', { zu: false, lang: 'Garagentür', tuer: 'binary_sensor.k' }), g('binary_sensor.k', 'oeffnung', { lang: 'Garagentür', innen: true, ...tuer })]);
	it('wird nachts gemahnt, auch wenn der Kontakt an der Tür leer ist', () => {
		expect(meldungen(haus({ stand: 'zu' }), JETZT, 22).map((m) => m.id)).toEqual(['lock.s']);
		expect(meldungen(haus({ stand: null, weg: true }), JETZT, 22).map((m) => m.id)).toEqual(['lock.s']);
		// Steht die Tür offen, führe der Riegel ins Leere.
		expect(meldungen(haus({ stand: 'offen' }), JETZT, 22)).toEqual([]);
	});
	it('klemmt es, steht das da: Ob abgeschlossen ist, weiß dann niemand', () => {
		const x = haus({ stand: 'zu' });
		const klemmt = { ...x, geraete: { ...x.geraete, 'lock.s': { ...x.geraete['lock.s'], stoerung: true as const } } };
		expect(meldungen(klemmt, JETZT, 22)).toMatchObject([{ id: 'lock.s', neben: 'klemmt', art: 'warnung' }]);
		// „Alles zu, alles aus“ allein klänge, als wäre nichts. Tagsüber und mit jemandem zu Hause steht es bei den Türen.
		const satz = (um: string) => standsatz(klemmt, new Date(um)).map((t) => t.text).join('');
		expect([satz('2026-12-20T23:00:00+01:00'), satz('2026-12-20T14:00:00+01:00')]).toEqual(['Einer zu Hause. Garagentür klemmt, sonst alles aus.', 'Einer zu Hause. Alles aus.']);
		expect(meldungen(x, JETZT, 22)).toMatchObject([{ id: 'lock.s', neben: 'nicht abgeschlossen', art: 'offen' }]);
	});
});

describe('Lichter', () => {
	it('in einem Raum, den Hus nicht zeigt, hinterlassen kein leeres Komma', () => {
		const x = h([g('light.a', 'licht', { raum: 'verborgen', an: true }), g('light.b', 'licht', { raum: 'kueche', an: true })], [r('kueche', { name: 'Küche' })]);
		expect(meldungen(x, JETZT, 12)[0].neben).toBe('Küche');
	});
});

describe('Ein Ablauf', () => {
	const an: Pruefung = { soll: 'an', text: 'Waschmaschine an', ids: ['binary_sensor.w'] };
	it('hält eine Maschine, die sich nicht meldet, nicht für angeschaltet', () => {
		expect(pruefen(an, h([g('binary_sensor.w', 'maschine', { weg: true, an: false })]), 60).stand).toBe('haengt');
		expect(pruefen({ ...an, soll: 'aus' }, h([g('binary_sensor.w', 'maschine', { weg: true, an: false })]), 60).stand).toBe('gut');
		expect(pruefen({ soll: 'an', text: 'x', ids: ['light.weg'] }, h([]), 60).stand).toBe('haengt');
		expect(auswerten([an], h([]), 60, new Set()).stand).toBe('haengt');
	});
});

describe('Im Grundriss', () => {
	it('heißt es nur „Tor zu“, wenn jedes Tor des Raums zu ist', () => {
		const text = (...l: Partial<Geraet>[]) => raum_stand(h(l.map((w, i) => g(`cover.${i}`, 'tor', { raum: 'garage', rang: i, ...w })), [r('garage')]), r('garage')).text;
		expect(text({ stand: 'zu' }, { stand: 'zu' })).toBe('Tor zu');
		expect(text({ stand: 'zu' }, { stand: null, weg: true })).toBe('');
	});
});

describe('Was Home Assistant sagt, Hus aber nicht versteht', () => {
	const d = { id: 'x', art: 'oeffnung', name: 'x', lang: 'x', raum: null, symbol: '', rang: 0 } as const;
	const z = (state: string): HaZustand => ({ state, attributes: {}, seit: 100 });
	it('ist weder zu noch offen: Es meldet sich nicht', () => {
		expect(deuten(d, z('geschlossen'))).toMatchObject({ weg: true, stand: null });
		expect(deuten(d, z('constructor'))).toMatchObject({ weg: true, stand: null });
	});
	it('ein Dachfenster mit Antrieb, das jemand als Fenster einträgt, steht offen, solange es fährt', () => {
		expect(['opening', 'closing', 'open', 'closed'].map((s) => deuten(d, z(s)).stand)).toEqual(['offen', 'offen', 'offen', 'zu']);
	});
});

describe('Kennungen unter „Türen“', () => {
	it('sind verschieden, auch wenn ein Bereich heißt wie eine Etage: Sonst bricht die Seite ab', () => {
		// In Home Assistant heißen Etage „Garten“ und Bereich „Garten“ beide `garten`.
		const x = h(
			[g('cover.gartentor', 'tor', { raum: 'garten', stand: 'zu' }), g('binary_sensor.huette', 'oeffnung', { raum: 'huette', stand: 'zu' }), g('binary_sensor.i', 'oeffnung', { raum: 'huette', innen: true, stand: 'zu' }), g('lock.innen', 'schloss', { raum: 'innen', zu: true }), g('lock.ohne', 'schloss', { raum: 'ohne', zu: true }), g('binary_sensor.x', 'oeffnung', { stand: 'zu' })],
			[r('garten', { name: 'Garten', etage: 'garten' }), r('huette', { name: 'Hütte', etage: 'garten' }), r('innen', { etage: 'garten' }), r('ohne', { etage: 'garten' })],
			{ etagen: [etage('garten', 'Garten', 'draussen')] }
		);
		expect(gruppen(x).length).toBeGreaterThan(4);
		expect(doppelte(gruppen(x).map((y) => y.id))).toEqual([]);
		// Räume behalten ihre Kennung, daran erkennt die Seite, wo es Face ID braucht.
		expect(gruppen(x)[0].id).toBe('garten');
	});
});

it('ist ein Kontakt am Schloss ausgeblendet und meldet sich nicht, erfahren Programme trotzdem, woran es liegt', () => {
	const x = haus_json(h([g('lock.nuki', 'schloss', { lang: 'Haustür', zu: true, tuer: 'binary_sensor.nuki', kontakt: { name: 'Haustür', stand: null, seit: 0 } }), g('binary_sensor.f', 'oeffnung', { form: 'fenster', stand: 'zu' })]));
	expect([x.alles_zu, x.stumm.map((y) => [y.id, y.name, y.art])]).toEqual([null, [['tuer:nuki', 'Haustür', 'tuer']]]);
});

it('docs/api.md nennt jede Art, die unter „stumm“ stehen kann', () => {
	const zeile = readFileSync('../docs/api.md', 'utf8').split('\n').find((z) => z.startsWith('| `stumm` |'))!;
	const arten = (['licht', 'rollladen', 'markise', 'tor', 'schloss', 'oeffnung', 'klima', 'schalter', 'szene', 'maschine', 'maeher', 'tv', 'kamera'] as const).map((art) => g(`x.${art}`, art, { weg: true }));
	expect(haus_json(h(arten)).stumm.filter((x) => !zeile.includes(`\`${x.art}\``))).toEqual([]);
});
