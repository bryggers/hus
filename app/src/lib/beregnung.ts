/** Ventile der Beregnung in Worten: läuft bis wann, oder wann zuletzt und mit wie viel Wasser. Rein und getestet. */
import type { Geraet } from './haus';
import { tag_ausgeschrieben, tag_plus, tag_schluessel, uhrzeit } from './zeit';

/** Zur Wahl nach „Starten“, in Minuten. */
export const MINUTEN = [5, 10, 15, 20] as const;
/** Länger öffnet Hus keins. */
export const LAENGSTENS = 60;

/** „bis 14:38“. Weiß niemand, bis wann, oder ist es schon vorbei, „seit 14:23“. */
export function wie_lange(g: Geraet, jetzt: Date): string {
	if (g.faehrt) return g.faehrt === 'auf' ? 'geht auf …' : 'geht zu …';
	if (g.fertig_um && g.fertig_um * 1000 > jetzt.getTime()) return `bis ${uhrzeit(new Date(g.fertig_um * 1000))}`;
	return g.seit ? `seit ${uhrzeit(new Date(g.seit * 1000))}` : '';
}

function wann(s: number, jetzt: Date): string {
	const [d, heute] = [new Date(s * 1000), tag_schluessel(jetzt)];
	const tag = tag_schluessel(d);
	if (tag === heute) return `heute um ${uhrzeit(d)}`;
	if (tag === tag_plus(heute, -1)) return `gestern um ${uhrzeit(d)}`;
	return `am ${tag_ausgeschrieben(tag).replace(/^\p{L}+, /u, '')}`;
}

/** Was unter der Zone steht. */
export function zone_text(g: Geraet, jetzt: Date): string {
	if (g.weg) return 'meldet sich nicht';
	if (g.an && g.faehrt) return wie_lange(g, jetzt);
	if (g.an) return `läuft ${wie_lange(g, jetzt)}`.trim();
	if (g.stoerung) return 'meldet eine Störung';
	if (!g.zuletzt) return 'aus';
	return [`zuletzt ${wann(g.zuletzt, jetzt)}`.replace(/^zuletzt (heute|gestern)/, '$1'), g.liter ? `${g.liter}\u00a0Liter` : ''].filter(Boolean).join(', ');
}
