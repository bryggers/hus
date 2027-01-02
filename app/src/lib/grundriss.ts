/**
 * Der Grundriss: Aus Etagen, Räumen und der Einrichtung werden Blätter, auf jedem
 * eine Etage von oben, in Metern. Nennt die Einrichtung nur die Räume, setzt Hus
 * Türen, Fenster und Möbel selbst; nennt sie nichts, teilt es auch die Etagen auf
 * (lib/vorschlag.ts). Rein und getestet; gezeichnet wird in components/Blatt.svelte.
 */
import { drin, freier_platz, gegenueber, GEGENUEBER, huelle, kanten, kasten, mehr, OFFEN, platz_fuer, RICHTUNG, schneidet, schnitt, schraeg, umriss, verschoben, z, type Himmel, type Punkt, type Rechteck, type Richtung } from './flaechen';
import { etagen_folge } from './etagen';
import { ist_tor, type Etage, type Haus, type Raum } from './haus';
import { art_von, AUSSTATTUNG, type Stueckname, type Zimmerart } from './moebel';
import { gezeichnet, nur_zimmer, ohne } from './planer';
import { anbauen, aus_zeilen, aus_zellen, einrichten, fenster_setzen, FREI, haustuer_setzen, lageplan, lampen, LUFT, schmuecken, treppen_setzen, tueren_setzen, vorschlag, woerter } from './vorschlag';

/* ------------------------------------------------------------------ */
/* Was in der Einrichtung steht (docs/einrichtung.md)                   */
/* ------------------------------------------------------------------ */

export type PlanRaum = {
	/** Innenmaße. Mehrere Rechtecke, die sich berühren, sind ein Raum um die Ecke. */
	feld: Rechteck[];
	/** Hier steht der Name, bei einem rechteckigen Raum zur Not daneben. */
	text?: Rechteck;
	/** Hier stehen Temperatur und Licht, wenn beim Namen kein Platz dafür ist. */
	wert?: Rechteck;
	/** Von hier leuchten die Lampen, die keinen eigenen Platz haben (lib/leuchten.ts). */
	licht?: Punkt[];
	/** Eigene Wandstärke, etwa für die Garage. */
	wand?: number;
	/** Kein Raum mit Wänden, sondern der Grund, auf dem alles andere steht: der Garten. Ein Dach oder Pflaster, das über ihn hinausragt, ist dort abgeschnitten. */
	boden?: true;
	/** Das Dach von oben; der First läuft `quer` (links–rechts) oder `laengs`. */
	dach?: 'quer' | 'laengs';
	/** Womit das Dach gedeckt ist, ohne Angabe mit Schiefer. Rot ist es nur bei Tag, im Dunkeln sind beide gleich. */
	ziegel?: 'schiefer' | 'rot';
	/** Wie hoch es über dem Boden ist, für den Schatten draußen. Bei einem Dach Traufe und First. */
	hoehe?: number | Punkt;
};
export type PlanOeffnung = {
	/** Das Loch in der Wand. */
	feld: Rechteck;
	/** Der Kontakt, das Tor oder der Rollladen davor. */
	id?: string;
	/** An welchem Ende sie hängt. */
	band?: Himmel;
	/** Wohin sie aufgeht. Eine Tür ohne diese Angabe ist ein Durchgang. */
	auf?: Himmel;
	/** Eine Schiebetür: wohin sie beim Öffnen fährt. `auf` ist dann die Seite, auf der sie vor der Wand läuft. */
	schiebt?: Himmel;
	fluegel?: number;
	/** Ober- und Unterkante eines Fensters oder Tors über dem Fußboden, unten zuerst. So weit reicht die Sonne herein. */
	hoehe?: Punkt;
};
/** Woran Hus erkennt, wo die Sonne steht und ob sie scheint (lib/sonne.ts). */
export type PlanHimmel = {
	/** So viele Grad weiter rechts als oben liegt Norden; links davon negativ. */
	norden: number;
	/** Die Solarmodule: Spitzenleistung in kW, Neigung in Grad, und zu welcher Seite des Blatts sie zeigen. */
	solar?: { kwp: number; neigung: number; nach: Himmel };
	/** Eine Wetter-Entity, für alles, was die Module nicht wissen. */
	wetter?: string;
};
export type PlanTreppe = { feld: Rechteck; /** Wo es hinaufgeht. */ nach: Himmel; stufen?: number };
/** Wo eine Kamera hängt und wohin sie schaut: 0 ist oben auf dem Blatt, 90 rechts, 180 unten. */
export type PlanKamera = { id: string; ort: Punkt; blick: number; /** So weit reicht der Blick in der Zeichnung, in Metern. */ weite?: number };
/** Wo die Karte eines Mähroboters auf dem Blatt liegt: ihr Nullpunkt, und um wie viel Grad sie nach rechts gedreht ist. `karte`: welche, wenn er mehrere hat. */
export type PlanMaeher = { id: string; ort: Punkt; drehung?: number; karte?: number };
/** Ein Bildschirm, von dem im Plan nur der Schein zu sehen ist, etwa einer hoch über einer Tür. `id`: woran Hus sieht, ob er an ist. `ort`: die Mitte der Scheibe. `nach`: wohin sie schaut. */
export type PlanBildschirm = { id: string; ort: Punkt; breite: number; nach: Himmel };
/** `wand`: die Seite mit der Wand. Steht es schräg in einer Ecke (`so`), sind Breite und Tiefe seine eigenen, und gedreht wird es um seine Mitte. */
export type PlanMoebel = [was: Stueckname, x: number, y: number, breite: number, tiefe: number, wand?: Richtung];
/** An welcher Seite ihres Zimmers Fenster und Haustür sitzen: je Kontakt oder Rollladen, `haustuer` für eine ohne Kontakt. */
export type Seiten = Record<string, Himmel>;
export type PlanEtage = {
	raeume: Record<string, PlanRaum>;
	/** Zählt nur, solange `fenster` und `tueren` fehlen und Hus sie selbst setzt. */
	seiten?: Seiten;
	/** Was niemand betritt: Abseiten, Schächte. */
	leer?: Rechteck[];
	tueren?: PlanOeffnung[];
	fenster?: PlanOeffnung[];
	tore?: PlanOeffnung[];
	treppen?: PlanTreppe[];
	moebel?: PlanMoebel[];
	/** Terrasse, Einfahrt. */
	pflaster?: Rechteck[];
	/** Wo der Boden gefliest ist. */
	fliesen?: Rechteck[];
	kameras?: PlanKamera[];
	bildschirme?: PlanBildschirm[];
	maeher?: PlanMaeher[];
};
/** Ohne Maße: Zeilen von oben nach unten, je Spalte die Kennung eines Raums. */
export type PlanRaster = { zeilen: string[]; hoehen?: number[]; spalten?: number[] };
export type Grundriss = {
	etagen?: Record<string, PlanEtage | PlanRaster>;
	spalten?: number[];
	/** Was für ein Zimmer das ist, wenn sein Name es nicht verrät. */
	arten?: Record<string, Zimmerart>;
	/** Stärke der Außenwand. */
	wand?: number;
	/** Ohne scheint im Plan keine Sonne. */
	himmel?: PlanHimmel;
};

