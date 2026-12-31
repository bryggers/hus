/**
 * Der Saugroboter: was er gerade tut, in Worten. Hus schickt ihn los und zurück zur Station, mehr nicht: Karte, Räume und Saugstufen
 * hat seine eigene App. Rein und getestet.
 */
import type { Geraet } from './haus';
import type { Teil } from './jetzt';
import { seit_wann } from './zeit';

/** `steht`: nicht in der Station, ohne zu saugen. */
export type Saugt = 'saugt' | 'heim' | 'steht' | 'station';

export const sauger_pfad = (id: string) => `/sauger/${encodeURIComponent(id)}`;

/** Nur dann steht er auf „Jetzt“: Er saugt oder kommt nicht weiter. */
export const faellt_auf = (g: Geraet) => !g.weg && (!!g.stoerung || g.macht === 'saugt');

/** „braucht Hilfe“, „saugt“. `null`, wenn es nichts zu sagen gibt. */
export const was_er_macht = (g: Geraet): string | null => (g.weg ? 'meldet sich nicht' : g.stoerung ? 'braucht Hilfe' : ({ saugt: 'saugt', heim: 'fährt zur Station' } as Partial<Record<string, string>>)[g.macht ?? ''] ?? null);

/** Die kleine Zeile unter seinem Namen auf „Jetzt“. */
export const neben = (g: Geraet, jetzt: Date): string => (g.macht === 'saugt' ? seit_wann(g.seit, jetzt) : `steht ${seit_wann(g.seit, jetzt)}`.trim());

/** Dieselbe Zeile dort, wo er immer steht: „saugt seit 10:30“, „in der Station“. */
export function im_raum_text(g: Geraet, jetzt: Date): string {
	const was = was_er_macht(g);
	if (g.weg || g.macht === 'heim') return was!;
	if (g.macht === 'station') return 'in der Station';
	return was ? [was, neben(g, jetzt)].filter(Boolean).join(g.stoerung ? ', ' : ' ') : neben(g, jetzt);
}

const satz = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
/** Der Satz auf seiner Seite: „Braucht Hilfe. Steht seit 14:45.“ */
export const sauger_satz = (g: Geraet, jetzt: Date): Teil[] => (!g.weg && g.stoerung ? [{ text: satz(was_er_macht(g)!), art: 'offen' }, { text: ` ${satz(neben(g, jetzt))}` }] : [{ text: satz(im_raum_text(g, jetzt)) }]);
