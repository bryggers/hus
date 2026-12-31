/**
 * Was jemand aus der Auswahl der Apps macht, bis es gesichert ist (components/AppBlatt.svelte).
 *
 * Zweierlei darf nie still geschehen: dass verschwindet, was hier jemand getippt hat, und dass „Sichern“ ersetzt, was inzwischen jemand
 * anders gesichert hat. Ob etwas dazwischenkam, sagt der Stand: Er steigt mit jeder Änderung um genau eins. Der Inhalt sagt es nicht, denn was
 * jemand ändert und wieder zurücknimmt, sieht danach aus wie davor. Der Test würfelt zwei Fenster an einem Server, zu denen alles verspätet kommt.
 */
import type { Ergebnis } from './aktion';
import { bereinigt, gleich, zum_aendern, type Apps, type Appwahl } from './apps';

/** Womit der Server merkt, ob jemand schneller war: der Stand, von dem die Seite weiß, und was sie danach geschickt hat, ohne dass eine Antwort kam. */
export type Vorher = { stand: number; auch: Appwahl[] };
/** `genommen`: Es ist gespeichert. Sonst war jemand schneller. `wahl` und `stand` sagen so oder so, was dort jetzt gilt. */
export type Antwort = Ergebnis<{ genommen: boolean } & Pick<Apps, 'wahl' | 'stand'>>;

/** Das steht nach dem ersten „Sichern“ da, wenn jemand anders schneller war. Erst das zweite ersetzt es. */
export const SCHNELLER = 'Inzwischen hat jemand die Apps geändert. „Sichern“ ersetzt das durch diese hier.';

export class Appentwurf {
	#apps: () => Apps;
	/** `null`: Hier hat noch niemand etwas geändert. Dann steht da, was gespeichert ist, auch wenn es gerade jemand anders ändert. */
	#entwurf = $state.raw<Appwahl | null>(null);
	/** Der Stand, von dem die Person weiß: als sie anfing, nach ihrem letzten Sichern, oder als sie las, dass jemand schneller war. */
	#basis = $state.raw(0);
	/** Gerade unterwegs zum Server. */
	#unterwegs = $state.raw<Appwahl | null>(null);
	/** Seit `#basis` geschickt, aber es kam keine Antwort: Vielleicht ist es gespeichert. */
	#unklar = $state.raw<Appwahl[]>([]);
	/** Der wievielte Entwurf es ist: Eine späte Antwort gehört vielleicht zu einem davor. */
	#nr = 0;

	/** `apps`: was die Seite zuletzt vom Server weiß, über die Leitung oder aus einer Antwort. */
	constructor(apps: () => Apps) {
		this.#apps = apps;
	}

	/** Lernt Hus unterwegs die Kennung einer App, meint ihr Name trotzdem sie. */
	#mit_kennungen(w: Appwahl): Appwahl {
		return bereinigt(w, this.#apps().bekannt);
	}
	#ist_gespeichert(w: Appwahl): boolean {
		return gleich(this.#mit_kennungen(w), this.gespeichert);
	}
	/** Wie oft sich die Auswahl geändert hat, seit die Person davon weiß. */
	#seither = $derived.by((): number => this.#apps().stand - this.#basis);
	/** Öfter kann es von hier nicht gewesen sein. */
	#vielleicht_von_hier = $derived.by((): boolean => this.#seither <= this.#unklar.length);
	/** Das klärt erst die nächste Antwort. Oder die Leitung: wenn es nur eins war und sie genau das nennt, oder wenn schon mehr geschah, als von hier kam. */
	#ungewiss = $derived.by((): boolean => {
		const eins = this.#unklar.length === 1 && this.#seither === 1 && this.#ist_gespeichert(this.#unklar[0]);
		return this.#unklar.length > 0 && this.#vielleicht_von_hier && !eins;
	});

	get sendet(): boolean {
		return this.#unterwegs !== null;
	}
	gespeichert = $derived.by((): Appwahl => zum_aendern(this.#apps()));
	wahl = $derived.by((): Appwahl => (this.#entwurf ? this.#mit_kennungen(this.#entwurf) : this.gespeichert));
	/** Hier steht etwas, das weder gespeichert noch unterwegs ist. Weiß niemand, was gespeichert ist, gilt das auch für das, was davor dastand. */
	geaendert = $derived.by((): boolean => {
		if (!this.#entwurf) return false;
		return this.#unterwegs ? !gleich(this.wahl, this.#mit_kennungen(this.#unterwegs)) : this.#ungewiss || !gleich(this.wahl, this.gespeichert);
	});
	/** Jemand anders hat inzwischen gesichert, und wer hier etwas geändert hat, weiß es noch nicht. */
	ueberholt = $derived.by((): boolean => !this.sendet && this.geaendert && this.#seither > 0 && !(this.#vielleicht_von_hier && this.#unklar.some((w) => this.#ist_gespeichert(w))));

	/** Die Person weiß jetzt davon. */
	#weiss(stand: number) {
		this.#basis = stand;
		this.#unklar = [];
	}

	/** Von vorn. */
	verwerfen() {
		this.#nr++;
		this.#entwurf = null;
		this.#unklar = [];
	}

	stellen(neu: Appwahl) {
		if (!this.#entwurf) this.#weiss(this.#apps().stand);
		// Steht wieder alles wie gespeichert, ist es kein Entwurf mehr. Es sei denn, gleich oder vielleicht schon ist etwas anderes gespeichert.
		this.#entwurf = this.sendet || this.#ungewiss || !gleich(neu, this.gespeichert) ? neu : null;
	}

	/**
	 * Was `senden` als Antwort bekommt, soll es gleich der Seite sagen. War jemand anders schneller, ist `fehler` `SCHNELLER`, und es geht nichts hinaus.
	 * `fertig`: Gesichert ist, was hier steht. Sonst hat inzwischen jemand weitergemacht.
	 */
	async sichern(senden: (wahl: Appwahl, vorher: Vorher) => Promise<Antwort>): Promise<{ fehler: string | null; fertig: boolean }> {
		if (this.ueberholt) {
			this.#weiss(this.#apps().stand);
			return { fehler: SCHNELLER, fertig: false };
		}
		const [gesendet, nr] = [this.wahl, this.#nr];
		this.#unterwegs = gesendet;
		const a = await senden(gesendet, { stand: this.#apps().stand, auch: this.#unklar });
		this.#unterwegs = null;
		const fehler = a.ok ? (a.daten.genommen ? null : SCHNELLER) : a.fehler;
		if (this.#nr !== nr) return { fehler, fertig: false };
		if (a.ok) this.#weiss(a.daten.stand);
		else if (a.unklar) this.#unklar = [...this.#unklar, gesendet];
		const fertig = fehler === null && gleich(this.wahl, this.#mit_kennungen(gesendet));
		if (fertig) this.#entwurf = null;
		return { fehler, fertig };
	}
}
