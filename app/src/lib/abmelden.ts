/**
 * Von Hus abmelden. Nicht als Formular: Lädt die Seite gerade etwas nach, bricht Safari das beim Wechsel ab,
 * SvelteKit springt auf die alte zurück, und die Abmeldung käme nie an. Startet Hus gerade neu, stünde sonst
 * „Bad Gateway“ da, in der App ohne Rückweg.
 */
import { hinweis_zeigen } from './hinweis.svelte';
import { keine_verbindung } from './netz';
import { pfad } from './pfad';

let laeuft = false;
export async function abmelden(): Promise<void> {
	if (laeuft) return;
	laeuft = true;
	const r = await fetch(pfad('/abmelden'), { method: 'POST', signal: AbortSignal.timeout(10_000) }).catch(() => null);
	laeuft = false;
	// Ganz neu laden: Kommt die Seite nicht, stünde hier sonst weiter, was nur Angemeldete sehen.
	if (r?.ok) return location.replace(pfad('/abgemeldet'));
	// Mit einem Satz hat Hus selbst abgelehnt (server/ingress.ts › anfrage_ablehnen).
	const { fehler } = ((await r?.json().catch(() => null)) ?? {}) as { fehler?: string };
	if (fehler) hinweis_zeigen({ text: fehler });
	else keine_verbindung();
}
