/**
 * Strom als Kurve: aus rohen Messwerten werden feste Zeitschritte mit dem
 * kleinsten und größten Wert darin. So verschwindet keine Spitze, auch wenn
 * mehrere Werte auf einen Bildpunkt fallen. Rein und getestet.
 */

import type { Vorhersage } from './haus';
import { tag_schluessel } from './zeit';

export type Bereich = '1h' | '12h' | 'tag' | 'woche';
export const BEREICHE: { id: Bereich; name: string; schritt: number }[] = [
	{ id: '1h', name: '1\u00a0Std.', schritt: 5 },
	{ id: '12h', name: '12\u00a0Std.', schritt: 30 },
	{ id: 'tag', name: 'Heute', schritt: 60 },
	{ id: 'woche', name: '7\u00a0Tage', schritt: 0 }
];

export type Lauf = [von: number, bis: number];
export type GeraeteSpur = {
	name: string;
	kwh: number;
	/** Wann es lief, in Schritten der Spur. */
	laeufe: Lauf[];
	/** Watt je Schritt. */
	werte: number[];
};

export type Kurve = {
	bereich: Exclude<Bereich, 'woche'>;
	/** Sekunden seit 1970. */
	start: number;
	schritt: number;
	n: number;
	/** Netz in Watt, kleinster und größter Wert je Schritt; negativ heißt einspeisen. */
	min: (number | null)[];
	max: (number | null)[];
	sonne: (number | null)[];
	/** Positiv: Er gibt ab. Fehlt, wo es keinen gibt. */
	speicher?: (number | null)[];
	spuren: GeraeteSpur[];
	spur_schritt: number;
	summen: Mengen;
};

/** Kilowattstunden. Wo es keine Solaranlage oder keinen Speicher gibt, fehlen ihre Zahlen. */
export type Mengen = { bezug: number; einspeisung: number; sonne?: number; entladen?: number; geladen?: number };
export type Tag = { tag: string } & Mengen;
/** Was davon im Haus blieb. */
export const verbraucht = (m: Mengen) => Math.max(0, m.bezug - m.einspeisung + (m.sonne ?? 0) + (m.entladen ?? 0) - (m.geladen ?? 0));
/** Mehrere Tage zusammen. */
export const gesamt = (l: Mengen[]): Mengen => {
	const summe = (was: keyof Mengen) => l.reduce((n, m) => n + (m[was] ?? 0), 0);
	return { bezug: summe('bezug'), einspeisung: summe('einspeisung'), ...(l[0]?.sonne !== undefined ? { sonne: summe('sonne') } : {}), ...(l[0]?.entladen !== undefined ? { entladen: summe('entladen'), geladen: summe('geladen') } : {}) };
};

export type Punkt = [zeit: number, wert: number];

/**
 * Mehrere Messreihen zu einer, etwa zwei Dächer: zu jeder Meldung, was alle zusammen gerade sagen. Verstummt eine (`NaN`), gilt ihr letzter Wert noch
 * `gilt` Sekunden, danach weiß auch die Summe nichts mehr. `reicht_eine`: Dann zählen die übrigen weiter.
 */
export function zusammen(reihen: Punkt[][], gilt: number, reicht_eine = false): Punkt[] {
	const meldungen = reihen
		.flatMap((l, von) => {
			let weiter = Infinity;
			return l.toReversed().flatMap(([t, w]) => {
				if (!Number.isNaN(w)) return [{ t: (weiter = t), w, von }];
				return weiter <= t + gilt ? [] : [{ t: t + gilt, w, von }];
			});
		})
		.sort((a, b) => a.t - b.t);
	const jetzt = reihen.map(() => NaN);
	const r: Punkt[] = [];
	for (const { t, w, von } of meldungen) {
		jetzt[von] = w;
		const da = jetzt.filter((x) => !Number.isNaN(x));
		const summe = da.length === jetzt.length || (reicht_eine && da.length) ? da.reduce((a, b) => a + b, 0) : NaN;
		if (r.at(-1)?.[0] === t) r[r.length - 1][1] = summe;
		else r.push([t, summe]);
	}
	return r;
}

