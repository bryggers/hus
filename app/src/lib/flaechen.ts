/**
 * Rechnen mit Rechtecken und Wänden für den Grundriss, in Metern. Räume bestehen aus
 * Rechtecken, die sich berühren; hier steht, wie sie außen herum laufen, welche Wände
 * sich gegenüberliegen und wo noch Platz ist. Rein und getestet.
 */

/** Von links und von oben, Breite, Tiefe. */
export type Rechteck = [x: number, y: number, breite: number, tiefe: number];
export type Punkt = [x: number, y: number];
/** Oben, rechts, unten, links auf dem Blatt. */
export type Himmel = 'n' | 'o' | 's' | 'w';
/** Dazu die Ecken, für Möbel, die schräg darin stehen. */
export type Richtung = Himmel | 'no' | 'so' | 'sw' | 'nw';

/** Weiter auseinander ist es keine gemeinsame Wand mehr. */
const DICKSTE = 0.45;
export const z = (n: number) => Math.round(n * 1000) / 1000;

export const drin = (r: Rechteck, [x, y]: Punkt) => x > r[0] && x < r[0] + r[2] && y > r[1] && y < r[1] + r[3];
export const schneidet = (a: Rechteck, b: Rechteck, luft = -0.005) => a[0] < b[0] + b[2] + luft && b[0] < a[0] + a[2] + luft && a[1] < b[1] + b[3] + luft && b[1] < a[1] + a[3] + luft;
/** Liegt das zweite ganz im ersten? */
export const umfasst = (a: Rechteck, b: Rechteck) => b[0] > a[0] - 0.005 && b[1] > a[1] - 0.005 && b[0] + b[2] < a[0] + a[2] + 0.005 && b[1] + b[3] < a[1] + a[3] + 0.005;
/** Was zwei Rechtecke gemeinsam haben, sonst `null`. */
export const schnitt = (a: Rechteck, b: Rechteck): Rechteck | null => {
	const [x, y] = [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
	const [breit, tief] = [z(Math.min(a[0] + a[2], b[0] + b[2]) - x), z(Math.min(a[1] + a[3], b[1] + b[3]) - y)];
	return breit > 0 && tief > 0 ? [x, y, breit, tief] : null;
};
export const verschoben = ([x, y, b, t]: Rechteck, [dx, dy]: Punkt): Rechteck => [z(x + dx), z(y + dy), b, t];
export const mehr = ([x, y, b, t]: Rechteck, um: number): Rechteck => [z(x - um), z(y - um), z(b + 2 * um), z(t + 2 * um)];
export const huelle = (l: Rechteck[]): Rechteck => {
	let [x, y, rechts, unten] = [Infinity, Infinity, -Infinity, -Infinity];
	for (const [a, b, breit, tief] of l) [x, y, rechts, unten] = [Math.min(x, a), Math.min(y, b), Math.max(rechts, a + breit), Math.max(unten, b + tief)];
	return [x, y, z(rechts - x), z(unten - y)];
};
export const kasten = ([x, y, b, t]: Rechteck) => `M${z(x)} ${z(y)}h${z(b)}v${z(t)}h${z(-b)}z`;
export const GEGENUEBER: Record<Himmel, Himmel> = { n: 's', s: 'n', o: 'w', w: 'o' };
export const RICHTUNG: Record<Himmel, Punkt> = { n: [0, -1], o: [1, 0], s: [0, 1], w: [-1, 0] };
/** Um wie viel Grad etwas nach rechts gedreht ist, das mit dem Rücken dorthin steht. */
export const DREHUNG: Record<Richtung, number> = { n: 0, no: 45, o: 90, so: 135, s: 180, sw: 225, w: 270, nw: 315 };
/** Schräg in einer Ecke. Dann sind Breite und Tiefe seine eigenen, sonst die auf dem Blatt. */
export const schraeg = (r: Richtung): boolean => r.length === 2;

/** Ein Schritt über den Rand: Dahinter geht vielleicht das nächste Rechteck weiter. */
const EPS = 1e-3;
const austritt = (p: Punkt, d: Punkt, r: Rechteck) => Math.min(...[0, 1].map((i) => (d[i] ? Math.max((r[i] - p[i]) / d[i], (r[i] + r[i + 2] - p[i]) / d[i]) : Infinity)));
/** So weit kommt man von `p` aus in Richtung `d`, bis eine Wand im Weg steht. Rechtecke, die sich berühren, gehen ineinander über. */
export function frei(p: Punkt, d: Punkt, l: readonly Rechteck[]): number {
	let weg = 0;
	for (let n = 0; n < 60; n++) {
		const q: Punkt = [p[0] + d[0] * (weg + EPS), p[1] + d[1] * (weg + EPS)];
		const bis = Math.max(weg, ...l.filter((r) => drin(r, q)).map((r) => austritt(p, d, r)));
		if (bis <= weg + EPS) return weg;
		weg = bis;
	}
	return weg;
}

/** Alle Kanten als Raster, auf den Zentimeter. */
const linien = (l: number[]) => [...new Set(l.map((n) => Math.round(n * 100)))].sort((a, b) => a - b).map((n) => n / 100);

/** Einmal außen herum, im Uhrzeigersinn. `null`, wenn die Teile nicht zusammenhängen, ein Loch lassen oder sich nur an einer Ecke berühren. */
export function umriss(l: Rechteck[]): Punkt[] | null {
	const xs = linien(l.flatMap((r) => [r[0], r[0] + r[2]]));
	const ys = linien(l.flatMap((r) => [r[1], r[1] + r[3]]));
	const voll = (s: number, q: number) => s >= 0 && q >= 0 && s < xs.length - 1 && q < ys.length - 1 && l.some((r) => drin(r, [(xs[s] + xs[s + 1]) / 2, (ys[q] + ys[q + 1]) / 2]));
	const ab = new Map<string, Punkt>();
	let kanten = 0;
	const kante = (von: Punkt, nach: Punkt) => (kanten++, ab.set(von.join(), nach));
	for (let s = 0; s < xs.length - 1; s++) {
		for (let q = 0; q < ys.length - 1; q++) {
			if (!voll(s, q)) continue;
			if (!voll(s, q - 1)) kante([s, q], [s + 1, q]);
			if (!voll(s + 1, q)) kante([s + 1, q], [s + 1, q + 1]);
			if (!voll(s, q + 1)) kante([s + 1, q + 1], [s, q + 1]);
			if (!voll(s - 1, q)) kante([s, q + 1], [s, q]);
		}
	}
	if (!kanten || ab.size !== kanten) return null;
	const anfang = ab.keys().next().value!.split(',').map(Number) as Punkt;
	const weg: Punkt[] = [];
	let p = anfang;
	do {
		weg.push(p);
		p = ab.get(p.join())!;
	} while (p.join() !== anfang.join());
	if (weg.length !== kanten) return null;
	// Nur die Ecken, an denen es um die Kurve geht.
	return weg.filter(([s, q], i) => {
		const [a, b] = [weg.at(i - 1)!, weg[(i + 1) % weg.length]];
		return !((a[0] === s && s === b[0]) || (a[1] === q && q === b[1]));
	}).map(([s, q]) => [xs[s], ys[q]]);
}

/** Ein Stück Wand von innen gesehen. */
export type Kante = { quer: boolean; lage: number; von: number; bis: number; innen: Himmel };
export const kanten = (u: Punkt[]): Kante[] =>
	u.map(([x, y], i) => {
		const [x1, y1] = u[(i + 1) % u.length];
		return y === y1 ? { quer: true, lage: y, von: Math.min(x, x1), bis: Math.max(x, x1), innen: x1 > x ? 's' : 'n' } : { quer: false, lage: x, von: Math.min(y, y1), bis: Math.max(y, y1), innen: y1 > y ? 'w' : 'o' };
	});

/** Liegen sich zwei Wände gegenüber? Der Abstand und das gemeinsame Stück. */
export function gegenueber(a: Kante, b: Kante): { abstand: number; von: number; bis: number } | null {
	if (a.quer !== b.quer || a.innen !== GEGENUEBER[b.innen]) return null;
	const abstand = a.innen === 's' || a.innen === 'o' ? a.lage - b.lage : b.lage - a.lage;
	const [von, bis] = [Math.max(a.von, b.von), Math.min(a.bis, b.bis)];
	return abstand > -0.01 && abstand <= DICKSTE && bis - von > 0.02 ? { abstand: Math.max(0, abstand), von, bis } : null;
}
/** Näher beieinander steht zwischen zwei Räumen keine Wand. */
export const OFFEN = 0.02;
/** Alle Wände mehrerer Räume. Wo zwei ohne Wand ineinander übergehen, bleibt eine Lücke. */
export function waende(raeume: Punkt[][]): Omit<Kante, 'innen'>[] {
	const je = raeume.map(kanten);
	return je.flatMap((eigene, i) => eigene.flatMap((k) => {
		const offen = je.flatMap((l, j) => i === j ? [] : l.flatMap((n) => {
			const g = gegenueber(k, n);
			return g && g.abstand < OFFEN ? [{ ...g, drueben: n.lage }] : [];
		}));
		let rest: [number, number][] = [[k.von, k.bis]];
		for (const g of offen) rest = rest.flatMap(([v, b]): [number, number][] => [[v, Math.min(b, g.von)], [Math.max(v, g.bis), b]]).filter(([v, b]) => b > v);
		// Liegen sie nicht genau aneinander, schließt das den Spalt daneben.
		const seiten = offen.filter((g) => g.abstand > 0).flatMap((g) => [g.von, g.bis].map((lage) => ({ quer: !k.quer, lage, von: Math.min(k.lage, g.drueben), bis: Math.max(k.lage, g.drueben) })));
		return [...rest.map(([von, bis]) => ({ quer: k.quer, lage: k.lage, von, bis })), ...seiten];
	}));
}
/** Was von einer Wand nach draußen zeigt. */
export function nach_aussen(k: Kante, andere: Kante[]): Kante[] {
	let frei: [number, number][] = [[k.von, k.bis]];
	for (const b of andere) {
		const g = gegenueber(k, b);
		if (g) frei = frei.flatMap(([v, w]): [number, number][] => [[v, Math.min(w, g.von - 0.1)], [Math.max(v, g.bis + 0.1), w]]).filter(([v, w]) => w - v > 0.3);
	}
	return frei.map(([von, bis]) => ({ ...k, von, bis }));
}

/**
 * Der beste freie Platz für den Namen: zuerst so breit und hoch, dass er hineinpasst,
 * dann mit Luft drumherum. Auch zum Ausprobieren, ob ein Möbel ihm den Platz nimmt.
 */
export function freier_platz(feld: Rechteck[], weg: Rechteck[], [b, t]: [number, number]): Rechteck | null {
	const um = huelle(feld);
	const nah = weg.filter((r) => schneidet(r, um));
	const xs = linien([...feld, ...nah].flatMap((r) => [r[0], r[0] + r[2]])).filter((x) => x >= um[0] - 0.01 && x <= um[0] + um[2] + 0.01);
	const ys = linien([...feld, ...nah].flatMap((r) => [r[1], r[1] + r[3]])).filter((y) => y >= um[1] - 0.01 && y <= um[1] + um[3] + 0.01);
	const frei = ys.slice(1).map((y1, q) => xs.slice(1).map((x1, s) => {
		const m: Punkt = [(xs[s] + x1) / 2, (ys[q] + y1) / 2];
		return feld.some((r) => drin(r, m)) && !nah.some((r) => drin(r, m));
	}));
	let bestes: { r: Rechteck; wert: number } | null = null;
	for (let q = 0; q < frei.length; q++) {
		for (let s = 0; s < frei[q].length; s++) {
			let rechts = frei[q].length;
			for (let q1 = q; q1 < frei.length && frei[q1][s]; q1++) {
				let s1 = s;
				while (s1 < rechts && frei[q1][s1]) s1++;
				rechts = s1;
				const [w, h] = [xs[s1] - xs[s], ys[q1 + 1] - ys[q]];
				const wert = Math.min(1, w / b) * Math.min(1, h / t) * 10 + Math.min(1.8, w / b) + Math.min(1.8, h / t);
				if (!bestes || wert > bestes.wert + 1e-6) bestes = { r: [xs[s], ys[q], z(w), z(h)], wert };
			}
		}
	}
	return bestes?.r ?? null;
}
/** So viel Platz braucht ein Name mit dem Wert darunter am iPhone, wenn das Blatt so viele Meter breit ist. */
export const platz_fuer = (name: string, breit = 10): [number, number] => [z((Math.max(7, name.length) * 0.205 + 0.1) * (breit / 10)), z(0.08 * breit)];
