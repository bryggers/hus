/**
 * Was an einem Gerät zu pflegen ist. Es steht in Pleje, und Hus liest es über Home Assistant (server/pflege.ts). Hier wird aus
 * dessen Antwort, was auf der Seite steht, und hier wird verglichen, welches Gerät in Pleje dasselbe sein könnte. Rein und getestet.
 */
import type { Art } from './haus';

/** Woran Hus nach Pflege fragt. An Fenstern, Rollläden und Lampen nicht: „Fenster“ in Pleje meint alle im Haus, und Hus fragte an jedem einzelnen. */
const ARTEN: readonly Art[] = ['maschine', 'schalter', 'tor', 'schloss', 'maeher', 'sauger'];
export const kann_pflege = (art: Art): boolean => ARTEN.includes(art);

/** `wann` in den Worten von Pleje: „noch 12 Läufe“, „seit 6 Tagen“. `dran`: überfällig oder in den nächsten Tagen. Nur das lässt sich in Hus abhaken. */
export type Aufgabe = { id: number; titel: string; neben: string | null; wann: string; dran: boolean; ueberfaellig: boolean };
export type Material = { id: number; name: string; neben: string | null; da: string; knapp: boolean };
export type PlejeGeraet = { id: number; name: string; raum: string | null; aufgaben: Aufgabe[]; material: Material[] };

/** `frage`: Eins in Pleje heißt genauso, aber ob es dasselbe ist, hat noch niemand gesagt. `raum`: nur, wenn dort mehrere so heißen. `stumm`: Es lässt sich gerade nicht lesen. */
/** `material: null`: Es lässt sich gerade nicht lesen, die Aufgaben schon. */
export type Pflege = { art: 'da'; aufgaben: Aufgabe[]; material: Material[] | null } | { art: 'frage'; id: number; name: string; raum?: string } | { art: 'stumm' };

/* ---------- Lesen ---------- */

/* Die Antwort kommt durch zwei fremde Programme. Was nicht passt, fehlt, und der Rest bleibt stehen. */
type Roh = Record<string, unknown>;
const objekt = (w: unknown): Roh | null => (w && typeof w === 'object' && !Array.isArray(w) ? (w as Roh) : null);
const objekte = (w: unknown): Roh[] => (Array.isArray(w) ? w.map(objekt).filter((x) => x !== null) : []);
const wort = (w: unknown): string | null => (typeof w === 'string' && w.trim() ? w.trim() : null);
const zahl = (w: unknown): number | null => (typeof w === 'number' && Number.isFinite(w) ? w : null);
const nummer = (w: unknown): number | null => (typeof w === 'number' && Number.isSafeInteger(w) && w > 0 ? w : null);

function aufgabe_lesen(w: Roh): Aufgabe | null {
	const [id, titel, text] = [nummer(w.id), wort(w.titel), wort(w.text) ?? ''];
	if (!id || !titel) return null;
	return {
		id,
		titel,
		// Nach einem Zähler gibt es keinen Rhythmus, und wie lange es noch reicht, steht daneben.
		neben: w.art === 'zaehler' ? null : wort(w.rhythmus),
		wann: text === 'jetzt' ? 'jetzt dran' : text,
		dran: w.stand === 'ueberfaellig' || w.stand === 'woche',
		ueberfaellig: w.stand === 'ueberfaellig'
	};
}

const anzahl = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const bestand_text = (n: number, einheit: string | null) => (n <= 0 ? (einheit ? 'nichts mehr' : 'keine mehr') : `noch ${anzahl.format(n)}${einheit && n !== 1 ? `\u00a0${einheit}` : ''}`);

function material_lesen(w: Roh): Material | null {
	const [id, name, bestand] = [nummer(w.id), wort(w.name), zahl(w.bestand)];
	// Nie gezählt sagt auch nichts.
	if (!id || !name || bestand === null) return null;
	return { id, name, neben: objekte(w.unterwegs).length ? 'bestellt' : null, da: bestand_text(bestand, wort(w.einheit)), knapp: (zahl(w.fehlt) ?? 0) > 0 };
}

/** Aus den Antworten auf `pleje.get_tasks` und `pleje.get_material`: jedes Gerät mit dem, was daran ansteht, in der Reihenfolge von Pleje, das Dringende zuerst. */
export function pleje_lesen(aufgaben: unknown, material: unknown): PlejeGeraet[] {
	const l = new Map<number, PlejeGeraet>();
	const geraet = (w: unknown, raum: string | null): PlejeGeraet | null => {
		const [id, name] = [nummer(objekt(w)?.id), wort(objekt(w)?.name)];
		if (!id || !name) return null;
		const g = l.get(id) ?? { id, name, raum: null, aufgaben: [], material: [] };
		g.raum ??= raum;
		l.set(id, g);
		return g;
	};
	/** Material → die Geräte, deren Aufgaben es brauchen. */
	const gebraucht = new Map<number, Set<PlejeGeraet>>();
	for (const w of objekte(objekt(aufgaben)?.aufgaben)) {
		const [g, a, m] = [geraet(w.geraet, wort(w.raum)), aufgabe_lesen(w), nummer(objekt(w.material)?.id)];
		if (!g || !a) continue;
		g.aufgaben.push(a);
		if (m) gebraucht.set(m, (gebraucht.get(m) ?? new Set<PlejeGeraet>()).add(g));
	}
	for (const w of objekte(objekt(material)?.material)) {
		const m = material_lesen(w);
		// Eine ältere Integration nennt das Gerät nicht. Dann kennt Hus nur, was an einer Aufgabe hängt.
		const eigenes = m && geraet(w.geraet, null);
		if (m) for (const g of new Set([...(eigenes ? [eigenes] : []), ...(gebraucht.get(m.id) ?? [])])) g.material.push(m);
	}
	return [...l.values()];
}

/* ---------- Dasselbe Gerät? ---------- */

const schlicht = (s: string) => (s.normalize('NFC').toLocaleLowerCase('de').match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
/**
 * Welches Gerät in Pleje so heißt. An der Kennung aus Home Assistant sieht man es nicht: Hus kennt die Steckdose einer Spülmaschine,
 * Pleje den Zähler ihrer Läufe, und das sind dort zwei Geräte. Es zählt nur der ganze Name, denn „Garage“ steckt auch in „Kühlschrank
 * Garage“. Heißen mehrere so, entscheidet der Raum, und sonst niemand. Auch dann ist es nur ein Vorschlag.
 *
 * `vergeben`: Diese gehören schon zu einem anderen Gerät. Sie zählen trotzdem mit: Sonst bliebe von zwei Kühlschränken der übrig, der
 * es gerade nicht ist.
 */
export function dasselbe(namen: string[], raum: string | null, alle: PlejeGeraet[], vergeben: ReadonlySet<number> = new Set()): { geraet: PlejeGeraet; mehrere: boolean } | null {
	const gesucht = new Set(namen.map(schlicht).filter(Boolean));
	const l = alle.filter((g) => gesucht.has(schlicht(g.name)));
	const hier = l.length < 2 ? l : raum ? l.filter((g) => g.raum && schlicht(g.raum) === schlicht(raum)) : [];
	return hier.length === 1 && !vergeben.has(hier[0].id) ? { geraet: hier[0], mehrere: l.length > 1 } : null;
}
