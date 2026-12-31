/**
 * Leuchten auf dem Server: prüft, was jemand eingestellt hat (Einstellung `leuchten`), und macht
 * daraus mit dem Haus aus Home Assistant die Liste für den Grundriss (lib/leuchten.ts).
 */
import type { Punkt } from '#lib/flaechen';
import { alle_zerlegen, GRENZEN, type Lampenteil, type Leuchte, type Leuchtenplan } from '#lib/leuchten';
import { deuten, einzelne, ENTITY, mitglieder, type Def, type HaZustand } from './ha/modell';

type Roh = Record<string, unknown>;
const ist_objekt = (w: unknown): w is Roh => !!w && typeof w === 'object' && !Array.isArray(w);
/** Etwas neben dem Raum darf sie stehen, etwa im Durchgang oder vor dem Haus. */
const ist_punkt = (w: unknown): w is Punkt => Array.isArray(w) && w.length === 2 && w.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 5);
const zwischen = (w: unknown, [von, bis]: readonly [number, number]) => typeof w === 'number' && Number.isFinite(w) && w >= von && w <= bis;
/** Mehr hat kein Haus, und jede wird für jede offene Seite gerechnet. */
const HOECHSTENS = 1000;

/** Was an einer Leuchte nicht stimmt, in einem Satz, sonst `null`. */
export function leuchte_fehler(id: string, w: unknown): string | null {
	const wo = `Leuchten, ${id.slice(0, 80)}`;
	if (!ENTITY.test(id) || !id.startsWith('light.')) return `${wo}: Das ist keine Lampe aus Home Assistant.`;
	if (!ist_objekt(w)) return `${wo}: Hier gehört ein Objekt hin.`;
	const fremd = Object.keys(w).filter((k) => !['raum', 'ort', 'bis', 'weitere', 'lumen', 'weite'].includes(k));
	if (fremd.length) return `${wo}: ${fremd.join(', ')} kennt Hus nicht.`;
	if (w.raum !== undefined && (typeof w.raum !== 'string' || !w.raum.trim() || w.raum.length > 80 || !w.raum.isWellFormed() || w.raum.includes('\0') || !w.ort)) return `${wo}: „raum“ ist die Kennung des Bereichs, in dem sie hängt, und braucht „ort“.`;
	if (w.ort !== undefined && !ist_punkt(w.ort)) return `${wo}: „ort“ sind zwei Zahlen, der Anteil in Breite und Tiefe des Raums.`;
	if (w.bis !== undefined && (!ist_punkt(w.bis) || !w.ort)) return `${wo}: „bis“ ist das andere Ende eines Bands und braucht „ort“.`;
	if (w.weitere !== undefined && (!Array.isArray(w.weitere) || w.weitere.length > GRENZEN.weitere || !w.weitere.every(ist_punkt) || !w.ort || w.bis)) return `${wo}: „weitere“ ist eine Liste von höchstens ${GRENZEN.weitere} Stellen neben „ort“, nicht zusammen mit „bis“.`;
	if (w.lumen !== undefined && !zwischen(w.lumen, GRENZEN.lumen)) return `${wo}: „lumen“ ist eine Zahl von ${GRENZEN.lumen.join(' bis ')}.`;
	if (w.weite !== undefined && !zwischen(w.weite, GRENZEN.weite)) return `${wo}: „weite“ sind ${GRENZEN.weite.join(' bis ')} Meter.`;
	return null;
}

/** Aus der Datenbank: Passt eine Zeile nicht, fehlt nur sie, nicht alle. */
export function leuchten_lesbar(w: unknown): Leuchtenplan | undefined {
	if (!ist_objekt(w)) return undefined;
	const gut = Object.entries(w).filter(([id, e]) => {
		const fehler = leuchte_fehler(id, e);
		if (fehler) console.warn(`Hus: ${fehler}`);
		return !fehler;
	});
	return Object.fromEntries(gut.slice(0, HOECHSTENS)) as Leuchtenplan;
}

/** Aus einer Datei oder der Oberfläche: Stimmt etwas nicht, gilt nichts davon. */
export function leuchten_fehler(w: unknown): string | null {
	if (!ist_objekt(w)) return 'Leuchten: Hier gehört ein Objekt hin.';
	if (Object.keys(w).length > HOECHSTENS) return `Leuchten: Es gehen höchstens ${HOECHSTENS}.`;
	for (const [id, e] of Object.entries(w)) {
		const fehler = leuchte_fehler(id, e);
		if (fehler) return fehler;
	}
	return null;
}

type Zustaende = ReadonlyMap<string, HaZustand>;
type Lampen = ReadonlyMap<string, Def>;
const lichter_in = (id: string, zustaende: Zustaende) => [...new Set(mitglieder(zustaende.get(id)))].filter((x) => x !== id && x.startsWith('light.') && zustaende.has(x));

/** Durch alle Gruppen hindurch die einzelnen Leuchtmittel. */
const leuchtmittel_in = (id: string, zustaende: Zustaende) => einzelne(id, zustaende).filter((x) => x.startsWith('light.') && zustaende.has(x));

