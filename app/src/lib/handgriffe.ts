/**
 * Was sich an einem Tor, einem Schloss, einem Fenster mit Antrieb, einer Markise, den Rollläden oder am Saugroboter gerade tun lässt, als Knöpfe
 * (components/Handgriffe.svelte, Rolllaeden.svelte). Rein und getestet (tests/handgriffe.test.ts). Ob es wirklich geht, prüft der Server
 * (server/plan.ts).
 */
import type { Geraet } from './haus';
import { tuer_auf } from './riegel';

export type Handgriff = { text: string; was: string; wert?: number };
const STOPP: Handgriff = { text: 'Stopp', was: 'stopp' };
/** Fährt es vielleicht, ohne es zu sagen? Hier hat es eben jemand losgeschickt, oder es schweigt seit eben mitten in einer Fahrt: Dann ist deren Nummer noch um ein halb kleiner. */
const faehrt_wohl = (g: Geraet) => !g.ohne_stopp && (!!g.faehrt_wohl || Object.values(g.fahrten ?? {}).some((nr) => nr % 1 !== 0));

/** `darf`: Die Person darf es bedienen. `darf_auf`: auch öffnen. Einen Knopf, der nie geht, gibt es nicht. */
export function handgriffe(g: Geraet, { darf, darf_auf }: { darf: boolean; darf_auf: boolean }): Handgriff[] {
	if (!darf) return [];
	const nur = (...l: [Handgriff, boolean][]) => l.flatMap(([x, ja]) => (ja ? [x] : []));
	if (g.art === 'tor' || g.art === 'markise') {
		if (g.faehrt) return g.ohne_stopp ? [] : [STOPP];
		if (g.weg) return [];
	}
	switch (g.art) {
		case 'tor': {
			const [auf, zu] = [{ text: 'Öffnen', was: 'auf' }, { text: 'Schließen', was: 'zu' }];
			// Meldet es sich nicht zurück, öffnet „Schließen“ es vielleicht. Dann braucht beides Face ID. Anhalten darf es jeder, der es bedient.
			if (g.antrieb_weg) return [];
			if (g.impuls && !g.vermutet) return nur([g.stand === 'zu' ? auf : zu, darf_auf], [STOPP, faehrt_wohl(g)]);
			if (g.vermutet) return nur([auf, darf_auf], [zu, darf_auf], [STOPP, faehrt_wohl(g)]);
			return g.stand === 'zu' ? nur([auf, darf_auf]) : [zu];
		}
		case 'schloss': {
			if (g.weg || g.faehrt) return [];
			const [auf, ab] = [{ text: 'Aufschließen', was: 'auf' }, { text: 'Abschließen', was: 'ab' }];
			// Vor einer offenen Tür führe der Riegel ins Leere.
			const tuer_zu = !tuer_auf(g) && !g.kontakt?.ueberfaellig;
			if (g.vermutet) return nur([auf, darf_auf], [ab, darf_auf && tuer_zu]);
			return g.zu ? nur([auf, darf_auf]) : nur([ab, tuer_zu]);
		}
		case 'markise':
			// Ein Dach aus Lamellen fährt nicht aus.
			if (g.nur_lamellen) return nur([{ text: 'Öffnen', was: 'pos', wert: 100 }, (g.neigung ?? 50) < 98], [{ text: 'Schließen', was: 'pos', wert: 0 }, (g.neigung ?? 50) > 2], [STOPP, faehrt_wohl(g)]);
			return nur([{ text: 'Ausfahren', was: 'pos', wert: 100 }, (g.pos ?? 50) < 98], [{ text: 'Einfahren', was: 'pos', wert: 0 }, (g.pos ?? 50) > 2], [STOPP, faehrt_wohl(g)]);
		case 'sauger':
			return nur([{ text: 'Starten', was: 'start' }, !g.weg && !g.ohne_an && g.macht !== 'saugt'], [{ text: 'Zur Station', was: 'heim' }, !g.weg && !g.ohne_heim && g.macht !== 'heim' && g.macht !== 'station']);
		default:
			return [];
	}
}

/** Lässt er sich ziehen? Mancher kennt nur ganz auf und ganz zu. */
export const ziehbar = (g: Geraet) => !g.ohne_stellung;
/** Sagt nicht, wie weit er offen ist, und oft auch nicht, ob er fährt. */
export const ohne_stand = (g: Geraet) => !g.weg && typeof g.pos !== 'number';
/**
 * Der Knopf zwischen „Auf“ und „Zu“, für diese Rollläden zusammen. Fährt einer, hält er sie an, sonst stellt er sie auf ein paar Prozent.
 * Kennt keiner davon Prozente, steht „Stopp“ immer da, sonst sprängen beim Losfahren die anderen beiden. Es ruht, solange alle sagen,
 * dass sie stehen. `null`: Sie können beides nicht. Meldet sich gerade keiner (`l` leer), bleibt alles, wie es sonst ist.
 */
export function mitte(l: Geraet[]): { was: 'stopp'; ruht: boolean } | { was: 'mitte' } | null {
	const [faehrt, prozente] = [l.some((g) => g.faehrt), !l.length || l.some(ziehbar)];
	if (l.some((g) => !g.ohne_stopp) && (faehrt || !prozente)) return { was: 'stopp', ruht: !faehrt && !l.some(ohne_stand) };
	return prozente ? { was: 'mitte' } : null;
}
/** Welche Heizkörper „Ausschalten“ über der Liste eines Raums meint. Eine Klimaanlage und alles ohne ein eigenes Ziel haben ihren Knopf neben dem Namen (components/Thermostat.svelte). */
export const heizkoerper_an = (l: Geraet[]): Geraet[] => l.filter((g) => g.an && !g.weg && !g.ohne_aus && !g.kann_kuehlen && typeof g.soll === 'number');
