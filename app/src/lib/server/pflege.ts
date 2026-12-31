/**
 * Pflege aus Pleje, gelesen über Home Assistant: Dessen Integration bringt die Aktionen mit (`pleje.get_tasks`), und Hus braucht dafür
 * weder Adresse noch Schlüssel. Gespeichert wird nur, welches Gerät dort dasselbe ist (`angaben.pflege`).
 *
 * Abhaken bewegt nichts im Haus und geht deshalb nicht durch schalten.ts. Eine Nummer aus der Anfrage reicht Hus trotzdem nie
 * ungeprüft weiter: Es gilt nur, was an diesem Gerät gerade dran ist.
 */
import { ARTEN } from '#lib/einstellungen';
import { dasselbe, kann_pflege, pleje_lesen, type Pflege, type PlejeGeraet } from '#lib/pflege';
import { geraet_anpassen } from './anpassen';
import type { Benutzer } from './db/schema';
import { EingabeFehler } from './fehler';
import { HaFehler } from './ha/leitung';
import type { Def } from './ha/modell';
import { alle_bereiche, gepflegte, gibt_integration, kandidaten, noetig } from './haus';
import { einzeilig, grund } from './log';
import { erlaubt } from './schalten';

/**
 * `geduld`: So lange wartet eine Seite auf Pleje. `frisch`: So lange gilt dieselbe Antwort für alle, die hinsehen. `stumm`: So lange
 * fragt Hus nach einem Fehler nicht wieder, sonst wartete jede Seite von vorn. `tun`: beim Abhaken, denn danach liest die Integration
 * erst das Material neu, und das kann auf Styr warten. `zurueck`: So lange gilt
 * „Rückgängig“, denn wer die App weglegt, findet es beim Wiederkommen noch vor. Millisekunden, kürzer nur in den Tests.
 */
export const FRIST = { geduld: 3000, frisch: 3000, stumm: 20_000, tun: 20_000, zurueck: 600_000 };

async function rufen(aktion: string, ms: number, daten: Record<string, unknown> = {}): Promise<unknown> {
	return (await noetig().rufen<{ response?: unknown } | null>('pleje', aktion, daten, undefined, true, ms))?.response;
}

/** `ganz`: auch mit dem Material. Ohne fehlen die Geräte, an denen nur welches hängt, und niemand darf daraus schließen, dass es sie nicht gibt. */
type Antwort = { geraete: PlejeGeraet[]; ganz: boolean };
let letzte: { bis: number; wert: Promise<Antwort> } | null = null;
/** Bis dahin fragt Hus nur nach den Aufgaben. Pleje wartet beim Material auf Styr, und hängt das, hinge sonst jede Seite mit. */
let ohne_material_bis = 0;
/** Nur für die Tests: als hätte Hus noch nie gefragt. */
export const pflege_vergessen = () => void ([letzte, ohne_material_bis] = [null, 0]);
/** Alles, was in Pleje an Geräten hängt. `frisch`: noch einmal fragen, auch wenn die letzte Antwort noch gälte. */
function in_pleje(frisch = false): Promise<Antwort> {
	if (letzte && !frisch && Date.now() < letzte.bis) return letzte.wert;
	const material = async () => {
		if (Date.now() < ohne_material_bis) return null;
		return rufen('get_material', FRIST.geduld).catch((e) => {
			ohne_material_bis = Date.now() + FRIST.stumm;
			console.warn('Hus: Das Material aus Pleje lässt sich nicht lesen:', einzeilig(grund(e)));
			return null;
		});
	};
	const fragen = async () => {
		const [aufgaben, m] = await Promise.all([rufen('get_tasks', FRIST.geduld), material()]);
		return { geraete: pleje_lesen(aufgaben, m), ganz: m !== null };
	};
	// Solange sie unterwegs ist, teilen sich alle dieselbe. Ihre Frist beginnt erst mit der Antwort.
	const diese = (letzte = { bis: Infinity, wert: fragen() });
	diese.wert.then(
		() => (diese.bis = Date.now() + FRIST.frisch),
		(e) => {
			diese.bis = Date.now() + FRIST.stumm;
			console.warn('Hus: Die Pflege aus Pleje lässt sich nicht lesen:', einzeilig(grund(e)));
		}
	);
	return diese.wert;
}

