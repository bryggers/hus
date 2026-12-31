/**
 * Wann Spülmaschine, Waschmaschine und Trockner fertig sind. Sie selbst sagen es nicht, aber ihr Strom verrät es: Dasselbe Programm sieht jedes
 * Mal fast gleich aus. Hus vergleicht, was seit dem Start geschah, mit früheren Durchgängen und nimmt an, dass es ausgeht wie bei den
 * ähnlichsten. Rein und getestet, die Daten holt server/durchgaenge.ts. Warum so, steht in docs/oberflaeche.md › Bis wann eine Maschine läuft.
 */

/** Sekunden und Watt. Ein Wert gilt, bis der nächste kommt. */
export type Messpunkt = [wann: number, watt: number];
/** Je Minute das Mittel und die Spitze, ab einer vollen Minute (Sekunden). `NaN`: Das weiß niemand. */
export type Minuten = { ab: number; mittel: number[]; spitze: number[] };
/** Ein Durchgang, wie er war: Watt je Minute vom Start bis zum Ende, dahinter noch, was danach kam. `arbeit`: So viele Minuten hat er gearbeitet, danach trocknete er höchstens noch. */
export type Durchgang = { von: number; dauer: number; arbeit?: number; watt: number[] };

export type Sorte = 'spuelmaschine' | 'waschmaschine' | 'trockner';
type Regel = {
	/** Darüber arbeitet sie, in Watt. In Bereitschaft ziehen alle noch ein paar. */
	ab: number;
	/** Gemessen an der Spitze einer Minute oder an ihrem Mittel. */
	an: 'spitze' | 'mittel';
	/** So viele Minuten darunter, dann ist sie fertig. */
	stille: number;
};
const REGELN: Record<Sorte, Regel> = {
	waschmaschine: { ab: 3, an: 'spitze', stille: 3 },
	// Danach lockert er die Wäsche noch eine halbe Stunde auf und zieht dabei kurz viel. Fertig ist er da schon, also zählt das Mittel.
	trockner: { ab: 60, an: 'mittel', stille: 3 },
	// Am Ende trocknet sie bis zu anderthalb Stunden fast ohne Strom und pumpt dann einmal kurz ab.
	spuelmaschine: { ab: 10, an: 'spitze', stille: 100 }
};
export const hat_regel = (symbol: string): symbol is Sorte => Object.hasOwn(REGELN, symbol);
/**
 * Was an dieser Maschine oder ihrer Steckdose anders ist als an der, an der die Regel gemessen ist. Hus liest es aus ihrem Verlauf (lib/eigenart.ts)
 * und nur, wo die Regel daran nachweislich scheitert. Leer heißt: Es gilt die Regel.
 */
export type Eigenart = {
	/** Darüber arbeitet sie: Fertig zieht sie mehr, als die Regel erlaubt. */
	ab?: number;
	/** Mitten im Programm steht sie länger still, als die Regel erlaubt: `bis` zu dieser Minute seit dem Start, und so viele Minuten. Danach gilt wieder die Regel, sonst liefen zwei Ladungen in eine. */
	pause?: { bis: number; still: number };
	/** Fertig schaltet sie sich ganz ab. Das ist dann ihr Ende und kein Abbruch. */
	geht_aus?: true;
	/** Auch im Programm sind es manchmal weniger als `BEREITSCHAFT`, oder die Steckdose meldet null, sobald es nur noch ein paar Watt sind. Das heißt dann nicht, dass sie fertig ist. */
	leise?: true;
	/** Eine Spülmaschine, die beim Trocknen so wenig zieht: Nach so vielen stillen Minuten pumpt sie ab, frühestens und spätestens. */
	pumpt?: { von: number; bis: number };
	/** Eine, die am Schluss nicht noch einmal abpumpt. */
	pumpt_nicht?: true;
	/** Ab hier heizt sie: Mit 120 Volt sind es keine 1000 Watt. */
	heizt?: number;
};
/** Pumpt sie nie ab, genügen so viele stille Minuten. Mittendrin weicht keine so lange ein (`LANGE_STILL`). */
const OHNE_ABPUMPEN = 30;
export const regel = (sorte: Sorte, { ab, heizt, pumpt, pumpt_nicht }: Eigenart = {}) => ({ ...REGELN[sorte], heizt: HEIZT, ...(ab && { ab }), ...(heizt && { heizt }), ...(pumpt_nicht && { stille: OHNE_ABPUMPEN }), ...(pumpt && { stille: pumpt.bis }) });

