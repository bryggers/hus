/**
 * Was ein Tipp gleich bewirken wird. Der Browser zeigt es sofort und nimmt
 * es zurück, wenn Home Assistant es nicht rechtzeitig bestätigt. Rein und
 * getestet (tests/rein.test.ts), benutzt von lib/live.svelte.ts.
 */
import { pegel } from './musik';
import { im_raum, lichter_an, von_art, type Geraet, type Haus } from './haus';

/**
 * `id`: ein Gerät, `raum:<id>` oder `haus`, oder mehrere Lampen, `ecke:<raum>/<name>` und `regler:<raum>/<name>`. Dieselbe Form
 * nimmt `/schalten`. `ziele`: Um diese Rollläden oder Lampen ging es beim Tippen. Kommt der Auftrag später an und ist die Terrassentür
 * inzwischen zu, fährt der vor ihr trotzdem nicht mit. `werte`: Prozent je Lampe, wenn mehrere zusammen heller oder dunkler werden, und bei
 * einer Klimaanlage die beiden Grenzen, `von` und `bis`.
 */
export type Auftrag = { id: string; was: string; wert?: number; text?: string; ziele?: string[]; werte?: Werte };
/** `true`: an, so hell wie zuletzt. Mehr geht nicht bei einer, die sich nicht dimmen lässt oder es hier nicht soll. */
export type Werte = Record<string, number | true>;
/** Für mehrere Lampen, eine Ecke oder einen Regler (lib/raumlicht.ts). Welche, steht im Auftrag und nicht in der Einrichtung: Es gilt, was beim Tippen dastand. */
export const fuer_lampen = (a: Pick<Auftrag, 'id'>) => a.id.startsWith('ecke:') || a.id.startsWith('regler:');
export const lampen_von = (a: Auftrag): string[] => (a.werte ? Object.keys(a.werte) : (a.ziele ?? []));
/** Worum es bei einer Lampe geht. */
export type Sorte = 'hell' | 'ton' | 'aus';
export const sorte = (a: Auftrag): Sorte => (a.was === 'weiss' || a.was === 'farbe' ? 'ton' : a.was === 'aus' || (a.was === 'hell' && !(a.werte ? Object.values(a.werte).some(Boolean) : a.wert)) ? 'aus' : 'hell');
/**
 * Einer wartet noch, da kommt der nächste: Soll der davor trotzdem hinaus? Helligkeit und Farbe gelten nebeneinander. „Aus“ gilt statt
 * beidem, und eine Helligkeit statt „aus“. Eine Farbe danach nicht: Kann eine der Lampen keine, soll wenigstens sie aus sein.
 */
export const gilt_noch = (davor: Sorte, neu: Sorte) => davor !== neu && neu !== 'aus' && !(davor === 'aus' && neu === 'hell');
export const fuer_viele = (a: Auftrag) => a.id === 'haus' || a.id.startsWith('raum:');
/** Welche Lampen „Alle aus“ meint: was brennt, und mit `ziele` nur davon. */
export const auszumachen = (h: Haus, a: Auftrag) => lichter_an(h, a.id === 'haus' ? undefined : a.id.slice(5)).filter((g) => a.ziele?.includes(g.id) ?? true);
/** Welche Rollläden zu einem Auftrag für das Haus oder einen Raum gehören. */
export const rolllaeden = (h: Haus, a: Auftrag) => (a.id === 'haus' ? von_art(h, 'rollladen') : im_raum(h, a.id.slice(5), 'rollladen'));

/** Was „Rückgängig“ nach „Alle aus“ anbietet: die Nummer beim Server (server/rueckgaengig.ts) und wie hell jede Lampe war. */
export type Zurueck = { nr: number; lampen: Record<string, number | null> };

export type Vorab = {
	/** So sieht das Gerät bis zur Bestätigung aus. */
	werte: Partial<Geraet>;
	/** So lange darf es dauern, Millisekunden. */
	frist: number;
	/** Angekommen? */
	fertig: (g: Geraet) => boolean;
	/** Nicht ganz angekommen, aber es tut etwas: kein Grund für eine Meldung. */
	regt_sich: (g: Geraet) => boolean;
	/** Ein Antrieb: Sobald er selbst meldet, dass er fährt, gilt, was er sagt, auch wenn er stehen bleibt oder umkehrt. Nur dies bleibt so lange davon übrig. */
	fahrt?: Partial<Geraet>;
	/** Danach fährt er vielleicht immer noch (`Geraet.faehrt_wohl`): so lange ab dem Tipp, Millisekunden. */
	nachlauf?: number;
};

