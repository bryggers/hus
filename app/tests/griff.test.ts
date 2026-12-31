/** Es gilt, was beim Aufsetzen des Fingers dastand (lib/griff.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { griff, RUHE_MS, stopp_bei, ueber_stopp } from '#lib/griff';

/** Gerade genug Knopf, 60 × 44 groß. `x`: wo er links beginnt. */
class Knopf extends EventTarget {
	geklickt = 0;
	bewegt: object[] = [];
	constructor(readonly x: number) {
		super();
		// Der eigentliche Klick kommt nach dem, was `griff` davor abfängt.
		queueMicrotask(() => this.addEventListener('click', () => this.geklickt++));
	}
	contains(n: unknown) {
		return n === this;
	}
	closest() {
		return { getAnimations: () => this.bewegt };
	}
	getBoundingClientRect() {
		return { left: this.x, right: this.x + 60, top: 0, bottom: 44 };
	}
	/** Der Finger setzt auf, `daneben` so weit unter dem Knopf. */
	runter(daneben = -20, x = 30) {
		window.dispatchEvent(Object.assign(new Event('pointerdown'), { clientX: this.x + x, clientY: 44 + daneben, pointerType: 'touch' }));
	}
	hoch(detail = 1, x = 30) {
		const e = Object.assign(new Event('click', { cancelable: true }), { detail, clientX: this.x + x, clientY: 24 });
		// Eigene Eigenschaften an einem Ereignis gibt es nur so.
		this.dispatchEvent(e);
	}
	/** `x`: so weit vom linken Rand. */
	tippen(x = 30) {
		this.runter(-20, x);
		this.hoch(1, x);
	}
}
const weg: (() => void)[] = [];
let platz = 0;
async function knopf(was: Parameters<typeof griff>[1]) {
	const k = new Knopf(200 * platz++);
	const g = griff(k as unknown as HTMLElement, was) as { update: (w: typeof was) => void; destroy: () => void };
	weg.push(g.destroy);
	await Promise.resolve();
	return Object.assign(k, { wird: g.update });
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('window', globalThis.window ?? new EventTarget());
});
afterEach(() => {
	for (const w of weg.splice(0)) w();
	vi.useRealTimers();
});

describe('Ein Knopf, dessen Bedeutung wechselt,', () => {
	it('tut nichts, wenn sie wechselte, während der Finger darauf lag', async () => {
		const k = await knopf('stopp');
		k.runter();
		k.wird({ was: 'zu', ruhe: RUHE_MS });
		k.hoch();
		expect(k.geklickt).toBe(0);
		// Dasselbe, wenn sie hin und wieder zurück wechselte? Dann meinen beide wieder dasselbe.
		k.wird('stopp');
		k.runter();
		k.wird('zu');
		k.wird('stopp');
		k.hoch();
		expect(k.geklickt).toBe(1);
	});
	it('nimmt gleich danach auch keinen neuen Finger an, nach einer guten halben Sekunde wieder', async () => {
		const k = await knopf('stopp');
		k.wird({ was: 'zu', ruhe: RUHE_MS });
		vi.advanceTimersByTime(150);
		k.tippen();
		expect(k.geklickt).toBe(0);
		vi.advanceTimersByTime(RUHE_MS);
		k.tippen();
		expect(k.geklickt).toBe(1);
	});
	it('„Stopp“ geht immer, auch als zweiter Tipp gleich nach „Schließen“', async () => {
		const k = await knopf({ was: 'zu', ruhe: RUHE_MS });
		k.tippen();
		k.wird('stopp');
		vi.advanceTimersByTime(80);
		k.tippen();
		expect(k.geklickt).toBe(2);
	});
	it('beim ersten Zeichnen zählt noch nichts als Wechsel, und wenn er danach dasselbe sagt, auch nicht', async () => {
		const k = await knopf({ was: 'zu', ruhe: RUHE_MS });
		k.tippen();
		k.wird({ was: 'zu', ruhe: RUHE_MS });
		k.tippen();
		expect(k.geklickt).toBe(2);
	});
});

it('Schiebt sich ein anderer Knopf unter den Finger, tut der nichts', async () => {
	const [a, b] = [await knopf('an'), await knopf('an')];
	b.tippen();
	a.runter();
	b.hoch();
	expect([a.geklickt, b.geklickt]).toEqual([0, 1]);
	b.tippen();
	expect(b.geklickt).toBe(2);
});

