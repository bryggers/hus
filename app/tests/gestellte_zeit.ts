/**
 * Eine Uhr, die steht, solange noch jemand etwas zu tun hat, und dann gleich zum nächsten Wecker springt. Am Spielhaus fährt ein
 * Rollladen Sekunden, und Hus liest erst nach dreien neu ein. Mit der Uhr des Rechners wartet ein Test darauf wirklich, und kommt
 * der Rechner nicht hinterher, geht alles durcheinander. Hier dauert es so lange, wie das Rechnen braucht, und verläuft jedes Mal
 * gleich, egal wie viel nebenher läuft.
 *
 * Dafür hängt Hus nicht über TCP am Spielhaus, sondern im selben Prozess: Was über das Netz käme, wäre unterwegs, ohne dass es
 * jemand sieht. Ein weiterer echter Server im Test, der sich mit der Antwort Zeit lässt, verträgt sich damit nicht.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { EventEmitter } from 'node:events';
import type { WebSocket as Ende } from 'ws';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { offene_haeuser } from '../werkzeuge/spielhaus';

/**
 * So spät ist es zu Beginn, egal wann jemand die Tests laufen lässt. Mit `UHR=2027-03-28T01:55+01:00` ein anderer Augenblick (docs/tests.md).
 * Was schon beim Laden der Testdatei eine Uhrzeit braucht, rechnet hiermit: Da läuft noch die des Rechners.
 */
export const ANFANG = Date.parse(process.env.UHR ?? '2027-01-12T14:00:00+01:00');

let nebenher = 0;
/** Was wirklich Zeit braucht, ohne dass es hier jemand sieht, etwa ein Modul zu laden. So lange steht die Uhr. */
export const echte_arbeit = <T>(p: Promise<T>): Promise<T> => (nebenher++, p.finally(() => nebenher--));

let gestellt = false;
/** Bis eine Anfrage beim Server ist, vergeht immer etwas. Sonst wäre hier nicht zu sehen, welche von zweien die spätere war. */
export const unterwegs = async () => void (gestellt && (await new Promise((f) => setTimeout(f, 2))));

/** Alles, was ohne Wecker weiterkommt, ist erledigt. Was fertig wird, stößt oft das Nächste an, deshalb ein paar Runden. */
async function erledigt() {
	for (let still = 0; still < 4; still = nebenher ? 0 : still + 1) await new Promise<void>((f) => setImmediate(f));
}

/** Eine Leitung im selben Prozess. Was abgeschickt ist, kommt nach `verzug` an, immer in dieser Reihenfolge, und reißt sie, gar nicht mehr. */
const draht = (verzug: () => number) =>
	class Draht {
		static readonly OPEN = 1;
		readyState = 0;
		onopen: (() => void) | null = null;
		onmessage: ((e: { data: string }) => void) | null = null;
		onclose: (() => void) | null = null;
		onerror: (() => void) | null = null;
		/** Das Ende im Spielhaus. */
		readonly #drueben = Object.assign(new EventEmitter(), {
			send: (d: string) => void (this.#her = this.#nach(this.#her).then(() => this.readyState === 1 && this.onmessage?.({ data: d }))),
			// Vorher kommt an, was er davor schickte, etwa warum er zumacht.
			close: () => void (this.#her = this.#nach(this.#her).then(() => this.close())),
			terminate: () => this.close(),
			// Eingefroren: Drüben liest niemand mehr.
			_socket: { pause: () => void (this.#gestaut = new Promise(() => undefined)) }
		});
		#hin: Promise<unknown> = Promise.resolve();
		#her: Promise<unknown> = Promise.resolve();
		#gestaut: Promise<void> | undefined;

		constructor(url: string) {
			const haus = offene_haeuser.get(new URL(url).port);
			void this.#nach(this.#her).then(() => {
				if (this.readyState !== 0) return;
				if (!haus || haus.weist_ab?.()) return this.close();
				this.readyState = 1;
				this.onopen?.();
				haus.annehmen(this.#drueben as unknown as Ende);
			});
		}
		async #nach(davor: Promise<unknown>) {
			const ms = verzug();
			const da = new Promise<void>((f) => (ms ? setTimeout(f, ms) : setImmediate(f)));
			await davor;
			await da;
		}
		send(d: string) {
			if (this.readyState === 1) this.#hin = this.#nach(this.#hin).then(() => this.#gestaut).then(() => this.readyState === 1 && this.#drueben.emit('message', d));
		}
		close() {
			if (this.readyState === 3) return;
			const stand = this.readyState;
			this.readyState = 3;
			setImmediate(() => {
				if (stand === 1) this.#drueben.emit('close');
				else this.onerror?.();
				this.onclose?.();
			});
		}
	};

