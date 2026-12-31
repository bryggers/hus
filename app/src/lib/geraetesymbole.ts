import { ZEICHEN } from './ablauf_form';
import type { Art } from './haus';
import type { Symbolname } from './symbole';

/** Ein Tor oder ein Melder zeigt seinen Zustand. Dafür bleibt das Zeichen fest. */
const auswahl: Partial<Record<Art, readonly Symbolname[]>> = {
	licht: ['licht', 'licht-decke', 'licht-pendel', 'licht-steh', 'licht-tisch', 'licht-band', 'licht-strahler', 'licht-schrank', 'mond', 'funkeln', 'baum', 'sonne'],
	szene: ZEICHEN,
	schalter: ['schalter', 'aus', 'energie', 'uhr', 'kaffee', 'ventilator', 'befeuchter', 'heizung', 'warmwasser', 'pumpe', 'wasser', 'baum', 'fernseher', 'kamera', 'klingel', 'napf', 'netz', 'solar'],
	kalender: ['kalender', 'muell', 'uhr', 'personen', 'baum', 'paket'],
	maschine: ['waschmaschine', 'trockner', 'spuelmaschine', 'kaffee', 'backofen', 'warmwasser', 'waermepumpe', 'usv'],
	klima: ['heizung', 'thermometer', 'wind', 'waermepumpe', 'ventilator', 'sonne'],
	ventil: ['pumpe', 'wasser', 'baum', 'regen'],
	homepod: ['homepod', 'wiedergabe', 'lauter', 'leiser'],
	sauger: ['sauger', 'wasser', 'funkeln'],
	maeher: ['maeher', 'baum', 'sonne']
};

export const hat_symbolwahl = (art: Art) => !!auswahl[art];

export function geraetesymbole(art: Art, eigenes?: string) {
	const wahl = auswahl[art];
	return wahl ? [...new Set([...wahl, ...(eigenes ? [eigenes] : [])])] : [];
}