it('Knapp daneben aufgesetzt zählt: Der Browser findet den Knopf selbst, und „Stopp“ darf nicht am Zielen scheitern', async () => {
	const k = await knopf('stopp');
	for (const daneben of [2, 12, 27]) {
		k.runter(daneben);
		k.hoch();
	}
	expect(k.geklickt).toBe(3);
	k.runter(40);
	k.hoch();
	expect(k.geklickt).toBe(3);
	// Wechselt er dabei seine Bedeutung, gilt auch das nicht.
	k.runter(12);
	k.wird('zu');
	k.hoch();
	expect(k.geklickt).toBe(3);
});

it('Liegt der Finger auf einem Knopf, zählt der daneben nur ganz dicht am Rand', async () => {
	const [a, b] = [await knopf('an'), await knopf('an')];
	const auf = (abstand: number) => Object.defineProperty(b, 'x', { value: a.x + 30 + 30 + abstand });
	auf(20);
	a.runter();
	b.hoch();
	expect(b.geklickt).toBe(0);
	auf(-20);
	a.runter();
	b.hoch();
	expect(b.geklickt).toBe(1);
});

it('Rückt die Liste gerade, nimmt ein vorsichtiger Knopf nichts an. Ein pulsierender Nachbar stört nicht', async () => {
	const k = await knopf({ was: 'zu', ruhe: RUHE_MS });
	k.bewegt = [{ playState: 'running' }];
	k.tippen();
	expect(k.geklickt).toBe(0);
	k.bewegt = [{ animationName: 'puls' }, { transitionProperty: 'opacity' }];
	k.tippen();
	expect(k.geklickt).toBe(1);
});

it('Tastatur und VoiceOver setzen keinen Finger auf, ihr Klick geht durch', async () => {
	const k = await knopf({ was: 'zu', ruhe: RUHE_MS });
	k.wird({ was: 'stopp', ruhe: RUHE_MS });
	k.hoch(0);
	expect(k.geklickt).toBe(1);
});

describe('Wer doppelt tippt, meint einmal.', () => {
	const verweis = { name: 'die nächste Zeile' };
	/** Ein Klick irgendwo auf der Seite. Kommt er dort an? */
	function klick(ziel: object, x: number, y = 24, detail = 1, pointerType = 'touch'): boolean {
		window.dispatchEvent(Object.assign(new Event('pointerdown'), { clientX: x, clientY: y, pointerType }));
		const e = Object.assign(new Event('click', { cancelable: true }), { detail, clientX: x, clientY: y });
		Object.defineProperty(e, 'target', { value: ziel });
		window.dispatchEvent(e);
		return !e.defaultPrevented;
	}
	/** Getippt wird in die Mitte, bei (`k.x` + 30, 24). */
	async function alle_aus() {
		const k = await knopf({ was: 'licht_aus', ruhe: RUHE_MS });
		k.tippen();
		expect(k.geklickt).toBe(1);
		return k;
	}

	it('Geht mit dem ersten Tipp der Knopf oder seine Zeile, öffnet der zweite nicht, was dort zum Vorschein kommt', async () => {
		const k = await alle_aus();
		vi.advanceTimersByTime(450);
		for (const [x, y] of [[30, 24], [44, 12], [10, 40]]) expect(klick(verweis, k.x + x, y), `${x} ${y}`).toBe(false);
		expect([klick(verweis, k.x - 100), klick(verweis, k.x + 30, 70)], 'Woanders hin getippt').toEqual([true, true]);
		vi.advanceTimersByTime(200);
		expect(klick(verweis, k.x + 30), 'Nach einer guten halben Sekunde').toBe(true);
	});
	it('Rückt der Knopf einer anderen Zeile dorthin, tut der auch nichts. Nur „Stopp“ gilt', async () => {
		const k = await alle_aus();
		const [zu, stopp] = [await knopf({ was: 'zu', ruhe: RUHE_MS }), await knopf('stopp')];
		expect([klick(zu, k.x + 30), klick(stopp, k.x + 30)]).toEqual([false, true]);
	});
	it('Zwei Lampen nebeneinander, schnell nacheinander und dicht am Rand: Beide gelten', async () => {
		const [k, lampe] = [await knopf('an'), await knopf('an')];
		k.tippen(56);
		// Sechs Punkte rechts daneben stand sie auch vorher schon. Wo eben noch der Knopf war, nicht.
		expect([klick(lampe, k.x + 66), klick(lampe, k.x + 50)]).toEqual([true, false]);
		// Ein Verweis dort ist womöglich erst nachgerückt.
		expect(klick(verweis, k.x + 66)).toBe(false);
	});
	it('Derselbe Knopf entscheidet selbst', async () => {
		const k = await alle_aus();
		expect(klick(k, k.x + 30)).toBe(true);
	});
	it('VoiceOver und Tastatur meinen, was sie drücken. Mit der Maus zählt nur ein echter Doppelklick', async () => {
		const k = await alle_aus();
		expect(klick(verweis, k.x + 30, 24, 0), 'iPhone, Tastatur').toBe(true);
		expect(klick(verweis, k.x + 30, 24, 1, 'mouse'), 'VoiceOver am Mac').toBe(true);
		expect(klick(verweis, k.x + 30, 24, 2, 'mouse'), 'Doppelklick').toBe(false);
	});
	it('Ein Tipp, den der Knopf gar nicht annahm, sperrt nichts', async () => {
		const k = await knopf('stopp');
		k.wird({ was: 'zu', ruhe: RUHE_MS });
		k.tippen();
		expect([k.geklickt, klick(verweis, k.x + 30)]).toEqual([0, true]);
	});
});

