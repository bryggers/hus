/**
 * Für den Notfall am Server: Eine Person kommt nicht mehr herein oder hat das
 * Gerät mit ihrem Face ID verloren, und niemand anderes in Hus kann helfen.
 * Beschrieben in docs/installation.md, „Ausgesperrt?“.
 *
 *   node --experimental-strip-types werkzeuge/konto.ts <benutzername>
 *
 * Meldet sie überall ab, entfernt ihr Face ID und gibt einen Link für ein neues
 * Passwort aus, auch wenn sie bisher keins hatte. Er gilt eine Stunde und einmal.
 */
import { createHash, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { datenbank_url } from './datenbank.ts';

type Person = { id: string; benutzername: string; anzeigename: string; rolle: string; mit_passwort: boolean; gesehen: Date | null };
const gesucht = process.argv[2]?.trim();
if (!gesucht) {
	console.error('Aufruf: node --experimental-strip-types werkzeuge/konto.ts <benutzername>');
	process.exit(2);
}
const sql = postgres(datenbank_url(), { max: 1, onnotice: () => undefined });
/** Mit Passwort meldet man sich mit dem Namen an. Den gibt es deshalb nur einmal, auch unter Entfernten. */
const vergeben = async (name: string) => (await sql`select 1 from benutzer where lower(benutzername) = ${name.toLowerCase()} and passwort_hash is not null`).length > 0;
/** Welche Uhr im Haus gilt, weiß nur Hus selbst, oft erst aus Home Assistant. */
const in_utc = (d: Date) => `${d.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC`;
const zeile = (p: Person) => `  ${p.id}  ${p.anzeigename} (${p.benutzername}), ${{ alles: 'Alles', kind: 'Kind', anzeige: 'Anzeige' }[p.rolle] ?? p.rolle}, ${p.mit_passwort ? 'mit' : 'ohne'} Passwort, zuletzt da ${p.gesehen ? in_utc(p.gesehen) : 'nie'}`;

try {
	const alle = await sql<Person[]>`select id, benutzername, anzeigename, rolle, passwort_hash is not null as mit_passwort, zuletzt_gesehen_am as gesehen from benutzer where entfernt_am is null order by lower(benutzername), angelegt_am`;
	const treffer = alle.filter((p) => p.id === gesucht || p.benutzername.toLowerCase() === gesucht.toLowerCase());
	if (treffer.length !== 1) {
		console.error(treffer.length ? `Mehrere heißen „${gesucht}“. Bitte noch einmal, mit der Kennung vorn statt des Namens:` : `Niemand heißt „${gesucht}“.${alle.length ? ' Es gibt:' : ' Hier hat noch niemand ein Konto.'}`);
		for (const p of treffer.length ? treffer : alle) console.error(zeile(p));
		process.exitCode = 1;
	} else {
		const [p] = treffer;
		let name = p.benutzername;
		for (let n = 2; !p.mit_passwort && (await vergeben(name)); n++) name = `${p.benutzername}${n}`;
		// Wie lib/server/personen.ts › passwort_link_anlegen: gespeichert ist nur der SHA-256.
		const token = randomBytes(24).toString('base64url');
		const { sitzungen, face_id } = await sql.begin(async (tx) => {
			await tx`update benutzer set benutzername = ${name} where id = ${p.id}`;
			const sitzungen = (await tx`delete from sitzung where benutzer_id = ${p.id}`).count;
			const face_id = (await tx`delete from passkey where benutzer_id = ${p.id}`).count;
			// Auf einem verlorenen Gerät kommt auch keine Mitteilung mehr an.
			await tx`delete from push_anmeldung where benutzer_id = ${p.id}`;
			await tx`delete from passwort_link where benutzer_id = ${p.id}`;
			await tx`insert into passwort_link (token_hash, benutzer_id, laeuft_ab_am) values (${createHash('sha256').update(token).digest('hex')}, ${p.id}, now() + interval '1 hour')`;
			if (face_id) await tx`insert into protokoll (benutzer_id, geraet, text) values (${p.id}, 'face_id', 'Passkeys am Server zurückgesetzt')`;
			return { sitzungen, face_id };
		});
		console.log(`${p.anzeigename}: überall abgemeldet. Beendete Sitzungen: ${sitzungen}, entfernte Passkeys: ${face_id}.

Neues Passwort setzen, eine Stunde lang und nur einmal:
  ${(process.env.ORIGIN || 'http://localhost:3200').replace(/\/$/, '')}/passwort/${token}
Benutzername dazu: ${name}${name === p.benutzername ? '' : `, denn mit „${p.benutzername}“ meldet sich schon ein anderes Konto an`}

Gilt der Link nicht, ist die Anmeldung mit Passwort ausgeschaltet: LOKALE_KONTEN=an setzen und Hus neu starten.
Wer sich über OpenID Connect anmeldet und das noch kann, braucht ihn nicht.`);
	}
} finally {
	await sql.end();
}
