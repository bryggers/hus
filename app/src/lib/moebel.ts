/**
 * Möbel von oben, wie im Bauplan, in Metern. Jedes Stück liegt mit der Rückseite
 * oben (y = 0) und der linken Kante bei x = 0; gedreht wird es beim Zeichnen
 * (components/Blatt.svelte). Welche Möbel in ein Zimmer gehören, das der Plan
 * nicht einrichtet, steht unten. Rein und getestet.
 */

export type Teil = {
	d: string;
	/** Ohne Angabe eine Fläche mit Rand. `hell`: in der Farbe des Bodens. `voll`: kräftig. `strich`, `fein`: nur die Linie. `gedacht`: gestrichelt, was über einem ist. `wand`: wie gemauert. `wasser`: im Garten. `rahmen`: der um ein Solarmodul. `scheibe`: am Ofen, mit `glanz` darauf; heizt er, mit `stab` und `hof`. `akku`, `blitz`: an der USV. */
	wie?: 'hell' | 'voll' | 'strich' | 'fein' | 'gedacht' | 'wand' | 'wasser' | 'rahmen' | 'scheibe' | 'glanz' | 'stab' | 'hof' | 'akku' | 'blitz';
	/** Zu welchem Ofen das gehört. Im `doppelofen` ist 0 der obere. */
	nr?: number;
};

const z = (n: number) => Math.round(n * 1000) / 1000;
/** Rechteck, auf Wunsch mit runden Ecken. */
const k = (x: number, y: number, b: number, t: number, r = 0): string => {
	const q = Math.min(r, b / 2, t / 2);
	return q > 0
		? `M${z(x + q)} ${z(y)}h${z(b - 2 * q)}a${z(q)} ${z(q)} 0 0 1 ${z(q)} ${z(q)}v${z(t - 2 * q)}a${z(q)} ${z(q)} 0 0 1 ${z(-q)} ${z(q)}h${z(2 * q - b)}a${z(q)} ${z(q)} 0 0 1 ${z(-q)} ${z(-q)}v${z(2 * q - t)}a${z(q)} ${z(q)} 0 0 1 ${z(q)} ${z(-q)}z`
		: `M${z(x)} ${z(y)}h${z(b)}v${z(t)}h${z(-b)}z`;
};
const o = (x: number, y: number, rx: number, ry = rx): string => `M${z(x - rx)} ${z(y)}a${z(rx)} ${z(ry)} 0 1 1 ${z(2 * rx)} 0a${z(rx)} ${z(ry)} 0 1 1 ${z(-2 * rx)} 0z`;
const von_bis = (n: number, f: (i: number) => string) => Array.from({ length: Math.max(0, n) }, (_, i) => f(i)).join('');
/** In wie viele gleiche Stücke eine Länge zerfällt. */
const stueck = (laenge: number, je: number) => Math.max(1, Math.round(laenge / je));

const stuhl = (x: number, y: number, lehne_unten: boolean): Teil[] => [
	{ d: k(x - 0.21, y, 0.42, 0.44, 0.1) },
	{ d: lehne_unten ? `M${z(x - 0.17)} ${z(y + 0.37)}h.34` : `M${z(x - 0.17)} ${z(y + 0.07)}h.34`, wie: 'strich' }
];
const kissen = (x: number, y: number, b: number): Teil => ({ d: k(x, y, b, 0.36, 0.08), wie: 'hell' });
/** Eine Krone von oben: ein Rand aus Bögen. */
const laub = (m: number, r: number, bogen = 9): string => {
	const p = (i: number) => `${z(m + Math.cos((i * 2 * Math.PI) / bogen) * r * 0.86)} ${z(m + Math.sin((i * 2 * Math.PI) / bogen) * r * 0.86)}`;
	return `M${p(0)}${von_bis(bogen, (i) => `A${z(r * 0.34)} ${z(r * 0.34)} 0 0 1 ${p(i + 1)}`)}z`;
};

type Zeichner = (b: number, t: number) => Teil[];
/** Fronten: eine Linie vorn und eine je Tür. */
const kasten_mit = (je: number): Zeichner => (b, t) => {
	const n = stueck(b, je);
	return [{ d: k(0, 0, b, t, 0.02) }, { d: `M0 ${z(t - 0.05)}h${z(b)}` + von_bis(n - 1, (i) => `M${z((b / n) * (i + 1))} ${z(t - 0.05)}v.05`), wie: 'fein' }];
};
/** Stühle an beiden Längsseiten, sie stehen über das Maß hinaus. */
const tisch: Zeichner = (b, t) => {
	const n = Math.max(1, Math.floor((b - 0.1) / 0.62));
	const bei = (i: number) => (b / n) * (i + 0.5);
	return [...Array.from({ length: n }, (_, i) => [...stuhl(bei(i), -0.32, false), ...stuhl(bei(i), t - 0.12, true)]).flat(), { d: k(0, 0, b, t, 0.05) }];
};

