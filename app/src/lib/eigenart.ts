/**
 * Was an einer Maschine oder ihrer Steckdose anders ist als an der, an der die Regeln gemessen sind (lib/durchgang.ts), aus ihrem Verlauf. Es zählt nur,
 * was sich wiederholt und woran die Regel scheitert. Wo sie passt, kommt nichts heraus, und alles bleibt, wie es ist. Rein und getestet.
 */
import { ANZAHL, BEREITSCHAFT, GANZ_AUS, KURZ, laeufe, LANGE_STILL, minuten, regel, STEHT, type Eigenart, type Lauf, type Messpunkt, type Minuten, type Sorte } from './durchgang';

/** So oft muss es vorgekommen sein, und bei so vielen von allen. */
const [OFT, MEIST] = [3, 2 / 3];
const meist = (n: number, alle: number, teil = MEIST) => n >= OFT && n >= alle * teil;
/** So viele Durchgänge sieht es sich an, die jüngsten. Was im Sommer war, sagt nichts mehr, wenn seitdem eine neue Maschine dort steht. */
const JUENGSTE = 30;

/** So lange steht sie da und zieht dabei mehr, als die Regel für Stillstand hält. Fällt es so lange darunter, ist es vorbei. In Sekunden. */
const [STEHT_S, VORBEI_S] = [1800, 600];
/** Geht sie danach gleich aus, genügt weniger, wenn es die ganze Zeit derselbe Wert war: Das ist die Anzeige. */
const [ZEIGT_AN_S, DERSELBE] = [600, 1.4];
/** Zeigt sie nach dem Programm noch etwas an, wie viel Watt das sind, je Mal. Bleibt die Steckdose einmal stehen, sieht es auch so aus, nur jedes Mal anders. */
function stillstand(punkte: Messpunkt[], bis: number, ab: number): number[] {
	const l: number[] = [];
	let [stueck, tief]: [[watt: number, sekunden: number][], number] = [[], 0];
	const abschliessen = (geht_aus: boolean) => {
		const lang = stueck.reduce((s, [, dauer]) => s + dauer, 0);
		stueck.sort((a, b) => a[0] - b[0]);
		const bei = (teil: number) => ((rest) => stueck.find(([, dauer]) => (rest -= dauer) <= 0)?.[0] ?? 0)(lang * teil);
		// Was nur ab und zu mehr zieht, zählt nicht.
		if (lang >= STEHT_S || (geht_aus && lang >= ZEIGT_AN_S && bei(0.95) <= bei(0.05) * DERSELBE)) l.push(bei(0.95));
		[stueck, tief] = [[], 0];
	};
	punkte.forEach(([t, w], i) => {
		const dauer = (punkte[i + 1]?.[0] ?? bis) - t;
		if (w > ab && w <= STEHT) stueck.push([w, dauer]);
		if (w > STEHT || (w <= ab && (tief += dauer) > VORBEI_S)) abschliessen(w <= ab);
	});
	abschliessen(false);
	return l.slice(-JUENGSTE);
}
const etwa_gleich = (l: number[], um: (mitte: number) => number) => {
	const mitte = l.toSorted((a, b) => a - b)[l.length >> 1];
	return l.filter((x) => Math.abs(x - mitte) <= um(mitte));
};
const fertige = (m: Minuten, sorte: Sorte, e: Eigenart): Lauf[] => laeufe(m, sorte, [], e).filter((x) => x.fertig).slice(-JUENGSTE);
/** Ab wie viel Watt sie dann arbeitet. */
function arbeitet_ab(punkte: Messpunkt[], bis: number, sorte: Sorte): number | undefined {
	const gleich = etwa_gleich(stillstand(punkte, bis, regel(sorte).ab), (w) => w * 0.2);
	if (gleich.length < OFT) return undefined;
	const ab = Math.round(Math.max(...gleich) * 1.25 + 1);
	return meist(gleich.length, fertige(minuten(punkte, punkte[0][0], bis, sorte, { ab }), sorte, { ab }).length, 0.4) ? ab : undefined;
}

