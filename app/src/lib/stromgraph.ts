/**
 * Aus einer Kurve werden Pfade: rein, damit sich prüfen lässt, dass keine
 * Spitze verschwindet (tests/strom.test.ts). Oben ist, was das Haus
 * abgibt, unten, was es holt. Gezeichnet wird in components/Stromgraph.svelte.
 */
import type { Kurve, Tag } from './strom';
import { achse } from './strom';
import { abstand_utc, uhrzeit } from './zeit';

/** Schrift der Achsen in Pixeln: Sie wächst mit der des Systems, aber nur von 11 bis 17. */
export const achsenschrift = () => Math.min(17, Math.max(11, 0.64 * parseFloat(getComputedStyle(document.documentElement).fontSize)));

const TAKTE = [300, 600, 900, 1800, 3600, 7200, 10_800, 14_400, 21_600];
const r1 = (n: number) => Math.round(n * 10) / 10;

export type Zeichnung = {
	b: number;
	h: number;
	/** Zeichenfläche ohne Beschriftung. */
	W: number;
	H: number;
	null_y: number;
	linie: string;
	flaeche: string;
	sonne: string;
	/** Gibt er ab, liegt die Linie oben wie die Sonne, lädt er, unten. */
	speicher: string;
	waagerecht: { y: number; text: string; null: boolean }[];
	senkrecht: { x: number; text: string }[];
	/** Watt nach Bildpunkt; positiv heißt aus dem Netz, also nach unten. */
	y: (watt: number) => number;
	x: (i: number) => number;
};

/** Zwischen Kurve und Beschriftung, und so viel mindestens dahinter. */
export const ABSTAND = 6;
/** Wie breit eine Beschriftung wird, in Schriftgrößen. Etwas großzügig: Jedes System hat eine andere Schrift, und messen ließe sie sich erst, wenn schon alles dasteht. */
const breite = (text: string) => [...text].reduce((s, z) => s + (({ ',': 0.3, '\u00a0': 0.3, k: 0.58, W: 1 })[z] ?? 0.64), 0);
/** Weniger ist Rauschen: Auch ein Speicher, der ruht, zieht ein paar Watt. */
const RUHT = 10;

/** `rand`: So viel Platz bleibt rechts für die Beschriftung. Braucht die längste mehr, bekommt sie ihn. */
export function zeichnen(k: Kurve, b: number, h: number, rand = 40, schrift = 11): Zeichnung {
	const { oben, unten, takt } = achse(k);
	const H = h - 20;
	const y = (watt: number) => ((oben + watt / 1000) / (oben + unten)) * H;

	const waagerecht = [];
	for (let kw = -Math.floor(oben / takt) * takt; kw <= unten + 1e-9; kw += takt) {
		const w = Math.round(kw * 100) / 100;
		waagerecht.push({ y: r1(y(w * 1000)), text: w === 0 ? '0' : `${Math.abs(w).toLocaleString('de-DE')}\u00a0kW`, null: w === 0 });
	}
	const W = Math.max(10, b - Math.max(rand, 2 * ABSTAND + Math.max(...waagerecht.map((z) => breite(z.text))) * schrift));
	const x = (i: number) => (k.n > 1 ? (i / (k.n - 1)) * W : 0);

	/* Netz: je Schritt kleinster und größter Wert, in der Reihenfolge, die zum Schritt davor passt. */
	const stuecke: [number, number][][] = [[]];
	let vor = 0;
	for (let i = 0; i < k.n; i++) {
		const [a, c] = [k.min[i], k.max[i]];
		if (a === null || c === null) {
			if (stuecke.at(-1)!.length) stuecke.push([]);
			continue;
		}
		const folge = a === c ? [a] : Math.abs(vor - a) < Math.abs(vor - c) ? [a, c] : [c, a];
		for (const w of folge) stuecke.at(-1)!.push([r1(x(i)), r1(y(w))]);
		vor = folge.at(-1)!;
	}
	const null_y = r1(y(0));
	const pfad = (p: [number, number][]) => p.map(([a, c], i) => `${i ? 'L' : 'M'}${a} ${c}`).join('');
	const voll = stuecke.filter((s) => s.length);
	const linie = voll.map(pfad).join('');
	const flaeche = voll.map((s) => `${pfad(s)}L${s.at(-1)![0]} ${null_y}L${s[0][0]} ${null_y}Z`).join('');

	/* Sonne und Speicher: auf der Null keine Linie, etwa nachts. */
	const ohne_null = (l: (number | null)[]) => {
		let [weg, offen] = ['', false];
		l.forEach((w, i) => {
			const da = w !== null && !!(w || l[i - 1] || l[i + 1]);
			if (da) weg += `${offen ? 'L' : 'M'}${r1(x(i))} ${r1(y(-w))}`;
			offen = da;
		});
		return weg;
	};
	const sonne = ohne_null(k.sonne.map((w) => w && Math.max(0, w)));
	const speicher = ohne_null((k.speicher ?? []).map((w) => w && (Math.abs(w) < RUHT ? 0 : w)));

	const dauer = k.n * k.schritt;
	const abstand = TAKTE.find((t) => (t / dauer) * W >= 58) ?? 21_600;
	// Damit die Striche auf vollen Stunden vor Ort liegen.
	const dazu = abstand_utc(k.start);
	const senkrecht = [];
	for (let t = Math.ceil((k.start + dazu) / abstand) * abstand - dazu; t < k.start + dauer; t += abstand) {
		const px = x((t - k.start) / k.schritt);
		// Am Rand stieße die Beschriftung an.
		if (px >= 16 && px <= W - 14) senkrecht.push({ x: r1(px), text: uhrzeit(new Date(t * 1000)) });
	}
	return { b, h, W, H, null_y, linie, flaeche, sonne, speicher, waagerecht, senkrecht, x, y };
}

