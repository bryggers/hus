import { drin, freier_platz, z, type Punkt, type waende } from './flaechen';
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
 * Vom HomePod aus sichtbarer Boden, auch im Raum nebenan, wenn keine Wand dazwischen steht (`waende` in lib/flaechen.ts).
 * Nur am Ende einer Wand kann die erste getroffene wechseln. Knapp links und rechts daran vorbeischauen ergibt beide
 * Enden des Schattens.
 */
export function schallfeld(mauern: ReturnType<typeof waende>, [x, y]: Punkt): Punkt[] {
	const winkel = mauern.flatMap(({ quer, lage, von, bis }) => [von, bis].flatMap((n) => {
		const w = quer ? Math.atan2(lage - y, n - x) : Math.atan2(n - y, lage - x);
		return [w - 1e-7, w + 1e-7];
	}));
	return winkel.sort((a, b) => a - b).flatMap((w): Punkt[] => {
		const dx = Math.cos(w), dy = Math.sin(w);
		let weit = Infinity;
		for (const { quer, lage, von, bis } of mauern) {
			const t = quer ? (lage - y) / dy : (lage - x) / dx;
			if (t <= 0 || t >= weit) continue;
			const auf = quer ? x + t * dx : y + t * dy;
			if (auf >= von && auf <= bis) weit = t;
		}
		return Number.isFinite(weit) ? [[z(x + dx * weit), z(y + dy * weit)]] : [];
	});
}
