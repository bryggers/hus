/**
 * Noch einmal die Person selbst. Was jemandem Zugang gibt (einladen, Rolle,
 * Schlüssel, Link zum neuen Passwort, Anmeldung ändern, das erste Face ID),
 * geht nicht allein mit einer offenen Sitzung: Sonst lüde sich jemand mit einem
 * entsperrten iPhone vom Tisch selbst ein, richtete auf dem eigenen Gerät Face ID
 * ein und schlösse damit auf.
 *
 * Gefragt wird nach dem Stärksten, was die Person hier hat: Face ID, sonst ihr
 * Passwort. Wer beides nicht hat, meldet sich beim Anbieter neu an und hat
 * danach zehn Minuten.
 *
 * In Home Assistant (Ingress) sagt Home Assistant, wer davorsitzt. Wer Hus nur
 * dort benutzt, hat nichts Weiteres, was er zeigen könnte. Wer auch draußen
 * hereinkommt, zeigt es hier genauso: Eine Einladung gilt weiter, wenn die
 * Sitzung in Home Assistant längst zu Ende ist. Der Anbieter lässt sich dort nicht
 * einbetten, dann geht es nur auf der direkten Seite.
 */
import type { RequestEvent } from '@sveltejs/kit';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/server';
import { and, eq, isNull } from 'drizzle-orm';
import { bei_anbieter } from './anmeldung';
import { anmeldung_konfig } from './anmeldung_konfig';
import { SITZUNGS_COOKIE, anbieter_nennt_zeit, sitzung_bestaetigen, sitzungs_hash } from './auth';
import { db } from './db';
import { benutzer, type Benutzer } from './db/schema';
import { EingabeFehler } from './fehler';
import { direkte_origin_lesen } from './ingress';
import { freigabe_beginnen, freigabe_pruefen, hat_passkey, passkey_adressen, passkey_fehlt, type Beweis } from './passkey';
import { eigenes_passwort_pruefen, wartezeit_text } from './passwort';

export type Frage = { art: 'passkey'; optionen: PublicKeyCredentialRequestOptionsJSON } | { art: 'passwort' } | { art: 'anbieter'; name: string };

/** Kein Fehler, sondern eine Rückfrage. `als_aktion` und `als_antwort` reichen sie an die Seite weiter (lib/aktion.ts › nachfragen). */
export class Rueckfrage extends EingabeFehler {
	constructor(
		readonly frage: Frage,
		text = ''
	) {
		super(text, 409);
		this.name = 'Rueckfrage';
	}
}

/** So lange gilt eine Bestätigung nach. */
export const FRISCH_MS = 10 * 60_000;
export const ist_frisch = (wann: Date | null | undefined) => !!wann && Date.now() - wann.getTime() < FRISCH_MS;
/** In Home Assistant gibt es keine Sitzung, an der es stehen könnte: Person → wann. */
const in_ha_bestaetigt = new Map<string, Date>();

/** Der Zweck, unter dem das erste Face ID entsteht (routes/passkey). */
export const ERSTES_FACE_ID = 'face-id';

/**
 * Das Passwort beim Einrichten von Hus zählt einmal für das erste Face ID.
 * Nur in der Sitzung des ersten lokalen Kontos unter derselben Adresse.
 * Pro Hus gibt es nur ein erstes Konto. Nach einem Neustart fragt Hus wieder.
 */
let erstes_konto: { sitzung: string; herkunft: string; wann: Date } | undefined;
export function erstes_konto_merken(id: string, herkunft: string) {
	erstes_konto = { sitzung: sitzungs_hash(id), herkunft, wann: new Date() };
}

function eben_eingerichtet({ cookies, locals }: Pick<RequestEvent, 'locals' | 'cookies'>): boolean {
	if (!erstes_konto || locals.ingressPfad || locals.herkunft !== erstes_konto.herkunft) return false;
	const id = cookies.get(SITZUNGS_COOKIE);
	if (!id || sitzungs_hash(id) !== erstes_konto.sitzung) return false;
	const { wann } = erstes_konto;
	erstes_konto = undefined;
	return ist_frisch(wann);
}

/**
 * Wirft, solange nicht feststeht, dass die Person das selbst will. `zweck`
 * bindet Face ID an genau diesen Handgriff. `kuerzlich`: Eine Bestätigung aus
 * den letzten zehn Minuten genügt, etwa beim Einblenden von zehn Schaltern
 * nacheinander.
 */
