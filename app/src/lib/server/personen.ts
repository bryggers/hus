/**
 * Personen im Haushalt verwalten (Einstellungen › Personen): entfernen und
 * zurückholen, und ein Link zum Neusetzen des Passworts eines lokalen
 * Kontos. Wie beim Einladen darf das jede erwachsene Person für jede
 * andere: Hus gehört dem Haushalt, nicht einer Verwaltung.
 *
 * Entfernen löscht die Person nicht. `benutzer.entfernt_am` wird gesetzt,
 * die Zeile bleibt, und damit bleibt das Protokoll mit ihrem Namen stehen.
 * Weg ist alles, womit sie hereinkäme: Sitzungen (Refresh-Tokens werden
 * beim Anbieter widerrufen) und mit ihnen die Mitteilungen auf ihren Geräten, ein offener Passwort-Link für sie, dazu was
 * sie selbst ausgestellt hat, denn das hat sie im Klartext gesehen: offene
 * Einladungen, Passwort-Links für andere und Schlüssel für Programme. Wer
 * zum Kind wird, verliert das ebenso, sonst lüde sie sich damit selbst wieder ein.
 * Anmelden geht danach weder mit Passwort (passwort.ts) noch über OIDC
 * (konten.ts) oder Home Assistant (ingress.ts); eine neue Einladung oder
 * „Zurückholen“ nimmt sie wieder auf.
 */
