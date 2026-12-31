/**
 * Regner im Garten: wo sie stehen, wohin sie reichen und an welchem Ventil sie hängen. Läuft ihr Ventil, ist ihre Fläche im
 * Grundriss blau. Rein und getestet; eingestellt wird unter Einstellungen › Regner.
 */
import { z, type Punkt } from './flaechen';
import type { Blatt, Zimmer } from './grundriss';
import type { Haus } from './haus';
import { auf_dem_blatt } from './leuchten';

type Platz = {
	id: string;
	modell: Modell;
	/** Das Ventil, das ihn versorgt. Ohne eins ist er im Plan nie blau. */
	ventil?: string;
	raum: string;
	/** Anteil in Breite und Tiefe des Raums, wie bei den Leuchten. */
	ort: Punkt;
	/** Wohin er schaut: 0 ist oben auf dem Blatt, 90 rechts. */
	richtung: number;
};
/** Meter und Grad. Ein Kreis hat 360 Grad, sonst ist es ein Ausschnitt um die Richtung herum. */
export type Kreis = { form: 'kreis'; weit: number; winkel: number };
/** Meter: so weit nach vorn und nach hinten, und so breit im Ganzen. */
export type Eck = { form: 'eck'; vor: number; hinter: number; breit: number };
export type Regner = Platz & (Kreis | Eck);
export type Modell = 'os140' | 't380' | 'anderer';

type Grenze = readonly [von: number, bis: number];
type Bauart = { name: string; weit: Grenze; winkel: Grenze; lang: Grenze; breit: Grenze; anfang: Kreis | Eck };
const FREI = { weit: [1, 25], winkel: [10, 360], lang: [1, 25], breit: [1, 25] } as const;
/** Was sich am Gerät einstellen lässt, laut Gardena. */
export const MODELLE: Record<Modell, Bauart> = {
	os140: { ...FREI, name: 'OS 140', lang: [2, 15], breit: [1, 9.5], anfang: { form: 'eck', vor: 7, hinter: 0, breit: 7 } },
	t380: { ...FREI, name: 'T 380', weit: [6, 11], winkel: [25, 360], anfang: { form: 'kreis', weit: 7, winkel: 180 } },
	anderer: { ...FREI, name: 'Anderer Regner', anfang: { form: 'kreis', weit: 4, winkel: 360 } }
};
export const HOECHSTENS = 60;

const zwischen = (w: unknown, [von, bis]: Grenze) => typeof w === 'number' && Number.isFinite(w) && w >= von && w <= bis;
/** Auf Zehntel: Aus 9,4 und 5,6 würden sonst 15,000000000000002. */
const klemmen = (n: number, [von, bis]: Grenze) => Math.round(Math.min(bis, Math.max(von, n)) * 10) / 10;

