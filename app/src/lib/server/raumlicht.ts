/**
 * Prüft, was jemand zum Licht der Räume eingetragen hat (Einstellung `licht`). Was daraus wird, rechnet lib/raumlicht.ts, auch im
 * Browser. Lampen, die es gerade nicht gibt, sind kein Fehler: Sie fehlen dort einfach, bis sie wieder da sind.
 */
import type { EckenPlan, Lichtplan, RaumlichtPlan, ReglerPlan } from '#lib/raumlicht';
import { taugt_als_kennung } from './grundriss_pruefen';
import { ENTITY } from './ha/modell';

type Roh = Record<string, unknown>;
const ist_objekt = (w: unknown): w is Roh => !!w && typeof w === 'object' && !Array.isArray(w);
const ist_wort = (w: unknown, max: number): w is string => typeof w === 'string' && !!w.trim() && w === w.trim() && w.length <= max && w.isWellFormed() && !w.includes('\0');
const HOECHSTENS = { raeume: 500, ecken: 8, regler: 30, lampen: 60, nebenan: 6 } as const;
/** So viel passt am iPhone auf die Kachel einer Ecke, auf einen Regler und in ein Feld der Reihe. */
const LANG = { ecke: 16, regler: 30, nebenan: 14 } as const;

class Fehler extends Error {}
const falsch = (text: string): never => {
	throw new Fehler(text);
};
const liste = (w: unknown, wo: string, was: string, max: number): unknown[] => (Array.isArray(w) && w.length <= max ? w : falsch(`${wo}: „${was}“ ist eine Liste mit höchstens ${max} Einträgen.`));
function nur(w: unknown, wo: string, felder: string[]): Roh {
	if (!ist_objekt(w)) return falsch(`${wo}: Hier gehört ein Objekt hin.`);
	const fremd = Object.keys(w).filter((k) => !felder.includes(k));
	return fremd.length ? falsch(`${wo}: ${fremd.join(', ')} kennt Hus nicht.`) : w;
}
const lampe = (w: unknown, wo: string): string => (typeof w === 'string' && ENTITY.test(w) ? w : falsch(`${wo}: „${String(w).slice(0, 80)}“ ist keine Lampe aus Home Assistant.`));

/** Eine Lampe allein, oder mehrere mit einem Namen. */
function regler(w: unknown, wo: string): ReglerPlan {
	if (typeof w === 'string') return { lampen: [lampe(w, wo)] };
	const o = nur(w, wo, ['name', 'lampen', 'schalter']);
	const lampen = liste(o.lampen, wo, 'lampen', HOECHSTENS.lampen).map((x) => lampe(x, wo));
	if (!lampen.length) falsch(`${wo}: Ein Regler braucht mindestens eine Lampe.`);
	if (o.name !== undefined && !ist_wort(o.name, LANG.regler)) falsch(`${wo}: „name“ hat höchstens ${LANG.regler} Zeichen.`);
	if (o.name === undefined && lampen.length > 1) falsch(`${wo}: Ein Regler für mehrere Lampen braucht einen Namen.`);
	if (o.schalter !== undefined && o.schalter !== true) falsch(`${wo}: „schalter“ ist true oder fehlt.`);
	return { ...(o.name ? { name: o.name as string } : {}), lampen, ...(o.schalter ? { schalter: true as const } : {}) };
}

function ecke(w: unknown, wo: string): EckenPlan {
	const o = nur(w, wo, ['name', 'regler']);
	if (!ist_wort(o.name, LANG.ecke)) return falsch(`${wo}: Eine Ecke braucht einen Namen mit höchstens ${LANG.ecke} Zeichen.`);
	const l = liste(o.regler, `${wo}, ${o.name}`, 'regler', HOECHSTENS.regler).map((x) => regler(x, `${wo}, ${o.name}`));
	return l.length ? { name: o.name, regler: l } : falsch(`${wo}, ${o.name}: Eine Ecke braucht mindestens einen Regler.`);
}

