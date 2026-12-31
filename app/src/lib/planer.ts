/**
 * Den Grundriss einer Etage zurechtrücken: Zimmer tauschen, nebeneinander setzen, Wände verschieben.
 * Jeder Handgriff macht aus einer lückenlosen Anordnung wieder eine: Was einer größer wird, wird der
 * Nachbar kleiner, und wo ein Zimmer weggeht, rücken die daneben nach. Rein und getestet.
 *
 * Türen, Fenster und Möbel setzt Hus danach selbst (lib/vorschlag.ts).
 */
import { GEGENUEBER, huelle, kanten, nach_aussen, schneidet, umriss, verschoben, z, type Himmel, type Punkt, type Rechteck } from './flaechen';
import type { Blatt, Grundriss, Oeffnung, PlanEtage, Seiten, Zimmer } from './grundriss';
import type { Haus } from './haus';
import type { Zimmerart } from './moebel';
import { HAUSTUER, KURZ } from './vorschlag';

/** Das Haus, wie es im Editor steht: alles zu, ohne Himmel. Was gerade offen ist, stünde beim Schieben nur im Weg. */
export const in_ruhe = (h: Haus): Haus => ({
	...h,
	himmel: null,
	geraete: Object.fromEntries(Object.entries(h.geraete).map(([id, g]) => [id, g.art === 'oeffnung' || g.art === 'tor' ? { ...g, stand: 'zu' as const, weg: false, vermutet: undefined } : g.art === 'rollladen' ? { ...g, pos: 100, weg: false } : g]))
});

/** Die Zimmer einer Etage, Innenmaße in Metern. */
export type Anordnung = Record<string, Rechteck>;

/** So heißt ein Zimmer im Plan, das Hus gerade nicht zeigt, etwa weil es in Home Assistant fehlt oder verborgen ist. */
export const LEERER_PLATZ = 'Leerer Platz';

/** So dick ist eine Wand zwischen zwei Zimmern. */
export const WAND = 0.15;
/** Schmaler wird kein Zimmer. */
export const SCHMALSTE = 0.9;
/** Auf fünf Zentimeter genau: Ein Finger trifft es nicht besser, und die Zahlen bleiben lesbar. Wer eine tippt, meint sie (`messen`). */
const SCHRITT = 0.05;
const rund = (n: number) => z(Math.round(n / SCHRITT) * SCHRITT);
/** Bis hierhin gehört eine Wand noch zu beiden. */
const NAH = 0.12;

/* ------------------------------------------------------------------ */
/* Vom Plan hierher und zurück                                          */
/* ------------------------------------------------------------------ */

/**
 * Was gerade gezeichnet ist, ob geraten oder gesichert, auch die leeren Plätze: Räume, die der Plan nennt und Hus gerade nicht zeigt. `null`: Ein Zimmer geht um die
 * Ecke, damit kann dies hier nicht umgehen.
 */
export function anordnung_aus(b: Blatt): Anordnung | null {
	return b.zimmer.some((x) => x.raum) && b.zimmer.every((x) => x.art === 'zimmer' && x.umriss.length === 4) ? Object.fromEntries(b.zimmer.map((x) => [x.id, x.bezug])) : null;
}
/** Nennt nur, wo die Zimmer liegen, wie es in der App entsteht. Alles andere setzt Hus, auch die Treppe. */
export const nur_zimmer = (p: PlanEtage): boolean => Object.keys(p).every((k) => k === 'raeume' || k === 'seiten');
/** Nennt die Einrichtung mehr als Zimmer, etwa Türen und Möbel, ginge das beim Sichern verloren. Solche Etagen ändert nur, wer die Datei ändert. `schluessel`: wie der Plan dort heißt (`plan_schluessel` in lib/grundriss.ts). */
export function gezeichnet(g: Grundriss | null, schluessel: string | null): boolean {
	const p = schluessel !== null && g?.etagen && Object.hasOwn(g.etagen, schluessel) ? g.etagen[schluessel] : null;
	return !!p && 'raeume' in p && (!nur_zimmer(p) || Object.values(p.raeume).some((r) => Object.keys(r).some((k) => k !== 'feld')));
}
/** Ob sich diese Etage in der App zurechtrücken lässt. */
export const aenderbar = (g: Grundriss | null, b: Blatt): boolean => b.id !== 'draussen' && !gezeichnet(g, b.schluessel) && anordnung_aus(b) !== null;
/** Zum Zeichnen. Gesichert wird es eingemittet. */
export const als_plan = (p: Anordnung, seiten: Seiten = {}): PlanEtage => ({ raeume: Object.fromEntries(Object.entries(p).map(([id, r]) => [id, { feld: [r] }])), ...(Object.keys(seiten).length ? { seiten } : {}) });