/** Heizt eine Spülmaschine nie so stark, wie die Regel es verlangt, an 120 Volt etwa: ab wann sie es tut. */
function heizt_ab({ mittel }: Minuten, sorte: Sorte): number | undefined {
	const am_meisten = mittel.reduce((a, w) => (w > a ? w : a), 0);
	return am_meisten >= 300 && am_meisten < regel(sorte).heizt && mittel.filter((w) => w > am_meisten * 0.8).length >= 10 ? Math.round(am_meisten * 0.6) : undefined;
}

/* ------------------------------------------------------------------ */
/* Pause im Programm, oder hat jemand nachgelegt?                       */
/* ------------------------------------------------------------------ */

/** Wann ein Durchgang anfing und aufhörte, auf die Sekunde, in Minuten. */
export type Spanne = { von: number; bis: number };
/** Gerechnet wird sonst in ganzen Minuten. `l` in Sekunden und der Reihe nach. */
export function auf_die_sekunde(punkte: Messpunkt[], ab: number, l: Spanne[]): Spanne[] {
	let i = 0;
	return l.map(({ von, bis }) => {
		while (i < punkte.length - 1 && (punkte[i][0] < von || punkte[i][1] <= ab)) i++;
		const s = { von: punkte[i][0] / 60, bis: bis / 60 };
		// Ein Wert gilt, bis der nächste kommt.
		for (; i < punkte.length && punkte[i][0] < bis; i++) if (punkte[i][1] > ab) s.bis = (punkte[i + 1]?.[0] ?? bis) / 60;
		return s;
	});
}

/** Länger weicht keine ein, danach räumt eher jemand um. In Minuten, wie alles hier. */
const EINWEICHEN = 20;
/** Wann im Programm, schwankt um so viele: Kaltes Wasser braucht länger, bis es heiß ist. */
const ETWA_DORT = 3;
/** So lange lief sie, und so lange war es danach still. */
type Halt = { nach: number; still: number };
/** Wo es gleich weiterging, alle an derselben Stelle, und wie oft dort wirklich Schluss war. */
type Stelle = { halte: Halt[]; zu_ende: number };

/** Auf zehn Sekunden genau gleich, das trifft dreimal nacheinander nur eine Maschine. Oder wenigstens auf eine Minute. */
const [SCHARF, GROB] = [1 / 6, 1];
/**
 * Wo es gleich weiterging, war das Ende davor vielleicht keins: Die Maschine weichte ein. Oder jemand hat nachgelegt. Eine Maschine tut es immer an
 * derselben Stelle im Programm und immer gleich lang. Ein Mensch ist mal nach vier Minuten da und mal nach zehn, und nach der letzten Ladung kommt
 * nichts mehr. Gezählt wird ab dem Anfang eines Programms, und ob nach dem jüngsten Durchgang noch etwas kommt, weiß niemand.
 */
function stellen(l: Spanne[]): Stelle[] {
	const alle = l.slice(0, -1).map((x, i) => ({ nach: x.bis - x.von, still: l[i + 1].von - x.bis, davor: x.von - (l[i - 1]?.bis ?? -Infinity) }));
	const gleich_weiter = alle.filter((x) => x.still <= EINWEICHEN);
	// War es davor genauso lang still wie schon öfter, ist er selbst nur der Rest von einem.
	const ganze = alle.filter((x) => gleich_weiter.filter((y) => Math.abs(y.still - x.davor) <= SCHARF).length < OFT);
	const s: Stelle[] = [];
	for (let halte: Halt[] = ganze.filter((x) => x.still <= EINWEICHEN); halte.length; ) {
		const [dort, mitte] = die_meisten(halte, 'nach', ETWA_DORT);
		s.push({ halte: dort, zu_ende: ganze.filter((x) => x.still > EINWEICHEN && Math.abs(x.nach - mitte) <= ETWA_DORT).length });
		halte = halte.filter((h) => !dort.includes(h));
	}
	return s;
}
/** Die größte Gruppe, die höchstens um `um` von einem davon abweicht, und dieser Wert. */
const die_meisten = (l: Halt[], was: keyof Halt, um: number): [Halt[], number] =>
	l.map((m): [Halt[], number] => [l.filter((h) => Math.abs(h[was] - m[was]) <= um), m[was]]).reduce((a, b) => (b[0].length > a[0].length ? b : a));

