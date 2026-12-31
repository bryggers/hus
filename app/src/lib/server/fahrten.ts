/**
 * Was jeder Antrieb gerade tut: Tor, Rollladen, der Riegel im Schloss. Zwei Dinge stehen hier nebeneinander, und keins ändert
 * das andere:
 *
 * - Was er meldet. Sagt er, dass er fährt, fährt er, bis er etwas anderes sagt, egal wohin Hus ihn inzwischen schickt und ob er
 *   sich zwischendurch einmal nicht meldet.
 * - Wohin Hus ihn schickte, solange er sich dazu noch nicht gemeldet hat.
 *
 * Fährt er nach dem einen oder dem anderen vielleicht, geht „Stopp“ hinaus.
 *
 * Rein und getestet (tests/fahrten.test.ts), im Dienst in haus.ts und schalten.ts.
 */

type Richtung = 'auf' | 'zu';
/** Was Hus von einem Antrieb will. Eine Zahl: Er soll unterwegs dort stehen bleiben, 0 ist unten. */
export type Wunsch = Richtung | number;
/** Unten, oben, unterwegs stehen geblieben. `unklar`: Er steht offen, und ob oben oder unterwegs, sagt er nicht. `andere`: Eine neue Fahrt löste sie ab. `stumm`: Er sagte dazu gar nichts. */
export type Ende = 'zu' | 'oben' | 'halt' | 'unklar' | 'andere' | 'stumm';

/** Länger fährt keiner, der nicht sagt, dass er fährt. */
const FAHRT_MS = 75_000;
/** So lange braucht einer höchstens, bis er meldet, was Hus von ihm wollte. */
const ANTWORT_MS = 10_000;
/** So kurz nach einem „Stopp“ ist das nächste dasselbe: Zwei halten zugleich an, oder jemand tippt vor Schreck zweimal. Ein zweiter Impuls ließe manches Tor wieder losfahren. */
const DOPPELT_MS = 1000;
/** So lange, wenn Home Assistant auf das erste nicht antwortet. */
const HAENGT_MS = 2000;
/** So lange läuft einer nach „Stopp“ noch aus. Danach fährt er weiter. */
const AUSLAUF_MS = 3000;
/** Rührte er sich so lange nicht, darf ihn jemand noch einmal dorthin schicken, sonst wirkte der Knopf tot. */
const NOCH_EINMAL_MS = 5000;
/** Ab hier ist er oben. Nicht jeder kommt bis 100. */
const OBEN = 95;
/** So genau trifft er eine Stellung. */
const UNGEFAEHR = 3;

const FAEHRT: Record<string, Richtung> = { opening: 'auf', unlocking: 'auf', closing: 'zu', locking: 'zu' };
const STEHT = new Set(['closed', 'locked', 'open', 'unlocked', 'jammed']);

/** Hus schickte ihn los. `hin`: in welche Richtung, `null`, wenn das niemand weiß. `nach`: Gemeint ist die erste Fahrt nach dieser Nummer, `null`: Er steht schon da. */
export class Fahrt {
	readonly #los = Promise.withResolvers<boolean>();
	readonly #fertig = Promise.withResolvers<Ende>();
	/** Er fuhr dorthin los oder steht schon da. `false`: Daraus wurde nichts. */
	readonly los = this.#los.promise;
	/** Steht fest, sobald er wieder steht. */
	readonly ausgang = this.#fertig.promise;
	/** Was Home Assistant dazu sagt. Wer dasselbe gleich noch einmal will, bekommt diese Antwort. */
	antwort: Promise<unknown> | null = null;
	/** Es kam ein Fehler zurück. Vielleicht fährt er trotzdem, deshalb lässt er sich anhalten. Aber den nächsten Versuch verschluckt das nicht. */
	gescheitert = false;
	/** Hus schickte ihn, während er noch eine andere Fahrt beendete. Dass er damit unten ankam, sagt über diese nichts. */
	kommt_noch = false;
	readonly beginnen = () => this.#los.resolve(true);
	readonly beenden = (wie: Ende) => {
		this.#los.resolve(wie !== 'andere' && wie !== 'stumm');
		this.#fertig.resolve(wie);
	};
	constructor(
		readonly um: number,
		readonly wunsch: Wunsch,
		readonly hin: Richtung | null,
		readonly nach: number | null
	) {}
}