/** Ab hier heizt sie. */
const HEIZT = 1000;
/** Kommt nach so langer Stille noch einmal etwas, ist es das Abpumpen zum Schluss. Arbeitet sie länger als `KURZ`, ist es schon die nächste Ladung. */
export const [LANGE_STILL, KURZ] = [25, 4];
/** Oder jemand hat beim Trocknen die Tür geöffnet oder etwas gedrückt. Gezählt wird ein Ausschlag nach so vielen stillen Minuten. */
const STILL = 8;
/** Fertig fällt sie darunter, mitten im Programm nie. Unter `GANZ_AUS` hat sie jemand ausgeschaltet. */
export const [BEREITSCHAFT, GANZ_AUS] = [1.2, 0.5];
/** Weniger ist kein Durchgang: Jemand hat nur eingeschaltet und nachgesehen. */
const MINDESTENS = 15;
/** So viel von danach bleibt am Durchgang hängen. */
const DANACH = 45;
/**
 * Solange eine Maschine arbeitet, meldet die Steckdose alle paar Sekunden etwas. Steht ein Wert so viele Sekunden still, ist die Meldung danach
 * verloren gegangen. Was sie seitdem tut, weiß niemand.
 */
const HAELT = 600;
/** Kommt nach so vielen Minuten immer noch nichts, ist sie wohl fertig. Vorher hat vielleicht nur die Steckdose ausgesetzt, und die Maschine läuft weiter. */
const LOCH = 20;
/** So viel zieht höchstens eine, die nur noch dasteht. Blieb die Steckdose bei mehr stehen, fiel sie mitten im Programm aus. */
export const STEHT = 20;

export function minuten(punkte: Messpunkt[], von: number, bis: number, sorte: Sorte, eigen: Eigenart = {}): Minuten {
	const { ab: arbeitet } = regel(sorte, eigen);
	const ab = Math.floor(von / 60) * 60;
	const n = Math.max(0, Math.floor((bis - ab) / 60));
	const [mittel, spitze] = [new Array<number>(n).fill(0), new Array<number>(n).fill(0)];
	let i = 0;
	while (i + 1 < punkte.length && punkte[i + 1][0] <= ab) i++;
	for (let m = 0; m < n; m++) {
		const [a, e] = [ab + m * 60, ab + m * 60 + 60];
		while (i + 1 < punkte.length && punkte[i + 1][0] <= a) i++;
		let summe = 0;
		for (let j = i; j < punkte.length && punkte[j][0] < e; j++) {
			const [wann, watt] = punkte[j];
			const naechster = punkte[j + 1]?.[0] ?? bis;
			const [s, z] = [Math.max(a, wann), Math.min(e, naechster)];
			if (z <= s) continue;
			const w = watt > arbeitet && naechster - wann > HAELT && s >= wann + 60 ? NaN : watt;
			summe += w * (z - s);
			spitze[m] = Math.max(spitze[m], w);
		}
		mittel[m] = summe < 0 ? 0 : summe / 60;
		if (!punkte.length || e <= punkte[0][0]) mittel[m] = spitze[m] = NaN;
	}
	return { ab, mittel, spitze };
}

/**
 * `bis`: die erste Minute danach, und jetzt, solange sie läuft. `arbeit`: So weit hat sie gearbeitet, seitdem ist sie still, von einem kurzen
 * Ausschlag abgesehen. `ganz`: Hus hat gesehen, wie sie bis zum Schluss lief. `loch`: Mitten in der Arbeit schwieg die Steckdose, was dann
 * geschah, weiß niemand.
 */