/** Was für Zimmer es gibt, wie sie zur Auswahl stehen. */
export const ZIMMERARTEN: [Zimmerart, string][] = [
	['wohnen', 'Wohnzimmer'], ['essen', 'Esszimmer'], ['kueche', 'Küche'], ['flur', 'Flur'], ['schlafen', 'Schlafzimmer'], ['kind', 'Kinderzimmer'], ['ankleide', 'Ankleide'],
	['buero', 'Arbeitszimmer'], ['bad', 'Bad mit Dusche'], ['wanne', 'Bad mit Wanne'], ['wc', 'WC'], ['hwr', 'Hauswirtschaft'], ['keller', 'Abstellraum'], ['dachboden', 'Dachboden'],
	['garage', 'Garage'], ['schuppen', 'Werkstatt'], ['leer', 'etwas anderes']
];

/* ------------------------------------------------------------------ */
/* Wände                                                                */
/* ------------------------------------------------------------------ */

/** Im Uhrzeigersinn, wie bei einem Umriss. */
const ecken = ([x, y, b, t]: Rechteck): Punkt[] => [[x, y], [z(x + b), y], [z(x + b), z(y + t)], [x, z(y + t)]];
type Achse = 0 | 1;
const achse_von = (s: Himmel): Achse => (s === 'w' || s === 'o' ? 0 : 1);
/** Rechts und unten zählt die ferne Kante. */
const fern = (s: Himmel) => s === 'o' || s === 's';
const kante = (r: Rechteck, s: Himmel) => (fern(s) ? r[achse_von(s)] + r[achse_von(s) + 2] : r[achse_von(s)]);
/** Von wo bis wo eine Seite läuft. */
const lauf = (r: Rechteck, s: Himmel): Punkt => ((q) => [r[q], r[q] + r[q + 2]])((1 - achse_von(s)) as Achse);
/** Liegen sie sich gegenüber? Auch, wer nur fast heranreicht: Zieht jemand an der Wand, stünde sonst die eine Ecke in der anderen. */
const ueberlappt = (a: Punkt, b: Punkt) => Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > -0.05;
/** Dieselbe Länge an derselben Stelle, bis auf die Wand dazwischen. */
const gleich = (a: Punkt, b: Punkt) => Math.abs(a[0] - b[0]) < NAH && Math.abs(a[1] - b[1]) < NAH;

/** Eine Seite verschieben, die gegenüber bleibt stehen. */
function mit_kante(r: Rechteck, s: Himmel, wo: number): Rechteck {
	const [a, n] = [achse_von(s), [...r] as Rechteck];
	if (fern(s)) n[a + 2] = z(wo - r[a]);
	else [n[a], n[a + 2]] = [z(wo), z(r[a] + r[a + 2] - wo)];
	return n;
}

/** Wer direkt hinter dieser Wand liegt. */
export function nachbarn(p: Anordnung, id: string, s: Himmel): string[] {
	const [r, vor] = [p[id], fern(s) ? 1 : -1];
	return Object.keys(p).filter((n) => n !== id && Math.abs(kante(p[n], GEGENUEBER[s]) - (kante(r, s) + vor * WAND)) < NAH && ueberlappt(lauf(p[n], s), lauf(r, s)));
}
/** Liegt in dieser Richtung noch irgendetwas? Sonst ist es die Außenwand. */
const etwas_dahinter = (p: Anordnung, id: string, s: Himmel) =>
	Object.keys(p).some((n) => n !== id && ueberlappt(lauf(p[n], s), lauf(p[id], s)) && (fern(s) ? kante(p[n], GEGENUEBER[s]) > kante(p[id], s) - 0.01 : kante(p[n], GEGENUEBER[s]) < kante(p[id], s) + 0.01));