type Stunde = { ab: string; bezug: number; einspeisung: number; sonne: number; entladen?: number; geladen?: number };
/** Eine Stunde in einem Satz: „Ab 07:00: 0,3 aus dem Netz, 1,2 Sonne“. Was fast nichts war, fehlt. */
export function stunde_satz(s: Stunde): string {
	const l = ([[s.bezug, 'aus dem Netz'], [s.einspeisung, 'ins Netz'], [s.sonne, 'Sonne'], [s.geladen ?? 0, 'geladen'], [s.entladen ?? 0, 'entladen']] as const).filter(([n]) => n >= 0.05).map(([n, was]) => `${n.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${was}`);
	return `Ab ${s.ab}: ${l.join(', ') || 'nichts'}`;
}

/** Bezug, Einspeisung, Sonne und Speicher je Stunde in kWh: dieselben Daten Stunde für Stunde, für VoiceOver. */
export function stunden(k: Kurve): Stunde[] {
	const l = new Map<number, Required<Omit<Stunde, 'ab'>>>();
	for (let i = 0; i < k.n; i++) {
		const [a, c] = [k.min[i], k.max[i]];
		const w = a === null || c === null ? 0 : (a + c) / 2;
		const s = Math.floor((k.start + i * k.schritt) / 3600) * 3600;
		const z = l.get(s) ?? { bezug: 0, einspeisung: 0, sonne: 0, entladen: 0, geladen: 0 };
		const akku = k.speicher?.[i] ?? 0;
		z.bezug += (Math.max(0, w) * k.schritt) / 3_600_000;
		z.einspeisung += (Math.max(0, -w) * k.schritt) / 3_600_000;
		z.sonne += ((k.sonne[i] ?? 0) * k.schritt) / 3_600_000;
		z.entladen += (Math.max(0, akku) * k.schritt) / 3_600_000;
		z.geladen += (Math.max(0, -akku) * k.schritt) / 3_600_000;
		l.set(s, z);
	}
	const schon = new Set<string>();
	return [...l].map(([s, z]) => {
		const zeit = uhrzeit(new Date(s * 1000));
		// Im Herbst ist es zweimal zwei Uhr, und jede Zeile braucht ihren eigenen Namen, sonst bricht die Seite ab.
		const ab = schon.has(zeit) ? `${zeit} Winterzeit` : zeit;
		schon.add(ab);
		return { ab, ...z };
	});
}

export type Balken = { tag: string; name: string; netz: { y: number; h: number }; selbst: { y: number; h: number }; ins_netz: { y: number; h: number }; werte: Tag };

/** Sieben Tage: unter der Null, was aus dem Netz kam, darüber die Sonne, geteilt in das, was im Haus blieb, und eingespeist. `luft`: Platz für die Zahl über dem höchsten Balken. */
export function balken(tage: Tag[], h: number, luft = 18): { null_y: number; balken: Balken[]; oben: number; unten: number } {
	const H = h - 22 - luft;
	const oben = Math.max(0.5, ...tage.map((t) => t.sonne ?? 0));
	const unten = Math.max(0.5, ...tage.map((t) => t.bezug));
	const je = H / (oben + unten);
	const null_y = luft + oben * je;
	const wochentag = new Intl.DateTimeFormat('de-DE', { weekday: 'short', timeZone: 'UTC' });
	return {
		null_y,
		oben,
		unten,
		balken: tage.map((t) => {
			const sonne = t.sonne ?? 0;
			const eingespeist = Math.min(t.einspeisung, sonne);
			const selbst = (sonne - eingespeist) * je;
			const ins_netz = eingespeist * je;
			return {
				tag: t.tag,
				name: wochentag.format(new Date(`${t.tag}T12:00:00Z`)).replace('.', ''),
				netz: { y: null_y + 1, h: Math.max(0, t.bezug * je - 1) },
				selbst: { y: null_y - selbst, h: Math.max(0, selbst - 1) },
				ins_netz: { y: null_y - selbst - ins_netz, h: Math.max(0, ins_netz - (selbst > 1 ? 2 : 1)) },
				werte: t
			};
		})
	};
}