/** Auch Bilder und alles andere über HTTP kommt vom Spielhaus ohne Umweg. Zu jedem anderen Server geht es wirklich hinaus. */
const abholen = (sonst: typeof fetch) => async (wohin: string | URL | Request, o: RequestInit = {}) => {
	const { port, pathname, search } = new URL(wohin instanceof Request ? wohin.url : wohin);
	const beantworten = offene_haeuser.get(port)?.beantworten;
	if (!beantworten) return sonst(wohin, o);
	o.signal?.throwIfAborted();
	return new Promise<Response>((da, nein) => {
		o.signal?.addEventListener('abort', () => nein(o.signal!.reason));
		let kopf: ResponseInit = {};
		const antwort = { writeHead: (status: number, headers?: HeadersInit) => ((kopf = { status, headers }), antwort), end: (inhalt?: BodyInit) => da(new Response(inhalt, kopf)) };
		setImmediate(() => beantworten({ url: pathname + search, headers: Object.fromEntries(new Headers(o.headers)) } as never, antwort as never));
	});
};

/** Oben in der Testdatei aufrufen, vor dem eigenen `beforeAll`. `verzug`: wie lange eine Meldung zwischen Hus und Home Assistant unterwegs ist. */
export function gestellte_zeit(verzug: () => number = () => 0) {
	const zurueck: (() => void)[] = [];
	beforeAll(() => {
		vi.useFakeTimers({ now: ANFANG, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
		vi.stubGlobal('WebSocket', draht(verzug));
		vi.stubGlobal('fetch', abholen(globalThis.fetch));
		// Was ein Wecker aufruft, gehört zu dem, der ihn stellte. Das weiß die nachgebaute Uhr nicht.
		for (const was of ['setTimeout', 'setInterval'] as const) {
			const stellen = globalThis[was] as (f: () => void, ...x: unknown[]) => unknown;
			globalThis[was] = ((f: () => void, ...x: unknown[]) => stellen(AsyncLocalStorage.bind(f), ...x)) as never;
		}
		const ersetzen = <T extends object>(wo: T, was: keyof T, durch: unknown) => {
			const vorher = wo[was];
			zurueck.push(() => (wo[was] = vorher));
			wo[was] = durch as T[keyof T];
		};
		ersetzen(AbortSignal, 'timeout', (ms: number) => {
			const halt = new AbortController();
			setTimeout(() => halt.abort(new DOMException('Die Zeit ist um.', 'TimeoutError')), ms);
			return halt.signal;
		});
		// Das rechnet Node in einem eigenen Thread.
		for (const was of ['digest', 'importKey', 'verify'] as const) {
			const echt = SubtleCrypto.prototype[was] as (...x: unknown[]) => Promise<unknown>;
			ersetzen(SubtleCrypto.prototype, was, function (this: SubtleCrypto, ...x: unknown[]) { return echte_arbeit(echt.apply(this, x)); });
		}
		gestellt = true;
		const unsere = globalThis.Date;
		/** Daran scheitert der Test, wie sonst auch. Die Uhr läuft weiter, sonst hinge er. */
		const werfen = (e: unknown) => void setImmediate(() => { throw e; });
		void (async () => {
			for (; gestellt; await erledigt()) {
				if (globalThis.Date !== unsere) {
					gestellt = false;
					return werfen(new Error('Hier läuft schon die gestellte Uhr (tests/gestellte_zeit.ts), und der Test hat eine andere gestellt. Einen anderen Tag gibt es mit vi.setSystemTime(), ohne vi.useFakeTimers() und vi.useRealTimers().'));
				}
				try {
					vi.advanceTimersToNextTimer();
				} catch (e) {
					werfen(e);
				}
			}
		})();
	});
	afterAll(async () => {
		gestellt = false;
		await erledigt();
		zurueck.forEach((f) => f());
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});
}

/** In diesem `describe` beginnt jeder Test um diese Zeit. Danach ist es wieder so spät wie davor. */
export function um(zeit: string) {
	let davor = 0;
	beforeEach(() => {
		davor = Date.now();
		vi.setSystemTime(new Date(zeit));
	});
	afterEach(() => void vi.setSystemTime(davor));
}
