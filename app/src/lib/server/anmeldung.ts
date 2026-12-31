/**
 * Anmeldung aus den Einstellungen: OpenID Connect eintragen, lokale Konten an
 * und aus. Gesichert wird nur, was der Anbieter beantwortet, und nie so, dass
 * die Person davor danach selbst nicht mehr hereinkäme. Das Client-Secret
 * kommt nicht zurück in den Browser.
 */
import { randomBytes } from 'node:crypto';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { OIDC_GRUPPEN_ANZEIGE, OIDC_GRUPPEN_GAST, OIDC_GRUPPEN_PFLEGE } from '$app/env/private';
import { entdecken, nimmt_die_app } from './anbieter';
import { anmeldung_konfig, issuer_glatt, konfig_aus_zeile, konfig_der_umgebung, konfig_setzen, type AnmeldeKonfig, type OidcKonfig } from './anmeldung_konfig';
import { db } from './db';
import { anmeldung, benutzer, sitzung, type AnmeldungZeile, type Benutzer } from './db/schema';
import { EingabeFehler } from './fehler';
import { ingress_konfig } from './ingress';
import { grund } from './log';
import { als_erwachsene } from './personen';
import { fremde_stelle } from './woran';

const zeile = async () => (await db.select().from(anmeldung).where(eq(anmeldung.id, 1)))[0] as AnmeldungZeile | undefined;

/** Beim Start und nach jeder Änderung. */
export async function anmeldung_laden() {
	const z = await zeile();
	konfig_setzen(z && konfig_aus_zeile(z));
	// Vor Fassung 0.2 stand bei den Konten nicht, bei welchem Anbieter sie sind. Es gab nur einen: den aus der Umgebung.
	const einziger = konfig_der_umgebung().oidc;
	if (einziger) await db.update(benutzer).set({ oidcIssuer: issuer_glatt(einziger.issuer) }).where(and(isNotNull(benutzer.oidcSub), isNull(benutzer.oidcIssuer)));
}

/** Für die Einstellungen. */
export async function anmeldung_stand() {
	const z = await zeile();
	const k = anmeldung_konfig();
	return {
		/** `false`: Es gelten die Umgebungsvariablen. */
		eigene: !!z,
		/** Gäbe es ohne die Einstellungen einen Anbieter aus der Umgebung? Dann führt ein Knopf dorthin zurück. */
		umgebung: konfig_der_umgebung().oidc !== null,
		lokal: k.lokal,
		/** LOKALE_KONTEN=an steht über allem, dann lässt sich hier nichts ausschalten. */
		lokal_fest: !!z && !z.lokal && k.lokal,
		oidc: k.oidc && {
			issuer: k.oidc.issuer,
			client_id: k.oidc.client_id,
			mit_secret: !!k.oidc.client_secret,
			name: k.oidc.name,
			scopes: k.oidc.scopes?.join(' ') ?? '',
			anmeldung: k.oidc.anmeldung,
			gruppen: k.oidc.gruppen,
			emails: k.oidc.emails,
			gruppen_kind: k.oidc.gruppen_kind
		}
	};
}

/** Ist die Person bei diesem Anbieter bekannt? */
export const bei_anbieter = (b: Benutzer, k: OidcKonfig | null) => !!k && !!b.oidcSub && b.oidcIssuer === issuer_glatt(k.issuer);

/** Käme sie damit noch herein? Eine Sitzung läuft irgendwann ab. */
function noch_drin(b: Benutzer, k: AnmeldeKonfig) {
	return (k.lokal && !!b.passwortHash) || bei_anbieter(b, k.oidc) || (ingress_konfig().aktiv && !!b.haBenutzerId);
}

export type OidcEingabe = {
	issuer: string;
	client_id: string;
	/** `null`: das bisherige behalten. Leer: keins, nur PKCE. */
	client_secret: string | null;
	name: string;
	scopes: string;
	anmeldung: 'eingeladen' | 'alle';
	gruppen: string[];
	emails: string[];
	gruppen_kind: string[];
};

