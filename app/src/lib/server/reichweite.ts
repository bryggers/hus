/**
 * Woran ein Skript kommt. Hineinsehen darf Hus nicht, dafür bräuchte es Administratorrechte. Aber was mit einem Skript zusammenhängt,
 * sagt Home Assistant jedem (`search/related`): die Entities und Geräte, die es nennt, auch in seinen Szenen und Gruppen, und ganze
 * Räume, Etagen und Labels. Ob es dort öffnet, schließt oder nur nachsieht, steht nicht dabei. Was es über `action: script.…` oder
 * eine Vorlage erreicht, fehlt ganz, und wo das Skript selbst liegt, steht mit dabei. Rein und getestet.
 */
import type { Register } from './ha/modell';

/** Die Antwort, soweit Hus sie braucht. Was leer ist, fehlt. */
export type Zusammenhang = Partial<Record<'entity' | 'device' | 'area' | 'floor' | 'label', string[]>>;

/** Labels gibt es dort an Entities, Geräten und Bereichen. */
type MitLabels = { labels?: string[] };
type Beschriftet = { [K in 'entities' | 'geraete' | 'bereiche']: (Register[K][number] & MitLabels)[] };

/** Jede Entity, an die das Skript kommt, soweit Home Assistant es weiß. */
export function in_reichweite({ entity = [], device = [], area = [], floor = [], label = [] }: Zusammenhang, r: Beschriftet, skript: string): string[] {
	const geraet = new Map(r.geraete.map((g) => [g.id, g]));
	const bereich = new Map(r.bereiche.map((b) => [b.area_id, b]));
	const wo = (e: Register['entities'][number]) => e.area_id ?? geraet.get(e.device_id ?? '')?.area_id ?? '';
	const an = (e: Register['entities'][number]) => !!e.device_id && device.includes(e.device_id);
	// Zu allem, was das Skript nennt, steht auch da, in welchem Raum und auf welcher Etage es ist. Den ganzen Raum meint es nur, wenn darin nichts davon liegt.
	const belegt = new Set([...r.entities.filter((e) => entity.includes(e.entity_id)).map(wo), ...device.map((d) => geraet.get(d)?.area_id ?? '')]);
	const raeume = area.filter((x) => !belegt.has(x));
	const etagen = floor.filter((x) => !area.some((y) => bereich.get(y)?.floor_id === x));
	// Und die Labels, die das Skript selbst trägt.
	const eigene = r.entities.find((e) => e.entity_id === skript)?.labels ?? [];
	const labels = label.filter((x) => !eigene.includes(x));
	const gemeint = (x: MitLabels | undefined) => !!x?.labels?.some((y) => labels.includes(y));
	const dort = r.entities.filter((e) => an(e) || raeume.includes(wo(e)) || etagen.includes(bereich.get(wo(e))?.floor_id ?? '') || [e, geraet.get(e.device_id ?? ''), bereich.get(wo(e))].some(gemeint));
	return [...new Set([...entity, ...dort.map((e) => e.entity_id)])];
}

/** Nennt die Antwort nichts außer dem, wo das Skript selbst liegt? So ist es, wenn es nur ein anderes aufruft: Dann weiß niemand, was geschieht. */
export function nennt_nichts({ entity = [], device = [], area = [], floor = [], label = [] }: Zusammenhang, r: Beschriftet, skript: string): boolean {
	const e = r.entities.find((x) => x.entity_id === skript);
	const etage = r.bereiche.find((b) => b.area_id === e?.area_id)?.floor_id;
	return !entity.length && !device.length && area.every((x) => x === e?.area_id) && floor.every((x) => x === etage) && label.every((x) => e?.labels?.includes(x));
}
