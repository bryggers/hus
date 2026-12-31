/**
 * Was Hus selbst am Namen oder am Raum als Tor, Fenster, Markise oder Türöffner erkannt hat (ha/modell.ts › Erkanntes), über Neustarts
 * hinweg. Heißt es in Home Assistant danach anders, bleibt es trotzdem dabei, bis hier jemand etwas anderes einstellt: Sonst nähme ein neuer
 * Name den Schutz still mit weg. Fenster und Markisen auch, wenn dort nur die Klasse fehlt, die es sagte. Dazu jedes Skript, das einmal an
 * so etwas kam (ablaufschutz.ts). Es steht bei den Einstellungen, und ändert sich eine Kennung, zieht es mit um (umbenannt.ts).
 */
import { einstellung_lesen, einstellung_setzen } from './einstellung';
import type { Erkanntes } from './ha/modell';
import { grund } from './log';
import { verlegen, type Umzug } from './umbenannt';

let gemerkt: Erkanntes = new Map();
export const erkanntes = (): Erkanntes => gemerkt;

const WERT = /^(?:tor|fenster|markise|schalter|skript):[\w-]*$/;
function lesbar(roh: string | null): [string, string][] {
	try {
		const w: unknown = JSON.parse(roh ?? '{}');
		return w && typeof w === 'object' ? Object.entries(w).filter((x): x is [string, string] => typeof x[1] === 'string' && WERT.test(x[1])) : [];
	} catch {
		return [];
	}
}

/** Vor dem Bauplan. Ließ sich beim letzten Mal etwas nicht speichern, gilt es trotzdem. */
export async function erkanntes_lesen(umzug: Umzug): Promise<void> {
	const l = new Map(gemerkt);
	verlegen(l, umzug);
	gemerkt = new Map([...lesbar(await einstellung_lesen('erkannt')), ...l]);
}

/** Danach. Geschrieben wird nur, was sich geändert hat. */
export async function erkanntes_merken(neu: Erkanntes): Promise<void> {
	gemerkt = neu;
	const wert = neu.size ? JSON.stringify(Object.fromEntries([...neu].sort(([a], [b]) => (a < b ? -1 : 1)))) : null;
	try {
		if (wert !== (await einstellung_lesen('erkannt'))) await einstellung_setzen('erkannt', wert);
	} catch (e) {
		console.warn('Hus: Was hier ein Tor oder Türöffner ist, ließ sich nicht merken:', grund(e));
	}
}

/** Nur im selben Zug wie ein Umbau: Der schreibt sonst zurück, was davor galt. */
export const skript_merken = (id: string): Promise<void> => erkanntes_merken(new Map([...gemerkt, [id, 'skript:']]));
