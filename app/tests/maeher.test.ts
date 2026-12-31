/** Der Mähroboter: was er tut, in Worten, wo er im Grundriss ist, was seine Integration schickt, und seine Seite. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { RASMUS } from '../werkzeuge/spielmaeher';
import { huelle, type Rechteck } from '#lib/flaechen';
import { blaetter, type Grundriss, type PlanMaeher } from '#lib/grundriss';
import { einarbeiten, type Geraet, type Haus } from '#lib/haus';
import { raum_stand, raum_zeile } from '#lib/hausbild';
import { meldungen, standsatz } from '#lib/jetzt';
import { aufs_blatt, geschafft, im_raum_text, ist_unterwegs, kurz_gedreht, lage_von, linienzug, maeher_satz, neben, platz, runde_text } from '#lib/maeher';
import { haus_um, type Tagesfilm } from '#lib/rueckblick';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { zugang } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { grundriss_fehler } from '#lib/server/grundriss_pruefen';
import { bahnen_lesen, fahrt_lesen, karten_lesen, rasen_lesen, runden_lesen, spur_weiter, stand_lesen } from '#lib/server/ha/dreame';
import { erkennen } from '#lib/server/ha/modell';
import { haus, haus_beenden, maeher_pruefen, neu_bauen, verbinden } from '#lib/server/haus';
import type { Leitung } from '#lib/server/ha/leitung';
import { ergaenzen, fahrt, folgen, neu_verbunden, rasen, rasen_neu, TAKT, vergessen } from '#lib/server/maeher';
import { planen } from '#lib/server/plan';
import { haus_json } from '#lib/server/uebersicht';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, g, h, leeren, mithoeren, person, r, rechenzeit, rufen } from './hilfe';

const JETZT = new Date('2027-06-10T15:20:00+02:00');
const um = (zeit: string) => Date.parse(`2027-06-10T${zeit}:00+02:00`) / 1000;
const rasmus = (werte: Partial<Geraet> = {}) => g(RASMUS, 'maeher', { name: 'Rasmus', lang: 'Rasmus', symbol: 'maeher', raum: 'garten', macht: 'maeht', an: true, seit: um('13:40'), beginn: um('10:30'), anteil: 60, ladung: 45, ...werte });
const HILFLOS: Partial<Geraet> = { macht: 'steht', an: false, stoerung: true, text: 'findet nicht heim', seit: um('14:45') };
const text = (l: { text: string }[]) => l.map((t) => t.text).join('');

describe('In Worten', () => {
	const auf_jetzt = (werte: Partial<Geraet>) => meldungen(h([rasmus(werte)], [r('garten')]), JETZT, 15).map((m) => [m.titel, m.neben, m.art]);
	it('auf „Jetzt“ steht er, wenn er unterwegs ist, orange nur, wenn jemand zu ihm muss', () => {
		expect(auf_jetzt({})).toEqual([['Rasmus mäht', 'seit 10:30', 'ruhig']]);
		expect(auf_jetzt(HILFLOS)).toEqual([['Rasmus findet nicht heim', 'steht seit 14:45 im Garten', 'offen']]);
		expect(auf_jetzt({ macht: 'heim' })).toEqual([['Rasmus fährt heim', '60\u00a0% geschafft', 'ruhig']]);
		expect(auf_jetzt({ macht: 'steht' })).toEqual([['Rasmus macht Pause', 'steht seit 13:40 im Garten', 'ruhig']]);
		expect(auf_jetzt({ macht: 'laedt' })).toEqual([['Rasmus lädt', 'mäht danach weiter', 'ruhig']]);
		expect(auf_jetzt({ macht: 'laedt', text: 'wartet wegen Regen' })).toEqual([['Rasmus wartet wegen Regen', 'in der Station', 'ruhig']]);
		expect(auf_jetzt({ macht: 'station' }), 'in der Station gibt es nichts zu melden').toEqual([]);
	});
	it('meldet er sich nicht, steht da, wann er zuletzt gesehen wurde, und nicht, dass er noch mäht', () => {
		expect(auf_jetzt({ weg: true, gesehen: um('13:55') })).toEqual([['Rasmus meldet sich nicht', 'zuletzt gesehen um 13:55 im Garten', 'ruhig']]);
		expect(auf_jetzt({ ...HILFLOS, weg: true, gesehen: um('13:55') - 86_400 })).toEqual([['Rasmus findet nicht heim', 'zuletzt gesehen gestern um 13:55 im Garten', 'offen']]);
		expect(auf_jetzt({ macht: 'station', weg: true, gesehen: um('13:55') }), 'in der Station ist das egal').toEqual([]);
		expect(auf_jetzt({ macht: undefined, weg: true }), 'im Winter').toEqual([]);
	});
	it('kommt er nicht weiter, sagt es der Satz ganz oben, und dann, was sonst ist', () => {
		const satz = (...l: Geraet[]) => text(standsatz(h([rasmus(HILFLOS), ...l])));
		const zu = g('b.t', 'oeffnung', { stand: 'zu' });
		expect([satz(zu), satz()]).toEqual(['Rasmus findet nicht heim, sonst alles zu und aus.', 'Rasmus findet nicht heim, sonst alles aus.']);
		expect(satz(g('light.a', 'licht', { an: true }))).toBe('Rasmus findet nicht heim. Ein Licht an.');
		expect(satz(g('cover.t', 'tor', { stand: 'offen', lang: 'Garagentor' }))).toBe('Rasmus findet nicht heim. Garagentor offen, alles aus.');
		expect(satz(g('person.a', 'person', { da: true }), g('binary_sensor.g', 'oeffnung', { stand: 'offen', nur_weg: true }))).toBe('Einer zu Hause. Rasmus findet nicht heim, sonst alles aus.');
		expect(text(standsatz(h([rasmus(), zu]))), 'mäht er nur, ist alles in Ordnung').toBe('Alles zu, alles aus.');
	});
	it('auf seiner Seite', () => {
		const satz = (werte: Partial<Geraet>) => text(maeher_satz(rasmus(werte), JETZT));
		expect(satz({})).toBe('Mäht seit 10:30. Gut die Hälfte ist fertig.');
		expect(satz(HILFLOS)).toBe('Findet nicht heim. Steht seit 14:45 hier. Akku 45\u00a0%.');
		expect(satz({ macht: 'station', ladung: 100 })).toBe('In der Station. Akku 100\u00a0%.');
		expect(satz({ macht: 'laedt', ladung: 40 })).toBe('Lädt. Akku 40\u00a0%. Danach geht es weiter.');
		expect(satz({ weg: true, gesehen: um('13:55') })).toBe('Meldet sich nicht. Zuletzt gesehen um 13:55.');
		expect(satz({ macht: undefined, weg: true })).toBe('Meldet sich nicht.');
		expect(satz({ beginn: undefined, seit: 0, anteil: undefined, ladung: undefined }), 'was niemand weiß, fehlt').toBe('Mäht.');
		expect(maeher_satz(rasmus(HILFLOS), JETZT)[0].art).toBe('offen');
	});
	it('im Raum immer, in der Liste und im Plan nur unterwegs', () => {
		expect([{}, HILFLOS, { macht: 'station' as const }, { macht: undefined, weg: true }].map((x) => im_raum_text(rasmus(x), JETZT))).toEqual(['mäht seit 10:30', 'findet nicht heim, steht seit 14:45 im Garten', 'in der Station', 'meldet sich nicht']);
		const x = (werte: Partial<Geraet>) => { const y = h([rasmus(werte)], [r('garten')]); return [raum_zeile(y, y.raeume[0]), raum_stand(y, y.raeume[0])] as const; };
		expect(x(HILFLOS)[0]).toEqual([{ text: 'Rasmus findet nicht heim', art: 'offen' }]);
		expect(x({})[1]).toMatchObject({ laufend: ['maeher'], vorlesen: 'garten, Rasmus mäht' });
		expect(x({ macht: 'station' })).toMatchObject([[], { laufend: [], vorlesen: 'garten' }]);
	});
	it('wie weit er ist, sagt Hus wie ein Mensch', () => {
		expect([0, 10, 25, 33, 45, 50, 55, 66, 75, 90, 99].map(geschafft)).toEqual(['Gerade angefangen.', 'Ein kleines Stück ist fertig.', 'Ein Viertel ist fertig.', 'Ein Drittel ist fertig.', 'Fast die Hälfte ist fertig.', 'Die Hälfte ist fertig.', 'Gut die Hälfte ist fertig.', 'Zwei Drittel sind fertig.', 'Drei Viertel sind fertig.', 'Das meiste ist fertig.', 'Gleich fertig.']);
	});
	it('eine Runde: was ihn aufhielt, sonst wie lange', () => {
		const runde = (ausgang: 'fertig' | 'abgebrochen' | 'offen', minuten: number | null) => ({ am: 1, ausgang, minuten });
		expect([runde_text(runde('fertig', 135), null), runde_text(runde('fertig', 35), null), runde_text(runde('abgebrochen', 70), 'saß fest'), runde_text(runde('abgebrochen', 12), null), runde_text(runde('offen', null), null)]).toEqual(['2:15\u00a0Std.', '35\u00a0Min.', 'saß fest', 'abgebrochen', 'nicht fertig']);
	});
	it('schalten lässt er sich nicht, von niemandem', () => {
		const x = h([rasmus()], [r('garten')]);
		for (const was of ['an', 'aus', 'heim', 'start', 'stopp']) for (const rolle of ['alles', 'kind'] as const) expect(() => planen(x, rolle, { id: RASMUS, was })).toThrow();
	});
	it('schweigt er den Winter über, fehlt Programmen deshalb kein Gerät', () => {
		expect(haus_json(h([rasmus({ weg: true, macht: undefined })]))).toMatchObject({ stumm: [], zahlen: { stumm: 0 } });
	});
});

describe('Im Grundriss', () => {
	it('kommt seine Karte dorthin, wo sie liegt: verschoben, gedreht und von unten nach oben', () => {
		expect(aufs_blatt({ ort: [10, 20] })(300, 100)).toEqual([13, 19]);
		const [x, y] = aufs_blatt({ ort: [10, 20], drehung: 90 })(300, 100);
		expect([x, y].map((n) => Math.round(n * 100) / 100), 'nach rechts gedreht zeigt rechts nach unten').toEqual([11, 23]);
	});
	const p: PlanMaeher = { id: RASMUS, ort: [0, 0], drehung: 180 };
	it('steht er dort, wo er sich meldet, und schaut in seine Richtung', () => {
		// Bei 180 Grad ist rechts auf seiner Karte links auf dem Blatt.
		expect(platz(rasmus({ ort: [500, 200, 0] }), p)).toEqual({ ort: [-5, 2], blick: 180 });
		expect(platz(rasmus({ ort: [500, 200, 90] }), p)).toMatchObject({ blick: 90 });
		expect(platz(rasmus(), p), 'ohne Ort').toBeNull();
		expect(platz(rasmus({ ort: [500, 200, 0], station: [100, 0, 0] }), p, 'station'), 'seine Station steht, auch wenn er unterwegs ist').toEqual({ ort: [-1, 0], blick: 180 });
		expect([platz(rasmus({ ort: [0, 0, 0], karte: 2 }), { ...p, karte: 1 }), platz(rasmus({ ort: [0, 0, 0], karte: 1 }), { ...p, karte: 1 })], 'mäht er auf seiner anderen Karte, stünde er hier falsch').toEqual([null, { ort: [0, 0], blick: 180 }]);
		expect([platz(rasmus({ ort: [0, 0, 0] }), { ...p, karte: 1 }), platz(rasmus({ ort: [0, 0, 0] }), p)], 'hat er mehrere und niemand weiß, auf welcher er ist, auch. Hat er eine, ist es die').toEqual([null, { ort: [0, 0], blick: 180 }]);
	});
	it('hat er zwei Karten, liegt jede für sich', () => {
		const plaene: PlanMaeher[] = [{ id: RASMUS, ort: [0, 0], karte: 1 }, { id: RASMUS, ort: [5, 5], drehung: 180, karte: 2 }];
		expect([1, 2, 3, null, undefined].map((k) => lage_von(plaene, k)?.ort)).toEqual([[0, 0], [5, 5], undefined, undefined, undefined]);
		expect(plaene.map((x) => platz(rasmus({ ort: [100, 0, 0], karte: 2 }), x)), 'und er steht nur einmal da').toEqual([null, { ort: [4, 5], blick: 180 }]);
		expect(lage_von([p], null), 'hat er eine, ist es immer die').toBe(p);
	});
	it('dreht er sich auf dem kurzen Weg', () => {
		expect([kurz_gedreht(350, 10), kurz_gedreht(10, 350), kurz_gedreht(730, 5), kurz_gedreht(0, 180)]).toEqual([370, -10, 725, 180]);
	});
	it('Linien als Weg, auf den Zentimeter', () => {
		const l = [[0, 0, 100, 0], [100, 50, 0, 50]];
		expect(linienzug(l, { ort: [1, 1] })).toBe('M1 1L2 1M2 0.5L1 0.5');
		expect(linienzug([[0, 0, 100, 0, 100, 100]], { ort: [0, 0] }, true)).toBe('M0 0L1 0L1 -1z');
		expect(linienzug(l, { ort: [2, 1] }), 'liegt sie woanders, gilt das Gemerkte nicht').toBe('M2 1L3 1M3 0.5L2 0.5');
	});
	it('nimmt nur an, was passt', () => {
		const plan = (maeher: unknown) => grundriss_fehler({ etagen: { draussen: { raeume: { garten: { feld: [[0, 0, 9, 9]], boden: true } }, maeher } } });
		expect(plan([{ id: RASMUS, ort: [1, 2] }])).toBeNull();
		expect(plan([{ id: RASMUS, ort: [1, 2], drehung: 87.5, karte: 1 }])).toBeNull();
		expect(plan([{ id: RASMUS, ort: [1, 2], karte: 1 }, { id: RASMUS, ort: [5, 6], karte: 2 }, { id: 'lawn_mower.b', ort: [1, 2] }]), 'je Karte ein Eintrag').toBeNull();
		expect([plan([{ id: RASMUS, ort: [1, 2], karte: 1 }, { id: RASMUS, ort: [5, 6] }]), plan([{ id: RASMUS, ort: [1, 2], karte: 1 }, { id: RASMUS, ort: [5, 6], karte: 1 }])], 'sonst stünde er zweimal da').toEqual([expect.stringContaining('mehrmals'), expect.stringContaining('mehrmals')]);
		for (const falsch of [{}, [{ id: 'light.a', ort: [1, 2] }], [{ id: RASMUS }], [{ id: RASMUS, ort: [1, 2], drehung: 720 }], [{ id: RASMUS, ort: [1, 2], karte: 1.5 }], [{ id: RASMUS, ort: [1, 2], nord: 1 }]]) expect(plan(falsch), JSON.stringify(falsch)).toContain('„maeher“');
	});
	it('im Rückblick fehlt er: Der zeigt einen anderen Tag', () => {
		const film: Tagesfilm = { tag: '2027-06-09', von: 0, ende: 86_400, bis: 86_400, geraete: {}, leuchten: {}, takt: 300, himmel: [], sonne: [], da: [] };
		const x = haus_um(h([rasmus({ ort: [0, 0, 0] })], [], { rasen: { [RASMUS]: { karte: 1, flaechen: [], bahnen: [[0, 0, 1, 1]] } } }), film, 3600);
		expect([x.geraete[RASMUS], x.rasen]).toEqual([undefined, {}]);
	});
});

describe('Änderungen an seinem Rasen', () => {
	const vorher: Haus = h([rasmus()], [], { rasen: { [RASMUS]: { karte: 1, flaechen: [[0, 0]], bahnen: [[1], [2], [3]] } } });
	it('kommen als Stück dazu', () => {
		expect(einarbeiten(vorher, { rasen: { [RASMUS]: { ab: 2, bahnen: [[4], [5]] } } }).rasen[RASMUS]).toEqual({ karte: 1, flaechen: [[0, 0]], bahnen: [[1], [2], [4], [5]] });
		expect(vorher.rasen[RASMUS].bahnen, 'das alte bleibt unberührt').toEqual([[1], [2], [3]]);
	});
	it('eine neue Karte ersetzt alles, `null` nimmt ihn weg', () => {
		expect(einarbeiten(vorher, { rasen: { [RASMUS]: { rasen: { karte: 2, flaechen: [[9]] }, ab: 0, bahnen: [[7]] } } }).rasen[RASMUS]).toEqual({ karte: 2, flaechen: [[9]], bahnen: [[7]] });
		expect(einarbeiten(vorher, { rasen: { [RASMUS]: null } }).rasen).toEqual({});
		expect(einarbeiten(h([]), { rasen: { [RASMUS]: { ab: 3, bahnen: [[4]] } } }).rasen, 'ein Stück ohne das Ganze sagt nichts').toEqual({});
	});
});

describe('Was seine Integration schickt', () => {
	const status = (state: object = {}, oben: object = {}) => stand_lesen({ type: 'status', docked: false, mower: { x: 1234, y: -567, heading: 90.4 }, dock: { x: 1000, y: 0, angle: 359.6 }, ...oben, state: { available: true, status: 'mowing', session_active: true, battery: 61, progress: 54.6, session_minutes: 47, codes: [], ...state } });
	it('er mäht', () => {
		expect(status()).toEqual({ da: true, weiss: true, sagt: 'maeht', macht: 'maeht', fehlt: null, bleibt: false, wartet: null, runde: true, minuten: 47, anteil: 55, ladung: 61, karte: null, ort: [123, -57, 90], station: [100, 0, 0] });
	});
	it('in der Station: mit einer Runde lädt er nur, sonst ist er fertig. Er steht dann an ihr, nicht am letzten Ort', () => {
		expect(status({ status: 'charging' }, { docked: true })).toMatchObject({ macht: 'laedt', ort: [100, 0, 0] });
		expect(status({ status: 'charging_complete', session_active: false }, { docked: true })).toMatchObject({ macht: 'station', minuten: null, anteil: null });
		expect(status({ status: 'standby', session_active: false, docking: 'in_station' }), 'voll geladen heißt er dort „standby“').toMatchObject({ macht: 'station' });
	});
	it('jemand muss zu ihm, und das Wichtigste zählt', () => {
		const fehlt = (codes: number[], s = 'paused_due_to_errors') => status({ status: s, codes }).fehlt;
		expect([[2], [31], [24], [31, 24], [48, 2], [4]].map((c) => fehlt(c))).toEqual(['sitzt fest', 'findet nicht heim', 'hat keinen Akku mehr', 'hat keinen Akku mehr', 'sitzt fest', 'hat ein Rad blockiert']);
		expect(fehlt([28, 29, 30, 54, 999]), 'Wartung und Hinweise sind keine Störung').toBeNull();
		expect([status({ codes: [2] }).macht, fehlt([2], 'mowing')], 'sitzt er fest, mäht er nicht, auch wenn es noch so heißt').toEqual(['steht', 'sitzt fest']);
		expect([fehlt([33], 'mowing'), fehlt([33], 'paused')], 'sucht er nur kurz, hilft er sich selbst').toEqual([null, 'hat sich verirrt']);
		expect(status({ status: 'charging', codes: [31, 73] }, { docked: true }).fehlt, 'in der Station ist es vorbei').toBeNull();
		expect(status({ status: 'charging', codes: [10] }, { docked: true })).toMatchObject({ macht: 'laedt', fehlt: 'lädt nicht' });
	});
	it('klemmt er vorn fest oder sieht nichts, heißt er dort weiter „mowing“. Hochgehoben kennt nur Mova', () => {
		expect([[9], [12], [16]].map((codes) => { const s = status({ codes }); return [s.macht, s.fehlt]; })).toEqual([['steht', 'klemmt vorn fest'], ['steht', 'sieht nichts'], ['steht', 'sieht nichts']]);
		expect([status({ codes: [0] }, { model: 'mova.mower.x' }).fehlt, status({ codes: [0] }, { model: 'dreame.mower.x' }).fehlt, status({ codes: [0] }).fehlt]).toEqual(['wurde hochgehoben', null, null]);
		expect([[0, 9], [23, 9], [2, 9]].map((codes) => status({ codes }, { model: 'mova.mower.x' }).fehlt), 'wer ihn anfasst, drückt vorn auch dagegen').toEqual(['wurde hochgehoben', 'ist angehalten', 'sitzt fest']);
	});
	it('auf welcher Karte er ist, sagt er selbst', () => {
		expect([status({}, { maps: [{ id: 1, selected: false }, { id: 2, selected: true }] }).karte, status({}, { maps: [{ id: 1, selected: false }] }).karte, status({}, { maps: 'zwei' }).karte]).toEqual([2, null, null]);
	});
	it('er wartet, bis es weitergeht', () => {
		expect(status({ status: 'charging', codes: [56] }, { docked: true })).toMatchObject({ macht: 'laedt', wartet: 'wartet wegen Regen' });
		expect(status({ status: 'charging_complete', session_active: false, codes: [56] }, { docked: true }).wartet, 'ohne Runde wartet er auf nichts').toBeNull();
		expect([42, 43].map((c) => status({ status: 'charging', codes: [c] }, { docked: true }).wartet), 'zu warm oder zu kalt zum Laden').toEqual(['wartet, bis er abgekühlt ist', 'wartet, bis es wärmer ist']);
	});
	it('was nicht da ist oder nicht passt, fehlt', () => {
		expect(stand_lesen({})).toEqual({ da: false, weiss: false, sagt: 'steht', macht: 'steht', fehlt: null, bleibt: false, wartet: null, runde: false, minuten: null, anteil: null, ladung: null, karte: null, ort: null, station: null });
		expect(stand_lesen({ mower: { x: 'links', y: NaN }, dock: [], state: { codes: 'viele', battery: '60', progress: Infinity } })).toMatchObject({ ort: null, ladung: null, anteil: null });
	});
	it('die Spur: Punkte kommen dazu, Lücken trennen, was auf der Linie liegt, fällt weg', () => {
		let spur = spur_weiter([], { keep: 0, points: [[0, 0], [1000, 5], [2000, 0], null, [2000, 240]] });
		expect(bahnen_lesen(spur)).toEqual([[0, 0, 200, 0]]);
		spur = spur_weiter(spur, { keep: 4, points: [[2000, 240], [1000, 240], [1000, 500]] });
		expect(bahnen_lesen(spur)).toEqual([[0, 0, 200, 0], [200, 24, 100, 24, 100, 50]]);
		expect(bahnen_lesen(spur_weiter(spur, { keep: 0, points: [] })), 'eine neue Runde').toEqual([]);
		expect(bahnen_lesen([[0, 0], ['x', 1], [5, 5], {}, [900, 5]] as never)).toEqual([]);
		const schlange = Array.from({ length: 1000 }, (_, i) => [i * 100, (i % 2) * 1000]);
		const stuecke = bahnen_lesen(schlange);
		expect(stuecke.length, 'eine lange Linie kommt in Stücken, die aneinander anschließen').toBeGreaterThan(4);
		stuecke.slice(1).forEach((x, i) => expect(x.slice(0, 2)).toEqual(stuecke[i].slice(-2)));
		expect(bahnen_lesen([...schlange, [100_000, 0]]).slice(0, -1), 'wächst sie, bleiben die davor, wie sie sind').toEqual(stuecke.slice(0, -1));
	});
	it('ein riesiger Umriss hält den Server nicht auf, denn an ihm hängen auch Schloss und Tor', () => {
		const zacken = Array.from({ length: 40_000 }, (_, i) => [i * 100, (i % 2) * 200]).flat();
		const ms = rechenzeit();
		const r = rasen_lesen({ zones: [{ polygon: zacken }] })!;
		expect(ms()).toBeLessThan(1000);
		expect([r.flaechen.length, r.flaechen[0].length], 'er bleibt ein Stück und verliert keine Ecke').toEqual([1, 80_002]);
		expect(huelle(Array.from({ length: 200_000 }, (_, i): Rechteck => [i, -i, 1, 2])), 'und der Browser kann ihn einrahmen').toEqual([0, -199_999, 200_000, 200_001]);
	});
	it('der Rasen, und das Fahrtenbuch mit dem, was ihn zuerst aufhielt', () => {
		const karte = { map_id: 1, zones: [{ polygon: [0, 0, 5000, 0, 5000, 10, 5000, 4000, 0, 4000] }] };
		expect(rasen_lesen(karte)).toEqual({ karte: 1, flaechen: [[0, 0, 500, 0, 500, 400, 0, 400, 0, 0]] });
		expect([rasen_lesen({ map_id: null }), rasen_lesen(null), rasen_lesen({ zones: [{ polygon: ['a'] }] })]).toEqual([null, null, null]);
		const fahrt = (codes: number[]) => fahrt_lesen({ geometry: karte, faults: codes.map((code) => ({ code })), tracks: [[[0, 0], [3000, 0], null, [0, 0], [50, 0]]] }, karten_lesen(karte));
		expect(fahrt([31, 24])).toEqual({ karte: 1, flaechen: [[0, 0, 500, 0, 500, 400, 0, 400, 0, 0]], bahnen: [[0, 0, 300, 0]], was: 'fand nicht heim' });
		expect([fahrt([23, 1, 73])!.was, fahrt([23, 2])!.was, fahrt([])!.was], 'wer ihn anhielt, war bei ihm').toEqual([null, 'saß fest', null]);
		const zeiten = (...l: [code: number, time: number][]) => fahrt_lesen({ geometry: karte, faults: l.map(([code, time]) => ({ code, time })) })!.was;
		expect([zeiten([9, 1000]), zeiten([0, 1000], [9, 1004]), zeiten([23, 1000], [1, 1002], [9, 1009], [31, 5000]), zeiten([23, 1000], [9, 5000])], 'vorn drückt auch, wer ihn hochhebt').toEqual(['klemmte fest', null, 'fand nicht heim', 'klemmte fest']);
		expect(fahrt_lesen({})).toBeNull();
		expect(runden_lesen({ entries: [{ start: 1_800_000_000, duration: 96, result: 'complete', file: 'a' }, { start: 'gestern' }, { start: 1_700_000_000, result: 'incomplete' }] })).toEqual([{ am: 1_800_000_000, minuten: 96, ausgang: 'fertig', datei: 'a' }, { am: 1_700_000_000, minuten: null, ausgang: 'offen', datei: null }]);
	});
});

describe('Mit zwei Karten', () => {
	const viereck = (x: number, y: number, breit: number, hoch: number) => [{ polygon: [x, y, x + breit, y, x + breit, y + hoch, x, y + hoch] }];
	const [GROSS, KLEIN] = [viereck(-4000, 1000, 17_000, 12_000), viereck(6000, -9000, 5000, 3000)];
	const alle = karten_lesen({ map_id: 1, zones: GROSS, other_maps: [{ map_id: 2, zones: KLEIN }, { map_id: 3 }] });
	it('kennt Hus die Umrisse aller', () => expect(alle.map((k) => k.karte)).toEqual([1, 2]));
	it('trägt im Fahrtenbuch jede Runde die Nummer der ersten. Welche es war, zeigt der Umriss', () => {
		const karte = (zones: object[], von = alle) => fahrt_lesen({ geometry: { map_id: 1, zones } }, von)!.karte;
		expect([karte(GROSS), karte(KLEIN), karte(viereck(-4300, 900, 17_400, 11_500)), karte(viereck(50_000, 0, 5000, 5000))], 'auch wenn sich der Rand seitdem etwas verschob').toEqual([1, 2, 1, null]);
		expect(karte(GROSS, []), 'ohne Vergleich weiß es niemand').toBeNull();
		const dreieck = (breit: number) => [{ polygon: [0, 0, breit, 0, breit, 5000] }];
		expect(karte(dreieck(5000), karten_lesen({ map_id: 1, zones: viereck(0, 0, 5000, 5000), other_maps: [{ map_id: 2, zones: dreieck(5100) }] })), 'liegen zwei fast gleich, auch nicht').toBeNull();
	});
});

describe('Kommt etwas dazwischen', () => {
	const ID = 'lawn_mower.x';
	let hoerer: Record<string, ((e: object) => void) | undefined> = {};
	let laufend = 0;
	/** Eine Leitung, an der nur steht, wer zuhört. */
	const leitung = (steht = () => true, frage: () => Promise<unknown> = async () => null) =>
		({ get steht() { return steht(); }, frage, abonnieren: async (m: { type: string }, hoeren: (e: object) => void) => { laufend++; hoerer[m.type.split('/')[1]] = hoeren; return () => void laufend--; } }) as unknown as Leitung;
	const lies = (jetzt: number, mehr: Partial<Geraet> = {}) => ergaenzen(g(ID, 'maeher', { macht: 'maeht', seit: 1000, ...mehr }), jetzt, () => false);
	const meldet = (codes: number[], state: object = {}, oben: object = {}) => hoerer.map!({ type: 'status', mower: { x: 1000, y: 2000, heading: 0 }, ...oben, state: { available: true, status: 'mowing', session_active: true, session_minutes: 5, codes, ...state } });
	const karte = (id: number) => hoerer.map!({ type: 'geometry', map_id: id, zones: [{ polygon: [0, 0, 5000, 0, 5000, 5000, 0, 5000] }] });
	const faehrt = (keep: number, ...points: number[][]) => hoerer.map!({ type: 'path', keep, points });
	const takt = { ...TAKT };
	async function zuhoeren(l = leitung()) {
		lies(1000);
		folgen(l, [ID], () => {});
		await vi.advanceTimersByTimeAsync(1);
	}
	beforeEach(() => {
		vi.useFakeTimers();
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		Object.assign(TAKT, { ort: 1000, spur: 6000, nochmal: 60_000 });
		[hoerer, laufend] = [{}, 0];
	});
	afterEach(() => {
		vergessen();
		Object.assign(TAKT, takt);
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it('geht er mit der letzten Meldung aus, steht da, woran es lag', async () => {
		await zuhoeren();
		meldet([]);
		lies(2000);
		// Beides kommt in derselben Sekunde, noch bevor Hus wieder hinsieht.
		meldet([24], { status: 'paused_due_to_errors', battery: 0 });
		expect(lies(2001, { macht: undefined, weg: true, seit: 2001 })).toMatchObject({ weg: true, text: 'hat keinen Akku mehr', stoerung: true, ort: [100, 200, 0], ladung: 0, gesehen: 2001 });
		meldet([31], { status: 'paused_due_to_errors', available: false });
		expect(lies(2002, { macht: undefined, weg: true, seit: 2001 }).text, 'auch, wenn schon dabeisteht, dass er weg ist').toBe('findet nicht heim');
		meldet([31], { status: 'paused_due_to_errors', available: false });
		expect(lies(2002 + 4 * 86_400, { macht: undefined, weg: true, seit: 2001 }).macht, 'und nach drei Tagen ist trotzdem Schluss').toBeUndefined();
	});
	it('lädt seine Integration neu, gilt sein letztes Wort nur, bis Home Assistant etwas anderes meldet', async () => {
		await zuhoeren();
		meldet([31], { status: 'paused_due_to_errors' });
		expect(lies(2000, { macht: 'steht', seit: 2000 })).toMatchObject({ text: 'findet nicht heim', seit: 2000 });
		hoerer.map!({ type: 'closed' });
		expect(lies(2010, { macht: 'steht', stoerung: true, text: 'braucht Hilfe', seit: 2009 }), 'steht er noch, weiß Hus mehr').toMatchObject({ text: 'findet nicht heim', seit: 2000 });
		expect(lies(2020, { macht: 'station', seit: 2019 })).toMatchObject({ macht: 'station', text: undefined, stoerung: undefined, seit: 2019 });
		await vi.advanceTimersByTimeAsync(60_001);
		meldet([], { status: 'paused' });
		expect(lies(2100, { macht: 'steht', seit: 2100 }).text, 'danach fängt es von vorn an').toBeUndefined();
	});
	it('heißt es dort weiter „mowing“, obwohl er festklemmt, geht die Störung beim Neuladen nicht verloren', async () => {
		await zuhoeren();
		meldet([9]);
		expect(lies(2000)).toMatchObject({ macht: 'steht', text: 'klemmt vorn fest' });
		hoerer.map!({ type: 'closed' });
		expect(lies(2010), 'Home Assistant sagt dasselbe wie vorher').toMatchObject({ macht: 'steht', text: 'klemmt vorn fest', seit: 1000 });
		expect(lies(2020, { macht: undefined, weg: true, seit: 2020 }).text).toBe('klemmt vorn fest');
	});
	it('kam er heim, während die Leitung weg war, ist die Störung vorbei', async () => {
		const l = leitung();
		await zuhoeren(l);
		meldet([31], { status: 'paused_due_to_errors' });
		expect(lies(2000, { macht: 'steht' }).text).toBe('findet nicht heim');
		neu_verbunden();
		expect(lies(3000, { macht: 'station', seit: 2900 })).toMatchObject({ macht: 'station', text: undefined, seit: 2900 });
		folgen(l, [ID], () => {});
		await vi.advanceTimersByTimeAsync(1);
		meldet([], { available: false, codes: null, status: 'paused', session_active: false });
		expect(lies(3002, { macht: undefined, weg: true, seit: 3001 }), 'auch, wenn er gleich danach ausgeht').toMatchObject({ macht: 'station', text: undefined });
	});
	it('meldete er sich beim Neuladen nicht, bleibt er danach nicht deshalb stumm', async () => {
		await zuhoeren();
		meldet([], { available: false });
		expect(lies(2000).weg).toBe(true);
		hoerer.map!({ type: 'closed' });
		expect(lies(2010)).toMatchObject({ weg: false, macht: 'maeht' });
	});
	it('fährt Home Assistant hoch, während Hus es noch einmal versucht, hört es trotzdem nur einmal mit', async () => {
		let steht = true;
		const l = leitung(() => steht);
		await zuhoeren(l);
		expect(laufend).toBe(2);
		hoerer.map!({ type: 'closed' });
		expect(laufend).toBe(0);
		steht = false;
		await vi.advanceTimersByTimeAsync(59_000);
		// Angemeldet ist Hus schon, bereit ist Home Assistant noch nicht.
		steht = true;
		await vi.advanceTimersByTimeAsync(2000);
		expect(laufend).toBe(2);
		neu_verbunden();
		folgen(l, [ID], () => {});
		await vi.advanceTimersByTimeAsync(1);
		expect(laufend).toBe(2);
	});
	it('scheitert das Mithören, steht es einmal im Log, und Hus versucht es weiter', async () => {
		let geht = false;
		const l = leitung();
		const abonnieren = l.abonnieren.bind(l);
		l.abonnieren = (async (...x: Parameters<typeof abonnieren>) => { if (!geht) throw new Error('nicht geladen'); return abonnieren(...x); }) as typeof l.abonnieren;
		await zuhoeren(l);
		await vi.advanceTimersByTimeAsync(180_000);
		expect(vi.mocked(console.warn).mock.calls.map((x) => String(x[0]))).toEqual([expect.stringContaining('ließ sich nicht mithören')]);
		geht = true;
		await vi.advanceTimersByTimeAsync(60_001);
		expect(laufend).toBe(2);
	});
	it('trägt ihn jemand auf die andere Karte, bleibt die Spur bei ihrer', async () => {
		await zuhoeren();
		karte(1);
		meldet([]);
		faehrt(0, [0, 0], [3000, 0]);
		await vi.advanceTimersByTimeAsync(1);
		rasen_neu(lies(2000), 2000);
		expect(rasen()[ID]).toMatchObject({ karte: 1, bahnen: [[0, 0, 300, 0]] });
		meldet([], { session_active: false, session_minutes: null }, { docked: true });
		karte(2);
		// Der Hersteller reicht noch Punkte nach.
		faehrt(2, [3000, 500]);
		await vi.advanceTimersByTimeAsync(6001);
		rasen_neu(lies(2100, { macht: 'station', seit: 2050 }), 2100);
		expect(rasen()[ID], 'auf der anderen war er noch nicht').toBeUndefined();
		karte(1);
		rasen_neu(lies(2200, { macht: 'station', seit: 2050 }), 2200);
		expect(rasen()[ID], 'zurück auf der ersten ist alles wie zuvor').toMatchObject({ karte: 1, bahnen: [[0, 0, 300, 0, 300, 50]] });
		karte(2);
		faehrt(0);
		meldet([]);
		faehrt(0, [0, 0], [0, 2000]);
		await vi.advanceTimersByTimeAsync(6001);
		rasen_neu(lies(2300), 2300);
		expect(rasen()[ID]).toMatchObject({ karte: 2, bahnen: [[0, 0, 0, 200]] });
	});
	it('fährt er auf der anderen Karte, während die Leitung weg ist, liegt die Spur danach auf der richtigen', async () => {
		const l = leitung();
		const auf = (id: number, runde: boolean) => meldet([], { session_active: runde, session_minutes: runde ? 1 : null }, { docked: !runde, maps: [1, 2].map((x) => ({ id: x, selected: x === id })) });
		const neu = async () => {
			neu_verbunden();
			folgen(l, [ID], () => {});
			await vi.advanceTimersByTimeAsync(1);
		};
		const zeigt = async (jetzt: number, macht: Geraet['macht'] = 'maeht') => {
			await vi.advanceTimersByTimeAsync(6001);
			rasen_neu(lies(jetzt, { macht, seit: 1900 }), jetzt);
			return rasen()[ID] && [rasen()[ID].karte, rasen()[ID].bahnen];
		};
		await zuhoeren(l);
		karte(1);
		faehrt(0, [0, 0], [3000, 0]);
		auf(1, true);
		auf(1, false);
		expect(await zeigt(2000, 'station')).toEqual([1, [[0, 0, 300, 0]]]);
		// Danach kommt alles auf einmal: erst die Karte, dann die ganze Spur, zuletzt, was er tut.
		await neu();
		karte(2);
		faehrt(0, [0, 0], [0, 900]);
		auf(2, true);
		expect(await zeigt(2100)).toEqual([2, [[0, 0, 0, 90]]]);
		auf(2, false);
		karte(1);
		auf(1, false);
		expect(await zeigt(2200, 'station'), 'zurück auf der ersten gehört sie nicht hierher').toBeUndefined();
		await neu();
		karte(1);
		faehrt(0, [0, 0], [0, 900]);
		auf(1, false);
		expect(await zeigt(2300, 'station'), 'auch nicht, wenn sie noch einmal ganz kommt').toBeUndefined();
		// Beginnt er eine neue Runde, ist die alte Spur sofort weg.
		auf(1, true);
		faehrt(0, [500, 0], [500, 700]);
		rasen_neu(lies(2301), 2301);
		expect(rasen()[ID]).toBeUndefined();
		expect(await zeigt(2310)).toEqual([1, [[50, 0, 50, 70]]]);
	});
	it('trägt seine Karte keine Nummer, hat er nur die eine', async () => {
		await zuhoeren();
		hoerer.map!({ type: 'geometry', zones: [{ polygon: [0, 0, 5000, 0, 5000, 5000, 0, 5000] }] });
		faehrt(0, [0, 0], [3000, 0]);
		meldet([], {}, { maps: [{ id: 1, selected: true }] });
		await vi.advanceTimersByTimeAsync(1);
		rasen_neu(lies(2000), 2000);
		expect(rasen()[ID]).toMatchObject({ karte: null, bahnen: [[0, 0, 300, 0]] });
	});
	it('fehlt die Karte selbst, zählt, auf welcher er sagt, dass er ist', async () => {
		await zuhoeren();
		meldet([]);
		expect(lies(2000).karte).toBeUndefined();
		meldet([], {}, { maps: [{ id: 1, selected: false }, { id: 2, selected: true }] });
		expect(lies(2001).karte).toBe(2);
		hoerer.map!({ type: 'geometry', map_id: 1, zones: [] });
		meldet([], {}, { maps: [{ id: 1, selected: false }, { id: 2, selected: false }] });
		expect(lies(2002).karte, 'oder die Nummer an der leeren').toBe(1);
	});
	it('fasst ihn jemand an, ist vergessen, was davor war', async () => {
		await zuhoeren();
		const paused = { status: 'paused' };
		meldet([9]);
		expect(lies(2000).text).toBe('klemmt vorn fest');
		meldet([], paused);
		expect(lies(2001, { macht: 'steht' }).text, 'meldet er es nur einmal, gilt es weiter').toBe('klemmt vorn fest');
		meldet([73], paused);
		expect(lies(2002, { macht: 'steht' }).text).toBe('hat den Deckel offen');
		meldet([], paused);
		expect(lies(2003, { macht: 'steht' }).text).toBeUndefined();
	});
	it('fragt sechs Runden nacheinander ab, jede nur einmal', async () => {
		let gefragt = 0;
		const l = leitung(() => true, async () => { gefragt++; await new Promise((f) => setTimeout(f, 6000)); return { geometry: { map_id: 1, zones: [{ polygon: [0, 0, 5000, 0, 5000, 5000, 0, 5000] }] } }; });
		await zuhoeren(l);
		karte(4);
		hoerer.work_log!({ entries: Array.from({ length: 6 }, (_, i) => ({ start: i + 1, file: `zeit-${i}` })) });
		let da = 0;
		const alle = [1, 2, 3].map((am) => fahrt(l, ID, am).then((f) => { da++; return f; }));
		await vi.advanceTimersByTimeAsync(12_001);
		expect(da).toBe(2);
		await vi.advanceTimersByTimeAsync(6000);
		expect((await Promise.all(alle)).map((f) => f.karte), 'die Karte zeigt der Umriss').toEqual([4, 4, 4]);
		hoerer.map!({ type: 'geometry', map_id: 5, zones: [{ polygon: [0, 0, 5000, 0, 5000, 5000, 0, 5000] }] });
		expect((await fahrt(l, ID, 1)).karte, 'auch wenn sie erst danach bekannt wird').toBe(5);
		expect(gefragt).toBe(3);
	});
});