/** Wie das Gerät in Hus und in Home Assistant heißt, und mit seiner Art davor: „Mähroboter Rasmus“. */
const namen_von = (d: Def): string[] => [d.name, d.lang, `${ARTEN[d.art].eins} ${d.name}`, kandidaten().find((k) => k.id === d.id)?.ha_name ?? d.name];

/** Was zu diesem Gerät auf seiner Seite steht. `null`: nichts, etwa weil es Pleje hier nicht gibt oder dort nichts so heißt. */
export async function pflege_zu(d: Def, frisch = false): Promise<Pflege | null> {
	if (!kann_pflege(d.art) || d.pflege === false || !gibt_integration('pleje')) return null;
	const l = await in_pleje(frisch).catch(() => null);
	const g = l?.geraete.find((x) => x.id === d.pflege);
	if (g) return { art: 'da', aufgaben: g.aufgaben, material: l!.ganz ? g.material : null };
	if (!l?.ganz) return d.pflege ? { art: 'stumm' } : null;
	// Löscht es jemand in Pleje, gibt es die Nummer nicht mehr. Dann fragt Hus wieder von vorn.
	const v = dasselbe(namen_von(d), alle_bereiche().find((b) => b.id === d.raum)?.name ?? null, l.geraete, gepflegte());
	return v && { art: 'frage', id: v.geraet.id, name: v.geraet.name, ...(v.mehrere && v.geraet.raum ? { raum: v.geraet.raum } : {}) };
}

/** Zur Auswahl im Blatt eines Geräts, geholt, wenn es jemand öffnet. `null`: Es gibt Pleje nicht, oder es antwortet gerade nicht. */
export async function pflege_auswahl(): Promise<{ geraete: { id: number; name: string }[]; ganz: boolean } | null> {
	if (!gibt_integration('pleje')) return null;
	const l = await in_pleje().catch(() => null);
	return l && { geraete: l.geraete.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })), ganz: l.ganz };
}

/** Die Nummer eines Geräts in Pleje, wie sie aus einem Formular kommt. */
export function nummer_in_pleje(w: string): number {
	const n = Number(w);
	if (!w || !Number.isSafeInteger(n) || n < 1) throw new EingabeFehler('Das versteht Hus nicht.');
	return n;
}
/** `false`: In Pleje gibt es dazu nichts, und Hus fragt nicht mehr. `null`: wieder offen. */
export async function pflege_zuordnen(id: string, pflege: number | false | null): Promise<void> {
	if (pflege) await gibt_es_dort(pflege);
	// An Türen ändert das nichts, also gibt es auch nichts zu bestätigen.
	await geraet_anpassen(id, { pflege }, async () => undefined);
}
export async function gibt_es_dort(pflege: number): Promise<void> {
	const l = await in_pleje(true).catch(() => null);
	if (l?.geraete.some((x) => x.id === pflege)) return;
	throw l?.ganz ? new EingabeFehler('Dieses Gerät gibt es in Pleje nicht mehr.', 404) : new EingabeFehler('Pleje antwortet gerade nicht. Bitte gleich noch einmal versuchen.', 503);
}

/* ---------- Abhaken ---------- */

/** Was sich zurücknehmen lässt: Der Browser bekommt nur unsere Nummer, nie die aus Pleje. Sonst ließe sich damit jeder alte Eintrag löschen. `lauf`: Es ist unterwegs oder schon geschehen. */
type Zettel = { eintrag: number; wer: string; bis: number; lauf?: Promise<{ nochmal?: string }> };
const zettel = new Map<number, Zettel>();
/** Nicht ab eins: Nach einem Neustart meinte eine alte Nummer sonst etwas anderes. */
let zettel_nr = Date.now();

