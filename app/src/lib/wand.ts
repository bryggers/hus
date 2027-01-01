/**
 * Was die Ansicht für die Wand sagt (`/wand`): die Zeilen in der Mitte, was unten in der Leiste steht, das Wetter in Worten
 * und die Stromkurve. Rein und getestet; gezeichnet wird in components/Wand.svelte, warum so, steht in docs/oberflaeche.md.
 */
import { etagen_folge } from './etagen';
import { auffaellig, nach_aussen, oeffnung_symbol, offene, von_art, type Geraet, type Haus } from './haus';
import { mit_stand, taub } from './jetzt';
import { alarme, anschlagende, MELDER } from './melder';
import type { Kurve } from './strom';
import type { Symbolname } from './symbole';
import { abstand_utc, in_ruhe, seit_wann, stunde_jetzt, tag_plus, uhrzeit } from './zeit';

/** Was nicht mit dem Haus über die Leitung kommt, sondern jede Minute neu geholt wird (`/wand/daten`). */
export type Wanddaten = {
	kurve: Pick<Kurve, 'start' | 'schritt' | 'n' | 'min' | 'max' | 'sonne'> | null;
	/** Aus Kalendern mit dem Symbol „muell“, der Reihe nach. */
	abfuhren: Abfuhr[];
	wetter: { zustand: string | null; temperatur: number | null; tage: { tag: string; von: number; bis: number }[] } | null;
	/** Gemessen, nicht vorhergesagt. */
	grad: { drinnen: number | null; draussen: number | null };
	/** Relative Luftfeuchte im selben Raum wie die Innentemperatur. */
	feuchte: number | null;
	/** Neben dem Auto. `null`: nicht eingetragen, oder es weiß gerade niemand. */
	preis: Preis | null;
	/** Wer gerade nicht zu Hause ist, wenn der Haushalt das einträgt, in der Reihenfolge dort (server/unterwegs.ts). */
	unterwegs: Unterwegs[];
};
/** Teil eines Bildes in Prozent: von links, von oben und wie breit. Er ist quadratisch wie das Bild. */
export type Bildausschnitt = { x: number; y: number; breit: number };
/** Ohne Namen: An der Wand sagt das Bild, wer es ist, und wo es fehlt, der Anfangsbuchstabe. `wo`: `null` heißt unterwegs. `seit` in Sekunden, 0: weiß niemand. `bild`: Kennung, ändert sich mit dem Bild. */
export type Unterwegs = { nr: number; wo: string | null; seit: number; anfang: string; bild: string | null; ausschnitt?: Bildausschnitt; hell?: number };
export type Abfuhr = { tag: string; was: string };
/** Kraftstoff in Euro je Liter, und ob das für die letzten zwei Wochen günstig ist (server/kraftstoff.ts). */
export type Preis = { wert: number; guenstig: boolean };

/** Kommt so lange nichts Neues, sind Messwerte, Wetter und Preis von vorhin. */
const GILT_MS = 15 * 60_000;
/** Die Müllabfuhr stimmt auch dann noch, und die Kurve sagt selbst, wann sie endet. */
export const was_noch_gilt = (d: Wanddaten, geholt: number, jetzt: Date): Wanddaten => (jetzt.getTime() - geholt < GILT_MS ? d : { ...d, wetter: null, feuchte: null, preis: null, unterwegs: [], grad: { drinnen: null, draussen: null } });

/* ------------------------------------------------------------------ */
/* Temperaturen                                                         */
/* ------------------------------------------------------------------ */

const DRAUSSEN = /^(außen|aussen|draußen|draussen|garten|terrasse|balkon|hof|einfahrt)$/i;
/**
 * Welche zwei Räume ihre Temperatur zeigen: drinnen der große, draußen der Garten. Sie hängen am Bauplan und nicht am
 * Wert: Meldet sich ein Fühler nicht, soll dort nichts stehen und nicht plötzlich die Temperatur vom Bad.
 */
