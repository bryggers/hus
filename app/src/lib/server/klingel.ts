/**
 * Die Klingel. Home Assistant kennt dafür kein eigenes Gerät: Mal ist sie ein Ereignis (`event.…`), mal ein Kontakt am
 * Taster, der kurz umspringt und in Ruhe „an“ meldet. Deshalb trägt man sie ein (docs/einrichtung.md). Rein und getestet.
 */
import { ENTITY, schweigt, type HaZustand } from './ha/modell';

export type Klingel = {
	entity: string;
	/** Was sie meldet, wenn es klingelt: bei einem Kontakt `on` (ohne Angabe) oder `off`, bei einem Ereignis dessen Art, ohne Angabe jede. */
	bei?: string;
	/** Geht diese Tür danach auf, hat jemand aufgemacht. Hus muss sie dafür nicht zeigen. */
	tuer?: string;
};

export function klingel_lesbar(w: unknown): Klingel | undefined {
	if (!w || typeof w !== 'object') return undefined;
	const { entity, bei, tuer, ...fremd } = w as Record<string, unknown>;
	if (Object.keys(fremd).length || typeof entity !== 'string' || !/^(binary_sensor|event|input_boolean|switch)\./.test(entity) || !ENTITY.test(entity)) return undefined;
	const kontakt = !entity.startsWith('event.');
	if (bei !== undefined && !(kontakt ? bei === 'on' || bei === 'off' : typeof bei === 'string' && /^[\w-]{1,40}$/.test(bei))) return undefined;
	if (tuer !== undefined && !(typeof tuer === 'string' && ENTITY.test(tuer))) return undefined;
	return { entity, ...(bei !== undefined ? { bei: bei as string } : {}), ...(tuer !== undefined ? { tuer: tuer as string } : {}) };
}

/** So alt darf ein Ereignis sein. Nach einem Neustart meldet Home Assistant das letzte noch einmal. */
const EBEN_MS = 30_000;

/**
 * Nur der Wechsel zählt. Meldet sich der Kontakt nach einem Aussetzer zurück, hat niemand geklingelt. `letztes`: das jüngste
 * Ereignis, das Hus schon kennt (`juengstes`). Nach einem Aussetzer schickt Home Assistant ein altes noch einmal.
 */
export function klingelt(k: Klingel, alt: HaZustand | undefined, neu: HaZustand | undefined, letztes = 0, jetzt = Date.now()): boolean {
	if (!alt || !neu || schweigt(neu) || alt.state === neu.state) return false;
	if (k.entity.startsWith('event.')) {
		const um = Date.parse(neu.state);
		return um > letztes && Math.abs(jetzt - um) < EBEN_MS && (k.bei === undefined || neu.attributes.event_type === k.bei);
	}
	const bei = k.bei ?? 'on';
	return neu.state === bei && alt.state === (bei === 'on' ? 'off' : 'on');
}

/** Ein Ereignis trägt seine Zeit als Zustand. Ein Kontakt nicht, dann bleibt es bei der alten. */
export const juengstes = (letztes: number, ...l: (HaZustand | undefined)[]): number => Math.max(letztes, ...l.map((z) => Date.parse(z?.state ?? '') || 0));

const auf = (z: HaZustand | undefined) => z?.state === 'on' || z?.state === 'open';
/** Eben ging sie auf. Stand sie beim Klingeln schon offen, hat damit niemand aufgemacht. */
export const geht_auf = (alt: HaZustand | undefined, neu: HaZustand | undefined): boolean => auf(neu) && !!alt && !schweigt(alt) && !auf(alt);