describe('Ein „Stopp“ unter dem Hinweis', () => {
	const stelle = (left: number, top = 0) => ({ getBoundingClientRect: () => ({ left, right: left + 90, top, bottom: top + 44 }) }) as unknown as Element;

	it('wird gefunden, auch dicht daneben, damit ihn nichts verdeckt', async () => {
		const k = await knopf('stopp');
		expect([stopp_bei(stelle(k.x)), stopp_bei(stelle(k.x, 60)), stopp_bei(stelle(k.x + 80))]).toEqual([true, true, true]);
		expect([stopp_bei(stelle(k.x, 200)), stopp_bei(stelle(k.x + 120)), stopp_bei(undefined)]).toEqual([false, false, false]);
	});

	it('zählt nur, solange er „Stopp“ heißt', async () => {
		const k = await knopf('stopp');
		k.wird({ was: 'zu', ruhe: RUHE_MS });
		expect(stopp_bei(stelle(k.x))).toBe(false);
		k.wird('stopp');
		expect(stopp_bei(stelle(k.x))).toBe(true);
	});
});

it('Mit `neu` ruht ein Knopf auch gleich nach dem Erscheinen: Dort stand eben noch ein anderer', async () => {
	const k = await knopf({ was: 'erledigt 2', ruhe: RUHE_MS, neu: true });
	vi.advanceTimersByTime(RUHE_MS - 100);
	k.tippen();
	expect(k.geklickt).toBe(0);
	vi.advanceTimersByTime(200);
	k.tippen();
	expect(k.geklickt).toBe(1);
});