export function messraeume(h: Pick<Haus, 'etagen' | 'raeume' | 'grundriss'>): { drinnen: string | null; draussen: string | null } {
	const etage = new Map(h.etagen.map((e) => [e.id, e]));
	const nach_rang = [...h.etagen].sort(etagen_folge).flatMap((e) => h.raeume.filter((r) => r.etage === e.id).sort((a, b) => a.rang - b.rang));
	const innen = nach_rang.filter((r) => etage.get(r.etage)?.art === 'haus');
	const aussen = nach_rang.filter((r) => etage.get(r.etage)?.art === 'draussen');
	const plaene = Object.values(h.grundriss?.etagen ?? {});
	const ist_garten = (id: string) => plaene.some((p) => 'raeume' in p && Object.hasOwn(p.raeume, id) && !!p.raeume[id].boden);
	return { drinnen: (innen.find((r) => r.gross) ?? innen[0])?.id ?? null, draussen: (aussen.find((r) => ist_garten(r.id)) ?? aussen.find((r) => DRAUSSEN.test(r.name)))?.id ?? null };
}

/* ------------------------------------------------------------------ */
/* Wetter                                                               */
/* ------------------------------------------------------------------ */

/** Die Zustände, die Home Assistant kennt. Einen anderen gibt es an der Wand nicht. */
export const WETTER: Record<string, [symbol: Symbolname, wort: string]> = {
	'clear-night': ['mond', 'Klar'],
	cloudy: ['wolke', 'Bewölkt'],
	exceptional: ['warnung', 'Unwetter'],
	fog: ['nebel', 'Nebel'],
	hail: ['schnee', 'Hagel'],
	lightning: ['gewitter', 'Gewitter'],
	'lightning-rainy': ['gewitter', 'Gewitter'],
	partlycloudy: ['heiter', 'Wolkig'],
	pouring: ['regen', 'Starkregen'],
	rainy: ['regen', 'Regen'],
	snowy: ['schnee', 'Schnee'],
	'snowy-rainy': ['schnee', 'Schneeregen'],
	sunny: ['sonne', 'Sonnig'],
	windy: ['wind', 'Windig'],
	'windy-variant': ['wind', 'Windig']
};

/* ------------------------------------------------------------------ */
/* Müll                                                                 */
/* ------------------------------------------------------------------ */

type Sorte = {
	passt: RegExp;
	kurz: string;
	lang: string;
	/** Was weiter links steht, wenn zwei am selben Tag dran sind. */
	platz: number;
	/** Die Linie darüber. */
	farbe: string;
};
const GRAU = '#8b8d95';
const GELB = '#c9b25a';
/** Jede Gemeinde nennt sie anders. Was zuerst passt, gilt. */
const SORTEN: Sorte[] = [
	{ passt: /weihnacht|tannenb|christb/i, kurz: 'Baum', lang: 'Tannenbaum', platz: 8, farbe: '#6b9c74' },
	{ passt: /papier|pappe|blaue/i, kurz: 'Papier', lang: 'Altpapier', platz: 2, farbe: '#6a8fc4' },
	{ passt: /gelbe[rn]? s[aä]ck/i, kurz: 'Gelb', lang: 'Gelbe Säcke', platz: 3, farbe: GELB },
	{ passt: /gelb|wertstoff|leichtverp|verpackung|plastik/i, kurz: 'Gelb', lang: 'Gelbe Tonne', platz: 3, farbe: GELB },
	// Vor „Bio“: Wo es beides gibt, holt den Strauchschnitt ein eigener Wagen.
	{ passt: /grünrück|grünabf|grünschnitt|strauch|baumschnitt/i, kurz: 'Grün', lang: 'Grünschnitt', platz: 5, farbe: '#84a05c' },
	{ passt: /bio|grüngut|laub/i, kurz: 'Bio', lang: 'Biomüll', platz: 4, farbe: '#a67d5a' },
	{ passt: /glas/i, kurz: 'Glas', lang: 'Altglas', platz: 6, farbe: '#6fa593' },
	{ passt: /sperr/i, kurz: 'Sperr', lang: 'Sperrmüll', platz: 7, farbe: GRAU },
	{ passt: /rest|hausm/i, kurz: 'Rest', lang: 'Restmüll', platz: 1, farbe: GRAU }
];

