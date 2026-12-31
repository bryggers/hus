/**
 * Malt das Licht auf den Boden (components/Blatt.svelte). Ändert es sich, wird es weich heller
 * oder dunkler, vom Stand am Bildschirm aus. Es läuft seinem Ziel nach: Wer eine Leuchte zieht,
 * hat ihren Schein dicht hinter dem Finger. Nur im Browser.
 */
import { E_VOLL, STUFEN, tabelle, type Thema } from './lichtfarben';
import type { Schein } from './schein';

/** Nach dieser Zeit fehlt noch gut ein Drittel, nach der vierfachen nichts mehr, was man sähe. */
const TRAEGE_MS = 90;
/** Näher am Ziel ist es angekommen. */
const DA = 0.003;
const TABELLEN: Partial<Record<Thema, Uint8ClampedArray>> = {};

export class Leinwand {
	#bild: ImageData | null = null;
	/** Was gerade zu sehen ist, und wohin es geht. */
	#jetzt = new Float32Array();
	#ziel: Float32Array = new Float32Array();
	#rauschen = new Float32Array();
	#farben: Uint8ClampedArray = new Uint8ClampedArray();
	#stift: CanvasRenderingContext2D | null = null;
	#takt = 0;
	#zuletzt = 0;

	/** `null`: kein Licht. */
	zeigen(el: HTMLCanvasElement, s: Schein | null, thema: Thema, sofort: boolean) {
		const g = (this.#stift = el.getContext('2d'));
		if (!g) return;
		if (!s) {
			this.beenden();
			this.#bild = null;
			return g.clearRect(0, 0, el.width, el.height);
		}
		const { b, h } = s.r;
		if (el.width !== b || el.height !== h || !this.#bild) {
			[el.width, el.height] = [b, h];
			this.#bild = g.createImageData(b, h);
			this.#jetzt = new Float32Array(b * h);
			// Sonst wären in dunklen Verläufen Stufen zu sehen. Einmal gewürfelt, damit es beim Dimmen nicht flimmert.
			this.#rauschen = Float32Array.from({ length: b * h }, () => Math.random());
		}
		this.#farben = TABELLEN[thema] ??= tabelle(thema);
		this.#ziel = s.e;
		if (sofort) {
			this.beenden();
			this.#jetzt.set(s.e);
			return this.#malen();
		}
		if (this.#takt) return;
		this.#zuletzt = performance.now();
		this.#takt = requestAnimationFrame(this.#schritt);
	}

	#schritt = (zeit: number) => {
		// Lag die App im Hintergrund, geht es da weiter, wo es stand.
		const vergangen = Math.min(60, Math.max(4, zeit - this.#zuletzt));
		this.#zuletzt = zeit;
		const q = 1 - Math.exp(-vergangen / TRAEGE_MS);
		const [von, nach] = [this.#jetzt, this.#ziel];
		let unterwegs = false;
		for (let i = 0; i < nach.length; i++) {
			const weg = nach[i] - von[i];
			if (weg < DA && weg > -DA) von[i] = nach[i];
			else {
				von[i] += weg * q;
				unterwegs = true;
			}
		}
		this.#malen();
		this.#takt = unterwegs ? requestAnimationFrame(this.#schritt) : 0;
	};

	#malen() {
		const [d, e, farben, rauschen] = [this.#bild!.data, this.#jetzt, this.#farben, this.#rauschen];
		const je = (STUFEN - 1) / E_VOLL;
		for (let i = 0; i < e.length; i++) {
			const n = e[i] > 0 ? Math.min(STUFEN - 1, (e[i] * je + rauschen[i]) | 0) * 4 : 0;
			d[i * 4] = farben[n];
			d[i * 4 + 1] = farben[n + 1];
			d[i * 4 + 2] = farben[n + 2];
			d[i * 4 + 3] = farben[n + 3];
		}
		this.#stift!.putImageData(this.#bild!, 0, 0);
	}

	beenden() {
		cancelAnimationFrame(this.#takt);
		this.#takt = 0;
	}
}