/**
 * Was alles mitgeht, wenn jemand an dieser Wand zieht: Hinter ihr liegt vielleicht ein langes Zimmer, das auch an die daneben grenzt.
 * Eine Außenwand bleibt gerade, sie geht mit allen, die in derselben Flucht aneinanderstoßen.
 */
export function wandstueck(p: Anordnung, id: string, s: Himmel): { hier: string[]; drueben: string[] } {
	const hier = new Set([id]);
	const drueben = new Set<string>();
	const g = GEGENUEBER[s];
	for (let n = -1; n !== hier.size + drueben.size; ) {
		n = hier.size + drueben.size;
		for (const x of hier) for (const y of nachbarn(p, x, s)) drueben.add(y);
		for (const y of drueben) for (const x of nachbarn(p, y, g)) hier.add(x);
	}
	if (!drueben.size && !etwas_dahinter(p, id, s)) {
		const flucht = Object.keys(p).filter((x) => Math.abs(kante(p[x], s) - kante(p[id], s)) < NAH && !etwas_dahinter(p, x, s));
		for (let n = 0; n !== hier.size; ) {
			n = hier.size;
			for (const x of flucht) if ([...hier].some((y) => ((a, b) => Math.max(a[0], b[0]) - Math.min(a[1], b[1]) < WAND + NAH)(lauf(p[x], s), lauf(p[y], s)))) hier.add(x);
		}
	}
	return { hier: [...hier], drueben: [...drueben] };
}

/** An welchen Seiten dieses Zimmers noch ein Stück Außenwand ist, breit genug für ein Fenster, und sei es ein schmales. */
export function waende_aussen(p: Anordnung, id: string): Himmel[] {
	const andere = Object.keys(p).filter((n) => n !== id).flatMap((n) => kanten(ecken(p[n])));
	return [...new Set(kanten(ecken(p[id])).flatMap((k) => nach_aussen(k, andere)).filter((k) => k.bis - k.von >= KURZ).map((k) => GEGENUEBER[k.innen]))];
}
/** An welcher Wand seines Zimmers etwas gerade steht. */
export function an_wand({ bezug: [x, y, b, t] }: Zimmer, { quer, feld }: Oeffnung): Himmel {
	return quer ? (feld[1] + feld[3] / 2 < y + t / 2 ? 'n' : 's') : feld[0] + feld[2] / 2 < x + b / 2 ? 'w' : 'o';
}
/** Alles, was sich an eine andere Wand setzen lässt: was einen Kontakt hat, und die Haustür. */
export const an_der_wand = (x: Zimmer): { id: string; an: Himmel }[] => x.oeffnungen.filter((o) => o.aussen && (o.id || o.art === 'tuer')).map((o) => ({ id: o.id ?? HAUSTUER, an: an_wand(x, o) }));
/** Wo Fenster und Haustür jetzt stehen. So bleibt es, wenn jemand etwas anderes verschiebt. Sonst verteilte Hus sie jedes Mal neu. */
export const festgehalten = (b: Blatt): Seiten => Object.fromEntries(b.zimmer.flatMap(an_der_wand).map(({ id, an }) => [id, an]));

/**
 * Was gesichert wird, wenn jemand auf diesem Blatt etwas verschiebt: Jede Öffnung bleibt an ihrer Wand, außer jemand hat sie versetzt (`seiten`: eben, `gesichert`: davor). Das Haus
 * fängt oben links dort an, wo es davor anfing.
 */
export const zu_sichern = (b: Blatt, neu: Anordnung, seiten: Seiten = {}, gesichert: Seiten = {}): PlanEtage =>
	als_plan((([x, y]) => einmitten(neu, [x, y]))(huelle(Object.values(anordnung_aus(b) ?? neu))), { ...festgehalten(b), ...gesichert, ...seiten });