/**
 * Er sagt, dass er fährt. `ziel`: die Stellung, die Hus dabei zuletzt von ihm wollte. `stellt`: Er sagt unterwegs auch, wie weit er ist.
 * `ohne_stand`: Schon davor hieß er „unknown“. `ratlos`: Seit wann er unterwegs nur noch das sagt. `dreht`: Es sind wohl nur die Lamellen.
 */
type Bewegung = { hin: Richtung; ziel: number | null; stellt: boolean; ohne_stand: boolean; ratlos: number | null; dreht: boolean; ende: PromiseWithResolvers<Ende> };
/** `von`: wer es tippte, auch wer es gleich danach noch einmal tat. `angenommen`: wann Home Assistant ja sagte. `weiter`: Er fährt trotzdem weiter. */
type Stopp = { um: number; von: Set<string>; angenommen: number | null; antwort: Promise<unknown>; weiter: PromiseWithResolvers<'weiter'> };
type Antrieb = {
	/** Was er zuletzt sagte und wann zum ersten Mal, auch wenn er sich gerade nicht meldet (`stumm`). */
	stand: string;
	pos: number | null;
	um: number;
	stumm: boolean;
	/** Das Letzte, was er sagte, war „unknown“. */
	unbekannt: boolean;
	bewegung: Bewegung | null;
	/** Er sagte schon einmal, dass er fährt. */
	meldet: boolean;
	/** Die Nummer seiner letzten Fahrt, 0: Er hatte noch keine. Es zählt auch eine, zu der es nicht kam, weil etwas Neueres galt. */
	nr: number;
	/** Losgeschickt, und gemeldet hat er sich dazu noch nicht. */
	offen: Fahrt[];
	/** Wann Hus zuletzt nur die Lamellen an ihm stellte. */
	gedreht: number;
	stopp: Stopp | null;
	/** Das letzte „Stopp“, auch wenn er schon wieder weiterfahren soll: Steht er gleich danach, war es das. */
	hielt: Stopp | null;
};

/** Ging eben „Stopp“ hinaus? Dann ist seine Fahrt wohl zu Ende, auch wenn er es noch nicht sagt. */
const haelt = (a: Antrieb, jetzt: number) => !!a.stopp && jetzt - a.stopp.um <= AUSLAUF_MS;
/** Scheiterte einer in Home Assistant, und der nächste dorthin ging durch, war es der. */
const abgeloest = (l: Fahrt[], i: number) => l[i].gescheitert && l.slice(i + 1).some((f) => !f.gescheitert && f.hin === l[i].hin);
/** Steht er damit schon da, wo er hin soll? */
const schon_da = (wunsch: Wunsch, pos: number): Ende | null => (wunsch === 'zu' ? (pos <= 0 ? 'zu' : null) : wunsch === 'auf' ? (pos >= OBEN ? 'oben' : null) : Math.abs(pos - wunsch) <= UNGEFAEHR ? 'halt' : null);

