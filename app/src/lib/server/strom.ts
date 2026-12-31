/**
 * Messwerte für „Energie“. Mit VM_URL kommen sie aus VictoriaMetrics, wohin
 * Home Assistant über seine InfluxDB-Integration schreibt; sonst aus dem
 * Verlauf von Home Assistant selbst. Rohwerte, keine Mittel: Der Graph soll
 * jede Spitze zeigen.
 */
import { VM_URL } from '$app/env/private';
import { in_watt, ist_energie } from '#lib/einheit';
import { BEREICHE, eimer, kwh, laeufe, zusammen, type Bereich, type GeraeteSpur, type Kurve, type Punkt, type Tag } from '#lib/strom';
import { tag_beginn, tag_plus, tag_schluessel } from '#lib/zeit';
import { gemerkt, json_holen } from './abruf';
import { EingabeFehler } from './fehler';
import { einheit_von, noetig, stromquellen } from './haus';
import { messwerte } from './ha/messwerte';
import { grund } from './log';
import type { Zaehler } from './stromquellen';

type Raster = { start: number; schritt: number; n: number };
type Reihe = (number | null)[];

/* ------------------------------------------------------------------ */
/* VictoriaMetrics                                                      */
/* ------------------------------------------------------------------ */

const objekt = (entity: string) => entity.slice(entity.indexOf('.') + 1);
/** In einem regulären Ausdruck von PromQL. Entity-IDs kennen nur a–z, 0–9 und _. */
const muster = (entities: string[]) => entities.map(objekt).filter((o) => /^[a-z0-9_]+$/.test(o)).join('|');

async function vm(abfrage: string, r: Raster): Promise<Map<string, Reihe>> {
	const p = new URLSearchParams({ query: abfrage, start: String(r.start + r.schritt), end: String(r.start + r.n * r.schritt), step: String(r.schritt), nocache: '1' });
	const a = await json_holen<{ data: { result: { metric: Record<string, string>; values: [number, string][] }[] } }>(`${VM_URL}/api/v1/query_range`, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: p
	});
	return new Map(
		a.data.result.map((x) => {
			const reihe: Reihe = Array(r.n).fill(null);
			for (const [t, w] of x.values) {
				const i = Math.round((t - r.start) / r.schritt) - 1;
				const z = Number(w);
				if (i >= 0 && i < r.n && Number.isFinite(z)) reihe[i] = z;
			}
			return [x.metric.entity_id ?? '', reihe];
		})
	);
}

/* ------------------------------------------------------------------ */
/* Die Kurve                                                            */
/* ------------------------------------------------------------------ */

function raster(bereich: Kurve['bereich'], jetzt: Date): Raster {
	const schritt = BEREICHE.find((b) => b.id === bereich)!.schritt;
	const ende = Math.ceil(jetzt.getTime() / 1000 / schritt) * schritt;
	const start = bereich === 'tag' ? tag_beginn(tag_schluessel(jetzt)) : ende - (bereich === '1h' ? 3600 : 12 * 3600);
	return { start, schritt, n: Math.max(1, Math.round((ende - start) / schritt)) };
}

/** Hus kennt einen Stromzähler, und auch, in welcher Einheit er misst. */
export const strom_bereit = () => lesbar(stromquellen().netz);
const lesbar = (l: string[]) => l.length > 0 && l.every((e) => in_watt(einheit_von(e)) !== null);

/** `mit_geraeten: false`: nur Netz, Sonne und Speicher. Die Wand fragt jede Minute, den ganzen Tag, und die Geräte sind daran das Teuerste. */
export function kurve(bereich: Kurve['bereich'], jetzt = new Date(), mit_geraeten = true): Promise<Kurve> {
	return gemerkt(`strom:${bereich}${mit_geraeten ? '' : ':netz'}`, () => holen(bereich, jetzt, mit_geraeten), bereich === '1h' ? 5000 : 20_000);
}

type Werte = { min: Reihe; max: Reihe; letzter: Reihe };
/** So viele Sekunden gilt ein Wert weiter, wenn nichts Neues kommt. */
const GILT = { netz: 1800, sonne: 2400 };

/** Schritt für Schritt zusammengezählt. Spitzen zur selben Zeit gelten als eine: Genauer weiß es VictoriaMetrics nicht. */
function addiert(l: Reihe[], n: number, reicht_eine: boolean): Reihe {
	return Array.from({ length: n }, (_, i) => {
		const da = l.map((r) => r[i]).filter((w) => w !== null);
		return !da.length || (da.length < l.length && !reicht_eine) ? null : da.reduce((a, b) => a + b);
	});
}

/** Ist der Schalter aus, zieht das Gerät nichts, auch wenn die letzte Meldung verloren ging. Meldet der Sensor danach noch Neues, hängt es nicht an diesem Schalter. */
function am_schalter(watt: Reihe, an: Reihe | undefined): Reihe {
	/** So viele Schritte lang ist noch unterwegs, was er vor dem Ausschalten maß. */
	const NACHZUEGLER = 2;
	let [aus, stand, lebt] = [-1, null as number | null, false];
	return watt.map((w, i) => {
		if (an?.[i] !== 0) return ((aus = -1), (lebt = false), w);
		if (aus < 0) aus = i;
		if (i - aus <= NACHZUEGLER) stand = w;
		else lebt ||= w !== null && w !== stand;
		return lebt ? w : 0;
	});
}