/** So viele an einer Stelle müssen gleich lang sein, damit es eine Pause ist. */
const FAST_ALLE = 0.8;
/** Die Pausen, die zum Programm gehören. Ist dort zufällig auch ein anderes zu Ende, braucht es eine mehr. Sind sie nur auf eine Minute gleich, erst recht, und zu Ende war sie dort nie. */
const pausen = (l: Spanne[]): Halt[] | undefined =>
	stellen(l)
		.map(({ halte, zu_ende }) => {
			const [[scharf], [grob]] = [SCHARF, GROB].map((um) => die_meisten(halte, 'still', um));
			if (scharf.length >= (zu_ende ? OFT + 1 : OFT) && scharf.length >= halte.length * FAST_ALLE && scharf.length * 3 >= zu_ende) return scharf;
			return grob.length >= ANZAHL && grob.length >= halte.length * FAST_ALLE && !zu_ende ? grob : [];
		})
		.find((h) => h.length);
/** Stand sie dort mal kurz und mal lang still, hat doch jemand nachgelegt. */
const widerlegt = (l: Spanne[], bis: number): boolean => stellen(l).some(({ halte }) => halte.length >= OFT && halte.every((h) => h.nach <= bis) && !meist(die_meisten(halte, 'still', GROB)[0].length, halte.length));

/**
 * Kennt Hus sie gut genug, um gleich zu sagen, dass sie fertig ist? Dafür braucht es ein paar ganze Durchgänge. Ging es an einer Stelle meistens nach
 * genau gleich vielen Minuten weiter, oder ungefähr, wenn sie dort noch nie aufhörte, war der davor wohl nur ein halber. Kam das schon zweimal vor, und
 * Hus hat trotzdem keine Pause daraus gelernt, weiß es noch nicht genug.
 */
export function vertraut(l: Spanne[]): boolean {
	const halbe = stellen(l.slice(-JUENGSTE)).filter(({ halte, zu_ende }) => {
		const [scharf, grob] = [SCHARF, GROB].map((um) => die_meisten(halte, 'still', um)[0].length);
		return (scharf > 1 && scharf > halte.length / 2) || (!zu_ende && grob >= halte.length * FAST_ALLE);
	});
	return l.length - halbe.reduce((n, s) => n + s.halte.length, 0) >= ANZAHL && !halbe.some((s) => s.halte.length > 1);
}

/* ------------------------------------------------------------------ */
/* Alles zusammen                                                       */
/* ------------------------------------------------------------------ */

/**
 * Was an ihr anders ist. `kennt`: was Hus davon schon weiß. Was sich bei jedem Durchgang zeigen müsste, gilt nur weiter, solange der Verlauf zu wenige
 * hat, etwa nach zwei Wochen Urlaub. Was nur in manchem Programm vorkommt, bleibt, bis etwas dagegen spricht.
 */
export function eigenart(punkte: Messpunkt[], bis: number, sorte: Sorte, kennt: Eigenart = {}): Eigenart {
	if (!punkte.length) return kennt;
	const spuelt = sorte === 'spuelmaschine';
	const je_minute = (e: Eigenart) => minuten(punkte, punkte[0][0], bis, sorte, e);
	const ab = arbeitet_ab(punkte, bis, sorte);
	let e: Eigenart = ab ? { ab } : {};
	const heizt = spuelt && heizt_ab(je_minute(e), sorte);
	if (heizt) e = { ...e, heizt };
	// Arbeitet sie erst ab mehr Watt, als Hus dachte, war auch das andere aus falschen Durchgängen gelesen.
	const { pause, ...sonst } = ab && !(Math.abs(ab - (kennt.ab ?? 0)) <= ab * GENUG_GLEICH) ? {} : kennt;
	const weiss: Eigenart = { ...sonst, ...(pause && !widerlegt(genaue(punkte, je_minute(e), sorte, e), pause.bis) && { pause }) };
	if (!spuelt) e = { ...e, ...(weiss.leise && { leise: true }), ...(weiss.pause && { pause: weiss.pause }) };
	// Was sich an einem zeigt, ändert, was ein Durchgang ist. Deshalb noch einmal von vorn, bis nichts mehr dazukommt.
	for (let mal = 0; mal < 6; mal++) {
		const dazu = aus_den_laeufen(punkte, je_minute(e), sorte, e);
		if (!dazu) break;
		e = { ...e, ...dazu };
	}
	return fertige(je_minute(e), sorte, e).length < ANZAHL ? { ...weiss, ...e } : e;
}

