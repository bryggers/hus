/**
 * Wohin das Licht im Grundriss fällt. Ein Blatt wird zu einem Raster aus Feldern, jede
 * Leuchte zu einer Karte: wie hell sie bei voller Kraft jedes Feld macht. Wände halten auf,
 * offene Türen lassen durch. Danach ist es nur noch Zusammenzählen, und das geht in jedem
 * Bild. Rein und getestet; die Farben stehen in lib/lichtfarben.ts.
 */
import { huelle, type Punkt, type Rechteck } from './flaechen';
import type { Blatt } from './grundriss';

export type Raster = {
	/** Ecke oben links und Kantenlänge eines Felds, in Metern. */
	x: number;
	y: number;
	s: number;
	b: number;
	h: number;
	/** Welcher Raum hier liegt; -1: eine Wand, eine geschlossene Tür, ein Dach. */
	raum: Int16Array;
	/** Welches Rechteck eines Zimmers hier liegt: Innerhalb von einem sieht man von überall überallhin. `-1` im Freien, dort steht das Haus im Weg. */
	stueck: Int16Array;
	/** Fläche je Raum in m². `0` im Freien: Dort wirft nichts das Licht zurück. */
	flaeche: number[];
	/** Wandfelder am Rand des Bodens und bis zu vier Felder, aus denen sie sich ergeben. */
	saum: Int32Array;
	/** Wie weit es von hier nach links, rechts, oben und unten frei ist, höchstens acht Felder. */
	lauf: Uint8Array[];
	/** Je Raum einmal gerechnet: wie sich zurückgeworfenes Licht verteilt. */
	grund: Map<number, Karte>;
};

/** Feiner muss es nicht sein: Verläufe sind weich, und die Ränder liegen unter den Wänden. */
const FELD_MIN = 0.05;
/** Gröber nicht, sonst rutschte eine Innenwand zwischen zwei Feldern hindurch. */
const FELD_MAX = 0.065;
/** Mehr Felder hat kein Blatt, sonst hielte ein großes Grundstück den Browser an. Dann werden sie gröber. */
const FELDER = 250_000;
const SAUM = 3;

/** Die Felder, deren Mitte in einem Rechteck liegt. Räume ohne Wand dazwischen berühren sich, deshalb ein Zentimeter mehr. */
function felder_in(r: Pick<Raster, 'x' | 'y' | 's' | 'b' | 'h'>, [x, y, b, t]: Rechteck, f: (i: number) => void) {
	const von = (a: number, ab: number) => Math.max(0, Math.ceil((a - 0.01 - ab) / r.s - 0.5));
	const bis = (a: number, ab: number, n: number) => Math.min(n - 1, Math.floor((a + 0.01 - ab) / r.s - 0.5));
	for (let q = von(y, r.y); q <= bis(y + t, r.y, r.h); q++) for (let p = von(x, r.x); p <= bis(x + b, r.x, r.b); p++) f(q * r.b + p);
}

