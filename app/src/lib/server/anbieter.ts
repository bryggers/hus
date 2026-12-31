/**
 * Der Weg zum Anbieter für OpenID Connect: ihn finden, sich als App ausweisen und sagen, wonach gefragt wird.
 *
 * Aus Pleje. Anders ist hier: Der Anbieter lässt sich in den Einstellungen wechseln, auch während eine Frage an den alten noch läuft,
 * und Hus achtet auf mehr Gruppen.
 */
import * as oidc from 'openid-client';
import { AnmeldeFehler } from './anmeldefehler';
import { anmeldung_konfig, bei_konfig_wechsel, type OidcKonfig } from './anmeldung_konfig';
import { fremde_stelle, woran } from './woran';

export function oidc_konfig(): OidcKonfig {
	const k = anmeldung_konfig().oidc;
	if (!k) throw new AnmeldeFehler('unbekannt', 'OpenID Connect ist nicht eingerichtet.');
	return k;
}

/** Wo das Secret mitgeht. */
type Ausweis = 'formular' | 'kopfzeile';
let ausweis: Ausweis = 'formular';
/** Nur Gelungenes: War der Anbieter beim ersten Versuch nicht erreichbar, fragt der nächste wieder. */
const konfigurationen = new Map<Ausweis, oidc.Configuration>();
bei_konfig_wechsel(() => {
	konfigurationen.clear();
	ausweis = 'formular';
});

type Zugang = Pick<OidcKonfig, 'issuer' | 'client_id' | 'client_secret'>;
const mit = ({ client_secret }: Zugang, wie: Ausweis): oidc.ClientAuth | undefined => (!client_secret ? oidc.None() : wie === 'kopfzeile' ? oidc.ClientSecretBasic(client_secret) : undefined);

/** Discovery. */
export function entdecken(k: Zugang, { wie = 'formular' as Ausweis, timeout = 10 } = {}): Promise<oidc.Configuration> {
	const issuer = new URL(k.issuer);
	// Ein Anbieter unter http:// (im eigenen Netz, im Test) ist ausdrücklich so eingetragen; openid-client verlangt sonst https.
	return oidc.discovery(issuer, k.client_id, k.client_secret, mit(k, wie), issuer.protocol === 'http:' ? { execute: [oidc.allowInsecureRequests], timeout } : { timeout });
}

/** Er antwortet nicht, oder nicht so, wie es sein soll. */
export const nicht_erreicht = (was: string, ursache: unknown) => new AnmeldeFehler(fremde_stelle(ursache) ? 'zertifikat' : 'issuer', `${was}: ${woran(ursache)}`, { cause: ursache });

export async function hole_konfiguration(wie: Ausweis = ausweis): Promise<oidc.Configuration> {
	const schon = konfigurationen.get(wie);
	if (schon) return schon;
	const k = oidc_konfig();
	const konfig = await entdecken(k, { wie }).catch((ursache) => {
		throw nicht_erreicht(`Discovery unter ${k.issuer} gescheitert`, ursache);
	});
	// Hat währenddessen jemand einen anderen Anbieter eingetragen, gilt der alte nicht mehr.
	if (oidc_konfig() !== k) return hole_konfiguration(wie);
	konfigurationen.set(wie, konfig);
	return konfig;
}

/**
 * Hat er die App abgewiesen? Mit dem Secret in der Kopfzeile kommt statt `invalid_client` manchmal nur die Aufforderung, sich auszuweisen.
 * Keycloak nennt ein falsches Secret `unauthorized_client`, mit 401. Mit 400 sagt dasselbe Wort bei Authelia, dass die App etwas nicht
 * darf: Dann kennt er sie.
 */
const app_abgewiesen = (f: unknown) => {
	const o = f as { error?: unknown; code?: unknown; status?: unknown } | null;
	return o?.error === 'invalid_client' || (o?.error === 'unauthorized_client' && o.status === 401) || o?.code === 'OAUTH_WWW_AUTHENTICATE_CHALLENGE';
};

/**
 * Fragt den Anbieter als App. Wo er das Secret haben will, steht bei ihm am Client: Die meisten nehmen es im Formular, Authelia ab Werk nur
 * in der Kopfzeile, und dann hieße es, die Zugangsdaten seien falsch. Weist er die App ab, geht dieselbe Frage deshalb einmal auf dem
 * anderen Weg. Womit er antwortet, dabei bleibt es bis zum Neustart.
 */