export type Lauf = { von: number; bis: number; arbeit: number; fertig: boolean; ganz: boolean; loch?: true };
/** Alle Durchgänge darin, der Reihe nach, in Minuten ab `m.ab`. Ob ein Ausschlag beim Trocknen schon das Abpumpen war, sagen die `vorbilder`. Ohne sie gilt er als das Ende. */
export function laeufe({ mittel, spitze }: Pick<Minuten, 'mittel' | 'spitze'>, sorte: Sorte, vorbilder: Vorbild[] = [], eigen: Eigenart = {}): Lauf[] {
	const r = regel(sorte, eigen);
	const werte = r.an === 'spitze' ? spitze : mittel;
	const spuelt = sorte === 'spuelmaschine';
	const l: Lauf[] = [];
	/** Wann sie zuletzt etwas tat, und wann davon zuletzt gearbeitet hat: Die Tür ist keine Arbeit. `still_seit`: ab da zählt die Stille. */
	let [von, zuletzt, arbeit, still_seit, minuten, geheizt] = [-1, -1, -1, -1, 0, false];
	/** Nach einer stillen Weile schlägt der Strom wieder aus: ab wann, wie viele Minuten, und wann sie davor zuletzt etwas tat. */
	type Ausschlag = { ab: number; minuten: number; davor: number };
	let wieder: Ausschlag | null = null;
	let kennt: ReturnType<typeof trocknet> | undefined;
	/** Mitten im Programm heißt das: Jemand hat sie ausgeschaltet. */
	const von_hand = (watt: number) => !eigen.geht_aus && watt < GANZ_AUS;
	const zu = (bis: number, ganz: boolean) => {
		if (bis - von >= MINDESTENS && (!spuelt || geheizt)) l.push({ von, bis, arbeit: Math.min(bis, arbeit + 1), fertig: true, ganz, ...(Number.isNaN(mittel[bis]) && !(mittel[bis - 1] < STEHT) ? { loch: true as const } : {}) });
		[von, minuten, geheizt, wieder] = [-1, 0, false, null];
	};
	for (let i = 0; i < mittel.length; i++) {
		if (werte[i] > r.ab) {
			if (von < 0) von = i;
			else if (spuelt && geheizt && !wieder && i - arbeit > STILL) wieder = { ab: i, minuten: 0, davor: zuletzt };
			if (wieder && (++wieder.minuten > KURZ || mittel[i] > r.heizt)) {
				// So lange schlägt keine Tür aus, sie arbeitet wieder. Nach langer Stille ist es die nächste Ladung.
				const war: Ausschlag = wieder;
				wieder = null;
				if (war.ab - still_seit > LANGE_STILL) {
					zu(war.davor + 1, false);
					von = war.ab;
				}
			}
			zuletzt = i;
			minuten++;
			if (!wieder) arbeit = still_seit = i;
			geheizt ||= mittel[i] > r.heizt;
			continue;
		}
		if (von < 0) continue;
		// Hier steht sie auch sonst eine Weile still, und wie viel sie dabei zieht, sagt nichts.
		const pause = eigen.pause && arbeit + 1 - von <= eigen.pause.bis ? eigen.pause.still : 0;
		const stille = Math.max(r.stille, pause);
		if (!eigen.leise && !pause && i - von > 1 && mittel[i] < BEREITSCHAFT && mittel[i - 1] < BEREITSCHAFT) zu(i - 1, !von_hand(mittel[i]));
		// Wer nur die Tür öffnet oder etwas drückt, hat noch nichts angefangen. Schweigt die Steckdose, weiß das niemand.
		else if (spuelt && !geheizt && minuten <= KURZ && i - zuletzt > STILL && !mittel.slice(zuletzt + 1, i + 1).some(Number.isNaN)) [von, minuten] = [-1, 0];
		else if (wieder) {
			if (i - zuletzt < 3) continue;
			const spaet = wieder.ab - arbeit > (eigen.pumpt?.von ?? LANGE_STILL);
			wieder = null;
			if ((kennt ??= trocknet(vorbilder))(mittel[i], arbeit + 1 - von)) still_seit = spaet ? arbeit : zuletzt;
			else if (spaet) zu(zuletzt + 1, !Number.isNaN(mittel[zuletzt + 1]));
			else arbeit = still_seit = zuletzt;
		} else if (i - still_seit >= (Number.isNaN(mittel[zuletzt + 1]) ? Math.max(LOCH, stille) : stille)) zu(zuletzt + 1, (!spuelt || !!eigen.pumpt_nicht) && !Number.isNaN(mittel[zuletzt + 1]) && !(pause && !eigen.leise && von_hand(mittel[i])));
	}
	if (von >= 0) l.push({ von, bis: mittel.length, arbeit: arbeit + 1, fertig: false, ganz: false });
	return l;
}

/** Was als Vorbild taugt: alles, was Hus von Anfang bis Ende und ohne Lücke gesehen hat. Länger als `LANG` läuft kein Programm, da hat es zwei nicht getrennt. */
const LANG = 330;
export function durchgaenge(m: Minuten, sorte: Sorte, vorbilder: Vorbild[] = [], eigen: Eigenart = {}): Durchgang[] {
	const l = laeufe(m, sorte, vorbilder, eigen).flatMap(({ von, bis, arbeit, ganz }) => {
		// Was schon lief, als die Werte anfingen, hat keinen Anfang.
		if (!von || !ganz || bis - von > LANG || m.mittel.slice(von - 1, bis).some(Number.isNaN)) return [];
		const danach = m.mittel.slice(bis, bis + DANACH);
		const loch = danach.findIndex(Number.isNaN);
		return [{ von: m.ab + von * 60, dauer: bis - von, arbeit: arbeit - von, watt: [...m.mittel.slice(von, bis), ...(loch < 0 ? danach : danach.slice(0, loch))].map((w) => Math.round(w * 10) / 10) }];
	});
	if (!eigen.geht_aus && !eigen.leise) return l;
	// Heißt null bei ihr nicht, dass sie jemand ausgeschaltet hat, sagt es nur noch die Dauer: Der war dann deutlich kürzer als die anderen. Ein kurzes
	// Programm auch, aber das dauert jedes Mal gleich lang.
	const dauer = [...new Map([...vorbilder, ...l].map((d) => [d.von, d.dauer])).values()].sort((a, b) => a - b);
	return l.filter((d) => d.dauer >= dauer[Math.floor(dauer.length / 2)] / 2 || dauer.filter((n) => Math.abs(n - d.dauer) <= 5).length >= OFT);
}