import { createHash, randomBytes } from 'node:crypto';
import { and, asc, eq, gt, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { anmeldung_konfig } from './anmeldung_konfig';
import { schluessel_der_person_loeschen } from './api_schluessel';
import { db } from './db';
import { benutzer, einladung, passkey, passwortLink, pushAnmeldung, sitzung, type Benutzer } from './db/schema';
import { sitzungen_beenden } from './auth';
import { EingabeFehler } from './fehler';
import type { Rolle } from '#lib/rollen';
import { anzeige_zuruecksetzen } from './einstellung';
import { stroeme_der_person_schliessen, stroeme_schliessen } from './live';
import { bremse_freigeben, doppelt, passwort_hashen, passwort_mangel } from './passwort';

/** Eine Meldung für die Person vor dem Bildschirm. */
export const PersonFehler = EingabeFehler;

async function person(id: string): Promise<Benutzer> {
	const [b] = await db.select().from(benutzer).where(eq(benutzer.id, id)).limit(1);
	if (!b) throw new PersonFehler('Diese Person gibt es nicht mehr.', 404);
	return b;
}

/** Ist die Person noch im Haushalt? */
export const gehoert_dazu = async (id: string) => (await db.$count(benutzer, and(eq(benutzer.id, id), isNull(benutzer.entferntAm)))) > 0;
/** Darf sie mehr als Licht und Rollläden? Dann ist sie herabzustufen oder zu entfernen eine Bestätigung wert. */
export const ist_erwachsen = async (id: string) => (await db.$count(benutzer, and(eq(benutzer.id, id), eq(benutzer.rolle, 'alles'), isNull(benutzer.entferntAm)))) > 0;

/* ------------------------------------------------------------------ */
/* Entfernen und zurückholen                                     */
/* ------------------------------------------------------------------ */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Sperrt beide Zeilen, immer in derselben Reihenfolge, und sieht nach, ob
 * `von` das noch darf. Entfernen oder stufen sich zwei gleichzeitig gegenseitig
 * herab, ist der Zweite dann schon nicht mehr erwachsen: Es bleibt immer jemand.
 */
export async function beide_sperren(tx: Tx, id: string, von: string): Promise<Benutzer> {
	const beide = await tx.select().from(benutzer).where(inArray(benutzer.id, [id, von])).orderBy(asc(benutzer.id)).for('update');
	const b = beide.find((x) => x.id === id);
	if (!b) throw new PersonFehler('Diese Person gibt es nicht mehr.', 404);
	const wer = beide.find((x) => x.id === von);
	if (!wer || wer.entferntAm || wer.rolle !== 'alles') throw new PersonFehler('Du gehörst selbst nicht mehr zu den Erwachsenen im Haushalt.', 403);
	return b;
}

/**
 * Schreibt nur, wenn die Person in diesem Augenblick noch erwachsen im Haushalt
 * ist. Für alles, was vorher gewartet hat, auf einen fremden Server, ein
 * Passwort oder Face ID: So lange könnte jemand sie entfernt haben, und ein
 * Anbieter von ihr ließe sie danach wieder herein.
 */
export const als_erwachsene = <T>(id: string, schreiben: (tx: Tx) => Promise<T>): Promise<T> =>
	db.transaction(async (tx) => {
		await beide_sperren(tx, id, id);
		return schreiben(tx);
	});

/** Dasselbe für alle, die Hus benutzen, auch Kinder. Ein Bildschirm an der Wand ist niemand. */
export const als_mitglied = <T>(id: string, schreiben: (tx: Tx) => Promise<T>): Promise<T> =>
	db.transaction(async (tx) => {
		const [b] = await tx.select().from(benutzer).where(eq(benutzer.id, id)).for('update');
		if (!b || b.entferntAm || b.rolle === 'anzeige') throw new PersonFehler('Du gehörst nicht mehr zum Haushalt.', 403);
		return schreiben(tx);
	});

/** Was die Person selbst ausgestellt hat und noch offen ist. */
async function ausgestelltes_loeschen(tx: Tx, id: string) {
	await tx.delete(passwortLink).where(and(eq(passwortLink.angelegtVon, id), isNull(passwortLink.eingeloestAm)));
	await tx.delete(einladung).where(and(eq(einladung.angelegtVon, id), isNull(einladung.eingeloestAm)));
}

/**
 * Nimmt `id` aus dem Haushalt. Sich selbst entfernt man nicht (sonst
 * stünde man womöglich allein ausgesperrt da).
 */
export async function person_entfernen(id: string, von: string, jetzt = new Date()): Promise<Benutzer> {
	if (id === von) throw new PersonFehler('Sich selbst kann man nicht entfernen.');
	const { b, schon } = await db.transaction(async (tx) => {
		const b = await beide_sperren(tx, id, von);
		if (b.entferntAm) return { b, schon: true };
		// Auch beim Zurückholen bleiben frühere Schaltrechte und Standorte gesperrt.
		if (b.rolle === 'anzeige') await anzeige_zuruecksetzen(tx, id);
		await tx.update(benutzer).set({ entferntAm: jetzt }).where(eq(benutzer.id, id));
		await tx.delete(passwortLink).where(eq(passwortLink.benutzerId, id));
		await ausgestelltes_loeschen(tx, id);
		return { b: { ...b, entferntAm: jetzt }, schon: false };
	});
	if (schon) return b;
	const schluessel = await schluessel_der_person_loeschen(id);
	// Schon vorher sperrt `sitzung_pruefen()` jede Sitzung einer entfernten
	// Person, auch wenn hier etwas schiefgeht.
	stroeme_der_person_schliessen(id);
	const sitzungen = await sitzungen_beenden(id);
	console.log(`[personen] ${b.benutzername} aus dem Haushalt entfernt (${sitzungen} Sitzung(en) beendet, ${schluessel} Schlüssel widerrufen).`);
	return b;
}

/** Solche Bildschirme haben nur ihre Sitzung. Nach dem Entfernen verbindet man sie mit einem neuen Code. */
export const nur_mit_code = (b: Benutzer) => b.rolle === 'anzeige' && !b.passwortHash && !b.oidcSub && !b.haBenutzerId;

export async function person_zurueckholen(id: string, von: string): Promise<Benutzer> {
	const b = await db.transaction(async (tx) => {
		const b = await beide_sperren(tx, id, von);
		if (b.entferntAm && nur_mit_code(b)) throw new PersonFehler('Verbinde diesen Bildschirm unter „Bildschirme“ mit einem neuen Code.');
		if (b.entferntAm) await tx.update(benutzer).set({ entferntAm: null }).where(eq(benutzer.id, id));
		return b;
	});
	if (!b.entferntAm) return b;
	console.log(`[personen] ${b.benutzername} zurückgeholt.`);
	return { ...b, entferntAm: null };
}

/** Erwachsen, Kind oder Anzeige. Sich selbst stuft man nicht herab, sonst bliebe womöglich niemand mit Rechten übrig. */
export async function rolle_setzen(id: string, rolle: Rolle, von: string) {
	if (id === von) throw new PersonFehler('Die eigene Rolle ändert jemand anderes.');
	await db.transaction(async (tx) => {
		const b = await beide_sperren(tx, id, von);
		if (b.rolle === 'anzeige') throw new PersonFehler('Ein Bildschirm kann nur die Ansicht für die Wand zeigen.');
		await tx.update(benutzer).set({ rolle }).where(eq(benutzer.id, id));
		if (rolle === 'alles') return;
		// Kinder und Bildschirme laden niemanden ein, und eine Einladung von vorher gälte auch für sie selbst.
		await ausgestelltes_loeschen(tx, id);
		// Face ID nützt ihnen nichts, stünde aber jeder Rückfrage im Weg.
		await tx.delete(passkey).where(eq(passkey.benutzerId, id));
		// Ein Bildschirm an der Wand ist kein Handy.
		if (rolle === 'anzeige') {
			await anzeige_zuruecksetzen(tx, id);
			await tx.delete(pushAnmeldung).where(eq(pushAnmeldung.benutzerId, id));
		}
	});
	// Und stellen keine Schlüssel aus; die alten dürften mehr als sie.
	if (rolle !== 'alles') await schluessel_der_person_loeschen(id);
	// Was offen ist, bekam das Haus für die alte Rolle. Der Browser verbindet sich von selbst neu und bekommt das für die neue.
	stroeme_der_person_schliessen(id);
	console.log(`[personen] Rolle geändert: ${rolle}.`);
}

/* ------------------------------------------------------------------ */
/* Link zum neuen Passwort                                       */
/* ------------------------------------------------------------------ */

export const PASSWORT_LINK_STUNDEN = 24;
const MUSTER = /^[A-Za-z0-9_-]{32}$/;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
/** Entstand der Link genau, während die Person entfernt oder zum Kind wurde, die ihn ausgestellt hat, liegt er noch da und gilt trotzdem nicht. */
const AUSSTELLER_WEG = sql<boolean>`exists (select 1 from benutzer a where a.id = ${passwortLink.angelegtVon} and (a.entfernt_am is not null or a.rolle <> 'alles'))`;

/**
 * Für ein lokales Konto einer anderen Person. Ein neuer Link ersetzt
 * einen noch offenen älteren: Es gilt immer nur der zuletzt erzeugte.
 */
export async function passwort_link_anlegen(fuer: string, von: string, jetzt = new Date()) {
	if (fuer === von) throw new PersonFehler('Das eigene Passwort änderst du unter Einstellungen › Konto.');
	const b = await person(fuer);
	if (b.entferntAm) throw new PersonFehler(`${b.anzeigename} gehört nicht mehr zum Haushalt.`);
	if (!b.passwortHash) throw new PersonFehler(`${b.anzeigename} meldet sich nicht mit Passwort an.`);

	const token = randomBytes(24).toString('base64url');
	const bis = new Date(jetzt.getTime() + PASSWORT_LINK_STUNDEN * 60 * 60 * 1000);
	await db.transaction(async (tx) => {
		// Immer erst die Personen, dann ihre Links, wie beim Entfernen: Sonst warten zwei aufeinander.
		await beide_sperren(tx, fuer, von);
		await tx.delete(passwortLink).where(eq(passwortLink.benutzerId, fuer));
		await tx
			.insert(passwortLink)
			.values({ tokenHash: hash(token), benutzerId: fuer, angelegtVon: von, angelegtAm: jetzt, laeuftAbAm: bis });
	});
	return { token, bis, anzeigename: b.anzeigename };
}

/**
 * Am Server erzeugt (werkzeuge/konto.ts), steht niemand hinter dem Link. So einer
 * gibt auch dem ein Passwort, der noch keins hat: Ist der Anbieter weg, käme
 * sonst niemand mehr herein.
 */
const vom_server = (l: { angelegtVon: string | null }) => l.angelegtVon === null;

export type LinkStand = 'gueltig' | 'benutzt' | 'abgelaufen' | 'unbekannt';

export const LINK_TEXTE: Record<Exclude<LinkStand, 'gueltig'>, string> = {
	benutzt: 'Mit diesem Link wurde das Passwort schon neu gesetzt. Für ein weiteres Mal um einen neuen Link bitten.',
	abgelaufen: 'Dieser Link ist abgelaufen. Um einen neuen bitten.',
	unbekannt: 'Diesen Link gibt es nicht mehr. Vielleicht wurde inzwischen ein neuer erzeugt.'
};

export async function passwort_link_lesen(token: string): Promise<{
	stand: LinkStand;
	person?: { anzeigename: string; benutzername: string };
	von?: string | null;
	bis?: Date;
}> {
	if (!MUSTER.test(token)) return { stand: 'unbekannt' };
	const [l] = await db
		.select({
			link: passwortLink,
			anzeigename: benutzer.anzeigename,
			benutzername: benutzer.benutzername,
			lokal: benutzer.passwortHash,
			entfernt: benutzer.entferntAm,
			von: sql<string | null>`(select anzeigename from benutzer v where v.id = ${passwortLink.angelegtVon})`,
			aussteller_weg: AUSSTELLER_WEG
		})
		.from(passwortLink)
		.innerJoin(benutzer, eq(passwortLink.benutzerId, benutzer.id))
		.where(eq(passwortLink.tokenHash, hash(token)))
		.limit(1);
	// Ein Link meldet danach an: Sind lokale Konten inzwischen aus, gilt er nicht mehr.
	if (!l || l.entfernt || l.aussteller_weg || !(l.lokal || vom_server(l.link)) || !anmeldung_konfig().lokal) return { stand: 'unbekannt' };
	if (l.link.eingeloestAm) return { stand: 'benutzt' };
	if (l.link.laeuftAbAm.getTime() <= Date.now()) return { stand: 'abgelaufen' };
	return {
		stand: 'gueltig',
		person: { anzeigename: l.anzeigename, benutzername: l.benutzername },
		von: l.von,
		bis: l.link.laeuftAbAm
	};
}

/**
 * Setzt das neue Passwort und löst den Link ein, in einem Schritt. Alle
 * Sitzungen der Person enden (wer das Passwort vergessen hat, weiß nicht,
 * wer es sonst noch kennt); die Seite meldet sie danach auf diesem Gerät
 * neu an. Wirft `PersonFehler`, wenn der Link nicht (mehr) gilt.
 */
export async function passwort_neu_setzen(token: string, passwort: string): Promise<Benutzer> {
	if (!MUSTER.test(token) || !anmeldung_konfig().lokal) throw new PersonFehler(LINK_TEXTE.unbekannt, 404);
	const mangel = passwort_mangel(passwort);
	if (mangel) throw new PersonFehler(mangel);
	// Vor dem Rechnen: Sonst hielten erfundene Links den Server beschäftigt.
	const { stand } = await passwort_link_lesen(token);
	if (stand !== 'gueltig') throw new PersonFehler(LINK_TEXTE[stand], stand === 'unbekannt' ? 404 : 400);
	const neu = await passwort_hashen(passwort);

	const beendet: { id: string }[] = [];
	const b = await db.transaction(async (tx) => {
		// Erst die Person, dann der Link, siehe oben.
		await tx.select({ id: benutzer.id }).from(benutzer).where(inArray(benutzer.id, tx.select({ id: passwortLink.benutzerId }).from(passwortLink).where(eq(passwortLink.tokenHash, hash(token))))).for('update');
		const [l] = await tx
			.update(passwortLink)
			.set({ eingeloestAm: new Date() })
			.where(
				and(
					eq(passwortLink.tokenHash, hash(token)),
					isNull(passwortLink.eingeloestAm),
					gt(passwortLink.laeuftAbAm, sql`now()`),
					sql`not ${AUSSTELLER_WEG}`
				)
			)
			.returning({ benutzerId: passwortLink.benutzerId, angelegtVon: passwortLink.angelegtVon });
		if (!l) return null;
		const [p] = await tx
			.update(benutzer)
			.set({ passwortHash: neu })
			.where(and(eq(benutzer.id, l.benutzerId), isNull(benutzer.entferntAm), vom_server(l) ? undefined : isNotNull(benutzer.passwortHash)))
			.returning();
		// Inzwischen entfernt: Den Link nicht verbrauchen, alles zurück.
		if (!p) throw new PersonFehler(LINK_TEXTE.unbekannt, 404);
		beendet.push(...(await tx.delete(sitzung).where(eq(sitzung.benutzerId, p.id)).returning({ id: sitzung.id })));
		await tx.delete(pushAnmeldung).where(eq(pushAnmeldung.benutzerId, p.id));
		return p;
	}).catch((f) => {
		// Mit einem Passwort meldet man sich mit dem Namen an, und den gibt es nur einmal. konto.ts sieht vorher nach, dazwischen war jemand schneller.
		if (doppelt(f)) throw new PersonFehler('Mit diesem Benutzernamen meldet sich inzwischen jemand anderes an. Bitte einen neuen Link erzeugen.', 409);
		throw f;
	});
	if (!b) throw new PersonFehler((await passwort_link_lesen(token)).stand === 'benutzt' ? LINK_TEXTE.benutzt : LINK_TEXTE.abgelaufen);
	for (const s of beendet) stroeme_schliessen(s.id);
	// Wer sich vorher ausgesperrt hat, soll nicht noch warten müssen.
	bremse_freigeben(b.benutzername);
	console.log(`[personen] ${b.benutzername} hat das Passwort über einen Link neu gesetzt.`);
	return b;
}