export async function beim_anbieter<T>(fragen: (konfig: oidc.Configuration) => Promise<T>): Promise<T> {
	const wie = ausweis;
	try {
		return await fragen(await hole_konfiguration(wie));
	} catch (ursache) {
		if (!app_abgewiesen(ursache) || !oidc_konfig().client_secret) throw ursache;
		const anders = wie === 'formular' ? 'kopfzeile' : 'formular';
		try {
			const antwort = await fragen(await hole_konfiguration(anders));
			ausweis = anders;
			return antwort;
		} catch (zweite) {
			if (app_abgewiesen(zweite)) throw ursache;
			// Hier kennt er die App. Es liegt an etwas anderem, etwa einem abgelaufenen Code.
			if (typeof (zweite as { error?: unknown } | null)?.error === 'string') ausweis = anders;
			throw zweite;
		}
	}
}

/**
 * Nimmt er Client-ID und Secret? Zum Fragen dient ein erfundenes Refresh-Token: Kennt er die App, lehnt er nur das ab. `false` heißt es
 * erst, wenn er sie auf beiden Wegen abweist. Sagt er etwas anderes, zeigt es sich bei der ersten Anmeldung.
 */
export async function nimmt_die_app(k: Zugang, gefunden: oidc.Configuration): Promise<boolean> {
	for (const wie of k.client_secret ? (['formular', 'kopfzeile'] as const) : (['formular'] as const)) {
		const konfig = new oidc.Configuration(gefunden.serverMetadata(), k.client_id, k.client_secret, mit(k, wie));
		konfig.timeout = 8;
		if (new URL(k.issuer).protocol === 'http:') oidc.allowInsecureRequests(konfig);
		if (!app_abgewiesen(await oidc.refreshTokenGrant(konfig, 'von-hus-erfunden').catch((f) => f))) return true;
	}
	return false;
}

/** Kommt es auf Gruppen an? */
const will_gruppen = (k: OidcKonfig) => [k.gruppen, k.gruppen_kind, k.gruppen_anzeige, k.gruppen_pflege, k.gruppen_gast].some((g) => g.length);

/**
 * Scopes: fest aus OIDC_SCOPES, sonst das Übliche. Dazu, wenn der Anbieter es anbietet, `offline_access` und, sobald es auf Gruppen ankommt,
 * `groups`: Authelia und Pocket ID nennen sie nur damit.
 *
 * Was er anbietet, darf nicht jeder Client: Authelia lehnt `offline_access` ab, Keycloak `groups`, wenn es dort nicht einzeln erlaubt ist.
 * `versuch` 1 fragt ohne `offline_access`, dann fehlt nur der tägliche Abgleich. 2 fragt ohne `groups`, 3 ohne beides: Wer schon ein Konto
 * hat, kommt auch so herein, und Keycloak nennt die Gruppen oft trotzdem.
 */
export function scopes_waehlen(k: OidcKonfig, angeboten: string[] | undefined, versuch = 0): string {
	if (k.scopes) return k.scopes.join(' ');
	const s = ['openid', 'profile', 'email'];
	if (versuch < 2 && will_gruppen(k) && angeboten?.includes('groups')) s.push('groups');
	if (versuch % 2 === 0 && angeboten?.includes('offline_access')) s.push('offline_access');
	return s.join(' ');
}

/** Am State ist nachher zu sehen, der wievielte Versuch es war. */
export const neuer_state = (versuch: number): string => `${oidc.randomState()}.${versuch}`;

/** Der nächste Versuch, 0: keiner. Nur auf die Antwort zur eigenen Anfrage: `error` steht in der Adresse, und die kann sich jeder ausdenken. */
export function naechster_versuch(antwort: URLSearchParams, state: string | undefined): number {
	const k = anmeldung_konfig().oidc;
	if (antwort.get('error') !== 'invalid_scope' || !k || k.scopes || !state || antwort.get('state') !== state) return 0;
	const war = Number(/\.(\d)$/.exec(state)?.[1]);
	return war < (will_gruppen(k) ? 3 : 1) ? war + 1 : 0;
}

/** Nennt er einen Namen? Wer eine Antwort ohne übernimmt, heißt danach überall „Unbekannt“. */
export const nennt_einen_namen = (a: Record<string, unknown>): boolean => ['name', 'given_name', 'preferred_username'].some((k) => typeof a[k] === 'string' && a[k]);
