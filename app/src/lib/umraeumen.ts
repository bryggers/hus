/**
 * Was aus dem Haus wird, wenn jemand im Editor etwas verschiebt oder einen Raum auf eine andere Etage legt. Rein und getestet: Die Seite zeigt es damit sofort
 * (lib/planentwurf.svelte.ts), und der Server sichert dasselbe (lib/server/grundriss_anpassen.ts).
 */
import { genannt, plan_schluessel, vermessen, type Grundriss, type PlanEtage, type PlanRaster } from './grundriss';
import type { Etage, Haus } from './haus';
import { gezeichnet, ohne } from './planer';
import { FREI, woerter } from './vorschlag';

/** Das steht da, wenn zwei zugleich am selben Plan sitzen. Überschrieben wird dann nichts. */
export const SCHNELLER = 'Jemand hat den Grundriss gerade an einem anderen Gerät geändert.';

export type Plan = PlanEtage | PlanRaster;
type Haushalt = Pick<Haus, 'etagen' | 'raeume' | 'grundriss'>;

/** Der Plan, der für diese Etage gesichert ist. `null`: Hus rät. */
export function plan_von(h: Haushalt, etage: string): Plan | null {
	const k = plan_schluessel(h).get(etage);
	return k === undefined ? null : h.grundriss!.etagen![k];
}

/** Dasselbe Haus, und jeder Plan heißt darin wie seine Etage. Läge einer weiter unter einem alten Namen, ginge er verloren, sobald dort ein Raum dazukommt. Nur `dach` darf auch so heißen. */
function benannt<H extends Haushalt>(h: H): H {
	const plaene = h.grundriss?.etagen ?? {};
	const etagen = { ...plaene };
	const wie = new Map(h.etagen.map((e) => [e.id, e.art]));
	const um = [...plan_schluessel(h)].filter(([e, k]) => k !== e && wie.get(e) !== 'draussen' && (k !== wie.get(e) || wie.has(k)));
	for (const [, k] of um) delete etagen[k];
	for (const [e, k] of um) etagen[e] = plaene[k];
	return { ...h, grundriss: { ...h.grundriss, etagen } };
}

/** Auf dem Grundstück rückt niemand nach, der Platz bleibt frei. */
function gestrichen(p: Plan, ids: string[]): Plan | null {
	const neu = 'raeume' in p ? { ...p, raeume: Object.fromEntries(Object.entries(p.raeume).filter(([id]) => !ids.includes(id))) } : { ...p, zeilen: p.zeilen.map((z) => woerter(z).map((id) => (ids.includes(id) ? FREI : id)).join(' ')) };
	return genannt(neu).length ? neu : null;
}

const wem = (h: Haushalt) => new Map([...plan_schluessel(h)].map(([e, k]) => [k, e]));
/**
 * Nimmt Räume aus den Plänen, wer genau daneben passt, rückt nach. `ausser`: Dort bleiben sie. `davor`: das Haus, ehe sich etwas tat. Gälte der Rest eines Plans danach für eine
 * andere Etage oder für keine mehr, fällt er weg: Sonst sähe es dort auf einmal anders aus.
 */
function heraus<H extends Haushalt>(h: H, ids: string[], ausser: string | undefined, davor: Haushalt = h): H {
	const alt = h.grundriss?.etagen ?? {};
	const draussen = new Set(['draussen', ...[...davor.etagen, ...h.etagen].filter((e) => e.art === 'draussen').map((e) => e.id)]);
	const etagen = Object.fromEntries(
		Object.entries(alt).flatMap(([k, p]) => {
			const rest = k === ausser || !genannt(p).some((id) => ids.includes(id)) ? p : draussen.has(k) ? gestrichen(p, ids) : ohne(vermessen(h.grundriss, p), ids);
			return rest ? [[k, rest]] : [];
		})
	);
	const neu = { ...h, grundriss: { ...h.grundriss, etagen } };
	const [vorher, nachher] = [wem(davor), wem(neu)];
	for (const k of Object.keys(etagen)) if (etagen[k] !== alt[k] && !draussen.has(k) && vorher.get(k) !== nachher.get(k)) delete etagen[k];
	return neu;
}

