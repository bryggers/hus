/** Wer an der Wand stehen darf, solange er unterwegs ist, und wie die Orte dort heißen (docs/einrichtung.md › unterwegs). Rein und getestet. */
import { ORTE_HOECHSTENS, ORTSLAENGE, PERSONEN_HOECHSTENS } from '#lib/wandwahl';
import type { Bildausschnitt } from '#lib/wand';
import { ENTITY } from './ha/modell';

/** Nur Bilder, die in Home Assistant selbst liegen. Was woanders liegt, holt Hus nicht. */
export const bildweg = (w: unknown): string | null => (typeof w === 'string' && /^\/(api\/image\/serve|local)\/[\w./-]+(\?[\w=&.-]*)?$/.test(w) && !w.includes('..') ? w : null);

export type Eintrag = { entity: string; ausschnitt?: Bildausschnitt; /** Mal so hell wie das Bild. */ hell?: number };
export type Unterwegsplan = { personen: Eintrag[]; /** Zone → wie sie an der Wand heißt. */ orte?: Record<string, string> };

const objekt = (w: unknown): w is Record<string, unknown> => !!w && typeof w === 'object' && !Array.isArray(w);
const zahl = (w: unknown, von: number, bis: number): w is number => typeof w === 'number' && Number.isFinite(w) && w >= von && w <= bis;

function eintrag(w: unknown): Eintrag | undefined {
	if (!objekt(w)) return undefined;
	const { entity, ausschnitt, hell, ...fremd } = w;
	if (Object.keys(fremd).length || typeof entity !== 'string' || !entity.startsWith('person.') || !ENTITY.test(entity)) return undefined;
	if (hell !== undefined && !zahl(hell, 0.5, 3)) return undefined;
	if (ausschnitt === undefined) return { entity, ...(hell ? { hell } : {}) };
	if (!objekt(ausschnitt)) return undefined;
	const { x, y, breit, ...rest } = ausschnitt;
	if (Object.keys(rest).length || !zahl(breit, 10, 100) || !zahl(x, 0, 100 - breit) || !zahl(y, 0, 100 - breit)) return undefined;
	return { entity, ausschnitt: { x, y, breit }, ...(hell ? { hell } : {}) };
}

export function unterwegs_lesbar(w: unknown): Unterwegsplan | undefined {
	if (!objekt(w)) return undefined;
	const { personen, orte, ...fremd } = w;
	if (Object.keys(fremd).length || !Array.isArray(personen) || !personen.length || personen.length > PERSONEN_HOECHSTENS) return undefined;
	const l = personen.map(eintrag);
	if (l.includes(undefined) || new Set(l.map((p) => p!.entity)).size !== l.length) return undefined;
	if (orte === undefined) return { personen: l as Eintrag[] };
	if (!objekt(orte) || Object.keys(orte).length > ORTE_HOECHSTENS) return undefined;
	const namen = Object.entries(orte).map(([zone, name]) => [zone, typeof name === 'string' ? name.trim() : ''] as const);
	if (namen.some(([, name]) => !name || name.length > ORTSLAENGE)) return undefined;
	return { personen: l as Eintrag[], orte: Object.fromEntries(namen) };
}
