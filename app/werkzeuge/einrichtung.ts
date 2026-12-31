/**
 * Räume, Geräte, Abläufe und Einstellungen als Datei sichern und laden, auch wenn Hus nicht startet. Gelesen, geprüft und ergänzt wird
 * mit denselben Regeln wie in der App (src/lib/server/einrichtung_pruefen.ts), das Format steht in docs/einrichtung.md, ein Beispiel in
 * werkzeuge/spielhaus.json.
 *
 *   node --experimental-strip-types werkzeuge/einrichtung.ts --lesen > einrichtung.json
 *   node --experimental-strip-types werkzeuge/einrichtung.ts < einrichtung.json
 *
 * Danach Hus neu starten, vorher weiß es nichts davon. Was es in diesem Haus nicht gibt, fällt hier nicht auf: Das weiß nur Home Assistant.
 */
import { text } from 'node:stream/consumers';
import postgres from 'postgres';
import './aufloesen.ts';
import { datenbank_url } from './datenbank.ts';

const { als_wert, datei_aus, datei_lesen, stand_aus, wechsel, zusammenfuehren } = await import('../src/lib/server/einrichtung_pruefen.ts');
const { EingabeFehler } = await import('../src/lib/server/eingabefehler.ts');
const { geladen_text, zu_gross } = await import('../src/lib/geladen.ts');
const { vorschau } = await import('../src/lib/server/vorschau.ts');
type Zeilen = Parameters<typeof stand_aus>[0];

const sql = postgres(datenbank_url(), { max: 1, onnotice: () => undefined });
const stand_lesen = async (q: postgres.Sql | postgres.TransactionSql) =>
	stand_aus({
		raum: await q<Zeilen['raum']>`select * from raum order by id`,
		geraet: await q<Zeilen['geraet']>`select * from geraet order by id`,
		ablauf: await q<Zeilen['ablauf']>`select * from ablauf order by rang, id`,
		einstellung: await q<Zeilen['einstellung']>`select * from einstellung order by schluessel`
	});

try {
	if (process.argv.includes('--lesen')) console.log(JSON.stringify(datei_aus(await stand_lesen(sql)), null, '\t'));
	else {
		const eingabe = await text(process.stdin);
		const fehler = zu_gross(Buffer.byteLength(eingabe));
		if (fehler) throw new EingabeFehler(fehler);
		const datei = datei_lesen(eingabe);
		const v = await sql.begin(async (tx) => {
			const alt = await stand_lesen(tx);
			const neu = zusammenfuehren(alt, datei);
			// Wie etwas im Haus heißt, weiß nur Home Assistant. Hier stehen die Kennungen.
			const v = vorschau(alt, neu, { raum: () => undefined, geraet: () => undefined, etage: () => undefined });
			for (const [tabelle, was] of [['raum', 'raeume'], ['geraet', 'geraete'], ['ablauf', 'ablaeufe']] as const) {
				for (const { id, neu: w } of wechsel(alt[was], neu[was])) {
					await tx`delete from ${tx(tabelle)} where id = ${id}`;
					if (w) await tx`insert into ${tx(tabelle)} ${tx({ id, ...Object.fromEntries(Object.entries(w).map(([k, x]) => [k, x && typeof x === 'object' ? tx.json(x as never) : x])) } as never)}`;
				}
			}
			for (const { id, neu: w } of wechsel(alt.einstellungen, neu.einstellungen, als_wert)) {
				await tx`delete from einstellung where schluessel = ${id}`;
				if (w !== undefined) await tx`insert into einstellung (schluessel, wert) values (${id}, ${als_wert(w)})`;
			}
			return v;
		});
		console.log([geladen_text(v), ...(v.weg.length ? ['Weggefallen ist:', ...v.weg.map((p) => `- ${p.titel}: ${p.neben}`)] : []), ...(v.anders.length + v.weg.length ? ['Jetzt Hus neu starten.'] : [])].join('\n'));
	}
} catch (e) {
	if (!(e instanceof EingabeFehler)) throw e;
	console.error(`${e.message}\nEs hat sich nichts geändert.`);
	process.exitCode = 1;
} finally {
	await sql.end();
}
