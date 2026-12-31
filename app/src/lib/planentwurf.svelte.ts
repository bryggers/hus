/**
 * Was jemand im Editor am Grundriss ändert, bis es gesichert ist (routes/einstellungen/grundriss).
 *
 * Zu sehen ist es sofort. Hinaus geht eins nach dem anderen, und was dabei überholt ist, gar nicht erst. Scheitert eins, gilt dort wieder, was gesichert ist, und
 * alles andere geht trotzdem hinaus. Darunter liegt immer das Haus, wie es über die Leitung kommt: Was sich in Home Assistant ändert oder jemand an einem anderen
 * Gerät verschiebt, steht hier auch. Zurücknehmen lässt sich, was seitdem niemand sonst angefasst hat.
 */
import type { Ergebnis } from './aktion';
import type { Etage, Haus } from './haus';
import { eingesetzt, plan_von, SCHNELLER, umgezogen, type Plan } from './umraeumen';

type Plaene = Record<string, Plan | null>;
/** `davor`: was gesichert war, auf jeder Etage, an der sich etwas tat, `danach`: was dort liegen muss, damit es sich noch zurücknehmen lässt. */
type Schritt = { umzug: { raum: string; von: string; nach: string } | null; davor: Plaene; danach: Record<string, string> };
type Auftrag = {
	nr: number;
	umzug: { raum: string; nach: string } | null;
	plaene: Plaene;
	/** Was die Seite für gesichert hält. */
	davor: Plaene;
	/** Was er zurücknimmt. Scheitert er, steht es wieder zur Wahl. */
	zurueck: Schritt[];
	/** Gesichert: was jetzt gilt, der wievielte Umbau des Hauses das war, und bei welchem die Seite stand, als er hinausging. */
	fertig: { plaene: Plaene; bau: number; davor: number } | null;
};
/** Was der Server antwortet (routes/einstellungen/grundriss/+page.server.ts). */
export type Antwort = Ergebnis<{ plan?: Plan | null; plaene?: Plaene; bau: number }>;
type Umgebung = {
	/** Das Haus, wie es über die Leitung kommt. */
	haus: () => Haus;
	/** Alle Etagen, auch die, auf denen noch kein Raum liegt. */
	etagen: () => Etage[];
	senden: (aktion: 'setzen' | 'etage', felder: Record<string, string>) => Promise<Antwort>;
	melden: (text: string) => void;
	/** Liest das Haus neu. */
	nachladen: () => Promise<unknown>;
};

const text = (p: Plan | null) => JSON.stringify(p);
const WIEDER = 'Es gilt wieder, was gesichert war.';
const liegt_auf = (h: Haus, raum: string) => h.raeume.find((r) => r.id === raum)?.etage;

/** Von hinten her: Passt ein Schritt nicht zu dem, was jetzt gilt, ging er verloren, oder jemand anders hat dort etwas verschoben. */
function gueltig(l: Schritt[], h: Haus): Schritt[] {
	const plan = new Map<string, string>();
	const wo = new Map<string, string>();
	return l
		.toReversed()
		.filter(({ umzug, davor, danach }) => {
			if (umzug && (wo.get(umzug.raum) ?? liegt_auf(h, umzug.raum)) !== umzug.nach) return false;
			if (Object.entries(danach).some(([e, p]) => (plan.get(e) ?? text(plan_von(h, e))) !== p)) return false;
			if (umzug) wo.set(umzug.raum, umzug.von);
			for (const [e, p] of Object.entries(davor)) plan.set(e, text(p));
			return true;
		})
		.reverse();
}

export class Planentwurf {
	#u: Umgebung;
	#auftraege = $state.raw<Auftrag[]>([]);
	#schritte = $state.raw<Schritt[]>([]);
	#nr = 0;
	#sendet = false;

	constructor(u: Umgebung) {
		this.#u = u;
	}