/** Rohe Punkte in Schritte: kleinster, größter und letzter Wert. Ohne neuen Wert gilt der alte weiter, höchstens `gilt` Sekunden, und nie über ein `NaN` hinaus. */
export function eimer(punkte: Punkt[], start: number, schritt: number, n: number, gilt = 1800) {
	const min: (number | null)[] = Array(n).fill(null);
	const max: (number | null)[] = Array(n).fill(null);
	const letzter: (number | null)[] = Array(n).fill(null);
	let i = 0;
	let vor: Punkt | null = null;
	const gueltig = (p: Punkt) => (Number.isNaN(p[1]) ? null : p);
	while (i < punkte.length && punkte[i][0] < start) vor = gueltig(punkte[i++]);
	for (let s = 0; s < n; s++) {
		const ende = start + (s + 1) * schritt;
		if (vor && ende - vor[0] <= gilt + schritt) min[s] = max[s] = vor[1];
		for (; i < punkte.length && punkte[i][0] < ende; i++) {
			const w = punkte[i][1];
			vor = gueltig(punkte[i]);
			if (!vor) continue;
			min[s] = min[s] === null ? w : Math.min(min[s]!, w);
			max[s] = max[s] === null ? w : Math.max(max[s]!, w);
		}
		if (vor && ende - vor[0] <= gilt + schritt) letzter[s] = vor[1];
	}
	return { min, max, letzter };
}

/** Kilowattstunden unter einer Kurve in Watt. */
export const kwh = (werte: (number | null)[], schritt: number) => werte.reduce<number>((s, w) => s + (w ?? 0), 0) * (schritt / 3_600_000);

/**
 * Wann ein Gerät lief: über 15 % seiner Spitze, mindestens 8 W. Kurze Pausen
 * (Spülmaschine zwischen zwei Heizphasen) trennen nicht.
 */
export function laeufe(werte: number[], pause = 2): Lauf[] {
	const schwelle = Math.max(8, Math.max(...werte, 0) * 0.15);
	const l: Lauf[] = [];
	werte.forEach((w, i) => {
		if (w < schwelle) return;
		const letzter = l.at(-1);
		if (letzter && i - letzter[1] <= pause) letzter[1] = i + 1;
		else l.push([i, i + 1]);
	});
	return l;
}

/** Wer zu einem Zeitpunkt am meisten zog, größte zuerst; `rest` ist, was kein Gerät erklärt. */
export function wer_zieht(k: Kurve, i: number, haus: number, anzahl = 3): { name: string; watt: number }[] {
	const j = Math.min(Math.floor((i * k.schritt) / k.spur_schritt), (k.spuren[0]?.werte.length ?? 1) - 1);
	const l = k.spuren
		.map((s) => ({ name: s.name, watt: Math.max(s.werte[j] ?? 0, s.werte[j - 1] ?? 0, s.werte[j + 1] ?? 0) }))
		.filter((x) => x.watt >= 30)
		.sort((a, b) => b.watt - a.watt)
		.slice(0, anzahl);
	const rest = haus - l.reduce((s, x) => s + x.watt, 0);
	return rest >= 50 ? [...l, { name: 'Rest', watt: rest }] : l;
}

/** Was am Finger steht: wie viel aus dem Netz kam oder hineinging, was Sonne und Speicher taten und wer es zog. `null`: Da schwieg der Zähler. */
export function am_finger(k: Kurve, i: number): { netz: number; zeilen: { name: string; watt: number }[] } | null {
	const [a, c] = [k.min[i] ?? null, k.max[i] ?? null];
	if (a === null || c === null) return null;
	// Die Spitze des Schritts, nicht seine Mitte.
	const netz = Math.abs(a) > Math.abs(c) ? a : c;
	const [sonne, speicher] = [k.sonne[i] ?? 0, k.speicher?.[i] ?? 0];
	// Schwieg der Speicher, weiß niemand, was das Haus zog: Dann stehen nur die Geräte da, ohne Rest.
	const haus = k.speicher && k.speicher[i] === null ? 0 : Math.max(0, netz + sonne + speicher);
	return { netz, zeilen: [...(sonne >= 5 ? [{ name: 'Sonne', watt: sonne }] : []), ...(Math.abs(speicher) >= 5 ? [{ name: speicher > 0 ? 'Speicher' : 'Speicher lädt', watt: Math.abs(speicher) }] : []), ...wer_zieht(k, i, haus)] };
}

/** Die nächste glatte Zahl: 1, 2, 5, 10, 20, 50 … */
const glatt = (n: number) => {
	const p = 10 ** Math.floor(Math.log10(n));
	return [1, 2, 5, 10].map((x) => x * p).find((x) => x >= n) ?? n;
};