/** `offen` sagt, ob durch eine Öffnung gerade Licht fällt. */
export function raster(blatt: Blatt, offen: (o: Blatt['loecher'][number]) => boolean): Raster {
	const [x, y, breit, hoch] = blatt.rahmen;
	const s = Math.max(Math.min(FELD_MAX, Math.max(FELD_MIN, breit / 200)), Math.sqrt((breit * hoch) / FELDER));
	const [b, h] = [Math.max(1, Math.ceil(breit / s)), Math.max(1, Math.ceil(hoch / s))];
	const r: Raster = { x, y, s, b, h, raum: new Int16Array(b * h).fill(-1), stueck: new Int16Array(b * h).fill(-1), flaeche: [], saum: new Int32Array(), lauf: [], grund: new Map() };
	let stueck = 0;
	const legen = (feld: Rechteck, raum: number) => {
		const n = raum < 0 || !r.flaeche[raum] ? -1 : stueck++;
		felder_in(r, feld, (i) => ((r.raum[i] = raum), (r.stueck[i] = n)));
	};
	// Erst der Garten, dann, was darauf steht: samt Mauern im Weg, innen wieder frei.
	blatt.zimmer.forEach((z, i) => {
		r.flaeche.push(z.art === 'boden' ? 0 : z.feld.reduce((n, f) => n + f[2] * f[3], 0));
		if (z.art === 'boden') z.feld.forEach((f) => legen(f, i));
	});
	if (blatt.zimmer.some((z) => z.art === 'boden')) for (const z of blatt.zimmer) if (z.art !== 'boden') for (const [fx, fy, fb, ft] of z.feld) legen([fx - z.wand, fy - z.wand, fb + 2 * z.wand, ft + 2 * z.wand], -1);
	blatt.zimmer.forEach((z, i) => z.art === 'zimmer' && z.feld.forEach((f) => legen(f, i)));

	/* Ein Loch in der Wand gehört je zur Hälfte zu dem, was daneben liegt. */
	const loch: number[] = [];
	for (const o of blatt.loecher) if (offen(o)) felder_in(r, o.feld, (i) => r.raum[i] < 0 && loch.push(i));
	for (let rest = loch; rest.length; ) {
		const neu = rest.flatMap((i): [number, number][] => {
			const p = i % b;
			const n = [p > 0 ? i - 1 : -1, p < b - 1 ? i + 1 : -1, i - b, i + b].find((j) => j >= 0 && j < b * h && r.raum[j] >= 0);
			return n === undefined ? [] : [[i, r.raum[n]]];
		});
		if (!neu.length) break;
		for (const [i, q] of neu) r.raum[i] = q;
		rest = rest.filter((i) => r.raum[i] < 0);
	}

	r.lauf = laeufe(r);
	r.saum = saum(r);
	return r;
}

function laeufe({ b, h, raum }: Raster): Uint8Array[] {
	const [l, re, o, u] = Array.from({ length: 4 }, () => new Uint8Array(b * h));
	const weiter = (a: Uint8Array, i: number, j: number) => (raum[j] >= 0 ? Math.min(8, a[j] + 1) : 0);
	for (let i = 0; i < b * h; i++) {
		if (raum[i] < 0) continue;
		if (i % b) l[i] = weiter(l, i, i - 1);
		if (i >= b) o[i] = weiter(o, i, i - b);
	}
	for (let i = b * h - 1; i >= 0; i--) {
		if (raum[i] < 0) continue;
		if (i % b < b - 1) re[i] = weiter(re, i, i + 1);
		if (i < b * (h - 1)) u[i] = weiter(u, i, i + b);
	}
	return [l, re, o, u];
}

/** Der Boden reicht ein Stück unter die Wände, sonst bliebe beim Vergrößern an jeder ein dunkler Rand. */
function saum({ b, h, raum }: Raster): Int32Array {
	const da = new Uint8Array(b * h);
	for (let i = 0; i < raum.length; i++) if (raum[i] >= 0) da[i] = 1;
	const l: number[] = [];
	for (let n = 0; n < SAUM; n++) {
		const ab = l.length;
		for (let i = 0; i < b * h; i++) {
			if (da[i]) continue;
			const p = i % b;
			const links = p > 0 && da[i - 1] ? i - 1 : -1;
			const rechts = p < b - 1 && da[i + 1] ? i + 1 : -1;
			const oben = i >= b && da[i - b] ? i - b : -1;
			const unten = i < b * (h - 1) && da[i + b] ? i + b : -1;
			const eins = links >= 0 ? links : rechts >= 0 ? rechts : oben >= 0 ? oben : unten;
			if (eins >= 0) l.push(i, links >= 0 ? links : eins, rechts >= 0 ? rechts : eins, oben >= 0 ? oben : eins, unten >= 0 ? unten : eins);
		}
		for (let j = ab; j < l.length; j += 5) da[l[j]] = 1;
	}
	return Int32Array.from(l);
}