/** Wann sie lief und wann nicht, wie aus dem Verlauf eines Schalters. Für alles, was zurückblickt. */
export function an_und_aus(punkte: Messpunkt[], sorte: Sorte, von: number, bis: number, vorbilder: Vorbild[] = [], eigen: Eigenart = {}): { s: 'on' | 'off'; lu: number }[] {
	const m = minuten(punkte, von, bis, sorte, eigen);
	const l = laeufe(m, sorte, vorbilder, eigen).flatMap((x) => [{ s: 'on' as const, lu: m.ab + x.von * 60 }, ...(x.fertig ? [{ s: 'off' as const, lu: m.ab + x.bis * 60 }] : [])]);
	return [...(l[0] && l[0].lu <= von ? [] : [{ s: 'off' as const, lu: von }]), ...l];
}

/* ------------------------------------------------------------------ */
/* Bis wann                                                             */
/* ------------------------------------------------------------------ */

/** Ein früherer Durchgang, zum Vergleichen gedämpft: Ob sie 2000 oder 2200 W zieht, ist egal, ob 5 oder 50, nicht. `arbeit` wie beim Durchgang. `ruhe` und `danach`: was sie beim Trocknen zog und gleich nach dem Ende. */
export type Vorbild = { von: number; dauer: number; arbeit: number; kurve: Float64Array; ruhe: number[]; danach: number[] };
const daempfen = (w: number) => Math.log1p(Math.max(0, w));
/** So viele Vorbilder müssen etwas gezogen haben, damit es zählt, und so viel öfter beim Trocknen als danach oder umgekehrt. */
const [OFT, KLAR] = [3, 3];
/** Nur, was länger als eine Minute stand. Schaltet mittendrin die Anzeige um, ist das Mittel davon ein Wert, den es nie gab. */
const steht = (watt: number[]) => watt.filter((w, i) => Math.abs(w - watt[i + 1]) < 0.15);
export const vorbild = (d: Durchgang): Vorbild => ({
	von: d.von,
	dauer: d.dauer,
	arbeit: d.arbeit ?? d.dauer,
	kurve: Float64Array.from(d.watt, daempfen),
	ruhe: steht(d.watt.slice(d.arbeit ?? d.dauer, d.dauer - 1)),
	danach: steht(d.watt.slice(d.dauer + 1, d.dauer + 10))
});

/**
 * Trocknet sie noch? Danach zieht sie etwas anderes als davor, und was, sagen die Vorbilder. `nach`: So viele Minuten hat sie gearbeitet. War da noch
 * keines fertig damit, ist es eine Pause mitten im Programm. Was Hus nicht kennt oder was beides sein kann, spricht nicht dafür.
 */
function trocknet(vorbilder: Vorbild[]): (watt: number, nach: number) => boolean {
	/** Je Zehntelwatt, wie viele das zogen. Eins daneben gilt auch. */
	const zaehlen = (l: number[][]) => {
		const n = new Map<number, number>();
		for (const watt of l) for (const z of new Set(watt.flatMap((w) => [-1, 0, 1].map((um) => Math.round(w * 10) + um)))) n.set(z, (n.get(z) ?? 0) + 1);
		return n;
	};
	const [vorher, danach] = [zaehlen(vorbilder.map((v) => v.ruhe)), zaehlen(vorbilder.map((v) => v.danach))];
	const fruehestens = vorbilder.map((v) => v.arbeit).sort((a, b) => a - b)[OFT - 1] ?? Infinity;
	return (watt, nach) => {
		const [a, b] = [vorher, danach].map((n) => n.get(Math.round(watt * 10)) ?? 0);
		return nach >= fruehestens - STILL && a >= OFT && a > KLAR * b;
	};
}
/** Was sie nach dem Ende etwa noch zieht. */
const BEREIT = daempfen(3);

/** So viele der ähnlichsten fragt Hus. Mit weniger Vorbildern sagt es gar nichts. */
export const ANZAHL = 5;
/** Was in den letzten Minuten geschah, zählt doppelt und darf sich verschieben: Kaltes Wasser braucht länger, bis es heiß ist. */
const [FENSTER, WEIT, JE_MINUTE] = [30, 8, 0.02];
/** Je 100 Tage rückt ein Vorbild so viel weiter weg. Programme ändern sich, und dann sollen die neuen gelten. */
const [HUNDERT_TAGE, ALTER] = [8_640_000, 0.2];

