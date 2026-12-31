/** Welche Aufträge noch gelten (lib/reihenfolge.ts) und wie spät es beim Server ist (lib/serveruhr.ts). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { betrifft, GILT_MS, ist_fahrt, Reihenfolge, zettel_lesen, zettel_schreiben, type Zettel } from '#lib/reihenfolge';
import { Serveruhr } from '#lib/serveruhr';
import { g, h, r } from './hilfe';

const T = 1_766_650_000_000;
const TOR = 'cover.garagentor';
/** Annas iPhone, der wievielte Tipp, und wann (in ms ab T). */
const tipp = (nr: number, um: number | null = 0, seite = 'iphone-von-anna'): Zettel => ({ seite, nr, bis: um === null ? null : T + um + GILT_MS });

describe('Der Zettel', () => {
	it('kommt an, wie er geschrieben wurde, auch ohne Uhrzeit', () => {
		for (const z of [tipp(7), tipp(8, null)]) expect(zettel_lesen(zettel_schreiben(z))).toEqual(z);
	});
	it('fehlt er oder steht Unsinn darin, gibt es keinen', () => {
		// So schrieb sie eine Seite, die die Uhrzeit noch schätzte. Dem Server sagt das, dass er ihr dabei nicht trauen kann.
		expect(zettel_lesen(`iphone-von-anna 7 ${T}`)).toEqual({ seite: 'iphone-von-anna', nr: 7, bis: T, geschaetzt: true });
		for (const x of [null, '', 'iphone-von-anna', 'iphone-von-anna x', 'a 1', `iphone-von-anna 1 ${T} 2`, 'iphone-von-anna 1 12', 'iphone\tvon anna 1']) expect(zettel_lesen(x), String(x)).toBeNull();
	});
});

it('ein Auftrag für den Raum betrifft jede Lampe darin, auch die dunkle, aber keinen Rollladen', () => {
	const haus = h([g('light.a', 'licht', { raum: 'x', an: true }), g('light.b', 'licht', { raum: 'x', an: false }), g('light.c', 'licht', { raum: 'y' }), g('cover.r', 'rollladen', { raum: 'x' })], [r('x'), r('y')]);
	expect(betrifft(haus, { id: 'raum:x', was: 'licht_aus' }).sort()).toEqual(['light.a', 'light.b']);
	expect(betrifft(haus, { id: 'haus', was: 'licht_aus' })).toHaveLength(3);
	expect(betrifft(haus, { id: 'raum:x', was: 'pos', wert: 0 })).toEqual(['cover.r']);
	expect(betrifft(haus, { id: 'light.c', was: 'an' })).toEqual(['light.c']);
	expect(betrifft(haus, { id: 'raum:x', was: 'stopp' })).toEqual(['cover.r']);
});
it('eine Fahrt für den Raum betrifft nur, wer mitfährt. „Stopp“ für den Raum jeden', () => {
	const haus = h([g('cover.a', 'rollladen', { raum: 'x', pos: 100 }), g('cover.b', 'rollladen', { raum: 'x', pos: 60, faehrt: 'zu', tuer: 'sensor.b' }), g('sensor.b', 'oeffnung', { stand: 'offen' }), g('cover.c', 'rollladen', { raum: 'x', pos: 100 })], [r('x')]);
	expect(betrifft(haus, { id: 'raum:x', was: 'pos', wert: 0 }), 'Die Tür davor steht offen').toEqual(['cover.a', 'cover.c']);
	expect(betrifft(haus, { id: 'raum:x', was: 'pos', wert: 0, ziele: ['cover.a', 'cover.b'] }), 'Um den dritten ging es beim Tippen nicht').toEqual(['cover.a']);
	expect(betrifft(haus, { id: 'raum:x', was: 'stopp' })).toEqual(['cover.a', 'cover.b', 'cover.c']);
});