const genaue = (punkte: Messpunkt[], m: Minuten, sorte: Sorte, e: Eigenart): Spanne[] => auf_die_sekunde(punkte, regel(sorte, e).ab, fertige(m, sorte, e).map((x) => ({ von: m.ab + x.von * 60, bis: m.ab + x.bis * 60 })));

/** Das Erste, was dort nicht zur Regel passt. */
function aus_den_laeufen(punkte: Messpunkt[], m: Minuten, sorte: Sorte, e: Eigenart): Eigenart | null {
	const r = regel(sorte, e);
	const spuelt = sorte === 'spuelmaschine';
	const werte = r.an === 'spitze' ? m.spitze : m.mittel;
	const l = fertige(m, sorte, e);
	/** Nach so vielen Minuten ging es weiter, solange die Regel ohnehin noch wartet. -1: gar nicht. */
	const weiter = (x: Lauf) => werte.slice(x.bis, x.bis + r.stille).findIndex((w) => w > r.ab);
	// Fast kein Strom, und doch war es nicht das Ende. So schnell legt niemand nach. Eine Spülmaschine hört man vielleicht erst beim Abpumpen wieder, und das
	// kommt jedes Mal nach gleich vielen Minuten. Wer die Tür öffnet, tut es irgendwann.
	const danach = l.flatMap((x) => (m.mittel[x.bis] < BEREITSCHAFT && weiter(x) >= 0 ? [{ n: weiter(x), x }] : []));
	const wieder = danach.filter(({ n }) => danach.filter((y) => Math.abs(y.n - n) <= 1).length >= OFT);
	if (!e.leise && meist(wieder.length, l.length, spuelt ? 0.4 : 0)) {
		const kurz = wieder.filter(({ n, x }) => werte.slice(x.bis + n, x.bis + n + 2 * KURZ).filter((w) => w > r.ab).length <= KURZ).map(({ n }) => n);
		return { leise: true, ...(spuelt && kurz.length && { pumpt: { von: Math.min(LANGE_STILL, ...kurz.map((n) => n - 2)), bis: Math.max(...kurz) + 5 } }) };
	}
	const p = !spuelt && pausen(genaue(punkte, m, sorte, e));
	if (p) return { pause: { bis: Math.max(e.pause?.bis ?? 0, ...p.map((h) => Math.round(h.nach) + SPIEL)), still: Math.max(e.pause?.still ?? 0, ...p.map((h) => Math.ceil(h.still) + 2)) } };
	if (!e.geht_aus && !e.leise && meist(l.filter((x) => m.mittel[x.bis] < GANZ_AUS).length, l.length)) return { geht_aus: true };
	// Zu Ende, weil lange genug nichts kam.
	const verstummt = l.filter((x) => !x.ganz && x.arbeit === x.bis && weiter(x) < 0 && (e.leise || !(m.mittel[x.bis] < GANZ_AUS)));
	return spuelt && !e.pumpt && !e.pumpt_nicht && meist(verstummt.length, l.length) ? { pumpt_nicht: true } : null;
}
/** So viele Minuten später als bisher darf die Pause anfangen. */
const SPIEL = 10;

const GENUG_GLEICH = 0.25;
/** Ist es im Grunde dasselbe? Auf ein Watt oder eine Minute kommt es nicht an, sonst fingen die Vorbilder nach jedem Nachlesen von vorn an. */
export function etwa_dasselbe(a: Eigenart, b: Eigenart): boolean {
	const zahlen = ({ ab, heizt, pause, geht_aus, leise, pumpt, pumpt_nicht }: Eigenart) => [ab, heizt, pause?.bis, pause?.still, pumpt?.von, pumpt?.bis, geht_aus, leise, pumpt_nicht].map((x) => Number(x ?? 0));
	const andere = zahlen(b);
	return zahlen(a).every((x, i) => Math.abs(x - andere[i]) <= Math.max(x, andere[i]) * GENUG_GLEICH);
}