function abstand(x: Float64Array, y: Float64Array, ab: number, n: number, um: number): number {
	let summe = 0;
	for (let i = ab; i < n; i++) {
		const j = i + um;
		summe += Math.abs(x[i] - (j < 0 ? 0 : j < y.length ? y[j] : BEREIT));
	}
	return summe / (n - ab);
}

/** So viele Minuten noch, und wie weit die Vorbilder dabei auseinander liegen. `still`: so lange arbeitet sie schon nicht mehr. */
export function schaetzen(watt: number[], still: number, vorbilder: Vorbild[], jetzt: number): { rest: number; streuung: number } | null {
	const n = watt.length;
	const x = Float64Array.from(watt, daempfen);
	// Zu einer Lücke lässt sich kein Abstand messen.
	if (x.some(Number.isNaN)) return null;
	// Das Fenster reicht immer bis vor die letzte Arbeit zurück: Stille allein sieht überall gleich aus.
	const ab = Math.max(0, n - Math.max(FENSTER, still + 20));
	const l: { rest: number; fern: number }[] = [];
	for (const v of vorbilder) {
		let [eben, um] = [Infinity, 0];
		// War eines da schon fertig, taugt es nicht als Vorbild: Diese hier läuft ja noch.
		for (let s = -WEIT; s <= WEIT && n + s < v.dauer; s++) {
			const f = abstand(x, v.kurve, ab, n, s) + Math.abs(s) * JE_MINUTE;
			if (f < eben) [eben, um] = [f, s];
		}
		if (eben === Infinity) continue;
		let ganz = Infinity;
		for (let s = -2; s <= 2; s++) ganz = Math.min(ganz, abstand(x, v.kurve, 0, n, s));
		l.push({ rest: v.dauer - n - um, fern: eben + ganz + ((jetzt - v.von) / HUNDERT_TAGE) * ALTER });
	}
	if (l.length < ANZAHL) return null;
	const rest = l.sort((a, b) => a.fern - b.fern).slice(0, ANZAHL).map((v) => v.rest).sort((a, b) => a - b);
	return { rest: rest[Math.floor(ANZAHL / 2)], streuung: rest.at(-1)! - rest[0] };
}

/*
 * Eine Spülmaschine entscheidet unterwegs, je nach Schmutz, wie lange sie wäscht und wie oft sie spült. Ihre Abschnitte verschieben sich dabei um
 * bis zu einer halben Stunde. Verglichen wird deshalb, als dürfte jede Minute etwas länger oder kürzer dauern (dynamic time warping).
 */

/** Eine Minute zu dehnen oder zu stauchen kostet so viel. Was früher war, zählt mit jeder Minute um so viel weniger. Weiter als so viele Minuten verschiebt sich nichts. */
const [DEHNEN, BEHAELT, SPIEL] = [0.08, 0.94, 30];
/** So viele der ähnlichsten zählen, und mit dem Abstand immer weniger. Auch das Alter zählt weniger: Hier helfen viele Vorbilder mehr als junge. */
const [NACHBARN, NAEHE, ALTER_GEDEHNT] = [25, 0.15, 0.05];
/** So viele Minuten daneben sind noch richtig. Ist es noch lange hin, dürfen es mehr sein: dieser Teil davon. */
const [RICHTIG, JE_REST] = [10, 1 / 8];
/** Sagen sie es auf so viele Minuten genau gleich, steht das Ende fest. */
const FEST = 3;
/**
 * Sind sie sich nicht einig, gibt es nur eine ungefähre Uhrzeit. Erst nach so vielen Minuten: Davor sehen zwei Programme noch gleich aus. Liegen
 * die Vorbilder, ohne dieses Zehntel an jedem Rand, mehr als so viele Minuten auseinander, gibt es auch die nicht.
 */
const [ETWA_AB, RAND, BREIT] = [10, 0.1, 60];
/** Für sie stimmen mehr ab, und nach je so vielen Tagen zählt eines nur noch gut ein Drittel: Im Winter dauert dasselbe Programm länger als im Sommer. */
const [MEHR_NACHBARN, VERBLASST] = [40, 30];
/** Unterscheidet sie sich so sehr von allen, war so ein Programm noch nicht dabei. */
const FREMD = 0.5;