describe('Ohne Karte', () => {
	afterEach(() => vergessen());
	it('zeigt Hus von jedem anderen Mäher, was Home Assistant weiß', () => {
		expect(erkennen('lawn_mower.x', { state: 'docked', attributes: {}, seit: 0 })).toBe('maeher');
		const lies = (macht: Geraet['macht'], seit: number, mehr: Partial<Geraet> = {}) => ergaenzen(g('lawn_mower.x', 'maeher', { macht, seit, ...mehr }), 10_000, () => false);
		expect(lies('maeht', 5000)).toMatchObject({ macht: 'maeht', an: true, seit: 5000 });
		expect(lies('steht', 7000, { stoerung: true, text: 'braucht Hilfe' })).toMatchObject({ macht: 'steht', stoerung: true, text: 'braucht Hilfe', seit: 7000, an: false });
		expect(lies('station', 9000), 'die Störung ist vorbei').toMatchObject({ macht: 'station', stoerung: undefined, text: undefined, seit: 9000 });
	});
	it('seit wann, weiß nach einem Neustart von Home Assistant nur, wer schon dabei war', () => {
		const lies = (seit: number) => ergaenzen(g('lawn_mower.x', 'maeher', { macht: 'steht', seit }), 10_000, (s) => s > 9000).seit;
		expect(lies(9500)).toBe(0);
		vergessen();
		expect([lies(4000), lies(9500)]).toEqual([4000, 4000]);
	});
	it('meldet er sich nicht, bleibt drei Tage stehen, wo er war', () => {
		const lies = (jetzt: number, weg: boolean) => ergaenzen(g('lawn_mower.x', 'maeher', { macht: weg ? undefined : 'maeht', seit: 100, weg }), jetzt, () => false);
		lies(1000, false);
		expect(lies(2000, true)).toMatchObject({ weg: true, an: false, macht: 'maeht', gesehen: 2000 });
		expect(lies(2000 + 2.9 * 86_400, true)).toMatchObject({ macht: 'maeht', gesehen: 2000 });
		const danach = lies(2000 + 3.1 * 86_400, true);
		expect([danach.macht, danach.gesehen, ist_unterwegs(danach), im_raum_text(danach, JETZT), neben(danach, JETZT)]).toEqual([undefined, undefined, false, 'meldet sich nicht', 'meldet sich nicht']);
	});
});

