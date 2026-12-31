/**
 * Wie das Licht eines Raums bedient wird. Von Haus aus hat jede Lampe ihren Regler. In der Einrichtung (`licht`) steht, was
 * immer zusammen geht, etwa drei Pendel über einem Tisch, und welche Regler eine Ecke des Raums ergeben. Auf Wunsch steht
 * darunter, in welchen anderen Räumen noch Licht brennt. Rein und getestet (tests/raumlicht.test.ts), geprüft wird die
 * Einrichtung in server/raumlicht.ts.
 */
import { im_raum, lichter_an, type Geraet, type Haus, type Raum } from './haus';
import type { Auftrag, Werte } from './vorab';

/* ------------------------------------------------------------------ */
/* Einrichtung                                                          */
/* ------------------------------------------------------------------ */

/** Eine Lampe oder mehrere, die immer zusammen gehen. `schalter`: Hier geht sie nur an und aus, auch wenn sie sich dimmen ließe. */
export type ReglerPlan = { name?: string; lampen: string[]; schalter?: true };
export type EckenPlan = { name: string; regler: ReglerPlan[] };
export type RaumlichtPlan = {
	/** Wie sie im Raum liegen, zeilenweise: Zwei stehen nebeneinander. */
	ecken?: EckenPlan[];
	regler?: ReglerPlan[];
	/** Lampen, die hier keinen Regler bekommen. Was sonst nirgends steht, hat einen eigenen: Eine neue Lampe soll nicht fehlen. */
	ohne?: string[];
	/** Räume, in denen man von hier aus das Licht ausmacht. `name`: kürzer, damit fünf nebeneinander passen. */
	nebenan?: { raum: string; name?: string }[];
};
export type Lichtplan = Record<string, RaumlichtPlan>;

/* ------------------------------------------------------------------ */
/* Was daraus mit dem Haus von jetzt wird                               */
/* ------------------------------------------------------------------ */

export type Regler = {
	/** Bei einer Lampe ihre Kennung, sonst `regler:<raum>/<name>`. So heißt auch der Auftrag (lib/vorab.ts). */
	id: string;
	name: string;
	symbol: string;
	lampen: Geraet[];
	dimmbar: boolean;
	/** Keine davon meldet sich. */
	weg: boolean;
};
export type Ecke = { /** `ecke:<raum>/<name>` */ id: string; name: string; regler: Regler[] };
export type Nebenan = { raum: Raum; name: string };
export type Raumlicht = { ecken: Ecke[]; regler: Regler[]; nebenan: Nebenan[] };

export function raumlicht(h: Haus, raum: string): Raumlicht {
	const plan: RaumlichtPlan = Object.hasOwn(h.licht, raum) ? h.licht[raum] : {};
	const regler = (p: ReglerPlan): Regler[] => {
		// Soll sie hier nur an und aus gehen, gilt sie auch in ihrer Ecke als eine, die sich nicht dimmen lässt.
		const l = p.lampen.flatMap((id) => (Object.hasOwn(h.geraete, id) && h.geraete[id].art === 'licht' ? [p.schalter ? { ...h.geraete[id], dimmbar: false } : h.geraete[id]] : []));
		if (!l.length) return [];
		const name = p.name ?? l[0].name;
		return [{ id: l.length > 1 ? `regler:${raum}/${name}` : l[0].id, name, symbol: l[0].symbol, lampen: l, dimmbar: l.some((g) => g.dimmbar), weg: l.every((g) => g.weg) }];
	};
	const genannt = new Set([...(plan.ecken ?? []).flatMap((e) => e.regler), ...(plan.regler ?? [])].flatMap((r) => r.lampen).concat(plan.ohne ?? []));
	return {
		ecken: (plan.ecken ?? []).map((e) => ({ id: `ecke:${raum}/${e.name}`, name: e.name, regler: e.regler.flatMap(regler) })).filter((e) => e.regler.length),
		regler: [...(plan.regler ?? []).flatMap(regler), ...im_raum(h, raum, 'licht').flatMap((g) => (genannt.has(g.id) ? [] : regler({ lampen: [g.id] })))],
		nebenan: (plan.nebenan ?? []).flatMap(({ raum: id, name }) => h.raeume.filter((r) => r.id === id).map((r) => ({ raum: r, name: name ?? r.name })))
	};
}
export const lampen_der_ecke = (e: Ecke): Geraet[] => e.regler.flatMap((r) => r.lampen);
/** Je Regler seine Lampen: Drei Leuchten mit einem Regler zählen in ihrer Ecke wie eine. */
export const gruppen = (e: Ecke): Geraet[][] => e.regler.map((r) => r.lampen);
/** Meldet sich nur ein Teil, sagt Hus, wie viele fehlen. */
export const fehlen = (l: Geraet[]): number => (l.every((g) => g.weg) ? 0 : l.filter((g) => g.weg).length);