/** Legt, was bisher geschah, so auf ein Vorbild, dass es am besten passt. `wo`: in welcher Minute davon sie jetzt wäre, -1, wenn es da längst fertig war. */
function gedehnt(x: Float64Array, { kurve, dauer }: Vorbild): { fern: number; wo: number } {
	/** Was es bis hierher kostet, wenn sie jetzt in Minute j des Vorbilds ist. */
	const kosten = new Float64Array(dauer).fill(Infinity);
	let [fern, wo] = [Infinity, -1];
	for (let i = 0; i < x.length; i++) {
		const ab = Math.max(0, i - SPIEL);
		let [schraeg, links] = [i ? Infinity : 0, Infinity];
		if (ab) [schraeg, kosten[ab - 1]] = [kosten[ab - 1] ?? Infinity, Infinity];
		[fern, wo] = [Infinity, -1];
		for (let j = ab; j < Math.min(dauer, i + SPIEL + 1); j++) {
			const [weiter, uebersprungen] = [Math.min(schraeg, kosten[j] + DEHNEN) * BEHAELT, links + DEHNEN];
			schraeg = kosten[j];
			kosten[j] = links = Math.min(weiter, uebersprungen) + Math.abs(x[i] - kurve[j]) * (1 - BEHAELT);
			if (links < fern || (links === fern && Math.abs(j - i) < Math.abs(wo - i))) [fern, wo] = [links, j];
		}
	}
	return { fern, wo };
}

/** Die Vorbilder stimmen ab, jedes mit seinem Gewicht. `bei`: Nach so vielen Minuten wäre dieser Teil von ihnen fertig. `neben`: Welcher Teil liegt höchstens `um` Minuten neben `rest`? */
function abstimmen(l: { rest: number; zaehlt: number }[]) {
	l.sort((a, b) => a.rest - b.rest);
	const alle = l.reduce((s, v) => s + v.zaehlt, 0);
	return {
		bei(teil: number): number {
			let summe = 0;
			return (l.find((v) => (summe += v.zaehlt) >= alle * teil) ?? l.at(-1)!).rest;
		},
		neben: (rest: number, um: number): number => l.reduce((s, v) => s + (Math.abs(v.rest - rest) <= um ? v.zaehlt : 0), 0) / alle
	};
}

/** So viele Minuten noch, und welcher Anteil der Vorbilder dasselbe sagt. `fest`: der Anteil, der es auf `FEST` Minuten genau so sagt. `breit`: So viele Minuten liegen die meisten auseinander. `etwa`: so viele noch, wenn die jüngsten mehr zählen. */
export function schaetzen_gedehnt(watt: number[], vorbilder: Vorbild[], jetzt: number): { rest: number; anteil: number; fest: number; breit: number; etwa: number } | null {
	const x = Float64Array.from(watt, daempfen);
	if (x.some(Number.isNaN)) return null;
	const l = vorbilder
		.map((v) => ({ v, ...gedehnt(x, v) }))
		// War eines da schon fertig, taugt es nicht als Vorbild: Diese hier läuft ja noch.
		.filter(({ v, wo }) => wo >= 0 && x.length - v.dauer <= WEIT)
		.map(({ v, fern, wo }) => ({ rest: v.dauer - 1 - wo, passt: fern, fern: fern + ((jetzt - v.von) / HUNDERT_TAGE) * ALTER_GEDEHNT, tage: (jetzt - v.von) / 86_400 }));
	if (l.length < ANZAHL) return null;
	l.sort((a, b) => a.fern - b.fern);
	const naehe = (fern: number) => Math.exp((l[0].fern - fern) / NAEHE);
	const naechste = abstimmen(l.slice(0, NACHBARN).map((v) => ({ rest: v.rest, zaehlt: naehe(v.fern) })));
	const rest = naechste.bei(0.5);
	const anteil = (um: number) => (l[0].passt > FREMD ? 0 : naechste.neben(rest, um));
	const etwa = abstimmen(l.slice(0, MEHR_NACHBARN).map((v) => ({ rest: v.rest, zaehlt: naehe(v.fern) * Math.exp(-v.tage / VERBLASST) }))).bei(0.5);
	return { rest, anteil: anteil(Math.max(RICHTIG, rest * JE_REST)), fest: anteil(FEST), breit: naechste.bei(1 - RAND) - naechste.bei(RAND), etwa };
}

/** Liegen die Vorbilder höchstens so viele Minuten auseinander, sagt Hus eine Zeit. Beim Trockner hängt alles an der Wäsche, da muss es genauer sein. */
const EINIG = { waschmaschine: 20, trockner: 8 };
/** Bei der Spülmaschine muss dieser Anteil der Vorbilder dasselbe sagen. */
const ANTEIL = 0.75;
function was_die_vorbilder_sagen(sorte: Sorte, watt: number[], still: number, vorbilder: Vorbild[], jetzt: number): { rest: number; sicher: boolean; fest: boolean; etwa?: number | null } | null {
	if (sorte === 'spuelmaschine') {
		const s = schaetzen_gedehnt(watt, vorbilder, jetzt);
		return s && { rest: s.rest, sicher: s.anteil >= ANTEIL, fest: s.fest >= ANTEIL, etwa: s.anteil && watt.length >= ETWA_AB && s.breit <= BREIT ? s.etwa : null };
	}
	const s = schaetzen(watt, still, vorbilder, jetzt);
	return s && { rest: s.rest, sicher: s.streuung <= EINIG[sorte], fest: false };
}
/** So lange nach dem Start ist es sicher ein Durchgang und nicht jemand, der nur eingeschaltet hat. */
const ANLAUF = 3;
/** So viele Minuten nach der letzten Arbeit sagt die Stille nichts Neues mehr. Ab da bleibt es bei dem, was Hus dann glaubt. */
const NACHKLANG = 10;
/** So viele Minuten nach dem Ende, das die Vorbilder nennen, wartet Hus noch auf das Abpumpen. Kommt es nicht, hat jemand vorher aufgemacht. */
const WARTET = 6;

