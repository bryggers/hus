/**
 * Was im Grundriss leuchtet: Lampen und Leuchtmittel mit ihrem Platz, ihrer Leuchtkraft und
 * dem, was Home Assistant gerade meldet. Wohin das Licht fällt, rechnet lib/licht.ts. Rein und
 * getestet; eingestellt wird unter Einstellungen › Leuchten.
 */
import type { Punkt } from './flaechen';
import type { Blatt, Zimmer } from './grundriss';
import type { Haus } from './haus';
import { strom, type Stelle } from './licht';

/** Was jemand eingestellt hat, je Lampe oder Leuchtmittel. Was fehlt, schlägt Hus vor. */
export type LeuchteEigen = {
	/** In welchem Raum sie hängt, wenn es nicht der ist, zu dem sie in Hus gehört. An ihm ist der Platz gemessen. */
	raum?: string;
	/** Anteil in Breite und Tiefe des Raums: [0, 0] ist die Ecke oben links, [1, 1] die unten rechts. */
	ort?: Punkt;
	/** Das andere Ende eines Bands. */
	bis?: Punkt;
	/** Noch mehr Stellen: An einem Schalter hängen oft mehrere Leuchten. */
	weitere?: Punkt[];
	/** Bei voller Helligkeit, an jeder Stelle. */
	lumen?: number;
	/** Wie weit der Schein reicht, in Metern. */
	weite?: number;
};
export type Leuchtenplan = Record<string, LeuchteEigen>;
/** Was sich an einer Leuchte ändert: Nicht Genanntes bleibt, `null` nimmt ein Feld weg, und statt des Ganzen die Leuchte. */
export type LeuchteNeu = { [K in keyof LeuchteEigen]?: LeuchteEigen[K] | null };
export type Leuchtenaenderung = Record<string, LeuchteNeu | null>;
/** Alles weg, was hier nicht wieder genannt wird. */
export const OHNE_ALLES = { raum: null, ort: null, bis: null, weitere: null, lumen: null, weite: null } as const satisfies LeuchteNeu;

export const mit_neuem = (alt: LeuchteEigen | undefined, neu: LeuchteNeu): LeuchteEigen => Object.fromEntries(Object.entries({ ...alt, ...neu }).filter(([, w]) => w !== null && w !== undefined)) as LeuchteEigen;
export function geaendert(plan: Leuchtenplan, w: Leuchtenaenderung): Leuchtenplan {
	const r = { ...plan };
	for (const [id, neu] of Object.entries(w)) {
		const ganz = neu ? mit_neuem(r[id], neu) : {};
		if (Object.keys(ganz).length) r[id] = ganz;
		else delete r[id];
	}
	return r;
}
/** Zwei Änderungen nacheinander als eine. */
export const beide = (erst: Leuchtenaenderung, dann: Leuchtenaenderung): Leuchtenaenderung => ({ ...erst, ...Object.fromEntries(Object.entries(dann).map(([id, w]) => [id, w && Object.hasOwn(erst, id) ? { ...(erst[id] ?? OHNE_ALLES), ...w } : w])) });
/** Was noch hinaus muss, Handgriff für Handgriff. Mehrere hintereinander an denselben Lampen sind einer, sonst wüchse die Liste mit jedem Ruck am Regler. */
export function angehaengt(offen: Leuchtenaenderung[], w: Leuchtenaenderung): Leuchtenaenderung[] {
	const letzter = offen.at(-1);
	const dieselben = !!letzter && Object.keys(letzter).length === Object.keys(w).length && Object.keys(w).every((id) => Object.hasOwn(letzter, id));
	return dieselben ? [...offen.slice(0, -1), beide(letzter, w)] : [...offen, w];
}
/**
 * Was davon noch gilt, wenn eine Änderung gescheitert ist: Ein Handgriff an einer ihrer Lampen baut auf ihr auf
 * und fällt mit ihr, und mit ihm, was auf ihm aufbaut. Jeder ganz oder gar nicht: Vom Aufteilen bliebe sonst nur,
 * dass die Gruppe keinen Platz mehr hat.
 */
