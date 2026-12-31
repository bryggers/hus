/**
 * Fernbedienung für Apple TV: welche Tasten es gibt und wie aus einem
 * Wischen Schritte werden. Rein und getestet.
 *
 * Die Befehle sind die der Integration „Apple TV“ in Home Assistant
 * (`remote.send_command`). Mehr als diese nimmt Hus nicht an.
 */
export type Taste = 'hoch' | 'runter' | 'links' | 'rechts' | 'ok' | 'ok_lang' | 'zurueck' | 'tv' | 'spielen' | 'vor' | 'rueck' | 'lauter' | 'leiser';

export const TASTEN: Record<Taste, { befehl: string; halten?: true }> = {
	hoch: { befehl: 'up' },
	runter: { befehl: 'down' },
	links: { befehl: 'left' },
	rechts: { befehl: 'right' },
	ok: { befehl: 'select' },
	ok_lang: { befehl: 'select', halten: true },
	zurueck: { befehl: 'menu' },
	tv: { befehl: 'home' },
	spielen: { befehl: 'play_pause' },
	vor: { befehl: 'skip_forward' },
	rueck: { befehl: 'skip_backward' },
	lauter: { befehl: 'volume_up' },
	leiser: { befehl: 'volume_down' }
};

/** Nur, was wirklich in der Liste steht, nicht auch `constructor` und Verwandte. */
export const taste_von = (name: string | undefined) => (name !== undefined && Object.hasOwn(TASTEN, name) ? TASTEN[name as Taste] : undefined);

/** So weit wandert der Finger für einen Schritt, in px. */
export const SCHRITT = 54;
/** Der erste Schritt kommt früher, sonst fühlt es sich träge an. */
export const ERSTER = 24;

/** Wie ein Wischen bisher lief: wo zuletzt gezählt wurde und ob schon ein Schritt kam. */
export type Wisch = { x: number; y: number; begonnen: boolean };

/** Ein Wischen gibt je Strecke einen Schritt, immer in der stärkeren Richtung. */
export function wischen(w: Wisch, x: number, y: number): { w: Wisch; schritte: Taste[] } {
	const schritte: Taste[] = [];
	let n = { ...w };
	for (;;) {
		const [dx, dy] = [x - n.x, y - n.y];
		const quer = Math.abs(dx) >= Math.abs(dy);
		const weg = quer ? dx : dy;
		const grenze = n.begonnen ? SCHRITT : ERSTER;
		if (Math.abs(weg) < grenze || schritte.length >= 6) return { w: n, schritte };
		schritte.push(quer ? (dx > 0 ? 'rechts' : 'links') : dy > 0 ? 'runter' : 'hoch');
		const ein = Math.sign(weg) * grenze;
		// Die andere Achse beginnt neu, sonst kippt ein schräges Wischen am Ende um.
		n = quer ? { x: n.x + ein, y, begonnen: true } : { x, y: n.y + ein, begonnen: true };
	}
}

/** So viele Tasten warten höchstens, und keine länger. Nach einem Hänger ginge sonst auf einmal los, was niemand mehr will. */
const WARTEND = 8;
const WARTEN_MS = 6000;

/**
 * Was an den Fernseher geht, eins nach dem anderen: Überholte eine Taste die andere, stünde der Fokus woanders. Aus
 * demselben Grund gehören sie zusammen: Fällt eine aus, gelten die wartenden danach auch nicht mehr. Sonst wählte „OK“
 * etwas, das nie gemeint war.
 */
export class Reihe {
	#kette: Promise<unknown> = Promise.resolve();
	#wartend = 0;
	/** Schon einmal übergelaufen und noch nicht wieder leer. Bis dahin kommt nichts dazu, sonst fehlte mittendrin etwas. */
	#voll = false;
	/** Die wievielte zuletzt dazukam, und bis zu welcher gestrichen ist. */
	#letzte = 0;
	#gestrichen = 0;

	/** `sagen`: Tasten sind verfallen. Scheitert eine beim Senden, hat das schon jemand gesagt. */
	constructor(private readonly sagen: () => void) {}

	/** `false`: Es warten schon genug. */
	taste(tun: () => Promise<boolean>): boolean {
		if (this.#voll || this.#wartend >= WARTEND) {
			this.#voll = true;
			return false;
		}
		this.#wartend++;
		const [nr, seit] = [++this.#letzte, Date.now()];
		this.#kette = this.#kette
			.then(async () => {
				if (nr <= this.#gestrichen) return;
				const zu_alt = Date.now() - seit >= WARTEN_MS;
				if (!zu_alt && (await tun())) return;
				this.#gestrichen = this.#letzte;
				if (zu_alt) this.sagen();
			})
			.finally(() => --this.#wartend || (this.#voll = false));
		return true;
	}
	/** Was noch wartet, will niemand mehr. */
	streichen() {
		this.#gestrichen = this.#letzte;
	}
	/** Der ganze Text aus dem Feld. Er gilt auch später noch. */
	text(tun: () => Promise<unknown>) {
		this.#kette = this.#kette.then(tun);
	}
}

/** Tasten am Mac und am iPad mit Tastatur. */
export const TASTATUR: Record<string, Taste> = {
	ArrowUp: 'hoch',
	ArrowDown: 'runter',
	ArrowLeft: 'links',
	ArrowRight: 'rechts',
	Enter: 'ok',
	Escape: 'zurueck',
	Backspace: 'zurueck',
	' ': 'spielen'
};
