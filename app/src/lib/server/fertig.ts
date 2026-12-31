/**
 * „Spülmaschine ist fertig“, als Mitteilung. Wann eine fertig ist, verrät ihr Strom (durchgaenge.ts). Jede Person stellt für sich ein, welche sich
 * melden soll (Einstellungen › Konto), und es gilt auf allen ihren Geräten. Von selbst melden sich alle, nur nicht in der Nachtruhe: Dann kommt es
 * danach, wenn die Maschine bis dahin nicht schon wieder läuft.
 *
 * Erst vormerken, dann schicken: Startet Hus nachts neu, kommt am Morgen trotzdem alles, und nichts zweimal.
 */
import { and, asc, eq, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { zu_melden, type Ende } from '#lib/durchgang';
import { in_ruhe, seit_wann, type Ruhe } from '#lib/zeit';
import { db } from './db';
import { benutzer, fertigMeldung, pushAnmeldung, type Benutzer } from './db/schema';
import { EingabeFehler } from './fehler';
import { an_person, push_bereit } from './push';
import { erledigt } from './zuletzt';

/** So viele Stunden steht etwas höchstens aus: länger als jede Nachtruhe. */
const STEHT_AUS = 24;
/** So viele Stunden versucht es der Push-Dienst, wenn ein Gerät kein Netz hat. */
const ZUSTELLEN = 12;

/** Gerade zu Ende, und seit wann. `wartet`: So viele Sekunden muss es her sein (lib/durchgang.ts › NEULING_S). */
export type Fertig = { id: string; ende: Ende; wartet?: number };

const dabei = and(isNull(benutzer.entferntAm), ne(benutzer.rolle, 'anzeige'));

/** Je Maschine eine: Die nächste Ladung ersetzt die vorige. */
const marke = (id: string) => `fertig-${id}`;

/** Was davon schon vorgemerkt ist, je Maschine der Schluss. Spart die Frage an die Datenbank, sonst stünde sie jede Minute an. */
const bekannt = new Map<string, number>();

async function vormerken({ id, ende, wartet }: Fertig, jetzt: number): Promise<void> {
	if (!zu_melden(ende, jetzt, wartet) || ende.von < (bekannt.get(id) ?? 0)) return;
	const wer = await db.selectDistinct({ id: benutzer.id }).from(benutzer).innerJoin(pushAnmeldung, eq(pushAnmeldung.benutzerId, benutzer.id)).where(dabei);
	const werte = { fertigUm: new Date(ende.um * 1000), gesehen: ende.gesehen, offen: true };
	if (wer.length)
		await db
			.insert(fertigMeldung)
			.values(wer.map((b) => ({ benutzerId: b.id, geraetId: id, ...werte })))
			.onConflictDoUpdate({
				target: [fertigMeldung.benutzerId, fertigMeldung.geraetId],
				set: { ...werte, offen: sql`${fertigMeldung.an}` },
				// Fing dieser Durchgang vor dem letzten Schluss an, ist es derselbe: Hus hat ihn nur anders gerechnet, oder sie pumpte doch noch ab.
				setWhere: or(isNull(fertigMeldung.fertigUm), lte(fertigMeldung.fertigUm, new Date(ende.von * 1000)))
			});
	bekannt.set(id, ende.um);
}

/** Einmal in der Minute, nachdem die Maschinen gerechnet sind. `name`: `null`, wenn es sie in Hus gerade nicht gibt. */
export async function fertig_melden(l: Fertig[], { name, laeuft, jetzt }: { name: (id: string) => string | null; laeuft: (id: string) => boolean; jetzt: number }): Promise<void> {
	if (!push_bereit()) return;
	for (const f of l) await vormerken(f, jetzt);
	for (const id of bekannt.keys()) if (laeuft(id)) erledigt(marke(id));
	const offen = await db.select({ m: fertigMeldung, von: benutzer.ruheVon, bis: benutzer.ruheBis }).from(fertigMeldung).innerJoin(benutzer, eq(benutzer.id, fertigMeldung.benutzerId)).where(and(fertigMeldung.offen, dabei)).orderBy(asc(fertigMeldung.fertigUm));
	const schicken = async ({ m, von, bis }: (typeof offen)[number]) => {
		const [wie, um, uhr] = [name(m.geraetId), m.fertigUm!.getTime() / 1000, new Date(jetzt * 1000)];
		// Läuft sie schon wieder, war jemand da.
		const vorbei = laeuft(m.geraetId) || jetzt - um > STEHT_AUS * 3600;
		// Fehlt sie in Home Assistant, dann vielleicht nur bis zum nächsten Einlesen.
		if (!vorbei && (!wie || in_ruhe(ruhe_aus(von, bis), uhr))) return;
		const diese = and(eq(fertigMeldung.benutzerId, m.benutzerId), eq(fertigMeldung.geraetId, m.geraetId), eq(fertigMeldung.fertigUm, m.fertigUm!));
		// Erst streichen, dann schicken: lieber eine verlieren als dieselbe zweimal.
		await db.update(fertigMeldung).set({ offen: false }).where(diese);
		if (vorbei) return;
		const { geraete, angekommen, ungewiss, abgelehnt = 0 } = await an_person(m.benutzerId, {
			titel: `${wie} ist fertig`,
			text: m.gesehen ? `${seit_wann(um, uhr).replace('seit', 'Seit')} Uhr.` : undefined,
			pfad: `/geraet/${encodeURIComponent(m.geraetId)}`,
			marke: marke(m.geraetId),
			stunden: ZUSTELLEN
		});
		// Kein Gerät war zu erreichen: in einer Minute noch einmal. Was der Push-Dienst ablehnt, etwa nach neuen Schlüsseln, lehnt er dann auch ab.
		if (geraete > abgelehnt && !angekommen && !ungewiss) await db.update(fertigMeldung).set({ offen: true }).where(and(diese, fertigMeldung.an));
	};
	// Zugleich: Antwortet ein Push-Dienst nicht, warten die anderen nicht mit.
	await Promise.all(offen.map(schicken));
}

/* ------------------------------------------------------------------ */
/* Was jemand wissen will                                               */
/* ------------------------------------------------------------------ */

const ruhe_aus = (von: number | null, bis: number | null): Ruhe => (von === null || bis === null || von === bis ? null : { von, bis });
export const ruhe_von = (b: Pick<Benutzer, 'ruheVon' | 'ruheBis'>): Ruhe => ruhe_aus(b.ruheVon, b.ruheBis);

/** Welche sich bei dieser Person nicht melden sollen. */
export async function stumme(benutzer_id: string): Promise<Set<string>> {
	const l = await db.select({ id: fertigMeldung.geraetId }).from(fertigMeldung).where(and(eq(fertigMeldung.benutzerId, benutzer_id), eq(fertigMeldung.an, false)));
	return new Set(l.map((x) => x.id));
}

/** Schaltet jemand eine ab, soll auch nicht mehr kommen, was noch aussteht. */
export async function maschine_waehlen(b: Benutzer, geraet_id: string, an: boolean): Promise<void> {
	await db
		.insert(fertigMeldung)
		.values({ benutzerId: b.id, geraetId: geraet_id, an })
		.onConflictDoUpdate({ target: [fertigMeldung.benutzerId, fertigMeldung.geraetId], set: { an, ...(an ? {} : { offen: false }) } });
}

const ist_stunde = (n: number) => Number.isInteger(n) && n >= 0 && n < 24;
export async function ruhe_setzen(b: Benutzer, ruhe: Ruhe): Promise<void> {
	if (ruhe && !(ist_stunde(ruhe.von) && ist_stunde(ruhe.bis))) throw new EingabeFehler('Die Nachtruhe braucht zwei volle Stunden.');
	if (ruhe && ruhe.von === ruhe.bis) throw new EingabeFehler('Von und bis sind gleich, so wäre nie Ruhe.');
	await db.update(benutzer).set({ ruheVon: ruhe?.von ?? null, ruheBis: ruhe?.bis ?? null }).where(eq(benutzer.id, b.id));
}