export function ohne_gescheitertes(offen: Leuchtenaenderung[], w: Leuchtenaenderung): Leuchtenaenderung[] {
	const weg = new Set(Object.keys(w));
	return offen.filter((x) => {
		const ids = Object.keys(x);
		if (!ids.some((id) => weg.has(id))) return true;
		ids.forEach((id) => weg.add(id));
		return false;
	});
}

export type Leuchte = {
	/** Das Leuchtmittel in Home Assistant. */
	id: string;
	/** Die Lampe in Hus. Dieselbe, außer sie ist eine Gruppe, deren Leuchtmittel einzeln hängen. */
	lampe: string;
	/** Hängt woanders als in dem Raum, zu dem die Lampe gehört. */
	raum?: string;
	/** Ohne Platz leuchtet sie von dort, wo der Plan im Raum Lampen vorsieht. */
	ort?: Punkt;
	bis?: Punkt;
	weitere?: Punkt[];
	lumen: number;
	weite: number;
	/** Nur, wenn es nicht die Lampe selbst ist: was das Leuchtmittel meldet. */
	an?: boolean;
	hell?: number | null;
	weg?: boolean;
};

/* ------------------------------------------------------------------ */
/* Vorschläge                                                           */
/* ------------------------------------------------------------------ */

/** Nach dem Symbol: wie hell so eine Leuchte meist ist und wie sehr ihr Licht streut. */
const BAUART: Record<string, [lumen: number, streut: number]> = {
	'licht-decke': [1200, 1.15],
	'licht-pendel': [800, 1],
	'licht-steh': [800, 1],
	'licht-strahler': [400, 0.95],
	'licht-tisch': [470, 0.85],
	'licht-band': [1000, 0.75],
	'licht-schrank': [500, 0.65],
	fernseher: [500, 0.8],
	funkeln: [120, 0.75],
	mond: [30, 0.7]
};
const bauart = (symbol: string) => (Object.hasOwn(BAUART, symbol) ? BAUART[symbol] : [800, 1]);
export const lumen_vorschlag = (symbol: string) => bauart(symbol)[0];
/** Mehr Leuchtkraft reicht weiter, aber nicht im selben Maß. */
export const weite_vorschlag = (lumen: number, symbol: string) => Math.round(Math.min(5, Math.max(0.6, (0.75 + 0.06 * Math.sqrt(lumen)) * bauart(symbol)[1])) * 10) / 10;

/** Eine Lampe und was in ihr steckt: einzelne Leuchtmittel oder wieder Gruppen, etwa zwei Deckenleuchten mit je vier Strahlern. */
export type Lampenteil = { id: string; name: string; mittel: Lampenteil[]; /** Einen Teil davon zeigt Hus auch für sich. Was die Gruppe meldet, gilt dann nicht für den Rest. */ lose?: true; /** Lumen laut Hersteller. */ nenn?: number };
export const alle_teile = (l: Lampenteil[]): Lampenteil[] => l.flatMap((x) => [x, ...alle_teile(x.mittel)]);

/** Wie hell eine Lampe ist, an der niemand etwas eingestellt hat. `nenn` ist je Leuchtmittel, was der Hersteller angibt; wo es fehlt, ist es geschätzt. */
export type Vorgabe = { lumen: number; nenn: (number | undefined)[] };
export function vorgabe(t: Lampenteil, symbol: string): Vorgabe {
	const nenn = (x: Lampenteil): Vorgabe['nenn'] => (x.mittel.length && (x.nenn === undefined || x.lose) ? x.mittel.flatMap(nenn) : [x.nenn]);
	const l = nenn(t);
	return { lumen: l.reduce<number>((n, x) => n + (x ?? lumen_vorschlag(symbol)), 0), nenn: l };
}
export const belegt = (v: Vorgabe) => v.nenn.every((x) => x !== undefined);
/** Was davon zu speichern ist. Ist es genau die Angabe des Herstellers, nichts: Sonst gälte sie nach einem Tausch weiter. */
export function eigene_lumen(t: Lampenteil, symbol: string, lumen: number): number | null {
	const v = vorgabe(t, symbol);
	return belegt(v) && v.lumen === lumen ? null : lumen;
}

