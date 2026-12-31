/**
 * Schloss und Tür gehören zusammen. Fährt der Riegel bei offener Tür aus, hält sich das Schloss für zu, und im Haus steht eine
 * Tür offen. „Abgeschlossen“ ist sie erst, wenn alle ihre Kontakte „zu“ sagen. Rein und getestet (tests/riegel.test.ts).
 */
import type { Geraet, Haus } from './haus';

const VOM_SCHLOSS = /^(?:\p{L}*schlo(?:ss|ß)|smart-?|(?:smart-?)?lock|nuki|riegel|deadbolt|pro|ultra|go|\d[\d.]*)$/iu;
/**
 * Wie die Tür heißt, an der ein Schloss sitzt: „Haustür“ zu „Haustürschloss“, „Front Door“ zu „Front Door Lock“, sonst einfach „Tür“.
 * „Haustürschloss offen“ läse sich, als wäre nicht abgeschlossen.
 */
export function tuername(schloss: string): string {
	const worte = schloss.replace(/(t(?:ü|ue)re?|tor)-?schlo(?:ss|ß)(?!\p{L})/giu, '$1').split(/\s+/);
	const rest = worte.filter((w) => !VOM_SCHLOSS.test(w)).join(' ');
	if (rest === schloss) return schloss;
	return /t(?:ü|ue)r|tor|door|gate|pforte|eingang|entrance|entry/i.test(rest) ? rest : `Tür ${rest}`.trim();
}

/** Schon freigegeben, auf „Jetzt“. Überall dieselben Worte. */
export const NIEMAND_MELDET = 'ob die Tür zu ist, meldet niemand';

/** „offen“ oder „gekippt“, wenn ein Kontakt das sagt. */
export const tuer_auf = ({ kontakt: k }: Geraet) => (k?.stand === 'offen' || k?.stand === 'gekippt' ? k.stand : null);
/** Ob die Tür zu ist, weiß niemand: Ein Kontakt meldet sich nicht, und offen nennt sie auch keiner. */
export const tuer_unklar = (g: Geraet) => !!g.kontakt && !tuer_auf(g) && (!!g.kontakt.fehlt || !g.kontakt.stand);

/** Die Tür selbst, so wie es um sie steht: die Zeile dazu, falls Hus eine zeigt, mit dem, was alle Kontakte zusammen sagen. */
export function tuer_von(h: Pick<Haus, 'geraete'>, g: Geraet): Geraet | undefined {
	const [k, da] = [g.kontakt, h.geraete[g.tuer ?? '']];
	return k && { ...(k.ueberfaellig ? { ueberfaellig: k.ueberfaellig } : {}), ...(da ?? { id: g.tuer!, art: 'oeffnung', name: k.name, lang: k.name, raum: g.raum, symbol: '', rang: 0 }), weg: !k.stand, stand: k.stand, seit: da?.stand === k.stand ? da.seit : k.seit };
}

/** Riegel draußen, und falls es Kontakte gibt, sagen sie alle „zu“. */
export const abgeschlossen = (schloss: Geraet): boolean => schloss.zu === true && !tuer_auf(schloss) && !tuer_unklar(schloss);

/** Warum der Riegel jetzt nicht ausfahren darf. */
export function riegel_bleibt(schloss: Geraet): string | null {
	const auf = tuer_auf(schloss);
	if (auf) return `${tuername(schloss.lang)} ${auf === 'gekippt' ? 'ist noch gekippt' : 'steht noch offen'}.`;
	if (!tuer_unklar(schloss)) return null;
	return `${schloss.lang}: Hus schließt nicht ab, denn der Kontakt „${schloss.kontakt!.fehlt ?? schloss.kontakt!.name}“ meldet sich nicht.`;
}
