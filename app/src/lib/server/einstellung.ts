/** Einzelne Einstellungen des Haushalts (Tabelle `einstellung`). Fehlt eine, gilt der Standard. */
import { NEUE_ANZEIGE } from '#lib/anzeige';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { einstellung } from './db/schema';

/**
 * `anzeige:<id>`: Ansicht und Freigaben eines Bildschirms, an das Konto gebunden.
 * `strom`: JSON mit `netz`, `sonne`, `speicher`, `haus` (Entities für die Leistung); ohne sie nimmt
 * Hus die aus dem Energie-Dashboard von Home Assistant.
 * `rollladen_mitte`: der mittlere Knopf unter den Rollläden, Prozent offen.
 * `nur_zeigen`: JSON-Liste, was Hus nicht schaltet (lib/rollen.ts › GRUPPEN).
 * `ha_namen`: `an` = Programme ohne eigene Freigaben erfahren, wer etwas getan hat.
 * `grundriss`: JSON, wo die Zimmer liegen (lib/grundriss.ts › Grundriss).
 * `regner`: JSON, wo im Garten Regner stehen und wie weit sie reichen (lib/regner.ts › Regner[]).
 * `leuchten`: JSON, wo die Lampen hängen und wie hell sie sind (lib/leuchten.ts › Leuchtenplan).
 * `licht`: JSON, je Raum, welche Lampen zusammen gedimmt werden (lib/raumlicht.ts › Lichtplan).
 * `klingel`: JSON, woran Hus merkt, dass es klingelt (lib/server/klingel.ts).
 * `muell`: JSON, woran Hus merkt, dass der Müll schon draußen steht (lib/server/muell.ts).
 * `auto`: JSON, welcher Sensor sagt, was ein Auto noch im Tank oder im Akku hat (lib/server/auto.ts).
 * `wetter`: die Wetter-Entity, wenn es eine andere sein soll als die am Grundriss oder die gefundene (lib/server/wetterquelle.ts).
 * `unterwegs`: JSON, wer an der Wand steht, solange er nicht zu Hause ist (lib/server/unterwegsplan.ts).
 * `apps`: JSON, welche Apps in der Fernbedienung stehen und wie groß (lib/apps.ts › Appwahl).
 * `erkannt`: JSON, was Hus selbst am Namen oder am Raum als Tor oder Türöffner erkannt hat (lib/server/erkannt.ts). In der Einrichtungsdatei steht es nicht.
 * `erste_schritte`: `aus`, wenn sie niemand mehr sehen will, sonst JSON-Liste, was jemand für erledigt erklärt hat (lib/schritte.ts).
 */
export type EinstellungName = `anzeige:${string}` | 'strom' | 'rollladen_mitte' | 'nur_zeigen' | 'ha_namen' | 'grundriss' | 'leuchten' | 'regner' | 'licht' | 'klingel' | 'muell' | 'auto' | 'unterwegs' | 'wetter' | 'apps' | 'erkannt' | 'erste_schritte';

/** Neue und zurückgesetzte Bildschirme starten ohne Standorte und Schaltrechte. */
export async function anzeige_zuruecksetzen(tx: Pick<typeof db, 'insert'>, id: string) {
	const wert = JSON.stringify(NEUE_ANZEIGE);
	await tx.insert(einstellung).values({ schluessel: `anzeige:${id}`, wert }).onConflictDoUpdate({ target: einstellung.schluessel, set: { wert } });
}

export async function einstellung_lesen(name: EinstellungName): Promise<string | null> {
	const [z] = await db.select({ wert: einstellung.wert }).from(einstellung).where(eq(einstellung.schluessel, name));
	return z?.wert ?? null;
}

/** `null` stellt den Standard wieder her. */
export async function einstellung_setzen(name: EinstellungName, wert: string | null) {
	if (wert === null) await db.delete(einstellung).where(eq(einstellung.schluessel, name));
	else await db.insert(einstellung).values({ schluessel: name, wert }).onConflictDoUpdate({ target: einstellung.schluessel, set: { wert } });
}

/** Nur, solange dort noch `alt` steht: Vielleicht sichert gerade jemand etwas anderes. */
export async function einstellung_ersetzen(name: EinstellungName, alt: string, neu: string) {
	await db.update(einstellung).set({ wert: neu }).where(and(eq(einstellung.schluessel, name), eq(einstellung.wert, alt)));
}
