/**
 * Eine Maschine in der App eintragen. Gesichert wird dasselbe wie aus der Einrichtungsdatei: die Entity, an der Hus sie
 * erkennt, mit `art: maschine` und dem Zeichen, das auch die Regeln wählt (lib/durchgang.ts).
 */
import type { Sorte } from '#lib/durchgang';
import { SORTEN } from '#lib/maschinenquelle';
import { nacheinander } from './anpassen';
import { db } from './db';
import { geraet } from './db/schema';
import { EingabeFehler } from './fehler';
import { alle_bereiche, maschinenquellen_frisch, neu_bauen } from './haus';

export const maschine_anlegen = (w: { id: string; sorte: string; name: string | null; raum: string | null }) =>
	nacheinander(async () => {
		const s = SORTEN.find((x) => x.sorte === (w.sorte as Sorte));
		if (!s) throw new EingabeFehler('Diese Maschine kennt Hus nicht.');
		const q = (await maschinenquellen_frisch()).find((x) => x.id === w.id);
		if (!q) throw new EingabeFehler('Das gibt es in Home Assistant nicht mehr, oder es gehört schon zu einer Maschine.', 404);
		if (w.raum && !alle_bereiche().some((b) => b.id === w.raum)) throw new EingabeFehler('Diesen Bereich gibt es in Home Assistant nicht mehr.', 404);
		const werte = { sichtbar: true, art: 'maschine', symbol: s.sorte, name: w.name || s.name, raum: w.raum, angaben: q.wie === 'strom' ? { leistung: q.id } : q.fertig_um ? { fertig_um: q.fertig_um } : null };
		await db.insert(geraet).values({ id: q.id, ...werte }).onConflictDoUpdate({ target: geraet.id, set: werte });
		await neu_bauen();
	});