/* ------------------------------------------------------------------ */
/* Eine Leuchte                                                         */
/* ------------------------------------------------------------------ */

/** Von hier leuchtet es: ein Punkt, mit `bis` ein Band. */
export type Stelle = { ort: Punkt; bis?: Punkt; /** So weit reicht der Schein, in Metern. */ weite: number };
/** Was 1000 Lumen von dort auf jedes Feld bringen, `1` ist gut hell. Nur der Ausschnitt, in dem etwas ankommt. */
export type Karte = { x: number; y: number; b: number; h: number; e: Float32Array };

/** So viele Lux sind im Bild `1`. Der Abend bei einer Familie liegt um 100, ein Büro bei 500. */
const LUX = 230;
/** Was die Wände zurückwerfen: Damit wird der ganze Raum umso heller, je mehr zusammen an ist. */
const ZURUECK = 0.45;
/** Eine Leuchte ist kein Punkt. Von mehreren Stellen dicht beieinander werden die Schatten weich. */
const PROBEN = 6;
const LAMPE = 0.14;
const STRAHLEN = 256;

/** Wie der Schein mit dem Abstand abnimmt: innen 1, bei `t = 1` gerade nicht mehr zu sehen. */
export function abfall(t: number): number {
	if (t >= 1) return 0;
	const q = 1 - t * t;
	return (q * q) / (1 + 7 * t * t);
}
/** Was davon auf der Ebene ankommt, für eine Weite von 1. */
const UNTER = Array.from({ length: 400 }, (_, i) => (i + 0.5) / 400).reduce((n, t) => n + (abfall(t) * 2 * Math.PI * t) / 400, 0);

/**
 * Von wo aus sie wirklich leuchtet. Steht sie frei, dort, auch in einem anderen Raum als dem,
 * zu dem sie in Home Assistant gehört. Hängt sie an der Wand oder unterm Dachüberstand, von der
 * nächsten freien Stelle aus, möglichst im eigenen Raum.
 */
function ins_freie(r: Raster, p: Punkt, raum: number): Punkt | null {
	if (r.raum[feld_bei(r, p)] >= 0) return p;
	const [cx, cy, n] = [Math.floor((p[0] - r.x) / r.s), Math.floor((p[1] - r.y) / r.s), Math.ceil(1.5 / r.s)];
	let [beste, d]: [Punkt | null, number] = [null, Infinity];
	for (let y = Math.max(0, cy - n); y <= Math.min(r.h - 1, cy + n); y++) {
		for (let x = Math.max(0, cx - n); x <= Math.min(r.b - 1, cx + n); x++) {
			const wo = r.raum[y * r.b + x];
			if (wo < 0) continue;
			// Ein fremder Raum zählt erst, wenn der eigene nirgends in der Nähe ist.
			const q = (x - cx) ** 2 + (y - cy) ** 2 + (wo === raum ? 0 : 1e6);
			if (q < d) [beste, d] = [[r.x + (x + 0.5) * r.s, r.y + (y + 0.5) * r.s], q];
		}
	}
	return beste;
}

/** Wie weit man von einer Stelle aus in jede Richtung sieht, in Metern. */
function sicht(r: Raster, [px, py]: Punkt, weit: number): Float32Array {
	const l = new Float32Array(STRAHLEN);
	const n = Math.ceil((weit / r.s) * 2);
	for (let i = 0; i < STRAHLEN; i++) {
		const w = (i / STRAHLEN) * 2 * Math.PI;
		const dx = Math.cos(w) * 0.5;
		const dy = Math.sin(w) * 0.5;
		let x = (px - r.x) / r.s;
		let y = (py - r.y) / r.s;
		let k = 0;
		for (; k < n; k++) {
			x += dx;
			y += dy;
			if (x < 0 || y < 0 || x >= r.b || y >= r.h || r.raum[(y | 0) * r.b + (x | 0)] < 0) break;
		}
		l[i] = k * 0.5 * r.s;
	}
	return l;
}