it('Tor, Schloss, Rollladen, Szene und was nach Face ID fragt, bewegt etwas. Licht, Heizung und „Stopp“ nicht', () => {
	const haus = h([g('cover.t', 'tor'), g('lock.s', 'schloss'), g('cover.r', 'rollladen', { raum: 'x' }), g('scene.k', 'szene'), g('switch.t', 'schalter', { freigabe: true }), g('switch.k', 'schalter'), g('light.a', 'licht', { raum: 'x' }), g('climate.b', 'klima')], [r('x')]);
	const fahrt = (id: string, was: string) => ist_fahrt(haus, { id, was });
	expect([fahrt('cover.t', 'zu'), fahrt('lock.s', 'ab'), fahrt('cover.r', 'pos'), fahrt('raum:x', 'pos'), fahrt('haus', 'pos'), fahrt('scene.k', 'an'), fahrt('switch.t', 'an')]).toEqual(Array(7).fill(true));
	expect([fahrt('cover.t', 'stopp'), fahrt('raum:x', 'stopp'), fahrt('raum:x', 'licht_aus'), fahrt('light.a', 'an'), fahrt('climate.b', 'soll'), fahrt('switch.k', 'an'), fahrt('gibt.es_nicht', 'an')]).toEqual(Array(7).fill(false));
});

describe('Ein Auftrag gilt', () => {
	const neu = () => new Reihenfolge(T - 60_000);
	it('fünf Sekunden ab dem Tipp, nicht ab dem Ankommen', () => {
		const o = neu();
		const a = o.annehmen('anna', tipp(1), [TOR], T + 4000);
		expect([a.grund(T + 4000), a.grund(T + 5000), a.grund(T + 5001)]).toEqual([null, null, 'zu_alt']);
	});
	it('nicht mehr, wenn dieselbe Seite danach etwas anderes wollte, egal was zuerst ankommt', () => {
		const o = neu();
		const stopp = o.annehmen('anna', tipp(2, 800), [TOR], T + 900, { stopp: true });
		const zu = o.annehmen('anna', tipp(1), [TOR], T + 3600);
		expect([stopp.grund(T + 900), zu.grund(T + 3600)]).toEqual([null, 'ueberholt']);
	});
	it('auch nicht, wenn das Jüngere erst ankommt, während der Ältere noch aufgeschrieben wird', () => {
		const o = neu();
		const zu = o.annehmen('anna', tipp(1), [TOR], T + 100);
		expect(zu.grund(T + 100)).toBeNull();
		o.annehmen('anna', tipp(2, 300), [TOR], T + 400, { stopp: true });
		expect(zu.grund(T + 401)).toBe('ueberholt');
	});
	it('für den Rest des Raums weiter, wenn nur eine Lampe schon etwas Jüngeres hat', () => {
		const o = neu();
		o.annehmen('anna', tipp(2, 500), ['light.a'], T + 600);
		const alle_aus = o.annehmen('anna', tipp(1), ['light.a', 'light.b'], T + 900);
		expect([alle_aus.grund(T + 900), alle_aus.ueberholt('light.a'), alle_aus.ueberholt('light.b')]).toEqual([null, true, false]);
	});
	it('für die Lampe nicht mehr, wenn „Alle aus“ jünger ist, auch wenn sie da noch dunkel war', () => {
		const o = neu();
		o.annehmen('anna', tipp(2, 500), ['light.a', 'light.b'], T + 600);
		expect(o.annehmen('anna', tipp(1), ['light.b'], T + 900).grund(T + 900)).toBe('ueberholt');
	});
	it('kommt er zweimal an, nur einmal. Die Nachfrage nach Face ID davor zählt nicht als erstes Mal', () => {
		const o = neu();
		o.annehmen('anna', tipp(1), [TOR], T + 100);
		const mit_gesicht = o.annehmen('anna', tipp(1, 3000), [TOR], T + 3100);
		expect(mit_gesicht.grund(T + 3100)).toBeNull();
		mit_gesicht.hinaus(T + 3100);
		expect(o.annehmen('anna', tipp(1, 3000), [TOR], T + 3200).grund(T + 3200), 'Der andere ging hinaus. Das ist etwas anderes als „nichts geschehen“').toBe('doppelt');
	});
	it('zwei Seiten nehmen sich nichts weg, auch nicht zwei derselben Person oder zwei Personen mit derselben Kennung', () => {
		const o = neu();
		o.annehmen('anna', tipp(9), ['light.a'], T + 10);
		expect(o.annehmen('anna', tipp(1, 0, 'ipad-von-anna'), ['light.a'], T + 20).grund(T + 20)).toBeNull();
		expect(o.annehmen('ben', tipp(1), ['light.a'], T + 30).grund(T + 30)).toBeNull();
	});
	it('ohne Uhrzeit, solange nichts Jüngeres kam', () => {
		const o = neu();
		expect(o.annehmen('anna', tipp(1, null), [TOR], T + 60_000).grund(T + 60_000)).toBeNull();
		o.annehmen('anna', tipp(3, null), [TOR], T + 60_100);
		expect(o.annehmen('anna', tipp(2, null), [TOR], T + 60_200).grund(T + 60_200)).toBe('ueberholt');
	});
	it('bewegt er etwas, nur mit einer Zeit, die stimmen kann. Fehlt sie, oder reicht sie weiter, als je ein Tipp gilt, weiß niemand, wie alt er ist', () => {
		const o = neu();
		const fahrt = (nr: number, um: number | null) => o.annehmen('anna', tipp(nr, um), [TOR], T, { fahrt: true }).grund(T);
		expect([fahrt(1, null), fahrt(2, 60_000), fahrt(3, 1001), fahrt(4, 900), fahrt(5, 0)]).toEqual(['zeitlos', 'zeitlos', 'zeitlos', null, null]);
		// Licht geht auch so: Gleich nach dem Aufwachen weiß die Seite noch nicht, wie spät es ist.
		expect(o.annehmen('anna', tipp(6, null), ['light.a'], T).grund(T)).toBeNull();
	});
	it('von einem Programm immer, egal wie alt und in welcher Reihenfolge', () => {
		const o = neu();
		o.annehmen('anna', tipp(5), [TOR], T);
		expect(o.annehmen('anna', null, [TOR], T + 1).grund(T + 90_000)).toBeNull();
	});
	it('nicht, wenn er vor einem Neustart gegeben wurde: Was danach kam, weiß niemand mehr', () => {
		const o = new Reihenfolge(T + 2000);
		expect(o.annehmen('anna', tipp(1, 1000), [TOR], T + 2500).grund(T + 2500)).toBe('zu_alt');
		expect(o.annehmen('anna', tipp(2, 2100), [TOR], T + 2500).grund(T + 2500)).toBeNull();
	});
	it('und was sich der Server dafür merkt, vergisst er wieder', () => {
		const o = neu();
		for (let i = 1; i <= 2000; i++) o.annehmen('anna', tipp(i, i * 1000), [`light.${i}`], T + i * 1000);
		// Zu lange her, um noch wahr zu sein: Dieselbe Nummer gälte wieder, wäre sie nicht längst zu alt.
		expect(o.annehmen('anna', tipp(0, null), ['light.1'], T + 2_000_000).grund(T + 2_000_000)).toBeNull();
		expect(o.annehmen('anna', tipp(0, null), ['light.1999'], T + 2_000_000).grund(T + 2_000_000)).toBe('ueberholt');
	});
});

