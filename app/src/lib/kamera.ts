/** Was Server und Browser sich über Kameras teilen. Rein und getestet. */
import { zeitpunkt } from './zeit';

/** `klein` für die Liste, `mittel` auf der Seite eines Raums, `gross` für den ganzen Schirm. */
export type Bildgroesse = 'klein' | 'mittel' | 'gross';

/** So alt darf ein Bild sein und noch als das von jetzt gelten. */
export const FRISCH_S = 6;
/** Ab hier steht es blasser da: Es kommt gerade keins nach. */
export const BLASS_MS = 12_000;

/** Wie alt ein Bild ist: „gerade eben“, „vor 20 Sek.“, „vor 3 Min.“, „von 10:42“, „von gestern, 22:10“. */
export function alter_text(am: number, jetzt: number): string {
	const s = Math.max(0, Math.round((jetzt - am) / 1000));
	if (s <= FRISCH_S) return 'gerade eben';
	if (s < 60) return `vor ${s}\u00a0Sek.`;
	return s < 3600 ? `vor ${Math.floor(s / 60)}\u00a0Min.` : `von ${zeitpunkt(new Date(am), new Date(jetzt)).replace('Gestern', 'gestern')}`;
}

/** Schickt eine Kamera bei einer Störung ihr letztes Bild noch einmal, sind es dieselben Bytes. Von jetzt ist es dann nicht. */
export const gleiches_bild = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
