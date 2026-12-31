/**
 * Wie tief eine Seite liegt, danach richtet sich, wohin es schiebt (uebergang.ts): die
 * Bereiche oben, ein Raum, ein Ablauf, der Rückblick und die Einstellungen darunter, die
 * Fernbedienung, eine Kamera, ein Gerät, der Saugroboter und die Seiten der Einstellungen noch tiefer.
 */
import { ohne_basis } from './pfad';

export const ort = (u: URL) => ohne_basis(u.pathname);

export function ebene(pfad: string): number {
	if (/^\/(fernbedienung|kameras|geraet|sauger|einstellungen)\/./.test(pfad)) return 3;
	if (/^\/(raeume\/.|ablauf\/.|rueckblick|einstellungen)/.test(pfad)) return 2;
	return 1;
}

/** Ab hier steht die Übersicht der Einstellungen neben dem Inhalt (routes/einstellungen/+layout.svelte). */
const NEBENEINANDER = '(min-width: 768px) and (min-height: 500px)';

/** Dort wechselt nur, was daneben steht. Und von Kamera zu Kamera blättert man, das schiebt keine Seite. */
export function ohne_bewegung(von: string, nach: string): boolean {
	const beide = (anfang: string) => von.startsWith(anfang) && nach.startsWith(anfang);
	return beide('/kameras/') || (beide('/einstellungen') && matchMedia(NEBENEINANDER).matches);
}
