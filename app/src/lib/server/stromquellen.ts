/**
 * Woher der Strom kommt, aus dem Energie-Dashboard von Home Assistant. Von allem kann es mehrere geben: zwei Tarife, zwei Dächer, zwei Speicher.
 * Rein und getestet (tests/stromquellen.test.ts).
 */
import { ENTITY, type Register } from './ha/modell';

/** Ein Verbraucher: seine Leistung und der Schalter, der ihn vom Strom nimmt, wenn es einen gibt. */
export type Verbraucher = { entity: string; name: string; schalter: string | null };
/** Zähler für die sieben Tage. */
export type Zaehler = Record<'bezug' | 'einspeisung' | 'sonne' | 'entladen' | 'geladen', string[]>;
export type Stromquellen = {
	/** Leistung. Netz: negativ heißt einspeisen. Speicher: positiv heißt, er gibt ab. */
	netz: string[];
	sonne: string[];
	speicher: string[];
	/** Misst jemand den ganzen Verbrauch selbst, gilt das statt der Rechnung. */
	haus: string | null;
	zaehler: Zaehler;
	verbraucher: Verbraucher[];
	/** Steht im Dashboard, aber in Home Assistant gibt es den Sensor nicht. */
	fehlt: string[];
};
export const OHNE_STROM: Stromquellen = { fehlt: [], netz: [], sonne: [], speicher: [], haus: null, zaehler: { bezug: [], einspeisung: [], sonne: [], entladen: [], geladen: [] }, verbraucher: [] };

/** `energy/get_prefs`, soweit Hus es braucht. */
export type Prefs = {
	energy_sources?: ({ type: string } & Record<string, unknown>)[];
	device_consumption?: { stat_rate?: string; name?: string }[];
};
/** Aus der Einrichtung, wenn es andere sein sollen als im Dashboard. */
export type Eigene = Partial<Record<'netz' | 'sonne' | 'speicher' | 'haus', string | string[]>>;

const worte = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
/**
 * Welcher von mehreren Schaltern an einem Gerät gehört zu diesem Sensor? Der, von dem alles, was ihn von den anderen unterscheidet, auch am Sensor
 * steht: „Dose 2“ zu „Dose 2 Leistung“. Passen zwei gleich gut oder keiner, ist es keiner: Lieber fehlt eine Null, als dass der Backofen verschwindet,
 * weil die Dose daneben aus ist.
 */
function passender(sensor: string, schalter: string[]): number {
	const [s, l] = [worte(sensor), schalter.map(worte)];
	const eigene = l.map((w) => [...w].filter((x) => !l.every((y) => y.has(x))));
	const treffer = eigene.flatMap((w, i) => (w.every((x) => s.has(x)) ? [{ i, n: w.length }] : [])).sort((a, b) => b.n - a.n);
	return treffer.length && treffer[0].n !== treffer[1]?.n ? treffer[0].i : -1;
}

export function quellen_aus(p: Prefs, eigene: Eigene, register: Pick<Register, 'entities'> | null, name: (id: string) => string, gibt_es: (id: string) => boolean = () => true): Stromquellen {
	// Bis 2026.2 stehen Bezug, Einspeisung und Leistung am Netz in drei Listen, seitdem hat jeder Zähler seine Zeile.
	const listen = (q: Record<string, unknown>) => [q.flow_from, q.flow_to, q.power].flatMap((l) => (Array.isArray(l) ? l.map((x) => ({ ...x, type: 'grid' })) : []));
	const alle = (p.energy_sources ?? []).flatMap((q) => (q.type === 'grid' ? [q, ...listen(q)] : [q]));
	const von = (art: string, ...felder: string[]) => [...new Set(alle.filter((q) => q.type === art).flatMap((q) => felder.map((f) => q[f])).filter((x): x is string => typeof x === 'string' && !!x))];
	// Manches dort ist keine Entity, sondern die Statistik eines Anbieters. Für die Woche genügt sie, hören lässt sich darauf nicht.
	const gemessen = (art: string) => von(art, 'stat_rate').filter((x) => ENTITY.test(x));
	// Nach einem Zählertausch bleibt der alte oft stehen, damit die alten Tage bleiben. Auf seinen Sensor wartete die Summe sonst für immer.
	const leistung = (art: string) => gemessen(art).filter(gibt_es);
	const oder = (e: string | string[] | undefined, sonst: string[]) => (e?.length ? [e].flat() : sonst);

	const eintrag = new Map(register?.entities.map((e) => [e.entity_id, e]) ?? []);
	const schalter = Map.groupBy((register?.entities ?? []).filter((e) => e.device_id && !e.entity_category && !e.disabled_by && e.entity_id.startsWith('switch.')), (e) => e.device_id!);
	const schalter_zu = (sensor: string): string | null => {
		const l = schalter.get(eintrag.get(sensor)?.device_id ?? '')?.map((e) => e.entity_id) ?? [];
		if (l.length < 2) return l[0] ?? null;
		const kennung = (id: string) => id.slice(id.indexOf('.') + 1);
		const i = passender(kennung(sensor), l.map(kennung));
		return l[i < 0 ? passender(name(sensor), l.map(name)) : i] ?? null;
	};

	const gesehen = new Set<string>();
	const verbraucher = (p.device_consumption ?? []).flatMap(({ stat_rate: e, name: n }) => (e && ENTITY.test(e) && !gesehen.has(e) && gesehen.add(e) ? [{ entity: e, name: n ?? name(e), schalter: schalter_zu(e) }] : []));
	return {
		netz: oder(eigene.netz, leistung('grid')),
		sonne: oder(eigene.sonne, leistung('solar')),
		speicher: oder(eigene.speicher, leistung('battery')),
		haus: oder(eigene.haus, leistung('home'))[0] ?? null,
		zaehler: {
			bezug: von('grid', 'stat_energy_from'),
			einspeisung: von('grid', 'stat_energy_to'),
			sonne: von('solar', 'stat_energy_from'),
			// Mancher Speicher zählt nach Richtung statt im Ganzen.
			entladen: von('battery', 'stat_energy_from', 'stat_energy_to_home', 'stat_energy_to_grid'),
			geladen: von('battery', 'stat_energy_to', 'stat_energy_from_grid', 'stat_energy_from_solar')
		},
		verbraucher,
		fehlt: ['grid', 'solar', 'battery', 'home'].flatMap(gemessen).filter((x) => !gibt_es(x))
	};
}
