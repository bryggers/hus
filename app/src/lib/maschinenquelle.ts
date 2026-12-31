/**
 * Woran sich Waschmaschine, Trockner und Spülmaschine erkennen lassen: an einer Steckdose, die misst, oder an dem, was die Maschine selbst meldet.
 * Hier entsteht die Auswahl für „Maschine hinzufügen“ (routes/einstellungen/maschinen). Rein und getestet.
 */
import type { Sorte } from './durchgang';
import { in_watt } from './einheit';
import { lage } from './selbst';

export const SORTEN: { sorte: Sorte; name: string; klingt: RegExp }[] = [
	// „Waschkeller“ und „Laundry Room“ sagen nur, wo etwas steht. „Laundry“ allein ist die Steckdose der Waschmaschine.
	{ sorte: 'waschmaschine', name: 'Waschmaschine', klingt: /wasch(?!becken|raum|keller|k(ü|ue)che|beton|tisch|platz|haus|salon|anlage|stra(ß|ss)e|b(ä|ae)r)|\bwama\b|\bwasher\b|washing|^laundry( (plug|socket|outlet|machine))?$/i },
	{ sorte: 'trockner', name: 'Trockner', klingt: /(?<!haar|h(ä|ae|a)nde?|tuch|wasch)trockner|(?<!(hair|hand|washer)[ -]?)\bdryer\b|tumble/i },
	{ sorte: 'spuelmaschine', name: 'Spülmaschine', klingt: /sp(ü|ue)lm|geschirrsp|dish ?wash/i }
];
/** Die Waschmaschine zuletzt: „Dish Washer“ und „Washer room dryer“ sind keine. Ein Waschtrockner schon, gewaschen wird zuerst. */
const DER_REIHE_NACH: readonly Sorte[] = ['spuelmaschine', 'trockner', 'waschmaschine'];
export const sorte_von = (name: string): Sorte | null => DER_REIHE_NACH.find((x) => SORTEN.find((s) => s.sorte === x)!.klingt.test(ohne_watt(name))) ?? null;

export type Quelle = {
	id: string;
	name: string;
	raum: string | null;
	/** `strom`: Watt an der Steckdose. `selbst`: Die Maschine sagt, was sie tut. */
	wie: 'strom' | 'selbst';
	/** Welche es dem Namen nach ist. */
	passt: Sorte | null;
	/** Wann sie fertig ist, wenn das Gerät es weiß. */
	fertig_um?: string;
};
type Zustand = { state: string; attributes: Record<string, unknown> };
type Eintrag = { entity_id: string; platform?: string; area_id?: string | null; device_id?: string | null; hidden_by?: string | null; disabled_by?: string | null };
type Geraet = { id: string; area_id?: string | null; name?: string | null; name_by_user?: string | null; model?: string | null };

const text = (w: unknown) => (typeof w === 'string' && w ? w : null);
const FERTIG_UM = /finish|end|fertig|ende|complet/i;
/** Dass er Watt misst, muss nicht dastehen. Am Telefon bleibt sonst von „Waschmaschine Leistung“ nur „Waschmaschine Leist…“. */
const ohne_watt = (name: string) => name.replace(/[\s:,–-]+((aktuelle |momentane |active |current )?(wirk)?leistung|(active |current )?power|stromverbrauch|verbrauch)$/i, '') || name;

/** `ohne`: was schon einer Maschine gehört oder das ganze Haus misst. */
export function quellen_suchen(zustaende: ReadonlyMap<string, Zustand>, entities: Eintrag[], geraete: Geraet[], ohne: ReadonlySet<string>, auch_unbenannte = false): Quelle[] {
	const eintrag = new Map(entities.map((e) => [e.entity_id, e]));
	const geraet = new Map(geraete.map((g) => [g.id, g]));
	const l: Quelle[] = [];
	for (const [id, z] of zustaende) {
		const e = eintrag.get(id);
		if (ohne.has(id) || e?.platform === 'hus' || e?.hidden_by || e?.disabled_by) continue;
		const g = geraet.get(e?.device_id ?? '');
		const name = text(z.attributes.friendly_name) ?? id;
		const passt = sorte_von(name) ?? sorte_von([g?.name_by_user, g?.name, g?.model].filter(Boolean).join(' '));
		const raum = e?.area_id ?? g?.area_id ?? null;
		if (id.startsWith('sensor.') && in_watt(z.attributes.unit_of_measurement) !== null) {
			l.push({ id, name: ohne_watt(name), raum, wie: 'strom', passt });
			continue;
		}
		// Was selbst meldet, erkennt Hus an seinen Wörtern. Für „Erste Schritte“ zählt nur, was nach einer der drei klingt.
		if (!passt && !auch_unbenannte) continue;
		const worte = z.attributes.options;
		const kennt = (w: unknown, ...l: ReturnType<typeof lage>[]) => l.includes(lage(id, String(w)));
		// Nicht jede Integration sagt, welche Wörter es gibt. Dann muss sie gerade eins davon sagen.
		const klasse = z.attributes.device_class;
		const meldet = id.startsWith('binary_sensor.')
			? klasse === 'running' || (auch_unbenannte && (!klasse || klasse === 'heat'))
			: id.startsWith('sensor.') && !z.attributes.unit_of_measurement && (!klasse || klasse === 'enum') && (Array.isArray(worte)
				? worte.some((w) => kennt(w, 'laeuft')) && worte.some((w) => kennt(w, 'ruht', 'fertig'))
				: kennt(z.state, 'laeuft', 'fertig'));
		if (!meldet) continue;
		const ende = e?.device_id ? entities.find((x) => x.platform !== 'hus' && !x.hidden_by && !x.disabled_by && x.device_id === e.device_id && x.entity_id.startsWith('sensor.') && FERTIG_UM.test(x.entity_id) && zustaende.get(x.entity_id)?.attributes.device_class === 'timestamp') : undefined;
		l.push({ id, name, raum, wie: 'selbst', passt, ...(ende ? { fertig_um: ende.entity_id } : {}) });
	}
	return l.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
}

/** Was für diese Maschine infrage kommt: zuerst, was so heißt, am besten eine, die es selbst sagt, danach jede andere Steckdose, auch wenn sie nach einer anderen Maschine klingt. */
export function fuer_sorte(l: Quelle[], sorte: Sorte): { passend: Quelle[]; andere: Quelle[] } {
	const passend = l.filter((q) => q.passt === sorte).sort((a, b) => Number(a.wie === 'strom') - Number(b.wie === 'strom'));
	return { passend, andere: l.filter((q) => q.passt !== sorte && q.wie === 'strom') };
}
