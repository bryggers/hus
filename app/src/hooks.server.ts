import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { isHttpError, isRedirect, json, redirect, type RequestEvent } from '@sveltejs/kit';
import { dev } from '$app/env';
import { HA_APP_SLUG, SCHEIN_BENUTZER } from '$app/env/private';
import { SITZUNGS_COOKIE, WAND, benutzer_nach_namen, benutzer_uebernehmen, fuer_wand, sitzung_gilt, sitzung_pruefen, sitzungs_cookie_setzen, unterwegs_zur_wand, weiter_lesen } from '#lib/server/auth';
import { anmeldung_laden } from '#lib/server/anmeldung';
import { anmeldung_konfig, konfig_der_umgebung } from '#lib/server/anmeldung_konfig';
import { abgleich_wenn_faellig, alle_wenn_faellig } from '#lib/server/abgleich';
import { darf, schluessel_aufloesen } from '#lib/server/api_schluessel';
import { datenbank_schliessen } from '#lib/server/db';
import { alle_programme_trennen } from '#lib/server/ereignisse';
import { ausgesperrt } from '#lib/server/gaeste';
import { abwesend_nachholen } from '#lib/server/abwesend';
import { anfrage_ablehnen, antwort_fuer_ingress, direkte_origin_lesen, ha_benutzer_lesen, ha_benutzer_zulassen, herkunft_pruefen, ingress_konfig, ingress_pfad_pruefen, ist_vertraute_ip, peer_ip_lesen, pfad_mit_basis, seite_im_browser } from '#lib/server/ingress';
import { apps_pruefen, haus_beenden, himmel_sehen, kalender_holen, kalender_nachsehen, kontakte_pruefen, maeher_pruefen, maschinen_pruefen, verbinden, vorhersage_holen, wetter_holen } from '#lib/server/haus';
import { alle_stroeme_schliessen } from '#lib/server/live';
import { alte_momente_weg } from '#lib/server/momente';
import { fuers_log, grund } from '#lib/server/log';
import { metriken_starten } from '#lib/server/metriken';
import { protokoll_aufraeumen } from '#lib/server/protokoll';
import { push_bereit } from '#lib/server/push';
import { datum, uhrzeit } from '#lib/zeit';

const MINUTE = 60_000;

/** Regelmäßig im Hintergrund; ein Fehler steht im Log und hält nichts auf. */
function regelmaessig(was: string, lauf: () => Promise<unknown>, abstand: number, erster = 20_000) {
	const tun = () => void lauf().catch((e) => console.warn(`Hus: ${was} fehlgeschlagen:`, grund(e)));
	setTimeout(tun, erster).unref();
	setInterval(tun, abstand).unref();
}

/** Die Datenbank kann beim Start noch einen Moment brauchen. Bleibt sie weg, bricht der Start ab, und der Container versucht es neu. */
async function geduldig(lauf: () => Promise<unknown>, versuche = 10) {
	for (let n = 1; ; n++) {
		try {
			return await lauf();
		} catch (e) {
			if (n >= versuche) throw e;
			console.warn('Hus: Die Datenbank antwortet noch nicht:', grund(e));
			await new Promise((f) => setTimeout(f, 1500));
		}
	}
}