/**
 * Wie weit diese Wand gehen kann, ohne dass ein Zimmer zu schmal wird oder auf eins dahinter trifft. Auf beiden Seiten: Auch der Nachbar wächst, und neben ihm liegt vielleicht ein
 * drittes. Gemessen ab `jetzt`, wo sie danach für alle steht: Ganz genau in einer Flucht liegen sie davor nicht immer.
 */
function spielraum(p: Anordnung, s: Himmel, { hier, drueben }: { hier: string[]; drueben: string[] }, jetzt: number): Punkt {
	const vor = (s: Himmel) => (fern(s) ? 1 : -1);
	const uebrig = (l: string[], s: Himmel, ab: number) => Math.max(0, Math.min(...l.map((x) => vor(s) * (ab - kante(p[x], GEGENUEBER[s])))) - SCHMALSTE);
	/** Bis zum nächsten Zimmer vor dieser Seite. */
	const frei = (l: string[], s: Himmel, ab: number) => {
		const bis = (n: string, von: number) => vor(s) * (kante(p[n], GEGENUEBER[s]) - von) - WAND;
		const dahinter = Object.keys(p).filter((n) => !hier.includes(n) && !drueben.includes(n));
		return Math.min(...l.flatMap((x) => dahinter.filter((n) => ueberlappt(lauf(p[n], s), lauf(p[x], s)) && bis(n, kante(p[x], s)) > -0.01)).map((n) => Math.max(0, bis(n, ab))), Infinity);
	};
	const [g, ab] = [GEGENUEBER[s], jetzt + vor(s) * WAND];
	const weiter = Math.min(drueben.length ? uebrig(drueben, g, ab) : Infinity, frei(hier, s, jetzt));
	const zurueck = Math.min(uebrig(hier, s, jetzt), frei(drueben, g, ab));
	return fern(s) ? [-zurueck, weiter] : [-weiter, zurueck];
}

/** So nah an der Flucht einer anderen Wand rastet sie dort ein. */
const RASTEN = 0.14;
/** Zieht an einer Wand. `um`: Meter, nach rechts und nach unten positiv. Rastet ein, wo eine andere Wand in derselben Flucht liegt. `genau`: ohne Rasten und Runden. */
export function wand_ziehen(p: Anordnung, id: string, s: Himmel, um: number, genau = false): Anordnung {
	const teile = wandstueck(p, id, s);
	const jetzt = kante(p[id], s);
	const [von, bis] = spielraum(p, s, teile, jetzt);
	const mit = new Set([...teile.hier, ...teile.drueben]);
	const weit = (f: number) => Math.abs(f - (jetzt + um));
	const fluchten = Object.keys(p).filter((x) => !mit.has(x)).flatMap((x) => [kante(p[x], s), kante(p[x], GEGENUEBER[s]) - (fern(s) ? WAND : -WAND)]).filter((f) => weit(f) <= RASTEN);
	const wunsch = genau ? jetzt + um : (fluchten.sort((a, b) => weit(a) - weit(b))[0] ?? rund(jetzt + um));
	const wo = Math.min(jetzt + bis, Math.max(jetzt + von, wunsch));
	if (Math.abs(wo - jetzt) < 0.001) return p;
	const drueben = wo + (fern(s) ? WAND : -WAND);
	return Object.fromEntries(Object.entries(p).map(([x, r]) => [x, teile.hier.includes(x) ? mit_kante(r, s, wo) : teile.drueben.includes(x) ? mit_kante(r, GEGENUEBER[s], drueben) : r]));
}

