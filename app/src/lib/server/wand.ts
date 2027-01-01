/** Was die Ansicht für die Wand neben dem Haus braucht: Raumklima, Strom, Müll, Wetter, was Kraftstoff kostet und wer unterwegs ist. Das Haus selbst kommt über `/live`. */
import { mit_auto, mit_muell, mit_personen, type Anzeige } from '#lib/anzeige';
import { messraeume, type Wanddaten } from '#lib/wand';
import { anzeige_lesen, gilt_noch } from './anzeigen';
import type { Benutzer } from './db/schema';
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

function messwerte(raum?: string): Pick<Wanddaten, 'grad' | 'feuchte'> {
	const h = haus();
	const { drinnen, draussen } = messraeume(h);
	const innen = h.raeume.find((r) => r.id === (raum || drinnen));
	const aussen = h.raeume.find((r) => r.id === draussen);
	return { grad: { drinnen: innen?.temperatur ?? null, draussen: aussen?.temperatur ?? null }, feuchte: innen?.feuchte ?? null };
}

/** Die offene Seite holt nach dem Profilwechsel sofort die neue Auswahl. */
export async function wanddaten_fuer(b: Benutzer): Promise<Wanddaten> {
	const profil = await anzeige_lesen(b);
	const daten = await wanddaten(profil);
	return (await gilt_noch(b, profil)) ? daten : { kurve: null, abfuhren: [], wetter: null, grad: { drinnen: null, draussen: null }, feuchte: null, preis: null, unterwegs: [] };
}

export async function wanddaten(profil: Anzeige | null = null): Promise<Wanddaten> {
	const bau = haus().bau;
	const personen = !profil || (mit_personen(profil.ansicht) && profil.personen.length > 0);
	const auto = !profil || (mit_auto(profil.ansicht) && profil.auto);
	const kurven = !profil || (profil.ansicht === 'klassisch' && profil.strom);
	const preisquelle = kraftstoff()?.entity;
	const personenplan = unterwegs_eingetragen().plan;
	const [strom, preis, draussen] = await Promise.all([
		// Ohne Kurve steht dort nur die Zahl. Uhr, Müll und Haus soll das nicht mitnehmen.
		kurven ? nur_die_kurve().catch((e) => (console.warn('Hus: Stromkurve für die Wand nicht gelesen:', grund(e)), null)) : null,
		auto ? kraftstoffpreis() : null,
		personen ? unterwegs() : []
	]);
	return {
		kurve: strom,
		abfuhren: !profil || (mit_muell(profil.ansicht) && profil.muell) ? abfuhren() : [],
		wetter: wetter(),
		// Während Kurve, Statistik oder Verlauf antworten, kann eine neue Auswahl gelten.
		preis: bau === haus().bau && preisquelle === kraftstoff()?.entity ? preis : null,
		unterwegs: personenplan === unterwegs_eingetragen().plan ? draussen.filter((p) => !profil || profil.personen.includes(personenplan?.personen[p.nr]?.entity ?? '')) : [],
		...messwerte(profil?.klima)
	};
}
