/**
 * Anmeldung per OpenID Connect und die Sitzungen von Hus.
 *
 * Hus spricht den Anbieter selbst an (Authorization Code mit PKCE),
 * statt hinter einem Proxy zu stehen: Es nutzt die Identität inhaltlich,
 * die Home-Screen-App braucht lange, selbst gesteuerte Sitzungen, und wer
 * angemeldet ist, muss das Licht auch schalten können, wenn der Anbieter
 * gerade nicht antwortet (docs/architektur.md, „Anmeldung“).
 * Lokale Konten (lib/server/passwort.ts) landen in denselben Sitzungen.
 */
import { createHash } from 'node:crypto';
import * as oidc from 'openid-client';
import { OIDC_ANZEIGE_FLOW } from '$app/env/private';
import { and, eq, sql } from 'drizzle-orm';
import type { Cookies } from '@sveltejs/kit';
import { db } from './db';
import { benutzer, pushAnmeldung, sitzung } from './db/schema';
import type { Benutzer } from './db/schema';
import { beim_anbieter, hole_konfiguration, neuer_state, nicht_erreicht, oidc_konfig, scopes_waehlen } from './anbieter';
import { anmeldung_konfig, issuer_glatt } from './anmeldung_konfig';
import { AnmeldeFehler } from './anmeldefehler';
import { stroeme_schliessen } from './live';
import { einzeilig, grund } from './log';

