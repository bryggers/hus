/**
 * Was eine Person oder ein Programm falsch eingegeben hat. Die Regeln
 * stehen einmal in lib/server; die Seiten machen daraus eine Meldung im
 * Blatt (`als_aktion`), die Wege für Skript eine Antwort mit Status
 * (`als_antwort`).
 */
import { fail, json, type RequestEvent } from '@sveltejs/kit';
import { passkey_wort } from '#lib/geraet';
import { EingabeFehler } from './eingabefehler';
import { HaFehler } from './ha/leitung';

export { EingabeFehler };

/**
 * Sätze vom Server sagen „mit Passkey“, das stimmt auch im Log und für Programme (api_v1.ts). Wer davorsitzt, liest stattdessen, wie
 * sein Gerät es nennt. Nur hinter „mit“ und ohne Artikel passt jedes der Wörter.
 */
const fuers_geraet = (text: string, { request }: RequestEvent) => text.replaceAll('mit Passkey', `mit ${passkey_wort(request.headers.get('user-agent'))}`);

/** Dasselbe in allem, was eine Aktion zurückgibt, etwa in der Vorschau einer Datei. */
export const mit_wort_des_geraets = <T>(daten: T, e: RequestEvent): T => JSON.parse(fuers_geraet(JSON.stringify(daten), e)) as T;

export const als_aktion =
	<T>(f: (e: RequestEvent) => Promise<T>) =>
	async (e: RequestEvent) => {
		try {
			return await f(e);
		} catch (x) {
			// `frage`: Hus will es bestätigt haben (bestaetigen.ts › Rueckfrage).
			if (x instanceof EingabeFehler) return fail(400, { fehler: fuers_geraet(x.message, e), ...('frage' in x ? { frage: x.frage } : {}) });
			throw x;
		}
	};

/** Der Text ist für die Person vor dem Bildschirm. Alles andere ist ein Fehler im Server. */
function abgelehnt(x: unknown, e: RequestEvent): Response {
	// `verfallen`: Der Auftrag galt nicht mehr, es ist nichts geschehen (schalten.ts › Verfallen). `ungewiss`: Er ging hinaus, und was daraus wurde, weiß niemand.
	if (x instanceof EingabeFehler) return json({ fehler: fuers_geraet(x.message, e), ...('frage' in x ? { frage: x.frage } : {}), ...('verfallen' in x ? { verfallen: x.verfallen } : {}), ...('ungewiss' in x ? { ungewiss: true } : {}) }, { status: x.status });
	if (x instanceof HaFehler) return json({ fehler: x.message }, { status: 503 });
	throw x;
}

/** Dasselbe für `+server.ts`: JSON mit `fehler`. */
export const als_antwort =
	<E extends RequestEvent, T>(f: (e: E) => Promise<T>) =>
	async (e: E) => {
		try {
			return json((await f(e)) ?? { ok: true });
		} catch (x) {
			return abgelehnt(x, e);
		}
	};

/** Für alles, was kein JSON ist, etwa ein Bild: Die Antwort kommt fertig. */
export const als_datei =
	<E extends RequestEvent>(f: (e: E) => Promise<Response>) =>
	async (e: E) => {
		try {
			return await f(e);
		} catch (x) {
			return abgelehnt(x, e);
		}
	};
