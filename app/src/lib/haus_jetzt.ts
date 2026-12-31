/**
 * Das Haus von jetzt, für `load`. Im Browser steht im Rahmen nur der Stand vom Öffnen der App. Was seitdem dazukam, etwa ein
 * Raum, den jemand auf einem anderen Gerät eingeblendet hat, weiß nur die Leitung (lib/live.svelte.ts): Die Zeile war schon
 * da, und der Tipp darauf führte auf „gibt es nicht mehr“.
 */
import type { Haus } from './haus';

let von: (() => Haus) | null = null;

/** Aus dem Rahmen, nur im Browser: Am Server teilten es sich alle. Gibt das Aufräumen zurück. */
export function haus_melden(lesen: () => Haus): () => void {
	von = lesen;
	return () => {
		if (von === lesen) von = null;
	};
}

/** `sonst`: aus dem Rahmen, wenn es noch keine Leitung gibt, also am Server und beim ersten Öffnen. */
export const haus_jetzt = (sonst: Haus): Haus => von?.() ?? sonst;