/* ------------------------------------------------------------------ */
/* Was daraus wird                                                      */
/* ------------------------------------------------------------------ */

export type Oeffnung = {
	art: 'tuer' | 'fenster' | 'tor';
	feld: Rechteck;
	/** Die Wand läuft von links nach rechts. */
	quer: boolean;
	/** Wohin sie aufgeht; bei Fenstern immer nach innen. */
	auf: Himmel;
	band: Himmel;
	fluegel: number;
	id: string | null;
	/** Führt nach draußen. */
	aussen: boolean;
	/** Schlägt nach draußen auf, der Flügel liegt also nicht auf dem Boden des Zimmers. */
	hinaus: boolean;
	/** Ein Loch in der Wand ohne Tür. */
	durchgang: boolean;
	/** Fährt vor der Wand zur Seite, am `band` vorbei. */
	schiebt: boolean;
	hoehe: Punkt | null;
};
export type Stellplatz = {
	was: Stueckname;
	feld: Rechteck;
	wand: Richtung;
	/** Eine Arbeitsplatte aus mehreren Teilen: einmal außen herum, von der Ecke oben links in `feld`. */
	umriss?: string;
	/** Die Arbeitsplatte, die das ist oder auf der es steht. Alles darauf ist gleich hell, sonst zerfiele sie. */
	platte?: Rechteck[];
};
export type Zimmer = {
	/** So nennt ihn der Plan. */
	id: string;
	/** `null`: Der Plan nennt einen Raum, den es gerade nicht gibt. Er bleibt leer. */
	raum: Raum | null;
	feld: Rechteck[];
	/** Das Rechteck um den Raum, wie der Plan ihn nennt. Darin stehen die Plätze der Leuchten. */
	bezug: Rechteck;
	umriss: Punkt[];
	art: 'zimmer' | 'boden' | 'dach-quer' | 'dach-laengs';
	/** Nur bei einem Dach von Belang. */
	rote_ziegel: boolean;
	/** Stärke der Außenwand. */
	wand: number;
	hoehe: number | Punkt | null;
	/** Der Boden samt den halben Türöffnungen. */
	flaeche: string;
	text: Rechteck | null;
	/** Der Name steht außerhalb des Raums, also nicht in dessen Licht. */
	daneben: boolean;
	wert: Rechteck | null;
	licht: Punkt[];
	moebel: Stellplatz[];
	fliesen: string;
	oeffnungen: Oeffnung[];
	treppen: { feld: Rechteck; nach: Himmel; stufen: number }[];
};
export type Blatt = {
	id: string;
	name: string;
	/** Unter welchem Schlüssel der Einrichtung sein Plan steht. `null`: Hus hat es selbst aufgeteilt. */
	schluessel: string | null;
	/** Der Ausschnitt, für alle Blätter gleich groß. Legt man sie so übereinander, stehen auch die Treppen übereinander. */
	rahmen: Rechteck;
	waende: string;
	leer: string;
	/** Wo zwei Räume ohne Wand ineinander übergehen. Zu sehen ist davon nichts. */
	naehte: string;
	pflaster: string;
	/** Türen, Durchgänge und Tore: Dort kommt Licht durch die Wand. */
	loecher: { feld: Rechteck; id: string | null; art: 'tuer' | 'tor' }[];
	kameras: PlanKamera[];
	bildschirme: PlanBildschirm[];
	maeher: PlanMaeher[];
	/** In der Reihenfolge, in der gezeichnet wird: erst der Grund, dann, was darauf steht. */
	zimmer: Zimmer[];
};