/**
 * Ein Ofen von vorn, denn von oben sähe man nur den Schrank: nach hinten umgelegt, der Griff zur Wand,
 * die Scheibe davor. So liegt bei zweien übereinander der obere an der Wand, egal an welcher.
 */
const ofen = (y: number, b: number, h: number, nr: number): Teil[] => {
	const [sx, sy, sb, sh] = [b * 0.12, y + h * 0.385, b * 0.76, h * 0.485];
	const spiegelt = (x: number) => `M${z(sx + x)} ${z(sy + sh * 0.83)}l${z(sh * 0.48)} ${z(-sh * 0.66)}`;
	return [
		// Der Schein endet an der Wand dahinter.
		{ d: o(b / 2, sy + sh / 2, sb / 2 + 0.14, sy - y + sh / 2), wie: 'hof', nr },
		{ d: k(sx, sy, sb, sh, 0.035), wie: 'scheibe', nr },
		{ d: spiegelt(0.06) + spiegelt(0.13), wie: 'glanz', nr },
		{ d: [0.28, 0.72].map((i) => `M${z(sx + 0.06)} ${z(sy + sh * i)}h${z(sb - 0.12)}`).join(''), wie: 'stab', nr },
		{ d: `M${z(b * 0.2)} ${z(y + h * 0.2)}h${z(b * 0.6)}`, wie: 'strich' }
	];
};

const becken: Zeichner = (b, t) => [{ d: k(0, 0, b, t, 0.05), wie: 'hell' }, { d: k(b * 0.5, 0.06, b * 0.44, t - 0.12, 0.07) + von_bis(4, (i) => `M${z(b * 0.08 + i * b * 0.1)} .1v${z(t - 0.2)}`), wie: 'fein' }];
const platten: Zeichner = (b, t) => [{ d: k(0, 0, b, t, 0.04), wie: 'hell' }, { d: o(b * 0.28, t * 0.28, b * 0.15) + o(b * 0.73, t * 0.28, b * 0.12) + o(b * 0.28, t * 0.73, b * 0.12) + o(b * 0.73, t * 0.73, b * 0.15), wie: 'fein' }];
/** Ein Stück auf einem anderen. */
const darauf = (l: Teil[], x: number, y: number): Teil[] => l.map((t) => ({ ...t, d: t.d.replace(/M(-?[\d.]+) (-?[\d.]+)/g, (_, a: string, b: string) => `M${z(Number(a) + x)} ${z(Number(b) + y)}`) }));