	/** Das Haus mit allem, was hier geschah, auch wenn es noch unterwegs ist. */
	haus = $derived.by((): Haus => this.#unterwegs().reduce((h, a) => this.#mit(h, a), this.#u.haus()));
	/** Was sich zurücknehmen lässt, das Letzte zuletzt. */
	schritte = $derived.by((): Schritt[] => gueltig(this.#schritte, this.haus));

	#mit(h: Haus, { umzug, plaene, zurueck }: Pick<Auftrag, 'umzug' | 'plaene' | 'zurueck'>): Haus {
		const alle = this.#u.etagen();
		// Kam eine Etage in Home Assistant eben erst dazu, kennt sie nur das Haus.
		const dann = umzug ? umgezogen(h, umzug.raum, umzug.nach, [...alle, ...h.etagen.filter((e) => !alle.some((x) => x.id === e.id))]) : h;
		return Object.entries(plaene).reduce((x, [e, p]) => eingesetzt(x, e, p, zurueck.length > 0), dann);
	}
	/** Steckt er schon im Haus aus der Leitung? Das sagt die Nummer des Umbaus und nicht der Inhalt: Hin und wieder zurück sähe aus wie noch gar nicht angekommen. */
	#angekommen({ fertig, umzug }: Auftrag): boolean {
		const h = this.#u.haus();
		const bau = h.bau ?? 0;
		if (!fertig) return false;
		// Startet Hus neu, zählt es wieder von vorn.
		if (bau < fertig.davor || bau > fertig.bau) return true;
		if (fertig.bau > fertig.davor) return bau === fertig.bau;
		// Ohne Verbindung zu Home Assistant baut Hus nichts um. Dann bleibt nur der Inhalt.
		return (!umzug || liegt_auf(h, umzug.raum) === umzug.nach) && Object.entries(fertig.plaene).every(([e, p]) => text(plan_von(h, e)) === text(p));
	}
	/** Was noch nicht im Haus steckt. Gesichert wird der Reihe nach: Ist einer angekommen, sind es alle davor. Ohne Verbindung sähe sonst ein Umzug, den jemand zurücknahm, für immer unterwegs aus. */
	#unterwegs(): Auftrag[] {
		return this.#auftraege.slice(this.#auftraege.findLastIndex((a) => this.#angekommen(a)) + 1);
	}
	/** Bei jedem Haus aus der Leitung: Was angekommen ist, zählt nicht mehr. */
	nachsehen() {
		const l = this.#unterwegs();
		if (l.length < this.#auftraege.length) this.#auftraege = l;
	}

	/** Woran sich zeigt, ob inzwischen jemand etwas verschoben hat. */
	stand(etage: string): string {
		return text(plan_von(this.haus, etage));
	}
	/** Diese Etage liegt jetzt so. `null`: Hus rät sie wieder. `stand`: von wo aus jemand gezogen hat. Hat sich seitdem etwas getan, gilt das, und er erfährt es. */
	setzen(etage: string, plan: Plan | null, stand = this.stand(etage)) {
		if (stand !== this.stand(etage)) return this.#u.melden(`${SCHNELLER} ${WIEDER}`);
		if (stand === text(plan)) return;
		this.#tun({ umzug: null, plaene: { [etage]: plan }, davor: { [etage]: plan_von(this.haus, etage) } }, null);
	}
	/** Ein Raum liegt jetzt auf einer anderen Etage. */
	umziehen(raum: string, nach: string) {
		const h = this.haus;
		const von = liegt_auf(h, raum);
		if (!von || von === nach) return;
		const drinnen = [von, nach].filter((e) => this.#u.etagen().find((x) => x.id === e)?.art !== 'draussen');
		this.#tun({ umzug: { raum, nach }, plaene: {}, davor: Object.fromEntries(drinnen.map((e) => [e, plan_von(h, e)])) }, { raum, von, nach });
	}
	/** Nimmt den letzten Schritt zurück und sagt, auf welcher Etage er war. */
	zuruecknehmen(): string | null {
		const s = this.schritte.at(-1);
		if (!s) return null;
		this.#schritte = this.schritte.slice(0, -1);
		const umzug = s.umzug && { raum: s.umzug.raum, nach: s.umzug.von };
		/** Was schon wieder so liegt, braucht niemand noch einmal zu sichern. */
		const anders = (h: Haus) => Object.fromEntries(Object.entries(s.davor).filter(([e, p]) => text(plan_von(h, e)) !== text(p)));
		const jetzt = (l: Plaene) => Object.fromEntries(Object.keys(l).map((e) => [e, plan_von(this.haus, e)]));
		if (umzug) this.#dazu({ umzug, plaene: anders(this.#mit(this.haus, { umzug, plaene: {}, zurueck: [] })), davor: jetzt(s.davor), zurueck: [s] });
		// Ohne Umzug geht jede Etage für sich hinaus. Meist ist es nur eine.
		else for (const [e, p] of Object.entries(anders(this.haus))) this.#dazu({ umzug, plaene: { [e]: p }, davor: jetzt({ [e]: p }), zurueck: [s] });
		return s.umzug?.von ?? Object.keys(s.davor)[0];
	}

	#tun(a: Pick<Auftrag, 'umzug' | 'plaene' | 'davor'>, umzug: Schritt['umzug']) {
		const [h, schritte] = [this.haus, this.schritte];
		this.#dazu({ ...a, zurueck: [] });
		// Auf einer dritten stand vielleicht noch ein Raum im Plan, der längst hier liegt. Dort ist er jetzt heraus.
		const auch = this.#u.etagen().filter((e) => e.art !== 'draussen' && text(plan_von(h, e.id)) !== this.stand(e.id)).map((e) => e.id);
		const etagen = [...new Set([...Object.keys(a.davor), ...auch])];
		this.#schritte = [...schritte.slice(-49), { umzug, davor: Object.fromEntries(etagen.map((e) => [e, plan_von(h, e)])), danach: Object.fromEntries(etagen.map((e) => [e, this.stand(e)])) }];
	}
	#dazu(a: Omit<Auftrag, 'nr' | 'fertig'>) {
		this.#auftraege = [...this.#auftraege, { ...a, nr: ++this.#nr, fertig: null }];
		void this.#abschicken();
	}