/** Der Durchgang, der zuletzt zu Ende ging. `gesehen`: Hus sah das Ende. Sonst sagen es nur die Vorbilder, und das Abpumpen kommt vielleicht noch. In Sekunden. */
export type Ende = { von: number; um: number; gesehen: boolean };
/** `seit`: wann sie anfing oder wann sie fertig war, `null`, wenn das länger her ist als die Werte. `bis` ist geschätzt. `sicher`: Die Vorbilder sind sich einig. `fest`: sogar auf ein paar Minuten. Ist es so weit, wandert `bis` nur noch mit der Uhr und ist es nicht mehr. `etwa`: eine ungefähre Uhrzeit dazu, `null`, wenn es auch die gerade nicht gibt. Nur die Spülmaschine hat eine. `ende` fehlt, wenn niemand weiß, ob sie wirklich fertig wurde. Alles in Sekunden. */
export type Stand = { laeuft: false; seit: number | null; ende?: Ende } | { laeuft: true; seit: number; bis: number | null; sicher: boolean; fest?: true; etwa?: number | null };
/** Schwieg die Steckdose bis eben, und arbeitete die Maschine davor schon, ist das nicht der Anfang. Ohne ihn passt kein Vorbild. */
function mittendrin({ mittel }: Minuten, von: number): boolean {
	let i = von - 1;
	while (Number.isNaN(mittel[i])) i--;
	return i < von - 1 && mittel[i] >= STEHT;
}
/** Was eine Maschine gerade macht, aus ihrem Strom der letzten Stunden. */
export function stand(m: Minuten, sorte: Sorte, vorbilder: Vorbild[], eigen: Eigenart = {}): Stand {
	const alle = laeufe(m, sorte, vorbilder, eigen);
	const l = alle.at(-1);
	const jetzt = m.mittel.length;
	const um = (minute: number) => m.ab + minute * 60;
	if (!l || l.fertig || jetzt - l.von < ANLAUF) {
		const x = alle.findLast((x) => x.fertig);
		// Tut sich gerade wieder etwas, steht noch nicht fest, was: das Ende von eben war dann vielleicht keins.
		return { laeuft: false, seit: x ? um(x.bis) : null, ...(x && !x.loch && l?.fertig ? { ende: { von: um(x.von), um: um(x.bis), gesehen: x.ganz || m.mittel[x.bis] < GANZ_AUS } } : {}) };
	}
	const n = Math.min(jetzt, l.arbeit + NACHKLANG);
	const s = mittendrin(m, l.von) ? null : was_die_vorbilder_sagen(sorte, m.mittel.slice(l.von, n), n - l.arbeit, vorbilder, um(jetzt));
	const rest = s && s.rest - (jetzt - n);
	// Sind sie sich nicht einig, ist das vermutete Ende nichts wert: Dann läuft sie, bis Hus es sieht.
	if (s?.sicher && rest !== null && rest < -WARTET) return { laeuft: false, seit: um(jetzt + rest), ende: { von: um(l.von), um: um(jetzt + rest), gesehen: false } };
	return { laeuft: true, seit: um(l.von), bis: rest === null ? null : um(jetzt + Math.max(0, rest)), sicher: !!s?.sicher, ...(s?.fest && rest !== null && rest > 0 ? { fest: true } : {}), ...(s?.etwa === undefined ? {} : { etwa: s.etwa === null ? null : um(n + s.etwa) }) };
}

/** So viele Sekunden steht sie nach einer Lücke still, dann ist sie wirklich fertig. */
const SICHER_S = 180;
/**
 * Fehlten um den Schluss herum Werte (`NaN` in `punkte`), etwa weil Home Assistant neu startete, hat Hus ihn nicht gesehen: Vielleicht stand nur
 * gerade die Trommel. Dann zählt er erst, wenn sie auch danach still steht, und ohne Uhrzeit. `null`: Das weiß noch niemand.
 */
export function nach_luecke(ende: Ende, punkte: Messpunkt[], jetzt: number): Ende | null {
	let wieder_da = 0;
	punkte.forEach(([t, watt], i) => {
		if (Number.isFinite(watt) || t >= ende.um + SICHER_S) return;
		const weiter = punkte.slice(i + 1).find(([, w]) => Number.isFinite(w))?.[0] ?? Infinity;
		if (weiter > ende.um - 60) wieder_da = Math.max(wieder_da, weiter);
	});
	if (!wieder_da) return ende;
	return jetzt - wieder_da >= SICHER_S ? { ...ende, gesehen: false } : null;
}

