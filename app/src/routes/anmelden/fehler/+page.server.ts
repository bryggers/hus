import type { PageServerLoad } from './$types';
import { anmeldung_konfig } from '#lib/server/anmeldung_konfig';
import { FEHLERGRUENDE, fehler_text, type FehlerGrund } from '#lib/server/anmeldefehler';
import { ist_token } from '#lib/server/einladung';

/**
 * Was bei der Anmeldung über OIDC schiefging, mit dem, was zu tun ist
 * (lib/server/anmeldefehler.ts). Die Einzelheiten stehen im Log. Mit `&wand` versucht es
 * die Seite von selbst wieder.
 */
export const load: PageServerLoad = ({ url, cookies }) => {
	const roh = url.searchParams.get('grund') as FehlerGrund | null;
	const grund: FehlerGrund = roh && FEHLERGRUENDE.includes(roh) ? roh : 'unbekannt';
	const k = anmeldung_konfig();
	// Wer mit einer Einladung kam, versucht es auch wieder mit ihr. Sonst hieße es beim zweiten Mal „Kein Zugang“.
	const einladung = grund === 'einladung' ? undefined : cookies.get('hus_einladung');
	return {
		...fehler_text(grund, {
			issuer: k.oidc?.issuer ?? null,
			name: k.oidc?.name ?? 'Der Anbieter',
			rueckruf: new URL('/anmelden/rueckruf', url.origin).href
		}),
		lokal: k.lokal,
		wand: url.searchParams.has('wand'),
		nochmal: einladung && ist_token(einladung) ? `/einladung/${einladung}` : '/anmelden'
	};
};