	/** Was auf diesen Etagen als Nächstes hinausgeht, geht jetzt hiervon aus. */
	#ausgehen_von(davor: Plaene) {
		const offen = new Map(Object.entries(davor));
		this.#auftraege = this.#auftraege.map((a) => {
			const neu = a.fertig ? [] : Object.keys(a.davor).filter((e) => offen.has(e));
			if (!neu.length) return a;
			const r = { ...a, davor: { ...a.davor, ...Object.fromEntries(neu.map((e) => [e, offen.get(e)!])) } };
			for (const e of neu) offen.delete(e);
			return r;
		});
	}
	#weg(a: Auftrag) {
		this.#auftraege = this.#auftraege.filter((x) => x.nr !== a.nr);
	}
	/** Legt ein späterer dieselbe Etage ohnehin neu? Zog dazwischen ein Raum um, kommt es auf die Reihenfolge an. */
	#ueberholt(a: Auftrag): Auftrag | undefined {
		const danach = this.#auftraege.filter((x) => x.nr > a.nr);
		const umzug = danach.findIndex((x) => x.umzug);
		return a.umzug ? undefined : danach.slice(0, umzug < 0 ? undefined : umzug).find((x) => Object.keys(a.plaene).every((e) => Object.hasOwn(x.plaene, e)));
	}
	/** Geht nicht mehr hinaus oder kam nicht durch: Der spätere übernimmt, wovon er ausging und was er zurücknahm. */
	#uebergeben(a: Auftrag, an: Auftrag) {
		this.#weg(a);
		this.#auftraege = this.#auftraege.map((x) => (x.nr === an.nr ? { ...x, zurueck: [...x.zurueck, ...a.zurueck] } : x));
		this.#ausgehen_von(a.davor);
	}
	async #abschicken() {
		if (this.#sendet) return;
		this.#sendet = true;
		for (let a; (a = this.#auftraege.find((x) => !x.fertig)); ) {
			const spaeter = this.#ueberholt(a);
			if (spaeter) this.#uebergeben(a, spaeter);
			else await this.#hinaus(a);
		}
		this.#sendet = false;
	}
	async #hinaus(a: Auftrag) {
		const [etage] = Object.keys(a.plaene);
		const davor = this.#u.haus().bau ?? 0;
		const r = a.umzug
			? await this.#u.senden('etage', { raum: a.umzug.raum, etage: a.umzug.nach, plaene: JSON.stringify(a.plaene), davor: JSON.stringify(a.davor) })
			: await this.#u.senden('setzen', { etage, plan: text(a.plaene[etage]), davor: text(a.davor[etage]), ...(a.zurueck.length ? { zurueck: '1' } : {}) });
		if (r.ok) {
			const fertig = { plaene: r.daten.plaene ?? { [etage]: r.daten.plan ?? null }, bau: r.daten.bau, davor };
			this.#auftraege = this.#auftraege.map((x) => (x.nr === a.nr ? { ...x, fertig } : x));
			return this.#ausgehen_von(fertig.plaene);
		}
		// Ohne Antwort weiß nur Hus, ob es ankam.
		if (r.unklar) await this.#u.nachladen();
		else void this.#u.nachladen();
		const h = this.#u.haus();
		const damit = this.#mit(h, a);
		if (r.unklar && (!a.umzug || liegt_auf(h, a.umzug.raum) === a.umzug.nach) && Object.keys(a.davor).every((e) => text(plan_von(h, e)) === text(plan_von(damit, e)))) {
			this.#weg(a);
			return this.#ausgehen_von(Object.fromEntries(Object.keys(a.davor).map((e) => [e, plan_von(h, e)])));
		}
		const spaeter = this.#ueberholt(a);
		if (spaeter) return this.#uebergeben(a, spaeter);
		this.#weg(a);
		this.#ausgehen_von(a.davor);
		this.#schritte = [...this.schritte, ...a.zurueck];
		this.#u.melden(`${r.fehler} ${WIEDER}`);
	}
}