describe('„Stopp“', () => {
	const neu = () => new Reihenfolge(T - 60_000);
	it('kommt nie zu spät', () => {
		expect(neu().annehmen('anna', tipp(1), [TOR], T + 60_000, { stopp: true }).grund(T + 60_000)).toBeNull();
	});
	it('gilt für alle: Was jemand anders vorher gab, fährt nicht mehr, was danach kommt, schon', () => {
		const o = neu();
		o.annehmen('ben', tipp(1, 1000, 'iphone-von-ben'), [TOR], T + 1100, { stopp: true });
		const davor = o.annehmen('anna', tipp(1), [TOR], T + 2000);
		const danach = o.annehmen('anna', tipp(2, 1500), [TOR], T + 2100);
		expect([davor.gestoppt(TOR), danach.gestoppt(TOR), davor.gestoppt('cover.anderes')]).toEqual([true, false, false]);
	});
	it('auch über einen, der schon da war und noch nicht hinaus ist, von einem Programm oder an eins', () => {
		const o = neu();
		const programm = o.annehmen('', null, [TOR], T);
		expect(programm.gestoppt(TOR)).toBe(false);
		o.annehmen('', null, [TOR], T + 5, { stopp: true });
		expect(programm.gestoppt(TOR)).toBe(true);
	});
	it('wer anhält und gleich weiterfahren lässt, meint es so, auch wenn die Uhr dafür zu ungenau wäre', () => {
		const o = neu();
		o.annehmen('anna', tipp(1), [TOR], T + 700, { stopp: true });
		// Der Tipp kam 400 ms danach, das „Stopp“ brauchte 700 ms.
		const weiter = o.annehmen('anna', tipp(2, 400), [TOR], T + 1100);
		expect([weiter.grund(T + 1100), weiter.gestoppt(TOR)]).toEqual([null, false]);
	});
	it('ein älteres hält nicht auf, was dieselbe Seite danach wollte', () => {
		const o = neu();
		o.annehmen('anna', tipp(3, 900), [TOR], T + 1000);
		expect(o.annehmen('anna', tipp(2), [TOR], T + 2000, { stopp: true }).grund(T + 2000)).toBe('ueberholt');
	});
	it('kommt eins doppelt an, ist es kein neues. Sonst träte es an die Stelle des jüngeren von jemand anderem, und das Tor führe wieder los', () => {
		const o = neu();
		const annas = tipp(1);
		o.annehmen('anna', annas, [TOR], T + 100, { stopp: true });
		const zu = tipp(2, 900);
		o.annehmen('ben', tipp(1, 2000, 'iphone-von-ben'), [TOR], T + 2100, { stopp: true });
		o.annehmen('anna', annas, [TOR], T + 2200, { stopp: true });
		expect(o.annehmen('anna', zu, [TOR], T + 2300, { fahrt: true }).gestoppt(TOR)).toBe(true);
		// Umgekehrt hält die Kopie auch niemanden auf, der danach losfahren ließ.
		o.annehmen('ben', tipp(2, 2150, 'iphone-von-ben'), [TOR], T + 2250, { fahrt: true });
		expect(o.annehmen('ben', tipp(2, 2150, 'iphone-von-ben'), [TOR], T + 2350, { fahrt: true }).gestoppt(TOR)).toBe(false);
	});
	it('ein überholtes auch nicht', () => {
		const o = neu();
		o.annehmen('anna', tipp(2, 500), [TOR], T + 600, { fahrt: true });
		o.annehmen('anna', tipp(1), [TOR], T + 700, { stopp: true });
		expect(o.annehmen('ben', tipp(1, 600, 'iphone-von-ben'), [TOR], T + 800, { fahrt: true }).gestoppt(TOR)).toBe(false);
	});
	it('zählt von jeder Seite einzeln: Hält Anna nach Ben noch einmal an, bleibt Bens für Annas ältere Fahrt gültig', () => {
		const o = neu();
		const zu = tipp(1);
		o.annehmen('ben', tipp(1, 1000, 'iphone-von-ben'), [TOR], T + 1100, { stopp: true });
		// Auf ihrem iPad, und dann noch auf dem iPhone selbst.
		o.annehmen('anna', tipp(1, 1200, 'ipad-von-anna'), [TOR], T + 1300, { stopp: true });
		expect(o.annehmen('anna', zu, [TOR], T + 1400, { fahrt: true }).gestoppt(TOR)).toBe(true);
		expect(o.annehmen('anna', tipp(2, 1250, 'ipad-von-anna'), [TOR], T + 1500, { fahrt: true }).gestoppt(TOR), 'Bens war davor').toBe(false);
	});
	it('und kommt Annas eigenes erst nach Bens an, vergisst Hus seins darüber nicht', () => {
		const o = neu();
		o.annehmen('ben', tipp(1, 1000, 'iphone-von-ben'), [TOR], T + 1100, { stopp: true });
		o.annehmen('anna', tipp(1, 500), [TOR], T + 1200, { stopp: true });
		expect(o.annehmen('anna', tipp(2, 900), [TOR], T + 1300, { fahrt: true }).gestoppt(TOR)).toBe(true);
	});
	it('von jemand anderem hält auch einen Ablauf auf, bei dem niemand weiß, was er bewegt, und eine Szene, zu der das Tor gehört', () => {
		const o = neu();
		const ablauf = () => o.annehmen('anna', tipp(1), ['script.gute_nacht'], T + 2000, { fahrt: true, bewegt: 'alles' });
		const szene = (...bewegt: string[]) => o.annehmen('anna', tipp(2), ['scene.abend'], T + 2000, { fahrt: true, bewegt });
		expect([ablauf().grund(T + 2000), szene(TOR).grund(T + 2000)]).toEqual([null, null]);
		o.annehmen('ben', tipp(1, 1000, 'iphone-von-ben'), [TOR, 'cover.antrieb'], T + 1100, { stopp: true });
		expect([ablauf().grund(T + 2000), ablauf().angehalten()]).toEqual(['gestoppt', TOR]);
		expect([szene('light.a', 'cover.antrieb').grund(T + 2000), szene('light.a').grund(T + 2000)]).toEqual(['gestoppt', null]);
		// Was danach getippt wird, startet.
		expect(o.annehmen('anna', tipp(3, 1500), ['script.gute_nacht'], T + 2100, { fahrt: true, bewegt: 'alles' }).grund(T + 2100)).toBeNull();
	});
	it('zählt auch vom Taster in der Garage, bei dem kein Auftrag kam', () => {
		const o = new Reihenfolge(T - 60_000);
		const [davor, ablauf] = [o.annehmen('anna', tipp(1), [TOR], T + 100, { fahrt: true }), o.annehmen('anna', tipp(2), [], T + 100, { fahrt: true, bewegt: 'alles' })];
		o.angehalten([TOR], T + 2000);
		expect([davor.gestoppt(TOR), ablauf.grund(T + 2100), ablauf.angehalten()]).toEqual([true, 'gestoppt', TOR]);
		expect(o.annehmen('anna', tipp(3, 2500), [TOR], T + 2600, { fahrt: true }).gestoppt(TOR)).toBe(false);
	});
	it('steht es kurz danach, gehört der Halt dem, der es tippte: Was der danach wollte, gilt, auch wenn der Halt erst dazwischen gemeldet wird. Für alle anderen ist er eine Grenze', () => {
		const o = new Reihenfolge(T - 60_000);
		const { von } = o.annehmen('anna', tipp(1), [TOR], T + 50, { stopp: true });
		o.angehalten([TOR], T + 700, '', new Set([von]));
		const [annas, bens] = [o.annehmen('anna', tipp(2, 300), [TOR], T + 900, { fahrt: true }), o.annehmen('ben', tipp(1, 300, 'handy-von-ben'), [TOR], T + 900, { fahrt: true })];
		expect([annas.gestoppt(TOR), bens.gestoppt(TOR)]).toEqual([false, true]);
	});
	it('das gilt auch für ein Programm. Sein eigenes „Stopp“ danach zählt trotzdem, denn es hat keine Nummern', () => {
		const o = new Reihenfolge(T - 60_000);
		o.annehmen('programm Skript', null, [TOR], T + 50, { stopp: true });
		const [zu, anderes] = ['programm Skript', 'programm Uhr'].map((wer) => o.annehmen(wer, null, [TOR], T + 200));
		o.angehalten([TOR], T + 700, '', new Set(['programm Skript']));
		expect([zu.gestoppt(TOR), anderes.gestoppt(TOR)]).toEqual([false, true]);
		o.annehmen('programm Skript', null, [TOR], T + 800, { stopp: true });
		expect(zu.gestoppt(TOR)).toBe(true);
	});
	it('hielt davor jemand am Taster an, bleibt das eine Grenze, auch wenn danach noch ein eigener Halt kommt', () => {
		const o = new Reihenfolge(T - 60_000);
		o.angehalten([TOR], T + 600);
		o.angehalten([TOR], T + 900, '', new Set(['anna iphone-von-anna']));
		expect(o.annehmen('anna', tipp(2, 500), [TOR], T + 1000, { fahrt: true }).gestoppt(TOR)).toBe(true);
		expect(o.annehmen('anna', tipp(3, 700), [TOR], T + 1000, { fahrt: true }).gestoppt(TOR)).toBe(false);
	});
	it('nach ihm gilt auch keine ältere Szene derselben Seite mehr: Was sie bewegt, weiß Hus nicht', () => {
		const o = neu();
		o.annehmen('anna', tipp(2, 500), [TOR], T + 600, { stopp: true });
		expect(o.annehmen('anna', tipp(1), ['script.gute_nacht'], T + 900, { fahrt: true, bewegt: 'alles' }).grund(T + 900)).toBe('ueberholt');
		expect(o.annehmen('anna', tipp(3, 800), ['script.gute_nacht'], T + 950, { fahrt: true, bewegt: 'alles' }).grund(T + 950)).toBeNull();
		expect(o.annehmen('anna', tipp(1), ['light.a'], T + 900).grund(T + 900)).toBeNull();
	});
});