/** Stärke der Außenwand ohne eigene Angabe. */
const WAND = 0.3;
const eigen = <T>(l: Record<string, T> | undefined, k: string): T | undefined => (l && Object.hasOwn(l, k) ? l[k] : undefined);
const nach_rang = (a: Raum, b: Raum) => a.rang - b.rang || a.name.localeCompare(b.name, 'de', { numeric: true });

/* ------------------------------------------------------------------ */
/* Ein Blatt                                                            */
/* ------------------------------------------------------------------ */

/** Was vom Haus in den Grundriss eingeht: alles, was sich nicht mit jedem Lichtschalter ändert. */
export type Quelle = Pick<Haus, 'etagen' | 'raeume' | 'geraete' | 'grundriss' | 'leistung'>;
/** Ein Raum auf dem Weg vom Plan zum Zimmer. */
export type Rohraum = { id: string; raum: Raum | null; plan: PlanRaum; umriss: Punkt[]; art: Zimmerart | null };
/** Was jemand gesagt hat, sonst sein Name, sonst sein Symbol in Home Assistant. */
const zimmerart = (h: Quelle, r: Raum): Zimmerart | null => eigen(h.grundriss?.arten, r.id) ?? art_von(r.name) ?? r.wohl ?? null;
const ist_flaeche = (x: Rohraum) => !x.plan.boden && !x.plan.dach;
const GEFLIEST: Zimmerart[] = ['bad', 'wanne', 'wc'];

function rohraeume(h: Quelle, plan: PlanEtage): Rohraum[] {
	const da = new Map(h.raeume.map((r) => [r.id, r]));
	return Object.entries(plan.raeume).flatMap(([id, p]): Rohraum[] => {
		const u = umriss(p.feld);
		const raum = da.get(id) ?? null;
		return u ? [{ id, raum, plan: p, umriss: u, art: raum ? zimmerart(h, raum) : (eigen(h.grundriss?.arten, id) ?? null) }] : [];
	});
}

const bei = (l: Rohraum[], p: Punkt) => l.find((x) => x.plan.feld.some((r) => drin(r, p)));

/** Arbeitsplatten, die aneinanderstoßen, sind eine, auch über Eck. Lassen sie in der Mitte ein Loch, bleiben es mehrere. */
export function platten(l: Stellplatz[]): Stellplatz[] {
	let gruppen: Stellplatz[][] = [];
	for (const m of l) {
		if (m.was !== 'zeile' || schraeg(m.wand)) continue;
		const nah = gruppen.filter((g) => g.some((n) => schneidet(n.feld, m.feld, 0.005)));
		gruppen = [...gruppen.filter((g) => !nah.includes(g)), [...nah.flat(), m]];
	}
	const ganze = gruppen.flatMap((teile) => {
		const felder = teile.map((m) => m.feld);
		const rand = teile.length > 1 ? umriss(felder) : null;
		// Sie liegt dort, wo ihr erstes Teil lag, also unter allem, was darauf steht.
		return rand ? [{ teile, felder, rand, ab: l.findIndex((m) => teile.includes(m)) }] : [];
	});
	return l.flatMap((m, i): Stellplatz[] => {
		const p = ganze.find((g) => g.teile.includes(m));
		if (p) {
			const feld = huelle(p.felder);
			return p.ab === i ? [{ was: 'zeile', feld, wand: 'n', umriss: `M${p.rand.map(([x, y]) => `${z(x - feld[0])} ${z(y - feld[1])}`).join('L')}z`, platte: p.felder }] : [];
		}
		const [x, y, b, t] = m.feld;
		const unter = ganze.find((g) => g.ab < i && g.felder.some((f) => drin(mehr(f, 0.005), [x + b / 2, y + t / 2])));
		return [unter ? { ...m, platte: unter.felder } : m];
	});
}

/** Zu welchen Räumen eine Öffnung gehört und wie herum sie sitzt. */
function einsetzen(o: PlanOeffnung, art: Oeffnung['art'], l: Rohraum[]): { o: Oeffnung; an: Partial<Record<Himmel, Rohraum>>; in: Rohraum | undefined } {
	const [x, y, b, t] = o.feld;
	const innen = l.filter(ist_flaeche);
	const an = { n: bei(innen, [x + b / 2, y - 0.06]), s: bei(innen, [x + b / 2, y + t + 0.06]), w: bei(innen, [x - 0.06, y + t / 2]), o: bei(innen, [x + b + 0.06, y + t / 2]) };
	const quer = o.auf ? o.auf === 'n' || o.auf === 's' : !!(an.n || an.s) !== !!(an.w || an.o) ? !!(an.n || an.s) : b >= t;
	const [a, c]: [Himmel, Himmel] = quer ? ['n', 's'] : ['w', 'o'];
	const auf = o.auf ?? (an[a] ? a : c);
	const band = o.schiebt ?? o.band;
	const fertig: Oeffnung = {
		art,
		feld: o.feld,
		quer,
		auf,
		band: band && (band === 'n' || band === 's') !== quer ? band : quer ? 'w' : 'n',
		fluegel: o.fluegel ?? 1,
		id: o.id ?? null,
		aussen: !an[a] || !an[c],
		hinaus: !an[auf],
		durchgang: art === 'tuer' && !o.auf,
		schiebt: !!o.schiebt,
		hoehe: o.hoehe ?? null
	};
	return { o: fertig, an: { [a]: an[a], [c]: an[c] }, in: an[auf] ?? an[GEGENUEBER[auf]] };
}