describe('Am Haus', () => {
	let s: Spielhaus;
	let cookies: Record<string, string>;
	const PLAN: Grundriss = { etagen: { draussen: { raeume: { garten: { feld: [[-8, -2, 21, 14.2]], boden: true } }, maeher: [{ id: RASMUS, ort: [-2.6, 4.6], drehung: 90 }] } } };
	const da = () => haus().geraete[RASMUS];
	const spielen = (...x: Parameters<NonNullable<Spielhaus['maeher']>['spielen']>) => s.maeher!.spielen(...x);
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		Object.assign(TAKT, { ort: 5, spur: 5, nochmal: 30 });
		await leeren();
		s = await spielhaus({ zeit: 'weg', tempo: 1000, maeher: 'maeht' });
		s.zaehler_anhalten();
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		cookies = await sitzung();
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		await einrichtung_laden(JSON.stringify({ einstellungen: { grundriss: PLAN } }));
		// Ladung und Karte kommen für sich, unter Last erst nach der Spur.
		await bis(() => !!haus().rasen[RASMUS]?.bahnen.length && da()?.ladung !== undefined && da()?.karte !== undefined);
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		vi.restoreAllMocks();
	});
	async function sitzung() {
		const b = await person('Anna', { rolle: 'kind' });
		const { id } = (await sitzung_anlegen(b.id)) as unknown as { id: string };
		return { hus_sitzung: id };
	}

	it('kommt er von selbst, mit Ort, Fortschritt und dem Beginn seiner Runde', () => {
		expect(da()).toMatchObject({ art: 'maeher', name: 'Rasmus', lang: 'Rasmus', symbol: 'maeher', raum: 'garten', macht: 'maeht', an: true, ladung: 61, karte: 1 });
		expect(da().anteil).toBeGreaterThan(50);
		expect(Math.abs(da().beginn! - (Date.now() / 1000 - 47 * 60))).toBeLessThan(65);
		const b = blaetter(haus()).at(-1)!;
		const wo = platz(da(), b.maeher[0])!.ort;
		expect(wo[0] > -7.8 && wo[0] < 0.2 && wo[1] > 4.7 && wo[1] < 11.2, `auf seinem Rasen: ${wo}`).toBe(true);
	});
	it('die Spur geht als Stück an die offenen Seiten, nicht jedes Mal ganz', async () => {
		const strom = mithoeren((await rufen('GET', '/live', { cookies })).antwort);
		await bis(() => strom.von('haus').length > 0);
		const ganz = strom.von('haus')[0].rasen[RASMUS];
		expect(ganz.bahnen.length).toBeGreaterThan(10);
		spielen({ punkte: Math.round(s.maeher!.laenge * 0.6) });
		await bis(() => strom.von('aenderung').some((a) => a.rasen));
		const stueck = strom.von('aenderung').find((a) => a.rasen).rasen[RASMUS];
		expect(stueck.rasen).toBeUndefined();
		expect(stueck.ab).toBeGreaterThanOrEqual(ganz.bahnen.length - 1);
		expect([...ganz.bahnen.slice(0, stueck.ab), ...stueck.bahnen]).toEqual(haus().rasen[RASMUS].bahnen);
		await strom.schliessen();
	});
	it('kommt er nicht weiter, zählt, seit wann, und danach ist es vorbei', async () => {
		const vorher = Date.now() / 1000;
		spielen({ lage: 'steckt' });
		await bis(() => da().stoerung === true);
		expect(da()).toMatchObject({ macht: 'steht', text: 'findet nicht heim', an: false });
		expect(da().seit).toBeGreaterThanOrEqual(Math.floor(vorher));
		expect(text(standsatz(haus()))).toContain('Rasmus findet nicht heim');
		// Meldet er den Code nur einmal, steht er trotzdem noch da.
		const seit = da().seit;
		spielen({ lage: 'steckt', state: { codes: [] } });
		await new Promise((f) => setTimeout(f, 60));
		expect(da()).toMatchObject({ stoerung: true, text: 'findet nicht heim', seit });
		spielen({ lage: 'maeht' });
		await bis(() => da().macht === 'maeht');
		expect([da().stoerung, da().text]).toEqual([undefined, undefined]);
		spielen({ lage: 'steckt', state: { codes: [23], status: 'paused' } });
		await bis(() => da().text === 'ist angehalten');
		s.setzen(RASMUS, 'paused');
		spielen({ lage: 'steckt', state: { codes: [], status: 'paused' } });
		s.setzen(RASMUS, 'paused');
		await bis(() => !da().stoerung);
		expect(da(), 'wer ihn angehalten hat, weiß es selbst').toMatchObject({ macht: 'steht', text: undefined });
		spielen({ lage: 'maeht' });
		await bis(() => da().macht === 'maeht');
	});
	it('geht er aus, bleibt stehen, wo er war. Kommt er wieder, ist alles wie zuvor', async () => {
		spielen({ lage: 'steckt' });
		await bis(() => da().stoerung === true);
		const [ort, seit] = [da().ort, da().seit];
		s.setzen(RASMUS, 'unavailable');
		await bis(() => da().weg);
		expect(da()).toMatchObject({ text: 'findet nicht heim', stoerung: true, ort, seit });
		expect(Math.abs(da().gesehen! - Date.now() / 1000)).toBeLessThan(5);
		expect(haus().rasen[RASMUS], 'und wo er schon gemäht hatte').toBeDefined();
		spielen({ lage: 'steckt' });
		await bis(() => !da().weg);
		expect(da()).toMatchObject({ stoerung: true, seit });
		expect(da().gesehen).toBeUndefined();
	});
	it('kommt Hus erst dazu, wenn er schon schweigt, zeigt es, wo er stand. Weiß es niemand, etwa im Winter, zeigt es nichts', async () => {
		const neu_dazu = async (oben: object, state: object) => {
			spielen({ lage: 'aus', oben: { ...oben }, state: { ...state } });
			await bis(() => s.zustand(RASMUS)!.state === 'unavailable');
			await verbinden();
			await bis(() => haus().leitung === 'ja' && s.maeher!.hoeren_zu() === 2);
			await new Promise((f) => setTimeout(f, 80));
			return da();
		};
		expect(await neu_dazu({ mower: { x: 1000, y: 2000, heading: 0 } }, { status: 'paused_due_to_errors', codes: [31, 24], battery: 2 })).toMatchObject({ weg: true, macht: 'steht', text: 'hat keinen Akku mehr', stoerung: true, ort: [100, 200, 0], ladung: 2, gesehen: s.zustand(RASMUS)!.seit | 0 });
		// Seine Integration hat neu geladen, während er im Keller liegt.
		const winter = await neu_dazu({}, { status: 'paused' });
		expect([winter.weg, winter.macht, winter.gesehen, ist_unterwegs(winter)]).toEqual([true, undefined, undefined, false]);
		spielen({ lage: 'maeht' });
		await bis(() => !da().weg && da().macht === 'maeht');
	});
	it('ist er daheim, sieht man bis Mitternacht, wo er heute war', async () => {
		spielen({ lage: 'maeht' });
		await bis(() => da().macht === 'maeht');
		// Die Runde ist um, die Spur kennt seine Integration noch.
		spielen({ lage: 'maeht', oben: { docked: true }, state: { status: 'charging_complete', session_active: false } });
		await bis(() => da().macht === 'station');
		expect(haus().rasen[RASMUS]).toBeDefined();
		vi.setSystemTime(Date.now() + 86_400_000);
		maeher_pruefen();
		expect(haus().rasen[RASMUS]).toBeUndefined();
		vi.setSystemTime(Date.now() - 86_400_000);
	});
	it('lädt seine Integration neu oder reißt die Leitung ab, hört Hus danach wieder mit, und nur einmal', async () => {
		s.maeher!.schliessen();
		expect(s.maeher!.hoeren_zu()).toBe(0);
		await bis(() => s.maeher!.hoeren_zu() === 2);
		s.abreissen();
		await bis(() => haus().leitung !== 'ja');
		await bis(() => haus().leitung === 'ja' && s.maeher!.hoeren_zu() === 2, 8000);
		await neu_bauen();
		await new Promise((f) => setTimeout(f, 60));
		expect(s.maeher!.hoeren_zu()).toBe(2);
		spielen({ lage: 'maeht' });
		await bis(() => da().macht === 'maeht' && !da().weg);
	});
	it('auf seiner Seite stehen seine letzten Runden, auch für Kinder, und jede zeigt, wo er fuhr', async () => {
		const seite = await rufen('GET', `/maeher/${RASMUS}`, { cookies });
		expect(seite.daten).toMatchObject({ name: 'Rasmus', raum: 'garten', rasen: { karte: 1 } });
		expect(seite.daten.runden).toHaveLength(6);
		expect(JSON.stringify(seite.daten), 'wie die Datei heißt, geht niemanden etwas an').not.toContain('.json');
		const runde = async (am: number) => rufen('GET', `/maeher/${RASMUS}/runde/${am}`, { cookies });
		const [gestern, davor] = await Promise.all(seite.daten.runden.slice(0, 2).map((x: { am: number }) => runde(x.am)));
		expect(gestern.daten).toMatchObject({ karte: 1, was: null });
		expect(davor.daten.was).toBe('saß fest');
		expect(davor.daten.bahnen.length).toBeLessThan(gestern.daten.bahnen.length);
		expect((await runde(1)).status, 'eine, die es nicht gibt').toBe(404);
		expect((await rufen('GET', '/maeher/light.esstisch/runde/1', { cookies })).status).toBe(404);
		expect((await rufen('GET', `/maeher/${RASMUS}/runde/1`)).status, 'ohne Anmeldung').toBe(401);
		await expect(rufen('GET', '/maeher/light.esstisch', { cookies })).rejects.toMatchObject({ status: 404 });
	});
	it('gefahren hat ihn dabei niemand', () => {
		expect(s.aufrufe).toEqual([]);
	});
});