/** Älter ist es keine Nachricht mehr. So lange darf Hus weg sein, ohne dass eine Mitteilung ausfällt. */
const FRISCH_S = 3600;
/** Sah Hus das Ende nicht, wartet es so lange: Vielleicht pumpt sie noch ab, dann gilt das. Danach meldet sie sich auch so, bis zur zweiten Zahl. */
const [GEDULD_S, HOECHSTENS_S] = [1200, 7500];
/**
 * Kennt Hus erst wenige Durchgänge einer Maschine, wartet es so viele Sekunden, bevor es sie für fertig erklärt: Manche weicht mittendrin ein, und
 * manche Steckdose meldet null, sobald nur die Trommel steht.
 */
export const NEULING_S = 600;
/** Ist das jetzt eine Mitteilung wert (server/fertig.ts)? `wartet`: So alt muss das Ende mindestens sein. */
export function zu_melden({ um, gesehen }: Ende, jetzt: number, wartet = 0): boolean {
	const alt = jetzt - um;
	return gesehen ? alt >= wartet && alt < FRISCH_S : alt >= GEDULD_S && alt < HOECHSTENS_S;
}

/* ------------------------------------------------------------------ */
/* Was dasteht                                                          */
/* ------------------------------------------------------------------ */

/** Auf fünf Minuten genau, mehr weiß niemand. */
const TAKT = 300;
/** So viele Minuten hintereinander müssen sich die Vorbilder einig sein, bevor eine Zeit dasteht. */
const EINE_WEILE = 5;
/** Steht sie da, soll sie nicht zappeln: Sie bleibt, bis die neue so viele Sekunden daneben liegt, und geht erst, wenn nichts mehr für sie spricht. Steht das Ende fest, wird sie noch einmal genauer. */
const [BLEIBT, BLEIBT_FEST, ZWEIFEL] = [420, 240, 600];

/** Eine ungefähre Uhrzeit wird auf zehn Minuten gerundet und bleibt, bis die neue so viele Sekunden daneben liegt. */
const [ZEHN, BLEIBT_ETWA] = [600, 900];
/** Fing sie so viele Sekunden später an als eben noch, ist es die nächste Ladung. */
export const NAECHSTE_LADUNG = 600;

/** `bis`: die Uhrzeit, die dasteht. `einig`: so viele Minuten in Folge schon. `etwa`: Fehlt sie, steht diese da, mit „ca.“. `war`: die letzte, die ohne dastand. `seit`: wann die Ladung anfing, zu der das gehört. */
export type Anzeige = { bis: number | null; einig: number; etwa: number | null; war: number | null; seit: number | null };
export function anzeige(vorher: Anzeige | null, s: Stand): Anzeige {
	if (!s.laeuft || s.bis === null) return { bis: null, einig: 0, etwa: null, war: null, seit: null };
	const einig = s.sicher ? (vorher?.einig ?? 0) + 1 : 0;
	const steht = vorher?.bis ?? null;
	// Räumt jemand um und startet gleich neu, geht „läuft“ in „läuft“ über. Was für die alte Ladung galt, sagt über die neue nichts.
	const dieselbe = vorher !== null && vorher.seit !== null && Math.abs(s.seit - vorher.seit) <= NAECHSTE_LADUNG;
	const war = dieselbe ? (steht ?? vorher.war) : null;
	const gerundet = Math.round(s.bis / TAKT) * TAKT;
	const ungefaehr = () => {
		if (s.etwa === undefined) return null;
		const da = dieselbe ? vorher.etwa : null;
		// Kamen Zweifel auf, bleibt die Uhrzeit von vorher stehen, nur mit „ca.“. Sie stimmt dann öfter als eine neue. Auch eine ungefähre geht nicht wieder.
		if (war !== null || s.etwa === null) return war ?? da;
		return da !== null && Math.abs(s.etwa - da) <= BLEIBT_ETWA ? da : Math.round(s.etwa / ZEHN) * ZEHN;
	};
	const mit = (bis: number | null): Anzeige => ({ bis, einig, etwa: bis === null ? ungefaehr() : null, war: bis ?? war, seit: s.seit });
	if (steht === null) return mit(einig >= EINE_WEILE ? gerundet : null);
	const daneben = Math.abs(s.bis - steht);
	if (daneben <= (s.fest ? BLEIBT_FEST : BLEIBT)) return mit(steht);
	if (s.sicher) return mit(gerundet);
	return mit(daneben <= ZWEIFEL ? steht : null);
}
