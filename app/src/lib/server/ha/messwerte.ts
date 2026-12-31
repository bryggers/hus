/** Zahlen aus dem Verlauf von Home Assistant, je Entity der Reihe nach. Es hebt sie meist zehn Tage auf. `mit_luecken`: Schwieg eine, steht dort `NaN`, sonst gälte der Wert davor weiter. */
import type { Leitung } from './leitung';

export async function messwerte(l: Leitung, entities: string[], von: number, bis: number, mit_luecken = false): Promise<Map<string, [wann: number, wert: number][]>> {
	const r = await l.frage<Record<string, { s: string; lu: number }[]>>(
		{
			type: 'history/history_during_period',
			start_time: new Date(von * 1000).toISOString(),
			end_time: new Date(bis * 1000).toISOString(),
			entity_ids: entities,
			minimal_response: true,
			no_attributes: true,
			significant_changes_only: false
		},
		40_000
	);
	return new Map(
		entities.map((e) => [
			e,
			// Ein leerer Zustand ist keine Null.
			(r[e] ?? []).map((z): [number, number] => [z.lu, z.s === 'on' ? 1 : z.s === 'off' ? 0 : z.s ? Number(z.s) : NaN]).filter(([, w]) => mit_luecken || Number.isFinite(w))
		])
	);
}
