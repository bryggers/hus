/**
 * Welche Anmeldewege eingerichtet sind: aus den Einstellungen (Tabelle
 * `anmeldung`, geladen von anmeldung.ts), sonst aus den Umgebungsvariablen
 * (src/env.ts).
 *
 * - OIDC: an, sobald OIDC_ISSUER und OIDC_CLIENT_ID gesetzt sind.
 * - Lokale Konten: LOKALE_KONTEN, ohne Angabe an, solange OIDC aus ist.
 *
 * Ein ausdrückliches LOKALE_KONTEN=an gilt auch über die Einstellungen hinweg.
 * Damit kommt wieder hinein, wer sich ausgesperrt hat und an den Server darf.
 *
 * Die einzelnen Werte prüft schon env.ts. Hier steht, was nur
 * zusammen geht; ein Fehler bricht den Start ab (hooks.server.ts › init).
 */
import {
	LOKALE_KONTEN,
	OIDC_ANMELDUNG,
	OIDC_CLIENT_ID,
	OIDC_CLIENT_SECRET,
	OIDC_EMAILS,
	OIDC_GRUPPEN,
	OIDC_GRUPPEN_ANZEIGE,
	OIDC_GRUPPEN_KIND,
	OIDC_GRUPPEN_GAST,
	OIDC_GRUPPEN_PFLEGE,
	OIDC_ISSUER,
	OIDC_NAME,
	OIDC_SCOPES
} from '$app/env/private';
import type { AnmeldungZeile } from './db/schema';

export type OidcKonfig = {
	issuer: string;
	client_id: string;
	/** Leer = öffentlicher Client, nur PKCE. */
	client_secret?: string;
	/** Beschriftung des Knopfs. */
	name: string;
	/** Fest vorgegeben; sonst wählt auth.ts nach der Discovery. */
	scopes?: string[];
	/** Wer ein neues Konto anlegen darf (lib/server/konten.ts). */
	anmeldung: 'eingeladen' | 'alle';
	gruppen: string[];
	emails: string[];
	/** Wer dazugehört, fängt mit der Rolle „Kind“ an. */
	gruppen_kind: string[];
	/** Wer dazugehört, ist ein Bildschirm an der Wand. Steht nur in der Umgebung. */
	gruppen_anzeige: string[];
	/** Nur wer dazugehört, sieht die Pflege aus Pleje (formular.ts › darf_pflege). Leer: alle Erwachsenen. Steht nur in der Umgebung. */
	gruppen_pflege: string[];
	/** Wer dazugehört, kommt nur herein, solange der Gäste-Modus an ist (gaeste.ts). Steht nur in der Umgebung. */
	gruppen_gast: string[];
};

export type AnmeldeKonfig = {
	oidc: OidcKonfig | null;
	lokal: boolean;
};

export type AnmeldeWerte = {
	OIDC_ISSUER?: string;
	OIDC_CLIENT_ID?: string;
	OIDC_CLIENT_SECRET?: string;
	OIDC_NAME?: string;
	OIDC_SCOPES?: string[];
	OIDC_ANMELDUNG?: 'eingeladen' | 'alle';
	OIDC_GRUPPEN?: string[];
	OIDC_EMAILS?: string[];
	OIDC_GRUPPEN_KIND?: string[];
	OIDC_GRUPPEN_ANZEIGE?: string[];
	OIDC_GRUPPEN_PFLEGE?: string[];
	OIDC_GRUPPEN_GAST?: string[];
	LOKALE_KONTEN?: boolean;
};

