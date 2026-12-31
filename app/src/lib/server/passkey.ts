/**
 * Face ID für Schloss und Tor, als Passkey (WebAuthn). Wer aufschließen
 * will, bekommt eine einmalige Aufgabe, die genau zu diesem Handgriff
 * gehört; das Gerät unterschreibt sie erst nach Face ID, Touch ID oder
 * Code. Ein offen liegendes, entsperrtes iPhone genügt damit nicht.
 *
 * Vor dem ersten Passkey fragt Hus nach dem Passwort oder einer neuen
 * Anmeldung (bestaetigen.ts), und er entsteht auf dem Gerät selbst: Per QR-Code
 * ließe er sich sonst von einem offen liegenden iPhone aus auf ein fremdes
 * legen. Für jeden weiteren muss ein vorhandener zustimmen. Anlegen und
 * Entfernen stehen im Protokoll.
 */
import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
	type AuthenticationResponseJSON,
	type RegistrationResponseJSON
} from '@simplewebauthn/server';
import { and, eq, isNotNull, isNull, or } from 'drizzle-orm';
import { passkey_geht } from '#lib/geraet';
import { sitzungen_beenden } from './auth';
import { db } from './db';
import { benutzer, passkey, type Benutzer } from './db/schema';
import { EingabeFehler } from './fehler';
import { grund } from './log';
import { person, protokollieren } from './protokoll';

export type Beweis = { antwort: AuthenticationResponseJSON; herkunft: string };

const GILT_MS = 90_000;
/** Offene Aufgaben: Person und Zweck → Aufgabe. Ein Prozess, also reicht der Speicher. */
const aufgaben = new Map<string, { aufgabe: string; bis: number }>();
const platz = (benutzer_id: string, zweck: string) => `${benutzer_id}|${zweck}`;

function merken(benutzer_id: string, zweck: string, aufgabe: string) {
	const jetzt = Date.now();
	for (const [k, v] of aufgaben) if (v.bis < jetzt) aufgaben.delete(k);
	aufgaben.set(platz(benutzer_id, zweck), { aufgabe, bis: jetzt + GILT_MS });
}

/** Jede Aufgabe gilt genau einmal. */
function einloesen(benutzer_id: string, zweck: string): string {
	const k = platz(benutzer_id, zweck);
	const a = aufgaben.get(k);
	aufgaben.delete(k);
	if (!a || a.bis < Date.now()) throw new EingabeFehler('Das hat zu lange gedauert. Bitte noch einmal.');
	return a.aufgabe;
}

const seite = (herkunft: string) => new URL(herkunft).hostname;
/** Die Kennung eines Passkeys, base64url. Anderes kann es nicht sein, und Postgres stolperte über manches Zeichen. */
const kennung = (id: unknown): string => (typeof id === 'string' && /^[\w-]+$/.test(id) ? id : '');
/**
 * Ein Passkey gilt nur unter der Adresse, unter der er entstand. Wer Hus auch
 * in Home Assistant öffnet, hat dafür einen eigenen. Ältere ohne Angabe gelten
 * für jede, bis sie einmal benutzt sind.
 */
const meine = (benutzer_id: string, herkunft: string) =>
	db
		.select()
		.from(passkey)
		.where(and(eq(passkey.benutzerId, benutzer_id), or(eq(passkey.seite, seite(herkunft)), isNull(passkey.seite))))
		.orderBy(passkey.angelegtAm);

/** Alle, mit der Angabe, ob sie unter dieser Adresse gehen. */
export async function passkeys_von(benutzer_id: string, herkunft: string) {
	const l = await db.select().from(passkey).where(eq(passkey.benutzerId, benutzer_id)).orderBy(passkey.angelegtAm);
	return l.map((p) => ({
		id: p.id,
		name: p.name,
		hier: !p.seite || p.seite === seite(herkunft),
		seite: p.seite,
		angelegtAm: p.angelegtAm.toISOString(),
		zuletztAm: p.zuletztAm?.toISOString() ?? null
	}));
}

