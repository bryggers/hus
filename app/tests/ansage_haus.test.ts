/**
 * Was Hus vorliest. Wer nur hört, kann nicht nachsehen, ob es stimmt: Zu Tor und Schloss kommt nur vor, was Home
 * Assistant bestätigt hat, und ein Raum im Grundriss ist ein Satz.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Geraet, Haus } from '#lib/haus';
import { raum_stand } from '#lib/hausbild';
import type { Live } from '#lib/live.svelte';
import { zugang_satz } from '#lib/tueren';
import { g, h, r } from './hilfe';
import { GEDULD, gewuerfelt } from './zufall';

const gesagt = vi.hoisted(() => [] as string[]);
vi.mock('#lib/ansage', () => ({ ansagen: (t: string) => gesagt.push(t) }));

const tor = (werte: Partial<Geraet>) => g('cover.t', 'tor', { lang: 'Garagentor', raum: 'garage', ...werte });
const schloss = (werte: Partial<Geraet>) => g('lock.s', 'schloss', { lang: 'Garagentür', raum: 'garage', tuer: 'b.t', ...werte });
const kontakt = (werte: Partial<Geraet>) => g('b.t', 'oeffnung', { lang: 'Garagentür', form: 'tuer', raum: 'garage', ...werte });
const laden = (id: string, werte: Partial<Geraet>) => g(id, 'rollladen', { lang: `Rollladen ${id}`, raum: 'stube', ...werte });
const RAEUME = [r('garage', { name: 'Garage' }), r('stube', { name: 'Wohnzimmer' })];

describe('Ein Satz zu Tor und Schloss', () => {
	const am_tor = (werte: Partial<Geraet>) => zugang_satz(h([tor(werte)]), tor(werte));
	const am_schloss = (s: Partial<Geraet>, t?: Partial<Geraet>) => { const x = h([schloss(s), ...(t ? [kontakt(t)] : [])]); return zugang_satz(x, x.geraete['lock.s']); };

	it('sagt „zu“ nur, wenn es zu ist und steht', () => {
		expect(am_tor({ stand: 'offen' })).toBe('Garagentor steht offen.');
		expect(am_tor({ stand: 'offen', faehrt: 'zu' })).toBe('Garagentor schließt gerade.');
		expect(am_tor({ stand: 'zu' })).toBe('Garagentor zu.');
		expect(am_tor({ stand: 'offen', faehrt: 'auf' })).toBe('Garagentor öffnet gerade.');
		expect(am_tor({ stand: null })).toBe('Garagentor meldet nicht, wie es steht.');
		for (const stand of ['zu', 'offen', 'gekippt', null] as const)
			for (const faehrt of ['auf', 'zu', null] as const)
				for (const weg of [true, false]) expect(am_tor({ stand, faehrt, weg }) === 'Garagentor zu.', `${stand} ${faehrt} ${weg}`).toBe(stand === 'zu' && !faehrt && !weg);
	});

	it('sagt „abgeschlossen“ nur, wenn der Riegel sitzt und die Tür nicht offen steht', () => {
		expect(am_schloss({ zu: true }, { stand: 'zu' })).toBe('Garagentür abgeschlossen.');
		expect(am_schloss({ zu: true, faehrt: 'zu' }, { stand: 'zu' })).toBe('Garagentür schließt ab.');
		expect(am_schloss({ zu: false }, { stand: 'zu' })).toBe('Garagentür nicht abgeschlossen.');
		expect(am_schloss({ zu: false, stoerung: true }, { stand: 'zu' })).toBe('Garagentür klemmt.');
		expect(am_schloss({ zu: true }, { stand: 'offen' })).toBe('Garagentür offen, der Riegel ist ausgefahren.');
		expect(am_schloss({ zu: true }, { stand: null, weg: true })).toBe('Garagentür abgeschlossen, ob die Tür zu ist, meldet niemand.');
		// Den Kontakt hat jemand ausgeblendet, oder es gibt gar keinen.
		expect(am_schloss({ zu: true })).toBe('Garagentür abgeschlossen, ob die Tür zu ist, meldet niemand.');
		expect(am_schloss({ zu: true, tuer: undefined })).toBe('Garagentür abgeschlossen.');
		expect(am_schloss({ zu: null }, { stand: 'zu' })).toBe('Garagentür meldet nicht, ob abgeschlossen ist.');
		expect(am_schloss({ weg: true, zu: true })).toBe('Garagentür meldet sich nicht.');
		for (const zu of [true, false, null])
			for (const faehrt of ['auf', 'zu', null] as const)
				for (const stoerung of [true, undefined] as const)
					for (const stand of ['zu', 'offen', 'gekippt'] as const)
						expect(am_schloss({ zu, faehrt, stoerung }, { stand }) === 'Garagentür abgeschlossen.', `${zu} ${faehrt} ${stoerung} ${stand}`).toBe(zu === true && !faehrt && !stoerung && stand === 'zu');
	});
});

/** `lib/live.svelte.ts`, so viel davon hier gebraucht wird. Svelte ruft einen Effekt nach jeder Änderung auf, hier `dann()`. */
type Stand = { unterwegs: Set<string>; bestaetigt: Haus; sicher: boolean; steht: boolean; geprueft: boolean; readonly haus: Haus };
let live: Stand;
let effekte: (() => void)[];
let m: typeof import('#lib/zugang_ansage.svelte');
beforeEach(async () => {
	vi.useFakeTimers();
	vi.resetModules();
	effekte = [];
	gesagt.length = 0;
	vi.stubGlobal('$effect', (f: () => void) => (effekte.push(f), f()));
	live = {
		unterwegs: new Set(),
		bestaetigt: h([tor({ stand: 'offen' }), schloss({ zu: false }), kontakt({ stand: 'zu' }), laden('1', { pos: 100 }), laden('2', { pos: 100 })], RAEUME),
		sicher: true,
		steht: true,
		geprueft: true,
		get haus(): Haus {
			throw new Error('Hier steht auch, was erst versprochen ist. Angesagt wird nur Bestätigtes.');
		}
	};
	m = await import('#lib/zugang_ansage.svelte');
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});
const dann = () => effekte.forEach((f) => f());
const tippt = (ziel: string) => ((live.unterwegs = new Set([...live.unterwegs, ziel])), dann());
const beantwortet = (ziel: string) => ((live.unterwegs = new Set([...live.unterwegs].filter((x) => x !== ziel))), dann());
/** Home Assistant meldet etwas. */
const meldet = (...l: Geraet[]) => ((live.bestaetigt = { ...live.bestaetigt, geraete: { ...live.bestaetigt.geraete, ...Object.fromEntries(l.map((x) => [x.id, x])) } }), dann());

