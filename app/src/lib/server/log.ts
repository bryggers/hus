import { ohne_zugang, woran } from './woran';

/**
 * Fehler fürs Log. Scheitert eine Abfrage, schreibt Drizzle ihre Werte in
 * die Meldung („Failed query: … params: …“), und darunter kann der Schlüssel
 * einer anderen App sein oder ein Refresh-Token. Hier bleibt davon nur, was
 * man zum Suchen braucht: die Abfrage, die Ursache und die Stelle im Code.
 */
type Abfragefehler = Error & { query: string; params: unknown[]; cause?: unknown };

export const ist_abfragefehler = (e: unknown): e is Abfragefehler => e instanceof Error && typeof (e as Abfragefehler).query === 'string' && 'params' in e;

export function fuers_log(e: unknown): string {
	if (!(e instanceof Error)) return String(e);
	if (!ist_abfragefehler(e)) return ohne_zugang(e.stack ?? e.message) + (e.cause ? `\n    Ursache: ${woran(e.cause)}` : '');
	const ursache = e.cause instanceof Error ? e.cause.message || (e.cause as { code?: string }).code || e.cause.name : 'ohne Angabe';
	const wo = (e.stack ?? '').split('\n').filter((z) => /^\s+at /.test(z)).slice(0, 6);
	return [`Datenbank: ${ursache}`, `    Abfrage: ${e.query.slice(0, 200)}`, ...wo].join('\n');
}

/** Was von außen kommt, ohne Umbrüche: Sonst schriebe jemand eigene Zeilen ins Log. */
export const einzeilig = (s: string, hoechstens = 300): string => s.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]+/g, ' ').slice(0, hoechstens);

/** So meldet Postgres, dass es nichts mehr schreiben kann (53100). Drizzle hängt es als Ursache an. */
export const platte_voll = (e: unknown): boolean => [e, (e as { cause?: unknown } | null)?.cause].some((x) => (x as { code?: unknown } | null)?.code === '53100');

/** Einzeilig, für „… fehlgeschlagen: <Grund>“. */
export const grund = (e: unknown): string => (ist_abfragefehler(e) ? fuers_log(e).split('\n')[0] : woran(e));