export const init: ServerInit = async () => {
	// Wirft mit einer Anleitung, wenn niemand hineinkäme.
	konfig_der_umgebung();
	await geduldig(anmeldung_laden);
	const anmeldung = anmeldung_konfig();
	console.log(
		`Hus: Anmeldung ${[anmeldung.lokal && 'mit lokalen Konten', anmeldung.oidc && `über ${anmeldung.oidc.name} (${anmeldung.oidc.issuer})`, ingress_konfig().aktiv && 'über Home Assistant'].filter(Boolean).join(' und ')}.`
	);
	if (!push_bereit()) console.log('Hus: Ohne Mitteilungen, dafür fehlen VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY oder VAPID_SUBJECT.');
	// Manche Pakete von Node bringen nur Englisch mit, dann hieße es „December“.
	if (new Intl.DateTimeFormat('de-DE', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 11, 1))) !== 'Dezember') {
		console.warn('Hus: Diesem Node fehlen die deutschen Sprachdaten (ICU). Monate und Tage erscheinen auf Englisch.');
	}
	// Geht die Datenbank gerade jetzt noch einmal weg, stünde Hus sonst ohne Haus da, bis es jemand neu startet.
	void geduldig(verbinden, Infinity);
	regelmaessig('Kalender lesen', kalender_holen, 60 * MINUTE, 60 * MINUTE);
	regelmaessig('Kalender ansehen', async () => kalender_nachsehen(), MINUTE, MINUTE);
	regelmaessig('Vorhersage lesen', vorhersage_holen, 60 * MINUTE, 60 * MINUTE);
	regelmaessig('Wetter lesen', wetter_holen, 30 * MINUTE, 30 * MINUTE);
	regelmaessig('Sonne im Grundriss', async () => himmel_sehen(), MINUTE / 4, MINUTE / 4);
	regelmaessig('Maschinen', maschinen_pruefen, MINUTE, MINUTE / 2);
	regelmaessig('Mitteilungen nachholen', abwesend_nachholen, MINUTE, MINUTE);
	regelmaessig('Alte Kamerabilder vergessen', async () => alte_momente_weg(), MINUTE, MINUTE);
	regelmaessig('Tür- und Fensterkontakte', kontakte_pruefen, 60 * MINUTE, 30 * MINUTE);
	regelmaessig('Mähroboter', async () => maeher_pruefen(), 5 * MINUTE, 5 * MINUTE);
	regelmaessig('Apps auf dem Apple TV', apps_pruefen, 60 * MINUTE, 60 * MINUTE);
	regelmaessig('Protokoll aufräumen', protokoll_aufraeumen, 24 * 60 * MINUTE);
	metriken_starten();
	// Offene Ereignisströme sofort schließen, sonst wartet der Server beim Beenden auf sie.
	const ende = () => {
		alle_stroeme_schliessen();
		alle_programme_trennen();
	};
	process.once('SIGTERM', ende);
	process.once('SIGINT', ende);
	// Das meldet der Node-Adapter nach der letzten Antwort. So lange bleibt die Leitung: Geht gerade
	// das Schloss auf, soll noch ankommen, ob es geklappt hat. Von selbst endete der Prozess erst,
	// wenn auch Home Assistant auflegt.
	process.once('sveltekit:shutdown' as never, () => {
		haus_beenden();
		void datenbank_schliessen().finally(() => process.exit(0));
	});
};

/** Was niemand abgefangen hat. Ohne die Werte der Abfrage (lib/server/log.ts). */
export const handleError: HandleServerError = ({ kind, error, event }) => {
	// Der Weg, nicht der Pfad: In dem stünden die Token aus /einladung/… und /passwort/….
	if (kind === 'unknown') console.error(`Hus: ${event.request.method} ${event.route.id ?? '?'}: ${fuers_log(error)}`);
};

/** Wege, die ohne Anmeldung erreichbar sein müssen. */
const offen = [
	'/anmelden',
	'/abmelden',
	'/abgemeldet',
	'/einrichten',
	'/einladung',
	'/passwort',
	'/gesundheit',
	'/manifest.webmanifest',
	// SvelteKit liefert den Service Worker unter diesem Namen aus.
	'/service-worker.js'
];

/** Was die Seite selbst abruft. Ohne Sitzung kommt 401 statt der Anmeldeseite, sonst läse sie die als Bild. */
const ABRUFE = ['/gast/frei', '/live', '/strom', '/rueckblick/film', '/einstellungen/pflege', '/benutzerbild/[id]', '/einstellungen/bildschirme/bild/[id]', '/wand/daten', '/wand/bild/[nr]', '/kameras/[id]/bild', '/kameras/[id]/live/[...datei]', '/kameras/[id]/moment/[um]/[nr]', '/maeher/[id]/runde/[am]', '/fernbedienung/bilder/[kennung]'];

