/**
 * Wer ein Konto bekommt: das erste beim leeren Start (/einrichten),
 * weitere über Einladungen (/einladung/[token]) und, wenn eingerichtet,
 * über OIDC (OIDC_ANMELDUNG, OIDC_GRUPPEN, OIDC_EMAILS).
 *
 * Das erste Konto legt nur an, wer die Sperre `ERSTES_KONTO` hält und
 * dabei eine leere Tabelle sieht. Zwei gleichzeitige Versuche beim
 * Einrichten ergeben so genau ein Konto, der zweite wird abgewiesen.
 */
import { and, count, eq, sql } from 'drizzle-orm';
import { db } from './db';
import { anzeige_zuruecksetzen } from './einstellung';
import { benutzer, type Benutzer } from './db/schema';
import { anmeldung_konfig, type OidcKonfig } from './anmeldung_konfig';
import { AnmeldeFehler } from './anmeldefehler';
import { benutzer_uebernehmen, type Ansprueche } from './auth';
import { einladung_einloesen, einladung_lesen, EINLADUNG_TEXTE } from './einladung';
import { ingress_konfig } from './ingress';
import { benutzername_mangel, benutzername_vergeben, doppelt, passwort_hashen, passwort_mangel } from './passwort';

/** Schlüssel der Advisory-Sperre ums Anlegen von Konten ("hus!"). */
const ERSTES_KONTO = 0x68757321;

