/**
 * Wie hell es auf einem Blatt gerade ist. Raster und Karten (lib/licht.ts) sind teuer und
 * ändern sich nur, wenn eine Tür auf- oder zugeht oder jemand eine Leuchte versetzt. Sie
 * bleiben deshalb liegen, solange Hus offen ist.
 */
import type { Blatt } from './grundriss';
import type { Haus } from './haus';
import { helligkeiten, kraft, quellen, type Quelle } from './leuchten';
import { karte, kraft_darunter, kraft_fuer, raster, strom, zaehlen, type Karte, type Raster, type Stelle } from './licht';

export type Schein = { r: Raster; e: Float32Array };

/** Durch Türen fällt Licht, wenn sie nicht zu sind: Ohne Kontakt sind sie im Plan offen gezeichnet. Ein Tor muss sagen, dass es offen ist. */
export const offen = (h: Haus, { id, art }: Blatt['loecher'][number]) => {
	const g = h.geraete[id ?? ''];
	return art === 'tor' ? g?.stand === 'offen' && !g.weg : !g || g.weg || g.stand !== 'zu';
};

type Gemerkt = { r: Raster; karten: Map<string, Karte> };
const merke = new WeakMap<Blatt, Map<string, Gemerkt>>();
/** Mehr Stellungen der Türen behält niemand. */
const STELLUNGEN = 6;
/** Beim Versetzen entsteht mit jedem Bild eine neue. */
const KARTEN = 300;

function gemerkt(blatt: Blatt, h: Haus): Gemerkt {
	const wie = blatt.loecher.map((o) => (offen(h, o) ? 1 : 0)).join('');
	const je = merke.get(blatt) ?? new Map<string, Gemerkt>();
	merke.set(blatt, je);
	const m = je.get(wie) ?? { r: raster(blatt, (o) => offen(h, o)), karten: new Map() };
	je.delete(wie);
	je.set(wie, m);
	if (je.size > STELLUNGEN) je.delete(je.keys().next().value!);
	return m;
}

function karte_von({ r, karten }: Gemerkt, s: Stelle, raum: number): Karte {
	const schluessel = `${raum}|${s.ort}|${s.bis ?? ''}|${s.weite}`;
	const k = karten.get(schluessel) ?? karte(r, s, raum);
	// Die zuletzt gebrauchten stehen hinten: Weg kommt, was am längsten niemand wollte.
	karten.delete(schluessel);
	karten.set(schluessel, k);
	if (karten.size > KARTEN) karten.delete(karten.keys().next().value!);
	return k;
}

/** Woran sich zeigt, dass es anders aussieht: Der Strom meldet sich alle zwei Sekunden, das Licht selten. */
export function lage(blatt: Blatt, h: Haus): string {
	const wie = helligkeiten(h);
	const l = quellen(h, blatt).map(({ leuchte: x, raum, stellen }) => `${raum}:${x.ort ? 'ort' : 'raum'}:${stellen.map((s) => `${s.ort}/${s.bis ?? ''}/${s.weite}`)}:${x.lumen}:${wie.get(x.id) ?? 0}`);
	return `${blatt.loecher.map((o) => (offen(h, o) ? 1 : 0)).join('')} ${l.join(' ')}`;
}

/**
 * Wie hell ein Raum mindestens wird, wenn darin eine Lampe ohne Platz brennt. Hus verteilt ihren
 * Schein über den ganzen Raum, und gedimmt sähe man sonst nicht, dass sie an ist.
 */
const mindestens = (prozent: number) => 0.09 + 0.1 * strom(prozent);
/** Und wie hell es direkt unter einer Lampe mindestens ist, die einen Platz hat. Auch ein Nachtlicht soll man sehen. */
const darunter = (prozent: number) => 0.07 + 0.05 * strom(prozent);
/** So viel Boden rechnet Hus einer Lampe draußen zu, in m². */
const DRAUSSEN = 25;

function* schritte(blatt: Blatt, h: Haus): Generator<void, Schein> {
	const m = gemerkt(blatt, h);
	const wie = helligkeiten(h);
	const an = quellen(h, blatt).flatMap((q: Quelle) => {
		const prozent = wie.get(q.leuchte.id) ?? 0;
		const voll = kraft(q.leuchte, prozent);
		return prozent ? [{ ...q, prozent, kraft: q.leuchte.ort ? Math.max(voll, kraft_darunter(darunter(prozent), q.leuchte.weite)) : voll }] : [];
	});
	/** Um wie viel die Lampen ohne Platz je Raum heller werden müssen. */
	const mehr = new Map<number, number>();
	for (const raum of new Set(an.filter((q) => !q.leuchte.ort).map((q) => q.raum))) {
		const [mit, ohne] = [true, false].map((p) => an.filter((q) => q.raum === raum && !!q.leuchte.ort === p).reduce((n, q) => n + q.kraft * (p ? q.stellen.length : 1), 0));
		const soll = kraft_fuer(mindestens(Math.max(...an.filter((q) => q.raum === raum && !q.leuchte.ort).map((q) => q.prozent))), m.r.flaeche[raum] || DRAUSSEN);
		mehr.set(raum, ohne ? Math.max(1, (soll - mit) / ohne) : 1);
	}
	const teile: { karte: Karte; anteil: number }[] = [];
	for (const q of an) {
		const anteil = q.kraft * q.je * (q.leuchte.ort ? 1 : mehr.get(q.raum)!);
		for (const s of q.stellen) {
			yield;
			teile.push({ karte: karte_von(m, s, q.raum), anteil });
		}
	}
	yield;
	return { r: m.r, e: zaehlen(m.r, teile) };
}

/** Dieselbe Rechnung am Stück. */
export function schein(blatt: Blatt, h: Haus): Schein {
	const rechnung = schritte(blatt, h);
	let teil = rechnung.next();
	while (!teil.done) teil = rechnung.next();
	return teil.value;
}

/** Nur der letzte fertige Schein je Blatt. So ist er bei der Rückkehr aus einem Zimmer gleich da. */
const fertig = new WeakMap<Blatt, { stand: string; bild: Schein }>();
const ZEIT_MS = 6;

/** Zwischen zwei Leuchtstellen dürfen Tipps durch. Beim Wechsel der Lage entfällt der nächste Schritt. */
export function beleuchten(blatt: Blatt, h: Haus, stand: string, zeigen: (bild: Schein, sofort: boolean) => void) {
	const da = fertig.get(blatt);
	if (da?.stand === stand) {
		zeigen(da.bild, true);
		return;
	}

	const rechnung = schritte(blatt, h);
	function weiter() {
		const bis = performance.now() + ZEIT_MS;
		do {
			const teil = rechnung.next();
			if (teil.done) {
				fertig.set(blatt, { stand, bild: teil.value });
				zeigen(teil.value, false);
				return;
			}
		} while (performance.now() < bis);
		uhr = setTimeout(weiter, 0);
	}

	// Erst nach der Hydration anfangen, damit die Etagenknöpfe schon reagieren.
	let uhr = setTimeout(weiter, 0);
	return () => clearTimeout(uhr);
}