/**
 * Was von einer Lampe im Grundriss leuchtet. Hat sie einen Platz, zählt sie als eine. Hat
 * stattdessen etwas in ihr einen eigenen, zerfällt sie bis dorthin.
 */
export function zerlegen(lampe: Lampenteil, symbol: string, plan: Leuchtenplan): Leuchte[] {
	const eigen = (id: string): LeuchteEigen => (Object.hasOwn(plan, id) ? plan[id] : {});
	const hat_platz = (t: Lampenteil): boolean => !!eigen(t.id).ort || t.mittel.some(hat_platz);
	const teil = (t: Lampenteil): Leuchte[] => {
		const { raum, ort, bis, weitere, lumen = vorgabe(t, symbol).lumen, weite = weite_vorschlag(lumen, symbol) } = eigen(t.id);
		if (!ort && t.mittel.length && (t.lose || t.mittel.some(hat_platz))) return t.mittel.flatMap(teil);
		return [{ id: t.id, lampe: lampe.id, ...(ort && raum ? { raum } : {}), ...(ort ? { ort } : {}), ...(bis ? { bis } : {}), ...(ort && weitere?.length ? { weitere } : {}), lumen, weite }];
	};
	return teil(lampe);
}

/**
 * Alle Lampen zerlegt. Steckt ein Leuchtmittel in zweien, leuchtet es trotzdem nur einmal. Hing es
 * in einem Raum, den es nicht mehr gibt, weiß niemand, wo es jetzt ist.
 */
export function alle_zerlegen(lampen: (Lampenteil & { symbol: string })[], plan: Leuchtenplan, raeume: ReadonlySet<string>): Leuchte[] {
	const da = new Set<string>();
	return lampen
		.flatMap((l) => zerlegen(l, l.symbol, plan))
		.filter((l) => !da.has(l.id) && da.add(l.id))
		.map((l) => (l.raum === undefined || raeume.has(l.raum) ? l : { id: l.id, lampe: l.lampe, lumen: l.lumen, weite: l.weite }));
}

/** So viel lässt sich einstellen. */
export const GRENZEN = { lumen: [5, 10_000], weite: [0.5, 6], weitere: 30 } as const;

/** Was der Regler für die Leuchtkraft stellt, der für das Auge gleichmäßig läuft (`n` ist der Logarithmus). `null`: die Vorgabe. Ist sie belegt, rastet er dort ein, denn 806 träfe sonst niemand. */
export function gestellt(n: number, v: Vorgabe): number | null {
	const w = Math.exp(n);
	const s = w < 100 ? 5 : w < 500 ? 10 : w < 1000 ? 50 : 100;
	const lumen = Math.round(w / s) * s;
	return belegt(v) && [n, Math.log(lumen)].some((x) => Math.abs(x - Math.log(v.lumen)) < 0.025) ? null : lumen;
}

/* ------------------------------------------------------------------ */
/* Plätze                                                               */
/* ------------------------------------------------------------------ */

const rund = (n: number) => Math.round(n * 1000) / 1000;
/** Vom Anteil im Raum zu Metern auf dem Blatt und zurück. Am Raum gemessen bleibt eine Leuchte an ihrem Platz, auch wenn Hus das Haus neu aufteilt. */
export const auf_dem_blatt = ({ bezug: [x, y, b, t] }: Zimmer, [u, v]: Punkt): Punkt => [rund(x + u * b), rund(y + v * t)];
export const im_zimmer = ({ bezug: [x, y, b, t] }: Zimmer, [px, py]: Punkt): Punkt => [rund((px - x) / b), rund((py - y) / t)];