/**
 * Das sagt der Server, wenn ein Antrieb losfährt oder anhält. `nach`: Von jedem Antrieb dahinter zählt die erste Fahrt nach
 * dieser Nummer. Beendete er sie schon (`Geraet.fahrten`), ist sie vorbei, auch wenn ihn die Seite nie fahren sah: Losfahren und
 * Halt kommen manchmal in einer Meldung. `meldet`: Er sagt überhaupt, wenn er fährt. `schon`: Dafür ging nichts mehr hinaus, jemand
 * anders hatte ihn eben erst losgeschickt, und gesagt hat er dazu noch nichts, obwohl er es sonst tut.
 */
export type Unterwegs = { meldet: boolean; nach: Record<string, number>; schon?: true };
/** Jeder von ihnen meldete schon, dass er losfuhr. Solange einer das nicht tat, fährt er vielleicht, ohne dass es jemand sieht. */
export const losgefahren = (g: Geraet, { nach }: Unterwegs) => Object.entries(nach).every(([id, nr]) => nummer(g, id) > nr);
export const steht_wieder = (g: Geraet, { nach }: Unterwegs) => Object.entries(nach).every(([id, nr]) => nummer(g, id) >= nr + 1);
/** Steht einer nicht dabei, hat er noch nie gemeldet, dass er fährt. */
const nummer = (g: Geraet, id: string) => g.fahrten?.[id] ?? 0;

const KURZ = 6000;
const FAHRT = 75_000;
const SCHLOSS = 20_000;
/** So lange sieht ein Antrieb unterwegs aus, der sich nicht zurückmeldet. Anhalten lässt er sich länger: So lange, wie eine Fahrt dauert, hält ihn auch der Server für unterwegs (server/fahrten.ts). */
const BLIND = 20_000;
const VENTIL = 45_000;
const nah = (a: number | null | undefined, b: number, um = 3) => typeof a === 'number' && Math.abs(a - b) <= um;

/** Farben laufen im Kreis: 359 und 1 Grad liegen nebeneinander. */
const im_kreis = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
/** Eine Lampe wird so. Fertig ist sie, wenn sie alles meldet, was hier steht. Ganz genau trifft es kaum eine. */
const lampe = (werte: Partial<Geraet>): Vorab => {
	const { an, hell, kelvin, farbe } = werte;
	return {
		werte,
		frist: KURZ,
		fertig: (g) => g.an === an && (!an || ((typeof hell !== 'number' || nah(g.hell, hell)) && (!kelvin || (!!g.kelvin && Math.abs(1e6 / g.kelvin - 1e6 / kelvin) < 12)) && (!farbe || (!!g.farbe && im_kreis(g.farbe[0], farbe[0]) < 12)))),
		regt_sich: (g) => g.an === an
	};
};
const licht = (an: boolean, hell?: number): Vorab => lampe(!an ? { an, hell: null } : hell === undefined ? { an } : { an, hell });
/** Wer den Weißton stellt, hat danach keine Farbe mehr, und umgekehrt. */
const lichtton = (g: Geraet, was: string, wert: number): Vorab => lampe({ an: true, ...(was === 'weiss' ? { kelvin: im_bereich(g, wert), farbe: undefined } : { farbe: [wert, 100], kelvin: undefined }) });
/** Erst gefärbt, gleich danach gedimmt: Bis die Lampe beides meldet, steht beides da. */
export const licht_dazu = (davor: Vorab, neu: Vorab): Vorab => (davor.werte.an && neu.werte.an ? lampe({ ...davor.werte, ...neu.werte }) : neu);
/** Weiter, als sie kann, geht sie nicht. */
export const im_bereich = (g: Pick<Geraet, 'weiss'>, kelvin: number) => Math.min(g.weiss?.[1] ?? kelvin, Math.max(g.weiss?.[0] ?? kelvin, kelvin));
/** Kann diese Lampe das? */
export const kann_ton = (g: Geraet, was: string) => (was === 'weiss' ? !!g.weiss : was === 'farbe' && !!g.farbig);

/** Wohin er von dort aus fahren muss. Steht er schon da oder sagt nicht, wo er ist, weiß es niemand. */
export const richtung = (pos: number | null | undefined, ziel: number): Geraet['faehrt'] => (typeof pos !== 'number' || pos === ziel ? null : ziel > pos ? 'auf' : 'zu');

