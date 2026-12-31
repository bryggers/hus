/** Welche Wetter-Entity gilt, wenn niemand eine nennt. Rein und getestet (tests/wetter.test.ts). */
import type { HaZustand, Register } from './ha/modell';

/** `WeatherEntityFeature.FORECAST_DAILY` in Home Assistant. */
const FUER_TAGE = 1;
export const kennt_tage = (z: HaZustand | undefined): boolean => (Number(z?.attributes.supported_features) & FUER_TAGE) !== 0;

/** Die einzige, sonst die von Met.no, denn die legt Home Assistant beim Einrichten für das Haus an, sonst die erste, die ganze Tage vorhersagt. */
export function wetter_suchen(zustaende: ReadonlyMap<string, HaZustand>, entities: Register['entities']): string | null {
	const eintrag = new Map(entities.map((e) => [e.entity_id, e]));
	const l = [...zustaende.keys()].filter((id) => id.startsWith('weather.') && !eintrag.get(id)?.hidden_by).sort();
	return (l.length > 1 && (l.find((id) => eintrag.get(id)?.platform === 'met') ?? l.find((id) => kennt_tage(zustaende.get(id))))) || l[0] || null;
}
