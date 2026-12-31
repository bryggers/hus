/**
 * Wer ist wer? Home Assistant kennt Personen, Hus kennt Konten. Hier steht, wann beide derselbe
 * Mensch sind: für die Zeile unter „Personen“ und für das Bild bei „Wer ist da“. Rein und getestet.
 */

import { von_art, type Haus } from './haus';

/** Unter welchen Namen: ein Konto unter einem, eine Person unter dem in Home Assistant und dem, den sie in Hus hat. */
export type Wer = { id: string; namen: string[] };

const worte = (s: string) => s.normalize('NFC').toLowerCase().replace(/\./g, '').split(/\s+/).filter(Boolean);
/** Ohne Namen gleicht niemand jemandem. */
const vorname_gleich = (a: string, b: string) => !!worte(a)[0] && worte(a)[0] === worte(b)[0];
const heisst_gleich = (a: string, b: string) => vorname_gleich(a, b) && worte(a).join(' ') === worte(b).join(' ');
/** Der letzte Teil. Wer nur einen Namen hat, hat keinen. */
const nachname = (s: string) => worte(s).slice(1).at(-1) ?? '';
const kuerzt_ab = (kurz: string, lang: string) => [...kurz].length === 1 && lang.startsWith(kurz);
/** „Müller“ und „Schmidt“, auch „Müller“ und „Müllerin“. Nur ein einzelner Buchstabe zählt als Abkürzung: „Anna M.“ kann Anna Müller sein. */
const widerspricht = (a: string, b: string) => {
	const [x, y] = [nachname(a), nachname(b)];
	return !!x && !!y && x !== y && !kuerzt_ab(x, y) && !kuerzt_ab(y, x);
};

/**
 * Welches Konto zu welcher Person gehört. Zusammen kommt nur, was eindeutig ist: derselbe ganze Name,
 * sonst derselbe Vorname, wenn ihn auf beiden Seiten nur einer hat. Widerspricht ein Nachname, bleiben sie
 * getrennt, und zwar bei jedem Namen: Wer in Hus „Anna“ heißt und in Home Assistant „Anna Schmidt“, ist
 * nicht Anna Müller. Lieber einmal zwei Zeilen, als dass jemand die Falsche einstellt.
 */
export function zuordnen(konten: Wer[], personen: Wer[]): Map<string, string> {
	const paare = new Map<string, string>();
	const vergeben = new Set<string>();
	const irgendeiner = (k: Wer, p: Wer, f: (a: string, b: string) => boolean) => k.namen.some((a) => p.namen.some((b) => f(a, b)));
	for (const gleich of [heisst_gleich, vorname_gleich]) {
		for (const k of konten) {
			const [p, ...mehr] = personen.filter((x) => irgendeiner(k, x, gleich));
			if (!p || mehr.length || konten.some((x) => x !== k && irgendeiner(x, p, gleich))) continue;
			if (paare.has(k.id) || vergeben.has(p.id) || irgendeiner(k, p, widerspricht)) continue;
			paare.set(k.id, p.id);
			vergeben.add(p.id);
		}
	}
	return paare;
}

const leute = (h: Haus) => von_art(h, 'person').map((p) => p.id).sort().join();
/** Ob inzwischen andere Personen im Haus stehen als beim Laden der Seite, etwa weil Home Assistant da noch hochfuhr. Dann stimmt nicht mehr, wer zu wem gehört. */
export const andere_leute = (beim_laden: Haus, jetzt: Haus): boolean => leute(beim_laden) !== leute(jetzt);
