/**
 * Aus Helligkeit (lib/licht.ts) wird Farbe: der Boden, die Möbel darauf und die Schrift.
 * Licht ist im Grundriss immer gelb, auch das einer blauen Lampe. Rot, Grün und Blau füllen
 * sich verschieden schnell, deshalb ist wenig Licht golden und viel cremeweiß. Rein und getestet.
 */
export type RGB = [number, number, number];
export type Thema = 'hell' | 'dunkel';

const hex = (s: string): RGB => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as RGB;
export const css = (c: RGB) => `rgb(${c.map((x) => Math.round(x)).join(' ')})`;
const misch = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as RGB;

export type Grund = { boden: RGB; garten: RGB; moebel: RGB; strich: RGB; laub: RGB };
/** Dieselben Werte wie `--plan-…` in components/Blatt.svelte. */
export const GRUND: Record<Thema, Grund> = {
	hell: { boden: hex('#ffffff'), garten: hex('#e4eae2'), moebel: hex('#e9eef4'), strich: hex('#a7b6c8'), laub: hex('#cfdacb') },
	dunkel: { boden: hex('#1c1c1e'), garten: hex('#151a15'), moebel: hex('#262d36'), strich: hex('#4d5b6d'), laub: hex('#222c22') }
};
/** Dasselbe Dunkel an der Wand, nur grau statt schieferblau. */
export const GRUND_AN_DER_WAND: Grund = { ...GRUND.dunkel, moebel: hex('#27272a'), strich: hex('#4a4b51') };
/** Bei vollem Licht, und wie schnell jeder Kanal dorthin kommt. */
const VOLL: Record<Thema, RGB> = { hell: [249, 220, 138], dunkel: [255, 232, 184] };

function satt(t: Thema, e: number): RGB {
	if (t === 'hell') {
		const s = 1 - Math.exp(-1.15 * e);
		return [s, s, s];
	}
	return [1 - Math.exp(-1.55 * e), 1 - Math.exp(-1.24 * e), 1 - Math.exp(-0.62 * e ** 1.35)];
}

/** Wie der Boden bei dieser Helligkeit aussieht. */
export function boden(t: Thema, e: number, grund: RGB = GRUND[t].boden): RGB {
	const s = satt(t, e);
	return [0, 1, 2].map((i) => grund[i] + (VOLL[t][i] - grund[i]) * s[i]) as RGB;
}

/* ------------------------------------------------------------------ */
/* Das Bild                                                             */
/* ------------------------------------------------------------------ */

/** Ab hier ändert sich nichts mehr, was man sähe. */
export const E_VOLL = 6;
export const STUFEN = 2048;
/** Farbe und Deckkraft je Helligkeit, als Tabelle. Durchscheinend, damit Fliesen und Pflaster darunter sichtbar bleiben. */
export function tabelle(t: Thema): Uint8ClampedArray {
	const l = new Uint8ClampedArray(STUFEN * 4);
	const g = GRUND[t].boden;
	for (let n = 1; n < STUFEN; n++) {
		const s = satt(t, (n / (STUFEN - 1)) * E_VOLL);
		const a = Math.max(...s);
		for (let i = 0; i < 3; i++) l[n * 4 + i] = g[i] + ((VOLL[t][i] - g[i]) * s[i]) / a;
		l[n * 4 + 3] = a * 255;
	}
	return l;
}

/* ------------------------------------------------------------------ */
/* Möbel, Türen, Treppe                                                 */
/* ------------------------------------------------------------------ */

/** Ab welcher Stufe welche Fläche und welcher Strich. Dazwischen wird gemischt. */
const RAMPE: Record<Thema, [ab: number, flaeche: RGB, strich: RGB][]> = {
	hell: [[0.12, hex('#eee6cd'), hex('#c2b083')], [0.3, hex('#f0e0ad'), hex('#c9ad66')], [0.55, hex('#edd391'), hex('#bf9f4c')], [0.95, hex('#e9c56a'), hex('#ab8425')]],
	/* Bei wenig Licht ist der Strich heller als alles darum, bei viel dunkler. Dazwischen springt er: Gemischt wäre er dort so hell wie der Boden. */
	dunkel: [[0.13, hex('#453b25'), hex('#7d6c45')], [0.38, hex('#735d29'), hex('#b2954f')], [0.3801, hex('#735d29'), hex('#3a2c0b')], [0.62, hex('#a5853c'), hex('#5e4715')], [0.95, hex('#cfa950'), hex('#7d5f1c')]]
};
/** Wie hell es insgesamt aussieht, 0 bis 1. */
const stufe = (t: Thema, e: number) => satt(t, e).reduce((n, s, i) => n + s * [0.3, 0.55, 0.15][i], 0);

