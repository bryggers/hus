import type { RequestHandler } from './$types';
import { redirect } from '@sveltejs/kit';
import { hole_konfiguration, oidc_konfig } from '#lib/server/anbieter';
import { anbieter_antwortet, anmeldung_beginnen, cookie_optionen, fuer_wand, ueber_den_flow, wand_merken, weiter_lesen } from '#lib/server/auth';
import { bei_anbieter } from '#lib/server/anmeldung';
import { anmeldung_konfig } from '#lib/server/anmeldung_konfig';
import { fehler_ins_log, grund_von } from '#lib/server/anmeldefehler';
import { ist_token } from '#lib/server/einladung';

/**
 * Beginn der Anmeldung über OIDC: PKCE und State in kurzlebige Cookies,
 * dann zum Anbieter. Mit `?einladung=<token>` (von /einladung/[token])
 * reist die Einladung im Cookie mit und ordnet die Identität im Rückruf
 * dieser Einladung zu. Mit `?verbinden` bekommt ein schon angemeldetes Konto
 * die Identität dazu (Einstellungen › Konto); den Beleg dafür hat die Seite
 * vorher als Cookie geholt. Mit `?bestaetigen` zeigt sich nur noch einmal, wer
 * davorsitzt (lib/server/bestaetigen.ts). `?versuch`: noch einmal mit weniger
 * Scopes (lib/server/anbieter.ts).
 *
 * Für die Wand (`?weiter=/wand`) sieht Hus vorher nach, ob der Anbieter antwortet, und nimmt den Weg für Geräte ohne
 * Tastatur, wenn es einen gibt. Geht etwas schief, versucht es die Fehlerseite von selbst wieder.
 *
 * SvelteKit 3 verbietet Weiterleitungen auf fremde Adressen, solange sie
 * nicht ausdrücklich erlaubt sind. Erlaubt sind nur der Ursprung des
 * Issuers und der des Autorisierungs-Endpunkts aus seiner Discovery.
 */
export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	const weiter = weiter_lesen(url.searchParams.get('weiter'));
	const k = anmeldung_konfig().oidc;
	const verbinden = !!locals.benutzer && url.searchParams.has('verbinden') && !!cookies.get('hus_verbinden');
	const bestaetigen = !!locals.benutzer && !verbinden && url.searchParams.has('bestaetigen') && bei_anbieter(locals.benutzer, k);
	if (locals.benutzer && !verbinden && !bestaetigen) redirect(303, weiter);
	if (!k) redirect(303, '/anmelden');
	const wand = !locals.benutzer && fuer_wand(weiter);

	let beginn;
	let erlaubt: string[];
	try {
		if (wand) await anbieter_antwortet();
		// Hier soll sich zeigen, wer davorsitzt, nicht, wer beim Anbieter zufällig noch angemeldet ist.
		beginn = await anmeldung_beginnen(new URL('/anmelden/rueckruf', url.origin).href, { neu: verbinden || bestaetigen, versuch: Number(url.searchParams.get('versuch')) || 0 });
		const auth_ende = (await hole_konfiguration()).serverMetadata().authorization_endpoint;
		erlaubt = [new URL(oidc_konfig().issuer).origin, ...(auth_ende ? [new URL(auth_ende).origin] : [])];
	} catch (ursache) {
		await fehler_ins_log('Anmeldung nicht begonnen', ursache);
		redirect(303, `/anmelden/fehler?grund=${grund_von(ursache)}${wand ? '&wand' : ''}`);
	}

	const optionen = cookie_optionen(url, 600);
	cookies.set('hus_pkce', beginn.code_verifier, optionen);
	cookies.set('hus_state', beginn.state, optionen);
	cookies.set('hus_weiter', weiter, optionen);
	wand_merken(cookies, url, wand);
	const einladung = url.searchParams.get('einladung');
	if (einladung && ist_token(einladung)) cookies.set('hus_einladung', einladung, optionen);
	else cookies.delete('hus_einladung', { path: '/' });
	if (!verbinden) cookies.delete('hus_verbinden', { path: '/' });
	if (bestaetigen) cookies.set('hus_bestaetigen', '1', optionen);
	else cookies.delete('hus_bestaetigen', { path: '/' });

	redirect(303, wand ? ueber_den_flow(beginn.ziel) : beginn.ziel, { external: erlaubt });
};