const ZEICHNER = {
	/* --- Schlafen --- */
	bett: (b, t) => [{ d: k(0, 0, b, t, 0.06) }, kissen(0.12, 0.1, b - 0.24), { d: `M0 .62h${z(b)}M${z(b - 0.42)} .62l.42 .42`, wie: 'fein' }],
	doppelbett: (b, t) => [
		{ d: k(0, 0, b, t, 0.06) },
		kissen(0.12, 0.1, b / 2 - 0.2),
		kissen(b / 2 + 0.08, 0.1, b / 2 - 0.2),
		{ d: `M0 .62h${z(b)}M${z(b / 2)} .62V${z(t)}M.42 .62l-.42 .42M${z(b - 0.42)} .62l.42 .42`, wie: 'fein' }
	],
	nachttisch: (b, t) => [{ d: k(0, 0, b, t, 0.03) }, { d: o(b / 2, t / 2, 0.12), wie: 'hell' }],
	/** Kleiderstange mit Bügeln. */
	schrank: (b, t) => [
		{ d: k(0, 0, b, t, 0.02) },
		{ d: `M.08 ${z(t / 2)}h${z(b - 0.16)}` + von_bis(Math.floor((b - 0.2) / 0.16), (i) => `M${z(0.16 + i * 0.16)} ${z(t * 0.26)}l${i % 3 === 1 ? '.03' : '-.02'} ${z(t * 0.48)}`), wie: 'fein' }
	],
	regal: (b, t) => [{ d: k(0, 0, b, t, 0.02) }, { d: von_bis(stueck(b, 0.4) - 1, (i) => `M${z((b / stueck(b, 0.4)) * (i + 1))} 0v${z(t)}`), wie: 'fein' }],
	kommode: kasten_mit(0.5),
	sideboard: kasten_mit(0.72),
	garderobe: (b, t) => [{ d: k(0, 0, b, t, 0.02) }, { d: von_bis(stueck(b, 0.2), (i) => o((b / stueck(b, 0.2)) * (i + 0.5), t * 0.6, 0.035)), wie: 'fein' }],

	/* --- Wohnen und arbeiten --- */
	schreibtisch: (b, t) => [
		{ d: k(b / 2 - 0.25, t - 0.1, 0.5, 0.46, 0.14) },
		{ d: `M${z(b / 2 - 0.18)} ${z(t + 0.28)}h.36`, wie: 'strich' },
		{ d: k(0, 0, b, t, 0.03) },
		{ d: k(b / 2 - 0.3, 0.12, 0.6, 0.06, 0.02), wie: 'voll' },
		{ d: k(b / 2 - 0.22, 0.38, 0.44, 0.14, 0.03), wie: 'hell' }
	],
	sofa: (b, t) => {
		const n = stueck(b - 0.32, 0.7);
		const je = (b - 0.32) / n;
		return [{ d: k(0, 0, b, t, 0.12) }, { d: von_bis(n, (i) => k(0.16 + i * je + 0.015, 0.22, je - 0.03, t - 0.26, 0.06)), wie: 'hell' }];
	},
	/** Über Eck: die Lehne oben und links. */
	ecksofa: (b, t) => {
		const s = 0.88;
		const [n, m] = [stueck(b - s, 0.72), stueck(t - s, 0.72)];
		const [je, js] = [(b - s - 0.1) / n, (t - s - 0.1) / m];
		return [
			{ d: `M.12 0H${z(b - 0.12)}a.12 .12 0 0 1 .12 .12V${z(s - 0.12)}a.12 .12 0 0 1 -.12 .12H${s}V${z(t - 0.12)}a.12 .12 0 0 1 -.12 .12H.12a.12 .12 0 0 1 -.12 -.12V.12a.12 .12 0 0 1 .12 -.12z` },
			{ d: k(0.22, 0.22, s - 0.25, s - 0.25, 0.06) + von_bis(n, (i) => k(s + i * je, 0.22, je - 0.03, s - 0.27, 0.06)) + von_bis(m, (i) => k(0.22, s + i * js, s - 0.27, js - 0.03, 0.06)), wie: 'hell' }
		];
	},
	/** Die Lehne steht an der Seite mit der Wand. */
	stuhl: (b, t) => [{ d: k(0, 0, b, t, 0.1) }, { d: `M${z(b * 0.1)} .07h${z(b * 0.8)}`, wie: 'strich' }],
	sessel: (b, t) => [{ d: k(0, 0, b, t, 0.14) }, { d: k(0.16, 0.2, b - 0.32, t - 0.26, 0.08), wie: 'hell' }],
	couchtisch: (b, t) => [{ d: k(0, 0, b, t, 0.05) }, { d: k(0.07, 0.07, b - 0.14, t - 0.14, 0.03), wie: 'fein' }],
	esstisch: tisch,
	/** Acht Stangen mit elf Figuren je Seite. Die Griffe stehen an den langen Seiten über und zählen zum Maß. */
	kicker: (b, t) => {
		const [u, f] = [Math.min(0.12, t * 0.15), Math.min(0.065, t * 0.08)];
		const [oben, hoch] = [u + t * 0.07, t * 0.86 - 2 * u];
		const x = (i: number) => z(b * (0.115 + i * 0.11));
		return [
			{ d: von_bis(8, (i) => `M${x(i)} ${z([0, 1, 3, 5].includes(i) ? u * 0.25 : t - u)}v${z(u * 0.75)}`), wie: 'strich' },
			{ d: k(0, u, b, t - 2 * u, 0.05) },
			{ d: k(b * 0.06, oben, b * 0.88, hoch, 0.02), wie: 'hell' },
			{ d: von_bis(8, (i) => `M${x(i)} ${z(u)}V${z(t - u)}`), wie: 'fein' },
			{ d: [1, 2, 3, 5, 5, 3, 2, 1].map((n, i) => von_bis(n, (j) => k(x(i) - f / 2, oben + (hoch / n) * (j + 0.5) - f * 0.4, f, f * 0.8))).join(''), wie: 'voll' }
		];
	},
	fernseher: (b) => [{ d: k(0, 0.02, b, 0.08, 0.02), wie: 'voll' }],
	pflanze: (b) => [{ d: laub(b / 2, b / 2, 7) }, { d: o(b / 2, b / 2, b * 0.1), wie: 'voll' }],
	kaminofen: (b, t) => [{ d: k(0, 0, b, t, 0.05), wie: 'voll' }, { d: o(b / 2, t / 2, Math.min(b, t) * 0.26), wie: 'hell' }],
	schornstein: (b, t) => [{ d: k(0, 0, b, t), wie: 'wand' }, { d: o(b / 2, t / 2, Math.min(b, t) * 0.27), wie: 'hell' }],

	/* --- Küche --- */
	zeile: (b, t) => [{ d: k(0, 0, b, t) }],
	hochschrank: (b, t) => [{ d: k(0, 0, b, t) }, { d: `M0 0L${z(b)} ${z(t)}`, wie: 'fein' }],
	kuehlschrank: (b, t) => [{ d: k(0, 0, b, t) }, { d: `M0 ${z(t - 0.08)}h${z(b)}M${z(b / 2)} .14v.3M${z(b / 2 - 0.13)} .215l.26 .15M${z(b / 2 + 0.13)} .215l-.26 .15`, wie: 'fein' }],
	backofen: (b, t) => [{ d: k(0, 0, b, t) }, ...ofen(0, b, t, 0)],
	/** Zwei übereinander: der obere an der Wand, der untere davor. */
	doppelofen: (b, t) => [{ d: `${k(0, 0, b, t)}M0 ${z(t / 2)}h${z(b)}` }, ...ofen(0, b, t / 2, 0), ...ofen(t / 2, b, t / 2, 1)],
	spuelmaschine: (b, t) => [{ d: k(0, 0, b, t) }, { d: k(0.08, 0.08, b - 0.16, t - 0.2, 0.06), wie: 'hell' }, { d: `M${z(b / 2 - 0.14)} ${z(t / 2 - 0.03)}h.28M${z(b / 2)} ${z(t / 2 - 0.17)}v.28`, wie: 'fein' }],
	/** Abtropffläche links, Becken rechts. */
	spuele: becken,
	kochfeld: platten,
	/** Ein Kochfeld mit Abzug in der Mitte: links und rechts zwei Zonen, vorn die Tasten. */
	muldenluefter: (b, t) => [
		{ d: k(0, 0, b, t, 0.04), wie: 'hell' },
		{ d: [0.086, 0.652].map((x) => `${k(b * x, t * 0.08, b * 0.262, t * 0.73)}M${z(b * x)} ${z(t * 0.445)}h${z(b * 0.262)}`).join('') + `M${z(b * 0.42)} ${z(t * 0.9)}h${z(b * 0.16)}`, wie: 'fein' },
		{ d: k(b * 0.455, t * 0.12, b * 0.09, t * 0.65, 0.03), wie: 'voll' }
	],
	/** Ein Kaffeevollautomat: hinten Wasser und Bohnen, vorn unter dem Auslauf eine Tasse. */
	kaffeemaschine: (b, t) => {
		const [x, y, r] = [b * 0.42, t * 0.71, b * 0.26];
		const henkel = `M${z(x + r * 0.6)} ${z(y - r * 0.55)}C${z(x + r * 2)} ${z(y - r * 0.75)} ${z(x + r * 2)} ${z(y + r * 0.75)} ${z(x + r * 0.6)} ${z(y + r * 0.55)}`;
		return [{ d: k(0, 0, b, t, 0.04) }, { d: `M0 ${z(t * 0.4)}h${z(b)}${henkel}`, wie: 'fein' }, { d: o(x, y, r), wie: 'hell' }];
	},
	/** Eine ganze Zeile mit Spüle und Kochfeld. */
	kuechenzeile: (b, t) => [{ d: k(0, 0, b, t) }, ...darauf(becken(0.9, t - 0.12), 0.12, 0.06), ...darauf(platten(0.52, t - 0.1), b - 0.72, 0.05)],

	/* --- Bad --- */
	wc: (b, t) => [
		{ d: `M${z(b * 0.1)} 0H${z(b * 0.9)}L${z(b)} ${z(t * 0.42)}V${z(t - b / 2)}a${z(b / 2)} ${z(b / 2)} 0 0 1 ${z(-b)} 0V${z(t * 0.42)}z` },
		{ d: o(b / 2, t * 0.56, b * 0.31, t * 0.27), wie: 'hell' }
	],
	waschbecken: (b, t) => [{ d: `M0 0H${z(b)}V${z(t * 0.5)}a${z(b / 2)} ${z(t * 0.5)} 0 0 1 ${z(-b)} 0z` }, { d: o(b / 2, t * 0.53, b * 0.37, t * 0.32), wie: 'hell' }],
	dusche: (b, t) => [{ d: k(0, 0, b, t, 0.03) }, { d: `M.06 .06L${z(b - 0.06)} ${z(t - 0.06)}M${z(b - 0.06)} .06L.06 ${z(t - 0.06)}`, wie: 'fein' }, { d: o(b / 2, t / 2, 0.07), wie: 'hell' }],
	/** Der Ablauf am rechten Ende. */
	wanne: (b, t) => [{ d: k(0, 0, b, t, 0.04) }, { d: k(0.08, 0.08, b - 0.16, t - 0.16, (t - 0.16) / 2.2), wie: 'hell' }, { d: o(b - 0.32, t / 2, 0.035), wie: 'fein' }],
	vorwand: (b, t) => [{ d: k(0, 0, b, t), wie: 'wand' }],

	/* --- Technik --- */
	waschmaschine: (b, t) => [{ d: k(0, 0, b, t, 0.05) }, { d: o(b / 2, t / 2, b * 0.3), wie: 'hell' }, { d: o(b / 2, t / 2, b * 0.16), wie: 'fein' }],
	trockner: (b, t) => [{ d: k(0, 0, b, t, 0.05) }, { d: o(b / 2, t / 2, b * 0.3), wie: 'hell' }, { d: von_bis(3, (i) => `M${z(b * (0.36 + i * 0.14))} ${z(t * 0.4)}q.05 ${z(t * 0.05)} 0 ${z(t * 0.1)}t0 ${z(t * 0.1)}`), wie: 'fein' }],
	speicher: (b, t) => [{ d: k(0, 0, b, t, 0.16) }, { d: o(b / 2, t / 2, Math.min(b, t) * 0.3), wie: 'fein' }],
	/** Hängt an der Wand: der Kasten, vorn die Welle. */
	wechselrichter: (b, t) => [{ d: k(0, 0, b, t, 0.03) }, { d: `M${z(b * 0.22)} ${z(t * 0.5)}q${z(b * 0.14)} ${z(-t * 0.5)} ${z(b * 0.28)} 0t${z(b * 0.28)} 0`, wie: 'strich' }],
	schaltschrank: (b, t) => [{ d: k(0, 0, b, t, 0.02) }, { d: von_bis(stueck(b, 0.33) - 1, (i) => `M${z((b / stueck(b, 0.33)) * (i + 1))} 0v${z(t)}`), wie: 'fein' }],
	netzwerkschrank: (b, t) => [{ d: k(0, 0, b, t, 0.03) }, { d: von_bis(3, (i) => `M.09 ${z(t * (0.27 + i * 0.23))}h${z(b - 0.3)}M${z(b - 0.12)} ${z(t * (0.27 + i * 0.23))}h.03`), wie: 'fein' }],
	/** Eine USV von vorn: ein Akku mit Blitz. Steckt sie im Netzwerkschrank, liegt sie auf ihm. */
	usv: (b, t) => {
		const h = Math.min(t * 0.68, b * 0.36);
		const [w, x, y] = [h * 1.8, b / 2 - h * 0.95, (t - h) / 2];
		const [mx, my, q] = [x + w / 2, t / 2, h * 0.4];
		return [
			{ d: k(0, 0, b, t, 0.03) },
			{ d: k(x, y, w, h, h * 0.24), wie: 'akku' },
			{ d: k(x + w + h * 0.03, my - h * 0.19, h * 0.13, h * 0.38, h * 0.05), wie: 'voll' },
			{ d: `M${z(mx + q * 0.36)} ${z(my - q)}L${z(mx - q * 0.72)} ${z(my + q * 0.2)}H${z(mx - q * 0.04)}L${z(mx - q * 0.36)} ${z(my + q)}L${z(mx + q * 0.72)} ${z(my - q * 0.2)}H${z(mx + q * 0.04)}z`, wie: 'blitz' }
		];
	},

	/* --- Draußen, Keller, Dach --- */
	auto: (b, t) => [
		{ d: k(0, 0, b, t, b * 0.28) },
		{ d: `M${z(b * 0.14)} ${z(t * 0.3)}Q${z(b / 2)} ${z(t * 0.24)} ${z(b * 0.86)} ${z(t * 0.3)}L${z(b * 0.8)} ${z(t * 0.42)}H${z(b * 0.2)}zM${z(b * 0.2)} ${z(t * 0.76)}H${z(b * 0.8)}L${z(b * 0.85)} ${z(t * 0.86)}Q${z(b / 2)} ${z(t * 0.9)} ${z(b * 0.15)} ${z(t * 0.86)}z`, wie: 'hell' }
	],
	fahrrad: (b, t) => [{ d: o(b / 2, t * 0.2, 0.03, t * 0.18) + o(b / 2, t * 0.8, 0.03, t * 0.18), wie: 'strich' }, { d: `M${z(b / 2)} ${z(t * 0.2)}V${z(t * 0.8)}M0 ${z(t * 0.27)}h${z(b)}`, wie: 'strich' }],
	werkbank: (b, t) => [{ d: k(0, 0, b, t, 0.02) }, { d: k(b - 0.42, t - 0.16, 0.24, 0.24, 0.02), wie: 'voll' }, { d: `M0 .1h${z(b)}`, wie: 'fein' }],
	kisten: (b, t) => [{ d: k(0, 0, b * 0.54, t * 0.7, 0.02) + k(b * 0.58, 0, b * 0.42, t, 0.02) }, { d: `M0 ${z(t * 0.35)}h${z(b * 0.54)}M${z(b * 0.58)} ${z(t / 2)}h${z(b * 0.42)}`, wie: 'fein' }],
	baum: (b) => [{ d: laub(b / 2, b / 2) }, { d: laub(b / 2, b * 0.3, 7), wie: 'fein' }, { d: o(b / 2, b / 2, b * 0.05), wie: 'voll' }],
	/** Hecke, so lang wie nötig. */
	hecke: (b, t) => [{ d: k(0, 0, b, t, t / 2) }],
	dachfenster: (b, t) => [{ d: k(0, 0, b, t, 0.03), wie: 'hell' }, { d: `M0 ${z(t / 2)}h${z(b)}`, wie: 'fein' }],
	gartentisch: tisch,
	/** Ein offenes Dach auf Pfosten: gestrichelt sein Rand, dazu die Sparren. Vorn stehen die Pfosten, hinten trägt es die Wand. */
	ueberdachung: (b, t) => {
		const [n, m, p] = [stueck(b, 2.8), stueck(b, 0.7), Math.min(0.16, b / 4, t / 4)];
		return [
			{ d: von_bis(m - 1, (i) => `M${z((b / m) * (i + 1))} 0v${z(t)}`), wie: 'fein' },
			{ d: k(0, 0, b, t), wie: 'gedacht' },
			{ d: von_bis(n + 1, (i) => k((b - p) * (i / n), t - p, p, p)), wie: 'voll' }
		];
	},
	/** Ein Beet mit Wasser darin. */
	teich: (b, t) => [
		{ d: `M${z(b * 0.04)} ${z(t * 0.42)}C${z(b * -0.03)} ${z(t * 0.12)} ${z(b * 0.2)} ${z(t * 0.02)} ${z(b * 0.44)} ${z(t * 0.04)}S${z(b * 0.93)} ${z(t * -0.02)} ${z(b * 0.97)} ${z(t * 0.34)}S${z(b * 0.94)} ${z(t * 0.99)} ${z(b * 0.58)} ${z(t * 0.97)}S${z(b * 0.1)} ${z(t * 0.98)} ${z(b * 0.04)} ${z(t * 0.42)}z` },
		{ d: `M${z(b * 0.2)} ${z(t * 0.48)}C${z(b * 0.16)} ${z(t * 0.26)} ${z(b * 0.34)} ${z(t * 0.2)} ${z(b * 0.5)} ${z(t * 0.23)}S${z(b * 0.8)} ${z(t * 0.2)} ${z(b * 0.82)} ${z(t * 0.44)}S${z(b * 0.74)} ${z(t * 0.82)} ${z(b * 0.52)} ${z(t * 0.77)}S${z(b * 0.23)} ${z(t * 0.76)} ${z(b * 0.2)} ${z(t * 0.48)}z`, wie: 'wasser' }
	],
	/**
	 * Module hochkant, je etwa einen Meter breit, so viele, wie auf die Fläche passen: blaue Zellen, sechs mal
	 * zehn, im silbernen Rahmen. Durch die Schräge sehen sie von oben kürzer aus. Die Linien zwischen den
	 * Zellen gehen über alle Module durch, unter den Rahmen fallen sie nicht auf.
	 */
	solar: (b, t) => {
		const [n, m, rand] = [stueck(b, 1), stueck(t, 1.26), 0.03];
		const zellen = (je: number, zahl: number, f: (i: number) => string) => von_bis(je * zahl, (i) => (i % je ? f(i) : ''));
		return [
			{ d: k(0, 0, b, t), wie: 'rahmen' },
			{ d: von_bis(n * m, (i) => k((i % n) * (b / n) + rand, Math.floor(i / n) * (t / m) + rand, b / n - 2 * rand, t / m - 2 * rand)), wie: 'voll' },
			{ d: zellen(6, n, (i) => `M${z((b / n / 6) * i)} 0v${z(t)}`) + zellen(10, m, (i) => `M0 ${z((t / m / 10) * i)}h${z(b)}`), wie: 'fein' }
		];
	},
	/** Ein Brunnen von oben: der Ring, darin die Pumpe. Läuft sie, steht Wasser darin. */
	pumpe: (b, t) => {
		const [x, y, r] = [b / 2, t / 2, Math.min(b, t) / 2];
		return [{ d: o(x, y, r) }, { d: o(x, y, r * 0.74), wie: 'wasser' }, { d: o(x, y, r * 0.3), wie: 'voll' }];
	},
	/** Luke in der Decke, etwa zum Spitzboden. */
	klappe: (b, t) => [{ d: `${k(0, 0, b, t, 0.02)}M0 0L${z(b)} ${z(t)}M${z(b)} 0L0 ${z(t)}`, wie: 'gedacht' }]
} satisfies Record<string, Zeichner>;

