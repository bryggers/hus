/**
 * „Rückgängig“ nach „Alle aus“. Bevor das Licht ausgeht, hält Hus fest, was brennt, und hört
 * danach mit, ob jemand an einer Lampe war. Zurück kommt nur, was seitdem in Ruhe blieb. Der
 * Browser nennt dafür eine Nummer, nie eine Lampe oder Helligkeit. Rein und getestet
 * (tests/rueckgaengig.test.ts), die Zustände kommen aus haus.ts.
 */
import type { Zurueck } from '#lib/vorab';

/** Im Browser steht es zehn Sekunden da. Der Rest ist für den Weg, und wenn dort noch steht, welche Lampe nicht reagiert hat. */
const GILT_MS = 20_000;
/** Zwei Tipps so kurz nacheinander sind einer. */
const DOPPELT_MS = 1500;
/** So lange darf eine Lampe noch dunkler werden, bis sie aus ist. Danach war es jemand. */
const AUSKLINGEN_MS = 3000;
/** Manche melden beim Nachsehen eine Stufe daneben. */
const SPIEL = 3;

/** Was ein Leuchtmittel gerade meldet. `brightness` von 0 bis 255, fehlt bei allem, was sich nicht dimmen lässt. */
export type Mittel = { id: string; an: boolean; weg: boolean; brightness?: unknown };
/** Eine Lampe und was in ihr steckt, bei einer einzelnen sie selbst. Leer, wenn Hus die Mitglieder einer Gruppe nicht kennt. `mitglieder`: alle, auch die, von denen Hus noch keinen Stand hat. */
export type Lampe = Mittel & { hell: number | null; einzeln: Mittel[]; mitglieder?: string[] };
/** Ein Aufruf: an wen und wie hell. */
export type Wieder = { ziel: string[]; brightness?: unknown };

const leuchtmittel = (l: Lampe): Mittel[] => (l.einzeln.length ? l.einzeln : [l]);
const mitglieder = (l: Lampe): string[] => (l.mitglieder?.length ? l.mitglieder : leuchtmittel(l).map((x) => x.id));
/**
 * Womit eine Lampe wieder so brennt wie eben, leer, wenn in ihr nichts brannte. Eine Gruppe meldet nur einen
 * Mittelwert und manchmal noch „an“, wenn schon alles aus ist. An sie selbst geht es deshalb nur, wenn genau das in
 * ihr steckt, was gebrannt hat, und alles gleich hell war. `jetzt`: was inzwischen in ihr steckt.
 */
export function wie_eben(l: Lampe, jetzt: Lampe = l): Wieder[] {
	const brennt = leuchtmittel(l).filter((x) => x.an && !x.weg);
	const drin = mitglieder(jetzt);
	const stufen = [...new Set(brennt.map((x) => x.brightness))];
	if (stufen.length === 1 && drin.length === brennt.length && brennt.every((x) => drin.includes(x.id))) return [{ ziel: [l.id], brightness: stufen[0] }];
	return stufen.map((b) => ({ ziel: brennt.filter((x) => x.brightness === b).map((x) => x.id), brightness: b }));
}

type Gemerkt = {
	lampe: Lampe;
	/** Je Leuchtmittel, wie hell es war und wie dunkel es seitdem schon war. `0` ist aus. */
	stufen: Map<string, { von: number; tief: number }>;
	angefasst: boolean;
	/** Welche Tipps sie ausgemacht haben. */
	durch: Set<Tipp>;
};
/** `gilt`: Sein Auftrag ging hinaus. Bis dahin bietet er nichts an. */
type Tipp = { gilt: boolean };
const gilt = (g: Gemerkt) => !g.angefasst && [...g.durch].some((t) => t.gilt);
type Zettel = { nr: number; wer: string; ziel: string; wann: number; lampen: Map<string, Gemerkt> };

/** `sonst`: Brennt es und sagt nicht, wie hell. */
const stufe = (m: Mittel, sonst = 255) => (!m.an ? 0 : typeof m.brightness === 'number' ? m.brightness : sonst);
const neu = (lampe: Lampe): Gemerkt => ({ lampe, stufen: new Map(leuchtmittel(lampe).map((m) => [m.id, { von: stufe(m), tief: stufe(m) }])), angefasst: false, durch: new Set() });

/** Eine Lampe, die wir ausmachen, wird nur dunkler, bis sie aus ist. Geht sie wieder an, wird sie heller oder hört sie auf halbem Weg auf, war es jemand. */
function mithoeren(g: Gemerkt, m: Mittel, seit: number) {
	const s = g.stufen.get(m.id);
	if (!s || m.weg) return;
	const jetzt = stufe(m, s.tief || 255);
	if (jetzt && (!s.tief || jetzt > s.tief + SPIEL || (jetzt < s.von - SPIEL && seit > AUSKLINGEN_MS))) g.angefasst = true;
	s.tief = Math.min(s.tief, jetzt);
}