export type Tonne = Omit<Sorte, 'passt'> & { tage: number };
const mittag = (tag: string) => Date.parse(`${tag}T12:00:00Z`);

/** Ab hier heißt es am Tag davor „rausstellen“. */
export const RAUS_AB = 16;
/** Bis hier steht eine Tonne am Tag selbst noch da, wie auf „Jetzt“. Danach ist sie geleert. */
const GELEERT_UM = 12;

/** Je Sorte der nächste Tag, die nächste zuerst. Zwei am selben Tag stehen immer gleich herum, egal wie der Kalender sie nennt. */
export function tonnen(abfuhren: Abfuhr[], heute: string, stunde: number): Tonne[] {
	const ab = tag_plus(heute, stunde < GELEERT_UM ? 0 : 1);
	const l = new Map<string, Tonne>();
	for (const { tag, was } of [...abfuhren].sort((a, b) => a.tag.localeCompare(b.tag))) {
		if (tag < ab) continue;
		const { passt: _, ...s } = SORTEN.find((x) => x.passt.test(was)) ?? { passt: null, kurz: was, lang: was, platz: 9, farbe: GRAU };
		if (!l.has(s.lang)) l.set(s.lang, { ...s, tage: Math.round((mittag(tag) - mittag(heute)) / 86_400_000) });
	}
	return [...l.values()].sort((a, b) => a.tage - b.tage || a.platz - b.platz);
}

export const in_tagen = (tage: number): string => (tage > 1 ? `in ${tage} Tagen` : tage ? 'Morgen' : 'Heute');

/** Alles, was morgen früh draußen stehen muss, am Abend davor. */
export const rauszustellen = (l: Tonne[], stunde: number): Tonne[] => (stunde >= RAUS_AB ? l.filter((t) => t.tage === 1) : []);

/* ------------------------------------------------------------------ */
/* Der Satz                                                             */
/* ------------------------------------------------------------------ */

/**
 * So lange steht nur grau da, dass etwas offen ist. Wer gerade zur Tür hereinkommt, ist kein Anlass, und mancher Kontakt
 * wackelt.
 */
export const FRIST_S = 120;
/** Offen, und lange genug, um aufzufallen. Weiß niemand, seit wann, gilt es als lange. */
export const zaehlt = (g: Geraet, jetzt: Date): boolean => !g.seit || jetzt.getTime() / 1000 - g.seit >= FRIST_S;

export type Satz = { art: 'ruhig' | 'offen'; symbol: Symbolname; gross: string; /** Hinter `gross`. */ danach?: Symbolname; klein: string };
const zeichen = (g: Geraet) => oeffnung_symbol(g) as Symbolname;

/** Dann steht hinter „Alles zu“ noch „Gute Nacht.“ */
const NACHT = { von: 22, bis: 5 };

/**
 * „Alles zu“ steht nur da, solange sich jeder Kontakt nach draußen meldet und zu ist. Geht etwas auf, verschwindet es
 * sofort: Erst steht dort grau, was offen ist, nach zwei Minuten orange. Was offen stehen darf, solange jemand da ist,
 * bleibt grau. `null`: Es gibt keinen Kontakt nach draußen, also weiß Hus davon nichts.
 */
