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

const RAUCHALARM = 'Rauchalarm, Ort unbekannt';
/** Ohne Raum steht da, wer es meldet. Wer den Alarm nur weitergibt, kennt den Ort nicht. */
export function melder_text(art: Melderart, raum: string | null, name: string, weitergesagt = false): string {
	if (art === 'alarm') return MELDER.alarm.was;
	if (weitergesagt) return art === 'rauch' ? RAUCHALARM : `${MELDER[art].was} im Haus`;
	return raum ? `${MELDER[art].was} ${in_dem_raum(raum)}` : `${MELDER[art].was}, meldet ${name}`;
}

/* ------------------------------------------------------------------ */
/* Was gerade anschlägt                                                 */
/* ------------------------------------------------------------------ */

const dringend = (g: Geraet) => FOLGE.indexOf(g.melder!);
type Meldender = Geraet & { rauchort_unbekannt?: true };
type Alarm = Pick<Geraet, 'melder' | 'lang' | 'seit'>;

/** Eine Meldung pro Raum. Ohne Raum können zwei gleichnamige Rauchmelder an verschiedenen Orten hängen. */
function dasselbe(a: Geraet, b: Geraet): boolean {
	if (a.melder !== b.melder) return false;
	if (a.melder !== 'rauch') return a.lang === b.lang;
	if (a.weitergesagt) return !!b.weitergesagt;
	return a.raum ? a.raum === b.raum : a.id === b.id;
}

/** Das Wichtigste zuerst. Gibt es eine direkte Meldung, fehlen die, die sie nur weitergeben. */
export function anschlagende(h: Haus): Meldender[] {
	const l = von_art(h, 'melder')
		.filter((g) => g.an && !g.weg)
		.filter((g, _, alle) => !g.weitergesagt || !alle.some((x) => x.melder === g.melder && !x.weitergesagt))
		.sort((a, b) => dringend(a) - dringend(b) || a.seit - b.seit)
		.filter((g, i, alle) => alle.findIndex((x) => dasselbe(g, x)) === i);

	// Vernetzte Melder schlagen gemeinsam an. Die Reihenfolge verrät nur, seit wann der Alarm läuft.
	const mehrere = l.filter((g) => g.melder === 'rauch').length > 1;
	return l.map((g): Meldender => {
		if (g.melder !== 'rauch') return g;
		if (g.weitergesagt) return { ...g, lang: RAUCHALARM, raum: null };
		if (!mehrere) return g;
		const raum = h.raeume.find((r) => r.id === g.raum);
		return { ...g, rauchort_unbekannt: true, lang: raum ? `Rauchmelder ${in_dem_raum(raum.name)}` : `Rauchalarm, meldet ${g.name}` };
	});
}

/** Im Satz und an der Wand zählt ein gemeinsamer Rauchalarm einmal, seit der frühesten Meldung. */
export function alarme(l: Meldender[]): Alarm[] {
	const erste = l.find((g) => g.rauchort_unbekannt);
	if (!erste) return l;
	return [{ melder: 'rauch', lang: RAUCHALARM, seit: erste.seit }, ...l.filter((g) => !g.rauchort_unbekannt)];
}

/** Dort, wo der Raum schon dasteht: „Wasser gemeldet“ */
export const im_raum_text = (g: Meldender): string => (g.rauchort_unbekannt ? 'Rauchmelder schlägt an' : g.melder === 'alarm' ? g.lang : `${MELDER[g.melder!].was} gemeldet`);
/** „Wasser im Keller, seit 14:12“ */
export const mit_seit = (g: Alarm, jetzt: Date, text = g.lang): string => [text, seit_wann(g.seit, jetzt)].filter(Boolean).join(', ');
/** Alles in einem Satz. Mehr als zwei nennt er nicht, darunter steht jede Meldung für sich. */
export function alarm_satz(l: Meldender[], jetzt: Date): string {
	const [eins, zwei, ...mehr] = alarme(l).map((g) => mit_seit(g, jetzt));
	return zwei && !mehr.length ? `${eins}. ${zwei}.` : `${eins}${mehr.length ? `, und ${mehr.length + 1}\u00a0mehr` : ''}.`;
}