describe('In der Oberfläche', () => {
	const quellen = Object.entries(import.meta.glob<string>('../src/**/*.svelte', { query: '?raw', import: 'default', eager: true })).map(([datei, text]) => [datei.replace('../src/', ''), text]);
	it('hält jeder, der schaltet, fest, was unter dem Finger lag, oder er steht hier mit seinem Grund', () => {
		const GRUND = {
			'lib/components/Eckenblatt.svelte': 'Ein Band für Farben schaltet nichts um.',
			'lib/components/Kameraaus.svelte': 'Der Knopf schaltet nur ein.',
			'lib/components/Raumkameras.svelte': 'Der auch.',
			'lib/components/Schalterzeile.svelte': 'Das macht Schalter.svelte.',
			'routes/tueren/+page.svelte': 'Das macht Schalter.svelte.'
		};
		expect(quellen.filter(([, t]) => /\blive\.(tun|ablauf)\(/.test(t) && !t.includes('use:griff')).map(([datei]) => datei).sort()).toEqual(Object.keys(GRUND));
	});
	it('ruht „Stopp“ nie: weder kurz nach einem Wechsel noch, solange „Schließen“ unterwegs ist', () => {
		for (const [datei, was] of [['lib/components/Handgriffe.svelte', 'k.was'], ['routes/jetzt/+page.svelte', 'm.tun!.was']]) {
			const t = quellen.find(([d]) => d === datei)![1];
			expect(t, datei).toContain(`use:griff={{ was: ${was}, ruhe: ${was} === 'stopp' ? 0 : RUHE_MS }}`);
			// Der Knopf ist blass und nimmt nichts an, solange `ruht` gilt.
			expect(/\bruht = (.*)/.exec(t)?.[1], datei).toMatch(/^\((k: Knopf|m: Meldung)\) => (k|m\.tun!)\.was !== 'stopp' && /);
		}
	});
	it('ruht „Alle aus“, sobald daraus „An“ wird: Sonst machte der zweite Tipp eines Doppeltipps das Licht wieder an', () => {
		const knoepfe = quellen.flatMap(([datei, t]) => (t.match(/<button\b[^]*?<\/button>/g) ?? []).filter((k) => /'Alle aus' : 'An'/.test(k)).map((k) => [datei, k.includes("use:griff={{ was: an ? 'aus' : 'an', ruhe: RUHE_MS }}")]));
		expect(knoepfe).toEqual([['routes/raeume/[id]/+page.svelte', true]]);
	});
	it('ruht beim Abhaken der Pflege, sobald ein anderer Knopf nachrückt: Sonst hakte ein Doppeltipp die nächste Aufgabe ab', () => {
		const t = quellen.find(([d]) => d === 'lib/components/Pflege.svelte')![1];
		expect(t).toContain('use:griff={{ was: `erledigt ${a.id} von ${reihe}`, ruhe: RUHE_MS, neu: true }}');
	});
	it('fragt kein „Wirklich?“ ohne Ruhe: Sonst bestätigte es der zweite Tipp eines Doppeltipps', () => {
		const fragen = quellen.flatMap(([datei, t]) => (t.match(/<button\b[^]*?<\/button>/g) ?? []).filter((k) => k.includes("'Wirklich")).map((k) => [datei, k.includes('use:griff') && k.includes('ruhe: RUHE_MS')]));
		expect(fragen.length).toBeGreaterThan(6);
		expect(fragen.filter(([, ruhig]) => !ruhig)).toEqual([]);
	});
});

describe('Der Hinweis unten', () => {
	const kasten = (left: number, top: number, breite = 200, hoehe = 48) => ({ left, right: left + breite, top, bottom: top + hoehe }) as DOMRect;
	it('rückt über ein „Stopp“, auf dem er läge, und bleibt dort', async () => {
		const k = await knopf('stopp');
		const hier = kasten(k.x - 20, 10);
		// 58 unten, der Knopf beginnt bei 0, dazu 12 Luft.
		expect(ueber_stopp(hier)).toBe(70);
		// Ist er schon dort, ändert sich nichts mehr.
		expect(ueber_stopp(kasten(k.x - 20, -60), 70)).toBe(70);
	});
	it('nicht über andere Knöpfe, und nicht, wenn es daneben liegt', async () => {
		const [k, s] = [await knopf('zu'), await knopf('stopp')];
		expect([ueber_stopp(kasten(k.x - 20, 10, 100)), ueber_stopp(kasten(s.x, 60)), ueber_stopp(kasten(s.x + 70, 10))]).toEqual([0, 0, 0]);
	});
	it('über einen, der frei bleiben soll, solange er das sagt', async () => {
		const k = await knopf({ was: 'aus', frei: true });
		const hier = kasten(k.x - 20, 10);
		expect(ueber_stopp(hier)).toBe(70);
		k.wird({ was: 'nichts', frei: false });
		expect(ueber_stopp(hier)).toBe(0);
	});
	it('auch, wenn der Knopf erst danach „Stopp“ heißt, und über zwei übereinander', async () => {
		const [k, darueber] = [await knopf('mitte'), await knopf('stopp')];
		const hier = kasten(k.x, 10);
		expect(ueber_stopp(hier)).toBe(0);
		k.wird('stopp');
		expect(ueber_stopp(hier)).toBe(70);
		darueber.getBoundingClientRect = () => kasten(k.x, -70, 60, 44);
		expect(ueber_stopp(hier)).toBe(140);
	});
});
