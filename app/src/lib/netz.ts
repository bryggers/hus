/**
 * Scheitert ein Formular am Netz, bleibt die Seite stehen und unten steht,
 * was unverändert blieb, statt der Fehlerseite (aus Styr lib/netz.ts).
 */
import { invalidate, refreshAll } from '$app/navigation';
import { hinweis_zeigen } from './hinweis.svelte';
import { pfad } from './pfad';
import { still } from './still';

/**
 * So lange darf Hus für eine Antwort brauchen. Es wartet selbst höchstens zwanzig Sekunden auf
 * Home Assistant und sagt dann, was los ist (server/ha/leitung.ts). Danach hängt der Aufruf.
 */
export const FRIST_MS = 25_000;
export const KEINE_ANTWORT = 'Hus antwortet nicht. Ob es ankam, ist noch unklar.';

export const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * Kam ein Formular nie bei Hus an? SvelteKit nennt dann keinen Status am Ergebnis, nur im
 * Fehler steht 500 oder das 502 eines Proxys. Antwortet Hus selbst, hat das Ergebnis einen.
 */
export const am_netz = (r: { status?: number; error?: { status?: number } }) => offline() || (r.status === undefined && (r.error?.status ?? 500) >= 500);

/** Ist Hus da? Ein Proxy davor antwortet auch, wenn es gerade neu startet, dann aber mit 502. */
export const antwortet = (ms = 5000) => fetch(pfad('/gesundheit'), { cache: 'no-store', signal: AbortSignal.timeout(ms) }).then((r) => r.ok, () => false);

/** Kam das Frische nicht, versucht es Hus so oft und in diesem Abstand noch einmal. */
const VERSUCHE = 12;
const PAUSE_MS = 5000;
let nochmal: ReturnType<typeof setTimeout> | undefined;

/**
 * Die Daten der Seite neu lesen, ohne Namen alle, aber nur, wenn Hus antwortet. Bekäme
 * SvelteKit sie nicht, lüde es die ganze Seite neu, und statt des Hauses stünde
 * „Keine Verbindung“ da oder das leere Blatt eines Proxys. `false`: Es blieb beim alten Stand.
 * Dann versucht es Hus im Hintergrund weiter, sonst zeigte die Liste nach einer Änderung weiter das Alte.
 */
export async function neu_laden(was?: string, mal = 1): Promise<boolean> {
	// Mit `true` bleibt gewählt, was gewählt ist, etwa eine Leuchte. `refreshAll` lässt das ohnehin stehen.
	const da = (await antwortet()) && (await still(() => (was ? invalidate(was, true) : refreshAll())));
	if (!da && mal < VERSUCHE) {
		clearTimeout(nochmal);
		nochmal = setTimeout(() => void neu_laden(undefined, mal + 1), PAUSE_MS);
	}
	return da;
}

const KLAEREN_MS = 3000;
/**
 * Kam auf etwas keine Antwort, das neu anlegt: wartet, bis die Liste zeigt, was gilt, so lange es dauert und `noch` gilt.
 * Vorher legte ein zweiter Tipp es vielleicht noch einmal an.
 */
export async function klaeren(noch: () => boolean): Promise<void> {
	while (noch()) {
		if (await neu_laden(undefined, VERSUCHE)) return;
		await new Promise((weiter) => setTimeout(weiter, KLAEREN_MS));
	}
	// Dort wartet niemand mehr, die Liste fehlt aber noch: im Hintergrund weiter.
	void neu_laden();
}

/** So lange zwischen zwei Versuchen, zusammen gut fünf Sekunden. */
const PAUSEN_MS = [250, 500, 750, 1000, 1500, 1500];
/**
 * Nach einem Tipp auf eine Mitteilung wacht das Netz oft erst nach der App auf (aus Vink).
 * Wechselte SvelteKit vorher die Seite, stünde „Keine Verbindung“ da. `false`: Es blieb dabei.
 */
export async function server_abwarten(): Promise<boolean> {
	const ende = Date.now() + PAUSEN_MS.reduce((s, ms) => s + ms, 0);
	for (const pause of PAUSEN_MS) {
		if (await antwortet(2000)) return true;
		if (Date.now() > ende) break;
		await new Promise((weiter) => setTimeout(weiter, pause));
	}
	return false;
}

export function keine_verbindung(was?: string, zustand = 'ist unverändert') {
	hinweis_zeigen({ text: was ? `Keine Verbindung – ${was} ${zustand}.` : 'Keine Verbindung zu Hus.' });
}
