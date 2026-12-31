/**
 * Woher kam man? Der Zurück-Knopf einer Seite geht per `history.back()`
 * zurück, wenn die Seite davor genau sein Ziel ist – dann bleibt die
 * Liste an ihrer Stelle stehen und es schiebt wie in iOS. Sonst (direkt
 * aus einer Mitteilung geöffnet) ist er ein gewöhnlicher Verweis.
 *
 * Gemerkt wird der ganze Stapel. Früher war es nur die zuletzt besuchte Seite: Wer
 * aus einem Raum in die Einstellungen ging, dort etwas öffnete und zurückkam, stand
 * danach auf „Jetzt“ ganz oben statt wieder in seinem Raum.
 */
import { ohne_basis } from './pfad';

export const verlauf = $state<{ davor: string | null }>({ davor: null });

let stapel: string[] = [];
let stelle = -1;

/** Nach jedem Seitenwechsel. `delta`: wie weit es im Verlauf ging, bei Zurück negativ. */
export function merken(nach: URL, art: string, delta = 0) {
	const hier = ohne_basis(nach.pathname) + nach.search;
	if (art === 'popstate') {
		// Leuchten legen eigene Einträge an, die hier nicht zählen: Es gilt die nächstgelegene Stelle mit dieser Seite.
		const soll = Math.max(0, stelle + delta);
		const gleiche = stapel.flatMap((s, i) => (s === hier ? [i] : [])).sort((a, b) => Math.abs(a - soll) - Math.abs(b - soll));
		stelle = gleiche[0] ?? soll;
		stapel[stelle] = hier;
	} else {
		stapel = art === 'enter' ? [hier] : [...stapel.slice(0, stelle + 1), hier];
		stelle = stapel.length - 1;
	}
	verlauf.davor = stapel[stelle - 1] ?? null;
}