/**
 * Obere und untere Grenze der Achse in kW: so eng wie möglich, mit etwas Luft. Höchstens
 * ein Dutzend Striche, auch wenn sich ein Zähler um das Millionenfache vertut: Mancher
 * Wechselrichter schickt 2147483648 W, wenn er nichts weiß.
 */
export function achse(k: Pick<Kurve, 'min' | 'max' | 'sonne' | 'speicher'>): { oben: number; unten: number; takt: number } {
	const bezug = Math.max(0, ...k.max.map((w) => w ?? 0), ...(k.speicher ?? []).map((w) => -(w ?? 0))) / 1000;
	const plus = Math.max(0, ...k.min.map((w) => -(w ?? 0)), ...k.sonne.map((w) => w ?? 0), ...(k.speicher ?? []).map((w) => w ?? 0)) / 1000;
	const oben = plus > 0.02 ? plus * 1.08 + 0.1 : 0.1;
	const unten = bezug > 0.02 ? bezug * 1.05 + 0.05 : 0.15;
	const spanne = oben + unten;
	return { oben, unten, takt: spanne > 24 ? glatt(spanne / 10) : spanne > 9 ? 2 : spanne > 3.5 ? 1 : spanne > 1.6 ? 0.5 : 0.25 };
}

export const kw = (watt: number) => (Math.abs(watt) >= 1000 ? `${(watt / 1000).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}\u00a0kW` : `${Math.round(watt)}\u00a0W`);
export const kwh_text = (w: number) => `${w.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}\u00a0kWh`;
/** Ab hier steht nicht mehr „0,0 kWh“ da. */
const ETWAS = 0.05;

export type Zahl = { was: 'sonne' | 'bezug' | 'einspeisung' | 'entladen' | 'geladen' | 'haus'; kwh: number; text: string; /** Am iPhone fehlt sie: Drei stehen dort nebeneinander, und sie ergibt sich aus den anderen. */ nur_breit?: true };
/**
 * Was davon dasteht. „Sonne“ und „ins Netz“ sagen nie etwas, wo es keine Solaranlage gibt: Dort zählt, was das Haus verbraucht, und das kam alles
 * aus dem Netz. Speist es trotzdem ein, fehlt in Home Assistant die Quelle, und dann weiß auch niemand, wie viel es verbraucht hat.
 */
export function zahlen(m: Mengen): Zahl[] {
	const haus: Zahl = { was: 'haus', kwh: verbraucht(m), text: 'verbraucht' };
	const bezug: Zahl = { was: 'bezug', kwh: m.bezug, text: 'aus dem Netz' };
	const einspeisung: Zahl = { was: 'einspeisung', kwh: m.einspeisung, text: 'ins Netz' };
	const speicher: Zahl[] = m.entladen === undefined ? [] : [{ was: 'geladen', kwh: m.geladen ?? 0, text: 'geladen' }, { was: 'entladen', kwh: m.entladen, text: 'entladen' }];
	if (m.sonne !== undefined) return [{ was: 'sonne', kwh: m.sonne, text: 'Sonne' }, bezug, einspeisung, ...speicher, speicher.length ? haus : { ...haus, nur_breit: true }];
	if (speicher.length) return [haus, bezug, ...speicher, ...(m.einspeisung >= ETWAS ? [einspeisung] : [])];
	return m.einspeisung >= ETWAS ? [bezug, einspeisung] : [haus];
}
/** Dasselbe in einem Satz. */
export const mengen_text = (m: Mengen) => zahlen(m).map((z) => `${kwh_text(z.kwh)} ${z.text}`).join(', ');

/** Die Vorhersage aus Home Assistant (Wh je Stunde, je Dach eine) als kWh je Tag. Ein Tag, den sie nicht nennt, fehlt. */
export function kwh_je_tag(daecher: Record<string, number>[]): Vorhersage | null {
	const wh = new Map<string, number>();
	for (const [wann, w] of daecher.flatMap((d) => Object.entries(d))) if (Number.isFinite(w)) wh.set(tag_schluessel(wann), (wh.get(tag_schluessel(wann)) ?? 0) + w);
	return wh.size ? Object.fromEntries([...wh].map(([tag, w]) => [tag, Math.round(w / 100) / 10])) : null;
}