export function was_offen_ist(h: Haus, jetzt: Date): Satz | null {
	const kontakte = nach_aussen(h);
	if (!kontakte.length) return null;
	const [auf, alle] = [auffaellig(h), offene(h)];
	const lange = auf.filter((g) => zaehlt(g, jetzt));
	// Auch ein Tor, dessen Stand Home Assistant nur annimmt: Vielleicht steht es offen.
	const stumm = kontakte.filter((g) => g.weg || !g.stand);
	const still = stumm.length === 1 ? `${stumm[0].lang} ${stumm[0].weg ? 'meldet sich nicht' : 'unbekannt'}` : stumm.length ? `${stumm.length} Kontakte melden sich nicht` : '';
	const vorn = lange[0] ?? auf[0] ?? alle[0];
	// „Nichts offen gemeldet“ klänge, als hätte überhaupt etwas gemeldet.
	if (taub(h)) return { art: 'ruhig', symbol: 'warnung', ...(stumm.length === 1 ? { gross: still, klein: '' } : { gross: 'Türen und Fenster unbekannt', klein: still }) };
	if (!vorn) return stumm.length ? { art: 'ruhig', symbol: 'warnung', gross: 'Nichts offen gemeldet', klein: still } : { art: 'ruhig', symbol: 'erledigt', ...(in_ruhe(NACHT, jetzt) ? { gross: 'Alles zu – Gute Nacht.', danach: 'nacht' } : { gross: 'Alles zu' }), klein: '' };
	const mehr = alle.filter((g) => g !== vorn);
	const auch = mehr.length === 1 ? `auch ${mit_stand(mehr[0])}` : mehr.length ? `und ${mehr.length} mehr` : '';
	return { art: lange.length ? 'offen' : 'ruhig', symbol: zeichen(vorn), gross: mit_stand(vorn), klein: [seit_wann(vorn.seit, jetzt), auch || still].filter(Boolean).join(', ') };
}

const reihe = (l: string[]) => (l.length < 2 ? (l[0] ?? '') : `${l.slice(0, -1).join(', ')} und ${l.at(-1)}`);
const LAEUFT = ['spuelmaschine', 'waschmaschine', 'trockner'];
/** Welche Maschinen überhaupt an die Wand kommen, egal wo sie stehen. */
export const AN_DER_WAND: readonly string[] = [...LAEUFT, 'kaffee'];

/** So viele Sekunden vor der angesagten Zeit ist sie gleich fertig, und auch danach noch: Auf die Minute genau weiß es niemand. */
const GLEICH_S = 300;
/** Auf fünf Minuten. Die Maschine selbst rechnet auf die Sekunde und verschätzt sich um Minuten. */
const GERUNDET_S = 300;
const uhr = (s: number) => uhrzeit(new Date(s * 1000));

/** Im Haus ist die Kaffeemaschine ein Schalter, auf einem Bildschirm an der Wand nur eine Maschine (server/fuer_die_wand.ts). */
const mit_programm = (h: Haus) => von_art(h, 'schalter', 'maschine').filter((g) => g.programm && !g.weg);
/** Wer ein Programm startet, steht die ersten Handgriffe lang daneben. Danach arbeitet die Maschine allein. */
const ALLEIN_S = 300;
/** Sie kommt ohne jemanden nicht weiter, und vermutlich merkt es keiner. */
export const wartet_auf_jemanden = (g: Geraet, jetzt: Date): boolean =>
	!!g.programm && !!g.wartet && (g.wartet.seit - g.programm.seit >= ALLEIN_S || jetzt.getTime() / 1000 - g.wartet.seit >= FRIST_S);

/** Pflegeprogramme bleiben in der Mitte. Wartet eine Maschine, gilt die alte Endzeit nicht mehr. */
function programmzeilen(programme: Geraet[], jetzt: Date, frei: number): string[] {
	const jetzt_s = jetzt.getTime() / 1000;
	const bis = (g: Geraet) => (g.fertig_um && g.fertig_um > jetzt_s && !g.wartet ? Math.round(g.fertig_um / GERUNDET_S) * GERUNDET_S : undefined);
	const steht = programme.filter((g) => wartet_auf_jemanden(g, jetzt));
	const mit_zeit = programme.filter(bis).sort((a, b) => bis(a)! - bis(b)!);
	const einfach = programme.filter((g) => !bis(g) && !steht.includes(g)).map((g) => `${g.name} ${g.programm!.text}`);
	const gleich = (g: Geraet) => bis(g)! - jetzt_s <= GLEICH_S;
	const kurz = programme.length > frei;
	const zuletzt = mit_zeit.findLast((g) => !gleich(g));
	const zeilen = [
		...steht.map((g) => (kurz ? `${g.name} wartet` : `${g.name} wartet: ${g.wartet!.text}`)),
		...mit_zeit.map((g) => {
			if (kurz) return gleich(g) ? `${g.name} gleich fertig` : `${g.name} bis ${uhr(bis(g)!)}${g === zuletzt ? ' Uhr' : ''}`;
			return `${g.name} ${g.programm!.text}` + (gleich(g) ? ', gleich fertig' : ` bis etwa ${uhr(bis(g)!)} Uhr`);
		}),
		...einfach
	];
	return kurz ? [zeilen.join(', ')] : zeilen;
}

