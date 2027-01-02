/**
 * Das Licht eines Bildschirms im Grundriss: Es fällt von der Scheibe ins Zimmer, wird mit dem Abstand breiter und schwächer
 * und endet an den Wänden, auch hinter einer Ecke. Rein und getestet; gemalt wird in components/Blatt.svelte.
 */
import { DREHUNG, frei, RICHTUNG, schraeg, z, type Punkt, type Rechteck, type Richtung } from './flaechen';
import type { Grundriss, PlanBildschirm } from './grundriss';

/** So viele Meter weit leuchtet ein Fernseher. Dahinter ist nichts mehr davon zu sehen. */
export const REICHT = 4.1;
/** So viel breiter wird es je Meter nach jeder Seite. */
const AUF = 0.63;
/** So weit vor der Wand ist die Scheibe (lib/moebel.ts). */
const SCHEIBE = 0.1;
const STRAHLEN = 40;
/** Ein Millionstel Millimeter. Um so viel rechnet `kegel` jeden Teil der Zimmer größer: Stoßen zwei genau vor der Scheibe aneinander, ist dort keine Wand. */
const NAHT = 1e-9;

export type Kegel = { d: string; mitte: Punkt; reicht: number };

/** `mitte` und `breite` der Scheibe, dann, wohin sie schaut, wie weit das reicht, und `boden`: die Zimmer der Etage. Ohne Wand dazwischen leuchtet sie auch ins nächste. */
function kegel(mitte: Punkt, breite: number, [vx, vy]: Punkt, reicht: number, boden: readonly Rechteck[]): Kegel {
	const zimmer = boden.map(([x, y, b, t]): Rechteck => [x - NAHT, y - NAHT, b + 2 * NAHT, t + 2 * NAHT]);
	const strahl = (n: number): [von: Punkt, bis: Punkt] => {
		const q = (2 * n) / STRAHLEN - 1;
		const von: Punkt = [mitte[0] - vy * q * (breite / 2), mitte[1] + vx * q * (breite / 2)];
		const lang = Math.hypot(1, q * AUF);
		const d: Punkt = [(vx - vy * q * AUF) / lang, (vy + vx * q * AUF) / lang];
		// Ein Stück weiter als das Licht, sonst sähe man seinen Rand.
		const weg = Math.min(reicht + 0.5, frei(von, d, zimmer));
		return [von, [von[0] + d[0] * weg, von[1] + d[1] * weg]];
	};
	const l = Array.from({ length: STRAHLEN + 1 }, (_, n) => strahl(n));
	return { d: `M${[l[0][0], ...l.map(([, bis]) => bis), l[STRAHLEN][0]].map((p) => p.map(z).join(' ')).join('L')}z`, mitte, reicht: z(reicht) };
}

/** Ein Fernseher, der als Möbel dasteht. `feld` und `wand` wie dort, `boden` sind die Zimmer der Etage. */
export function lichtkegel([x, y, b, t]: Rechteck, wand: Richtung, boden: readonly Rechteck[]): Kegel {
	const w = (DREHUNG[wand] * Math.PI) / 180;
	/** Wohin die Scheibe schaut. */
	const [vx, vy] = [z(-Math.sin(w)), z(Math.cos(w))];
	const [breit, tief] = schraeg(wand) || !vx ? [b, t] : [t, b];
	return kegel([z(x + b / 2 - vx * (tief / 2 - SCHEIBE)), z(y + t / 2 - vy * (tief / 2 - SCHEIBE))], breit, [vx, vy], REICHT, boden);
}

/**
 * Ein Bildschirm, von dem nur der Schein zu sehen ist. Ein Fernseher ist im Plan rund einen Meter breit. Ein kleinerer Schirm
 * leuchtet im selben Verhältnis weniger weit: Gleich hell ist es dort, wo beide gleich groß aussehen.
 */
export const nur_schein = ({ ort, breite, nach }: PlanBildschirm, boden: readonly Rechteck[]): Kegel => kegel(ort, breite, RICHTUNG[nach], REICHT * Math.min(1, breite), boden);

/** Woran Hus sieht, ob sie an sind: die Kennungen aller Bildschirme im Plan, von denen nur der Schein zu sehen ist. */
export const bildschirme = (g: Grundriss | null): string[] => Object.values(g?.etagen ?? {}).flatMap((e) => ('raeume' in e ? (e.bildschirme ?? []).map((p) => p.id) : []));
