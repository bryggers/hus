/**
 * Geräte, die es in Home Assistant gibt und die Hus nicht zeigt, etwa Lautsprecher und Bewegungsmelder. Wer in den Einstellungen
 * danach sucht, erfährt so, woran es liegt: Meist hat Hus für die Art nichts, manchmal fehlt dort oder hier nur ein Handgriff. Rein und getestet.
 */
import type { OhneArt } from '#lib/einstellungen';
import type { Quelle } from '#lib/maschinenquelle';
import type { HaZustand, Kandidat, Register } from './modell';

/** Unter welchem Wort man so etwas sucht. Vorn steht, was die Entity ist, dahinter ihre Klasse. */
const WORTE: [passt: RegExp, worte: string][] = [
	[/^media_player/, 'Lautsprecher Musik Radio'],
	[/^binary_sensor (motion|occupancy|presence|moving)$/, 'Bewegungsmelder Präsenzmelder'],
	[/^event/, 'Taster Fernbedienung'],
	[/^siren/, 'Sirene'],
	[/^water_heater/, 'Warmwasser Boiler'],
	[/^weather/, 'Wetter'],
	[/^sensor (temperature|humidity)$/, 'Thermometer Temperatur Feuchte'],
	[/^sensor (carbon_dioxide|aqi|pm\d+|volatile\w*)$/, 'Luftqualität'],
	[/^sensor (power|energy)$/, 'Strom Zähler Leistung'],
	[/^device_tracker/, 'Handy']
];
/** Steht in Home Assistant für sich, ohne Gerät dahinter, und ist trotzdem eins. */
const WIE_EIN_GERAET = /^(media_player|siren|water_heater)\./;
/** Was Hus zeigen könnte. Ist es dort deaktiviert, meldet es nichts, und mehr als seine Kennung weiß niemand. */
const ZEIGT = /^(light|cover|lock|climate|vacuum|valve|lawn_mower|alarm_control_panel|camera|switch|fan|humidifier)\./;

/** `maschinen`: was sich unter „Maschine hinzufügen“ eintragen lässt. `genutzt`: Hus hört schon darauf. */
export function ohne_art(r: Register, zustaende: ReadonlyMap<string, HaZustand>, kandidaten: Kandidat[], maschinen: Quelle[], genutzt: (id: string) => boolean): OhneArt[] {
	/** Ein Kontakt ohne Klasse ist nur zur Wahl, falls er doch an einer Tür hängt. */
	const arten = new Map(kandidaten.filter((k) => k.sichtbar || k.ohne_klasse !== true).map((k) => [k.id, k.art]));
	const eintrag = new Map(r.entities.map((e) => [e.entity_id, e]));
	const klasse = (id: string) => `${id.split('.')[0]} ${zustaende.get(id)?.attributes.device_class ?? ''}`.trim();
	const worte = (ids: string[], dazu: (string | null | undefined)[]) => [...new Set([...dazu, ...ids.flatMap((id) => WORTE.find(([m]) => m.test(klasse(id)))?.[1] ?? [])])].filter(Boolean).join(' ');
	const vom_raum = (id: string) => /^sensor (temperature|humidity)$/.test(klasse(id));
	const zum_eintragen = new Set(maschinen.flatMap((q) => (q.passt ? (eintrag.get(q.id)?.device_id ?? []) : [])));
	/** `alle`: was am Gerät etwas meldet, `ids` ohne das, was dort zur Diagnose oder zum Einstellen zählt: Darauf kommt es nicht an. */
	function warum(geraet: string, alle: string[], ids: string[]): OhneArt['weil'] {
		if (zum_eintragen.has(geraet)) return 'maschine';
		const da = alle.filter(genutzt);
		// Der Stromzähler steht unter „Energie“, die Klingel an der Wand. Ein Bewegungsmelder sagt dem Raum nur, wie warm es ist.
		if (da.length) return da.every(vom_raum) ? 'misst' : 'genutzt';
		if (ids.length && ids.every(vom_raum)) return 'misst';
		return ids.every((id) => /^(binary_)?sensor\./.test(id)) && ids.some((id) => /^sensor (power|energy)$/.test(klasse(id))) ? 'strom' : undefined;
	}
	const an = Map.groupBy(r.entities.filter((e) => e.device_id), (e) => e.device_id!);
	const l = r.geraete.flatMap((g): OhneArt[] => {
		const name = g.name_by_user ?? g.name;
		const daran = an.get(g.id) ?? [];
		const aus = daran.some((e) => e.disabled_by && !e.entity_category && ZEIGT.test(e.entity_id));
		if (!name || g.entry_type === 'service' || (g.disabled_by && !aus)) return [];
		const alle = daran.filter((e) => !e.disabled_by && zustaende.has(e.entity_id));
		const ids = alle.filter((e) => !e.entity_category).map((e) => e.entity_id);
		const spieler = ids.some((id) => id.startsWith('media_player.') && !arten.has(id));
		if (ids.some((id) => arten.has(id) && (arten.get(id) !== 'schalter' || !spieler))) return [];
		const weil = aus ? 'aus' : warum(g.id, alle.map((e) => e.entity_id), ids);
		return [{ name, worte: worte(ids, [g.manufacturer, g.model, spieler ? alle[0].platform : null]), raum: g.area_id ?? daran.find((e) => e.area_id)?.area_id ?? null, ...(weil ? { weil } : {}) }];
	});
	const einzeln = r.entities.filter((e) => !e.device_id && !e.disabled_by && !e.hidden_by).map((e) => e.entity_id);
	for (const id of [...einzeln, ...[...zustaende.keys()].filter((x) => !eintrag.has(x))]) if (WIE_EIN_GERAET.test(id) && zustaende.has(id) && !arten.has(id)) l.push({ name: String(zustaende.get(id)!.attributes.friendly_name ?? id), worte: worte([id], []), raum: eintrag.get(id)?.area_id ?? null });
	return l;
}
