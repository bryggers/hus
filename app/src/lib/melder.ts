/**
 * Rauch, Wasser, Gas, Kohlenmonoxid und die Alarmanlage. Solange nichts ist, sieht man davon nichts. Schlägt etwas an, steht es
 * überall vor allem anderen: auf „Jetzt“, im Raum und an der Wand. Schweigt ein Melder, sagt Hus darüber nichts, und quittieren
 * lässt sich hier keiner. Rein und getestet.
 */
import { von_art, type Geraet, type Haus } from './haus';
import type { Symbolname } from './symbole';
import { seit_wann } from './zeit';

export type Melderart = 'rauch' | 'wasser' | 'gas' | 'kohlenmonoxid' | 'alarm';

/** Der Reihe nach, was zuerst zählt. `eins`: wie so ein Melder heißt. */
export const MELDER: Record<Melderart, { was: string; eins: string; symbol: Symbolname }> = {
	rauch: { was: 'Rauch', eins: 'Rauchmelder', symbol: 'rauch' },
	kohlenmonoxid: { was: 'Kohlenmonoxid', eins: 'Kohlenmonoxidmelder', symbol: 'warnung' },
	gas: { was: 'Gas', eins: 'Gasmelder', symbol: 'gas' },
	alarm: { was: 'Alarmanlage', eins: 'Alarmanlage', symbol: 'alarm' },
	wasser: { was: 'Wasser', eins: 'Wassermelder', symbol: 'wasser' }
};
const FOLGE = Object.keys(MELDER) as Melderart[];

/* ------------------------------------------------------------------ */
/* In Worten                                                            */
/* ------------------------------------------------------------------ */

/** Wie man sagt, dass etwas in einem Raum ist. Es zählt das Ende des ersten Worts: „Flur oben“, „Gästebad“. */
const WO: [passt: RegExp, wort: string][] = [
	[/(?:boden|speicher|balkon)$/i, 'auf dem'],
	[/(?:terrasse|veranda|galerie|loggia|empore)$/i, 'auf der'],
	[/(?:küche|garage|diele|kammer|werkstatt|ankleide|toilette|garderobe|sauna|stube|halle|wohnung|bibliothek|dusche|hütte|scheune)$/i, 'in der'],
	[/(?:keller|flur|bad|zimmer|raum|wc|büro|garten|haus|geschoss|carport|schuppen|studio|atelier|lager|(?:^|durch|ein)gang|foyer|hwr)$/i, 'im']
];
/** „im Keller“, „in der Küche“. Bei „Ida“, „Technik“ oder „Kitchen“ weiß Hus nicht, wie man es sagt: „im Raum Ida“ stimmt immer. */
export const in_dem_raum = (raum: string): string => `${WO.find(([m]) => m.test(raum.split(' ')[0]))?.[1] ?? 'im Raum'} ${raum}`;
/** „Wasser im Keller“. Weiß niemand, wo er hängt, steht da, wer es meldet, und weiß er nicht, welcher anschlägt, „Rauch im Haus“. */
export const melder_text = (art: Melderart, raum: string | null, name: string, weitergesagt = false): string => (art === 'alarm' ? MELDER.alarm.was : weitergesagt ? `${MELDER[art].was} im Haus` : raum ? `${MELDER[art].was} ${in_dem_raum(raum)}` : `${MELDER[art].was}, meldet ${name}`);

/* ------------------------------------------------------------------ */
/* Was gerade anschlägt                                                 */
/* ------------------------------------------------------------------ */

const dringend = (g: Geraet) => FOLGE.indexOf(g.melder!);
/** Das Wichtigste zuerst. Hängen in einem Raum zwei, die dasselbe sagen, steht es einmal da, seit dem ersten. Weiß einer, wo es ist, fehlen die, die es nur weitersagen. */
export const anschlagende = (h: Haus): Geraet[] =>
	von_art(h, 'melder')
		.filter((g) => g.an && !g.weg)
		.filter((g, _, l) => !g.weitergesagt || !l.some((x) => x.melder === g.melder && !x.weitergesagt))
		.sort((a, b) => dringend(a) - dringend(b) || a.seit - b.seit)
		.filter((g, i, l) => l.findIndex((x) => x.lang === g.lang) === i);

/** Dort, wo der Raum schon dasteht: „Wasser gemeldet“ */
export const im_raum_text = (g: Geraet): string => (g.melder === 'alarm' ? g.lang : `${MELDER[g.melder!].was} gemeldet`);
/** „Wasser im Keller, seit 14:12“ */
export const mit_seit = (g: Geraet, jetzt: Date, text = g.lang): string => [text, seit_wann(g.seit, jetzt)].filter(Boolean).join(', ');
/** Alles in einem Satz. Mehr als zwei nennt er nicht, denn darunter steht jeder für sich: Vernetzte Rauchmelder schlagen im ganzen Haus an. */
export function alarm_satz(l: Geraet[], jetzt: Date): string {
	const [eins, zwei, ...mehr] = l.map((g) => mit_seit(g, jetzt));
	return zwei && !mehr.length ? `${eins}. ${zwei}.` : `${eins}${mehr.length ? `, und ${mehr.length + 1}\u00a0mehr` : ''}.`;
}
