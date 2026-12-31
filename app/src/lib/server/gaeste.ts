/**
 * Gäste: Wer beim Anbieter in einer Gruppe aus OIDC_GRUPPEN_GAST ist, kommt nur herein, solange im Haus ein Schalter mit
 * dem Zweck „gaeste“ an ist (der Gäste-Modus). Angemeldet bleibt er, er sieht dann nur `/gast`. Geprüft wird bei jeder
 * Anfrage (hooks.server.ts), an offenen Leitungen (live.ts) und vor jeder Mitteilung (push.ts).
 *
 * Im Zweifel ist zu: ohne einen solchen Schalter, wenn er sich nicht meldet, und bei einem Kind vom Anbieter, dessen Gruppen Hus nicht kennt.
 */
import { anmeldung_konfig, issuer_glatt } from './anmeldung_konfig';
import type { Benutzer } from './db/schema';

export function ist_gast(b: Pick<Benutzer, 'rolle' | 'oidcIssuer' | 'gruppen'>): boolean {
	const k = anmeldung_konfig().oidc;
	if (!k?.gruppen_gast.length || b.rolle === 'anzeige' || b.oidcIssuer !== issuer_glatt(k.issuer)) return false;
	return b.gruppen ? k.gruppen_gast.some((g) => b.gruppen!.includes(g)) : b.rolle === 'kind';
}

let willkommen = () => false;
/** Ob der Gäste-Modus an ist, sagt haus.ts. Andersherum lüden sich beide über push.ts im Kreis. */
export const gaeste_modus = (an: () => boolean) => void (willkommen = an);

export const ausgesperrt = (b: Benutzer) => ist_gast(b) && !willkommen();