/** `raum` ist die Stelle des Raums in `blatt.zimmer`, zu dem sie gehört. */
export function karte(r: Raster, { ort, bis, weite }: Stelle, raum: number): Karte {
	const lang = bis ? Math.hypot(bis[0] - ort[0], bis[1] - ort[1]) : 0;
	const n = lang > 0.2 ? Math.max(2, Math.round(lang / 0.35)) : 1;
	const stellen = Array.from({ length: n }, (_, i): Punkt => {
		const t = n === 1 ? 0 : (i + 0.5) / n;
		return bis ? [ort[0] + (bis[0] - ort[0]) * t, ort[1] + (bis[1] - ort[1]) * t] : ort;
	}).flatMap((p) => {
		const q = ins_freie(r, p, raum);
		return q ? [q] : [];
	});
	if (!stellen.length) return { x: 0, y: 0, b: 0, h: 0, e: new Float32Array() };
	const wo = r.raum[feld_bei(r, stellen[0])];

	const [ux, uy, ub, uh] = huelle(stellen.map(([x, y]): Rechteck => [x - weite, y - weite, 2 * weite, 2 * weite]));
	const x0 = Math.max(0, Math.floor((ux - r.x) / r.s) - 1);
	const y0 = Math.max(0, Math.floor((uy - r.y) / r.s) - 1);
	const b = Math.max(1, Math.min(r.b, Math.ceil((ux + ub - r.x) / r.s) + 1) - x0);
	const h = Math.max(1, Math.min(r.h, Math.ceil((uy + uh - r.y) / r.s) + 1) - y0);
	const e = new Float32Array(b * h);
	// Derselbe Lichtstrom verteilt sich über den ganzen Schein: Reicht er weiter, ist er innen schwächer.
	const spitze = 1000 / (UNTER * weite * weite) / LUX / stellen.length;
	const wie_oft = n > 1 ? 3 : PROBEN;
	for (const [sx, sy] of stellen) {
		const eigenes = r.stueck[feld_bei(r, [sx, sy])];
		/** Erst, wenn der Schein über das eigene Stück hinausreicht: Darin sieht man ohnehin alles. */
		let quellen: { x: number; y: number; weit: Float32Array }[] | undefined;
		const holen = () => {
			const l = Array.from({ length: wie_oft }, (_, i): Punkt => [sx + Math.cos((i / wie_oft) * 2 * Math.PI) * LAMPE, sy + Math.sin((i / wie_oft) * 2 * Math.PI) * LAMPE]).filter((p) => r.raum[feld_bei(r, p)] >= 0);
			return (l.length ? l : [[sx, sy] as Punkt]).map((p) => ({ x: p[0], y: p[1], weit: sicht(r, p, weite + LAMPE) }));
		};
		// Ohne Listen in den Schleifen: Safari legt sonst für jedes Feld welche an.
		for (let y = 0; y < h; y++) {
			const my = r.y + (y0 + y + 0.5) * r.s;
			const qy = (my - sy) * (my - sy);
			if (qy >= weite * weite) continue;
			for (let x = 0; x < b; x++) {
				const i = (y0 + y) * r.b + x0 + x;
				if (r.raum[i] < 0) continue;
				const mx = r.x + (x0 + x + 0.5) * r.s;
				const q = (mx - sx) * (mx - sx) + qy;
				if (q >= weite * weite) continue;
				let da = 1;
				if (eigenes < 0 || r.stueck[i] !== eigenes) {
					quellen ??= holen();
					let n = 0;
					for (let j = 0; j < quellen.length; j++) {
						const p = quellen[j];
						const dx = mx - p.x;
						const dy = my - p.y;
						const weit = p.weit[Math.round((Math.atan2(dy, dx) / (2 * Math.PI) + 1) * STRAHLEN) % STRAHLEN] + r.s;
						if (dx * dx + dy * dy <= weit * weit) n++;
					}
					da = n / quellen.length;
				}
				if (da) e[y * b + x] += spitze * abfall(Math.sqrt(q) / weite) * da;
			}
		}
	}
	const k: Karte = { x: x0, y: y0, b, h, e };
	glaetten(r, k);
	return mit_grund(r, k, wo);
}