export type Stueckname = keyof typeof ZEICHNER;
export const STUECKE = Object.keys(ZEICHNER) as Stueckname[];
export const zeichnen = (was: Stueckname, b: number, t: number): Teil[] => (ZEICHNER[was] as Zeichner)(b, t);

/** Welche Maschine dieses Stück ist, erkannt am Symbol: Läuft sie, ist es kräftiger gezeichnet. */
export const MASCHINEN: Partial<Record<Stueckname, string>> = { waschmaschine: 'waschmaschine', trockner: 'trockner', spuelmaschine: 'spuelmaschine', backofen: 'backofen', doppelofen: 'backofen', speicher: 'warmwasser', usv: 'usv', kaffeemaschine: 'kaffee' };

/* ------------------------------------------------------------------ */
/* Welches Zimmer das ist                                               */
/* ------------------------------------------------------------------ */

export const ARTEN = ['schlafen', 'kind', 'ankleide', 'bad', 'wanne', 'wc', 'flur', 'buero', 'hwr', 'wohnen', 'essen', 'kueche', 'keller', 'garage', 'garten', 'schuppen', 'dachboden', 'leer'] as const;
export type Zimmerart = (typeof ARTEN)[number];

const NAMEN: [RegExp, Zimmerart][] = [
	[/kinderbad|wanne|sauna/i, 'wanne'],
	[/wc|toilet|klo\b|restroom|powder/i, 'wc'],
	[/bad|dusche|bath|shower/i, 'bad'],
	[/wintergarten/i, 'wohnen'],
	[/gartenhaus|poolhaus|schuppen|laube|ger(ä|ae)te(haus|raum)|\bshed\b/i, 'schuppen'],
	[/garten|au(ß|ss)en|drau(ß|ss)en|terrasse|balkon|loggia|veranda|sitzplatz|hof\b|einfahrt|hauseingang|\bpool\b|garden|yard|patio|porch|terrace|balcony|driveway|outdoor|outside/i, 'garten'],
	[/garage|carport|stellplatz/i, 'garage'],
	[/dachboden|spitzboden|speicher|estrich|attic|^dach$/i, 'dachboden'],
	[/schlaf|g(ä|ae)stezimmer|\b(gast|guest)\b|bedroom|elternzimmer/i, 'schlafen'],
	[/kinder|spiel|\bkind\b|\bkids?\b|nursery|children/i, 'kind'],
	[/ankleide|garderobe|schrank|closet|dressing/i, 'ankleide'],
	[/b(ü|ue)ro|arbeit|studio|atelier|\boffice\b|\bstudy\b/i, 'buero'],
	[/hwr|hauswirtschaft|wasch|technik|heizung|laundry|utility/i, 'hwr'],
	[/k(ü|ue)che|kochen|kitchen/i, 'kueche'],
	[/wohn|stube|kamin|heimkino|living|family room|lounge/i, 'wohnen'],
	[/ess(en|zimmer|platz|bereich)|dining/i, 'essen'],
	[/flur|diele|treppe|galerie|korridor|eingang|windfang|vor(raum|zimmer)|stiege|\bgang\b|hall|entry|foyer|stairs|landing/i, 'flur'],
	[/keller|lager|vorrat|speisekammer|abstell|reduit|réduit|basement|storage|pantry/i, 'keller']
];
/** Was für ein Zimmer das ist, nach seinem Namen. Bei „Ida“ kann das niemand wissen. */
export const art_von = (name: string): Zimmerart | null => NAMEN.find(([m]) => m.test(name))?.[1] ?? null;