/** Das Loch und die Wand daneben, vor der eine offene Schiebetür steht. */
function bahn({ feld: [x, y, b, t], quer, band, fluegel: n }: Oeffnung): Rechteck {
	const je = (quer ? b : t) / n;
	const [vorn, hinten] = n > 1 ? [je, je] : band === 'n' || band === 'w' ? [je, 0] : [0, je];
	return quer ? [x - vorn, y, b + vorn + hinten, t] : [x, y - vorn, b, t + vorn + hinten];
}

/** Eine Schiebetür läuft eine Handbreit vor der Wand. */
const VOR_DER_WAND = 0.07;

/** Das ganze Türblatt muss auch mit rundem Strichende ins Bild passen. Der Ausschnitt bleibt beim Öffnen stehen. */
export function mit_aussentueren(rahmen: Rechteck, zimmer: Zimmer[]): Rechteck {
	const platz = [rahmen];
	for (const x of zimmer) {
		for (const o of x.oeffnungen) {
			if (o.art !== 'tuer' || !o.hinaus) continue;
			const [vx, vy] = RICHTUNG[o.auf];
			const weit = o.schiebt ? VOR_DER_WAND : (o.quer ? o.feld[2] : o.feld[3]) / o.fluegel;
			platz.push(mehr(verschoben(o.schiebt ? bahn(o) : o.feld, [vx * weit, vy * weit]), 0.05));
		}
	}
	return huelle(platz);
}

/** Wo die Flügel eines offenen Fensters stehen: schmale Streifen ins Zimmer, dort, wo das Band ist. */
function streifen(o: Oeffnung): Rechteck[] {
	const [x, y, b, t] = o.feld;
	const lang = o.quer ? b : t;
	const [vx, vy] = RICHTUNG[o.auf];
	const angeln = o.fluegel > 1 ? [0, lang] : [o.band === 'n' || o.band === 'w' ? 0 : lang];
	const je = lang / o.fluegel;
	return angeln.map((l): Rechteck => (o.quer ? [x + l - 0.1, vy > 0 ? y + t : y - je, 0.2, je] : [vx > 0 ? x + b : x - je, y + l - 0.1, je, 0.2]));
}