export class Fahrten {
	#l = new Map<string, Antrieb>();
	/** Alle Nummern von vor dem Start sind kleiner. Eine Seite, die davon noch eine kennt, hält sonst eine Fahrt für beendet, die erst beginnt. */
	readonly #anfang: number;
	#nr: number;
	/** `seit`: wann Hus startete. Was davor losgeschickt wurde, weiß es nicht mehr. */
	constructor(readonly seit = -Infinity) {
		this.#anfang = this.#nr = Math.max(0, Math.floor(seit));
	}
	/** Rührt er sich auf das, was Hus wollte, nicht, ist es irgendwann vorbei, nach „Stopp“ früher: Er kam wohl gar nicht erst los. Und sagt er unterwegs nur noch „unknown“, fährt er länger als eine Fahrt lang nicht. */
	#von(id: string, jetzt = -Infinity): Antrieb {
		const a: Antrieb = this.#l.get(id) ?? { stand: '', pos: null, um: -Infinity, stumm: true, unbekannt: false, bewegung: null, meldet: false, nr: 0, offen: [], gedreht: -Infinity, stopp: null, hielt: null };
		this.#l.set(id, a);
		const nach_stopp = (a.stopp?.angenommen ?? Infinity) + ANTWORT_MS;
		while (a.offen.length && jetzt > Math.min(a.offen[0].um + FAHRT_MS, nach_stopp)) a.offen.shift()!.beenden('stumm');
		if (jetzt > (a.bewegung?.ratlos ?? Infinity) + FAHRT_MS) this.#steht_wohl(a, jetzt);
		return a;
	}
	/** Seine Fahrt ist zu Ende, und niemand weiß, wo er steht. */
	#steht_wohl(a: Antrieb, jetzt: number) {
		Object.assign(a, { stand: '', pos: null, um: jetzt, stumm: true, hielt: null });
		this.#steht(a);
	}

	/** Steht er schon da, fährt er nicht los: „Stopp“ hätte nichts anzuhalten, und mancher führe damit erst los. */
	losgeschickt(id: string, wunsch: Wunsch, jetzt: number): Fahrt {
		const a = this.#von(id, jetzt);
		const b = a.bewegung;
		const hin = typeof wunsch === 'string' ? wunsch : a.pos === null || wunsch === a.pos ? null : wunsch > a.pos ? 'auf' : 'zu';
		// Schickte Hus ihn eben erst zurück oder hielt ihn an, kommt das zuerst.
		const dorthin = !!b && b.hin === hin && !a.offen.length && !haelt(a, jetzt);
		const da = !b && !a.offen.length && !a.stumm && a.pos !== null ? schon_da(wunsch, a.pos) : null;
		const f = new Fahrt(jetzt, wunsch, hin, da ? null : dorthin ? a.nr - 1 : a.nr || this.#anfang);
		// Eine neue Fahrt lässt sich gleich anhalten.
		a.stopp = null;
		if (da) f.beenden(da);
		else if (dorthin) this.#gilt(b, f);
		else a.offen.push(f);
		return f;
	}
	/** Hus stellt nur die Lamellen an einem Behang. Mancher Antrieb meldet auch das als Fahrt, und dass er danach stehen bleibt, hat niemand angehalten. */
	stellt_lamellen(id: string, jetzt: number) {
		this.#von(id, jetzt).gedreht = jetzt;
	}
	/** Was er da meldet, ist diese Fahrt. */
	#gilt(b: Bewegung, f: Fahrt) {
		f.beginnen();
		b.ziel = typeof f.wunsch === 'number' ? f.wunsch : null;
		void b.ende.promise.then(f.beenden);
	}
	/** Home Assistant hat es sicher nicht angenommen. */
	doch_nicht(id: string, f: Fahrt) {
		const a = this.#von(id);
		a.offen = a.offen.filter((x) => x !== f);
		f.beenden('andere');
	}

	/**
	 * Home Assistant meldet etwas von ihm, auch nur, wie weit er ist. Sagt er dasselbe wie zuletzt, ist nichts geschehen, auch
	 * wenn er sich dazwischen nicht meldete.
	 *
	 * Blieb er unterwegs stehen oder kehrte um, ohne dass Hus es wollte, gilt nicht mehr, was jemand davor tippte. Sagt er nach
	 * dem Auffahren nicht, wie weit er ist, war es vielleicht auch unterwegs. Zurück kommt dann, für wen das nicht zählt: Kurz nach
	 * einem „Stopp“ hielt er an, weil der es wollte, und was der danach tippte, meinte er auch so. Sonst `null`.
	 *
	 * `geraten`: Home Assistant nimmt den Stand nur an. Dass er fährt, stimmt dann trotzdem. „Offen“ und „zu“ sagen nur, was es zuletzt
	 * schickte, und höchstens, dass er wieder steht.
	 */
	gemeldet(id: string, stand: string, stellung: number | null, jetzt: number, geraten = false): ReadonlySet<string> | null {
		const a = this.#von(id, jetzt);
		const hin = Object.hasOwn(FAEHRT, stand) ? FAEHRT[stand] : null;
		const ohne_stand = a.unbekannt;
		a.unbekannt = stand === 'unknown';
		// Wusste er schon vor der Fahrt nicht, wie er steht, heißt „unknown“ danach, dass sie zu Ende ist: So endet an manchem Relais jede. Bei allen anderen ist es nur eine Lücke, und er fährt vielleicht weiter.
		if (!hin && (geraten || (a.unbekannt && !!a.bewegung?.ohne_stand && !a.stumm))) {
			this.#steht_wohl(a, jetzt);
			return null;
		}
		if (a.bewegung) a.bewegung.ratlos = a.unbekannt ? (a.bewegung.ratlos ?? jetzt) : null;
		const pos = geraten ? null : stand === 'closed' || stand === 'locked' ? 0 : stand === 'unlocked' ? 100 : stellung;
		a.stumm = !hin && !STEHT.has(stand);
		if (a.stumm || (stand === a.stand && pos === a.pos)) return null;
		const stellt = pos !== a.pos && pos !== null;
		// Ging es auf, ohne dass er sagt, dass er fährt, war es wohl das, was Hus wollte. Vielleicht fährt er noch.
		if (a.pos === 0 && !hin) for (const f of a.offen) if (f.hin === 'auf') f.beginnen();
		Object.assign(a, { stand, pos, um: jetzt });
		const von = a.hielt && jetzt - a.hielt.um <= AUSLAUF_MS ? a.hielt.von : new Set<string>();
		if (!hin) a.hielt = null;
		return (hin ? this.#faehrt(a, hin, stellt, ohne_stand, jetzt) : this.#steht(a)) ? von : null;
	}
	#faehrt(a: Antrieb, hin: Richtung, stellt: boolean, ohne_stand: boolean, jetzt: number): boolean {
		const b = a.bewegung;
		if (b?.hin === hin) {
			b.stellt ||= stellt;
			if (a.stopp && jetzt - a.stopp.um > AUSLAUF_MS) a.stopp.weiter.resolve('weiter');
			return false;
		}
		b?.ende.resolve('andere');
		const neu: Bewegung = { hin, ziel: null, stellt, ohne_stand, ratlos: null, dreht: !a.offen.length && jetzt - a.gedreht < ANTWORT_MS, ende: Promise.withResolvers() };
		Object.assign(a, { bewegung: neu, meldet: true, nr: ++this.#nr });
		// Es ist die letzte Fahrt, die dorthin sollte. Was Hus davor wollte, ist überholt, was danach, kommt vielleicht noch. Sollte keine
		// dorthin, ist das die Antwort auf alle: Manches Tor kennt nur einen Impuls und fährt damit in die andere Richtung.
		const dorthin = (f: Fahrt) => f.hin === hin || f.hin === null;
		let letzte = a.offen.findLastIndex(dorthin);
		// Schickte Hus ihn nach einem „Stopp“ gleich wieder los, ist es vielleicht noch die Fahrt davor. Dann hält er erst und fährt danach noch einmal.
		if (a.hielt && jetzt - a.hielt.um <= AUSLAUF_MS) {
			const davor = a.offen.findLastIndex((f) => f.um <= a.hielt!.um);
			if (davor >= 0 && dorthin(a.offen[davor])) letzte = davor;
		}
		const dran = a.offen.splice(0, letzte < 0 ? Infinity : letzte + 1);
		dran.forEach((f, i) => (dorthin(f) && !abgeloest(dran, i) ? this.#gilt(neu, f) : f.beenden('andere')));
		// Schickte Hus ihn gar nicht, galt das „Stopp“ davor etwas anderem.
		if (!dran.length) a.stopp = null;
		return !!b && letzte < 0;
	}
	#steht(a: Antrieb): boolean {
		const { stand, pos, bewegung: b } = a;
		// Dass er losfuhr, sagte er nie. Steht er jetzt, wo er hin soll, ist er angekommen.
		const da = (f: Fahrt) => (pos === null ? null : schon_da(f.wunsch, pos));
		const erledigt = a.offen.splice(0, a.offen.findLastIndex(da) + 1);
		erledigt.forEach((f, i) => f.beenden((abgeloest(erledigt, i) ? null : da(f)) ?? 'andere'));
		// Hielt er an, wollte Hus seit dem „Stopp“ nichts mehr von ihm.
		const abgesagt = b && a.stopp ? a.offen.splice(0) : [];
		for (const f of abgesagt) f.beenden('andere');
		// Wer einen davon gab, wartete sonst noch darauf, dass er dafür losfährt. Steht noch einer aus, kommt die Nummer mit dem.
		if (!a.offen.length && (erledigt.length || abgesagt.length)) a.nr = ++this.#nr;
		if (!b) return false;
		const ende: Ende = a.stumm ? 'stumm' : stand === 'closed' || stand === 'locked' ? 'zu' : b.hin === 'zu' || stand === 'jammed' ? 'halt' : pos === null ? 'unklar' : pos >= OBEN ? 'oben' : 'halt';
		a.bewegung = null;
		b.ende.resolve(ende);
		for (const f of a.offen) f.kommt_noch = true;
		const am_ziel = b.ziel !== null && pos !== null && Math.abs(pos - b.ziel) <= UNGEFAEHR;
		return (ende === 'halt' || ende === 'unklar') && !am_ziel && !b.dreht;
	}

	/** Fährt er wohl? Er sagt es, oder Hus schickte ihn eben los. */
	unterwegs = (id: string, jetzt: number): boolean => ((a) => !!a.bewegung || a.offen.length > 0)(this.#von(id, jetzt));
	/** Könnte er fahren, soweit Hus weiß? Gleich nach dem Start weiß es noch nicht, was davor hinausging. */
	vielleicht = (id: string, jetzt: number): boolean => this.unterwegs(id, jetzt) || (!this.meldet(id) && jetzt - this.seit < FAHRT_MS);
	/** Steht er ganz sicher? Das weiß Hus nur von einem, der seine Fahrten meldet. */
	steht = (id: string, jetzt: number) => this.meldet(id) && !this.vielleicht(id, jetzt);
	/** Sagt er, wenn er fährt? */
	meldet = (id: string) => !!this.#l.get(id)?.meldet;
	/**
	 * Die Nummer seiner letzten Fahrt, solange er sie noch nicht beendet hat, um ein halb kleiner. Daran sieht eine Seite, dass er
	 * losfuhr und hielt, auch wenn sie beides in einer Meldung erfährt. Schweigt er mittendrin, steht er nicht.
	 */
	nummer(id: string): number {
		const a = this.#von(id);
		return a.bewegung ? a.nr - 0.5 : a.nr;
	}
	/**
	 * So hoch ist er vielleicht schon, auch wenn er es nicht sagt: Hus schickte ihn eben dorthin, und gesagt hat er dazu noch nichts.
	 * Nach ein paar Sekunden kam er wohl nicht los. Oder er fährt hoch und nennt unterwegs keine Stellung.
	 */
	geht_auf(id: string, jetzt: number): number | null {
		const [a, hoch] = [this.#von(id, jetzt), (wunsch: Wunsch | null) => (typeof wunsch === 'number' ? wunsch : 100)];
		const l = a.offen.filter((f) => f.hin === 'auf' && (f.um >= a.um || f.kommt_noch) && jetzt - f.um < ANTWORT_MS).map((f) => hoch(f.wunsch));
		if (a.bewegung?.hin === 'auf' && !a.bewegung.stellt) l.push(hoch(a.bewegung.ziel));
		return l.length ? Math.max(...l) : null;
	}
	/**
	 * Muss ihn niemand mehr dorthin schicken? Ein Tor, das nur einen Impuls kennt, hielte damit an oder führe zurück. `null`: doch.
	 *
	 * Er meldet, dass er dorthin fährt. Oder Hus schickte ihn eben erst dorthin, und er hat dazu noch nichts gesagt. Oder er steht schon
	 * oben: Offen und nicht unterwegs, und wie weit, sagt er vielleicht nie.
	 */
	erledigt(id: string, hin: Richtung, jetzt: number): (Pick<Fahrt, 'nach' | 'los' | 'ausgang'> & Partial<Pick<Fahrt, 'antwort'>>) | null {
		const a = this.#von(id, jetzt);
		const [b, letzte] = [a.bewegung, a.offen.at(-1)];
		const oben = hin === 'auf' && a.stand === 'open' && !a.stumm && (a.pos ?? 100) >= OBEN;
		if (oben && letzte?.hin !== 'zu') return { nach: null, los: Promise.resolve(true), ausgang: Promise.resolve('oben') };
		// Meldet er, dass er dorthin fährt, tut er es, auch wenn noch ein Auftrag dorthin aussteht. Schickte Hus ihn danach zurück, kommt das zuerst.
		// Und hielt ihn eben erst jemand an, sagt er das vielleicht noch von der Fahrt davor: Dann zählt, was aus dem Auftrag danach wird.
		const nach_halt = !!letzte && !!a.hielt && letzte.um >= a.hielt.um && jetzt - a.hielt.um <= AUSLAUF_MS;
		if (b?.hin === hin && !haelt(a, jetzt) && !nach_halt && (!letzte || letzte.hin === hin)) return { nach: a.nr - 1, los: Promise.resolve(true), ausgang: b.ende.promise };
		// Nach einem „Stopp“ gilt der Auftrag davor nicht mehr, und scheiterte er, soll es der nächste noch einmal versuchen.
		return letzte?.hin === hin && jetzt - letzte.um < NOCH_EINMAL_MS && !a.stopp && !letzte.gescheitert ? letzte : null;
	}

	/**
	 * Hält ihn an. Ging an ihn eben erst ein „Stopp“, gilt die Antwort auf das (`neu`), und `rufen` bleibt aus. Die Zeit läuft ab
	 * dem Augenblick, in dem es hinausging: Eine späte Antwort verlängert nichts.
	 *
	 * `von`: wer es tippte. `ausgang`: Steht er danach, oder fuhr er weiter? `meldet`: Das sagt er selbst. `nach`: wie bei `Fahrt`.
	 */
	anhalten(id: string, uhr: () => number, rufen: () => Promise<unknown>, von = ''): { antwort: Promise<unknown>; ausgang: Promise<Ende | 'weiter'>; meldet: boolean; nach: number; neu: boolean } {
		const um = uhr();
		const a = this.#von(id, um);
		const neu = !a.stopp || um - a.stopp.um >= (a.stopp.angenommen === null ? HAENGT_MS : DOPPELT_MS);
		const s: Stopp = neu ? { um, von: new Set(), angenommen: null, antwort: rufen(), weiter: Promise.withResolvers() } : a.stopp!;
		s.von.add(von);
		if (neu) {
			a.stopp = a.hielt = s;
			// Kam es sicher nicht an, darf das nächste gleich hinaus.
			void s.antwort.then(() => (s.angenommen = uhr()), () => {
				if (a.stopp === s) a.stopp = null;
				if (a.hielt === s) a.hielt = null;
			});
		}
		const fahrt = a.bewegung?.ende.promise ?? a.offen.at(-1)?.ausgang;
		return { antwort: s.antwort, ausgang: Promise.race([s.weiter.promise, ...(fahrt ? [fahrt] : [])]), meldet: !!a.bewegung, nach: a.bewegung ? a.nr - 1 : a.nr || this.#anfang, neu };
	}
}
