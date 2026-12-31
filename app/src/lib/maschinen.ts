/** Die Auswahl in den Einstellungen. Backofen und Dampfgarer haben dasselbe Zeichen und melden beide, wenn sie heizen. */
import { SORTEN, type Quelle } from './maschinenquelle';
import { hat_regel, type Sorte } from './durchgang';

export type Maschine = Sorte | 'backofen' | 'dampfgarer' | 'usv' | 'kaffee' | 'pumpe';
export const MASCHINEN: { sorte: Maschine; name: string; klingt: RegExp }[] = [
	...SORTEN,
	{ sorte: 'backofen', name: 'Backofen', klingt: /backofen|herd|oven/i },
	{ sorte: 'dampfgarer', name: 'Dampfgarer', klingt: /dampf|steam/i },
	{ sorte: 'kaffee', name: 'Kaffeemaschine', klingt: /kaffee|coffee|espresso/i },
	{ sorte: 'pumpe', name: 'Gartenpumpe', klingt: /pumpe|pump/i },
	{ sorte: 'usv', name: 'USV', klingt: /usv|ups|notstrom/i }
];

export const mit_durchgang = hat_regel;
export const mit_schalter = (s: Maschine) => s === 'kaffee' || s === 'pumpe';
export const sensorfelder = {
	waschmaschine: ['leistung', 'fertig_um'], trockner: ['leistung', 'fertig_um'], spuelmaschine: ['leistung', 'fertig_um'],
	backofen: [], dampfgarer: [],
	usv: ['ladung', 'rest', 'aus_um'],
	kaffee: ['laeuft', 'programm', 'fertig_um', 'wartet'],
	pumpe: ['laeuft', 'leistung', 'stoerung', 'nur_wenn']
} as const;
export type Sensorfeld = typeof sensorfelder[Maschine][number];
export type Sensoren = Partial<Record<Sensorfeld, string>>;
export type Eintrag = {
	id: string; sorte: Maschine; name: string; raum: string | null; sichtbar: boolean; schalter: boolean;
	sensoren: Sensoren; dauerlauf?: number; vorher: string;
};

export type Signal = {
	id: string; name: string; raum: string | null;
	/** Nur beim Bearbeiten dieser Maschine zur Wahl. */
	fuer?: string;
	fertig_um?: string;
};
export type Auswahl = Record<'schalter' | 'binaer' | 'zeit' | 'text' | 'ladung' | 'rest' | 'saison' | 'stoerung', Signal[]> & Record<'status' | 'leistung', (Signal & Quelle)[]>;
export const quelle_fuer = {
	leistung: 'leistung', fertig_um: 'zeit', aus_um: 'zeit', laeuft: 'binaer', stoerung: 'stoerung', nur_wenn: 'saison',
	programm: 'text', wartet: 'text', ladung: 'ladung', rest: 'rest'
} as const;
export const frei = (q: Signal, id?: string) => !q.fuer || q.fuer === id;
