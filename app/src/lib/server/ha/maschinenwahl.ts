/** Nur für die Einrichtung geeignete Quellen. Zustände und weitere Attribute bleiben im Haus. */
import { quellen_suchen } from '#lib/maschinenquelle';
import type { Auswahl } from '#lib/maschinen';
import type { GeraetAbweichung } from '../db/schema';
import { ENTITY, type HaZustand, type Kandidat, type Register } from './modell';

export function maschinenwahl(r: Register | null, jetzt: ReadonlyMap<string, Pick<HaZustand, 'state' | 'attributes'>>, kandidaten: Kandidat[], geraete: GeraetAbweichung[], zaehler: Set<string>) {
	const w: Auswahl = { status: [], schalter: [], binaer: [], leistung: [], zeit: [], text: [], ladung: [], rest: [], saison: [], stoerung: [] };
	if (!r) return w;
	const eintrag = new Map(r.entities.map((e) => [e.entity_id, e]));
	const geraet = new Map(r.geraete.map((g) => [g.id, g]));
	const kandidat = new Map(kandidaten.map((k) => [k.id, k]));
	const gespeichert = new Map(geraete.map((g) => [g.id, g]));
	const maschinen = geraete.filter((g) => g.art === 'maschine' || g.symbol === 'kaffee' || g.symbol === 'pumpe' || g.angaben?.laeuft || g.angaben?.programm);
	const belegt = new Map<string, string>();
	for (const g of maschinen) {
		const a = g.angaben;
		for (const x of [g.id, a?.laeuft, a?.leistung, a?.fertig_um, a?.stoerung, a?.programm, a?.wartet, a?.ladung, a?.rest, a?.aus_um]) {
			if (x) belegt.set(x, g.id);
		}
	}
	const quellen = new Map(quellen_suchen(jetzt, r.entities, r.geraete, zaehler, true).map((q) => [q.id, q]));
	for (const [id, { state, attributes: a }] of jetzt) {
		if (!ENTITY.test(id) || !/^(binary_sensor|sensor|switch|input_boolean)\./.test(id)) continue;
		const e = eintrag.get(id);
		const g = geraet.get(e?.device_id ?? '');
		if (e?.platform === 'hus' || e?.hidden_by || e?.disabled_by || g?.disabled_by) continue;
		const k = kandidat.get(id);
		const alt = gespeichert.get(id);
		const q = quellen.get(id);
		const name = typeof a.friendly_name === 'string' && a.friendly_name ? a.friendly_name : id;
		const raum = e?.area_id ?? g?.area_id ?? null;
		const neben = { id, name, raum, fuer: belegt.get(id) };
		if (/^(switch|input_boolean)\./.test(id)) {
			w.saison.push({ id, name, raum });
			if (k?.art === 'schalter' && !alt?.angaben?.zweck) w.schalter.push({ ...neben, name: k.name, raum: k.raum });
			continue;
		}
		// Ein Kontakt ohne Klasse kann auch die Meldung „läuft“ sein. Einen Türkontakt oder Melder darf keine Maschine verdrängen.
		if (k && k.art !== 'maschine' && !(k.ohne_klasse === true && !k.sichtbar)) continue;
		if (alt && alt.art !== 'maschine') continue;
		const klasse = a.device_class;
		const einheit = a.unit_of_measurement;
		if (id.startsWith('binary_sensor.')) {
			if (!klasse || ['running', 'power', 'plug', 'battery', 'heat'].includes(String(klasse))) w.binaer.push(neben);
			if (!klasse || klasse === 'problem') w.stoerung.push(neben);
			w.saison.push(neben);
		} else if (klasse === 'timestamp') w.zeit.push(neben);
		else if (einheit === '%') w.ladung.push(neben);
		else if (einheit === 'min') w.rest.push(neben);
		else if (!einheit && (!klasse || klasse === 'enum') && Number.isNaN(Number(state))) w.text.push(neben);
		if (!q) {
			// Manche nennt nur im Betrieb ein Wort, an dem Hus sie erkennt. In Ruhe ist sie weiterhin da.
			if (alt?.art === 'maschine' && alt.angaben?.leistung !== id && !einheit && (!klasse || klasse === 'enum')) {
				w.status.push({ ...neben, passt: null, wie: 'selbst' });
			}
			continue;
		}
		// Mehrere Zustandsmeldungen am selben Gerät sind keine zweite Maschine. Auf einer Steckdosenleiste können aber zwei hängen.
		const bestehend = e?.device_id && maschinen.find((m) => eintrag.get(m.id)?.device_id === e.device_id && (q.wie === 'selbst' || q.passt === m.symbol));
		const quelle = { ...q, fuer: neben.fuer ?? (bestehend ? bestehend.id : undefined) };
		if (q.wie === 'strom') w.leistung.push(quelle);
		else w.status.push(quelle);
	}
	for (const liste of Object.values(w)) liste.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
	return w;
}