export const hat_passkey = async (benutzer_id: string, herkunft: string) => (await meine(benutzer_id, herkunft)).length > 0;
/** Unter welchen Adressen sie Face ID hat, ohne Doppelte. */
export const passkey_adressen = async (benutzer_id: string): Promise<string[]> =>
	(await db.selectDistinct({ seite: passkey.seite }).from(passkey).where(and(eq(passkey.benutzerId, benutzer_id), isNotNull(passkey.seite)))).map((p) => p.seite!).sort();

/* ------------------------------------------------------------------ */
/* Freigeben                                                            */
/* ------------------------------------------------------------------ */

/** Wer hier noch keinen hat: Einrichten lässt er sich auch unter Einstellungen nicht überall. */
export const passkey_fehlt = (herkunft: string | undefined) => (passkey_geht(herkunft) ? 'Das geht nur mit Passkey. Bitte erst unter Einstellungen einrichten.' : 'Das geht nur mit Passkey, und das nur über eine https-Adresse mit einem Namen. Wie Hus eine bekommt, steht in der Anleitung unter „HTTPS“.');

export async function freigabe_beginnen(b: Benutzer, zweck: string, herkunft: string) {
	const l = await meine(b.id, herkunft);
	if (!l.length) throw new EingabeFehler(passkey_fehlt(herkunft), 409);
	const o = await generateAuthenticationOptions({
		rpID: seite(herkunft),
		userVerification: 'required',
		allowCredentials: l.map((p) => ({ id: p.id, transports: (p.transporte ?? undefined) as never })),
		timeout: GILT_MS
	});
	merken(b.id, zweck, o.challenge);
	return o;
}

export async function freigabe_pruefen(b: Benutzer, zweck: string, { antwort, herkunft }: Beweis) {
	const aufgabe = einloesen(b.id, zweck);
	// Die Person noch einmal frisch: Zwischen Einlass und hier könnte sie entfernt oder herabgestuft worden sein.
	const [{ p } = { p: undefined }] = await db
		.select({ p: passkey })
		.from(passkey)
		.innerJoin(benutzer, eq(passkey.benutzerId, benutzer.id))
		.where(and(eq(passkey.id, kennung(antwort?.id)), eq(passkey.benutzerId, b.id), isNull(benutzer.entferntAm), eq(benutzer.rolle, 'alles')));
	if (!p) throw new EingabeFehler('Diesen Passkey kennt Hus nicht.', 403);
	let ok = false;
	try {
		const r = await verifyAuthenticationResponse({
			response: antwort,
			expectedChallenge: aufgabe,
			expectedOrigin: herkunft,
			expectedRPID: seite(herkunft),
			requireUserVerification: true,
			credential: { id: p.id, publicKey: new Uint8Array(p.oeffentlich), counter: p.zaehler }
		});
		ok = r.verified;
		if (ok) await db.update(passkey).set({ zaehler: r.authenticationInfo.newCounter, zuletztAm: new Date(), seite: seite(herkunft) }).where(eq(passkey.id, p.id));
	} catch (e) {
		console.warn(`[passkey] ${b.benutzername}: abgelehnt:`, grund(e));
	}
	if (!ok) throw new EingabeFehler('Das ließ sich mit Passkey nicht bestätigen.', 403);
}

/* ------------------------------------------------------------------ */
/* Einrichten                                                           */
/* ------------------------------------------------------------------ */

const NEU = 'passkey-neu';
/** Der Zweck, unter dem ein vorhandener Passkey einem weiteren zustimmt. */
export const WEITERER = 'passkey-weiterer';

export async function einrichten_beginnen(b: Benutzer, herkunft: string, beweis?: AuthenticationResponseJSON) {
	const l = await meine(b.id, herkunft);
	if (l.length) {
		if (!beweis) return { zustimmen: await freigabe_beginnen(b, WEITERER, herkunft) };
		await freigabe_pruefen(b, WEITERER, { antwort: beweis, herkunft });
	}
	const o = await generateRegistrationOptions({
		rpName: 'Hus',
		rpID: seite(herkunft),
		userID: new TextEncoder().encode(b.id),
		userName: b.benutzername,
		userDisplayName: b.anzeigename,
		attestationType: 'none',
		excludeCredentials: l.map((p) => ({ id: p.id })),
		authenticatorSelection: { residentKey: 'preferred', userVerification: 'required', ...(l.length ? {} : { authenticatorAttachment: 'platform' as const }) },
		timeout: GILT_MS
	});
	merken(b.id, NEU, o.challenge);
	return { anlegen: o };
}