/** Was läuft, ist kräftiger: dunkler als das Licht, bei wenig Licht heller. */
const LAEUFT: Record<Thema, (m: number) => [flaeche: RGB, strich: RGB]> = {
	hell: () => [hex('#8a6a1d'), hex('#3f2f08')],
	dunkel: (m) => (m < 0.42 ? [hex('#cdb06a'), hex('#fff3d0')] : [hex('#4e380b'), hex('#1f1602')])
};
/** Der Strich ohne Licht, wenn jemand mehr Kontrast will. */
const STRICH_KRAEFTIG: Record<Thema, RGB> = { hell: hex('#56687e'), dunkel: hex('#8fa1b8') };

/** Fläche und Strich von etwas, das in diesem Licht steht, und der Boden dort. `null` ohne Licht: Dann gilt, was im Stil steht. */
export function moebel(t: Thema, e: number, was: 'laub' | 'laeuft' | '' = '', kontrastreich = false, grund: Grund = GRUND[t]): { flaeche: string; strich: string; hell: string } | null {
	const m = stufe(t, e);
	if (m < 0.004) return null;
	const hell = css(boden(t, e));
	if (was === 'laeuft' && m > 0.06) {
		const [flaeche, strich] = LAEUFT[t](m);
		return { flaeche: css(flaeche), strich: css(strich), hell };
	}
	if (was === 'laeuft') return null;
	const l: (typeof RAMPE)[Thema] = [[0, was === 'laub' ? grund.laub : grund.moebel, kontrastreich ? STRICH_KRAEFTIG[t] : grund.strich], ...RAMPE[t]];
	const da = l.findIndex(([ab]) => ab >= m);
	const i = da < 0 ? l.length - 1 : Math.max(1, da);
	const q = Math.min(1, (m - l[i - 1][0]) / (l[i][0] - l[i - 1][0]));
	return { flaeche: css(misch(l[i - 1][1], l[i][1], q)), strich: css(misch(l[i - 1][2], l[i][2], q)), hell };
}

/* ------------------------------------------------------------------ */
/* Schrift                                                              */
/* ------------------------------------------------------------------ */

const linear = (x: number) => (x / 255 <= 0.04045 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4);
const leuchtdichte = (c: RGB) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);
/** Kontrast nach WCAG, 1 bis 21. */
export function kontrast(a: RGB, b: RGB): number {
	const [x, y] = [leuchtdichte(a), leuchtdichte(b)];
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export type Schrift = { text: RGB; zweit: RGB; offen: RGB; /** Reicht der Kontrast irgendwo nicht, liegt ein Hof darunter, dunkel unter heller Schrift und umgekehrt. */ hof: 'hell' | 'dunkel' | null };
const SCHRIFT: Record<'ruhig' | 'auf_dunkel' | 'auf_licht', Record<Thema, Omit<Schrift, 'hof'>>> = {
	/** Ohne Licht, wie `--text` und `--text-zweit`. */
	ruhig: { hell: { text: hex('#1c1c1e'), zweit: hex('#66666a'), offen: hex('#a14d00') }, dunkel: { text: hex('#f2f2f7'), zweit: hex('#98989f'), offen: hex('#ffb340') } },
	auf_dunkel: { hell: { text: hex('#1c1c1e'), zweit: hex('#5a4a1c'), offen: hex('#8a3c00') }, dunkel: { text: hex('#fbf6ea'), zweit: hex('#f3e8cd'), offen: hex('#ffc266') } },
	auf_licht: { hell: { text: hex('#1c1c1e'), zweit: hex('#5a4a1c'), offen: hex('#8a3c00') }, dunkel: { text: hex('#1c1c1e'), zweit: hex('#2b210a'), offen: hex('#5f2600') } }
};
/**
 * Schrift, die auf jedem dieser Böden zu lesen ist. Ein Name liegt oft halb im Licht: Gezählt
 * wird, wo er am schlechtesten steht. Will jemand mehr Kontrast, gibt es keine blassere zweite Farbe.
 * `null` ohne Licht.
 */
export function schrift(t: Thema, l: number[], grund: RGB = GRUND[t].boden, kontrastreich = false): Schrift | null {
	if (!l.some((e) => e > 0.01)) return null;
	const wahl = (wie: keyof typeof SCHRIFT) => (kontrastreich ? { ...SCHRIFT[wie][t], zweit: SCHRIFT[wie][t].text } : SCHRIFT[wie][t]);
	const boeden = l.map((e) => boden(t, e, grund));
	const schlecht = (s: Omit<Schrift, 'hof'>) => Math.min(...boeden.map((b) => Math.min(kontrast(s.text, b), kontrast(s.zweit, b), kontrast(s.offen, b))));
	const [ruhig, auf_licht, auf_dunkel] = [wahl('ruhig'), wahl('auf_licht'), wahl('auf_dunkel')];
	const gut = [ruhig, auf_licht, auf_dunkel].find((s) => schlecht(s) >= 4.5);
	if (gut) return { ...gut, hof: null };
	return schlecht(auf_licht) > schlecht(auf_dunkel) ? { ...auf_licht, hof: 'hell' } : { ...auf_dunkel, hof: 'dunkel' };
}
