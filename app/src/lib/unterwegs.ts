/**
 * Wer nicht zu Hause ist, seit wann und wo: aus dem Verlauf einer Person in Home Assistant. Zu sehen ist das an der Wand,
 * wenn der Haushalt es einträgt (docs/einrichtung.md › unterwegs). Rein und getestet.
 */
import { tag_schluessel, uhrzeit } from './zeit';

/** `wo`: die Zone, `null` heißt unterwegs. `seit` in Sekunden: Ankunft in der Zone oder Aufbruch. 0: Das weiß niemand mehr. */
export type Aufenthalt = { wo: string | null; seit: number };

/** So kurz zählt nichts: Wer an einer Zone vorbeifährt, ist nicht dort, und wer die Post holt, ist nicht weg. */
export const KURZ_S = 180;

type Abschnitt = { s: string; von: number; bis: number };

/** Ohne Aussetzer, und was gleich blieb, ist ein Abschnitt: Nach einem Neustart meldet Home Assistant alles noch einmal. */
function abschnitte(verlauf: { s: string; lu: number }[], jetzt_s: number): Abschnitt[] {
	const l: Abschnitt[] = [];
	for (const z of verlauf) {
		if (!z.s || z.s === 'unavailable' || z.s === 'unknown') continue;
		const letzter = l.at(-1);
		if (letzter?.s === z.s) continue;
		if (letzter) letzter.bis = z.lu;
		l.push({ s: z.s, von: z.lu, bis: jetzt_s });
	}
	return l;
}

/** `null`: zu Hause, noch keine drei Minuten weg, oder es weiß niemand. Wer heimkommt, ist sofort da. */
export function aufenthalt(verlauf: { s: string; lu: number }[], jetzt_s: number): Aufenthalt | null {
	const l = abschnitte(verlauf, jetzt_s);
	if (!l.length || l.at(-1)!.s === 'home') return null;
	const lang = l.filter((a) => a.bis - a.von >= KURZ_S);
	const ort = lang.at(-1);
	/** Was im Verlauf ganz vorn steht, begann davor. */
	const seit = (von: number) => (von <= l[0].von ? 0 : Math.floor(von));
	// Aus lauter kurzen Abschnitten: Dann gilt der Aufbruch, nicht die letzte Zone am Straßenrand.
	const danach = ort ? ort.bis : l[0].von;
	if (!ort || (ort !== l.at(-1) && ort.s !== 'not_home' && (ort.s === 'home' || jetzt_s - danach >= KURZ_S))) return jetzt_s - danach >= KURZ_S ? { wo: null, seit: seit(danach) } : null;
	// Derselbe Ort, nur kurz unterbrochen, ist ein Aufenthalt. Unterwegs beginnt da, wo der letzte richtige Ort aufhört.
	let i = lang.length - 1;
	while (i > 0 && lang[i - 1].s === ort.s) i--;
	if (ort.s !== 'not_home') return { wo: ort.s, seit: seit(lang[i].von) };
	return { wo: null, seit: seit(i > 0 ? lang[i - 1].bis : l[0].von) };
}

/** „seit 18:41“, an einem anderen Tag „seit gestern“ oder „seit 4 Tagen“. In der ersten halben Nacht gilt noch die Uhrzeit. */
export function seit_kurz(seit: number, jetzt: Date): string {
	if (!seit) return '';
	const [da, heute] = [new Date(seit * 1000), tag_schluessel(jetzt)];
	const tage = Math.round((Date.parse(heute) - Date.parse(tag_schluessel(da))) / 86_400_000);
	if (tage < 1 || jetzt.getTime() / 1000 - seit < 12 * 3600) return `seit ${uhrzeit(da)}`;
	return tage === 1 ? 'seit gestern' : `seit ${tage} Tagen`;
}