function issuer_lesen(roh: string): string {
	const t = roh.trim();
	try {
		// Manche Anbieter nennen nur die Adresse des Dokuments.
		const u = new URL((/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`).replace(/\/\.well-known\/openid-configuration$/, '/'));
		if ((u.protocol === 'https:' || u.protocol === 'http:') && u.hostname && !u.username && !u.password && !u.search && !u.hash) return u.href;
	} catch {
		// unten
	}
	throw new EingabeFehler('Bitte die Adresse des Anbieters angeben, etwa https://auth.example.net/application/o/hus/.');
}

/** Fragt den Anbieter, ob es ihn gibt, ob er kann, was Hus braucht, und ob er Hus kennt. Gibt seine eigene Schreibweise zurück. */
export async function anbieter_pruefen(k: Pick<OidcKonfig, 'issuer' | 'client_id' | 'client_secret'>): Promise<{ issuer: string }> {
	// Mit und ohne Schrägstrich am Ende sind zwei Adressen, und jeder Anbieter will es anders.
	const versuche = [k.issuer, k.issuer.endsWith('/') ? k.issuer.replace(/\/+$/, '') : `${k.issuer}/`];
	let letzter: unknown;
	for (const issuer of versuche) {
		try {
			const c = await entdecken({ ...k, issuer }, { timeout: 8 });
			const m = c.serverMetadata();
			if (!m.authorization_endpoint || !m.token_endpoint) throw new EingabeFehler('Dieser Anbieter nennt keine Adresse zum Anmelden.', 422);
			if (m.code_challenge_methods_supported && !m.code_challenge_methods_supported.includes('S256')) throw new EingabeFehler('Dieser Anbieter kann kein PKCE (S256), das braucht Hus.', 422);
			if (!(await nimmt_die_app({ ...k, issuer }, c))) throw new EingabeFehler(k.client_secret ? 'Der Anbieter kennt diese Client-ID nicht, oder das Client-Secret stimmt nicht.' : 'Der Anbieter kennt diese Client-ID nicht, oder er verlangt ein Client-Secret.', 422);
			return { issuer: m.issuer };
		} catch (e) {
			if (e instanceof EingabeFehler) throw e;
			letzter = e;
		}
	}
	console.warn(`[anmeldung] ${k.issuer} nicht gefunden:`, grund(letzter));
	if (fremde_stelle(letzter)) throw new EingabeFehler('Hus kennt die Stelle nicht, die das Zertifikat dieses Anbieters ausgestellt hat. Bei einer eigenen hilft NODE_EXTRA_CA_CERTS, siehe Anleitung.', 422);
	throw new EingabeFehler('Unter dieser Adresse antwortet kein OpenID-Connect-Anbieter. Der Server von Hus muss ihn erreichen, nicht nur dein Browser.', 422);
}

/** Den Anbieter zu fragen dauert. Wer inzwischen nicht mehr dazugehört, trägt auch nichts mehr ein. */
async function schreiben(w: Partial<typeof anmeldung.$inferInsert>, von: Benutzer) {
	const werte = { ...w, geaendertVon: von.id, geaendertAm: new Date() };
	await als_erwachsene(von.id, (tx) => tx.insert(anmeldung).values({ id: 1, ...werte }).onConflictDoUpdate({ target: anmeldung.id, set: werte }));
	await anmeldung_laden();
}

/** Der bisherige Stand als Zeile, damit das Ändern einer Sache die andere nicht verliert. */
function als_zeile(k: AnmeldeKonfig): Partial<typeof anmeldung.$inferInsert> {
	const o = k.oidc;
	return {
		issuer: o?.issuer ?? null,
		clientId: o?.client_id ?? null,
		clientSecret: o?.client_secret ?? null,
		name: o?.name ?? null,
		scopes: o?.scopes?.join(' ') ?? null,
		neue: o?.anmeldung ?? 'eingeladen',
		gruppen: o?.gruppen ?? [],
		emails: o?.emails ?? [],
		gruppenKind: o?.gruppen_kind ?? [],
		lokal: k.lokal
	};
}

const AUSGESPERRT = 'Danach kämst du selbst nicht mehr herein.';

export async function oidc_sichern(e: OidcEingabe, von: Benutzer) {
	const alt = anmeldung_konfig();
	const client_id = e.client_id.trim();
	if (!client_id) throw new EingabeFehler('Bitte die Client-ID angeben. Sie steht beim Anbieter neben Hus.');
	const gewollt = issuer_lesen(e.issuer);
	const gleicher = !!alt.oidc && issuer_glatt(alt.oidc.issuer).replace(/\/$/, '') === gewollt.replace(/\/$/, '');
	// Das alte Secret geht nur an den, der es ausgestellt hat.
	if (e.client_secret === null && alt.oidc?.client_secret && !(gleicher && alt.oidc.client_id === client_id)) {
		throw new EingabeFehler('Für einen anderen Anbieter oder eine andere Client-ID bitte auch das Client-Secret eingeben.');
	}
	const client_secret = e.client_secret === null ? alt.oidc?.client_secret : e.client_secret.trim() || undefined;
	const scopes = e.scopes.split(/[\s,]+/).filter(Boolean);
	if (scopes.length && !scopes.includes('openid')) throw new EingabeFehler('Unter den Scopes muss „openid“ sein.');
	const { issuer } = await anbieter_pruefen({ issuer: gewollt, client_id, client_secret });

	const neu: AnmeldeKonfig = {
		...alt,
		oidc: { issuer, client_id, client_secret, name: e.name.trim().slice(0, 40) || 'SSO', scopes: scopes.length ? scopes : undefined, anmeldung: e.anmeldung, gruppen: e.gruppen, emails: e.emails.map((x) => x.toLowerCase()), gruppen_kind: e.gruppen_kind, gruppen_anzeige: alt.oidc?.gruppen_anzeige ?? OIDC_GRUPPEN_ANZEIGE, gruppen_pflege: alt.oidc?.gruppen_pflege ?? OIDC_GRUPPEN_PFLEGE, gruppen_gast: alt.oidc?.gruppen_gast ?? OIDC_GRUPPEN_GAST }
	};
	if (!noch_drin(von, neu)) throw new EingabeFehler(`${AUSGESPERRT} Bei einem anderen Anbieter kennt Hus dein Konto noch nicht. Schalte zuerst die Anmeldung mit Passwort ein und lege unter „Konto“ eins fest.`, 409);
	await schreiben(als_zeile(neu), von);
	// Refresh-Tokens gehören zum alten Anbieter und gingen sonst an den neuen.
	if (!gleicher || alt.oidc?.client_id !== client_id) await db.update(sitzung).set({ refreshToken: null }).where(isNotNull(sitzung.refreshToken));
	console.log(`[anmeldung] ${von.benutzername} hat OpenID Connect eingerichtet (${issuer}).`);
	return { issuer };
}

export async function oidc_entfernen(von: Benutzer) {
	const neu: AnmeldeKonfig = { oidc: null, lokal: true };
	if (!noch_drin(von, neu)) throw new EingabeFehler(`${AUSGESPERRT} Schalte zuerst die Anmeldung mit Passwort ein und lege unter „Konto“ eins fest.`, 409);
	await schreiben(als_zeile(neu), von);
	await db.update(sitzung).set({ refreshToken: null }).where(isNotNull(sitzung.refreshToken));
	console.log(`[anmeldung] ${von.benutzername} hat OpenID Connect ausgeschaltet.`);
}

export async function lokal_schalten(an: boolean, von: Benutzer) {
	const alt = anmeldung_konfig();
	if (!an && !alt.oidc) throw new EingabeFehler('Ohne OpenID Connect geht es nur mit Passwort.', 409);
	const neu = { ...alt, lokal: an };
	if (!an && !noch_drin(von, neu)) throw new EingabeFehler(`${AUSGESPERRT} Verbinde zuerst dein Konto mit ${alt.oidc?.name}.`, 409);
	await schreiben(als_zeile(neu), von);
	console.log(`[anmeldung] ${von.benutzername} hat die Anmeldung mit Passwort ${an ? 'ein' : 'aus'}geschaltet.`);
}

/** Was in den Einstellungen steht, vergessen: Es gelten wieder OIDC_* und LOKALE_KONTEN. */
export async function anmeldung_zuruecksetzen(von: Benutzer) {
	const neu = konfig_der_umgebung();
	if (!noch_drin(von, neu)) throw new EingabeFehler(AUSGESPERRT, 409);
	const wechsel = anmeldung_konfig().oidc?.issuer !== neu.oidc?.issuer;
	await als_erwachsene(von.id, (tx) => tx.delete(anmeldung).where(eq(anmeldung.id, 1)));
	await anmeldung_laden();
	if (wechsel) await db.update(sitzung).set({ refreshToken: null }).where(isNotNull(sitzung.refreshToken));
	console.log(`[anmeldung] ${von.benutzername} hat die Anmeldung auf die Umgebung zurückgestellt.`);
}

/* ------------------------------------------------------------------ */
/* Das eigene Konto verbinden                                           */
/* ------------------------------------------------------------------ */

const VERBINDEN_MS = 10 * 60_000;
/** Wer gerade zum Anbieter unterwegs ist, um sein Konto zu verbinden. Ein Prozess, also reicht der Speicher. */
const unterwegs = new Map<string, { wer: string; bis: number }>();

/** Gibt den Beleg, der im Cookie mitreist. Bestätigt hat die Person es vorher (bestaetigen.ts). */
export function verbinden_beginnen(b: Benutzer): string {
	if (!anmeldung_konfig().oidc) throw new EingabeFehler('OpenID Connect ist nicht eingerichtet.');
	const jetzt = Date.now();
	for (const [k, v] of unterwegs) if (v.bis < jetzt) unterwegs.delete(k);
	const beleg = randomBytes(24).toString('base64url');
	unterwegs.set(beleg, { wer: b.id, bis: jetzt + VERBINDEN_MS });
	return beleg;
}

/** Gilt einmal, und nur für dieselbe Person. */
export function verbinden_einloesen(beleg: string, b: Benutzer | undefined): boolean {
	const u = unterwegs.get(beleg);
	unterwegs.delete(beleg);
	return !!u && !!b && u.wer === b.id && u.bis >= Date.now();
}

/** Erwachsene, die nach dem Ausschalten der Passwörter nicht mehr hereinkämen, für einen Hinweis. */
export async function nur_mit_passwort(): Promise<string[]> {
	const k = anmeldung_konfig().oidc;
	const l = await db.select().from(benutzer).where(and(isNull(benutzer.entferntAm), isNotNull(benutzer.passwortHash)));
	return l.filter((b) => !bei_anbieter(b, k)).map((b) => b.anzeigename);
}