/** Symbole von Bereichen in Home Assistant, ohne `mdi:`. Die sprechen jede Sprache. */
const ZEICHEN: [RegExp, Zimmerart][] = [
	[/^bathtub/, 'wanne'],
	[/^(toilet|human-male-female)/, 'wc'],
	[/^shower/, 'bad'],
	[/^(teddy-bear|baby|human-child|toy-brick|bunk-bed)/, 'kind'],
	[/^bed/, 'schlafen'],
	[/^(sofa|television|fireplace|theater)/, 'wohnen'],
	[/^(stove|fridge|countertop|pot|chef-hat|knife|microwave|toaster)/, 'kueche'],
	[/^(silverware|table-(chair|furniture)|food)/, 'essen'],
	[/^(desk|laptop|monitor|desktop|briefcase|chair-rolling|printer)/, 'buero'],
	[/^(washing-machine|tumble-dryer|water-boiler|iron|server|tools|heat-pump)/, 'hwr'],
	// `carrot` und `cards` sind keine: In einer Garage gilt ein Antrieb ohne Klasse als Tor.
	[/^(garage|car(?![a-z]))/, 'garage'],
	[/^(hanger|wardrobe|dresser|tshirt)/, 'ankleide'],
	[/^(stairs|coat-rack|door|shoe)/, 'flur'],
	[/^(home-roof)/, 'dachboden'],
	[/^(flower|tree|grass|grill|balcony|patio|pool|umbrella|leaf|sprout)/, 'garten'],
	[/^(warehouse|archive|package|bottle-wine|fruit)/, 'keller']
];
/** Was für ein Zimmer das ist, nach seinem Symbol. Der Name weiß es besser, wenn er etwas sagt. */
export const art_nach_symbol = (symbol: string | null | undefined): Zimmerart | null => ZEICHEN.find(([m]) => m.test(symbol?.replace(/^\w+:/, '') ?? ''))?.[1] ?? null;