describe('Nach dem eigenen Tipp', () => {
	beforeEach(() => m.zugaenge_ansagen(live as unknown as Live));

	it('sagt Hus erst, dass das Tor schließt, und dann, dass es zu ist, beides nur auf Meldung', () => {
		tippt('cover.t');
		expect(gesagt).toEqual([]);
		beantwortet('cover.t');
		expect(gesagt).toEqual([]);
		meldet(tor({ stand: 'offen', faehrt: 'zu' }));
		meldet(tor({ stand: 'offen', faehrt: 'zu', seit: 5 }));
		expect(gesagt).toEqual(['Garagentor schließt gerade.']);
		meldet(tor({ stand: 'zu' }));
		expect(gesagt).toEqual(['Garagentor schließt gerade.', 'Garagentor zu.']);
	});

	it('danach ist es still, auch wenn jemand anderes das Tor wieder öffnet', () => {
		tippt('cover.t');
		beantwortet('cover.t');
		meldet(tor({ stand: 'zu' }));
		meldet(tor({ stand: 'offen' }));
		meldet(schloss({ zu: true }));
		expect(gesagt).toEqual(['Garagentor zu.']);
	});

	it('bleibt es stehen, heißt es „steht offen“, wie im Hinweis unten', () => {
		tippt('cover.t');
		beantwortet('cover.t');
		meldet(tor({ stand: 'offen', faehrt: 'zu' }));
		tippt('cover.t');
		beantwortet('cover.t');
		meldet(tor({ stand: 'offen' }));
		expect(gesagt.at(-1)).toBe('Garagentor steht offen.');
	});

	it('meldet sich zwei Minuten lang nichts, hört Hus nicht mehr hin', () => {
		tippt('cover.t');
		beantwortet('cover.t');
		vi.advanceTimersByTime(121_000);
		meldet(tor({ stand: 'zu' }));
		expect(gesagt).toEqual([]);
	});

	it('aus dem Hintergrund zurück wartet es auf das ganze Haus', () => {
		tippt('cover.t');
		beantwortet('cover.t');
		live.sicher = false;
		meldet(tor({ stand: 'zu' }));
		expect(gesagt).toEqual([]);
		live.sicher = true;
		meldet(tor({ stand: 'offen', faehrt: 'zu' }));
		expect(gesagt).toEqual(['Garagentor schließt gerade.']);
	});

	it('nennt bei Rollläden den Raum, einmal für alle, und bei Lampen nichts', () => {
		tippt('raum:stube');
		beantwortet('raum:stube');
		meldet(laden('1', { pos: 90, faehrt: 'zu' }), laden('2', { pos: 100 }));
		meldet(laden('1', { pos: 40, faehrt: 'zu' }), laden('2', { pos: 60, faehrt: 'zu' }));
		meldet(laden('1', { pos: 0 }));
		meldet(laden('2', { pos: 0 }));
		expect(gesagt).toEqual(['Wohnzimmer: Rollläden fahren.', 'Wohnzimmer: Rollläden zu.']);
		tippt('1');
		meldet(laden('1', { pos: 30, faehrt: 'auf' }));
		meldet(laden('1', { pos: 60 }));
		expect(gesagt.slice(2)).toEqual(['Rollladen 1 fährt.', 'Rollladen 1 60\u00a0%.']);
		tippt('raum:garage');
		tippt('light.x');
		meldet(g('light.x', 'licht', { an: true }));
		expect(gesagt).toHaveLength(4);
	});

	it('gewürfelt: Nie ist etwas zu hören, das in diesem Augenblick nicht bestätigt ist', { timeout: GEDULD }, () => gewuerfelt(1, ({ zahl, eins, mal }) => {
		const ziele = ['cover.t', 'lock.s', 'raum:stube', '1'];
		for (let i = 0; i < 4000; i++) {
			const davor = gesagt.length;
			const was = zahl();
			if (was < 0.25) tippt(eins(ziele));
			else if (was < 0.4) beantwortet(eins(ziele));
			else if (was < 0.5) ((live.sicher = !live.sicher), dann());
			else if (was < 0.55) vi.advanceTimersByTime(30_000);
			else
				meldet(
					eins([
						tor({ stand: eins(['zu', 'offen', null]), faehrt: eins(['auf', 'zu', null, null]), weg: mal(0.1) }),
						schloss({ zu: eins([true, false, null]), faehrt: eins(['auf', 'zu', null, null]), stoerung: mal(0.1) || undefined }),
						kontakt({ stand: eins(['zu', 'offen']), weg: mal(0.1) }),
						laden('1', { pos: eins([0, 40, 100]), faehrt: eins(['auf', 'zu', null]) })
					])
				);
			for (const satz of gesagt.slice(davor)) {
				expect(live.sicher).toBe(true);
				expect(ziele.map((z) => m.stand_danach(live.bestaetigt, z)?.satz)).toContain(satz);
			}
		}
		expect(gesagt.length).toBeGreaterThan(200);
	}));
});

