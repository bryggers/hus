/** Was am Fenster hängt. Alle Varianten fahren wie ein Rollladen, auch beim Schutz vor einer offenen Tür. */
import type { Geraet } from './haus';

type MitBehang = Pick<Geraet, 'behang'>;
export const BEHAENGE = {
	rollladen: { eins: 'Rollladen', viele: 'Rollläden', artikel: 'der', wen: 'den' },
	vorhang: { eins: 'Vorhang', viele: 'Vorhänge', artikel: 'der', wen: 'den' },
	jalousie: { eins: 'Jalousie', viele: 'Jalousien', artikel: 'die', wen: 'die' },
	plissee: { eins: 'Plissee', viele: 'Plissees', artikel: 'das', wen: 'das' },
	rollo: { eins: 'Rollo', viele: 'Rollos', artikel: 'das', wen: 'das' }
} as const;
export type Behang = keyof typeof BEHAENGE;
export const ist_behang = (w: unknown): w is Behang => typeof w === 'string' && Object.hasOwn(BEHAENGE, w);

/** Home Assistant führt auch Rollos als „shade“. Der eigene Name in Hus bleibt frei wählbar. */
export function behang_von(klasse: string | undefined, name: string): Geraet['behang'] {
	if (klasse === 'curtain') return 'vorhang';
	if (klasse === 'blind') return 'jalousie';
	if (klasse === 'shade') return /rollos?\b/i.test(name) ? 'rollo' : 'plissee';
}

export const bezeichnung = (g: MitBehang) => BEHAENGE[g.behang ?? 'rollladen'];
export const gemischt = (l: MitBehang[]) => l.some((g) => g.behang !== l[0].behang);
export const ueberschrift = (l: MitBehang[], mehrzahl = false) => gemischt(l) ? 'Sonnenschutz' : bezeichnung(l[0])[mehrzahl || l.length > 1 ? 'viele' : 'eins'];

export function ausgelassen(l: MitBehang[]): string {
	if (gemischt(l)) return 'die Antriebe';
	const wort = bezeichnung(l[0]);
	return l.length === 1 ? `${wort.wen} ${wort.eins}` : `die ${wort.viele}`;
}

export function tuer_offen(g: Geraet): string {
	const wort = bezeichnung(g);
	return `${g.kontakt!.name} steht offen, ${wort.artikel} ${wort.eins} ${g.behang === 'vorhang' ? 'fährt nicht zu' : 'bleibt oben'}.`;
}