/** `null`: Pleje selbst hat abgelehnt, die Aufgabe oder den Eintrag gibt es dort so nicht mehr. */
async function tun(aktion: string, daten: Record<string, unknown>): Promise<Record<string, unknown> | null> {
	erlaubt();
	try {
		return ((await rufen(aktion, FRIST.tun, daten)) ?? {}) as Record<string, unknown>;
	} catch (e) {
		console.warn(`Hus: pleje.${aktion}:`, einzeilig(grund(e)));
		// Ist die Integration nicht geladen, ist es dieselbe Art Fehler, nur ohne diesen Anlass.
		if (e instanceof HaFehler && e.code === 'service_validation_error' && e.anlass === 'api_error') return null;
		if (e instanceof HaFehler && (e.anlass === 'insufficient_scope' || e.anlass === 'invalid_auth')) throw new EingabeFehler('Home Assistant darf in Pleje nichts eintragen. Es braucht dort einen Schlüssel, der alles darf.', 403);
		// Auch wenn die Integration einen Fehler meldet, kann Pleje es schon eingetragen haben: Dann riss nur die Antwort ab.
		if (e instanceof HaFehler && e.ungewiss) throw new EingabeFehler('Pleje hat das nicht bestätigt. Sieh nach, ob es angekommen ist.', 502);
		throw new EingabeFehler('Pleje ist über Home Assistant gerade nicht zu erreichen. Es ist nichts geschehen.', 503);
	} finally {
		// Danach stimmt nichts mehr, was vorher gelesen wurde.
		letzte = null;
	}
}

export async function pflege_erledigt(d: Def, aufgabe: number, b: Benutzer): Promise<{ text: string; nr: number | null }> {
	erlaubt();
	const p = await pflege_zu(d, true);
	if (p?.art === 'stumm') throw new EingabeFehler('Pleje antwortet gerade nicht. Es ist nichts eingetragen.', 503);
	const a = p?.art === 'da' ? p.aufgaben.find((x) => x.id === aufgabe) : undefined;
	if (!a) throw new EingabeFehler('Diese Aufgabe gibt es in Pleje nicht mehr.', 404);
	// Jemand war schneller, hat es verschoben, oder ein Zähler sagt gerade nichts. Was davon, weiß Hus nicht.
	const r = a.dran ? await tun('complete_task', { task_id: a.id }) : null;
	if (!r) throw new EingabeFehler(`„${a.titel}“ ist nicht mehr dran. Vielleicht hat es schon jemand erledigt.`, 409);
	const [eintrag, material] = [r.erledigt_id, r.material];
	const jetzt = Date.now();
	for (const [nr, z] of zettel) if (z.bis < jetzt) zettel.delete(nr);
	// Haken zwei fast zugleich ab, gibt Pleje beiden denselben Eintrag. Zurücknehmen kann ihn nur, wer zuerst da war: Sonst verschwände der Haken des anderen mit.
	const nr = typeof eintrag === 'number' && ![...zettel.values()].some((z) => z.eintrag === eintrag) ? ++zettel_nr : null;
	if (nr) zettel.set(nr, { eintrag: eintrag as number, wer: b.id, bis: jetzt + FRIST.zurueck });
	return { text: `„${a.titel}“ erledigt.${typeof material === 'string' && material ? ` ${material}` : ''}`, nr };
}

/** Nur für den, der abgehakt hat. Kommt der Tipp zweimal an, etwa weil die erste Antwort unterwegs verloren ging, gilt er einmal. `nochmal`: Es ging nicht durch, ein zweiter Versuch darf es. */
export async function pflege_zurueck(nr: number, b: Benutzer): Promise<{ nochmal?: string }> {
	const z = zettel.get(nr);
	if (!z || z.wer !== b.id || z.bis < Date.now()) throw new EingabeFehler('Das lässt sich hier nicht mehr zurücknehmen. In Pleje geht es noch.', 404);
	return (z.lauf ??= zuruecknehmen(z));
}
async function zuruecknehmen(z: Zettel): Promise<{ nochmal?: string }> {
	try {
		// Lehnt Pleje ab, war der Eintrag schon weg: Ein Versuch davor kam doch an, oder jemand hat ihn in Pleje gelöscht.
		await tun('undo_completion', { completion_id: z.eintrag });
		return {};
	} catch (e) {
		z.lauf = undefined;
		if (!(e instanceof EingabeFehler) || e.status < 500) throw e;
		return { nochmal: e.message };
	}
}