async function holen(bereich: Kurve['bereich'], jetzt: Date, mit_geraeten: boolean): Promise<Kurve> {
	const q = stromquellen();
	const r = raster(bereich, jetzt);
	// Die Spuren der Geräte gröber: Eine Minute genügt, um einen Lauf zu sehen.
	const g: Raster = { start: r.start, schritt: Math.max(r.schritt, bereich === '1h' ? 15 : 60), n: 0 };
	g.n = Math.ceil((r.n * r.schritt) / g.schritt);
	const je = (e: string) => in_watt(einheit_von(e)) ?? NaN;
	/** In einer fremden Einheit bleibt lieber alles davon weg: Ohne das eine wäre die Summe falsch. */
	const [netze, sonnen, akkus] = [q.netz, q.sonne, q.speicher].map((l) => (lesbar(l) ? l : []));
	const verbraucher = mit_geraeten ? q.verbraucher.filter((v) => lesbar([v.entity])) : [];
	const entities = verbraucher.map((v) => v.entity);
	const schalter = verbraucher.flatMap((v) => (v.schalter ? [v.schalter] : []));

	let netz: Werte;
	let sonne: Reihe;
	let speicher: Reihe;
	let watt: Map<string, Reihe>;
	let an = new Map<string, Reihe>();

	if (VM_URL) {
		// Dort heißt eine Reihe nach ihrer Einheit.
		const eine = async (e: string, f: string, fenster: string) => ([...(await vm(`${f}(${einheit_von(e)}_value{entity_id="${objekt(e)}"}[${fenster}])`, r)).values()][0] ?? Array<null>(r.n).fill(null)).map((w) => (w === null ? null : w * je(e)));
		const alle = async (l: string[], f: string, fenster: string, reicht_eine = false) => addiert(await Promise.all(l.map((e) => eine(e, f, fenster))), r.n, reicht_eine);
		/** Was gleich bleibt, kommt dort nur einmal an. Von einem Zähler heißt langes Schweigen, dass er ausfiel. Steht daneben ein zweiter oder ein Speicher stundenlang auf null, darf das die Kurve nicht wegnehmen. */
		const [EIN_ZAEHLER, STEHT_VIELLEICHT] = ['30m', '1d'];
		const am_netz = async (e: string): Promise<Werte> => {
			const [min, max, letzter] = await Promise.all([eine(e, 'min_over_time', `${r.schritt}s`), eine(e, 'max_over_time', `${r.schritt}s`), eine(e, 'last_over_time', netze.length > 1 ? STEHT_VIELLEICHT : EIN_ZAEHLER)]);
			return { min: min.map((x, i) => x ?? letzter[i]), max: max.map((x, i) => x ?? letzter[i]), letzter };
		};
		const geraete = [...Map.groupBy(entities, (e) => einheit_von(e)!)].map(async ([einheit, l]) => [...(await vm(`last_over_time(${einheit}_value{entity_id=~"${muster(l)}"}[90m])`, g))].map(([o, w]) => [o, w.map((x) => (x === null ? null : x * je(l[0])))] as const));
		const [zaehler, s, akku, w, a] = await Promise.all([
			Promise.all(netze.map(am_netz)),
			alle(sonnen, 'last_over_time', '40m', true),
			alle(akkus, 'last_over_time', STEHT_VIELLEICHT),
			Promise.all(geraete),
			schalter.length ? vm(`last_over_time(state_value{domain="switch",entity_id=~"${muster(schalter)}"}[2d])`, g) : an
		]);
		const zusammengezaehlt = (was: keyof Werte) => addiert(zaehler.map((x) => x[was]), r.n, false);
		netz = { min: zusammengezaehlt('min'), max: zusammengezaehlt('max'), letzter: zusammengezaehlt('letzter') };
		[sonne, speicher, an] = [s, akku, a];
		watt = new Map(w.flat());
	} else {
		const bis = r.start + r.n * r.schritt;
		const p = await messwerte(noetig(), [...new Set([...netze, ...sonnen, ...akkus, ...entities, ...schalter])], r.start - 60, bis, true);
		const punkte = (e: string) => p.get(e) ?? [];
		const in_w = (e: string) => punkte(e).map(([t, w]): Punkt => [t, w * je(e)]);
		const ohne_luecken = (l: Punkt[]) => l.filter(([, w]) => !Number.isNaN(w));
		const summe = (l: string[], gilt: number, reicht_eine = false) => (l.length === 1 ? ohne_luecken(in_w(l[0])) : zusammen(l.map(in_w), gilt, reicht_eine));
		netz = eimer(summe(netze, GILT.netz), r.start, r.schritt, r.n);
		sonne = eimer(summe(sonnen, GILT.sonne, true), r.start, r.schritt, r.n, GILT.sonne).letzter;
		// Er lädt oft stundenlang gleich stark. Dass er schweigt, sagt hier der Verlauf.
		speicher = eimer(zusammen(akkus.map(in_w), GILT.netz), r.start, r.schritt, r.n, Infinity).letzter;
		watt = new Map(entities.map((e) => [objekt(e), eimer(ohne_luecken(in_w(e)), g.start, g.schritt, g.n, 5400).letzter]));
		for (const e of schalter) an.set(objekt(e), eimer(ohne_luecken(punkte(e)), g.start, g.schritt, g.n, 172_800).letzter);
	}

	const spuren: GeraeteSpur[] = verbraucher
		.map((v) => {
			const w = watt.get(objekt(v.entity)) ?? Array<null>(g.n).fill(null);
			const werte = am_schalter(w, v.schalter ? an.get(objekt(v.schalter)) : undefined).map((x) => Math.max(0, Math.round(x ?? 0)));
			return { name: v.name, kwh: Math.round(kwh(werte, g.schritt) * 100) / 100, laeufe: laeufe(werte), werte };
		})
		.filter((s) => s.kwh >= (bereich === '1h' ? 0.005 : 0.05))
		.sort((a, b) => b.kwh - a.kwh)
		.slice(0, 9);

	// An den Namen hält die Seite sie auseinander. Zwei Stecker heißen vielleicht gleich, und „Rest“, „Sonne“ und „Speicher“ stehen dort schon.
	const vergeben = new Set(['Rest', 'Sonne', 'Speicher']);
	for (const s of spuren) {
		const name = s.name;
		for (let n = 2; vergeben.has(s.name); n++) s.name = `${name} ${n}`;
		vergeben.add(s.name);
	}

	const rund = (x: Reihe) => x.map((w) => (w === null ? null : Math.round(w)));
	/** Was davon in eine Richtung floss. */
	const menge = (x: Reihe, richtung = 1) => kwh(x.map((w) => Math.max(0, richtung * (w ?? 0))), r.schritt);
	return {
		bereich,
		...r,
		min: rund(netz.min),
		max: rund(netz.max),
		sonne: rund(sonne),
		...(akkus.length ? { speicher: rund(speicher) } : {}),
		spuren,
		spur_schritt: g.schritt,
		summen: {
			bezug: menge(netz.letzter),
			einspeisung: menge(netz.letzter, -1),
			...(sonnen.length ? { sonne: kwh(sonne, r.schritt) } : {}),
			...(akkus.length ? { entladen: menge(speicher), geladen: menge(speicher, -1) } : {})
		}
	};
}