/** Was an einem Regner nicht stimmt, in einem Satz, sonst `null`. */
export function regner_fehler(w: unknown): string | null {
	if (!w || typeof w !== 'object' || Array.isArray(w)) return 'Regner: Hier gehört ein Objekt hin.';
	const r = w as Record<string, unknown>;
	if (typeof r.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(r.id)) return 'Regner: „id“ sind Kleinbuchstaben, Ziffern und Striche.';
	const wo = `Regner ${r.id}`;
	if (typeof r.modell !== 'string' || !Object.hasOwn(MODELLE, r.modell)) return `${wo}: „modell“ ist ${Object.keys(MODELLE).join(', ')}.`;
	const m = MODELLE[r.modell as Modell];
	const felder = ['id', 'modell', 'ventil', 'raum', 'ort', 'richtung', 'form', ...(r.form === 'eck' ? ['vor', 'hinter', 'breit'] : ['weit', 'winkel'])];
	const fremd = Object.keys(r).filter((k) => !felder.includes(k));
	if (r.form !== 'kreis' && r.form !== 'eck') return `${wo}: „form“ ist kreis oder eck.`;
	if (fremd.length) return `${wo}: ${fremd.join(', ').slice(0, 80)} kennt Hus nicht.`;
	if (r.modell !== 'anderer' && r.form !== m.anfang.form) return `${wo}: ${m.name} gibt es nur als „${m.anfang.form}“.`;
	if (r.ventil !== undefined && (typeof r.ventil !== 'string' || !/^valve\.[a-z0-9_]{1,200}$/.test(r.ventil))) return `${wo}: „ventil“ ist ein Ventil aus Home Assistant, „valve.…“.`;
	if (typeof r.raum !== 'string' || !r.raum.trim() || r.raum.length > 80 || !r.raum.isWellFormed() || r.raum.includes('\0')) return `${wo}: „raum“ ist die Kennung des Bereichs, in dem er steht.`;
	if (!Array.isArray(r.ort) || r.ort.length !== 2 || !r.ort.every((n) => zwischen(n, [-5, 5]))) return `${wo}: „ort“ sind zwei Zahlen, der Anteil in Breite und Tiefe des Raums.`;
	if (!zwischen(r.richtung, [0, 360])) return `${wo}: „richtung“ sind 0 bis 360 Grad.`;
	if (r.form === 'kreis') {
		if (!zwischen(r.weit, m.weit)) return `${wo}: „weit“ sind ${m.weit.join(' bis ')} Meter.`;
		return zwischen(r.winkel, m.winkel) ? null : `${wo}: „winkel“ sind ${m.winkel.join(' bis ')} Grad.`;
	}
	if (![r.vor, r.hinter].every((n) => zwischen(n, [0, m.lang[1]])) || !zwischen(Math.round(((r.vor as number) + (r.hinter as number)) * 1000) / 1000, m.lang)) return `${wo}: „vor“ und „hinter“ sind zusammen ${m.lang.join(' bis ')} Meter.`;
	return zwischen(r.breit, m.breit) ? null : `${wo}: „breit“ sind ${m.breit.join(' bis ')} Meter.`;
}
/** Die ganze Liste: Stimmt etwas nicht, gilt nichts davon. */
export function regner_liste_fehler(w: unknown): string | null {
	if (!Array.isArray(w)) return 'Regner: Hier gehört eine Liste hin.';
	if (w.length > HOECHSTENS) return `Regner: Es gehen höchstens ${HOECHSTENS}.`;
	const fehler = w.map(regner_fehler).find(Boolean);
	if (fehler) return fehler;
	return new Set(w.map((r: Regner) => r.id)).size < w.length ? 'Regner: Jede „id“ gibt es nur einmal.' : null;
}

/** Mit einem neuen Wert, und so, wie es das Modell hergibt. Beim Viereck gibt die andere Seite nach, wenn es zu lang würde. */
export function gestellt(r: Regner, neu: Partial<Omit<Kreis, 'form'> & Omit<Eck, 'form'>>): Regner {
	const m = MODELLE[r.modell];
	if (r.form === 'kreis') return { ...r, weit: klemmen(neu.weit ?? r.weit, m.weit), winkel: klemmen(neu.winkel ?? r.winkel, m.winkel) };
	let [vor, hinter] = [klemmen(neu.vor ?? r.vor, [0, m.lang[1]]), klemmen(neu.hinter ?? r.hinter, [0, m.lang[1]])];
	const zu_viel = vor + hinter - m.lang[1];
	if (zu_viel > 0) neu.hinter !== undefined ? (vor -= zu_viel) : (hinter -= zu_viel);
	const zu_wenig = m.lang[0] - vor - hinter;
	if (zu_wenig > 0) neu.hinter !== undefined ? (hinter += zu_wenig) : (vor += zu_wenig);
	[vor, hinter] = [klemmen(vor, [0, m.lang[1]]), klemmen(hinter, [0, m.lang[1]])];
	return { ...r, vor, hinter, breit: klemmen(neu.breit ?? r.breit, m.breit) };
}
/** Ein anderer Regner kann rund oder eckig sein. */
export function umgeformt(r: Regner, form: Regner['form']): Regner {
	if (r.form === form) return r;
	const { id, modell, ventil, raum, ort, richtung } = r;
	return { id, modell, ...(ventil ? { ventil } : {}), raum, ort, richtung, ...(form === 'eck' ? { form, vor: 4, hinter: 0, breit: 4 } : { form, weit: 4, winkel: 360 }) };
}