/* ------------------------------------------------------------------ */
/* Hell und dunkel                                                      */
/* ------------------------------------------------------------------ */

/** Wie hell eine Lampe gerade ist, 0 bis 100. Was sich nicht dimmen lässt, ist an ganz hell. */
export const hell = (g: Geraet): number => (!g.an || g.weg ? 0 : g.dimmbar ? (g.hell ?? 100) : 100);
/** Je Regler, was davon brennt und sich dimmen lässt. */
const dimmt = (l: Geraet[][]): Geraet[][] => l.map((x) => x.filter((g) => g.dimmbar && hell(g))).filter((x) => x.length);
const mittel = (l: number[]) => l.reduce((n, x) => n + x, 0) / l.length;
/** Wie hell das im Mittel ist, jede so viel mal heller und höchstens ganz hell. */
const zusammen = (l: Geraet[][], mal = 1) => mittel(l.map((x) => mittel(x.map((g) => Math.min(100, hell(g) * mal)))));
/** Wie hell das zusammen steht, 0 bis 100. Was aus ist, zählt nicht: Eine Ecke, in der eine Lampe voll leuchtet, ist hell. Was sich nicht dimmen lässt, auch nicht, außer es brennt sonst nichts. */
export function stand(l: Geraet[][]): number {
	const brennt = dimmt(l);
	return brennt.length ? Math.max(1, Math.round(zusammen(brennt))) : l.flat().some(hell) ? 100 : 0;
}
/** Lässt sich gerade etwas heller oder dunkler machen? Brennt nur, was an und aus kann, nicht: Sonst ginge beim Dunklerziehen eine andere an. */
export function dimmbar(l: Geraet[][]): boolean {
	const da = l.flat().filter((g) => !g.weg);
	const wen = [da.filter(hell), da, l.flat()].find((x) => x.length);
	return !!wen?.some((g) => g.dimmbar);
}

/**
 * Wie hell jede Lampe wird, wenn das Ganze auf `ziel` steht. Das Verhältnis bleibt, bis die hellste ganz hell ist, dann holen die anderen
 * auf. Was aus ist, bleibt aus, außer es brennt gar nichts. Gerechnet wird vom Stand davor (lib/lichtgriff.ts): Von Zwischenwert zu
 * Zwischenwert verschöbe sich das Verhältnis, weil jeder gerundet ist.
 */
export function verteilt(l: Geraet[][], ziel: number): Werte {
	const da = l.flat().filter((g) => !g.weg);
	if (ziel <= 0) return Object.fromEntries(da.map((g) => [g.id, 0]));
	if (!da.some(hell)) return Object.fromEntries(da.map((g) => [g.id, g.dimmbar ? ziel : true]));
	const brennt = dimmt(l);
	if (!brennt.length) return {};
	// Steht es schon dort, bleibt es genau so: Der Stand ist gerundet, und eine helle neben vielen schwachen änderte sich sonst um ein paar Prozent.
	let mal = ziel === stand(l) ? 1 : ziel / zusammen(brennt);
	if (mal > 1) {
		// Was schon ganz hell ist, wird es nicht mehr, dafür müssen die anderen weiter hinauf.
		let [zu_klein, zu_gross] = [1, 100 / Math.min(...brennt.flat().map(hell))];
		for (let i = 0; i < 30; i++) {
			mal = (zu_klein + zu_gross) / 2;
			if (zusammen(brennt, mal) < ziel) zu_klein = mal;
			else zu_gross = mal;
		}
		mal = zu_gross;
	}
	return Object.fromEntries(brennt.flat().map((g) => [g.id, Math.min(100, Math.max(1, Math.round(hell(g) * mal)))]));
}
/** Dieselben Lampen, so hell wie in `werte`. */
export const gestellt = (l: Geraet[][], werte: Werte): Geraet[][] =>
	l.map((x) =>
		x.map((g) => {
			const w = werte[g.id];
			return w === undefined ? g : { ...g, an: !!w, hell: w === true ? null : w || null };
		})
	);