/**
 * Mehr gibt es für einen Bildschirm an der Wand nicht (Rolle „Anzeige“): seine Ansicht und nur die pro Gerät geprüften Tipps.
 * Eine Positivliste: Ein neuer Weg ist für ihn zu, bis er hier steht.
 */
const ANZEIGE = [WAND, '/wand/daten', '/wand/bild/[nr]', '/live'];

/** Ein Formular mit Name und Passwort hat ein paar hundert Bytes. Mehr schickt nur, wer angemeldet ist: Könnte es jeder, wäre der Speicher mit ein paar hundert Anfragen zugleich voll. */
const OHNE_ANMELDUNG = 100_000;

/**
 * Eine schreibende Anfrage zählt erst, wenn sie ganz da ist. Wer die Köpfe
 * schickt und den Rest später, gälte sonst noch als angemeldet, nachdem jemand
 * ihn entfernt hat. `false`: zu groß oder unterwegs abgerissen.
 */
async function ganz_da(request: Request, darf_viel: () => Promise<boolean>): Promise<boolean> {
	const leser = request.clone().body?.getReader();
	if (!leser) return true;
	try {
		for (let [laenge, gefragt] = [0, false]; ; ) {
			const { done, value } = await leser.read();
			if (done) return true;
			laenge += value.byteLength;
			if (laenge <= OHNE_ANMELDUNG || gefragt) continue;
			gefragt = true;
			// Ohne `cancel()`: Das wartete auf den Rest, und die Antwort käme nie.
			if (!(await darf_viel())) return false;
		}
	} catch {
		return false;
	}
}

