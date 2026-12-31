/**
 * Wie spät es beim Server ist. Danach richtet sich, bis wann ein Auftrag gilt (lib/reihenfolge.ts) und ob das, was auf
 * der Leitung ankommt, von eben ist oder unterwegs hing. Gerechnet wird mit der Uhr, die seit dem Laden der Seite läuft
 * (`performance.now()`), nicht mit der des Geräts: Die geht vielleicht falsch oder springt.
 *
 * Eine Zeitangabe des Servers ist beim Ankommen schon etwas alt. Die mit dem kleinsten Rückstand kommt der Wahrheit am
 * nächsten, und vor geht die Schätzung nie. Ein Tipp gilt damit höchstens etwas kürzer, nicht länger.
 *
 * Schläft das iPhone, steht diese Uhr. Nach dem Aufwachen weiß die Seite deshalb nicht, wie spät es ist, bis der Server
 * es wieder sagt (`vergessen`), und gleich nach dem Laden auch nicht: Wie lang die Seite selbst unterwegs war, verrät nichts.
 */

/** In der Antwort auf `/gesundheit`: wie spät es beim Server ist. */
export const ZEIT_KOPF = 'x-hus-zeit';

/** Kam die Antwort später, sagt sie nicht, wie spät es ist: Sie kann ganz am Ende losgegangen sein oder ganz am Anfang. */
export const GENAU_MS = 3000;
/**
 * Um so viel gibt die Schätzung nach, Millisekunden je Sekunde. Die App bleibt tagelang offen: Uhren laufen auseinander, und
 * ein Server in einer VM steht beim Sichern einen Augenblick still.
 */
const NACHGEBEN = 1;

export class Serveruhr {
	/** So viel ist es beim Server später als hier, mindestens. */
	#vor: number | null = null;
	#zuletzt = 0;
	/** Gab es seit dem Laden oder Aufwachen eine Angabe, auf die Verlass ist? */
	#genau = false;
	/** Dasselbe für eine Uhr zum Ansehen: die letzte Angabe, auch wenn sie ein paar Sekunden alt war. */
	#etwa: number | null = null;
	#wartend = new Set<() => void>();

	/** Der Server sagt, wie spät es ist. `gefragt`: wann die Seite das wissen wollte. Auf der Leitung ist das der Augenblick, in dem sie verlangt wurde. */
	ansage(server: number, gefragt = -Infinity, hier = performance.now()) {
		// Eine ältere Fassung schickt an dieser Stelle nur eine 1.
		if (!(server > 1e12)) return;
		const bisher = this.#vor === null ? -Infinity : this.#vor - ((hier - this.#zuletzt) / 1000) * NACHGEBEN;
		// Vor der Frage ging sie nicht los. Käme es nach der Schätzung so heraus, stimmt die nicht mehr, etwa weil der Server mit einer anderen Uhrzeit neu startete.
		this.#vor = bisher > server - gefragt ? server - hier : Math.max(server - hier, bisher);
		this.#zuletzt = hier;
		this.#etwa = this.#vor;
		if (hier - gefragt > GENAU_MS) return;
		this.#genau = true;
		for (const f of [...this.#wartend]) f();
	}

	/** Das Gerät schlief. */
	vergessen() {
		this.#vor = null;
		this.#genau = false;
	}

	/** Wie spät es dort zu einem Augenblick hier war. `null`: Das weiß die Seite gerade nicht. */
	jetzt = (hier = performance.now()): number | null => (this.#genau ? hier + this.#vor! : null);

	/** Bis zur ersten Ansage: `server` ist die Zeit, zu der er diese Seite baute, also nachdem der Browser sie verlangt hatte. Aus dem Verlauf geholt, ist sie womöglich von gestern. */
	aus_der_seite(server: number) {
		const n = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
		if (n?.requestStart && n.type !== 'back_forward') this.#etwa ??= server - n.requestStart;
	}

	/** Für eine Uhr zum Ansehen. Sie geht nie vor und höchstens um die Zeit nach, die eine Ansage unterwegs war. Danach darf sich nichts richten, was fährt. */
	ungefaehr = (hier = performance.now()): number | null => (this.#etwa === null ? null : hier + this.#etwa);

	/** Wartet höchstens so lange, bis sie es weiß. */
	bekannt(ms: number): Promise<boolean> {
		if (this.#genau) return Promise.resolve(true);
		return new Promise((sagen) => {
			const fertig = () => {
				clearTimeout(uhr);
				this.#wartend.delete(fertig);
				sagen(this.#genau);
			};
			const uhr = setTimeout(fertig, ms);
			this.#wartend.add(fertig);
		});
	}
}