/* ------------------------------------------------------------------ */
/* Die Zeilen in der Mitte                                              */
/* ------------------------------------------------------------------ */

export type Zeile = { art: 'ruhig' | 'offen' | 'raus' | 'wartet' | 'klingel' | 'alarm'; symbol: Symbolname; text: string; /** Gleich dahinter. */ danach?: Symbolname; /** Klein am anderen Ende. */ rechts?: string };
/** Höchstens zwei große, darunter kleine. Was gefragt ist, steht zuerst und immer an derselben Stelle. */
export type Zeilen = { gross: Zeile[]; klein: string[] };
/** Mehr passen nicht zwischen Datum und Strom. */
const GROSSE = 2;
/** Dasselbe klein, und eine weniger, wenn schon zwei große dastehen. */
const KLEINE = 2;

/** So lange steht da, dass es geklingelt hat, wenn niemand aufmacht. */
export const KLINGEL_S = 180;
const eben_geklingelt = (h: Haus, jetzt: Date): boolean => h.geklingelt !== null && jetzt.getTime() / 1000 - h.geklingelt < KLINGEL_S;

/**
 * Die Klingel geht vor, dann was offen steht, die Tonne und eine Maschine, die auf jemanden wartet.
 * „Rausstellen“ gilt unabhängig vom Platz in der Leiste, bis der Müll draußen steht (server/muell.ts).
 */
function alltag(h: Haus, muell: Tonne[], jetzt: Date): Zeilen {
	const programme = mit_programm(h);
	if (eben_geklingelt(h, jetzt)) return { gross: [{ art: 'klingel', symbol: 'klingel', text: 'Es hat geklingelt', rechts: uhrzeit(new Date(h.geklingelt! * 1000)) }], klein: programmzeilen(programme, jetzt, KLEINE) };
	const satz = was_offen_ist(h, jetzt);
	const raus = h.muell_draussen ? [] : rauszustellen(muell, stunde_jetzt(jetzt));
	const steht = programme.find((g) => wartet_auf_jemanden(g, jetzt));
	const gross: Zeile[] = [];
	if (satz && (satz.art === 'offen' || !(raus.length || steht))) gross.push({ art: satz.art, symbol: satz.symbol, text: satz.gross, danach: satz.danach });
	// Mehrere heißen wie unten in der Reihe, sonst würde die Zeile zu lang.
	if (raus.length) gross.push({ art: 'raus', symbol: 'zu-tun', text: `${raus.length > 1 ? reihe(raus.map((t) => t.kurz)) : raus[0].lang} rausstellen` });
	// Ist oben kein Platz mehr, steht der Handgriff in einer kleinen Zeile.
	const wartet = gross.length < GROSSE ? steht : undefined;
	if (wartet) gross.push({ art: 'wartet', symbol: 'zu-tun', text: `${wartet.name} wartet` });
	const dazu = wartet ? [wartet.wartet!.text] : raus.length || !satz?.klein ? [] : [satz.klein];
	const frei = KLEINE + 1 - Math.max(1, gross.length);
	const rest = programmzeilen(programme.filter((g) => g !== wartet), jetzt, frei - dazu.length);
	// Was die wartende Maschine braucht, gehört gleich darunter.
	return { gross, klein: wartet && frei < 2 ? [[...dazu, ...rest].join(', ')] : [...dazu, ...rest] };
}
/** Schlägt ein Melder an, steht er ganz oben. Darunter bleibt Platz für eins: die Klingel, einen zweiten Melder oder was sonst jemanden braucht. */
export function zeilen(h: Haus, muell: Tonne[], jetzt: Date): Zeilen {
	const sonst = alltag(h, muell, jetzt);
	const alarm = alarme(anschlagende(h)).map((g): Zeile => ({ art: 'alarm', symbol: MELDER[g.melder!].symbol, text: g.lang, rechts: seit_wann(g.seit, jetzt) }));
	if (!alarm.length) return sonst;
	const klingel = sonst.gross.filter((z) => z.art === 'klingel');
	const gross = [alarm[0], ...klingel, ...alarm.slice(1), ...sonst.gross.filter((z) => z.art !== 'klingel' && z.art !== 'ruhig')].slice(0, GROSSE);
	const mehr = alarm.filter((z) => !gross.includes(z));
	return { gross, klein: mehr.length ? [mehr.length === 1 ? mehr[0].text : `${mehr.length} weitere Melder`] : [] };
}
/** Ohne Verbindung. Seit wann, steht nur da, wenn sie vorher stand. */
export const getrennt = (seit: Date | null): Zeilen => ({ gross: [{ art: 'ruhig', symbol: 'ohne-netz', text: 'Keine Verbindung' }], klein: [`${seit ? `seit ${uhrzeit(seit)}, ` : ''}was offen ist, weiß Hus nicht`] });