/** Setzt die Konfiguration aus geprüften Einzelwerten zusammen. Wirft mit einer Anleitung. */
export function konfig_bilden(w: AnmeldeWerte): AnmeldeKonfig {
	if (w.OIDC_ISSUER && !w.OIDC_CLIENT_ID) {
		throw new Error('OIDC_ISSUER ist gesetzt, OIDC_CLIENT_ID fehlt. Beide setzen oder beide leer lassen.');
	}
	if (w.OIDC_CLIENT_ID && !w.OIDC_ISSUER) {
		throw new Error('OIDC_CLIENT_ID ist gesetzt, OIDC_ISSUER fehlt. Beide setzen oder beide leer lassen.');
	}
	const oidc: OidcKonfig | null =
		w.OIDC_ISSUER && w.OIDC_CLIENT_ID
			? {
					issuer: w.OIDC_ISSUER,
					client_id: w.OIDC_CLIENT_ID,
					client_secret: w.OIDC_CLIENT_SECRET || undefined,
					name: w.OIDC_NAME || 'SSO',
					scopes: w.OIDC_SCOPES?.length ? w.OIDC_SCOPES : undefined,
					anmeldung: w.OIDC_ANMELDUNG ?? 'eingeladen',
					gruppen: w.OIDC_GRUPPEN ?? [],
					emails: w.OIDC_EMAILS ?? [],
					gruppen_kind: w.OIDC_GRUPPEN_KIND ?? [],
					gruppen_anzeige: w.OIDC_GRUPPEN_ANZEIGE ?? [],
					gruppen_pflege: w.OIDC_GRUPPEN_PFLEGE ?? [],
					gruppen_gast: w.OIDC_GRUPPEN_GAST ?? []
				}
			: null;
	const lokal = w.LOKALE_KONTEN ?? oidc === null;
	if (!oidc && !lokal) {
		throw new Error(
			'Keine Anmeldung möglich: LOKALE_KONTEN=aus und kein OIDC eingerichtet. LOKALE_KONTEN=an setzen oder OIDC_ISSUER und OIDC_CLIENT_ID angeben.'
		);
	}
	return { oidc, lokal };
}

/** Aus der Zeile in der Datenbank. Bliebe kein Weg übrig, gehen lokale Konten. */
export function konfig_aus_zeile(z: AnmeldungZeile, lokale_konten = LOKALE_KONTEN, gruppen_anzeige = OIDC_GRUPPEN_ANZEIGE, gruppen_pflege = OIDC_GRUPPEN_PFLEGE, gruppen_gast = OIDC_GRUPPEN_GAST): AnmeldeKonfig {
	const oidc: OidcKonfig | null =
		z.issuer && z.clientId
			? {
					issuer: z.issuer,
					client_id: z.clientId,
					client_secret: z.clientSecret || undefined,
					name: z.name || 'SSO',
					scopes: z.scopes?.split(/\s+/).filter(Boolean),
					anmeldung: z.neue,
					gruppen: z.gruppen,
					emails: z.emails,
					gruppen_kind: z.gruppenKind,
					gruppen_anzeige,
					gruppen_pflege,
					gruppen_gast
				}
			: null;
	return { oidc, lokal: z.lokal || lokale_konten === true || oidc === null };
}

/** Ein Anbieter, eine Schreibweise: So steht er bei den Konten (`benutzer.oidc_issuer`). */
export const issuer_glatt = (issuer: string) => new URL(issuer).href;

let umgebung: AnmeldeKonfig | undefined;
/** Was in den Umgebungsvariablen steht. */
export const konfig_der_umgebung = (): AnmeldeKonfig =>
	(umgebung ??= konfig_bilden({
		OIDC_ISSUER,
		OIDC_CLIENT_ID,
		OIDC_CLIENT_SECRET,
		OIDC_NAME,
		OIDC_SCOPES,
		OIDC_ANMELDUNG,
		OIDC_GRUPPEN,
		OIDC_EMAILS,
		OIDC_GRUPPEN_KIND,
		OIDC_GRUPPEN_ANZEIGE,
		OIDC_GRUPPEN_PFLEGE,
		OIDC_GRUPPEN_GAST,
		LOKALE_KONTEN
	}));

let aktuell: AnmeldeKonfig | undefined;
const beim_wechsel: Array<() => void> = [];

export const anmeldung_konfig = (): AnmeldeKonfig => aktuell ?? konfig_der_umgebung();

/** `undefined`: Es gilt wieder die Umgebung. Zwischenspeicher (Discovery) gehen mit. */
export function konfig_setzen(k: AnmeldeKonfig | undefined) {
	aktuell = k;
	for (const f of beim_wechsel) f();
}

/** Für Module, die etwas aus der Konfiguration zwischenspeichern. */
export function bei_konfig_wechsel(f: () => void) {
	beim_wechsel.push(f);
}