const feld_bei = (r: Raster, [x, y]: Punkt) => Math.min(r.h - 1, Math.max(0, Math.floor((y - r.y) / r.s))) * r.b + Math.min(r.b - 1, Math.max(0, Math.floor((x - r.x) / r.s)));

/** Schattenkanten liegen auf dem Raster und wären Treppen: zweimal mit den Nachbarn mitteln, nie über eine Wand. */
function glaetten(r: Raster, k: Karte) {
	for (const quer of [true, false, true, false]) {
		const neu = new Float32Array(k.e.length);
		const [d, grenze] = quer ? [1, k.b] : [k.b, k.h];
		const [vor, nach] = quer ? [r.lauf[0], r.lauf[1]] : [r.lauf[2], r.lauf[3]];
		for (let y = 0; y < k.h; y++) {
			for (let x = 0; x < k.b; x++) {
				const g = (k.y + y) * r.b + k.x + x;
				if (r.raum[g] < 0) continue;
				const i = y * k.b + x;
				const stelle = quer ? x : y;
				const m = k.e[i];
				neu[i] = (2 * m + (stelle > 0 && vor[g] ? k.e[i - d] : m) + (stelle < grenze - 1 && nach[g] ? k.e[i + d] : m)) / 4;
			}
		}
		k.e = neu;
	}
}

/** Dazu, was die Wände zurückwerfen. Im Freien nichts. */
function mit_grund(r: Raster, k: Karte, raum: number): Karte {
	if (!r.flaeche[raum]) return k;
	const g = grund_von(r, raum);
	const kraft = (1000 / r.flaeche[raum] / LUX) * ZURUECK;
	const [x0, y0] = [Math.min(k.x, g.x), Math.min(k.y, g.y)];
	const [b, h] = [Math.max(k.x + k.b, g.x + g.b) - x0, Math.max(k.y + k.h, g.y + g.h) - y0];
	const e = new Float32Array(b * h);
	for (const [t, mal] of [[g, kraft], [k, 1]] as const) {
		for (let y = 0; y < t.h; y++) {
			const [von, nach] = [y * t.b, (t.y - y0 + y) * b + t.x - x0];
			for (let x = 0; x < t.b; x++) e[nach + x] += t.e[von + x] * mal;
		}
	}
	return { x: x0, y: y0, b, h, e };
}

