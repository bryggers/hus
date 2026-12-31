/**
 * Steht der Müll schon draußen? Von selbst weiß Hus das nicht. Ein Sensor oder ein Schalter in Home Assistant sagt es: ein
 * Helfer, den jemand antippt, oder eine Aufgabe, die abgehakt ist. Welcher, trägt man ein (docs/einrichtung.md). Rein und getestet.
 */
import { ENTITY, type HaZustand } from './ha/modell';

export type Muell = {
	entity: string;
	/** Was er meldet, wenn alles draußen steht, ohne Angabe `on`. */
	bei?: 'on' | 'off';
};

export function muell_lesbar(w: unknown): Muell | undefined {
	if (!w || typeof w !== 'object') return undefined;
	const { entity, bei, ...fremd } = w as Record<string, unknown>;
	if (Object.keys(fremd).length || typeof entity !== 'string' || !/^(binary_sensor|input_boolean|switch)\./.test(entity) || !ENTITY.test(entity)) return undefined;
	if (bei !== undefined && bei !== 'on' && bei !== 'off') return undefined;
	return { entity, ...(bei ? { bei } : {}) };
}

/** Nur wenn er es wirklich sagt. Schweigt er, bleibt der Hinweis stehen: Einmal zu viel erinnert ist besser als eine volle Tonne. */
export const steht_draussen = (m: Muell | null, z: HaZustand | undefined): boolean => !!m && z?.state === (m.bei ?? 'on');