/** Breite oder Tiefe genau festlegen, auf den Zentimeter. Es bewegt sich die Wand zum Nachbarn, die Außenwand nur, wenn es keine andere gibt. */
export function messen(p: Anordnung, id: string, was: 'breite' | 'tiefe', meter: number): Anordnung {
	const [seiten, n]: [Himmel[], 2 | 3] = was === 'breite' ? [['o', 'w'], 2] : [['s', 'n'], 3];
	const soll = Math.max(SCHMALSTE, Math.round(meter * 100) / 100);
	let q = p;
	for (const s of seiten.toSorted((a, b) => Number(!nachbarn(p, id, a).length) - Number(!nachbarn(p, id, b).length))) {
		const offen = soll - q[id][n];
		if (Math.abs(offen) >= 0.001) q = wand_ziehen(q, id, s, fern(s) ? offen : -offen, true);
	}
	return q;
}

/** Zwei tauschen ihren Platz. Jedes ist danach so groß wie das andere vorher. */
export const tauschen = (p: Anordnung, a: string, b: string): Anordnung => ({ ...p, [a]: p[b], [b]: p[a] });

const SEITEN: Himmel[] = ['w', 'o', 'n', 's'];
/** Liegt es an dieser Seite ganz vor allen anderen, wie ein Anbau? */
export const liegt_aussen = (p: Anordnung, id: string, s: Himmel): boolean =>
	Object.keys(p).length > 1 && Object.keys(p).every((n) => n === id || (fern(s) ? kante(p[n], s) < kante(p[id], GEGENUEBER[s]) : kante(p[n], s) > kante(p[id], GEGENUEBER[s])));

/**
 * Nimmt ein Zimmer heraus. Wer genau daneben passt, rückt in die Lücke, am liebsten über die kürzeste Seite: Dort ändert sich am wenigsten.
 * Ragte es über das Haus hinaus, ist da keine Lücke: Wer nachrückte, stünde selbst hinaus.
 */
export function herausnehmen(p: Anordnung, id: string): Anordnung {
	const { [id]: weg, ...rest } = p;
	if (SEITEN.some((s) => liegt_aussen(p, id, s) && !gleich(lauf(weg, s), lauf(huelle(Object.values(rest)), s)))) return rest;
	const wege = SEITEN.flatMap((s) => {
		const l = nachbarn(p, id, s);
		const ganz = l.length > 0 && l.every((x) => ((a, b) => a[0] >= b[0] - NAH && a[1] <= b[1] + NAH)(lauf(p[x], s), lauf(weg, s)));
		const deckt = ganz && l.reduce((n, x) => n + p[x][3 - achse_von(s)], 0) + (l.length - 1) * WAND >= weg[3 - achse_von(s)] - NAH;
		return deckt ? [{ s, l, mehr: weg[achse_von(s) + 2] }] : [];
	});
	const bester = wege.sort((a, b) => a.mehr - b.mehr || b.l.length - a.l.length)[0];
	if (!bester) return rest;
	return { ...rest, ...Object.fromEntries(bester.l.map((x) => [x, mit_kante(p[x], GEGENUEBER[bester.s], kante(weg, GEGENUEBER[bester.s]))])) };
}

/** Ein Plan ohne diese Räume. Wer genau daneben passt, rückt nach. Hat ihn jemand gezeichnet oder geht ein Zimmer um die Ecke, bleibt der Platz frei. `null`: Es ist keiner mehr übrig. */
export function ohne(p: PlanEtage, weg: string[]): PlanEtage | null {
	const da = weg.filter((id) => Object.hasOwn(p.raeume, id));
	if (!da.length) return p;
	const rest = Object.fromEntries(Object.entries(p.raeume).filter(([id]) => !da.includes(id)));
	if (!Object.keys(rest).length) return null;
	if (gezeichnet({ etagen: { p } }, 'p') || Object.values(p.raeume).some((r) => umriss(r.feld)?.length !== 4)) return { ...p, raeume: rest };
	const felder: Anordnung = Object.fromEntries(Object.entries(p.raeume).map(([id, { feld }]) => [id, feld.length === 1 ? feld[0] : huelle(feld)]));
	return { ...p, ...als_plan(da.reduce(herausnehmen, felder)) };
}