/** Welche Leuchtmittel einer Lampe Hus auch für sich zeigt, einzeln oder als kleinere Gruppe: Sie leuchten schon. */
function schon_gezeigt(lampe: string, lampen: Lampen, zustaende: Zustaende): ReadonlySet<string> {
	const hier = new Set(leuchtmittel_in(lampe, zustaende));
	const schon = new Set<string>();
	for (const l of lampen.keys()) {
		const m = l === lampe ? [] : leuchtmittel_in(l, zustaende);
		// Zwei Gruppen aus denselben Lampen: Eine von beiden leuchtet.
		if ((m.length < hier.size || (m.length === hier.size && l < lampe)) && m.every((x) => hier.has(x))) m.forEach((x) => schon.add(x));
	}
	return schon;
}
/** Zeigt Hus alles, was in einer Gruppe steckt, auch für sich, leuchtet sie nicht noch einmal. */
export function leuchtet(id: string, lampen: Lampen, zustaende: Zustaende): boolean {
	const [m, schon] = [leuchtmittel_in(id, zustaende), schon_gezeigt(id, lampen, zustaende)];
	return !m.length || m.some((x) => !schon.has(x));
}

/**
 * Was direkt in einer Gruppe steckt und nicht schon für sich leuchtet: einzelne Leuchtmittel oder
 * wieder Gruppen. Nennt sie nur die Leuchtmittel, gibt es für einen Teil davon aber eine eigene
 * Gruppe, zählt die: Acht Strahler können zwei Deckenleuchten mit je vieren sein.
 */
export function darin(id: string, lampen: Lampen, zustaende: Zustaende, schon = schon_gezeigt(id, lampen, zustaende)): string[] {
	let rest = lichter_in(id, zustaende).filter((x) => !lampen.has(x) && leuchtmittel_in(x, zustaende).some((y) => !schon.has(y)));
	// Nennt sie eine Gruppe und dazu, was in der steckt, zählt es einmal.
	for (const x of rest) if (rest.includes(x)) rest = rest.filter((y) => y === x || !lichter_in(x, zustaende).includes(y));
	if (rest.length < 3) return rest;
	const gruppen = [...zustaende.keys()]
		.filter((x) => x !== id && x.startsWith('light.') && !lampen.has(x) && !rest.includes(x))
		.map((x) => ({ x, m: lichter_in(x, zustaende) }))
		.filter(({ m }) => m.length > 1 && m.length < rest.length)
		.sort((a, b) => b.m.length - a.m.length || a.x.localeCompare(b.x));
	const dazu: string[] = [];
	for (const { x, m } of gruppen) {
		if (!m.every((y) => rest.includes(y))) continue;
		dazu.push(x);
		rest = rest.filter((y) => !m.includes(y));
	}
	return [...dazu, ...rest];
}

/** Was ein Leuchtmittel gerade meldet. */
export function meldung(id: string, z: HaZustand | undefined): Required<Pick<Leuchte, 'id' | 'an' | 'hell' | 'weg'>> {
	const { an = false, hell = null, weg } = deuten({ id, art: 'licht', name: '', lang: '', raum: null, symbol: '', rang: 0 }, z);
	return { id, an, hell, weg };
}

/** Was in einer Lampe steckt und nicht schon für sich leuchtet. In Home Assistant kann eine Gruppe sich selbst enthalten, auch über Ecken. */
export function teile_von(id: string, lampen: Lampen, zustaende: Zustaende, schon = schon_gezeigt(id, lampen, zustaende), gesehen = new Set([id])): Pick<Lampenteil, 'mittel' | 'lose'> {
	const mittel = darin(id, lampen, zustaende, schon)
		.filter((x) => !gesehen.has(x) && gesehen.add(x))
		.map((x): Lampenteil => ({ id: x, name: String(zustaende.get(x)?.attributes.friendly_name ?? x), ...teile_von(x, lampen, zustaende, schon, gesehen) }))
		.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
	return { mittel, ...(mittel.length && leuchtmittel_in(id, zustaende).some((x) => schon.has(x)) ? { lose: true } : {}) };
}
/** `lumen`: was der Hersteller angibt, je Lampe oder Leuchtmittel. */
export function mit_teilen(d: Def, lampen: Lampen, zustaende: Zustaende, lumen: ReadonlyMap<string, number>): Lampenteil & { symbol: string } {
	const mit_angabe = <T extends Lampenteil>(t: T): T => ({ ...t, ...(lumen.has(t.id) ? { nenn: lumen.get(t.id) } : {}), mittel: t.mittel.map(mit_angabe) });
	return mit_angabe({ id: d.id, name: d.name, symbol: d.symbol, ...teile_von(d.id, lampen, zustaende) });
}

/** Was im Grundriss leuchtet, aus jeder Lampe, die Hus zeigt. Teile einer Lampe leuchten mit dem, was sie selbst melden. `raeume`: die Kennungen aller, die es gibt. */
export const leuchten_bauen = (lampen: Lampen, zustaende: Zustaende, plan: Leuchtenplan, raeume: ReadonlySet<string>, lumen: ReadonlyMap<string, number> = new Map()): Leuchte[] =>
	alle_zerlegen([...lampen.values()].filter((d) => d.art === 'licht' && leuchtet(d.id, lampen, zustaende)).map((d) => mit_teilen(d, lampen, zustaende, lumen)), plan, raeume).map((l) => (l.id === l.lampe ? l : { ...l, ...meldung(l.id, zustaende.get(l.id)) }));
