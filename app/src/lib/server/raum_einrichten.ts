import { isDeepStrictEqual } from 'node:util';
import { sql } from 'drizzle-orm';
import { nach_art, nach_etage } from '#lib/einstellungen';
import { lampen_im_plan } from '#lib/lichtentwurf';
import { db } from './db';
import { geraet, raum } from './db/schema';
import { einstellung_lesen, einstellung_setzen } from './einstellung';
import { EingabeFehler } from './fehler';
import { alle_bereiche, beim_einstellen as nacheinander, haus, kandidaten, neu_bauen } from './haus';
import { lichtplan_lesen } from './raumlicht';

/** Ein Raum je Entwurf. Eine Änderung im Nachbarzimmer bleibt stehen, auch wenn sie erst nach dem Öffnen kam. */
export const licht_anpassen = (id: string, vorher: unknown, plan: unknown) =>
	nacheinander(() => neu_bauen(async () => {
		const h = haus();
		if (!h.raeume.some((r) => r.id === id)) throw new EingabeFehler('Diesen Raum zeigt Hus nicht mehr.');
		const lesen = (wert: unknown) => {
			const l = lichtplan_lesen({ [id]: wert });
			if ('fehler' in l) throw new EingabeFehler(l.fehler);
			return l.plan[id];
		};
		const neu = lesen(plan);
		const gespeichert = await einstellung_lesen('licht');
		let roh;
		try {
			roh = JSON.parse(gespeichert ?? '{}');
		} catch {
			roh = null;
		}
		if (!roh || typeof roh !== 'object' || Array.isArray(roh)) throw new EingabeFehler('Die gespeicherten Lichtgruppen sind unlesbar. Prüfe die Einrichtungsdatei.');
		const alt = lesen(Object.hasOwn(roh, id) ? roh[id] : {});
		if (isDeepStrictEqual(alt, neu)) return;
		if (!isDeepStrictEqual(alt, lesen(vorher))) throw new EingabeFehler('Inzwischen hat jemand das Licht in diesem Raum geändert. Öffne das Blatt erneut.');
		// Eine ausgebaute Lampe darf ihren Platz behalten. Neue müssen in Hus wählbar sein.
		const bekannt = new Set(lampen_im_plan(alt));
		if (lampen_im_plan(neu).some((x) => !bekannt.has(x) && h.geraete[x]?.art !== 'licht')) throw new EingabeFehler('Eine der Lampen gibt es nicht mehr. Wähle die Lampen erneut.');
		const nebenan = new Set([...alle_bereiche().map((b) => b.id), ...(alt.nebenan ?? []).map((r) => r.raum)]);
		if (neu.nebenan?.some((r) => !nebenan.has(r.raum))) throw new EingabeFehler('Einen der Nachbarräume gibt es nicht mehr.');
		if (Object.keys(neu).length) roh[id] = neu;
		else delete roh[id];
		if (Object.keys(roh).length > 500) throw new EingabeFehler('Hus kann Licht für höchstens 500 Räume speichern.');
		await einstellung_setzen('licht', Object.keys(roh).length ? JSON.stringify(roh) : null);
	}));

/** Etage oder Gerätegruppe. Nur eine vollständige Umsortierung der aktuellen Liste darf die Ränge ersetzen. */
export const ordnen = (id: string, gruppe: FormDataEntryValue | null, vorher: unknown, neu: unknown) =>
	nacheinander(() => neu_bauen(async () => {
		const liste = gruppe === null
			? nach_etage(haus()).find((e) => e.id === id)?.raeume
			: nach_art(kandidaten().filter((g) => g.sichtbar && (g.raum ?? 'ohne') === id)).find((a) => a.name === gruppe)?.l;
		if (!liste?.length || liste.length > 2001) throw new EingabeFehler('Diese Liste lässt sich nicht sortieren.');
		const jetzt = liste.map((x) => x.id);
		const ids = new Set(jetzt);
		if (neu !== null && (!Array.isArray(neu) || neu.length !== jetzt.length || new Set(neu).size !== jetzt.length || neu.some((x) => !ids.has(x)))) throw new EingabeFehler('Die Liste ist nicht mehr vollständig. Öffne sie erneut.');
		if (!isDeepStrictEqual(jetzt, vorher)) {
			if (isDeepStrictEqual(jetzt, neu)) return;
			throw new EingabeFehler('Die Reihenfolge hat sich inzwischen geändert. Öffne die Liste erneut.');
		}
		// Ein einziger Schreibvorgang. Alle anderen Felder bleiben unangetastet. Neue Einträge (100) folgen der eigenen Reihenfolge.
		const anfang = Math.max(-1000, Math.min(1, 100 - jetzt.length));
		const werte = (neu ?? jetzt).map((id: string, i: number) => ({ id, rang: neu === null ? null : anfang + i }));
		const tabelle = gruppe === null ? raum : geraet;
		await db.insert(tabelle).values(werte).onConflictDoUpdate({ target: tabelle.id, set: { rang: sql`excluded.rang` } });
	}));