export class Merkzettel {
	#offen: Zettel[] = [];
	/** Nicht ab eins: Nach einem Neustart meinte eine alte Nummer sonst etwas anderes. */
	#nr = Date.now();

	/**
	 * Vor dem Ausschalten: `lampen` ist, was gerade an ist. Hat Home Assistant angenommen, sagt `angebot`, was der Browser
	 * anbieten kann, sonst nichts. Ging es sicher nicht hinaus, nimmt `streichen` diesen Tipp zurück. Kam nur ein Fehler
	 * zurück, ist das Licht womöglich trotzdem aus: Dann zählt er (`gilt`), falls gleich ein zweiter Tipp gelingt.
	 */
	merken(wer: string, ziel: string, lampen: Lampe[], jetzt: number): { angebot: () => Zurueck | undefined; gilt: () => void; streichen: () => void } {
		this.#offen = this.#offen.filter((z) => jetzt - z.wann < GILT_MS);
		// Beim zweiten Tipp ist ein Teil schon aus. Zurück sollen trotzdem alle.
		const zettel = this.#offen.find((x) => x.wer === wer && x.ziel === ziel && jetzt - x.wann < DOPPELT_MS) ?? { nr: ++this.#nr, wer, ziel, wann: jetzt, lampen: new Map<string, Gemerkt>() };
		if (!this.#offen.includes(zettel)) this.#offen.push(zettel);
		zettel.wann = jetzt;
		const tipp: Tipp = { gilt: false };
		for (const l of lampen) {
			if (!wie_eben(l).length) continue;
			const da = zettel.lampen.get(l.id);
			const g = da && !da.angefasst ? da : neu(l);
			g.durch.add(tipp);
			zettel.lampen.set(l.id, g);
		}
		return {
			gilt: () => void (tipp.gilt = true),
			angebot: () => {
				tipp.gilt = true;
				const l = this.#offen.includes(zettel) ? [...zettel.lampen.values()].filter(gilt) : [];
				return l.length ? { nr: zettel.nr, lampen: Object.fromEntries(l.map((g) => [g.lampe.id, g.lampe.hell])) } : undefined;
			},
			streichen: () => {
				for (const [id, g] of zettel.lampen) if (g.durch.delete(tipp) && !g.durch.size) zettel.lampen.delete(id);
			}
		};
	}

	/** Home Assistant meldet etwas von einem Leuchtmittel. */
	gehoert(m: Mittel, jetzt: number) {
		for (const z of this.#offen) for (const g of z.lampen.values()) mithoeren(g, m, jetzt - z.wann);
	}

	#finden = (wer: string, ziel: string, nr: number | undefined, jetzt: number) => this.#offen.find((x) => x.nr === nr && x.wer === wer && x.ziel === ziel && jetzt - x.wann < GILT_MS);

	/** Um welche Lampen es bei dieser Nummer geht. Leer: Sie gilt nicht. */
	worum(wer: string, ziel: string, nr: number | undefined, jetzt: number): string[] {
		return [...(this.#finden(wer, ziel, nr, jetzt)?.lampen.values() ?? [])].filter(gilt).map((g) => g.lampe.id);
	}

	/**
	 * Was davon zurückkommt. Einmal, und nur für den, der ausgeschaltet hat. `stand`: eine Lampe, wie sie jetzt ist. Einen
	 * Umbau des Hauses übersteht es, denn dafür genügt schon eine Einstellung. Was sich nicht meldet, bleibt aus.
	 */
	einloesen(wer: string, ziel: string, nr: number | undefined, jetzt: number, stand: (id: string) => Lampe): { id: string; wieder: Wieder[] }[] {
		const z = this.#finden(wer, ziel, nr, jetzt);
		if (!z) return [];
		this.#offen = this.#offen.filter((x) => x !== z);
		return [...z.lampen.values()].flatMap((g) => {
			for (const id of g.stufen.keys()) mithoeren(g, stand(id), jetzt - z.wann);
			const heute = stand(g.lampe.id);
			// Was inzwischen aus der Gruppe genommen wurde, gehört nicht mehr dazu.
			const drin = mitglieder(heute);
			const einzeln = leuchtmittel(g.lampe).filter((m) => m.an && drin.includes(m.id) && !stand(m.id).weg);
			return !gilt(g) || !einzeln.length ? [] : [{ id: g.lampe.id, wieder: wie_eben({ ...g.lampe, einzeln }, heute) }];
		});
	}

	/** Die Leitung war weg. Ob in der Zeit jemand an einer Lampe war, weiß niemand. */
	vergessen() {
		this.#offen = [];
	}
}