/** Ob er losfuhr und ankam, sagt er nie. Dann heißt es auch nicht „hat nicht reagiert“. */
const meldet_nie = (g: Geraet) => !!g.vermutet || !!g.impuls || ((g.art === 'rollladen' || g.art === 'markise') && typeof g.pos !== 'number' && !g.faehrt);
const blind = (g: Geraet, werte: Partial<Geraet>, fahrt: Partial<Geraet> = {}): Vorab => ({ werte, frist: BLIND, fertig: () => false, regt_sich: () => true, fahrt, ...((g.art === 'tor' || g.art === 'markise') && !g.ohne_stopp ? { nachlauf: FAHRT } : {}) });

const fahrt = (g: Geraet, ziel: number): Vorab => {
	if (meldet_nie(g)) return blind(g, { ziel, faehrt: ziel >= 100 ? 'auf' : ziel <= 0 ? 'zu' : null }, { ziel });
	const [von, hin] = [g.pos ?? null, richtung(g.pos, ziel)];
	return {
		// Ist nicht zu sehen, wohin, bleibt, was er gerade meldet, sonst verschwände an einem fahrenden „Stopp“.
		werte: { ziel, ...(hin ? { faehrt: hin } : {}) },
		frist: FAHRT,
		fertig: (n) => nah(n.pos, ziel) && !n.faehrt,
		regt_sich: (n) => !!n.faehrt || n.pos !== von,
		fahrt: { ziel }
	};
};
/** Dasselbe, wenn sich nur Lamellen drehen: Ihre Neigung ist seine Stellung. */
function drehung(g: Geraet, neigung: number): Vorab {
	const stellung = (x: Geraet): Geraet => ({ ...x, pos: x.neigung });
	const { werte: { ziel: _, ...werte }, ...v } = fahrt(stellung(g), neigung);
	return { ...v, werte: { ...werte, neigung }, fertig: (n) => v.fertig(stellung(n)), regt_sich: (n) => v.regt_sich(stellung(n)), fahrt: { neigung } };
}
/** Die Lamellen stellen. Hängen sie an einem Behang, fährt der dabei nicht, und sie stehen gleich so da wie eine gedimmte Lampe. */
const neigen = (g: Geraet, neigung: number): Vorab => {
	if (g.nur_lamellen) return drehung(g, neigung);
	const stumm = !!g.vermutet || typeof g.neigung !== 'number';
	return { werte: { neigung }, frist: stumm ? BLIND : FAHRT, fertig: (n) => !stumm && nah(n.neigung, neigung), regt_sich: (n) => stumm || !!n.faehrt || n.neigung !== g.neigung };
};

const ohne_warnung = (v: Omit<Vorab, 'regt_sich'>): Vorab => ({ ...v, regt_sich: v.fertig });