/** Zu welchem Raum eine Stelle auf dem Blatt gehört, für die Einstellung. In einer Wand bleibt es beim bisherigen, sonst wechselte eine Wandlampe beim Anlegen den Raum. */
export function platz_bei(blatt: Blatt, p: Punkt, bisher: Zimmer): { z: Zimmer; ort: Punkt } {
	const offen = (z: Zimmer) => z.raum && (z.art === 'zimmer' || z.art === 'boden');
	const im = (z: Zimmer, um = 0) => z.feld.some(([x, y, b, t]) => p[0] >= x - um && p[0] <= x + b + um && p[1] >= y - um && p[1] <= y + t + um);
	const zimmer = blatt.zimmer.filter((z) => offen(z) && z.art === 'zimmer');
	const garten = blatt.zimmer.find((z) => offen(z) && z.art === 'boden');
	const z = [bisher, ...zimmer].find((x) => x.art === 'zimmer' && im(x)) ?? (zimmer.some((x) => im(x, x.wand)) ? bisher : (garten ?? bisher));
	return { z, ort: im_zimmer(z, p) };
}

/** Wohin die Leuchtmittel einer Leuchte beim Aufteilen kommen: an ihre Stellen, das Band entlang, sonst nebeneinander. */
export function aufgeteilt(stellen: Pick<Stelle, 'ort' | 'bis'>[], mittel: number): Punkt[] {
	const n = stellen.length;
	return Array.from({ length: mittel }, (_, i): Punkt => {
		const { ort: [x, y], bis } = stellen[i % n];
		const [nr, von] = [Math.floor(i / n), Math.ceil((mittel - (i % n)) / n)];
		if (bis) return [x + ((bis[0] - x) * (nr + 0.5)) / von, y + ((bis[1] - y) * (nr + 0.5)) / von];
		return [x + (nr - (von - 1) / 2) * 0.3, y];
	});
}

export type Quelle = {
	leuchte: Leuchte;
	/** Die Stelle des Raums in `blatt.zimmer`. */
	raum: number;
	stellen: Stelle[];
	/** Wie viel von ihrer Leuchtkraft an jeder Stelle ankommt. */
	je: number;
};
const merke = new WeakMap<Zimmer, Punkt[]>();
/** Von wo eine Lampe leuchtet, von der niemand weiß, wo sie hängt. Im Garten nicht aus einem Haus, das darin steht: Sonst brennte dort Licht, wo alles aus ist. */
function von_wo(blatt: Blatt, z: Zimmer): Punkt[] {
	const da = merke.get(z);
	if (da) return da;
	const [x, y, b, t] = z.bezug;
	const mitte: Punkt = [x + b / 2, y + t / 2];
	const haeuser = z.art === 'boden' ? blatt.zimmer.filter((h) => h.art !== 'boden').flatMap((h) => h.feld.map(([hx, hy, hb, ht]) => [hx - h.wand, hy - h.wand, hx + hb + h.wand, hy + ht + h.wand])) : [];
	/** Wie weit es bis zum nächsten Haus und zum Zaun ist. */
	const luft = ([px, py]: Punkt) => Math.min(px - x, py - y, x + b - px, y + t - py, ...haeuser.map(([l, o, r, u]) => Math.hypot(Math.max(l - px, 0, px - r), Math.max(o - py, 0, py - u))));
	let l = z.licht.filter((p) => !haeuser.length || luft(p) > 0);
	if (!l.length) l = haeuser.length ? [Array.from({ length: 144 }, (_, i): Punkt => [x + (b * ((i % 12) + 0.5)) / 12, y + (t * (Math.floor(i / 12) + 0.5)) / 12]).reduce((m, p) => (luft(p) > luft(m) ? p : m))] : [mitte];
	merke.set(z, l);
	return l;
}