describe('„wird geprüft …“', () => {
	/** Wie `Zugang.svelte`: Jede Stelle meldet sich, solange dort gezweifelt wird. */
	let stellen: ((() => void) | undefined)[] = [];
	const zweifelt = (wie_viele: number) => ((live.geprueft = false), (stellen = Array.from({ length: wie_viele }, () => m.wird_geprueft(live as unknown as Live))));
	/** Wie in Svelte: Solange die Effekte aufräumen, liest man noch den alten Stand. `danach` gilt erst dann. */
	const fertig = (danach: Partial<typeof live> = {}) => {
		stellen.splice(0).forEach((f) => f?.());
		Object.assign(live, danach);
	};

	it('ist einmal zu hören, egal an wie vielen Stellen es steht, und danach, was gilt', () => {
		zweifelt(5);
		vi.advanceTimersByTime(900);
		expect(gesagt).toEqual([]);
		vi.advanceTimersByTime(200);
		expect(gesagt).toEqual(['Türen und Schlösser werden geprüft.']);
		// Inzwischen ging das Tor zu.
		fertig({ geprueft: true, bestaetigt: { ...live.bestaetigt, geraete: { ...live.bestaetigt.geraete, 'cover.t': tor({ stand: 'zu' }) } } });
		vi.advanceTimersByTime(5000);
		expect(gesagt.slice(1)).toEqual(['Alles zu, aber nicht alles abgeschlossen.']);
	});

	it('kommt die Antwort gleich, ist gar nichts zu hören', () => {
		zweifelt(3);
		vi.advanceTimersByTime(400);
		fertig({ geprueft: true });
		vi.advanceTimersByTime(5000);
		expect(gesagt).toEqual([]);
	});

	it('geht nur die Seite zu, sagt Hus nicht, was herauskam', () => {
		zweifelt(2);
		vi.advanceTimersByTime(1100);
		fertig();
		vi.advanceTimersByTime(5000);
		expect(gesagt).toEqual(['Türen und Schlösser werden geprüft.']);
	});

	it('wechselt nur die Seite, fängt es nicht von vorn an', () => {
		zweifelt(4);
		vi.advanceTimersByTime(600);
		fertig();
		zweifelt(2);
		vi.advanceTimersByTime(500);
		expect(gesagt).toEqual(['Türen und Schlösser werden geprüft.']);
		fertig();
		zweifelt(3);
		vi.advanceTimersByTime(5000);
		expect(gesagt).toHaveLength(1);
		fertig({ geprueft: true });
		vi.advanceTimersByTime(5000);
		expect(gesagt).toEqual(['Türen und Schlösser werden geprüft.', 'Garagentor offen, sonst alles zu.']);
	});

	it('und beim nächsten Mal wieder', () => {
		for (let i = 0; i < 2; i++) {
			zweifelt(2);
			vi.advanceTimersByTime(1100);
			fertig({ geprueft: true });
			vi.advanceTimersByTime(100);
		}
		expect(gesagt).toHaveLength(4);
	});
});

