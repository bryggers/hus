/**
 * Was Hus über Türen, Tore und Schlösser nur vermutet. Damit lässt es sich einmal durchgehen und richtigstellen, am besten gleich nach
 * dem Verbinden: Solange ein Kontakt fehlt, stimmt „Alles zu“ vielleicht nicht. Gespeichert wird jede Antwort mit `geraet_anpassen`
 * (anpassen.ts). `l`: `kandidaten()` aus haus.ts. Rein und getestet (tests/nachfragen.test.ts).
 */
import { antrieb_klar } from '#lib/einstellungen';
import { andere_tuer, gleiches_wort } from './ha/erkennen';
import type { Kandidat } from './ha/modell';

/** Kontakte, die Hus nicht zeigt, weil ihnen in Home Assistant die Klasse fehlt, und die nach Tür oder Fenster klingen. Einblenden heißt: ja. */
export const vermutete_oeffnungen = (l: Kandidat[]): Kandidat[] => l.filter((k) => typeof k.ohne_klasse === 'string' && !k.sichtbar && !k.abgelehnt);

/** Türen, die wohl nur in ein anderes Zimmer führen. Antwort: `innen`. */
export const vermutete_innentueren = (l: Kandidat[]): Kandidat[] => l.filter((k) => k.wohl_innen && k.sichtbar);

/** Antriebe, bei denen Home Assistant nicht sagt, was sie sind, oder es an seinem Relais nicht wissen kann, auch solche, die Hus für Rollläden hält. Was es annimmt, steht in `antrieb`. Antwort: `ist`. */
export const fragliche_antriebe = (l: Kandidat[]): Kandidat[] => l.filter((k) => k.antrieb && k.sichtbar && !antrieb_klar(k.antrieb));

/** Zu einem Schloss, von dessen Tür Hus nichts weiß, der Kontakt aus demselben Raum, der wohl daran sitzt, nie der am Briefkasten. Kommen mehrere infrage und heißt keiner wie das Schloss, oder meint der einzige eine andere Tür: `null`. Antwort: `tuer`. */
export function tuer_vorschlag(l: Kandidat[], schloss: string): Kandidat | null {
	const s = l.find((k) => k.id === schloss && k.art === 'schloss');
	if (!s?.raum || s.tuer !== undefined) return null;
	const vergeben = new Set(l.flatMap((k) => (k.art === 'schloss' && k.tuer) || []));
	for (const k of l) if (k.griff && vergeben.has(k.id)) vergeben.add(k.griff);
	const tueren = l.filter((k) => k.art === 'oeffnung' && !k.griff && k.raum === s.raum && k.form !== 'fenster' && k.ohne_klasse !== true && !k.abgelehnt && !k.innen && !(k.am_geraet && !k.sichtbar) && !vergeben.has(k.id));
	const genannt = tueren.filter((k) => gleiches_wort(k.ha_name, s.ha_name));
	// Heißt sie nicht wie das Schloss und führt wohl nur in ein anderes Zimmer, ist es eher nicht seine: Sonst ließe es sich nur abschließen, wenn das WC zu ist.
	return genannt.length === 1 ? genannt[0] : tueren.length === 1 && !tueren[0].wohl_innen && !andere_tuer(tueren[0].ha_name, s.ha_name) ? tueren[0] : null;
}
