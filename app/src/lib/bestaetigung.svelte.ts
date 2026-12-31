/**
 * „Bist du es?“ für alle, die hier kein Face ID eingerichtet haben: mit dem
 * Passwort, oder noch einmal beim Anbieter. Das Blatt dazu steht einmal im
 * Rahmen (components/Rueckfrage.svelte), gerufen wird es aus lib/aktion.ts.
 */
type Offen = {
	/** Welche Frage das ist. */
	nummer: number;
	/** Für welche Änderung sie gilt, in der Reihenfolge, in der jemand sie wollte (lib/aktion.ts). */
	vorgang: number;
	/** Name des Anbieters, wenn es nur über ihn geht, sonst `null`: Passwort. */
	anbieter: string | null;
	fehler: string | null;
	prueft: boolean;
	antworten: (passwort: string | null) => void;
};

export const frage = $state<{ offen: Offen | null }>({ offen: null });
let nummer = 0;

/**
 * Wartet auf die Eingabe. `null`: abgebrochen. Über den Anbieter kommt keine Antwort, da lädt die Seite neu.
 * Abbrechen geht auch noch, während Hus prüft: Dann ist sie nicht mehr `noch_offen`, und niemand fragt noch einmal.
 */
export function fragen(w: Pick<Offen, 'anbieter' | 'fehler' | 'vorgang'>) {
	// Hus fragt schon für eine Änderung danach, und erst jetzt kam die Antwort auf die davor: Die gilt als abgebrochen. Sonst bestätigte die Person mit ihrem Passwort etwas anderes, als sie gerade vor sich hat.
	if (frage.offen && frage.offen.vorgang > w.vorgang) return { antwort: Promise.resolve(null), noch_offen: () => false, fertig: () => undefined };
	const diese = ++nummer;
	const noch_offen = () => frage.offen?.nummer === diese;
	const antwort = new Promise<string | null>((gesagt) => {
		// Zwei Änderungen auf einmal: Die ältere gilt als abgebrochen. Sonst wartete sie für immer, und ihr Schalter stünde auf „an“.
		frage.offen?.antworten(null);
		frage.offen = {
			...w,
			nummer: diese,
			prueft: false,
			antworten: (passwort) => {
				if (passwort === null) frage.offen = null;
				else if (frage.offen) frage.offen.prueft = true;
				gesagt(passwort);
			}
		};
	});
	return {
		antwort,
		noch_offen,
		/** Es hat gestimmt, das Blatt geht zu, außer es fragt schon für die nächste Änderung. */
		fertig: () => {
			if (noch_offen()) frage.offen = null;
		}
	};
}
