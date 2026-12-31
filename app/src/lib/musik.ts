import { drin, freier_platz, kanten, z, type Punkt } from './flaechen';
import type { Zimmer } from './grundriss';
import { im_raum, type Geraet, type Haus } from './haus';

export type Musiktaste = 'pause' | 'fortsetzen' | 'voriger' | 'naechster' | 'leiser' | 'lauter';
export type Musik = {
	pause: boolean;
	aus: boolean;
	laedt: boolean;
	stumm: boolean;
	lautstaerke?: number;
	tasten: Musiktaste[];
	/** Nur wenn Music Assistant gerade die Wiedergabe meldet. */
	quelle?: string;
};

/** Fünf Prozentpunkte je Tipp. Auch am Rand bleibt der letzte Schritt erreichbar. */
export const pegel = (wert: number, was: 'leiser' | 'lauter') => Math.max(0, Math.min(100, wert + (was === 'lauter' ? 5 : -5)));

/** Auf dem Küchenmonitor kommt nur `an` an. Titel, Tasten und Lautstärke bleiben im Haus. */
export const spielt = (h: Haus, g: Geraet) => h.leitung === 'ja' && g.art === 'homepod' && !g.weg && !!g.an;
export const musik_im_raum = (h: Haus, id: string) => im_raum(h, id, 'homepod').filter((g) => spielt(h, g));

export const ist_platz = (w: unknown): w is Punkt => Array.isArray(w) && w.length === 2 && w.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 500);
export const passt = (x: Zimmer, p: Punkt) => x.feld.some((f) => drin(f, p));

/** Radius der Wellen im Grundriss, in Metern. Die Lautstärke bleibt davon unabhängig. */
export const RADIUS = { min: 0.5, max: 6, normal: 2.5 };
export const ist_radius = (w: unknown): w is number => typeof w === 'number' && w >= RADIUS.min && w <= RADIUS.max && Number.isInteger(w * 10);

/** Ohne festen Platz steht der HomePod neben der Beschriftung, im größten freien Teil des Zimmers. */
export function musikplatz(x: Zimmer, platz?: Punkt | null): Punkt {
	if (platz && passt(x, platz)) return platz;
	const weg = [x.text, x.wert].flatMap((f) => f ? [f] : []);
	const [a, b, w, t] = freier_platz(x.feld, weg, [1, 1]) ?? x.feld.reduce((r, f) => r[2] * r[3] > f[2] * f[3] ? r : f);
	return [z(a + w / 2), z(b + t / 2)];
}

export function musikorte(h: Haus, x: Zimmer) {
	if (!x.raum || x.art !== 'zimmer') return [];
	return musik_im_raum(h, x.raum.id).map((g) => ({ id: g.id, ort: musikplatz(x, g.platz), radius: g.radius ?? RADIUS.normal }));
}

/**
 * Vom HomePod aus sichtbarer Boden. Nur an einer Ecke kann die erste getroffene Wand wechseln.
 * Knapp links und rechts daran vorbeischauen ergibt beide Enden des Schattens. Das Zimmer hat
 * einen gemeinsamen Umriss, auch wenn es aus mehreren aneinanderliegenden Rechtecken besteht.
 */
export function schallfeld(umriss: Punkt[], [x, y]: Punkt): Punkt[] {
	if (umriss.length === 4) return umriss;
	const waende = kanten(umriss);
	const winkel = umriss.flatMap(([a, b]) => {
		const w = Math.atan2(b - y, a - x);
		return [w - 1e-7, w + 1e-7];
	});
	return winkel.sort((a, b) => a - b).map((w) => {
		const dx = Math.cos(w), dy = Math.sin(w);
		let bis = Infinity;
		for (const { quer, lage, von, bis: ende } of waende) {
			const t = quer ? (lage - y) / dy : (lage - x) / dx;
			if (t <= 0 || t >= bis) continue;
			const auf = quer ? x + t * dx : y + t * dy;
			if (auf >= von && auf <= ende) bis = t;
		}
		return [z(x + dx * bis), z(y + dy * bis)];
	});
}