/** Eine Meldung für die Person vor dem Formular. */
export class KontoFehler extends Error {
	constructor(
		message: string,
		readonly feld?: 'anzeigename' | 'benutzername' | 'passwort'
	) {
		super(message);
		this.name = 'KontoFehler';
	}
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Mit der Einladung kommt auch die Rolle. Ein Bildschirm bleibt immer ein Bildschirm. */
const mit_rolle = async (tx: Tx, b: Benutzer, rolle: Benutzer['rolle']): Promise<Benutzer> => {
	if (b.rolle === 'anzeige' || b.rolle === rolle) return b;
	if (rolle === 'anzeige') await anzeige_zuruecksetzen(tx, b.id);
	return (await tx.update(benutzer).set({ rolle }).where(eq(benutzer.id, b.id)).returning())[0];
};

const sperren = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(${ERSTES_KONTO})`);
const anzahl = async (v: Pick<typeof db, 'select'>) => (await v.select({ n: count() }).from(benutzer))[0].n;

export async function ist_leer(): Promise<boolean> {
	return (await anzahl(db)) === 0;
}

export type NeuesKonto = { anzeigename: string; benutzername: string; passwort: string };

function konto_pruefen(k: NeuesKonto): NeuesKonto {
	const anzeigename = k.anzeigename.trim();
	const benutzername = k.benutzername.trim();
	if (!anzeigename) throw new KontoFehler('Bitte einen Namen eintragen.', 'anzeigename');
	if (anzeigename.length > 60) throw new KontoFehler('Der Name ist zu lang.', 'anzeigename');
	const mangel_name = benutzername_mangel(benutzername);
	if (mangel_name) throw new KontoFehler(mangel_name, 'benutzername');
	const mangel = passwort_mangel(k.passwort);
	if (mangel) throw new KontoFehler(mangel, 'passwort');
	return { anzeigename, benutzername, passwort: k.passwort };
}

async function lokal_einfuegen(tx: Tx, k: NeuesKonto, hash: string): Promise<Benutzer> {
	if (await benutzername_vergeben(k.benutzername, tx)) {
		throw new KontoFehler('Diesen Benutzernamen gibt es schon.', 'benutzername');
	}
	try {
		const [b] = await tx
			.insert(benutzer)
			.values({
				benutzername: k.benutzername,
				anzeigename: k.anzeigename,
				passwortHash: hash,
				zuletztGesehenAm: new Date()
			})
			.returning();
		return b;
	} catch (f) {
		if (doppelt(f)) throw new KontoFehler('Diesen Benutzernamen gibt es schon.', 'benutzername');
		throw f;
	}
}

/**
 * Läuft Hus als App in Home Assistant, gehört das erste Konto dem, der es dort
 * öffnet (ingress.ts). Der Port steht im selben Netz auch jedem anderen Container
 * offen, und einer davon könnte schneller sein.
 */
export const erstes_nur_in_ha = () => ingress_konfig().aktiv;
const EINGERICHTET = 'Hus ist schon eingerichtet. Bitte anmelden.';

/** /einrichten mit lokalen Konten: das erste Konto. */
export async function erstes_konto_anlegen(eingabe: NeuesKonto): Promise<Benutzer> {
	if (erstes_nur_in_ha()) throw new KontoFehler('Hus läuft in Home Assistant. Öffne es dort zuerst, damit entsteht das erste Konto.');
	if (!anmeldung_konfig().lokal) throw new KontoFehler('Die Anmeldung mit Passwort ist ausgeschaltet.');
	const k = konto_pruefen(eingabe);
	// Vor dem Rechnen: Sonst hielte diese Seite den Server beschäftigt, auch wenn sie längst nicht mehr gilt.
	if (!(await ist_leer())) throw new KontoFehler(EINGERICHTET);
	const hash = await passwort_hashen(k.passwort);
	return db.transaction(async (tx) => {
		await sperren(tx);
		if ((await anzahl(tx)) > 0) throw new KontoFehler(EINGERICHTET);
		return lokal_einfuegen(tx, k, hash);
	});
}

/** /einladung/[token] mit lokalen Konten. */
export async function konto_mit_einladung(token: string, eingabe: NeuesKonto): Promise<Benutzer> {
	if (!anmeldung_konfig().lokal) throw new KontoFehler('Die Anmeldung mit Passwort ist ausgeschaltet.');
	const { stand } = await einladung_lesen(token);
	if (stand !== 'gueltig') throw new KontoFehler(EINLADUNG_TEXTE[stand]);
	const k = konto_pruefen(eingabe);
	const hash = await passwort_hashen(k.passwort);
	return db.transaction(async (tx) => {
		const b = await lokal_einfuegen(tx, k, hash);
		const rolle = await einladung_einloesen(tx, token, b.id);
		// Gleichzeitig eingelöst oder gerade abgelaufen: alles zurück.
		if (!rolle) throw new KontoFehler(EINLADUNG_TEXTE.benutzt);
		return mit_rolle(tx, b, rolle);
	});
}

/* ------------------------------------------------------------------ */
/* OIDC                                                                */
/* ------------------------------------------------------------------ */

/** Darf diese Person über OIDC ein neues Konto anlegen, ohne Einladung? */
export function oidc_darf_anlegen(k: Pick<OidcKonfig, 'anmeldung' | 'gruppen' | 'emails'>, a: Ansprueche): boolean {
	if (k.gruppen.length === 0 && k.emails.length === 0) return k.anmeldung === 'alle';
	if (k.gruppen.some((g) => a.gruppen?.includes(g))) return true;
	const email = a.email?.toLowerCase();
	if (email && a.email_bestaetigt) {
		return k.emails.some((e) => (e.startsWith('@') ? email.endsWith(e) : email === e));
	}
	return false;
}

/**
 * Wer das nach den Gruppen beim Anbieter ist: ein Bildschirm, ein Kind oder jemand Erwachsenes. Steht jemand in beiden,
 * gilt, was weniger darf. `null`: Dafür ist eine Gruppe eingestellt, aber er nennt keine Gruppen.
 */
function nach_gruppen(a: Ansprueche): Benutzer['rolle'] | null {
	const k = anmeldung_konfig().oidc;
	const [anzeige, kind] = [k?.gruppen_anzeige ?? [], [...(k?.gruppen_kind ?? []), ...(k?.gruppen_gast ?? [])]];
	if (!anzeige.length && !kind.length) return 'alles';
	if (!a.gruppen) return null;
	const drin = (l: string[]) => l.some((g) => a.gruppen!.includes(g));
	return drin(anzeige) ? 'anzeige' : drin(kind) ? 'kind' : 'alles';
}
/** Der Anbieter war nur gestört: Ein neuer Versuch bringt die richtige Antwort. */
const gruppen_fehlen = (a: Ansprueche) => new AnmeldeFehler('gruppen', `Zu welchen Gruppen ${a.benutzername} gehört, war gerade nicht zu erfahren.`);

/**
 * Womit ein neues Konto anfängt. Danach gilt, was in den Einstellungen steht. Wer beim
 * Anbieter ein Kind oder ein Bildschirm ist, bleibt es, auch wenn die Einladung mehr sagt. Nennt er keine
 * Gruppen, fängt man als Kind an: Dass jemand zu wenig darf, fällt auf, zu viel nicht. Die
 * Einladung hilft dann auch nicht, denn die Frage nach den Gruppen steht in der Adresse,
 * und die lässt sich unterwegs kürzen.
 */
function anfangsrolle(a: Ansprueche, eingeladen_als?: Benutzer['rolle']): Benutzer['rolle'] {
	// Ein Link für die Wand legt nur ein lokales Konto an. Auch bei einer Gruppe für Kinder darf er nie zum Schalten berechtigen.
	if (eingeladen_als === 'anzeige') throw new AnmeldeFehler('einladung', 'Diese Einladung gilt nur für einen Bildschirm mit Passwort.');
	const rolle = nach_gruppen(a);
	if (rolle !== null) return rolle === 'alles' ? (eingeladen_als ?? 'alles') : rolle;
	if (a.unvollstaendig) throw gruppen_fehlen(a);
	console.warn(`[anmeldung] Der Anbieter nennt bei ${a.benutzername} keine Gruppen (groups), obwohl eine für Kinder, Gäste oder Bildschirme eingestellt ist. Meist fehlt dort ein Scope oder eine Zuordnung.`);
	return 'kind';
}

/**
 * Nach dem Rückruf vom Anbieter: Wer schon ein Konto mit diesem sub hat,
 * darf immer. Sonst legt eine Einladung, ein leeres Hus oder die Regel
 * für neue Konten (Einstellungen › Technik, OIDC_ANMELDUNG) eins an. Wirft
 * `AnmeldeFehler('verboten' | 'einladung')`.
 */
export async function oidc_zulassen(a: Ansprueche, einladung_token: string | null = null): Promise<Benutzer> {
	const [vorhanden] = await db
		.select({ id: benutzer.id, entfernt: benutzer.entferntAm })
		.from(benutzer)
		.where(and(eq(benutzer.oidcIssuer, a.issuer), eq(benutzer.oidcSub, a.sub)))
		.limit(1);
	if (vorhanden && !vorhanden.entfernt) return benutzer_uebernehmen(a);
	if (vorhanden) {
		// Aus dem Haushalt entfernt. Auch OIDC_ANMELDUNG=alle lässt sie
		// nicht wieder herein; nur eine Einladung nimmt sie wieder auf.
		if (!einladung_token) {
			throw new AnmeldeFehler('entfernt', `${a.benutzername} wurde aus dem Haushalt entfernt.`);
		}
		return db.transaction(async (tx) => {
			// Erst einlösen: Gehörte sie da schon wieder dazu, gälte auch eine Einladung, die sie sich selbst ausgestellt hat.
			const rolle = await einladung_einloesen(tx, einladung_token, vorhanden.id);
			if (!rolle) throw new AnmeldeFehler('einladung', `Einladung für ${a.benutzername} gilt nicht mehr.`);
			await tx.update(benutzer).set({ entferntAm: null }).where(eq(benutzer.id, vorhanden.id));
			return mit_rolle(tx, await benutzer_uebernehmen(a, tx), anfangsrolle(a, rolle));
		});
	}

	const k = anmeldung_konfig().oidc;
	return db.transaction(async (tx) => {
		await sperren(tx);
		if (einladung_token) {
			const b = await benutzer_uebernehmen(a, tx, 'kind');
			const rolle = await einladung_einloesen(tx, einladung_token, b.id);
			if (!rolle) throw new AnmeldeFehler('einladung', `Einladung für ${a.benutzername} gilt nicht mehr.`);
			return mit_rolle(tx, b, anfangsrolle(a, rolle));
		}
		if ((await anzahl(tx)) === 0) {
			if (erstes_nur_in_ha()) throw new AnmeldeFehler('zuerst_in_ha', 'Das erste Konto entsteht in Home Assistant.');
			// Sonst wäre niemand da, der andere hereinlassen dürfte.
			if (!['alles', null].includes(nach_gruppen(a))) throw new AnmeldeFehler('erwachsene_zuerst', `${a.benutzername} ist beim Anbieter ein Kind oder ein Bildschirm.`);
			return benutzer_uebernehmen(a, tx);
		}
		if (k && oidc_darf_anlegen(k, a)) return mit_rolle(tx, await benutzer_uebernehmen(a, tx, 'kind'), anfangsrolle(a));
		if (k?.gruppen.length && !a.gruppen && a.unvollstaendig) throw gruppen_fehlen(a);
		throw new AnmeldeFehler(
			'verboten',
			`${a.benutzername} (${a.email ?? 'ohne E-Mail'}, Gruppen: ${a.gruppen?.join(', ') || 'keine'}) hat kein Konto und keine Einladung.`
		);
	});
}