export const SITZUNGS_COOKIE = 'hus_sitzung';
/** 90 Tage, bei Benutzung verlängert. Wer angemeldet ist, bleibt es, auch wenn der Anbieter gerade nicht erreichbar ist. */
export const SITZUNGSDAUER_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * Cookies nur über HTTPS schicken, wenn die Anfrage über HTTPS kam. So
 * geht ein erster Start unter http://<adresse>:3000, und hinter einem
 * TLS-Proxy (ORIGIN=https://…) bleibt `secure` an.
 */
export function cookie_optionen(url: URL, max_age_s: number) {
	return {
		path: '/',
		httpOnly: true,
		secure: url.protocol === 'https:',
		sameSite: 'lax' as const,
		maxAge: max_age_s
	};
}

export function sitzungs_cookie_setzen(cookies: Cookies, url: URL, id: string) {
	cookies.set(SITZUNGS_COOKIE, id, cookie_optionen(url, SITZUNGSDAUER_MS / 1000));
}

/* ------------------------------------------------------------------ */
/* OIDC                                                                */
/* ------------------------------------------------------------------ */

/**
 * Schritt 1: Wohin schicken wir den Browser? `neu`: Der Anbieter soll noch
 * einmal fragen, wer davorsitzt, auch wenn dort noch jemand angemeldet ist.
 * `versuch`: der wievielte, wenn der Anbieter nicht alle Scopes erlaubt (anbieter.ts).
 */
export async function anmeldung_beginnen(rueckruf_url: string, { neu = false, versuch = 0 } = {}) {
	const konfig = await hole_konfiguration();
	const code_verifier = oidc.randomPKCECodeVerifier();
	const code_challenge = await oidc.calculatePKCECodeChallenge(code_verifier);
	const state = neuer_state(versuch);

	const ziel = oidc.buildAuthorizationUrl(konfig, {
		redirect_uri: rueckruf_url,
		scope: scopes_waehlen(oidc_konfig(), konfig.serverMetadata().scopes_supported, versuch),
		code_challenge,
		code_challenge_method: 'S256',
		state,
		...(neu ? { prompt: 'login', max_age: '0' } : {})
	});

	return { ziel: ziel.href, code_verifier, state };
}

/** Die Ansicht für die Wand. Wer sich für sie anmeldet, hat vielleicht weder Tastatur noch Maus. */
export const WAND = '/wand';
export const fuer_wand = (weiter: string): boolean => new URL(weiter, 'http://hus').pathname === WAND;
/**
 * Bleibt ein Bildschirm beim Anbieter hängen und meldet ihn jemand erst Stunden später an, sind State und Ziel verfallen.
 * Dass er einer ist, muss Hus dann trotzdem noch wissen: Sonst stünde dort „Zu lange gewartet“, und niemand tippt es weg.
 */
const WAND_COOKIE = 'hus_wand';
export const wand_merken = (cookies: Cookies, url: URL, ja: boolean) => (ja ? cookies.set(WAND_COOKIE, '1', cookie_optionen(url, SITZUNGSDAUER_MS / 1000)) : cookies.delete(WAND_COOKIE, { path: '/' }));
export const unterwegs_zur_wand = (cookies: Cookies): boolean => cookies.get(WAND_COOKIE) === '1';

/**
 * Antwortet der Anbieter jetzt? Hus kennt seine Adressen noch von vorhin und schickte den Browser auch zu einem, der gerade
 * weg ist. Dort bliebe ein Bildschirm auf der Fehlerseite des Browsers stehen. Wirft wie `hole_konfiguration`.
 */
export async function anbieter_antwortet() {
	const issuer = oidc_konfig().issuer.replace(/\/$/, '');
	try {
		const a = await fetch(`${issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(5000), redirect: 'follow' });
		await a.body?.cancel();
		if (!a.ok) throw new Error(`HTTP ${a.status}`);
	} catch (ursache) {
		throw nicht_erreicht(`${issuer} antwortet gerade nicht`, ursache);
	}
}

/**
 * Ohne Tastatur kann sich ein Bildschirm nirgends anmelden. Manche Anbieter haben dafür einen eigenen Weg, der das Gerät an
 * seiner Adresse erkennt (OIDC_ANZEIGE_FLOW, docs/installation.md). Der geht dem eigentlichen voraus und schickt danach
 * dorthin weiter. Wen er nicht kennt, den lässt er durch, und der meldet sich an wie sonst.
 */
export function ueber_den_flow(ziel: string, flow: string | undefined = OIDC_ANZEIGE_FLOW): string {
	if (!flow) return ziel;
	const [z, f] = [new URL(ziel), new URL(flow)];
	// Nur beim selben Anbieter: Sonst ginge die Anmeldung an jemand anderen.
	if (z.origin !== f.origin) {
		console.warn(`[anmeldung] OIDC_ANZEIGE_FLOW zeigt auf ${f.origin}, der Anbieter ist ${z.origin}. Er bleibt ungenutzt.`);
		return ziel;
	}
	f.searchParams.set('next', z.pathname + z.search);
	return f.href;
}

/**
 * Kündigt der Anbieter an, dass er sagt, wann sich jemand angemeldet hat
 * (`auth_time`)? Steht in seiner eigenen Auskunft und nicht in der Adresse, die
 * unterwegs im Browser jemand kürzen könnte. Erreicht Hus ihn gerade nicht, gilt ja.
 */
export const anbieter_nennt_zeit = async (): Promise<boolean> => {
	try {
		return (await hole_konfiguration()).serverMetadata().claims_supported?.includes('auth_time') ?? false;
	} catch {
		return true;
	}
};

/** Schritt 2: Der Anbieter schickt zurück, wir holen die Ansprüche ab. */
export async function anmeldung_abschliessen(aktuelle_url: URL, code_verifier: string, erwarteter_state: string) {
	const k = oidc_konfig();
	const { konfig, tokens } = await beim_anbieter(async (konfig) => ({
		konfig,
		tokens: await oidc.authorizationCodeGrant(konfig, aktuelle_url, { pkceCodeVerifier: code_verifier, expectedState: erwarteter_state })
	}));

	let roh = tokens.claims() as Record<string, unknown> | undefined;
	if (!roh?.sub) throw new AnmeldeFehler('unbekannt', 'Der Anbieter hat kein sub geliefert.');
	// Manche Anbieter legen Name, E-Mail oder Gruppen nur in die Userinfo.
	let unvollstaendig = false;
	if (!roh.preferred_username || !roh.name || !('groups' in roh)) {
		try {
			roh = { ...(await oidc.fetchUserInfo(konfig, tokens.access_token, String(roh.sub))), ...roh };
		} catch (ursache) {
			unvollstaendig = true;
			console.error('[anmeldung] Userinfo nicht abrufbar, weiter mit dem ID-Token:', grund(ursache));
		}
	}

	// Trug inzwischen jemand einen anderen Anbieter ein, wäre dieselbe Kennung dort jemand Fremdes.
	if (oidc_konfig() !== k) throw new AnmeldeFehler('abgelaufen', 'Der Anbieter wurde während der Anmeldung gewechselt.');
	return {
		...ansprueche_lesen(roh),
		unvollstaendig,
		issuer: issuer_glatt(k.issuer),
		refresh_token: tokens.refresh_token ?? null,
		/** Wann sich die Person beim Anbieter wirklich angemeldet hat, nicht wann er sie zuletzt durchgewinkt hat. `null`: Er sagt es nicht. */
		angemeldet_um: typeof roh.auth_time === 'number' ? new Date(Math.min(Date.now(), roh.auth_time * 1000)) : null
	};
}

/**
 * Eine Person beim Anbieter. `sub` allein genügt nicht: Unter einem anderen `issuer` wäre
 * dieselbe jemand Fremdes. `unvollstaendig`: Er wollte noch etwas sagen, vielleicht die
 * Gruppen, und war gestört.
 */
export type Ansprueche = ReturnType<typeof ansprueche_lesen> & { issuer: string; unvollstaendig?: boolean };

/** Aus ID-Token oder Userinfo das, was Hus vom Benutzer braucht. */
export function ansprueche_lesen(a: Record<string, unknown>) {
	const sub = String(a.sub);
	const vorname = typeof a.given_name === 'string' ? a.given_name : null;
	return {
		sub,
		// Beide stehen auch im Log.
		benutzername: einzeilig(String(a.preferred_username ?? a.email ?? sub), 120),
		anzeigename: einzeilig(String(a.name ?? vorname ?? a.preferred_username ?? 'Unbekannt'), 120),
		email: typeof a.email === 'string' && a.email ? a.email : null,
		/** Nur ein ausdrückliches `false` zählt als unbestätigt. Manche schicken es als Text. */
		email_bestaetigt: String(a.email_verified) !== 'false',
		/** `null`: Er nennt keine. Das ist etwas anderes, als in keiner zu sein. */
		gruppen: Array.isArray(a.groups) ? a.groups.map(String) : typeof a.groups === 'string' ? [a.groups] : null,
		bild_url: bild_aus_anspruch(a.picture)
	};
}

/**
 * `picture` fehlt bei vielen Anbietern oder Konten – dann bleibt es bei
 * der Initiale oder einem eigenen Bild. Nur http(s) kommt durch, damit
 * nichts anderes (data:, javascript:) abgerufen wird.
 */
function bild_aus_anspruch(wert: unknown): string | null {
	if (typeof wert !== 'string' || wert.trim() === '') return null;
	try {
		const url = new URL(wert);
		return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
	} catch {
		return null;
	}
}

/** War er gestört, gilt weiter, was er zuletzt sagte. Nennt er sonst keine, gilt auch das: Dass jemand zu wenig sieht, fällt auf, zu viel nicht. */
const gruppen_neu = (a: Pick<Ansprueche, 'gruppen' | 'unvollstaendig'>) => (a.gruppen || !a.unvollstaendig ? { gruppen: a.gruppen } : {});

/**
 * Legt eine Person mit diesem sub an oder frischt sie auf. Der Anbieter
 * führt Name, E-Mail und Bild; Hus hält eine Kopie für die
 * Fremdschlüssel. Wer hinein darf, entscheidet vorher lib/server/konten.ts.
 */
export async function benutzer_uebernehmen(
	ansprueche: Pick<Ansprueche, 'issuer' | 'sub' | 'benutzername' | 'anzeigename' | 'email' | 'bild_url' | 'gruppen' | 'unvollstaendig'>,
	verbindung: Pick<typeof db, 'insert'> = db,
	/** Nur für ein neues Konto; ein vorhandenes behält seine Rolle. */
	rolle: Benutzer['rolle'] = 'alles'
): Promise<Benutzer> {
	const [eintrag] = await verbindung
		.insert(benutzer)
		.values({
			oidcIssuer: ansprueche.issuer,
			oidcSub: ansprueche.sub,
			benutzername: ansprueche.benutzername,
			anzeigename: ansprueche.anzeigename,
			email: ansprueche.email,
			bildUrl: ansprueche.bild_url,
			gruppen: ansprueche.gruppen,
			rolle,
			zuletztGesehenAm: new Date()
		})
		.onConflictDoUpdate({
			target: [benutzer.oidcIssuer, benutzer.oidcSub],
			set: {
				// Mit einem Passwort ist der Name das, womit sich die Person anmeldet: Den ändert kein Anbieter.
				benutzername: sql`case when ${benutzer.passwortHash} is null then ${ansprueche.benutzername} else ${benutzer.benutzername} end`,
				anzeigename: sql`case when ${benutzer.rolle} = 'anzeige' then ${benutzer.anzeigename} else ${ansprueche.anzeigename} end`,
				email: ansprueche.email,
				// Auch null wird geschrieben: Entfernt der Anbieter das Bild,
				// verschwindet es hier mit der nächsten Anmeldung.
				bildUrl: ansprueche.bild_url,
				...gruppen_neu(ansprueche),
				zuletztGesehenAm: new Date()
			}
		})
		.returning();

	return eintrag;
}

/**
 * Ein vorhandenes Konto meldet sich künftig auch über den Anbieter an. Den
 * Benutzernamen behält es. Gehört diese Identität schon jemand anderem in Hus,
 * bleibt alles, wie es ist, außer die Person wurde entfernt.
 */
export async function oidc_verbinden(a: Pick<Ansprueche, 'issuer' | 'sub' | 'anzeigename' | 'email' | 'bild_url' | 'gruppen'>, benutzer_id: string): Promise<Benutzer> {
	return db.transaction(async (tx) => {
		const [andere] = await tx
			.select()
			.from(benutzer)
			.where(and(eq(benutzer.oidcIssuer, a.issuer), eq(benutzer.oidcSub, a.sub)))
			.for('update');
		if (andere && andere.id !== benutzer_id) {
			if (!andere.entferntAm) throw new AnmeldeFehler('vergeben', `Diese Identität gehört in Hus schon zu ${andere.benutzername}.`);
			await tx.update(benutzer).set({ oidcIssuer: null, oidcSub: null }).where(eq(benutzer.id, andere.id));
		}
		const [b] = await tx
			.update(benutzer)
			.set({ oidcIssuer: a.issuer, oidcSub: a.sub, anzeigename: a.anzeigename, email: a.email, bildUrl: a.bild_url, gruppen: a.gruppen })
			.where(eq(benutzer.id, benutzer_id))
			.returning();
		if (!b) throw new AnmeldeFehler('unbekannt', 'Dieses Konto gibt es nicht mehr.');
		return b;
	});
}

/** Für die Schein-Anmeldung in `npm run dev` (hooks.server.ts). */
export async function benutzer_nach_namen(name: string): Promise<Benutzer | null> {
	const [b] = await db.select().from(benutzer).where(eq(benutzer.benutzername, name)).limit(1);
	return b ?? null;
}

/* ------------------------------------------------------------------ */
/* Sitzungen                                                           */
/* ------------------------------------------------------------------ */

/**
 * In der Datenbank steht nur der Hash der Sitzungs-ID, wie bei den
 * Schlüsseln: Wer eine Sicherung liest oder ein Log mit einer gescheiterten
 * Abfrage, kann sich damit nicht anmelden.
 */
export const sitzungs_hash = (id: string) => createHash('sha256').update(id).digest('hex');

export async function sitzung_anlegen(
	benutzer_id: string,
	refresh_token: string | null = null,
	bestaetigt_am: Date | null = new Date(),
	schreiben: Pick<typeof db, 'insert'> = db
): Promise<{
	id: string;
	laeuft_ab_am: Date;
}> {
	const id = crypto.randomUUID() + crypto.randomUUID().replaceAll('-', '');
	const laeuft_ab_am = new Date(Date.now() + SITZUNGSDAUER_MS);
	await schreiben
		.insert(sitzung)
		.values({ id: sitzungs_hash(id), benutzerId: benutzer_id, laeuftAbAm: laeuft_ab_am, refreshToken: refresh_token, bestaetigtAm: bestaetigt_am });
	return { id, laeuft_ab_am };
}

/** Eben hat sich gezeigt, dass es wirklich die Person ist (bestaetigen.ts). */
export const sitzung_bestaetigen = (sitzungs_id: string, wann = new Date()) => db.update(sitzung).set({ bestaetigtAm: wann }).where(eq(sitzung.id, sitzungs_hash(sitzungs_id)));

const TAG_MS = 24 * 60 * 60 * 1000;
/** Wie lange die Sitzung schon nicht mehr verlängert wurde. */
const steht_seit = (bis: Date) => Date.now() + SITZUNGSDAUER_MS - bis.getTime();

/** Bis wann sie gilt, ohne sie zu verlängern. `null`: gar nicht mehr. */
async function gilt_bis(sitzungs_id: string): Promise<Date | null> {
	const [z] = await db
		.select({ bis: sitzung.laeuftAbAm, entfernt: benutzer.entferntAm })
		.from(sitzung)
		.innerJoin(benutzer, eq(sitzung.benutzerId, benutzer.id))
		.where(eq(sitzung.id, sitzungs_hash(sitzungs_id)));
	return z && !z.entfernt && z.bis.getTime() > Date.now() ? z.bis : null;
}
export const sitzung_gilt = async (sitzungs_id: string): Promise<boolean> => (await gilt_bis(sitzungs_id)) !== null;

/**
 * Bleibt eine offene Seite verbunden? Hier verlängert sich nichts, denn das Cookie bekäme
 * davon nichts mit. Ist es Zeit dafür, endet der Strom, und der Browser holt sich beim
 * Wiederkommen beides neu: Sonst flöge ein Tablet nach 90 Tagen heraus. Das ist erst einen
 * Tag nach `sitzung_pruefen()` so weit: Wer nebenbei etwas abruft, wie die Wand jede Minute,
 * ist dann längst verlängert, und sein Strom reißt nie. `offen_seit`: Einer von heute bleibt.
 * Ließe sich das Verlängern gerade nicht aufschreiben, begänne er sonst alle zwei Sekunden von vorn.
 */
export async function strom_darf_bleiben(sitzungs_id: string, offen_seit = 0): Promise<boolean> {
	const bis = await gilt_bis(sitzungs_id);
	return !!bis && (steht_seit(bis) < 2 * TAG_MS || Date.now() - offen_seit < TAG_MS);
}

/**
 * Prüft die Sitzung und verlängert sie, höchstens einmal am Tag. So läuft sie erst nach
 * 90 Tagen ohne Benutzung ab, egal wann man zuletzt da war.
 */
export async function sitzung_pruefen(
	sitzungs_id: string
): Promise<{ benutzer: Benutzer; bestaetigt_am: Date | null; verlaengert_bis?: Date } | null> {
	const hash = sitzungs_hash(sitzungs_id);
	const treffer = await db
		.select({ sitzung, benutzer })
		.from(sitzung)
		.innerJoin(benutzer, eq(sitzung.benutzerId, benutzer.id))
		.where(eq(sitzung.id, hash))
		.limit(1);

	if (treffer.length === 0) return null;

	const eintrag = treffer[0];
	// Aus dem Haushalt entfernt: lib/server/personen.ts löscht die
	// Sitzungen ohnehin, das hier sperrt auch eine, die dabei durchrutscht.
	if (eintrag.sitzung.laeuftAbAm.getTime() < Date.now() || eintrag.benutzer.entferntAm) {
		await db.delete(sitzung).where(eq(sitzung.id, hash));
		return null;
	}

	if (steht_seit(eintrag.sitzung.laeuftAbAm) > TAG_MS) {
		const neu = new Date(Date.now() + SITZUNGSDAUER_MS);
		// Scheitert das, etwa auf voller Platte, gilt die Anmeldung trotzdem weiter.
		const ging = await db.update(sitzung).set({ laeuftAbAm: neu }).where(eq(sitzung.id, hash)).then(() => true, () => false);
		if (ging) return { benutzer: eintrag.benutzer, bestaetigt_am: eintrag.sitzung.bestaetigtAm, verlaengert_bis: neu };
	}

	return { benutzer: eintrag.benutzer, bestaetigt_am: eintrag.sitzung.bestaetigtAm };
}

/**
 * Abmelden: Sitzung löschen und ihr Refresh-Token beim
 * Anbieter widerrufen, wenn er dafür einen Endpunkt nennt. Der Widerruf
 * ist ein Versuch – ist der Anbieter nicht erreichbar, ist die Sitzung
 * trotzdem weg.
 */
export async function sitzung_beenden(sitzungs_id: string) {
	const hash = sitzungs_hash(sitzungs_id);
	const [weg] = await db
		.delete(sitzung)
		.where(eq(sitzung.id, hash))
		.returning({ refreshToken: sitzung.refreshToken });
	// Auf einem abgemeldeten Gerät steht nicht mehr, dass zu Hause ein Tor offen ist.
	await db.delete(pushAnmeldung).where(eq(pushAnmeldung.sitzung, hash));
	await widerrufen(weg?.refreshToken);
}

/**
 * Überall abmelden, etwa weil ein Gerät weg ist. Alle auf einmal, und erst
 * danach werden die Refresh-Tokens beim Anbieter widerrufen: Antwortet der nicht,
 * darf das verlorene Gerät nicht so lange weitermachen.
 */
export async function sitzungen_beenden(benutzer_id: string): Promise<number> {
	const l = await db.delete(sitzung).where(eq(sitzung.benutzerId, benutzer_id)).returning({ id: sitzung.id, refreshToken: sitzung.refreshToken });
	for (const s of l) stroeme_schliessen(s.id);
	await db.delete(pushAnmeldung).where(eq(pushAnmeldung.benutzerId, benutzer_id));
	void Promise.all(l.map((s) => widerrufen(s.refreshToken)));
	return l.length;
}

async function widerrufen(refresh_token: string | null | undefined) {
	if (!refresh_token || !anmeldung_konfig().oidc) return;
	try {
		if (!(await hole_konfiguration()).serverMetadata().revocation_endpoint) return;
		await Promise.race([
			beim_anbieter((konfig) => oidc.tokenRevocation(konfig, refresh_token, { token_type_hint: 'refresh_token' })),
			new Promise((_, nein) => setTimeout(() => nein(new Error('keine Antwort nach 3 s')), 3000))
		]);
	} catch (ursache) {
		console.error('[abmelden] Refresh-Token nicht widerrufen:', grund(ursache));
	}
}

/**
 * Wohin nach der Anmeldung: nur ein Pfad in Hus, nie eine fremde
 * Adresse. "//host" und "/\host" wären für den Browser eine, und
 * "/<Tab>/host" auch: Steuerzeichen lässt er einfach weg.
 */
export function weiter_lesen(wert: string | null | undefined, standard = '/'): string {
	if (!wert || !wert.startsWith('/') || /^\/[/\\]/.test(wert) || /[\x00-\x1f\x7f]/.test(wert)) return standard;
	return wert;
}