/** Niemand rahmt Hus ein, um einen Tipp auf „Öffnen“ zu stehlen. In Home Assistant steht es unter derselben Adresse im Rahmen, das bleibt erlaubt. */
const SCHUTZ = { 'content-security-policy': "frame-ancestors 'self'", 'x-frame-options': 'SAMEORIGIN', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' };

const bearbeiten: Handle = async ({ event, resolve }) => {
	/*
	 * In Home Assistant geöffnet (lib/server/ingress.ts)? Nur wenn HA_INGRESS=an
	 * UND die Gegenstelle der Supervisor ist, zählen dessen Köpfe.
	 */
	const ingress = ingress_konfig();
	const vertraut = ingress.aktiv && ist_vertraute_ip(peer_ip_lesen(event), ingress.vertraut);
	const basis = vertraut ? ingress_pfad_pruefen(event.request.headers.get('x-ingress-path')) : '';
	event.locals.ingressPfad = basis;

	// Der Weg, den SvelteKit nimmt, und nicht der Pfad: `/%61pi/v1/…` führt auch nach `/api/v1/…`, sieht aber anders aus.
	const weg = event.route.id ?? event.url.pathname;
	const liest = event.request.method === 'GET' || event.request.method === 'HEAD';
	// `/__data.json` nimmt SvelteKit vorher vom Pfad ab; daran erkennt man den Seitenwechsel also nicht.
	const aktion = event.request.headers.get('x-sveltekit-action') === 'true';
	const fertigen = (antwort: Response) => {
		for (const [k, w] of Object.entries(SCHUTZ)) if (!antwort.headers.has(k)) antwort.headers.set(k, w);
		return basis ? antwort_fuer_ingress(antwort, basis, aktion || event.isDataRequest) : antwort;
	};
	const sitzungs_id = event.cookies.get(SITZUNGS_COOKIE);
	const bearer = event.request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
	const angemeldet = async () => !!basis || (!!sitzungs_id && (await sitzung_gilt(sitzungs_id))) || (!!bearer && !!(await schluessel_aufloesen(bearer)));
	if (!liest && !(await ganz_da(event.request, angemeldet))) return json({ fehler: 'Die Anfrage ist zu groß oder kam nicht ganz an.' }, { status: 413 });

	/*
	 * Programme (docs/api.md): `/api/` und `/metrics` gehen nur mit Schlüssel, und
	 * ein Schlüssel öffnet nur sie, keine Seite. Mit Bereich `lesen` nur GET. Er
	 * kommt nicht von selbst mit wie ein Cookie, deshalb braucht es hier keine
	 * Prüfung der Herkunft. Eine Sitzung hilft hier nichts: Ein Kind bekäme sonst
	 * über die Schnittstelle, was ihm die Oberfläche nicht zeigt.
	 */
	// Nur die Anfrage ist öffentlich. Erlauben darf sie ein Erwachsener unter /home-assistant.
	if (weg === '/api/v1/home-assistant') return fertigen(await resolve(event));
	if (weg.startsWith('/api/') || weg === '/metrics') {
		const s = bearer && (await schluessel_aufloesen(bearer));
		if (!s) return json({ fehler: bearer ? 'Dieser Schlüssel gilt nicht (mehr).' : 'Hier geht es nur mit einem Schlüssel. Den gibt es in Hus unter Einstellungen › Technik.' }, { status: 401, headers: { 'www-authenticate': 'Bearer' } });
		if (!darf(s, weg, event.request.method)) return json({ fehler: s.freigaben ? 'Dieser Zugriff ist in Hus nicht freigegeben. Prüfe Einstellungen › Technik › Freigaben.' : 'Dieser Schlüssel darf nur lesen.' }, { status: 403 });
		event.locals.schluessel = s;
		return resolve(event);
	}

	const herkunft = liest ? seite_im_browser(event.request, event.url, basis) : herkunft_pruefen(event.request, event.url, basis);
	if (!herkunft) return fertigen(anfrage_ablehnen(event.request, weg, basis));
	event.locals.herkunft = herkunft;

	if (dev && SCHEIN_BENUTZER) {
		// Lokal (npm run dev): angemeldet ohne Anmeldung. Im gebauten
		// Server ist `dev` falsch, dort greift das nie.
		event.locals.bestaetigt_am = new Date();
		event.locals.benutzer =
			(await benutzer_nach_namen(SCHEIN_BENUTZER)) ??
			(await benutzer_uebernehmen({
				issuer: 'schein',
				sub: SCHEIN_BENUTZER,
				benutzername: SCHEIN_BENUTZER,
				anzeigename: SCHEIN_BENUTZER.charAt(0).toUpperCase() + SCHEIN_BENUTZER.slice(1),
				email: null,
				bild_url: null,
				gruppen: null
			}));
	} else if (sitzungs_id) {
		const ergebnis = await sitzung_pruefen(sitzungs_id);
		if (ergebnis) {
			event.locals.benutzer = ergebnis.benutzer;
			event.locals.bestaetigt_am = ergebnis.bestaetigt_am ?? undefined;
			// Profilbild und Name vom Anbieter, einmal am Tag im Hintergrund.
			abgleich_wenn_faellig(ergebnis.benutzer);
			alle_wenn_faellig();
			// Rollierende Verlängerung: wer die App benutzt, bleibt drin.
			if (ergebnis.verlaengert_bis) sitzungs_cookie_setzen(event.cookies, event.url, sitzungs_id);
		} else {
			event.cookies.delete(SITZUNGS_COOKIE, { path: '/' });
		}
	}

	// In Home Assistant gilt, wen Home Assistant nennt, auch wenn auf dem Gerät noch jemand anders angemeldet war.
	const ha = basis ? ha_benutzer_lesen(event.request.headers) : null;
	if (ha && event.locals.benutzer?.haBenutzerId !== ha.id) {
		event.locals.benutzer = (await ha_benutzer_zulassen(ha, ingress)) ?? undefined;
		event.locals.bestaetigt_am = undefined;
	}

	const ist_offen = offen.some((o) => weg === o || weg.startsWith(`${o}/`));
	if (!event.locals.benutzer && !ist_offen) {
		// Skripte der Seite und Formular-Aktionen bekommen 401 statt einer Umleitung.
		if (!liest || aktion || ABRUFE.includes(weg)) return json({ fehler: 'Nicht angemeldet.' }, { status: 401 });
		// `redirect()` wirft an `fertigen` vorbei, deshalb hier mit Basis.
		const ziel = ha ? `/abgemeldet?ha=${ha.nur_lesen ? 'lesen' : 'wartet'}` : `/anmelden?weiter=${encodeURIComponent(event.url.pathname + event.url.search)}`;
		redirect(303, pfad_mit_basis(basis, ziel));
	}

	if (!ist_offen && weg !== '/gast' && weg !== '/gast/frei' && event.locals.benutzer && ausgesperrt(event.locals.benutzer)) {
		if (!liest || aktion || ABRUFE.includes(weg)) return json({ fehler: 'Hus ist für Gäste gerade zu.' }, { status: 403 });
		redirect(303, pfad_mit_basis(basis, '/gast'));
	}

	if (event.locals.benutzer?.rolle === 'anzeige' && !ist_offen && !(liest && ANZEIGE.includes(weg)) && !(weg === '/wand/schalten' && event.request.method === 'POST')) {
		if (!liest || aktion || ABRUFE.includes(weg)) return json({ fehler: 'Ein Bildschirm sieht nur die Ansicht für die Wand.' }, { status: 403 });
		redirect(303, pfad_mit_basis(basis, WAND));
	}

	/*
	 * Unter welcher Adresse Hus sich kennt, für AdressHinweis.svelte. Leer in der Seitenleiste, dort hülfe keine andere. Bei der App in
	 * Home Assistant dazu, ob dort schon eine eingetragen ist. Ohne ORIGIN kommt sie aus den Kopfzeilen, und dort könnte auch ein
	 * Anführungszeichen stehen.
	 */
	const adresse = basis ? '' : event.url.origin.replace(/["&]/g, encodeURIComponent);
	const ha_app = HA_APP_SLUG ? (direkte_origin_lesen() ? 'eingestellt' : 'leer') : '';
	/* Von wann das ist, was die Seite über das Haus sagt, für Browser, in denen sie danach stehen bleibt (app.html). Die Wand lädt sich auch dort selbst neu. */
	const jetzt = new Date();
	const stand = event.locals.benutzer && weg !== WAND ? `${datum(jetzt, { day: 'numeric', month: 'long' })} um ${uhrzeit(jetzt)} Uhr` : '';
	return fertigen(await resolve(event, { transformPageChunk: ({ html }) => html.replace('%hus.adresse%', () => adresse).replace('%hus.ha_app%', ha_app).replace('%hus.stand%', stand) }));
};

const zur_wand = ({ request, route, url, cookies }: RequestEvent) =>
	request.method === 'GET' && (route.id === WAND || (!!route.id?.startsWith('/anmelden') && (fuer_wand(weiter_lesen(url.searchParams.get('weiter'))) || unterwegs_zur_wand(cookies))));

/**
 * Vor einem Bildschirm an der Wand steht niemand, der „Neu laden“ antippt. Scheitert seine Seite oder der Weg dorthin, etwa
 * weil nach einem Update die Datenbank noch hochfährt, bliebe sonst bis zum nächsten Einschalten ein Fehler stehen. So holt
 * er sie nach einer halben Minute von selbst noch einmal.
 */
export const handle: Handle = async (auftrag) => {
	const { event } = auftrag;
	if (!zur_wand(event)) return bearbeiten(auftrag);
	const nochmal = () => `30;url=${pfad_mit_basis(event.locals.ingressPfad ?? '', WAND)}`;
	try {
		const antwort = await bearbeiten(auftrag);
		if (antwort.status >= 500) antwort.headers.set('refresh', nochmal());
		return antwort;
	} catch (x) {
		if (isRedirect(x) || isHttpError(x)) throw x;
		console.error('[wand]', fuers_log(x));
		return new Response('<!doctype html><meta charset="utf-8"><title>Hus</title><body style="margin:3rem;background:#000;color:#bdbec7;font:2rem system-ui">Hus kommt gerade nicht an seine Daten und versucht es gleich noch einmal.', {
			status: 503,
			// Mit dem Zeichen von SvelteKit, sonst hielte der Service Worker sie für die Seite eines Proxys.
			headers: { ...SCHUTZ, 'x-sveltekit-page': 'true', 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', refresh: nochmal() }
		});
	}
};