/** So viele Zeichen passen in die jeweilige Zeile. Was länger ist, wird kleiner, statt aus dem Bild zu laufen. */
const PASSEN = { gross: 26, klein: 52, wetter: 17, ort: 9.5, seit: 14 };
/** Ein Anteil der vollen Größe. `platz`: was von der Breite übrig ist. */
export const verkleinert = (text: string, zeile: keyof typeof PASSEN, platz = 1): number => Math.min(1, Math.round(((PASSEN[zeile] * platz) / Math.max(1, text.length)) * 1000) / 1000);

/* ------------------------------------------------------------------ */
/* Wer unterwegs ist                                                    */
/* ------------------------------------------------------------------ */

/** Breite der Spalte mit Meldungen, in Teilen von 1920 wie alle Maße. */
const SPALTE = 1298;
/** Je Person, mit dem Abstand zur nächsten. `luft` ist negativ, weil `PASSEN` reichlich gerechnet und um das Bild herum ohnehin Platz ist. */
const PERSON = { gross: { breit: 250, fuge: 36, luft: -30 }, klein: { breit: 170, fuge: 20, luft: -30 } };
/**
 * Wie groß die Bilder stehen, und welcher Anteil der Breite links davon für die Meldungen bleibt. Sind mehrere weg und eine
 * Meldung ist lang, werden die Bilder kleiner und nicht sie: Was zu tun ist, geht vor.
 */
export function neben_personen(anzahl: number, sagt: Zeilen): { klein: boolean; platz: number } {
	if (!anzahl) return { klein: false, platz: 1 };
	const platz = (p: (typeof PERSON)['gross']) => (SPALTE - anzahl * p.breit - (anzahl - 1) * p.fuge - p.luft) / SPALTE;
	const passt = [...sagt.gross.map((z) => verkleinert(z.text, 'gross', platz(PERSON.gross))), ...sagt.klein.map((z) => verkleinert(z, 'klein', platz(PERSON.gross)))].every((n) => n >= 0.85);
	const klein = anzahl > 2 || (anzahl > 1 && !passt);
	return { klein, platz: platz(klein ? PERSON.klein : PERSON.gross) };
}

/* ------------------------------------------------------------------ */
/* Die Leiste unten                                                     */
/* ------------------------------------------------------------------ */

/** `platz`: von links, ab 1. Über der Tonne steht ein Strich in ihrer Farbe, sonst zeigt er den Anteil von 0 bis 1. `preis` steht rechts neben dem Namen, dann mit dem Symbol davor, und `auffuellen` heißt: Der leere Teil vom Tank ist grün. */
export type Platz = { id: string; platz: number; name: string; wert: string; symbol?: Symbolname; farbe?: string; anteil?: number; blass?: boolean; preis?: Preis; auffuellen?: boolean };