/** Schrittweiten beim Verteilen, und wie weit es damit höchstens kommt. */
const SCHRITTE = [8, 4, 2, 1, 8, 4, 2, 1];
const WEIT = SCHRITTE.reduce((n, k) => n + k, 0);
/** Im Raum überall gleich, durch offene Türen läuft es weich aus: erst in großen, dann in kleinen Schritten, nie durch eine Wand. */
function grund_von(r: Raster, raum: number): Karte {
	const da = r.grund.get(raum);
	if (da) return da;
	let [x0, y0, x1, y1] = [r.b, r.h, -1, -1];
	for (let i = 0; i < r.raum.length; i++) {
		if (r.raum[i] !== raum) continue;
		const [x, y] = [i % r.b, (i / r.b) | 0];
		if (x < x0) x0 = x;
		if (x > x1) x1 = x;
		if (y < y0) y0 = y;
		if (y > y1) y1 = y;
	}
	[x0, y0] = [Math.max(0, x0 - WEIT), Math.max(0, y0 - WEIT)];
	const [b, h] = [Math.max(0, Math.min(r.b, x1 + WEIT + 1) - x0), Math.max(0, Math.min(r.h, y1 + WEIT + 1) - y0)];
	let [von, nach] = [new Float32Array(b * h), new Float32Array(b * h)];
	for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) if (r.raum[(y0 + y) * r.b + x0 + x] === raum) von[y * b + x] = 1;
	const [links, rechts, oben, unten] = r.lauf;
	for (const k of SCHRITTE) {
		for (const quer of [true, false]) {
			const [zurueck, vor, d] = quer ? [links, rechts, k] : [oben, unten, k * b];
			for (let y = 0; y < h; y++) {
				for (let x = 0; x < b; x++) {
					const g = (y0 + y) * r.b + x0 + x;
					if (r.raum[g] < 0) continue;
					const i = y * b + x;
					const m = von[i];
					// Am Rand des Ausschnitts kommt nichts mehr an, dort zählt das eigene Feld.
					const p = quer ? x >= k : y >= k;
					const q = quer ? x < b - k : y < h - k;
					nach[i] = (m + (p && zurueck[g] >= k ? von[i - d] : m) + (q && vor[g] >= k ? von[i + d] : m)) / 3;
				}
			}
			[von, nach] = [nach, von];
		}
	}
	const karte = { x: x0, y: y0, b, h, e: von };
	r.grund.set(raum, karte);
	return karte;
}

/* ------------------------------------------------------------------ */
/* Alle zusammen                                                        */
/* ------------------------------------------------------------------ */

/**
 * Zählt zusammen: je Karte, wie viel tausend Lumen gerade von dort kommen. Drinnen addiert es sich,
 * dort soll man sehen, wie viel an ist. Im Freien laufen zwei Scheine ineinander: Wandleuchten hängen
 * an einer Hausecke oft dicht beieinander, und zwei gleiche gäben sonst einen grellen Fleck.
 */
export function zaehlen(r: Raster, l: { karte: Karte; anteil: number }[]): Float32Array {
	const e = new Float32Array(r.b * r.h);
	const frei = r.flaeche.includes(0);
	for (const { karte: k, anteil } of l) {
		if (!anteil) continue;
		for (let y = 0; y < k.h; y++) {
			const [von, nach] = [y * k.b, (k.y + y) * r.b + k.x];
			for (let x = 0; x < k.b; x++) {
				const n = k.e[von + x] * anteil;
				e[nach + x] += frei && r.flaeche[r.raum[nach + x]] === 0 ? n * n : n;
			}
		}
	}
	if (frei) for (let i = 0; i < e.length; i++) if (e[i] && r.flaeche[r.raum[i]] === 0) e[i] = Math.sqrt(e[i]);
	for (let i = 0; i < r.saum.length; i += 5) e[r.saum[i]] = (e[r.saum[i + 1]] + e[r.saum[i + 2]] + e[r.saum[i + 3]] + e[r.saum[i + 4]]) / 4;
	return e;
}

/** Wie hell es in einem Rechteck im Mittel ist. Wände zählen nicht. */
export function mittel(r: Raster, e: Float32Array, feld: Rechteck): number {
	let [n, summe] = [0, 0];
	felder_in(r, feld, (i) => {
		if (r.raum[i] < 0) return;
		n++;
		summe += e[i];
	});
	return n ? summe / n : 0;
}

/** Wie viel tausend Lumen es direkt unter einer Lampe so hell machen, deren Schein so weit reicht. */
export const kraft_darunter = (e: number, weite: number) => (e * UNTER * weite * weite * LUX) / 1000;
/** Wie viel tausend Lumen einen Raum dieser Fläche im Mittel so hell machen. */
export const kraft_fuer = (e: number, flaeche: number) => (e * flaeche * LUX) / 1000 / (1 + ZURUECK);

/** Aus Prozent wird Licht. Halb gedimmt ist deutlich weniger als halb so viel, wie bei den Lampen selbst. */
export const strom = (prozent: number) => Math.min(1, Math.max(0, prozent / 100)) ** 1.25;