/** Sieben Tage aus der Langzeitstatistik von Home Assistant, heute mit dem Stand von jetzt. */
export function woche(jetzt = new Date()): Promise<Tag[]> {
	return gemerkt(
		'strom:woche',
		async () => {
			// In Kilowattstunden rechnet Home Assistant um. Was keine Energie misst, käme so heraus, wie es ist. Die Statistik eines Anbieters hat keine Entity.
			const zaehler = Object.fromEntries(Object.entries(stromquellen().zaehler).map(([was, l]) => [was, l.filter((e) => einheit_von(e) === undefined || ist_energie(einheit_von(e)))])) as Zaehler;
			const ids = Object.values(zaehler).flat();
			if (!ids.length) return [];
			const tage = Array.from({ length: 7 }, (_, i) => tag_plus(tag_schluessel(jetzt), i - 6));
			const r = await noetig()
				.frage<Record<string, { start: number; change?: number | null }[]>>(
					{ type: 'recorder/statistics_during_period', start_time: new Date(tag_beginn(tage[0]) * 1000).toISOString(), period: 'day', statistic_ids: ids, types: ['change'], units: { energy: 'kWh' } },
					30_000
				)
				.catch((e) => {
					// Sieben Tage mit null Kilowattstunden wären eine Behauptung.
					console.warn('Hus: Statistik nicht gelesen:', grund(e));
					throw new EingabeFehler('Home Assistant antwortet gerade nicht.', 502);
				});
			// Wo ein Tag anfängt, entscheidet Home Assistant. Steht dort eine andere Zeitzone als hier, sagt erst sein Mittag, welcher es ist.
			const wert = (l: string[], tag: string) => l.reduce((s, id) => s + Math.max(0, r[id]?.find((x) => tag_schluessel(new Date(x.start + 43_200_000)) === tag)?.change || 0), 0);
			const { sonne, bezug, einspeisung, entladen, geladen } = zaehler;
			return tage.map((tag) => ({ tag, bezug: wert(bezug, tag), einspeisung: wert(einspeisung, tag), ...(sonne.length ? { sonne: wert(sonne, tag) } : {}), ...(entladen.length || geladen.length ? { entladen: wert(entladen, tag), geladen: wert(geladen, tag) } : {}) }));
		},
		60_000
	);
}

export const ist_bereich = (w: string | null): w is Bereich => BEREICHE.some((b) => b.id === w);
