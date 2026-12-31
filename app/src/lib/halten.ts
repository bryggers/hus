/**
 * Erst kurz halten, dann ziehen, wie in Apples Home-App: für Regler, über die man auch scrollt.
 * Ruht der Finger, greift der Regler. Zieht jemand gleich los, scrollt die Seite, und er rührt
 * sich nicht. Die Maus hat ihn sofort, mit ihr scrollt niemand durch Ziehen. Getestet
 * (tests/halten.test.ts).
 */

/** So lange ruht der Finger. Kürzer griffe der Regler beim Scrollen mit, länger wirkt er träge. */
export const HALTEN_MS = 200;
/** So weit darf er dabei wandern, ganz still hält ihn niemand. Safari scrollt ab etwa zehn. */
export const RUHIG_PX = 8;
/** Rollte die Seite eben noch, hält der Finger sie an und meint nicht, was darunter liegt. */
const ROLLT_MS = 150;

type Zeiger = Pick<PointerEvent, 'pointerType' | 'clientX' | 'clientY'>;

export class Halten {
	#uhr: ReturnType<typeof setTimeout> | undefined;
	/** Wo er aufsetzte. Greift der Regler, zählt es ab dort, wo der Finger dann ist, sonst verstellte ihn schon das Zittern davor. */
	#von: Zeiger | null = null;
	#jetzt: Zeiger | null = null;
	#fest = false;
	#gerollt = 0;

	/** `greift`: Ab jetzt gehört der Finger dem Regler. Bei der Maus kommt das nicht. `abbruch`: Ein zweiter Finger ist da, es gilt nichts mehr. */
	constructor(readonly ruf: { greift: () => void; abbruch: () => void }) {}

	/** Rollte die Seite eben noch? */
	rollt = () => Date.now() - this.#gerollt < ROLLT_MS;

	/** Hört auf die ganze Seite: ob sie rollt, und ob irgendwo ein zweiter Finger aufsetzt. Gibt das Aufräumen zurück. */
	mithoeren(seite: EventTarget): () => void {
		const rollt = () => {
			this.#gerollt = Date.now();
			if (!this.#fest) this.los();
		};
		const zweiter = (e: Event) => {
			if ((e as PointerEvent).isPrimary) return;
			this.los();
			this.ruf.abbruch();
		};
		seite.addEventListener('scroll', rollt, { passive: true });
		seite.addEventListener('pointerdown', zweiter, true);
		return () => {
			this.los();
			seite.removeEventListener('scroll', rollt);
			seite.removeEventListener('pointerdown', zweiter, true);
		};
	}

	/** Finger, Stift oder Maus setzt auf. */
	runter(e: Zeiger) {
		this.los();
		this.#fest = e.pointerType === 'mouse';
		if (!this.#fest && this.rollt()) return;
		this.#von = this.#jetzt = e;
		if (this.#fest) return;
		this.#uhr = setTimeout(() => {
			this.#von = this.#jetzt;
			this.#fest = true;
			this.ruf.greift();
		}, HALTEN_MS);
	}

	/** Wie weit der Regler nach unten oder rechts gezogen ist, `null`, solange die Bewegung nicht ihm gilt. Wer sich vor dem Greifen rührt, scrollt, und dabei bleibt es, bis er neu aufsetzt. */
	bewegt(e: Zeiger, richtung: 'senkrecht' | 'waagerecht' = 'senkrecht'): number | null {
		if (!this.#von) return null;
		this.#jetzt = e;
		const [x, y] = [e.clientX - this.#von.clientX, e.clientY - this.#von.clientY];
		if (this.#fest) return richtung === 'waagerecht' ? x : y;
		if (Math.hypot(x, y) > RUHIG_PX) this.los();
		return null;
	}

	/** Losgelassen oder abgebrochen. */
	los() {
		clearTimeout(this.#uhr);
		this.#von = this.#jetzt = null;
		this.#fest = false;
	}
}