/** „1,65“, auch wenn es 1,659 sind: Die dritte Stelle fällt weg, statt zu runden. So steht der Preis an der Tankstelle groß da. */
export const tafelpreis = (euro: number): string => (Math.floor(Math.round(euro * 1000) / 10) / 100).toFixed(2).replace('.', ',');

const PLAETZE = 4;
/** Ab der Bestätigung, damit die stillen Minuten zum Erkennen nicht von der Anzeige abgehen. */
export const FERTIG_S = 5 * 60;
const beginn = (g: Geraet) => (g.an ? g.seit : (g.fertig?.von ?? g.seit));
/** So lange glaubt Hus dem Auto. Steht es, meldet es sich nicht, und im Tank ändert sich nichts. */
export const AUTO_GILT_S = 7 * 86_400;

/** Ist die ungefähre Uhrzeit vorbei und sie läuft noch, sagt sie nichts mehr. Der Strich bleibt dann voll, statt zurückzuspringen. */
export function maschinenplatz(g: Geraet, platz: number, jetzt_s: number): Platz {
	if (!g.an) return { id: g.id, platz, name: g.name, wert: 'fertig', anteil: 1 };
	const { fertig_um: um, fertig_etwa: etwa } = g;
	const ende = um ?? etwa;
	const wert = um ? (um - jetzt_s <= GLEICH_S ? 'gleich fertig' : `bis ${uhr(um)}`) : etwa && etwa > jetzt_s ? `bis ca. ${uhr(etwa)}` : 'läuft';
	const anteil = ende && g.seit && ende > g.seit ? Math.min(1, Math.max(0, (jetzt_s - g.seit) / (ende - g.seit))) : 0;
	return { id: g.id, platz, name: g.name, wert, anteil };
}

/**
 * Die nächste Tonne steht links, das Auto immer ganz rechts. Die erste Maschine steht direkt neben dem Auto,
 * jede weitere links davon. Geht die Verbindung verloren, gilt kein früheres „läuft“ mehr.
 */
export function leiste(h: Haus, muell: Tonne[], jetzt: Date, getrennt = false, preis: Preis | null = null): Platz[] {
	const { auto } = h;
	const jetzt_s = jetzt.getTime() / 1000;
	const frei = auto ? PLAETZE - 1 : PLAETZE;
	const maschinen = getrennt
		? []
		: von_art(h, 'maschine')
				.filter((g) => LAEUFT.includes(g.symbol) && !g.weg && !g.leise && (g.an || (g.fertig && jetzt_s < g.fertig.erkannt + FERTIG_S)))
				.sort((a, b) => beginn(a) - beginn(b))
				.slice(0, frei);
	const abholungen = muell.slice(0, frei - maschinen.length);
	// Auch bei wenigen Kalenderdaten zusammenhängend, mit Auto rechtsbündig, sonst linksbündig.
	const anfang = auto ? frei - maschinen.length - abholungen.length + 1 : 1;
	const l = abholungen.map((t, i): Platz => ({ id: t.lang, name: t.lang, wert: in_tagen(t.tage), farbe: t.farbe, platz: anfang + i }));
	for (const g of maschinen.reverse()) l.push(maschinenplatz(g, anfang + l.length, jetzt_s));
	if (!auto) return l;
	const alt = auto.gemeldet !== null && jetzt_s - auto.gemeldet > AUTO_GILT_S;
	const wert = auto.km !== null ? `${auto.km.toLocaleString('de-DE')} km` : auto.prozent !== null ? `${auto.prozent} %` : null;
	return [...l, { id: 'auto', name: auto.name, symbol: auto.symbol, wert: wert ?? '–', anteil: (auto.prozent ?? 0) / 100, platz: PLAETZE, blass: getrennt || alt || wert === null, ...(preis && { preis, auffuellen: preis.guenstig && auto.prozent !== null }) }];
}

/* ------------------------------------------------------------------ */
/* Strom                                                                */
/* ------------------------------------------------------------------ */