function blatt_bauen(h: Quelle, { id, name, schluessel }: Pick<Blatt, 'id' | 'name' | 'schluessel'>, plan: PlanEtage, { wand, unten, treppe }: { wand: number; unten: boolean; treppe: PlanTreppe | null }): Blatt {
	const alle = rohraeume(h, plan);
	const l = alle.filter(ist_flaeche);
	const treppen = plan.treppen ?? (treppe ? [treppe] : []);
	const haustuer = plan.tueren || !unten ? [] : haustuer_setzen(h, l, wand, plan.seiten);
	const tueren = plan.tueren ?? [...tueren_setzen(l, treppen.map((t) => t.feld)), ...haustuer];
	const fenster = plan.fenster ?? fenster_setzen(h, l, wand, { seiten: plan.seiten, tueren: tueren.map((t) => t.feld), haustuer: plan.tueren ? undefined : (haustuer[0]?.id ?? null) });
	const breit = huelle(alle.flatMap((x) => x.plan.feld))[2];
	const platz = (x: Rohraum) => platz_fuer(Object.values(h.geraete).some((g) => g.raum === x.id && ist_tor(g)) ? 'Garagentor' : (x.raum?.name ?? ''), breit);
	const mauern = [...l.flatMap((x) => x.plan.feld.map((r) => mehr(r, x.plan.wand ?? wand))), ...(plan.leer ?? []).map((r) => mehr(r, wand))];
	const garten = alle.filter((x) => x.plan.boden).flatMap((x) => x.plan.feld);
	// Was nur zum Teil im Garten liegt, ragt aus dem Bild. Ein Raum mit Wänden ist immer ganz zu sehen.
	const flaechen = [...alle.filter((x) => x.plan.dach).flatMap((x) => x.plan.feld), ...(plan.pflaster ?? [])];
	const rahmen = huelle([...mauern, ...garten, ...flaechen.filter((r) => !garten.some((g) => schneidet(g, r)))]);
	const sitze = [...tueren.map((o) => einsetzen(o, 'tuer', alle)), ...fenster.map((o) => einsetzen(o, 'fenster', alle)), ...(plan.tore ?? []).map((o) => einsetzen(o, 'tor', alle))];

	const zimmer = alle.map((x): Zimmer => {
		const im = (r: Rechteck) => bei(alle.toReversed(), [r[0] + r[2] / 2, r[1] + r[3] / 2]) === x;
		const eigene_treppen = treppen.filter((t) => im(t.feld));
		// Ein Blatt Tür braucht Platz zum Aufgehen, eine Schiebetür Wand neben sich, und davor muss jemand stehen können.
		const weg = [
			...sitze.filter((s) => s.o.art === 'tuer' && Object.values(s.an).includes(x)).map((s): Rechteck => {
				const seite = (Object.keys(s.an) as Himmel[]).find((q) => s.an[q] === x)!;
				const [ox, oy, ob, ot] = s.o.schiebt && s.o.auf === seite ? bahn(s.o) : s.o.feld;
				const tief = s.o.durchgang || s.o.schiebt || s.o.auf !== seite ? 0.45 : s.o.quer ? ob : ot;
				const [vx, vy] = RICHTUNG[seite];
				return [ox + Math.min(0, vx * tief), oy + Math.min(0, vy * tief), ob + Math.abs(vx * tief), ot + Math.abs(vy * tief)];
			}),
			...eigene_treppen.map((t) => t.feld)
		];
		const vor_fenstern = sitze.filter((s) => s.o.art === 'fenster' && s.in === x).map((s) => s.o.feld);
		const moebel = plan.moebel ? plan.moebel.filter(([, mx, my, mb, mt]) => im([mx, my, mb, mt])).map(([was, mx, my, mb, mt, mw = 'n']): Stellplatz => ({ was, feld: [mx, my, mb, mt], wand: mw })) : x.raum && x.art && ist_flaeche(x) ? einrichten(x, AUSSTATTUNG[x.art], weg, vor_fenstern, platz(x)) : [];
		const darauf = ist_flaeche(x) ? [] : alle.filter((n) => n !== x && !n.plan.boden && n.plan.feld.some((r) => x.plan.feld.some((q) => schneidet(q, r)))).flatMap((n) => n.plan.feld.map((r) => mehr(r, n.plan.wand ?? wand)));
		const halb = sitze.filter((s) => s.o.art === 'tuer' && !s.o.aussen).flatMap(({ o, an }) => {
			const [ox, oy, ob, ot] = o.feld;
			return [
				...(an.n === x ? [kasten([ox, oy, ob, ot / 2])] : []),
				...(an.s === x ? [kasten([ox, oy + ot / 2, ob, ot / 2])] : []),
				...(an.w === x ? [kasten([ox, oy, ob / 2, ot])] : []),
				...(an.o === x ? [kasten([ox + ob / 2, oy, ob / 2, ot])] : [])
			];
		});
		const im_bild = x.plan.feld.map((r) => schnitt(r, rahmen)).filter((r) => r !== null);
		const frei = (dazu: Rechteck[] = []) => freier_platz(im_bild.length ? im_bild : x.plan.feld, [...weg, ...darauf, ...moebel.map((m) => mehr(m.feld, LUFT)), ...dazu], platz(x));
		let text = x.plan.text ?? frei();
		if (!x.plan.text && text) {
			// Steht ein Fenster oder die Terrassentür offen, liefe ihr Flügel durch den Namen: Dann weicht er aus, wenn er woanders genauso gut hinpasst.
			const [nb, nt] = platz(x);
			const name: Rechteck = [text[0] + (text[2] - nb) / 2, text[1] + (text[3] - nt) / 2, nb, nt];
			const offen = sitze.filter((s) => s.o.art === 'fenster' && s.o.id && s.in === x).flatMap((s) => streifen(s.o));
			const besser = offen.some((r) => schneidet(r, name)) ? frei(offen) : null;
			if (besser && besser[2] >= nb && besser[3] >= nt) text = besser;
		}
		return {
			id: x.id,
			raum: x.raum,
			feld: x.plan.feld,
			bezug: huelle(x.plan.feld),
			umriss: x.umriss,
			art: x.plan.boden ? 'boden' : x.plan.dach ? `dach-${x.plan.dach}` : 'zimmer',
			rote_ziegel: x.plan.ziegel === 'rot',
			wand: x.plan.wand ?? wand,
			hoehe: x.plan.hoehe ?? null,
			flaeche: [...x.plan.feld.map(kasten), ...halb].join(''),
			text,
			daneben: !!text && !x.plan.feld.some((f) => drin(f, [text[0] + text[2] / 2, text[1] + text[3] / 2])),
			wert: x.plan.wert ?? null,
			licht: x.plan.licht ?? lampen(x),
			moebel: platten(moebel),
			fliesen: (plan.fliesen ?? (x.art && GEFLIEST.includes(x.art) ? x.plan.feld : [])).filter(im).map(kasten).join(''),
			oeffnungen: sitze.filter((s) => s.in === x && !s.o.durchgang).map((s) => s.o),
			treppen: eigene_treppen.map((t) => ({ feld: t.feld, nach: t.nach, stufen: t.stufen ?? Math.round((t.nach === 'n' || t.nach === 's' ? t.feld[3] : t.feld[2]) / 0.26) }))
		};
	});

	const naehte = l.flatMap((a, i) =>
		l.slice(i + 1).flatMap((b) =>
			kanten(a.umriss).flatMap((k) =>
				kanten(b.umriss).flatMap((n) => {
					const g = gegenueber(k, n);
					return g && g.abstand < OFFEN ? [k.quer ? `M${z(g.von)} ${k.lage}H${z(g.bis)}` : `M${k.lage} ${z(g.von)}V${z(g.bis)}`] : [];
				})
			)
		)
	);
	const rang = { boden: 0, zimmer: 1, 'dach-quer': 2, 'dach-laengs': 2 };
	return {
		id,
		name,
		schluessel,
		rahmen: mit_aussentueren(rahmen, zimmer),
		waende: mauern.map(kasten).join(''),
		leer: (plan.leer ?? []).map(kasten).join(''),
		naehte: naehte.join(''),
		pflaster: (plan.pflaster ?? []).map(kasten).join(''),
		loecher: sitze.flatMap(({ o }) => (o.art === 'fenster' ? [] : [{ feld: o.feld, id: o.id, art: o.art }])),
		kameras: plan.kameras ?? [],
		bildschirme: plan.bildschirme ?? [],
		maeher: plan.maeher ?? [],
		zimmer: zimmer.sort((a, b) => rang[a.art] - rang[b.art])
	};
}

