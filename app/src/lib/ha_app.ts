/**
 * Was Hus über seine App in Home Assistant sagt. Die Einstellung heißt hier wie in einem deutschen Home Assistant
 * (hus/translations/de.yaml in hus-homeassistant). Steht es auf Englisch, hilft der Schlüssel in Klammern.
 */
const DORT = 'in den Einstellungen der App Hus unter „Öffentliche Adresse“ (origin)';
/** Ein leeres Feld blendet Home Assistant aus. */
const VERSTECKT = '„Nicht verwendete optionale Konfigurationsoptionen einblenden“';

/** Wo die Adresse hingehört, unter der gerade nichts zu ändern ist. */
export const ADRESSE_EINTRAGEN = `Trag sie in Home Assistant ${DORT} ein und starte die App neu.`;

/** Unter dieser Adresse lehnt Hus alles ab, was etwas ändert (AdressHinweis.svelte). Ohne `eingestellt` steht in der App noch gar keine. */
export const adresse_eintragen = (hier: string, eingestellt: string | null) =>
	eingestellt
		? `Hus ist auf ${eingestellt} eingestellt, du hast ${hier} geöffnet. Unter dieser Adresse klappt das Anmelden nicht. Trag ${hier} in Home Assistant ${DORT} ein und starte die App neu.`
		: `Unter ${hier} klappt das Anmelden noch nicht. Trag diese Adresse in Home Assistant ${DORT} ein und starte die App neu. Das Feld erscheint dort erst mit ${VERSTECKT}.`;
