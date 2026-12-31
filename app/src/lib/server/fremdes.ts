/**
 * Was eine geladene Einrichtung nennt und es in diesem Haus nicht gibt. Ein Fehler ist das nicht: Vielleicht kommt es noch, und
 * mancher Plan zeigt mit Absicht einen Raum, den Home Assistant nicht kennt. Gesagt gehört es trotzdem (lib/geladen.ts). Rein und getestet.
 */
import type { Pruefung } from '#lib/ablauf';
import { HOECHSTENS, type Fremd } from '#lib/geladen';
import type { Grundriss } from '#lib/grundriss';
import type { Leuchtenplan } from '#lib/leuchten';
import type { Lichtplan } from '#lib/raumlicht';
import { raeume_auf } from './grundriss_pruefen';
import { ENTITY } from './ha/modell';

/** Geprüft, nur was die Datei selbst nennt. Auch, was dort auf `null` steht. */
export type Inhalt = {
	raeume: { id: string; etage?: string | null }[];
	geraete: { id: string; raum?: string | null }[];
	ablaeufe: { pruefungen?: Pruefung[] | null }[];
	einstellungen: { schluessel: string; wert: string }[];
};
export type Bestand = { etagen: string[]; raeume: string[]; entities: { has(id: string): boolean; keys(): Iterable<string> } };

/** Was jemand frei hineinschreibt, ist keine Entity, auch wenn ein Punkt darin steht. Apps haben ihre eigenen Kennungen. */
const FREI = new Set(['name', 'lang', 'titel', 'neben', 'text', 'apps']);
/** Jede Entity, egal in welchem Feld, als Wert und als Schlüssel. */
function entities_in(w: unknown): string[] {
	if (typeof w === 'string') return ENTITY.test(w) ? [w] : [];
	if (Array.isArray(w)) return w.flatMap(entities_in);
	if (!w || typeof w !== 'object') return [];
	return Object.entries(w).flatMap(([k, x]) => (FREI.has(k) ? [] : [...entities_in(k), ...entities_in(x)]));
}
function als_json(wert: string): unknown {
	try {
		return JSON.parse(wert);
	} catch {
		return wert;
	}
}

function genannt({ raeume, geraete, ablaeufe, einstellungen }: Inhalt): Record<Fremd['was'], string[]> {
	const e: Record<string, unknown> = Object.fromEntries(einstellungen.map((z) => [z.schluessel, als_json(z.wert)]));
	const plan = (e.grundriss ?? {}) as Grundriss;
	const blaetter = Object.entries(plan.etagen ?? {});
	return {
		Etage: [...raeume.flatMap((r) => r.etage ?? []), ...blaetter.map(([id]) => id)],
		Raum: [
			...raeume.map((r) => r.id),
			...geraete.flatMap((g) => g.raum ?? []),
			...ablaeufe.flatMap((a) => (a.pruefungen ?? []).flatMap((p) => p.raeume ?? [])),
			...blaetter.flatMap(([, b]) => raeume_auf(b)),
			...Object.keys(plan.arten ?? {}),
			...Object.values((e.leuchten ?? {}) as Leuchtenplan).flatMap((l) => l?.raum ?? []),
			// In einer Datei steht nebenan oft nur die Kennung.
			...Object.entries((e.licht ?? {}) as Lichtplan).flatMap(([id, r]) => [id, ...(r?.nebenan ?? []).map((n: string | { raum: string }) => (typeof n === 'string' ? n : n.raum))])
		],
		Entity: entities_in([raeume, geraete, ablaeufe, e])
	};
}

/** Wie viele Buchstaben zwei Wörter trennen. */
function abstand(a: string, b: string): number {
	let oben = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		const hier = [i];
		for (let j = 1; j <= b.length; j++) hier.push(Math.min(oben[j] + 1, hier[j - 1] + 1, oben[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
		oben = hier;
	}
	return oben[b.length];
}
const ziffern = (x: string) => x.replace(/\D/g, '');
const domain = (x: string) => x.slice(0, x.indexOf('.') + 1);
/** Was sich fast genauso schreibt: `kueche` und `kuche`. Ist nur die Nummer eine andere, ist es auch etwas anderes. */
export function nahe(id: string, alle: Iterable<string>): string | undefined {
	const hoechstens = Math.max(1, Math.min(3, Math.floor((id.length - domain(id).length) / 4)));
	let best: { x: string; n: number } | undefined;
	for (const x of alle) {
		if (x === id || Math.abs(x.length - id.length) > hoechstens || domain(x) !== domain(id) || ziffern(x) !== ziffern(id)) continue;
		const n = abstand(id, x);
		if (n <= hoechstens && n < (best?.n ?? Infinity)) best = { x, n };
	}
	return best?.x;
}

/** `eingestellt`: was es nur noch in Hus gibt. Wer damit aufräumt, vertippt sich auch daran. */
export function fremdes(inhalt: Inhalt, gibt: Bestand, eingestellt: Record<'raeume' | 'geraete', Iterable<string>> = { raeume: [], geraete: [] }): Fremd[] {
	const l = genannt(inhalt);
	// Draußen und Dach gibt es in jedem Haus, auch unter einem anderen Namen.
	const da: Record<Fremd['was'], { has(id: string): boolean }> = { Etage: new Set([...gibt.etagen, 'dach', 'draussen']), Raum: new Set(gibt.raeume), Entity: gibt.entities };
	const nah_an = { Raum: [...gibt.raeume, ...eingestellt.raeume], Entity: [...gibt.entities.keys(), ...eingestellt.geraete] };
	const alle = (['Etage', 'Raum', 'Entity'] as const).flatMap((was) => [...new Set(l[was])].filter((id) => !da[was].has(id)).map((id): Fremd => ({ was, id })));
	return alle.map((x, i) => {
		// Etagen gibt es wenige, die stehen alle darunter.
		const n = i < HOECHSTENS && x.was !== 'Etage' ? nahe(x.id, nah_an[x.was]) : undefined;
		return n ? { ...x, nahe: n } : x;
	});
}
