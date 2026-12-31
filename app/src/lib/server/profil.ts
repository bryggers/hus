/** Was jede Person an sich selbst ändert (Einstellungen › Konto): das Passwort eines lokalen Kontos. */
import { and, eq, isNull, ne, or } from 'drizzle-orm';
import { anmeldung_konfig } from './anmeldung_konfig';
import { sitzungs_hash } from './auth';
import { db } from './db';
import { benutzer, passwortLink, pushAnmeldung, sitzung, type Benutzer } from './db/schema';
import { EingabeFehler } from './fehler';
import { stroeme_schliessen } from './live';
import { benutzername_mangel, benutzername_vergeben, eigenes_passwort_pruefen, passwort_hashen, passwort_mangel, wartezeit_text } from './passwort';

/**
 * Passwort ändern: nur mit dem alten. Alle anderen Sitzungen dieser
 * Person enden, und ein offener Link zum Neusetzen gilt nicht mehr; die
 * eigene Sitzung bleibt. Wer das Passwort ändert, weil es jemand kennt,
 * wirft ihn damit hinaus.
 */
export async function passwort_aendern(b: Benutzer, alt: string, neu: string, eigene_sitzung: string | undefined) {
	const [frisch] = await db.select({ hash: benutzer.passwortHash }).from(benutzer).where(eq(benutzer.id, b.id));
	if (!frisch?.hash) throw new EingabeFehler('Dieses Konto meldet sich nicht mit Passwort an.');
	const r = await eigenes_passwort_pruefen(b.benutzername, alt, frisch.hash);
	if (!r.ok) {
		throw new EingabeFehler(r.warten_ms > 0 ? `Zu viele Fehlversuche. Bitte in ${wartezeit_text(r.warten_ms)} erneut versuchen.` : 'Das bisherige Passwort stimmt nicht.');
	}
	const mangel = passwort_mangel(neu);
	if (mangel) throw new EingabeFehler(mangel);
	const passwortHash = await passwort_hashen(neu);
	const eigene = eigene_sitzung && sitzungs_hash(eigene_sitzung);
	const weg = await db.transaction(async (tx) => {
		await tx.update(benutzer).set({ passwortHash }).where(eq(benutzer.id, b.id));
		await tx.delete(passwortLink).where(eq(passwortLink.benutzerId, b.id));
		// Auf den anderen Geräten enden auch die Mitteilungen.
		await tx.delete(pushAnmeldung).where(and(eq(pushAnmeldung.benutzerId, b.id), eigene ? or(isNull(pushAnmeldung.sitzung), ne(pushAnmeldung.sitzung, eigene)) : undefined));
		return tx
			.delete(sitzung)
			.where(and(eq(sitzung.benutzerId, b.id), eigene ? ne(sitzung.id, eigene) : undefined))
			.returning({ id: sitzung.id });
	});
	for (const s of weg) stroeme_schliessen(s.id);
	return weg.length;
}

/** Ein Konto, das bisher nur über einen Anbieter oder Home Assistant hereinkommt, bekommt ein Passwort dazu. */
export async function passwort_festlegen(b: Benutzer, benutzername: string, neu: string) {
	if (b.passwortHash) throw new EingabeFehler('Dieses Konto hat schon ein Passwort.');
	if (!anmeldung_konfig().lokal) throw new EingabeFehler('Die Anmeldung mit Passwort ist ausgeschaltet.');
	const name = benutzername.trim();
	const mangel = benutzername_mangel(name) ?? passwort_mangel(neu);
	if (mangel) throw new EingabeFehler(mangel);
	if (await benutzername_vergeben(name)) throw new EingabeFehler('Diesen Benutzernamen gibt es schon.');
	await db.update(benutzer).set({ benutzername: name, passwortHash: await passwort_hashen(neu) }).where(eq(benutzer.id, b.id));
	console.log(`[konto] ${name} meldet sich jetzt auch mit Passwort an.`);
}