/** Ein Stück in eine Richtung, auf dem Blatt. */
export const in_richtung = ([x, y]: Punkt, grad: number, weit: number): Punkt => [x + Math.sin((grad * Math.PI) / 180) * weit, y - Math.cos((grad * Math.PI) / 180) * weit];
/** In welche Richtung etwas liegt, in ganzen Grad. */
export const grad_nach = ([ax, ay]: Punkt, [bx, by]: Punkt) => (Math.round((Math.atan2(bx - ax, ay - by) * 180) / Math.PI) + 360) % 360;

const p = ([x, y]: Punkt) => `${z(x)} ${z(y)}`;
/** Was er beregnet, als Pfad in Metern um seine Stelle auf dem Blatt. */
export function flaeche(r: Regner, ort: Punkt): string {
	if (r.form === 'eck') {
		const seite = (weit: number, quer: number) => in_richtung(in_richtung(ort, r.richtung, weit), r.richtung + 90, quer);
		const b = r.breit / 2;
		return `M${[seite(-r.hinter, -b), seite(r.vor, -b), seite(r.vor, b), seite(-r.hinter, b)].map(p).join('L')}Z`;
	}
	const w = z(r.weit);
	if (r.winkel >= 360) return `M${p([ort[0], ort[1] - r.weit])}a${w} ${w} 0 1 1 0 ${z(2 * r.weit)}a${w} ${w} 0 1 1 0 ${z(-2 * r.weit)}Z`;
	const [a, b] = [-r.winkel / 2, r.winkel / 2].map((g) => in_richtung(ort, r.richtung + g, r.weit));
	return `M${p(ort)}L${p(a)}A${w} ${w} 0 ${r.winkel > 180 ? 1 : 0} 1 ${p(b)}Z`;
}

/** Wo ein Regner steht. In einem Raum mit Wänden steht keiner. */
export const garten_von = (blatt: Blatt, raum: string): Zimmer | undefined => blatt.zimmer.find((x) => x.art === 'boden' && x.raum?.id === raum);
export type Gesetzt = { r: Regner; ort: Punkt; an: boolean };
/** Alle auf diesem Blatt, und ob gerade Wasser kommt. Meldet sich das Ventil nicht, weiß es niemand. */
export const auf_blatt = (h: Pick<Haus, 'geraete' | 'regner'>, blatt: Blatt): Gesetzt[] =>
	h.regner.flatMap((r) => {
		const x = garten_von(blatt, r.raum);
		const v = r.ventil ? h.geraete[r.ventil] : undefined;
		return x ? [{ r, ort: auf_dem_blatt(x, r.ort), an: v?.art === 'ventil' && !!v.an && v.faehrt !== 'auf' && !v.weg }] : [];
	});

/* ---------- Ändern ---------- */
/** Was sich an einem ändert: Nicht Genanntes bleibt, `null` nimmt ein Feld weg, und statt des Ganzen den Regner. So gilt beides, wenn einer verschiebt und der andere die Zone wählt. */
export type RegnerNeu = Record<string, unknown> | null;
export function unterschied(alt: Regner | undefined, neu: Regner): Record<string, unknown> {
	const davor: Record<string, unknown> = { ...alt };
	return Object.fromEntries([...new Set([...Object.keys(davor), ...Object.keys(neu)])].map((k) => [k, (neu as Record<string, unknown>)[k] ?? null]).filter(([k, w]) => JSON.stringify(davor[k as string] ?? null) !== JSON.stringify(w)));
}
/** Zwei Änderungen nacheinander als eine. */
export const beide = (erst: RegnerNeu | undefined, dann: RegnerNeu): RegnerNeu => (erst && dann ? { ...erst, ...dann } : dann);
export const mit_neuem = (alt: Regner | undefined, neu: Record<string, unknown>) => Object.fromEntries(Object.entries({ ...alt, ...neu }).filter(([, w]) => w !== null && w !== undefined));
/** Die Liste nach einer Änderung. Was dabei keiner mehr ist, etwa weil ihn jemand entfernt hat, fehlt. */
export function geaendert(l: Regner[], id: string, neu: RegnerNeu): Regner[] {
	if (!neu) return l.filter((r) => r.id !== id);
	const da = l.some((r) => r.id === id);
	const ganz = { ...mit_neuem(l.find((r) => r.id === id), neu), id };
	if (regner_fehler(ganz)) return l;
	return da ? l.map((r) => (r.id === id ? (ganz as Regner) : r)) : [...l, ganz as Regner];
}
