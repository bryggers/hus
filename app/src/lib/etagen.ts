/**
 * Etagen: wie hoch eine liegt, wenn Home Assistant es nicht sagt, in welcher Reihenfolge sie stehen,
 * und wo ein Raum vermutlich ist, dem dort niemand eine Etage gegeben hat. Rein und getestet.
 */
import type { Etage } from './haus';
import { art_von, type Zimmerart } from './moebel';

/** Die Räume ohne Etage stehen zusammen auf einer eigenen. Eine Höhe hat sie nicht. */
export const OHNE_HOEHE = -98;

const KELLER = /keller|untergescho|souterrain|basement|cellar|\b[uk]g\b/i;
const WORTE: [RegExp, number][] = [
	[/dachgescho|\bdg\b|attic|loft/i, 9],
	[/erdgescho|parterre|\beg\b|unten|ground|main|downstairs/i, 0],
	[/dritte[rs]? (stock|og)/i, 3],
	[/zweite[rs]? (stock|og)/i, 2],
	[/obergescho|\bog\b|oben|erste[rs]? stock|upstairs/i, 1]
];

/** Wie hoch eine Etage liegt, nach ihrem Namen: „2. OG“ ist 2, „Keller“ -1. Sagt er nichts, gilt sie als ebenerdig. */
export function hoehe_von(name: string): number {
	const zahl = Number(/(\d+)\s*\./.exec(name)?.[1] ?? /\b(\d+)(st|nd|rd|th)\b/i.exec(name)?.[1] ?? NaN);
	const genannt = zahl > 0 && zahl < 90 ? zahl : 0;
	if (KELLER.test(name)) return -(genannt || 1);
	return genannt || (WORTE.find(([m]) => m.test(name))?.[1] ?? 0);
}

const ist_keller = (e: Etage) => e.rang < 0 || KELLER.test(e.name);
const stelle = (e: Etage) => (e.art === 'draussen' ? 3000 : e.rang === OHNE_HOEHE ? 2000 : e.art === 'dach' ? 500 : ist_keller(e) ? 1000 - e.rang : e.rang);
/** So stehen sie nebeneinander: das Erdgeschoss, was darüber liegt, der Keller, was keine Etage hat, und draußen. Wer Hus öffnet, will zuerst dorthin, wo man wohnt. */
export const etagen_folge = (a: Etage, b: Etage): number => stelle(a) - stelle(b);

const KURZ: [RegExp, string][] = [[/ober(gescho(ss|ß)|stock)/i, 'OG'], [/unter(gescho(ss|ß)|stock)/i, 'UG'], [/dach(gescho(ss|ß)|stock)/i, 'DG'], [/erdgescho(ss|ß)/i, 'EG']];
/** „1. Obergeschoss“ wird „1. OG“, wenn mehr Etagen nebeneinanderstehen, als ganze Namen Platz haben. */
export const etage_kurz = (name: string, wie_viele: number): string => (wie_viele < 4 ? name : KURZ.reduce((s, [lang, kurz]) => s.replace(lang, kurz), name));

/** Gehört zur Wohnung und nicht auf ein eigenes Blatt mit Rasen. */
const AN_DER_WOHNUNG = /balkon|loggia|balcony/i;
/** Wo ein Raum ohne Etage vermutlich ist. `wohl`: was für einer es laut seinem Symbol ist. `gibt_etagen`: Home Assistant kennt welche. Sonst ist es vielleicht eine Wohnung, und ihr Balkon liegt gleich daneben. */
export function wohin(raum: string, gibt_etagen: boolean, wohl: Zimmerart | null = null): Etage['art'] {
	const art = art_von(raum) ?? wohl;
	if (art === 'dachboden') return 'dach';
	const draussen = art === 'garten' || art === 'garage' || art === 'schuppen';
	return draussen && (gibt_etagen || !AN_DER_WOHNUNG.test(raum)) ? 'draussen' : 'haus';
}
