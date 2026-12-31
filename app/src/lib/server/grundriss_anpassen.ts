/**
 * Was jemand in der App am Grundriss ändert (routes/einstellungen/grundriss): wo die Zimmer einer
 * Etage liegen, was für eins es ist und auf welcher Etage es liegt. Gesichert wird in derselben
 * Einstellung, die auch die Einrichtungsdatei füllt, also steht es auch in der gesicherten Datei.
 * Was dabei herauskommt, rechnet lib/umraeumen.ts, auf der Seite genauso.
 */
import { genannt, plan_schluessel, type Grundriss } from '#lib/grundriss';
import { ARTEN, type Zimmerart } from '#lib/moebel';
import { gezeichnet, LEERER_PLATZ } from '#lib/planer';
import { eingesetzt, plan_von, SCHNELLER, umgezogen, type Plan } from '#lib/umraeumen';
import { nacheinander } from './anpassen';
import { db } from './db';
import { raum } from './db/schema';
import { einstellung_setzen } from './einstellung';
import { EingabeFehler } from './fehler';
import { grundriss_fehler } from './grundriss_pruefen';
import { alle_bereiche, alle_etagen, haus, neu_bauen, probeplan } from './haus';

const leer = (g: Grundriss) => Object.values(g).every((w) => w === undefined || (typeof w === 'object' && !Object.keys(w).length));
/** Reihenfolge der Schlüssel egal. */
const text = (w: unknown): string => (w && typeof w === 'object' && !Array.isArray(w) ? `{${Object.entries(w).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${k}:${text(x)}`).join()}}` : Array.isArray(w) ? `[${w.map(text).join()}]` : JSON.stringify(w) ?? 'null');

/** In der App heißen Räume und Etagen, wie sie dort stehen, nicht wie in der Datei. */
function beim_namen(fehler: string, g: Grundriss): string {
	const namen = new Map([...alle_etagen(), ...Object.values(g.etagen ?? {}).flatMap(genannt).map((id) => ({ id, name: LEERER_PLATZ })), ...alle_bereiche()].map((x) => [x.id, x.name]));
	return fehler.replace(/^Grundriss, ([^:„]+?)(?=[:,])/, (ganz, id) => (namen.has(id) ? `Grundriss, ${namen.get(id)}` : ganz)).replace(/„([^“]+)“/g, (ganz, id) => (namen.has(id) ? `„${namen.get(id)}“` : ganz));
}
function pruefen(g: Grundriss) {
	const fehler = grundriss_fehler(g);
	if (fehler) throw new EingabeFehler(beim_namen(fehler, g));
}
/** `dazu`: was im selben Zug in die Datenbank gehört. */
async function sichern(neu: Grundriss, dazu = async () => {}) {
	const g = { ...neu };
	for (const k of ['etagen', 'arten'] as const) if (g[k] && !Object.keys(g[k]).length) delete g[k];
	pruefen(g);
	await neu_bauen(async () => {
		await dazu();
		await einstellung_setzen('grundriss', leer(g) ? null : JSON.stringify(g));
	});
}

type Haushalt = Parameters<typeof plan_von>[0];
/** Steht einer dieser Räume in einem Plan, den jemand in der Datei gezeichnet hat? Einer für eine Etage, die es nicht mehr gibt, zählt nicht. */
const in_der_datei = (h: Haushalt, ids: string[]) => [...new Set([...plan_schluessel(h).values(), 'draussen'])].some((k) => gezeichnet(h.grundriss, k) && genannt(h.grundriss!.etagen![k]).some((id) => ids.includes(id)));
const NUR_DORT = 'Dieser Raum steht im Grundriss aus der Einrichtungsdatei. Ändern lässt er sich nur dort.';
/** Das Haus mit diesem Plan. `davor` ist, was die Seite für gesichert hält: Hat inzwischen jemand anders etwas verschoben, soll das nicht still verschwinden. */
function etage_einsetzen(h: Haushalt, etage: string, neu: Plan | null, davor: unknown, zurueck: boolean): Haushalt {
	if (!h.etagen.some((e) => e.id === etage && e.art !== 'draussen')) throw new EingabeFehler('Diese Etage gibt es in Home Assistant nicht mehr.', 404);
	if (gezeichnet(h.grundriss, plan_schluessel(h).get(etage) ?? null)) throw new EingabeFehler('Diese Etage steht in der Einrichtungsdatei. Ändern lässt sie sich nur dort.');
	const jetzt = plan_von(haus(), etage);
	if (text(jetzt) !== text(davor ?? null) && text(jetzt) !== text(neu)) throw new EingabeFehler(SCHNELLER, 409);
	if (!neu) return eingesetzt(h, etage, null);
	// Ein leerer Platz im Plan darf bleiben, und wer etwas zurücknimmt, bekommt auch ihn zurück.
	const da = new Set([...h.raeume, ...alle_bereiche()].map((r) => r.id).concat(jetzt ? genannt(jetzt) : []));
	const ids = genannt(neu);
	if (!zurueck && ids.some((id) => !da.has(id))) throw new EingabeFehler('Einen dieser Räume gibt es auf dieser Etage nicht mehr.', 409);
	pruefen({ ...h.grundriss, etagen: { [etage]: neu } });
	if (in_der_datei(h, ids.filter((id) => !h.raeume.some((r) => r.id === id && r.etage !== etage)))) throw new EingabeFehler(NUR_DORT);
	return eingesetzt(h, etage, neu, zurueck);
}

/** Eine Etage sichern. `null`: Hus rät sie wieder selbst. `zurueck`: Das war schon einmal gesichert. Gibt zurück, was jetzt gilt. */
export const etage_setzen = (etage: string, neu: Plan | null, davor: unknown, zurueck = false) =>
	nacheinander(async () => {
		await sichern(etage_einsetzen(haus(), etage, neu, davor, zurueck).grundriss ?? {});
		return plan_von(haus(), etage);
	});

/** Was für ein Zimmer das ist, wenn sein Name es nicht verrät. `null`: Es gilt wieder der Name. */
export const zimmerart_setzen = (id: string, art: string | null) =>
	nacheinander(async () => {
		if (!haus().raeume.some((r) => r.id === id)) throw new EingabeFehler('Diesen Raum gibt es in Home Assistant nicht mehr.', 404);
		if (art !== null && !(ARTEN as readonly string[]).includes(art)) throw new EingabeFehler('Diese Art Zimmer kennt Hus nicht.');
		const g = haus().grundriss ?? {};
		const arten = { ...g.arten };
		if (art === null) delete arten[id];
		else arten[id] = art as Zimmerart;
		await sichern({ ...g, arten });
	});

/** Wo ein Raum läge, wenn hier niemand etwas anderes gesagt hätte. */
const laut_ha = (id: string) => probeplan({ geraete: new Map(), raeume: new Map([[id, { id, sichtbar: true, name: null, etage: null, rang: null, gross: null, temperatur: null, feuchte: null }]]) })?.raeume.find((r) => r.id === id)?.etage;

type Plaene = Record<string, Plan | null>;
/**
 * Auf welcher Etage ein Raum liegt. `null`: wie in Home Assistant, und so sichert Hus es auch, wenn jemand genau die wählt. `plaene`: Wer das zurücknimmt, bekommt im selben Zug
 * die Pläne von vorher wieder. Gibt zurück, was jetzt auf der alten und der neuen gilt.
 */
export const raum_auf_etage = (id: string, etage: string | null, plaene: Plaene = {}, davor: Record<string, unknown> = {}) =>
	nacheinander(async () => {
		const h = haus();
		const da = h.raeume.find((r) => r.id === id);
		if (!da) throw new EingabeFehler('Diesen Raum gibt es in Home Assistant nicht mehr.', 404);
		const alle = alle_etagen();
		if (etage !== null && !alle.some((e) => e.id === etage)) throw new EingabeFehler('Diese Etage gibt es in Home Assistant nicht mehr.', 404);
		const von_selbst = laut_ha(id);
		const wohin = etage ?? von_selbst ?? da.etage;
		if (in_der_datei(h, [id])) throw new EingabeFehler(NUR_DORT);
		let neu: Haushalt = umgezogen(h, id, wohin, alle);
		for (const [e, p] of Object.entries(plaene)) neu = etage_einsetzen(neu, e, p, davor[e], true);
		const gesagt = etage === von_selbst ? null : etage;
		await sichern(neu.grundriss ?? {}, async () => void (await db.insert(raum).values({ id, etage: gesagt }).onConflictDoUpdate({ target: raum.id, set: { etage: gesagt } })));
		return Object.fromEntries([...new Set([da.etage, wohin, ...Object.keys(plaene)])].map((e) => [e, plan_von(haus(), e)]));
	});

/** Für die Seite eines Raums: welche Etage jemand gewählt hat (leer: keine), was Hus sonst nimmt, und welche es gibt. `null`: Er ist nicht zu sehen, oder die Datei hat ihn gezeichnet. */
export function etage_wahl(id: string): { gewaehlt: string; von_selbst: string; alle: { id: string; name: string }[] } | null {
	const h = haus();
	const da = h.raeume.find((r) => r.id === id);
	if (!da || in_der_datei(h, [id])) return null;
	const [alle, von_selbst] = [alle_etagen().map(({ id, name }) => ({ id, name })), laut_ha(id)];
	return { gewaehlt: da.etage === von_selbst ? '' : da.etage, von_selbst: alle.find((e) => e.id === von_selbst)?.name ?? '', alle };
}
