/**
 * Eine Formular-Aktion von SvelteKit aus Code aufrufen (Wischen,
 * Rückgängig), ohne Formular auf der Seite. Antwortet mit den Daten der
 * Aktion oder mit der Fehlermeldung, die sie mit `fail()` gab.
 */
import { deserialize } from '$app/forms';
import type { Frage } from './server/bestaetigen';
import { FRIST_MS, KEINE_ANTWORT, neu_laden } from './netz';
import { passkey_holen } from './passkey_holen';
import { pfad } from './pfad';

/** Dabei fragt Hus Home Assistant oder den Anbieter mehrmals nacheinander: alles einlesen, eine neue Verbindung prüfen. */
const GRUENDLICH = /\?\/(einlesen|erneut|verbinden|oidc)$/;
const GRUENDLICH_MS = 90_000;

type Felder = Record<string, string | Blob>;
/** `unklar`: Es kam keine Antwort. Ob es ankam, weiß nur Hus. */
export type Ergebnis<T> = { ok: true; daten: T } | { ok: false; fehler: string; frage?: Frage; unklar?: true };

/** `noch`: Es soll auch hinaus, wenn die Seite gerade geschlossen wird. */
export async function aktion<T = Record<string, unknown>>(ziel: string, felder: Felder, noch = false): Promise<Ergebnis<T>> {
	const form = new FormData();
	for (const [k, v] of Object.entries(felder)) form.set(k, v);
	const halt = new AbortController();
	const uhr = setTimeout(() => halt.abort(), GRUENDLICH.test(ziel) ? GRUENDLICH_MS : FRIST_MS);
	try {
		const antwort = await fetch(pfad(ziel), {
			method: 'POST',
			body: form,
			headers: { 'x-sveltekit-action': 'true' },
			keepalive: noch,
			signal: halt.signal
		});
		const r = deserialize(await antwort.text());
		if (r.type === 'success') return { ok: true, daten: (r.data ?? {}) as T };
		if (r.type === 'failure') return { ok: false, fehler: String(r.data?.fehler ?? 'Das ging nicht.'), frage: r.data?.frage as Frage | undefined };
		// Ohne Ergebnis hat hooks.server.ts schon davor abgelehnt, etwa weil die Datei zu groß ist. Dann steht nur ein Satz da.
		const { fehler } = r as { fehler?: unknown };
		return { ok: false, fehler: typeof fehler === 'string' && fehler ? fehler : 'Das ging nicht.' };
	} catch {
		if (!halt.signal.aborted) return { ok: false, fehler: 'Keine Verbindung zu Hus.', unklar: true };
		// Vielleicht kam es an: nachlesen, nie von selbst noch einmal schicken.
		void neu_laden();
		return { ok: false, fehler: KEINE_ANTWORT, unklar: true };
	} finally {
		clearTimeout(uhr);
	}
}

/** Dasselbe für alles, was jemandem Zugang gibt oder etwas freischaltet. */
export const aktion_bestaetigt = <T = Record<string, unknown>>(ziel: string, felder: Felder = {}) => nachfragen<T>((dazu) => aktion<T>(ziel, { ...felder, ...dazu }));

let vorgaenge = 0;
/**
 * Der Server fragt zurück, ob die Person es selbst ist (lib/server/bestaetigen.ts).
 * Hier kommt Face ID oder das Passwort dazu, und derselbe Versuch geht noch
 * einmal los. Kennt nur der Anbieter die Person, geht es über ihn und die Seite
 * lädt neu. Wer abbricht, bekommt einen leeren `fehler`, das ist keine Meldung wert.
 */
export async function nachfragen<T>(versuch: (dazu: Record<string, string>) => Promise<Ergebnis<T>>): Promise<Ergebnis<T>> {
	// Vor dem Warten: Die Antworten kommen nicht immer in der Reihenfolge, in der jemand etwas wollte.
	const vorgang = ++vorgaenge;
	let r = await versuch({});
	if (r.ok || !r.frage) return r;
	if (r.frage.art === 'passkey') {
		try {
			const { bestaetigen } = await passkey_holen();
			return await versuch({ beweis: JSON.stringify(await bestaetigen(r.frage.optionen)) });
		} catch (e) {
			return { ok: false, fehler: (e as Error).message };
		}
	}
	const nachfrage = await import('./bestaetigung.svelte').catch(() => null);
	if (!nachfrage) return { ok: false, fehler: 'Die Nachfrage ließ sich nicht laden, es ist nichts geschehen. Bitte Hus neu laden.' };
	while (!r.ok && r.frage && r.frage.art !== 'passkey') {
		const frage = nachfrage.fragen({ vorgang, anbieter: r.frage.art === 'anbieter' ? r.frage.name : null, fehler: r.fehler || null });
		const bestaetigung = await frage.antwort;
		if (bestaetigung === null) return { ok: false, fehler: '' };
		r = await versuch({ bestaetigung });
		// Es stimmte nicht, und wer gefragt war, hat inzwischen abgebrochen: Dann fragt Hus nicht von selbst noch einmal.
		if (!r.ok && r.frage && !frage.noch_offen()) return { ok: false, fehler: '' };
		if (r.ok || !r.frage || r.frage.art === 'passkey') frage.fertig();
	}
	return r;
}