/* ------------------------------------------------------------------ */
/* Weißton und Farbe                                                    */
/* ------------------------------------------------------------------ */

export const kann_farbe = (r: Regler): boolean => r.lampen.some((g) => g.farbig);
/** Von warm bis kalt, Kelvin. Können sie verschieden viel, der ganze Bereich: Jede geht so weit, wie sie kann (server/plan.ts). */
export function weissbereich(r: Regler): [number, number] | null {
	const l = r.lampen.flatMap((g) => (g.weiss ? [g.weiss] : []));
	return l.length ? [Math.min(...l.map((x) => x[0])), Math.max(...l.map((x) => x[1]))] : null;
}
/**
 * Manche Szene stellt einen Weißton als Farbe ein, und die Lampe meldet dann „Orange, halb gesättigt“. Liegt es auf der Linie vom
 * Kerzenlicht zum Tageslicht, ist es fürs Auge weiß, und so steht es auch da. Gerechnet wie in Home Assistant, nur rückwärts
 * (dort `util/color.py › color_temperature_to_rgb`). `null`: eine Farbe.
 */
export function als_weiss([ton, satt]: [number, number]): number | null {
	const blau = 255 * (1 - satt / 100);
	const t = 10 + Math.exp((blau + 305.0447927307) / 138.5177312231);
	const kelvin = Math.round(t * 10) * 10;
	// So blass, dass kein Farbton mehr zu sehen ist.
	if (satt < 8) return ton > 150 && ton < 300 ? 6500 : Math.min(6500, kelvin);
	const gruen = 99.4708025861 * Math.log(t) - 161.1195681661;
	return satt <= 93 && Math.abs(ton - (60 * (gruen - blau)) / (255 - blau)) <= 14 ? kelvin : null;
}
/** Welche Lampe zeigt, welche Farbe der Regler gerade hat. */
const zeigt = (r: Regler): Geraet | undefined => r.lampen.find((g) => hell(g) && (g.farbe || g.kelvin));
/** Beides aus einer Lampe: Es gilt immer nur eins. */
function ton_von(r: Regler): { farbe?: [ton: number, satt: number]; kelvin?: number } {
	const g = zeigt(r);
	const weiss = g?.farbe && g.weiss ? als_weiss(g.farbe) : null;
	return weiss ? { kelvin: weiss } : { farbe: g?.farbe, kelvin: g?.kelvin };
}
export const farbe_von = (r: Regler): [ton: number, satt: number] | null => ton_von(r).farbe ?? null;
export const kelvin_von = (r: Regler): number | null => ton_von(r).kelvin ?? null;

/** Wo ein Weißton auf dem Band liegt, 0 ist warm, 1 kalt. In Mired gerechnet sind die Schritte fürs Auge gleich groß. */
export const weiss_lage = (k: number, [warm, kalt]: [number, number]): number => Math.min(1, Math.max(0, (1 / warm - 1 / k) / (1 / warm - 1 / kalt)));
export const weiss_bei = (t: number, [warm, kalt]: [number, number]): number => Math.round(1 / (1 / warm - Math.min(1, Math.max(0, t)) * (1 / warm - 1 / kalt)) / 10) * 10;

/** So sieht ein Weißton auf dem Schirm aus. Kräftiger als in Wirklichkeit, sonst sähe man auf dem Band keinen Unterschied. */
const TOENE: [kelvin: number, r: number, g: number, b: number][] = [
	[2000, 255, 166, 77],
	[2700, 255, 201, 138],
	[3500, 255, 226, 190],
	[4500, 255, 246, 235],
	[5500, 244, 247, 255],
	[6500, 207, 226, 255]
];
export function weiss_css(k: number): string {
	const i = Math.max(1, TOENE.findIndex(([x]) => x >= k) < 0 ? TOENE.length - 1 : TOENE.findIndex(([x]) => x >= k));
	const [a, b] = [TOENE[i - 1], TOENE[i]];
	const t = Math.min(1, Math.max(0, (k - a[0]) / (b[0] - a[0])));
	return `rgb(${[1, 2, 3].map((n) => Math.round(a[n] + (b[n] - a[n]) * t)).join(' ')})`;
}
export const farbe_css = ([ton, satt]: [number, number]): string => (satt >= 99 ? `hsl(${Math.round(ton)} 75% 60%)` : `color-mix(in srgb, hsl(${Math.round(ton)} 75% 60%) ${Math.round(satt)}%, #fff)`);
/** Womit der Punkt am Regler gefüllt ist. `null`: Er kann keine Farbe. Leer: Aus sagt eine Lampe nicht, welche sie hätte. */
export function punkt_css(r: Regler): string | null {
	if (!kann_farbe(r) && !weissbereich(r)) return null;
	const [f, k] = [farbe_von(r), kelvin_von(r)];
	return f ? farbe_css(f) : k ? weiss_css(k) : r.lampen.some(hell) ? weiss_css(2700) : '';
}