/** Leer heißt: nichts vorwegzunehmen, etwa bei Szenen. */
export function vorab(h: Haus, a: Auftrag): Record<string, Vorab> {
	if (fuer_lampen(a)) {
		return Object.fromEntries(
			lampen_von(a).flatMap((id): [string, Vorab][] => {
				const g = Object.hasOwn(h.geraete, id) ? h.geraete[id] : undefined;
				if (!g || g.weg) return [];
				if (a.was === 'an' || a.was === 'aus') return [[id, licht(a.was === 'an')]];
				if (a.was === 'hell') {
					const w = a.werte?.[id];
					return [[id, !w ? licht(false) : g.dimmbar && w !== true ? licht(true, w) : licht(true)]];
				}
				return kann_ton(g, a.was) && a.wert !== undefined ? [[id, lichtton(g, a.was, a.wert)]] : [];
			})
		);
	}
	if (fuer_viele(a)) {
		const raum = a.id === 'haus' ? undefined : a.id.slice(5);
		if (a.was === 'licht_aus') return Object.fromEntries(auszumachen(h, a).map((g) => [g.id, licht(false)]));
		if (a.was === 'pos') {
			return Object.fromEntries(mitfahrende(h, a).map((g) => [g.id, (g.nur_lamellen ? drehung : fahrt)(g, a.wert ?? 0)]));
		}
		if (a.was === 'neigung') return Object.fromEntries(neigende(h, a).map((g) => [g.id, neigen(g, a.wert ?? 0)]));
		return {};
	}
	const g = h.geraete[a.id];
	if (!g || g.weg) return {};
	const eins = (v: Vorab) => ({ [g.id]: v });
	switch (`${g.art}:${a.was}`) {
		case 'licht:an':
			return eins(licht(true));
		case 'licht:aus':
			return eins(licht(false));
		case 'licht:hell':
			return eins(a.wert ? licht(true, a.wert) : licht(false));
		case 'licht:weiss':
		case 'licht:farbe':
			return kann_ton(g, a.was) && a.wert !== undefined ? eins(lichtton(g, a.was, a.wert)) : {};
		case 'rollladen:pos':
		case 'markise:pos':
			return bleibt_oben(g, a.wert ?? 0) === 'offen' ? {} : eins((g.nur_lamellen ? drehung : fahrt)(g, a.wert ?? 0));
		case 'rollladen:neigung':
			return kann_neigen(g, a.wert ?? 0) ? eins(neigen(g, a.wert ?? 0)) : {};
		case 'tor:zu':
			if (meldet_nie(g)) return eins(blind(g, { faehrt: 'zu' }));
			// Meldet es sich einen Augenblick nicht, fährt es vielleicht weiter. Kommt es wieder, ist „Stopp“ noch da.
			return eins(ohne_warnung({ werte: { faehrt: 'zu' }, frist: FAHRT, fertig: (n) => n.stand === 'zu', fahrt: {} }));
		case 'tor:auf':
			if (meldet_nie(g)) return eins(blind(g, { faehrt: 'auf' }));
			return eins({ werte: { faehrt: 'auf' }, frist: FAHRT, fertig: (n) => n.stand === 'offen' && !n.faehrt, regt_sich: (n) => n.stand === 'offen', fahrt: {} });
		case 'schloss:ab':
			if (meldet_nie(g)) return eins(blind(g, { faehrt: 'zu' }));
			return eins(ohne_warnung({ werte: { faehrt: 'zu' }, frist: SCHLOSS, fertig: (n) => n.zu === true, fahrt: {} }));
		case 'schloss:auf':
		case 'schloss:oeffnen':
			if (meldet_nie(g)) return eins(blind(g, { faehrt: 'auf' }));
			return eins(ohne_warnung({ werte: { faehrt: 'auf' }, frist: SCHLOSS, fertig: (n) => n.zu === false, fahrt: {} }));
		case 'klima:an':
		case 'klima:aus':
			return eins(ohne_warnung({ werte: { an: a.was === 'an' }, frist: 15_000, fertig: (n) => !!n.an === (a.was === 'an') }));
		case 'klima:soll':
			// In Zehntelschritten kommt 21,7 zurück, wo 21,700000000000003 hinausging.
			return eins(ohne_warnung({ werte: { soll: a.wert }, frist: 15_000, fertig: (n) => nah(n.soll, a.wert ?? NaN, 0.05) }));
		case 'klima:spanne': {
			const [von, bis] = [Number(a.werte?.von), Number(a.werte?.bis)];
			return eins(ohne_warnung({ werte: { spanne: [von, bis] }, frist: 15_000, fertig: (n) => nah(n.spanne?.[0], von, 0.05) && nah(n.spanne?.[1], bis, 0.05) }));
		}
		case 'klima:an':
		case 'klima:aus':
			// Was sie tut, steht erst wieder da, wenn sie es selbst sagt.
			return eins(ohne_warnung({ werte: { an: a.was === 'an', text: undefined }, frist: 15_000, fertig: (n) => n.an === (a.was === 'an') }));
		case 'sauger:start':
		case 'sauger:heim': {
			const macht = a.was === 'start' ? 'saugt' : 'heim';
			// Manchen erreicht Home Assistant nur über das Internet, und war er schon fast da, steht er gleich in der Station.
			return eins(ohne_warnung({ werte: { macht, an: macht === 'saugt', stoerung: undefined, seit: 0 }, frist: 30_000, fertig: (n) => n.macht === macht || (macht === 'heim' && n.macht === 'station') }));
		}
		case 'homepod:pause':
		case 'homepod:fortsetzen':
			// Erst die Bestätigung des HomePods ändert den Plan.
			return eins(ohne_warnung({ werte: {}, frist: KURZ, fertig: (n) => n.an === (a.was === 'fortsetzen') }));
		case 'homepod:leiser':
		case 'homepod:lauter': {
			if (g.musik?.lautstaerke === undefined) return {};
			const ziel = pegel(g.musik.lautstaerke, a.was === 'leiser' ? 'leiser' : 'lauter');
			return eins(ohne_warnung({ werte: {}, frist: KURZ, fertig: (n) => nah(n.musik?.lautstaerke, ziel, 1) }));
		}
		case 'ventil:giessen':
			// Ein Ventil mit Batterie hört nur alle paar Sekunden zu.
			return eins(ohne_warnung({ werte: { an: true, faehrt: 'auf' }, frist: VENTIL, fertig: (n) => !!n.an && !n.faehrt }));
		case 'ventil:stopp':
			// Bis es selbst „zu“ sagt, läuft vielleicht noch Wasser, und „Stopp“ bleibt da.
			return eins(ohne_warnung({ werte: { faehrt: 'zu' }, frist: VENTIL, fertig: (n) => !n.weg && n.an === false }));
		case 'schalter:an':
		case 'schalter:aus':
		case 'tv:an':
		case 'tv:aus': {
			const an = a.was === 'an';
			// Ein Fernseher braucht zum Aufwachen ein paar Sekunden.
			// Eine Pumpe steht nach dem Umschalten. Ob sie dann fördert, sagt gleich Home Assistant.
			const steht = g.art === 'schalter' && g.laeuft !== undefined ? { laeuft: false, stoerung: undefined, programm: undefined } : {};
			return eins(ohne_warnung({ werte: { an, ...steht }, frist: g.art === 'tv' ? 20_000 : KURZ, fertig: (n) => n.an === an }));
		}
	}
	return {};
}