/** Was auf einem Blatt leuchtet. Unter einem Dach sieht man es nicht. */
export function quellen(h: Pick<Haus, 'geraete' | 'leuchten'>, blatt: Blatt): Quelle[] {
	const raeume = new Map(blatt.zimmer.map((z, i) => [z.raum?.id, i]));
	return h.leuchten.flatMap((l) => {
		const raum = raeume.get(l.raum ?? h.geraete[l.lampe]?.raum ?? '');
		if (raum === undefined) return [];
		const z = blatt.zimmer[raum];
		if (z.art !== 'zimmer' && z.art !== 'boden') return [];
		if (l.ort) return [{ leuchte: l, raum, je: 1, stellen: [{ ort: auf_dem_blatt(z, l.ort), ...(l.bis ? { bis: auf_dem_blatt(z, l.bis) } : {}), weite: l.weite }, ...(l.weitere ?? []).map((p) => ({ ort: auf_dem_blatt(z, p), weite: l.weite }))] }];
		// Niemand weiß, wo sie hängt: ein weiter Schein aus der Mitte.
		const weite = Math.max(l.weite, Math.min(4, Math.hypot(z.bezug[2], z.bezug[3]) * 0.55));
		const orte = von_wo(blatt, z);
		return [{ leuchte: l, raum, je: 1 / orte.length, stellen: orte.map((ort) => ({ ort, weite })) }];
	});
}

/* ------------------------------------------------------------------ */
/* Wie hell gerade                                                      */
/* ------------------------------------------------------------------ */

/**
 * Prozent je Leuchtmittel. Was in einer Lampe einzeln hängt, zählt mit dem, was es selbst meldet:
 * Eine Gruppe nennt nur einen Mittelwert, und bleibt eins hängen, sieht man es nur so. Eben
 * geschaltet gilt für alle schon die Lampe, bis Home Assistant antwortet.
 */
export function helligkeiten(h: Pick<Haus, 'geraete' | 'leuchten'>): Map<string, number> {
	const melden_sich = new Set(h.leuchten.filter((l) => l.id !== l.lampe && !l.weg).map((l) => l.lampe));
	return new Map(
		h.leuchten.map((l): [string, number] => {
			const g = h.geraete[l.lampe];
			if (l.id !== l.lampe && melden_sich.has(l.lampe)) {
				if (l.weg) return [l.id, 0];
				if (!g?.vorab) return [l.id, l.an ? (l.hell ?? 100) : 0];
			}
			return [l.id, g?.an && !g.weg ? (g.hell ?? 100) : 0];
		})
	);
}

/** Tausend Lumen, die eine Leuchte gerade abgibt. */
export const kraft = (l: Leuchte, prozent: number) => (l.lumen / 1000) * strom(prozent);

/* ------------------------------------------------------------------ */
/* Antippen                                                             */
/* ------------------------------------------------------------------ */

/** Abstand eines Punkts von einer Leuchte in Metern, bei einem Band von dessen Linie. */
export function abstand({ ort: [x, y], bis }: Pick<Stelle, 'ort' | 'bis'>, [px, py]: Punkt): number {
	const [dx, dy] = bis ? [bis[0] - x, bis[1] - y] : [0, 0];
	const lang = dx * dx + dy * dy;
	const t = lang ? Math.max(0, Math.min(1, ((px - x) * dx + (py - y) * dy) / lang)) : 0;
	return Math.hypot(px - x - dx * t, py - y - dy * t);
}
/** Welche Leuchte jemand meint, und welche Stelle davon. Sie hängen oft enger, als ein Finger breit ist: Es zählt die nächste. */
export function getroffen(l: Quelle[], p: Punkt, weit: number): { q: Quelle; stelle: number } | null {
	let [beste, d]: [{ q: Quelle; stelle: number } | null, number] = [null, weit];
	for (const q of l) {
		if (!q.leuchte.ort) continue;
		q.stellen.forEach((s, stelle) => {
			const n = abstand(s, p);
			if (n < d) [beste, d] = [{ q, stelle }, n];
		});
	}
	return beste;
}