const NAMEN: [bis: number, name: string][] = [[12, 'Rot'], [40, 'Orange'], [68, 'Gelb'], [95, 'Gelbgrün'], [150, 'Grün'], [195, 'Türkis'], [255, 'Blau'], [290, 'Lila'], [335, 'Pink'], [361, 'Rot']];
/** Für VoiceOver. */
export const farbname = (ton: number): string => NAMEN.find(([bis]) => ((ton % 360) + 360) % 360 < bis)![1];
export const weissname = (k: number): string => `${k < 3000 ? 'warm' : k < 4500 ? 'neutral' : 'kalt'}, ${k} Kelvin`;

/* ------------------------------------------------------------------ */
/* Aufträge                                                             */
/* ------------------------------------------------------------------ */

/** So oft geht beim Ziehen ein Zwischenwert hinaus, Millisekunden. An viele Lampen auf einmal seltener, sonst staut es sich im Funknetz. */
export const takt = (lampen: number): number => Math.max(450, lampen * 60);

type Handgriff = { was: 'an' | 'aus' } | { was: 'weiss' | 'farbe'; wert: number } | { was: 'hell'; werte: Werte };
/** An eine Lampe geht er wie immer, an mehrere mit ihren Kennungen. Was sich nicht meldet, bleibt außen vor. Meldet sich keine, sagt es der Server. */
export function auftrag(id: string, lampen: Geraet[], was: Handgriff): Auftrag {
	if (lampen.length === 1) {
		const eine = lampen[0].id;
		if (!('werte' in was)) return { id: eine, ...was };
		const w = was.werte[eine] ?? 0;
		return w === true ? { id: eine, was: 'an' } : { id: eine, was: 'hell', wert: w };
	}
	if ('werte' in was) return { id, ...was };
	const da = lampen.filter((g) => !g.weg);
	return { id, ...was, ziele: (da.length ? da : lampen).map((g) => g.id) };
}

/* ------------------------------------------------------------------ */
/* Nebenan                                                              */
/* ------------------------------------------------------------------ */

/** Ein Nachtlicht soll brennen. Es zählt hier nicht und bleibt an, wenn jemand von hier aus ausmacht. Erkannt wird es am Symbol. */
const nachtlicht = (g: Geraet) => g.symbol === 'mond';
/** Was dort brennt und niemand mehr braucht. */
export const noch_an = (h: Haus, raum: string): Geraet[] => lichter_an(h, raum).filter((g) => !nachtlicht(g));

/** So breit steht ein kurzer Name ungefähr da, in em. */
export const schriftbreite = (name: string): number => Math.round([...name].reduce((n, z) => n + (/[ijlftrI.\s]/.test(z) ? 0.34 : /[mwMW]/.test(z) ? 0.87 : /\p{Lu}/u.test(z) ? 0.68 : 0.57), 0) * 100) / 100;

export function nebenan_text(h: Haus, l: Nebenan[]): string {
	const an = l.filter((x) => noch_an(h, x.raum.id).length).map((x) => x.name);
	return !an.length ? 'alles aus' : an.length === 1 ? `${an[0]} ist noch an` : an.length === 2 ? `${an[0]} und ${an[1]} an` : `${an.length} Räume an`;
}
/** „Oben“, wenn sie alle über diesem Raum liegen. */
export function nebenan_titel(h: Haus, hier: string, l: Nebenan[]): string {
	const etage = (id: string | undefined) => h.etagen.find((e) => e.id === id && e.art !== 'draussen')?.rang;
	const [ich, sie] = [etage(h.raeume.find((r) => r.id === hier)?.etage), l.map((x) => etage(x.raum.etage))];
	if (ich !== undefined && sie.every((x) => x !== undefined && x > ich)) return 'Oben';
	if (ich !== undefined && sie.every((x) => x !== undefined && x < ich)) return 'Unten';
	return 'Andere Räume';
}