/* ------------------------------------------------------------------ */
/* Alle Blätter                                                         */
/* ------------------------------------------------------------------ */

const mit_massen = (p: PlanEtage | PlanRaster): p is PlanEtage => 'raeume' in p;
/** Welche Räume ein Plan nennt. */
export const genannt = (p: PlanEtage | PlanRaster): string[] => (mit_massen(p) ? Object.keys(p.raeume) : [...new Set(p.zeilen.flatMap(woerter))].filter((id) => id !== FREI));
/** Ein Plan in Zeilen bekommt Maße. Nennt er sie selbst, bleibt er, wie er ist. */
export const vermessen = (g: Grundriss | null, p: PlanEtage | PlanRaster): PlanEtage => (mit_massen(p) ? p : { raeume: aus_zellen(aus_zeilen(p, g?.spalten), g?.wand ?? WAND) });

type Haushalt = Pick<Quelle, 'etagen' | 'raeume' | 'grundriss'>;
/**
 * Unter welchem Schlüssel der Einrichtung der Plan jeder Etage steht. Meist heißt er wie sie, für Dach und Draußen geht auch `dach` und `draussen`. Nennt er nur
 * Zimmer, gilt er, solange eins davon dort liegt. Sonst ist er übrig und gilt für eine Etage ohne Plan, deren Räume er genau nennt: Vielleicht heißt sie in Home
 * Assistant jetzt anders, oder es gibt dort erst seit Kurzem Etagen.
 */
export function plan_schluessel(h: Haushalt): Map<string, string> {
	const plaene = h.grundriss?.etagen ?? {};
	const auf = new Map(h.raeume.map((r) => [r.id, r.etage]));
	const wo = (k: string) => genannt(plaene[k]).flatMap((id) => auf.get(id) ?? []);
	const r = new Map<string, string>();
	for (const e of h.etagen) if (Object.hasOwn(plaene, e.id) && (e.art === 'draussen' || gezeichnet(h.grundriss, e.id) || wo(e.id).includes(e.id))) r.set(e.id, e.id);
	const ohne_plan = (art: Etage['art']) => h.etagen.filter((e) => e.art === art && !r.has(e.id));
	// Aufs Grundstück gehören alle Etagen draußen zusammen, ein Dach ist eins für sich.
	if (Object.hasOwn(plaene, 'draussen')) for (const e of ohne_plan('draussen')) r.set(e.id, 'draussen');
	if (Object.hasOwn(plaene, 'dach') && ![...r.values()].includes('dach')) {
		const da = ohne_plan('dach');
		const e = da.find((e) => wo('dach').includes(e.id)) ?? (gezeichnet(h.grundriss, 'dach') ? da[0] : undefined);
		if (e) r.set(e.id, 'dach');
	}
	const uebrig = Object.keys(plaene).filter((k) => k !== 'draussen' && ![...r.values()].includes(k) && !gezeichnet(h.grundriss, k));
	for (const e of [...ohne_plan('haus'), ...ohne_plan('dach')]) {
		const k = uebrig.find((k) => ((l) => l.length > 0 && l.every((x) => x === e.id) && l.length === h.raeume.filter((x) => x.etage === e.id).length)(wo(k)));
		if (k !== undefined) r.set(e.id, k);
	}
	return r;
}
/** Im selben Seitenverhältnis: Sonst springt die Höhe beim Blättern. Der Grund wächst mit. */
function einpassen(b: Blatt, verhaeltnis: number): Blatt {
	const [x, y, w, h] = b.rahmen;
	const [breit, hoch] = [Math.max(w, h / verhaeltnis), Math.max(h, w * verhaeltnis)];
	const rahmen: Rechteck = [z(x - (breit - w) / 2), z(y - (hoch - h) / 2), z(breit), z(hoch)];
	return { ...b, rahmen, zimmer: b.zimmer.map((r) => (r.art === 'boden' ? { ...r, feld: [rahmen], umriss: umriss([rahmen])!, flaeche: kasten(rahmen) } : r)) };
}