/** Setzt `id` neben `ziel`, an dessen Seite `s`. Die beiden teilen sich den Platz, so wie ihre Größen es nahelegen. */
export function daneben(p: Anordnung, id: string, ziel: string, s: Himmel): Anordnung | null {
	const ohne = herausnehmen(p, id);
	const [a, r] = [achse_von(s), ohne[ziel]];
	const platz = r[a + 2] - WAND;
	if (platz < 2 * SCHMALSTE) return null;
	const flaeche = p[id][2] * p[id][3];
	const anteil = Math.min(0.65, Math.max(0.35, flaeche / (flaeche + p[ziel][2] * p[ziel][3])));
	const breit = Math.min(platz - SCHMALSTE, Math.max(SCHMALSTE, rund(platz * anteil)));
	const schnitt = fern(s) ? r[a] + r[a + 2] - breit : r[a] + breit;
	const bleibt = mit_kante(r, s, fern(s) ? schnitt - WAND : schnitt + WAND);
	return { ...ohne, [ziel]: bleibt, [id]: mit_kante(r, GEGENUEBER[s], schnitt) };
}

/** Setzt `id` außen an das Haus, dorthin, wo jemand losgelassen hat: ein Anbau, die Garage am Haus. Es behält seine Größe und rastet an den Wänden ein. */
export function anbau(p: Anordnung, id: string, [mx, my]: Punkt): Anordnung | null {
	const { [id]: _, ...rest } = p;
	/** Lag es schon außen, bleibt das Haus, wie es ist: Sonst wüchse ein anderes mit jedem Versuch. */
	const ohne = SEITEN.some((s) => liegt_aussen(p, id, s)) ? rest : herausnehmen(p, id);
	const andere = Object.values(ohne);
	if (!andere.length) return null;
	const [, , b, t] = p[id];
	const [hx, hy, hb, ht] = huelle(andere);
	const [links, rechts, oben, unten] = [hx - mx, mx - hx - hb, hy - my, my - hy - ht];
	const weitest = Math.max(links, rechts, oben, unten);
	if (weitest < 0) return null;
	const seite: Himmel = weitest === links ? 'w' : weitest === rechts ? 'o' : weitest === oben ? 'n' : 's';
	const quer = achse_von(seite) === 1;
	/** Entlang der Wand rastet es an den Ecken der Zimmer ein, die dort liegen. */
	const laenge = quer ? b : t;
	const frei = (quer ? mx : my) - laenge / 2;
	const ecken = andere.flatMap((r) => (quer ? [r[0], r[0] + r[2] - laenge] : [r[1], r[1] + r[3] - laenge]));
	const an = ecken.filter((e) => Math.abs(e - frei) < 0.6).sort((c, d) => Math.abs(c - frei) - Math.abs(d - frei))[0] ?? rund(frei);
	/** Quer dazu so weit heran, bis es ein Zimmer berührt. */
	const im_weg = andere.filter((r) => ueberlappt(quer ? [r[0], r[0] + r[2]] : [r[1], r[1] + r[3]], [an, an + laenge]));
	if (!im_weg.length) return null;
	const bis = seite === 'w' ? Math.min(...im_weg.map((r) => r[0])) - WAND - b : seite === 'o' ? Math.max(...im_weg.map((r) => r[0] + r[2])) + WAND : seite === 'n' ? Math.min(...im_weg.map((r) => r[1])) - WAND - t : Math.max(...im_weg.map((r) => r[1] + r[3])) + WAND;
	const neu: Rechteck = quer ? [z(an), z(bis), b, t] : [z(bis), z(an), b, t];
	return andere.some((r) => schneidet(r, neu)) ? null : { ...ohne, [id]: neu };
}

/** Dasselbe ohne Finger: an diese Seite des Hauses, möglichst auf der Höhe, auf der es schon liegt. `null`: Dort ist kein Platz. */
export function aussen(p: Anordnung, id: string, s: Himmel): Anordnung | null {
	const [a, q] = [achse_von(s), (1 - achse_von(s)) as Achse];
	const haus = huelle(Object.values(p));
	const weit = fern(s) ? haus[a] + 2 * haus[a + 2] + 9 : haus[a] - haus[a + 2] - 9;
	const mitte = (r: Rechteck) => r[q] + r[q + 2] / 2;
	for (const n of [p[id], ...Object.values(p)].map(mitte)) {
		const neu = anbau(p, id, a ? [n, weit] : [weit, n]);
		if (neu) return neu;
	}
	return null;
}