export async function bestaetigen(e: Pick<RequestEvent, 'locals' | 'cookies'>, eingabe: Pick<FormData, 'get'>, zweck: string, { kuerzlich = false } = {}): Promise<void> {
	const b: Benutzer = e.locals.benutzer!;
	const herkunft = e.locals.herkunft;
	const bindung = `bestaetigen:${zweck}`;
	const frisch = ist_frisch(e.locals.ingressPfad ? in_ha_bestaetigt.get(b.id) : e.locals.bestaetigt_am);
	if (kuerzlich && frisch) return;

	if (herkunft && (await hat_passkey(b.id, herkunft))) {
		const roh = eingabe.get('beweis');
		if (typeof roh !== 'string') throw new Rueckfrage({ art: 'passkey', optionen: await freigabe_beginnen(b, bindung, herkunft) });
		let antwort: Beweis['antwort'];
		try {
			antwort = JSON.parse(roh) as Beweis['antwort'];
		} catch {
			throw new EingabeFehler('Das versteht Hus nicht.');
		}
		await freigabe_pruefen(b, bindung, { antwort, herkunft });
		return merken(e);
	}

	const k = anmeldung_konfig();
	const anbieter = bei_anbieter(b, k.oidc) ? k.oidc!.name : null;
	if (e.locals.ingressPfad && !(b.passwortHash && k.lokal)) {
		const woanders = await passkey_adressen(b.id);
		if (woanders.length) throw new EingabeFehler(`Das geht nur mit Passkey und nur unter ${woanders.join(' oder ')}. Öffne Hus bitte dort.`, 403);
		if (anbieter) throw new EingabeFehler(`Bestätigen geht für dich nur über ${anbieter}, und das nicht hier in Home Assistant. Öffne Hus dafür direkt${direkte_origin_lesen() ? ` unter ${direkte_origin_lesen()}` : ''}.`, 403);
		return;
	}
	// Sind Passwörter ausgeschaltet, weiß das alte vielleicht niemand mehr.
	if (b.passwortHash && (k.lokal || !anbieter)) {
		if (zweck === ERSTES_FACE_ID && eben_eingerichtet(e) && !(await passkey_adressen(b.id)).length) return;
		const passwort = eingabe.get('bestaetigung');
		if (typeof passwort !== 'string') throw new Rueckfrage({ art: 'passwort' });
		const r = await eigenes_passwort_pruefen(b.benutzername, passwort, b.passwortHash);
		if (r.ok) return merken(e);
		throw new Rueckfrage({ art: 'passwort' }, r.warten_ms > 0 ? `Zu viele Fehlversuche. Bitte in ${wartezeit_text(r.warten_ms)} erneut versuchen.` : 'Das Passwort stimmt nicht.');
	}

	if (frisch) return;
	if (anbieter) {
		if (await anbieter_nennt_zeit()) throw new Rueckfrage({ art: 'anbieter', name: anbieter });
		// Der Anbieter kann es nicht beweisen, und sonst hat die Person nichts. Das erste Face ID muss trotzdem gehen, sonst käme sie nie zu etwas Besserem.
		if (zweck === ERSTES_FACE_ID) return;
		throw new EingabeFehler(passkey_fehlt(herkunft), 403);
	}
	throw new EingabeFehler('Dafür muss Hus wissen, dass du es bist. Melde dich ab und wieder an und versuch es gleich danach.', 403);
}

/** Der Beweis stimmt. Er brauchte seine Zeit: Gehört die Person noch dazu? */
async function merken(e: Pick<RequestEvent, 'locals' | 'cookies'>) {
	const b = e.locals.benutzer!;
	if (!(await db.$count(benutzer, and(eq(benutzer.id, b.id), isNull(benutzer.entferntAm), eq(benutzer.rolle, b.rolle))))) throw new EingabeFehler('Das darfst du inzwischen nicht mehr.', 403);
	if (e.locals.ingressPfad) return void in_ha_bestaetigt.set(b.id, new Date());
	e.locals.bestaetigt_am = new Date();
	const id = e.cookies.get(SITZUNGS_COOKIE);
	if (id) await sitzung_bestaetigen(id);
}