function bauen(h: Quelle): Blatt[] {
	const wand = h.grundriss?.wand ?? WAND;
	const auf = (e: Etage) => h.raeume.filter((r) => r.etage === e.id).sort(nach_rang);
	const schluessel = plan_schluessel(h);
	const plan_von = (e: Etage) => eigen(h.grundriss?.etagen, schluessel.get(e.id) ?? '');
	const art = (r: Raum) => zimmerart(h, r);
	/** Nennt ein Plan nur Zimmer, sagt er, wo sie liegen. Auf welcher Etage, weiß das Haus: Was inzwischen woanders ist, steht nur noch dort. */
	const umgezogen = (e: Etage, plan: PlanEtage | PlanRaster) => (gezeichnet(h.grundriss, schluessel.get(e.id)!) ? [] : genannt(plan).filter((id) => h.raeume.some((r) => r.id === id && r.etage !== e.id)));

	const draussen = h.etagen.filter((e) => e.art === 'draussen');
	const dach = h.etagen.filter((e) => e.art === 'dach');
	const unterm_dach = dach.flatMap(auf);
	// Ein einzelner Dachboden ist das Dach auf dem Lageplan. Wohnt dort jemand oder sind es mehrere Räume, ist es eine Etage wie jede andere.
	const boden = unterm_dach.length === 1 && !dach.some(plan_von) && art(unterm_dach[0]) === 'dachboden' ? unterm_dach[0] : null;
	const haus = [...h.etagen.filter((e) => e.art === 'haus'), ...(boden ? [] : dach)].sort(etagen_folge);
	/** Fürs Grundstück gilt einer, und nur mit Maßen. */
	const lage_plan = [...draussen.map(plan_von), eigen(h.grundriss?.etagen, 'draussen')].find((p): p is PlanEtage => !!p && mit_massen(p));
	/** Nur, was wirklich gezeichnet wird: Sonst fehlte ein Raum, den ein Plan nennt, der nicht zählt. */
	const verplant = new Set([...haus.flatMap((e) => ((p) => (p ? genannt(p).filter((id) => !umgezogen(e, p).includes(id)) : []))(plan_von(e))), ...(lage_plan ? genannt(lage_plan) : [])]);

	const entwurf = haus.flatMap((e, i) => {
		const plan = plan_von(e);
		const uebrig = auf(e).filter((r) => !verplant.has(r.id));
		if (!plan && !uebrig.length) return [];
		const gemessen = !!plan && mit_massen(plan);
		const roh: PlanEtage = plan ? ohne(vermessen(h.grundriss, plan), umgezogen(e, plan))! : { raeume: vorschlag(uebrig, art, wand) };
		return [{ e, unten: i === 0, gemessen, schluessel: plan ? schluessel.get(e.id)! : null, plan: anbauen(roh, plan ? uebrig : [], wand) }];
	});
	/** Wer in der Datei mehr nennt als Zimmer, nennt auch die Treppe, wenn er eine will. */
	const selbst = entwurf.filter((x) => !x.gemessen || nur_zimmer(x.plan));
	/** Was in der App entstand, darf rücken, damit die Treppen übereinanderstehen, sobald dort jemand etwas verschoben hat. */
	const aus_der_app = selbst.filter((x) => x.schluessel === null || (x.gemessen && !gezeichnet(h.grundriss, x.schluessel)));
	const treppen = treppen_setzen(selbst.map((x) => rohraeume(h, x.plan)), aus_der_app.some((x) => x.gemessen) ? aus_der_app.map((x) => selbst.indexOf(x)) : []);
	const etagen = entwurf.flatMap((x) => {
		const { treppe = null, versatz = [0, 0] as Punkt } = treppen[selbst.indexOf(x)] ?? {};
		const b = blatt_bauen(h, { id: x.e.id, name: x.e.name, schluessel: x.schluessel }, x.plan, { wand, unten: x.unten, treppe });
		return b.zimmer.some((y) => y.raum) ? [{ b, versatz }] : [];
	});
	const um = etagen.length ? huelle(etagen.map(({ b, versatz }) => verschoben(b.rahmen, versatz))) : null;

	const frei = (l: Raum[]) => l.filter((r) => !verplant.has(r.id));
	const [garten, dachboden] = [frei(draussen.flatMap(auf)), boden && !verplant.has(boden.id) ? boden : null];
	const lage = lage_plan ? anbauen(lage_plan, [...garten, ...(dachboden ? [dachboden] : [])], 0.2) : garten.length || dachboden ? lageplan(h, garten, dachboden, art) : null;
	const aussen = lage ? [blatt_bauen(h, { id: 'draussen', name: draussen[0]?.name ?? 'Draußen', schluessel: lage_plan ? 'draussen' : null }, lage, { wand: 0.2, unten: false, treppe: null })].filter((b) => b.zimmer.some((x) => x.raum)) : [];
	if (!lage_plan) for (const b of aussen) schmuecken(b, h.leistung?.sonne != null);

	const v = um ? Math.min(1.35, um[3] / um[2]) : aussen.length ? aussen[0].rahmen[3] / aussen[0].rahmen[2] : 1;
	return [...etagen.map(({ b, versatz: [dx, dy] }) => einpassen({ ...b, rahmen: verschoben(um!, [-dx, -dy]) }, um![3] / um![2])), ...aussen.map((b) => einpassen(b, v))];
}