/** „Rückgängig“ nach „Alle aus“: Was davon noch aus ist, brennt gleich wieder wie vorher. */
export const licht_zurueck = (h: Haus, lampen: Zurueck['lampen']): Record<string, Vorab> =>
	Object.fromEntries(Object.entries(lampen).flatMap(([id, hell]) => (h.geraete[id] && !h.geraete[id].an && !h.geraete[id].weg ? [[id, licht(true, hell ?? undefined)]] : [])));

/** Zwei Rollläden vor derselben Tür sind zwei Antriebe, aber nur eine offene Tür. */
export const zahl_der_tueren = (l: Geraet[]) => new Set(l.map((g) => g.kontakt?.griff ?? g.tuer ?? g.id)).size;
export const tuer_stumm = (g: Geraet) => !g.nur_lamellen && !!g.kontakt && g.kontakt.stand !== 'offen' && (g.kontakt.stand === null || !!g.kontakt.ueberfaellig);

/**
 * Steht die Tür davor offen, fährt ein Rollladen nicht herunter: Sonst steht jemand draußen. `stumm`: Ein Kontakt ist überfällig
 * oder keiner meldet sich. Dann bleibt er oben, wenn alle fahren. Wer genau diesen einen schließt, sieht hin. Lamellen sperren niemanden aus.
 */
export function bleibt_oben(g: Geraet, ziel: number): 'offen' | 'stumm' | null {
	const pos = g.pos ?? 100;
	// Fährt er gerade hoch, ist er schon höher, als er zuletzt sagte.
	const herunter = ziel < pos || (ziel === pos && g.faehrt === 'auf' && ziel < 100);
	return !g.kontakt || !herunter || g.nur_lamellen ? null : g.kontakt.stand === 'offen' ? 'offen' : tuer_stumm(g) ? 'stumm' : null;
}

/** Mancher kennt nur ganz auf und ganz zu. */
export const kann_dorthin = (g: Geraet, ziel: number) => (g.nur_lamellen ? kann_neigen(g, ziel) : !g.ohne_stellung || ziel <= 0 || ziel >= 100);
export const kann_neigen = (g: Geraet, neigung: number) => !!g.neigbar && (g.neigbar === 'genau' || neigung <= 0 || neigung >= 100);
/** Wessen Lamellen sich mit einem Auftrag für alle drehen. Die offene Tür zählt nur für den Behang. */
export const neigende = (h: Haus, a: Auftrag) => rolllaeden(h, a).filter((g) => !g.weg && kann_neigen(g, a.wert ?? 0) && (a.ziele?.includes(g.id) ?? true));
/** Wer bei „Alle zu“ wirklich fährt. */
export const mitfahrende = (h: Haus, a: Auftrag) => rolllaeden(h, a).filter((g) => !g.weg && !bleibt_oben(g, a.wert ?? 0) && kann_dorthin(g, a.wert ?? 0) && (a.ziele?.includes(g.id) ?? true));
/** Fragt der Server danach nach Face ID? Von einem Tor oder Schloss, das sich nicht zurückmeldet, weiß niemand, was „Zu“ damit tut. */
export const fragt_nach = (g: Geraet | undefined, was: string) => was === 'auf' || was === 'oeffnen' || !!g?.freigabe || ((!!g?.vermutet || !!g?.impuls) && ((g.art === 'tor' && was === 'zu') || (g.art === 'schloss' && was === 'ab')));

/** „Deckenlicht Garage hat nicht reagiert.“ */
export const stumm_text = (l: Geraet[]) => (l.length === 1 ? `${l[0].lang} hat nicht reagiert.` : `${l[0].lang} und ${l.length - 1} mehr haben nicht reagiert.`);