describe('Ein Raum im Grundriss', () => {
	const stube = RAEUME[1];
	const licht = (id: string, an: boolean, weg = false) => g(id, 'licht', { raum: 'stube', an, weg });
	const satz = (l: Geraet[], raum = stube, geprueft = true) => raum_stand(h(l, RAEUME), raum, geprueft).vorlesen;

	it('ist ein Satz', () => {
		expect(satz([licht('a', true), licht('b', true), licht('c', true), licht('d', false), g('f', 'oeffnung', { raum: 'stube', name: 'Fenster', stand: 'offen' })], { ...stube, temperatur: 21.5 })).toBe('Wohnzimmer, 3 Lichter an, Fenster offen, 21,5 Grad');
		expect(satz([licht('a', true)])).toBe('Wohnzimmer, Licht an');
		expect(satz([licht('a', false)])).toBe('Wohnzimmer, Licht aus');
	});

	it('sagt nichts über Licht, wo es keins gibt oder sich keins meldet', () => {
		expect([satz([]), satz([licht('a', true, true)])]).toEqual(['Wohnzimmer', 'Wohnzimmer']);
	});

	it('nennt das Tor auch, wenn es zu ist, wie das Schild', () => {
		expect(satz([tor({ stand: 'zu', name: 'Tor' })], RAEUME[0])).toBe('Garage, Tor zu');
		expect(satz([tor({ stand: 'offen', name: 'Tor' })], RAEUME[0])).toBe('Garage, Tor offen');
	});

	it('sagt nicht, was offen ist, solange es geprüft wird', () => {
		const l = [licht('a', true), g('f', 'oeffnung', { raum: 'stube', name: 'Fenster', stand: 'offen' })];
		expect(satz(l, stube, false)).toBe('Wohnzimmer, Licht an, Türen und Fenster werden geprüft');
		expect(satz([licht('a', true)], stube, false)).toBe('Wohnzimmer, Licht an');
	});
});

describe('Der Fokus landet von selbst nie auf einem Knopf (tests/fokus.test.ts)', () => {
	const quellen = (readdirSync('src', { recursive: true }) as string[]).filter((x) => x.endsWith('.svelte')).map((x) => ({ x, text: readFileSync(`src/${x}`, 'utf8') }));

	it('so will es der Rahmen, und niemand sonst sagt etwas anderes', () => {
		const wer = quellen.filter(({ text }) => /fokus_bewahren\(/.test(text));
		expect(wer.map(({ x }) => x)).toEqual(['routes/+layout.svelte']);
		expect(wer[0].text).toContain('fokus_bewahren(NIE_AUF_KNOEPFE)');
	});

	it('wechselt ein Knopf von selbst, was er am Haus tut, geht der Fokus von ihm weg', () => {
		const wechselnde = quellen.flatMap(({ x, text }) => [...text.matchAll(/use:griff=\{\{ was: ([\w.!?]+\.was)\b[^}]*\}\}\s*(use:\w+=\{[^}]*\})?/g)].map(([, was, danach]) => ({ x, gut: danach === `use:beiseite={${was}}` })));
		expect(wechselnde).toEqual(['lib/components/Handgriffe.svelte', 'routes/jetzt/+page.svelte', 'routes/sauger/[id]/+page.svelte'].map((x) => ({ x, gut: true })));
	});

	it('und was sich in einem Zug liest, ist nie etwas, das man drückt', () => {
		const stellen = quellen.flatMap(({ x, text }) => [...text.matchAll(/<([a-z][\w:]*)[^<>]*\{\.\.\.EIN_SATZ\}/g)].map((t) => `${x}: ${t[1]}`));
		expect(stellen.length).toBeGreaterThan(10);
		expect(stellen.filter((t) => /: (button|a|input|select|label|summary)$/.test(t))).toEqual([]);
	});
});
