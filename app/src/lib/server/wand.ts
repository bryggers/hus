/** Was die Ansicht für die Wand neben dem Haus braucht: Raumklima, Strom, Müll, Wetter, was Kraftstoff kostet und wer unterwegs ist. Das Haus selbst kommt über `/live`. */
import { messraeume, type Wanddaten } from '#lib/wand';
import { abfuhren, haus, kraftstoff, unterwegs_eingetragen, wetter } from './haus';
import { kraftstoffpreis } from './kraftstoff';
import { grund } from './log';
import { kurve, strom_bereit } from './strom';
import { unterwegs } from './unterwegs';

/** Die Kurve ohne die einzelnen Geräte: An der Wand steht nicht, was wann lief. */
async function nur_die_kurve(): Promise<Wanddaten['kurve']> {
	if (!strom_bereit()) return null;
	const { start, schritt, n, min, max, sonne } = await kurve('12h', new Date(), false);
	return { start, schritt, n, min, max, sonne };
}

function messwerte(): Pick<Wanddaten, 'grad' | 'feuchte'> {
	const h = haus();
	const { drinnen, draussen } = messraeume(h);
	const innen = h.raeume.find((r) => r.id === drinnen);
	const aussen = h.raeume.find((r) => r.id === draussen);
	return { grad: { drinnen: innen?.temperatur ?? null, draussen: aussen?.temperatur ?? null }, feuchte: innen?.feuchte ?? null };
}

export async function wanddaten(): Promise<Wanddaten> {
	const bau = haus().bau;
	const preisquelle = kraftstoff()?.entity;
	const personenplan = unterwegs_eingetragen().plan;
	const [strom, preis, draussen] = await Promise.all([
		// Ohne Kurve steht dort nur die Zahl. Uhr, Müll und Haus soll das nicht mitnehmen.
		nur_die_kurve().catch((e) => (console.warn('Hus: Stromkurve für die Wand nicht gelesen:', grund(e)), null)),
		kraftstoffpreis(),
		unterwegs()
	]);
	return {
		kurve: strom,
		abfuhren: abfuhren(),
		wetter: wetter(),
		// Während Kurve, Statistik oder Verlauf antworten, kann eine neue Auswahl gelten.
		preis: bau === haus().bau && preisquelle === kraftstoff()?.entity ? preis : null,
		unterwegs: personenplan === unterwegs_eingetragen().plan ? draussen : [],
		...messwerte()
	};
}
