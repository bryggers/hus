import type { RequestHandler } from './$types';
import { redirect } from '@sveltejs/kit';
import { naechster_versuch } from '#lib/server/anbieter';
import { verbinden_einloesen } from '#lib/server/anmeldung';
import { SITZUNGS_COOKIE, anmeldung_abschliessen, oidc_verbinden, sitzung_anlegen, sitzung_bestaetigen, sitzungs_cookie_setzen, unterwegs_zur_wand, wand_merken, weiter_lesen } from '#lib/server/auth';
import { bild_gleich_holen } from '#lib/server/abgleich';
import { fehler_ins_log, grund_von, type FehlerGrund } from '#lib/server/anmeldefehler';
import { ist_frisch } from '#lib/server/bestaetigen';
import { oidc_zulassen } from '#lib/server/konten';
import { einzeilig } from '#lib/server/log';

/** Was der nächste Versuch weglässt (lib/server/anbieter.ts › scopes_waehlen) und was deshalb fehlt, bis Hus es beim Anbieter darf. */
const OHNE = [
	'',
	'offline_access. Bis Hus es beim Anbieter darf, gleicht es Name, Gruppen und Bild nur bei der Anmeldung ab.',
	'groups. Nennt der Anbieter die Gruppen nicht auch so, kennt Hus sie nicht, bis es dort danach fragen darf.',
	'offline_access und groups.'
];

export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	const weiter = weiter_lesen(cookies.get('hus_weiter'));
	const state = cookies.get('hus_state');
	const einladung = cookies.get('hus_einladung') ?? null;
	const verbinden = cookies.get('hus_verbinden');
	const bestaetigen = cookies.get('hus_bestaetigen') === '1';
	// Vor einem Bildschirm an der Wand steht niemand, der „Noch einmal versuchen“ antippt. Dort macht es die Seite selbst.
	const wand = !locals.benutzer && unterwegs_zur_wand(cookies);
	const zur_fehlerseite = (grund: FehlerGrund): never => redirect(303, `/anmelden/fehler?grund=${grund}${wand ? '&wand' : ''}`);

	// Abbrüche und Ablehnungen meldet der Anbieter über Parameter, nicht über den Status.
	const oidc_fehler = url.searchParams.get('error');
	if (oidc_fehler) {
		const beschreibung = url.searchParams.get('error_description') ?? '';
		console.error('[anmeldung] Der Anbieter hat abgelehnt:', einzeilig(oidc_fehler), einzeilig(beschreibung));
		const versuch = naechster_versuch(url.searchParams, state);
		if (versuch) {
			console.log(`[anmeldung] Noch einmal ohne ${OHNE[versuch]}`);
			// Wozu es losging, reist mit: Sonst würde aus einer Bestätigung eine gewöhnliche Anmeldung.
			redirect(303, `/anmelden/oidc?${new URLSearchParams({ versuch: String(versuch), weiter, ...(einladung ? { einladung } : {}), ...(verbinden ? { verbinden: 'ja' } : {}), ...(bestaetigen ? { bestaetigen: 'ja' } : {}) })}`);
		}
		zur_fehlerseite(grund_von({ error: oidc_fehler, error_description: beschreibung }));
	}

	const code_verifier = cookies.get('hus_pkce');

	if (!code_verifier || !state) {
		// Häufigster Fall: Der Anmeldeversuch ist älter als 10 Minuten,
		// oder jemand hat den Rückruf direkt aufgerufen.
		console.error('[anmeldung] PKCE- oder State-Cookie fehlt.');
		zur_fehlerseite('abgelaufen');
	}

	let ansprueche;
	try {
		ansprueche = await anmeldung_abschliessen(url, code_verifier!, state!);
	} catch (ursache) {
		await fehler_ins_log('Token-Tausch gescheitert', ursache);
		zur_fehlerseite(grund_von(ursache));
	}

	const aufraeumen = () => {
		for (const name of ['hus_pkce', 'hus_state', 'hus_weiter', 'hus_einladung', 'hus_verbinden', 'hus_bestaetigen']) cookies.delete(name, { path: '/' });
		wand_merken(cookies, url, false);
	};

	if (bestaetigen) {
		aufraeumen();
		const ich = locals.benutzer;
		if (!ich) zur_fehlerseite('abgelaufen');
		if (ich!.oidcIssuer !== ansprueche!.issuer || ich!.oidcSub !== ansprueche!.sub) zur_fehlerseite('andere');
		// Nur, was der Anbieter selbst sagt. Dass Hus ihn gebeten hat, neu zu fragen, beweist nichts: Die Bitte steht in der Adresse, und die lässt sich unterwegs kürzen.
		const wann = ansprueche!.angemeldet_um;
		if (!wann) zur_fehlerseite('ohne_zeit');
		if (!ist_frisch(wann)) zur_fehlerseite('durchgewinkt');
		await sitzung_bestaetigen(cookies.get(SITZUNGS_COOKIE)!, wann!);
		redirect(303, weiter);
	}

	if (verbinden) {
		aufraeumen();
		if (!verbinden_einloesen(verbinden, locals.benutzer)) zur_fehlerseite('abgelaufen');
		try {
			const b = await oidc_verbinden(ansprueche!, locals.benutzer!.id);
			await bild_gleich_holen(b);
			console.log(`[anmeldung] ${b.benutzername} hat das Konto mit dem Anbieter verbunden.`);
		} catch (ursache) {
			await fehler_ins_log('Nicht verbunden', ursache);
			zur_fehlerseite(grund_von(ursache));
		}
		redirect(303, '/einstellungen/anmeldung?verbunden');
	}

	let person;
	try {
		person = await oidc_zulassen(ansprueche!, einladung);
	} catch (ursache) {
		await fehler_ins_log('Nicht zugelassen', ursache);
		zur_fehlerseite(grund_von(ursache));
	}

	// Wen der Anbieter nur durchgewinkt hat, der hat damit noch nichts bewiesen (bestaetigen.ts).
	const { id } = await sitzung_anlegen(person!.id, ansprueche!.refresh_token, ansprueche!.angemeldet_um);
	await bild_gleich_holen(person!);

	aufraeumen();
	sitzungs_cookie_setzen(cookies, url, id);

	console.log(`[anmeldung] ${person!.benutzername} angemeldet.`);
	redirect(303, weiter);
};
