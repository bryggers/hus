/**
 * Was ein Finger auf einem Band tut (components/Farbband.svelte): Ein Tipp stellt dorthin, beim Ziehen folgt der Griff, und alle `takt`
 * Millisekunden geht etwas hinaus. `Infinity`: erst, wo er loslässt. Wann es ein Zug ist, entscheidet lib/zug.ts. Rein und getestet.
 */
import type { Zugregeln } from './zug';

type Was = {
	takt: number;
	/** Wo der Finger ist, 0 (links) bis 1. */
	hier: () => number;
	/** Der Griff folgt. `null`: Es zieht niemand mehr. */
	zeigen: (lage: number | null) => void;
	stellen: (lage: number) => void;
	/** Der Finger zieht jetzt, und: Mitten darin abgebrochen, es soll wieder sein wie davor. */
	beginnen?: () => void;
	abbrechen?: () => void;
};

export function am_band({ takt, hier, zeigen, stellen, beginnen, abbrechen }: Was) {
	let [gesendet, geschickt, zieht] = [0, false, false];
	return {
		greift() {
			// Der erste Wert geht erst nach einem Augenblick oder beim Loslassen hinaus.
			[gesendet, geschickt] = [Date.now(), false];
			beginnen?.();
		},
		bewegt() {
			zieht = true;
			const lage = hier();
			zeigen(lage);
			if (Date.now() - gesendet <= takt) return;
			[gesendet, geschickt] = [Date.now(), true];
			stellen(lage);
		},
		los() {
			zieht = false;
			zeigen(null);
			stellen(hier());
		},
		nichts(getippt: boolean) {
			const war = zieht;
			zieht = false;
			zeigen(null);
			if (getippt) stellen(hier());
			else if (war && geschickt) abbrechen?.();
		}
	} satisfies Partial<Zugregeln>;
}