const doppelt = (l: string[]) => l.find((x, i) => l.indexOf(x) !== i);

function raum(id: string, w: unknown): RaumlichtPlan {
	const wo = `Licht, ${id.slice(0, 80)}`;
	const o = nur(w, wo, ['ecken', 'regler', 'ohne', 'nebenan']);
	const ecken = o.ecken === undefined ? [] : liste(o.ecken, wo, 'ecken', HOECHSTENS.ecken).map((x) => ecke(x, wo));
	const einzeln = o.regler === undefined ? [] : liste(o.regler, wo, 'regler', HOECHSTENS.regler).map((x) => regler(x, wo));
	const ohne = o.ohne === undefined ? [] : liste(o.ohne, wo, 'ohne', HOECHSTENS.lampen).map((x) => lampe(x, wo));
	const nebenan = (o.nebenan === undefined ? [] : liste(o.nebenan, wo, 'nebenan', HOECHSTENS.nebenan)).map((x) => {
		const n = typeof x === 'string' ? { raum: x } : nur(x, wo, ['raum', 'name']);
		if (!ist_wort(n.raum, 80)) return falsch(`${wo}: „nebenan“ nennt Bereiche aus Home Assistant.`);
		if (n.raum === id) falsch(`${wo}: „nebenan“ ist ein anderer Raum.`);
		if ('name' in n && n.name !== undefined && !ist_wort(n.name, LANG.nebenan)) falsch(`${wo}: In „nebenan“ hat „name“ höchstens ${LANG.nebenan} Zeichen.`);
		return { raum: n.raum, ...('name' in n && n.name ? { name: n.name as string } : {}) };
	});
	const alle = [...ecken.flatMap((e) => e.regler), ...einzeln];
	const zweimal = doppelt([...alle.flatMap((r) => r.lampen), ...ohne]) ?? doppelt(nebenan.map((n) => n.raum));
	if (zweimal) falsch(`${wo}: ${zweimal} steht zweimal da.`);
	const name = doppelt(ecken.map((e) => e.name)) ?? doppelt(alle.flatMap((r) => r.name ?? []));
	if (name) falsch(`${wo}: „${name}“ heißt zweimal gleich.`);
	return { ...(ecken.length ? { ecken } : {}), ...(einzeln.length ? { regler: einzeln } : {}), ...(ohne.length ? { ohne } : {}), ...(nebenan.length ? { nebenan } : {}) };
}

/** Aus einer Datei: Stimmt etwas nicht, gilt nichts davon, und der Satz sagt, was. */
export function lichtplan_lesen(w: unknown): { plan: Lichtplan } | { fehler: string } {
	try {
		if (!ist_objekt(w)) return falsch('Licht: Hier gehört ein Objekt hin, mit einem Eintrag je Raum.');
		if (Object.keys(w).length > HOECHSTENS.raeume) falsch(`Licht: Es gehen höchstens ${HOECHSTENS.raeume} Räume.`);
		const fremd = Object.keys(w).find((id): boolean => !ist_wort(id, 80) || !taugt_als_kennung(id));
		if (fremd !== undefined) falsch(`Licht: „${fremd.slice(0, 80)}“ ist kein Bereich aus Home Assistant.`);
		return { plan: Object.fromEntries(Object.entries(w).map(([id, x]) => [id, raum(id, x)])) };
	} catch (e) {
		if (e instanceof Fehler) return { fehler: e.message };
		throw e;
	}
}
/** Aus der Datenbank: Passt ein Raum nicht, fehlt nur er, und dort hat wieder jede Lampe ihren Regler. */
export function lichtplan_lesbar(w: unknown): Lichtplan | undefined {
	if (!ist_objekt(w)) return undefined;
	return Object.fromEntries(
		Object.entries(w).flatMap(([id, x]) => {
			const eins = lichtplan_lesen({ [id]: x });
			if ('plan' in eins) return Object.entries(eins.plan);
			console.warn(`Hus: ${eins.fehler}`);
			return [];
		})
	);
}
