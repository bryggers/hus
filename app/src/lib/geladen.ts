/**
 * Was Hus zu einer Einrichtungsdatei sagt: was sie ändert, was dabei wegfällt, und was sie nennt, obwohl es das in diesem Haus nicht
 * gibt. Ein vertippter Raum im Grundriss fiele sonst nur dadurch auf, dass der richtige unter dem Haus steht. Rein und getestet.
 */
export type Fremd = { was: 'Etage' | 'Raum' | 'Entity'; id: string; /** So heißt etwas, das es gibt und fast genauso klingt. */ nahe?: string };
/** „3 Räume“, darunter „Bad, Flur und Küche“. Fällt etwas weg, steht oben, woran, und darunter, was. */
export type Posten = { titel: string; neben: string };
export type Vorschau = {
	anders: Posten[];
	weg: Posten[];
	/** `null`: Ohne Home Assistant weiß Hus nicht, was es gibt. */
	fremd: Fremd[] | null;
	gibt: { etagen: string[]; raeume: string[] };
};
/** `nr`: für „Rückgängig“. `null`: Es hat sich nichts geändert. */
export type Geladen = Vorschau & { nr: string | null };

/** So viele, die es hier nicht gibt, stehen da. Ist die ganze Datei aus einem anderen Haus, hilft eine lange Liste auch nicht. */
export const HOECHSTENS = 8;

/** Größer ist keine Einrichtung, und der Server nähme sie nicht an. */
const MB = 1_000_000;
/** Was dazu zu sagen ist, sonst `null`. */
export const zu_gross = (bytes: number): string | null => (bytes > MB ? `Die Datei hat ${(Math.ceil(bytes / MB * 10) / 10).toLocaleString('de-DE')}\u00a0MB. Eine Einrichtung darf höchstens 1\u00a0MB groß sein.` : null);

/**
 * Eine Kopie im Speicher: So gilt genau, was die Vorschau zeigte, auch wenn jemand die Datei inzwischen im Editor ändert. Die gewählte gäbe
 * der Browser dann nicht mehr heraus. `null`: Sie lässt sich nicht lesen.
 */
export const eingelesen = (datei: File): Promise<File | null> => datei.arrayBuffer().then((inhalt) => new File([inhalt], datei.name, { type: datei.type }), () => null);

export const geladen_text = ({ anders, weg }: Pick<Vorschau, 'anders' | 'weg'>): string => (anders.length ? `Geladen: ${anders.map((p) => p.titel).join(', ')}.` : weg.length ? 'Geladen.' : 'Das stand alles schon so da.');

export const fremd_zeile = ({ was, nahe }: Fremd): string => (nahe ? `${was}, vielleicht ${nahe}` : was);

/** Unter der Liste, mit den Kennungen, die es gibt. Die Räume nur, wenn keiner fast genauso heißt. */
export function fremd_text(fremd: Fremd[], gibt: Vorschau['gibt']): string {
	return [
		fremd.length > HOECHSTENS ? `Dazu ${fremd.length - HOECHSTENS} weitere.` : '',
		'Vielleicht ist etwas vertippt, oder es kommt noch.',
		fremd.some((x) => x.was === 'Etage') ? `Deine Etagen: ${gibt.etagen.join(', ')}.` : '',
		fremd.some((x) => x.was === 'Raum' && !x.nahe) ? `Deine Räume: ${gibt.raeume.join(', ')}.` : ''
	]
		.filter(Boolean)
		.join(' ');
}