/* ------------------------------------------------------------------ */
/* Was hineingehört, wenn der Plan nichts sagt                          */
/* ------------------------------------------------------------------ */

/** Name, Breite an der Wand, Tiefe, und wie viel davor frei bleiben soll. Das Wichtigste zuerst: Was nicht mehr passt, fehlt. */
export type Wunsch = [was: Stueckname, breite: number, tiefe: number, davor?: number];
export const AUSSTATTUNG: Record<Zimmerart, Wunsch[]> = {
	schlafen: [['doppelbett', 1.8, 2.05], ['schrank', 2, 0.55], ['nachttisch', 0.4, 0.4]],
	kind: [['bett', 0.95, 2.05], ['schreibtisch', 1.2, 0.65, 0.4], ['schrank', 1.4, 0.5]],
	ankleide: [['schrank', 2.2, 0.55], ['schrank', 1.6, 0.55]],
	bad: [['dusche', 0.95, 0.95], ['waschbecken', 0.65, 0.5], ['wc', 0.4, 0.55]],
	wanne: [['wanne', 1.7, 0.75], ['waschbecken', 0.6, 0.48], ['wc', 0.4, 0.55]],
	wc: [['wc', 0.4, 0.55], ['waschbecken', 0.5, 0.4]],
	flur: [['garderobe', 0.9, 0.3]],
	buero: [['schreibtisch', 1.5, 0.75, 0.4], ['regal', 1.6, 0.35]],
	hwr: [['waschmaschine', 0.6, 0.6], ['trockner', 0.6, 0.6], ['speicher', 0.65, 0.65], ['schaltschrank', 0.9, 0.25]],
	wohnen: [['sofa', 2.3, 0.92], ['sideboard', 1.8, 0.42], ['regal', 1.2, 0.35], ['pflanze', 0.5, 0.5]],
	essen: [['kommode', 1.4, 0.45]],
	kueche: [['kuechenzeile', 2.4, 0.6], ['kuehlschrank', 0.6, 0.6], ['spuelmaschine', 0.6, 0.6], ['hochschrank', 0.6, 0.6]],
	keller: [['regal', 1.8, 0.4], ['kisten', 1.3, 0.8]],
	garage: [['auto', 1.85, 4.3], ['werkbank', 1.6, 0.6]],
	garten: [],
	schuppen: [['werkbank', 1.5, 0.55], ['regal', 0.9, 0.35]],
	dachboden: [['kisten', 1.4, 0.9]],
	leer: []
};