/** Welchen Anteil des momentanen Verbrauchs Module und Speicher decken. Einspeisen ist am Zähler negativ, Laden am Speicher. */
export function autarkie(netz: number | null, sonne: number | null, speicher: number | null = 0): number | null {
	if (netz === null || sonne === null || speicher === null || sonne < 0) return null;
	const haus = sonne + netz + speicher;
	if (!Number.isFinite(haus) || haus <= 0) return null;
	return netz <= 0 ? 1 : Math.max(0, sonne + speicher) / haus;
}

/** Der Platz der Kurve, und wie viel davon über den Uhrzeiten liegt. */
export const KURVE = { breit: 860, hoch: 232, darin: 172 } as const;
export const KURVE_S = 12 * 3600;
/** So weit reicht die Skala immer, in Watt: nach oben ins Netz und Sonne, nach unten aus dem Netz. Erst was darüber hinausgeht, macht sie größer, sonst sähe jeder Toaster aus wie ein Herd. */
const SKALA = { oben: 1600, unten: 6000 };

/** `null_y`: wo weder etwas ins Netz geht noch etwas daraus kommt. `bis`: Danach weiß die Kurve nichts mehr, Sekunden. */
export type Strombild = { null_y: number; linie: string; flaeche: string; sonne: string; start: number; bis: number };
/** Aus Messwerten Pfade. Fehlen welche, bleibt dort eine Lücke. */
export function strombild(k: NonNullable<Wanddaten['kurve']>): Strombild {
	const oben = Math.max(SKALA.oben, ...k.sonne.map((w) => w ?? 0), ...k.min.map((w) => -(w ?? 0)));
	const unten = Math.max(SKALA.unten, ...k.max.map((w) => w ?? 0));
	const x = (i: number) => +(((i * k.schritt) / KURVE_S) * KURVE.breit).toFixed(1);
	const y = (w: number) => +(((oben + w) / (oben + unten)) * KURVE.darin).toFixed(1);
	/** Zusammenhängende Stücke. Ein Schritt mit zwei Werten ist ein senkrechter Strich. */
	const stuecke = (n: number, werte: (i: number) => number[] | null) => {
		const l: [number, number][][] = [];
		let offen: [number, number][] | null = null;
		for (let i = 0; i < n; i++) {
			const w = werte(i);
			if (!w) offen = null;
			else {
				if (!offen) l.push((offen = []));
				offen.push(...w.map((v): [number, number] => [x(i), y(v)]));
			}
		}
		return l;
	};
	const zug = (p: [number, number][]) => p.map(([a, b], i) => `${i ? 'L' : 'M'}${a} ${b}`).join('');
	/** Bis zur Nulllinie gefüllt. */
	const fuellen = (l: [number, number][][]) => l.map((p) => `${zug(p)}L${p.at(-1)![0]} ${y(0)}L${p[0][0]} ${y(0)}Z`).join('');
	const netz = stuecke(k.n, (i) => (k.min[i] == null || k.max[i] == null ? null : k.min[i] === k.max[i] ? [k.min[i]!] : [k.min[i]!, k.max[i]!]));
	return { null_y: y(0), linie: netz.map(zug).join(''), flaeche: fuellen(netz), sonne: fuellen(stuecke(k.n, (i) => (k.sonne[i] ? [-k.sonne[i]!] : null))), start: k.start, bis: k.start + k.n * k.schritt };
}

/** Alle drei Stunden eine Uhrzeit. Ganz am Rand hätte sie keinen Platz. */
export function stunden(links: number): { t: number; h: number; x: number }[] {
	const RAND = 80;
	const dazu = abstand_utc(links);
	return Array.from({ length: 13 }, (_, i) => Math.ceil((links + dazu) / 3600) * 3600 - dazu + i * 3600)
		.map((t) => ({ t, h: stunde_jetzt(new Date(t * 1000)), x: Math.round(((t - links) / KURVE_S) * KURVE.breit * 10) / 10 }))
		.filter(({ h, x }) => h % 3 === 0 && x > RAND && x < KURVE.breit - RAND);
}