let zuletzt: { schluessel: string; plan: Grundriss | null; blaetter: Blatt[] } | null = null;
/** Alle Blätter, das Erdgeschoss zuerst, der Lageplan zuletzt. Der Zustand des Hauses ändert daran nichts, also wird nur neu gerechnet, wenn sich am Haus selbst etwas ändert. */
export function blaetter(h: Quelle): Blatt[] {
	const schluessel = JSON.stringify([
		h.etagen,
		h.raeume.map((r) => [r.id, r.name, r.etage, r.rang, r.gross, r.wohl]),
		h.leistung?.sonne != null,
		Object.values(h.geraete).filter((g) => g.art === 'rollladen' || g.art === 'oeffnung' || g.art === 'tor').map((g) => [g.id, g.name, g.raum, g.rang, g.form, g.innen, g.tuer])
	]);
	// Kommt das Haus noch einmal ganz über die Leitung, ist es derselbe Plan in einem neuen Objekt. An den Blättern hängt, was schon gerechnet ist (lib/schein.ts).
	if (zuletzt?.schluessel === schluessel && (zuletzt.plan === h.grundriss || JSON.stringify(zuletzt.plan) === JSON.stringify(h.grundriss))) zuletzt.plan = h.grundriss;
	else zuletzt = { schluessel, plan: h.grundriss, blaetter: bauen(h) };
	// Die Räume selbst tragen Temperaturen: Sie kommen immer frisch aus dem Haus, hier zählt nur die Kennung.
	return zuletzt.blaetter;
}
/** Hat Hus diesen Raum selbst angeordnet? Nur dann zählt, ob er über die ganze Breite geht: Nennt die Einrichtung einen Plan für seine Etage, gilt der, und draußen gibt es keine Breite. */
export const selbst_angeordnet = (h: Quelle, raum: string): boolean => {
	const blatt = blaetter(h).find((b) => b.zimmer.some((x) => x.raum?.id === raum));
	return !!blatt && blatt.id !== 'draussen' && blatt.schluessel === null;
};

/* ------------------------------------------------------------------ */
/* Türen und Fenster zeichnen                                           */
/* ------------------------------------------------------------------ */

export type Fluegel = { /** Der Teil des Lochs, den er schließt. */ feld: Rechteck; blatt: string; zu: string; bogen: string; gekippt: string };
/** Die Flügel einer Öffnung: zu, aufgeschlagen mit ihrem Bogen und gekippt als Strich davor. Der erste ist der am Band. Eine Schiebetür steht offen daneben, ihr Bogen ist der gerade Weg zurück. */
export function fluegel(o: Oeffnung): Fluegel[] {
	const [x, y, b, t] = o.feld;
	const lang = o.quer ? b : t;
	const [vx, vy] = RICHTUNG[o.auf];
	// Fenster sitzen in der Mitte der Wand, Türen bündig auf der Seite, zu der sie aufgehen.
	const tiefe = (o.quer ? t : b) * (o.art === 'fenster' ? 0.55 : 1);
	const anfang = o.quer ? (vy > 0 ? y + tiefe : y + t - tiefe) : vx > 0 ? x + tiefe : x + b - tiefe;
	const p = (l: number, v: number): Punkt => (o.quer ? [z(x + l), z(anfang + vy * v)] : [z(anfang + vx * v), z(y + l)]);
	const je = lang / o.fluegel;
	const vorn = o.band === 'n' || o.band === 'w';
	const enden: [number, number][] = o.fluegel > 1 ? (vorn ? [[0, je], [lang, lang - je]] : [[lang, lang - je], [0, je]]) : [vorn ? [0, lang] : [lang, 0]];
	return enden.map(([h, c]) => {
		const ab = Math.min(h, c);
		const feld: Rechteck = o.quer ? [z(x + ab), y, z(je), t] : [x, z(y + ab), b, z(je)];
		if (o.schiebt) {
			const [weg, da, zu] = [2 * h - c, h, c].map((l) => p(l, VOR_DER_WAND).join(' '));
			return { feld, blatt: `M${da}L${weg}`, zu: `M${da}L${zu}`, bogen: `M${da}L${zu}`, gekippt: '' };
		}
		const [angel, zu, auf] = [p(h, 0), p(c, 0), p(h, je)];
		const kreuz = (auf[0] - angel[0]) * (zu[1] - angel[1]) - (auf[1] - angel[1]) * (zu[0] - angel[0]);
		const [a, e] = [p(h, 0.14), p(c, 0.14)];
		return { feld, blatt: `M${angel.join(' ')}L${auf.join(' ')}`, zu: `M${angel.join(' ')}L${zu.join(' ')}`, bogen: `M${auf.join(' ')}A${z(je)} ${z(je)} 0 0 ${kreuz > 0 ? 1 : 0} ${zu.join(' ')}`, gekippt: `M${a.join(' ')}L${e.join(' ')}` };
	});
}

/* ------------------------------------------------------------------ */
/* Für CSS                                                              */
/* ------------------------------------------------------------------ */

const prozent = (n: number) => `${z(n * 100)}%`;
/** Lage eines Rechtecks in einem anderen. */
export const lage = ([x, y, b, t]: Rechteck, um: Rechteck) => `left:${prozent((x - um[0]) / um[2])};top:${prozent((y - um[1]) / um[3])};width:${prozent(b / um[2])};height:${prozent(t / um[3])}`;
/** Der Umriss eines Zimmers um die Ecke, sonst `null`. */
export const ausschnitt = (x: Zimmer, [hx, hy, hb, ht]: Rechteck = um_zimmer(x)): string | null => {
	if (x.umriss.length <= 4) return null;
	return `polygon(${x.umriss.map(([px, py]) => `${prozent((px - hx) / hb)} ${prozent((py - hy) / ht)}`).join(', ')})`;
};
export const um_zimmer = (x: Zimmer): Rechteck => huelle(x.feld);
/** Was davon auf dem Blatt zu sehen ist. */
export const zu_sehen = (r: Rechteck, blatt: Blatt): Rechteck => schnitt(r, blatt.rahmen) ?? r;
