/**
 * Das Gerät, vor dem gerade jemand sitzt: Mitteilungen ein- und ausschalten und
 * es wiedererkennen (routes/push). Verschickt wird in push.ts.
 */
import type { RequestEvent } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { SITZUNGS_COOKIE, sitzungs_hash } from './auth';
import { db } from './db';
import { pushAnmeldung, sitzung, type Benutzer, type PushAnmeldung } from './db/schema';
import { EingabeFehler } from './fehler';
import { einzeilig } from './log';
import { als_mitglied } from './personen';
import { geraet_weg } from './zuletzt';

type Anfrage = Pick<RequestEvent, 'locals' | 'cookies'>;

/** Wer hier Mitteilungen bekommen kann: alle, die Hus direkt geöffnet haben. In Home Assistant gibt es keinen Service Worker, der sie zeigt. Ein Bildschirm an der Wand kommt nicht bis hierher (hooks.server.ts). */
export function empfaenger(e: Anfrage): Benutzer {
	if (e.locals.ingressPfad) throw new EingabeFehler('In Home Assistant gibt es keine Mitteilungen. Öffne Hus dafür direkt.', 403);
	return e.locals.benutzer!;
}

/** Der Körper der Anfrage. Was kein Objekt ist, hat keine Felder. */
export const eingang = async (request: Request): Promise<Record<string, unknown>> => ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;

/** Endpunkte sind Adressen, Schlüssel Base64: In beidem steht nichts, was Postgres oder das Log durcheinanderbrächte. */
const druckbar = (w: unknown): w is string => typeof w === 'string' && /^[\x21-\x7e]{1,2000}$/.test(w);

export function endpunkt_lesen(w: unknown): string {
	if (!druckbar(w)) throw new EingabeFehler('Welches Gerät?');
	return w;
}

/**
 * Safari, Chrome und alles, was darauf aufbaut, Firefox, Edge. Dorthin schickt Hus später von selbst Anfragen, deshalb nur dorthin: Hinter jeder
 * anderen Adresse könnte auch ein Gerät im Haus stecken.
 */
const PUSH_DIENSTE = /^(?:[a-z0-9-]+\.)*(?:push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
function ist_push_dienst(adresse: string): boolean {
	if (!URL.canParse(adresse)) return false;
	const { protocol, hostname, username, port } = new URL(adresse);
	return protocol === 'https:' && !username && !port && PUSH_DIENSTE.test(hostname);
}

const bytes = (w: string) => Buffer.from(w, 'base64url').length;
const sitzung_von = ({ cookies }: Anfrage) => {
	const id = cookies.get(SITZUNGS_COOKIE);
	return id ? sitzungs_hash(id) : null;
};

/** `anmeldung` ist, was `PushSubscription.toJSON()` im Browser nennt. */
export async function einschalten(e: Anfrage, { anmeldung, geraetename }: Record<string, unknown>) {
	const b = empfaenger(e);
	const { endpoint, keys } = (anmeldung ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
	const [p256dh, auth] = [keys?.p256dh, keys?.auth];
	if (!druckbar(endpoint) || !druckbar(p256dh) || !druckbar(auth) || bytes(p256dh) !== 65 || bytes(auth) < 16) throw new EingabeFehler('Die Anmeldung ist unvollständig.');
	if (!ist_push_dienst(endpoint)) throw new EingabeFehler('Das ist kein Push-Dienst.');
	const hier = sitzung_von(e);
	const werte = { benutzerId: b.id, sitzung: hier, p256dh, auth, geraetename: (typeof geraetename === 'string' && einzeilig(geraetename, 60)) || null, letzterFehler: null };
	await als_mitglied(b.id, async (tx) => {
		// Endete die Sitzung in diesem Augenblick, suchte die Abmeldung vergeblich nach der Zeile, und das Gerät bekäme für immer Mitteilungen. Gesperrt, damit sie bis zum Schluss wartet.
		if (hier && !(await tx.select({ id: sitzung.id }).from(sitzung).where(eq(sitzung.id, hier)).for('share')).length) throw new EingabeFehler('Du bist hier nicht mehr angemeldet.', 403);
		// Auch die Person wird gesetzt: Auf einem geteilten Gerät gehört es der, die es zuletzt eingeschaltet hat.
		await tx.insert(pushAnmeldung).values({ endpunkt: endpoint, ...werte }).onConflictDoUpdate({ target: pushAnmeldung.endpunkt, set: werte });
	});
}

const meins = (b: Benutzer, endpunkt: string) => and(eq(pushAnmeldung.endpunkt, endpunkt), eq(pushAnmeldung.benutzerId, b.id));

/** Nur das eigene, sonst stellte man anderen die Mitteilungen ab. */
export async function ausschalten({ locals }: Anfrage, endpunkt: string) {
	await db.delete(pushAnmeldung).where(meins(locals.benutzer!, endpunkt));
	geraet_weg(endpunkt);
}

/**
 * Schickt Hus dieser Person hierher Mitteilungen? Bei der Gelegenheit gehört das
 * Gerät zur jetzigen Sitzung: Meldete sich jemand neu an, endete sonst mit dem
 * nächsten Abmelden die falsche.
 */
export async function wiedererkennen(e: Anfrage, endpunkt: string): Promise<PushAnmeldung | null> {
	const [g] = await db.update(pushAnmeldung).set({ sitzung: sitzung_von(e) }).where(meins(empfaenger(e), endpunkt)).returning();
	return g ?? null;
}