/** Welches Zimmer an dieser Stelle liegt. `rand`: So viel Wand darum gehört noch dazu. */
export const zimmer_bei = (p: Anordnung, [x, y]: Punkt, rand = 0): string | null =>
	Object.keys(p).find((n) => x >= p[n][0] - rand && x <= p[n][0] + p[n][2] + rand && y >= p[n][1] - rand && y <= p[n][1] + p[n][3] + rand) ?? null;

/** Wo ein Zimmer landet, das jemand gerade über den Plan hält. */
export type Ziel = { art: 'tauschen'; mit: string } | { art: 'daneben'; an: string; seite: Himmel } | { art: 'anbau' };
/** In der Mitte eines anderen tauschen sie, am Rand rückt es daneben, außerhalb des Hauses wird es ein Anbau. */
export function ziel_bei(p: Anordnung, id: string, [x, y]: Punkt): Ziel | null {
	const { [id]: _, ...andere } = p;
	const auf = zimmer_bei(andere, [x, y], WAND / 2);
	if (!auf) {
		const [hx, hy, hb, ht] = huelle(Object.values(p));
		return x < hx || y < hy || x > hx + hb || y > hy + ht ? { art: 'anbau' } : null;
	}
	const [rx, ry, b, t] = p[auf];
	const [u, v] = [(x - rx) / b, (y - ry) / t];
	const [seite, tief] = ([['w', u], ['o', 1 - u], ['n', v], ['s', 1 - v]] as [Himmel, number][]).reduce((a, c) => (c[1] < a[1] ? c : a));
	return tief < 0.26 && daneben(p, id, auf, seite) ? { art: 'daneben', an: auf, seite } : { art: 'tauschen', mit: auf };
}
/** Was dabei herauskommt. `null`: Dort ist kein Platz. */
export function absetzen(p: Anordnung, id: string, wo: Ziel, bei: Punkt): Anordnung | null {
	return wo.art === 'tauschen' ? tauschen(p, id, wo.mit) : wo.art === 'daneben' ? daneben(p, id, wo.an, wo.seite) : anbau(p, id, bei);
}

/** Alles so verschieben, dass es oben links an derselben Ecke anfängt. Sonst wanderte das Haus mit jedem Anbau vom Blatt. */
export function einmitten(p: Anordnung, [x, y]: Punkt = [0.3, 0.3]): Anordnung {
	const [hx, hy] = huelle(Object.values(p));
	const weit: Punkt = [z(x - hx), z(y - hy)];
	return weit[0] || weit[1] ? Object.fromEntries(Object.entries(p).map(([id, r]) => [id, verschoben(r, weit)])) : p;
}
/** Um wie viel das Haus als Ganzes auf dem Blatt gerutscht ist, wenn aus der einen Anordnung die andere wurde: das, was für die meisten Zimmer gilt, im Zweifel gar nicht. */
export function gerutscht(alt: Anordnung, neu: Anordnung): Punkt {
	const wie_oft = new Map([['0,0', 0.5]]);
	for (const id of Object.keys(neu)) if (alt[id]) ((k) => wie_oft.set(k, (wie_oft.get(k) ?? 0) + 1))([z(neu[id][0] - alt[id][0]) || 0, z(neu[id][1] - alt[id][1]) || 0].join());
	return [...wie_oft].reduce((a, b) => (b[1] > a[1] ? b : a))[0].split(',').map(Number) as Punkt;
}

/** Steht nichts aufeinander, und ist jedes groß genug? */
export function stimmig(p: Anordnung): boolean {
	const l = Object.values(p);
	return l.every((r) => r.every(Number.isFinite) && r[2] >= SCHMALSTE - 0.011 && r[3] >= SCHMALSTE - 0.011) && !l.some((a, i) => l.slice(i + 1).some((b) => schneidet(a, b)));
}
