/**
 * Ersatz für `$app/env/private` und `$app/env/public`: Alles Freiwillige
 * ist leer, damit nichts nach draußen geht.
 */
export const DATABASE_URL = 'pglite://speicher';
export const DB_VERBINDUNGEN = 1;
export const SCHEIN_BENUTZER: string | undefined = undefined;
export const OIDC_ISSUER: string | undefined = undefined;
export const OIDC_CLIENT_ID: string | undefined = undefined;
export const OIDC_CLIENT_SECRET: string | undefined = undefined;
export const OIDC_NAME = 'SSO';
export const OIDC_SCOPES: string[] | undefined = undefined;
export const OIDC_ANMELDUNG: 'eingeladen' | 'alle' | undefined = 'eingeladen';
export const OIDC_GRUPPEN: string[] = [];
export const OIDC_GRUPPEN_KIND: string[] = [];
export const OIDC_GRUPPEN_ANZEIGE: string[] = [];
export const OIDC_GRUPPEN_PFLEGE: string[] = [];
export const OIDC_GRUPPEN_GAST: string[] = [];
export const OIDC_ANZEIGE_FLOW: string | undefined = undefined;
export const OIDC_EMAILS: string[] = [];
export const LOKALE_KONTEN: boolean | undefined = undefined;
export const HAUSHALT_NAME: string | undefined = undefined;
export const TZ: string | undefined = undefined;
export const HA_INGRESS: 'an' | 'aus' | undefined = 'aus';
export const HA_INGRESS_VERTRAUT = ['172.30.32.2'];
export const HA_INGRESS_ANMELDUNG: 'eingeladen' | 'alle' | undefined = 'eingeladen';
export const HA_INGRESS_ROLLE: 'alles' | 'kind' | undefined = 'alles';
export const HA_APP_SLUG: string | undefined = undefined;
export const HA_URL: string | undefined = undefined;
export const HA_SOCKET: string | undefined = undefined;
export const HA_TOKEN: string | undefined = undefined;
export const SCHALTEN = true;
/** Die Tests fragen nie bei Apple (tests/apps.test.ts spielt es nach). */
export const APP_BILDER = false;
export const VAPID_PUBLIC_KEY: string | undefined = undefined;
export const VAPID_PRIVATE_KEY: string | undefined = undefined;
export const VAPID_SUBJECT: string | undefined = undefined;
export const VM_URL: string | undefined = undefined;
export const METRIK_URL: string | undefined = undefined;