describe('Wie spät es beim Server ist,', () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});
	/** Millisekunden seit dem Laden der Seite. */
	const HIER = 5000;
	it('weiß die Seite erst nach einer Ansage, die schnell genug kam', () => {
		const u = new Serveruhr();
		expect(u.jetzt(HIER)).toBeNull();
		u.ansage(T, HIER - 3100, HIER);
		expect(u.jetzt(HIER), 'Losgegangen ist sie womöglich schon vor drei Sekunden').toBeNull();
		u.ansage(T + 1000, HIER + 950, HIER + 1000);
		expect(u.jetzt(HIER + 1700)).toBe(T + 1700);
	});
	it('gilt die Ansage, die am wenigsten lang unterwegs war. Vor geht die Schätzung nie', () => {
		const u = new Serveruhr();
		u.ansage(T, HIER, HIER + 900);
		u.ansage(T + 20_000, HIER, HIER + 20_050);
		expect(u.jetzt(HIER + 50_000)).toBe(T + 49_950);
		// Eine, die drei Sekunden hing, ändert fast nichts: 20 Millisekunden in 20 Sekunden.
		u.ansage(T + 40_000, HIER, HIER + 43_050);
		expect(u.jetzt(HIER + 50_000)).toBe(T + 49_927);
	});
	it('stand der Server beim Sichern eine Sekunde still, glaubt es die Seite nach und nach', () => {
		const u = new Serveruhr();
		u.ansage(T, HIER, HIER);
		for (let n = 1; n <= 60; n++) u.ansage(T + n * 20_000 - 1000, HIER, HIER + n * 20_000);
		expect(u.jetzt(HIER + 1_200_000)).toBe(T + 1_199_000);
	});
	it('startet er mit einer früheren Uhrzeit neu, gilt gleich die: Vor der Frage kann die Ansage nicht losgegangen sein', () => {
		const u = new Serveruhr();
		u.ansage(T, HIER, HIER + 100);
		u.ansage(T + 56_000, HIER + 60_000, HIER + 60_100);
		expect(u.jetzt(HIER + 60_100)).toBe(T + 56_000);
	});
	it('die 1, die eine ältere Fassung von Hus schickt, ist keine Uhrzeit', () => {
		const u = new Serveruhr();
		for (const x of [1, NaN]) u.ansage(x, HIER, HIER);
		expect(u.jetzt(HIER)).toBeNull();
	});
	it('ist nach dem Aufwachen wieder offen: Im Schlaf stand die Uhr der Seite', () => {
		const u = new Serveruhr();
		u.ansage(T, HIER, HIER);
		u.vergessen();
		expect(u.jetzt(HIER + 100)).toBeNull();
		// Eine Stunde später beim Server, eine Sekunde hier.
		u.ansage(T + 3_600_000, HIER + 1000, HIER + 1000);
		expect(u.jetzt(HIER + 1000)).toBe(T + 3_600_000);
	});
	it('eine Uhr zum Ansehen geht weiter, wo sich nach der genauen niemand richten darf: vor der ersten Ansage, nach einer langsamen und ohne Leitung', () => {
		vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'navigate', requestStart: 400 }] as never);
		const u = new Serveruhr();
		expect(u.ungefaehr(HIER)).toBeNull();
		u.aus_der_seite(T);
		expect([u.jetzt(HIER), u.ungefaehr(HIER)]).toEqual([null, T + HIER - 400]);
		// Ein kleiner Rechner braucht für die erste Ansage vier Sekunden.
		u.ansage(T + 6000, HIER, HIER + 4000);
		expect([u.jetzt(HIER + 4000), u.ungefaehr(HIER + 4000)]).toEqual([null, T + 6000]);
		// Die Seite selbst sagt danach nichts mehr.
		u.aus_der_seite(T);
		u.vergessen();
		expect([u.jetzt(HIER + 60_000), u.ungefaehr(HIER + 60_000)]).toEqual([null, T + 62_000]);
	});
	it('aus dem Verlauf geholt, ist die Seite womöglich von gestern und sagt nicht, wie spät es ist', () => {
		vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'back_forward', requestStart: 400 }] as never);
		const u = new Serveruhr();
		u.aus_der_seite(T);
		expect(u.ungefaehr(HIER)).toBeNull();
	});
	it('wartet, wer es braucht, bis sie es weiß, aber nicht ewig', async () => {
		vi.useFakeTimers();
		const u = new Serveruhr();
		const [eins, zwei] = [u.bekannt(2000), u.bekannt(500)];
		await vi.advanceTimersByTimeAsync(600);
		u.ansage(T, performance.now());
		expect([await eins, await zwei, await u.bekannt(0)]).toEqual([true, false, true]);
	});
});