/**
 * Eine Etage liegt danach so. `null`: Hus rät sie wieder. Was im Haus auf einer anderen liegt, fällt weg, und wer hier liegt, steht in keinem anderen Plan mehr. `zurueck`: Der
 * Plan war so schon gesichert. Dann bleibt er Wort für Wort, bis auf Räume, die inzwischen in einem anderen stehen.
 */
export function eingesetzt<H extends Haushalt>(h: H, etage: string, plan: Plan | null, zurueck = false): H {
	const x = benannt(h);
	const hier = plan_schluessel(x).get(etage) ?? etage;
	const wo = new Map(h.raeume.map((r) => [r.id, r.etage]));
	const anderswo = new Set(Object.entries(x.grundriss!.etagen!).flatMap(([k, p]) => (k === hier ? [] : genannt(p))));
	const woanders = plan ? genannt(plan).filter((id) => wo.has(id) && wo.get(id) !== etage && (!zurueck || anderswo.has(id))) : [];
	const neu = plan && (woanders.length ? ohne(vermessen(h.grundriss, plan), woanders) : plan);
	const { [hier]: _, ...andere } = heraus(x, neu ? genannt(neu) : [], hier).grundriss!.etagen!;
	// Nennt er keinen Raum mehr, der hier liegt, gälte er ohnehin nicht.
	return { ...h, grundriss: { ...h.grundriss, etagen: neu && genannt(neu).some((id) => wo.get(id) === etage) ? { ...andere, [hier]: neu } : andere } };
}

/** Ein Raum liegt danach auf einer anderen Etage. Er verlässt die Pläne der übrigen, und kam er von dort, liegt er wieder, wo er lag. `alle`: auch die Etagen, auf denen noch keiner ist. */
export function umgezogen<H extends Haushalt>(h: H, raum: string, etage: string, alle: Etage[]): H {
	const x = benannt(h);
	const raeume = h.raeume.map((r) => (r.id === raum ? { ...r, etage } : r));
	const dort = { ...x, raeume, etagen: alle.filter((e) => raeume.some((r) => r.etage === e.id)) };
	return heraus(dort, [raum], plan_schluessel(dort).get(etage), x);
}

/**
 * Eine Datei nennt zu einer Etage, die bisher nur Zimmer kannte, auch Möbel oder Türen. Ab dann gilt der Plan so, wie er dasteht (`gezeichnet`). Was inzwischen auf einer anderen Etage
 * liegt, war hier schon nicht mehr zu sehen und kommt nicht zurück, außer die Datei stellt es selbst hierher. `h`: das Haus mit dem Plan von vorher, jeder Raum schon da, wo er danach liegt.
 */
export function dazugezeichnet(h: Haushalt, neu: Grundriss): Grundriss {
	const wo = new Map(h.raeume.map((r) => [r.id, r.etage]));
	const etagen = { ...neu.etagen };
	for (const [e, k] of plan_schluessel(h)) {
		const [alt, jetzt] = [h.grundriss!.etagen![k], etagen[k]];
		if (!jetzt || !('raeume' in jetzt) || gezeichnet(h.grundriss, k) || !gezeichnet(neu, k)) continue;
		const vorher = vermessen(h.grundriss, alt);
		const gleich = (id: string) => JSON.stringify(jetzt.raeume[id]?.feld) === JSON.stringify(vorher.raeume[id]?.feld);
		const weg = genannt(alt).filter((id) => wo.has(id) && wo.get(id) !== e && gleich(id));
		if (!weg.length) continue;
		const da = Object.fromEntries(Object.entries(jetzt.raeume).filter(([id]) => !weg.includes(id)));
		// Rückt die Datei selbst etwas zurecht, rückt hier niemand mehr nach.
		const nach = Object.keys(da).every(gleich) ? ohne(vorher, weg)?.raeume : undefined;
		if (Object.keys(da).length) etagen[k] = { ...jetzt, raeume: nach ? Object.fromEntries(Object.entries(da).map(([id, r]) => [id, { ...r, feld: nach[id].feld }])) : da };
	}
	return { ...neu, ...(neu.etagen && { etagen }) };
}