export async function einrichten_abschliessen(b: Benutzer, herkunft: string, antwort: RegistrationResponseJSON, name: string) {
	const aufgabe = einloesen(b.id, NEU);
	// Hus bittet beim ersten um dieses Gerät, aber der Browser entscheidet. Sagt er selbst, dass es ein anderes war, zählt es nicht.
	if (antwort?.authenticatorAttachment === 'cross-platform' && !(await hat_passkey(b.id, herkunft))) throw new EingabeFehler('Den ersten Passkey bitte auf diesem Gerät selbst einrichten, nicht über den QR-Code und nicht mit einem Sicherheitsschlüssel.');
	const r = await verifyRegistrationResponse({
		response: antwort,
		expectedChallenge: aufgabe,
		expectedOrigin: herkunft,
		expectedRPID: seite(herkunft),
		requireUserVerification: true
	}).catch((e) => {
		console.warn(`[passkey] ${b.benutzername}: Einrichten abgelehnt:`, grund(e));
		return null;
	});
	if (!r?.verified || !r.registrationInfo) throw new EingabeFehler('Das hat nicht geklappt. Bitte noch einmal.');
	const c = r.registrationInfo.credential;
	await db.insert(passkey).values({ id: c.id, benutzerId: b.id, oeffentlich: c.publicKey, zaehler: c.counter, transporte: antwort.response.transports ?? null, name: name.slice(0, 60) || 'Dieses Gerät', seite: seite(herkunft) });
	await protokollieren(person(b), { art: 'face_id', geraet: null, text: 'Passkey eingerichtet' });
	console.log(`[passkey] ${b.benutzername} hat einen Passkey eingerichtet.`);
}

/** Der Zweck, unter dem ein Passkey dem Entfernen zustimmt. */
export const ENTFERNEN = 'passkey-entfernen';

/**
 * Entfernt einen eigenen Passkey, und zwar nur mit Zustimmung eines
 * vorhandenen. Sonst räumte eine fremde Sitzung erst den alten weg und
 * legte dann ohne Rückfrage einen neuen an.
 */
export async function passkey_entfernen(b: Benutzer, id: string, herkunft: string, beweis?: AuthenticationResponseJSON) {
	if (!beweis) return { zustimmen: await freigabe_beginnen(b, ENTFERNEN, herkunft) };
	await freigabe_pruefen(b, ENTFERNEN, { antwort: beweis, herkunft });
	const weg = await db
		.delete(passkey)
		.where(and(eq(passkey.id, kennung(id)), eq(passkey.benutzerId, b.id)))
		.returning({ id: passkey.id });
	if (!weg.length) throw new EingabeFehler('Diesen Passkey gibt es nicht mehr.', 404);
	await protokollieren(person(b), { art: 'face_id', geraet: null, text: 'Passkey entfernt' });
	console.log(`[passkey] ${b.benutzername} hat einen Passkey entfernt.`);
	return { entfernt: true as const };
}

/**
 * Gerät verloren: Eine andere erwachsene Person setzt die Passkeys zurück
 * (Einstellungen › Personen). Dort ist auch noch jemand angemeldet, deshalb endet
 * jede Sitzung der Person.
 */
export async function passkeys_zuruecksetzen(fuer: string, von: Benutzer) {
	if (fuer === von.id) throw new EingabeFehler('Die eigenen Passkeys entfernst du unter „Konto“.');
	const weg = await db.delete(passkey).where(eq(passkey.benutzerId, fuer)).returning({ id: passkey.id });
	await sitzungen_beenden(fuer);
	if (weg.length) await protokollieren(person(von), { art: 'face_id', geraet: null, text: 'Passkeys einer anderen Person zurückgesetzt' });
	console.log(`[passkey] ${von.benutzername} hat ${weg.length} Passkey(s) einer anderen Person zurückgesetzt.`);
	return weg.length;
}
