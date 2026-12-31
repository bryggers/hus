/**
 * Das Haus, wie ein Bildschirm an der Wand es bekommt (Rolle „Anzeige“): nur, was dort zu sehen ist. Der Bildschirm hängt
 * offen im Haus, und niemand meldet sich an ihm ab. Wer zu Hause ist, Kameras, Schlösser, Termine und was im Fernsehen
 * läuft, geht deshalb gar nicht erst hinaus.
 *
 * Alles hier ist eine Positivliste: Kommt am Haus etwas Neues dazu, fehlt es an der Wand, bis es jemand einträgt.
 * Rein und getestet.
 */
import { bildschirme } from '#lib/bildschirm';
import { genannt, plan_schluessel, vermessen, type Grundriss, type PlanEtage, type PlanRaster } from '#lib/grundriss';
import { LEER, jemand_da, tuer_am_schloss, tuer_kennung, von_art, type Aenderung, type Art, type Etage, type Geraet, type Haus, type Leistung, type Raum } from '#lib/haus';
import type { Leuchte } from '#lib/leuchten';
import { MASCHINEN } from '#lib/moebel';
import { gezeichnet, ohne } from '#lib/planer';
import { AN_DER_WAND } from '#lib/wand';

/** Was im Plan leuchtet oder davor hängt, nur für die gezeigten Etagen. */
const IM_PLAN: readonly Art[] = ['licht', 'rollladen', 'tv', 'homepod'];
/** Was in einer Zeile steht, auch aus der Garage. Von der Alarmanlage weiß Hus nur, ob sie auslöst (server/ha/modell.ts), also steht hier auch nicht, ob sie scharf ist. */
const IM_SATZ: readonly Art[] = ['tor', 'oeffnung', 'melder'];
/** Was davon im Plan steht. Ein Heizkörper am Schalter ist auch eine Maschine, den sieht man hier nicht. */
const GEZEICHNET: readonly string[] = Object.values(MASCHINEN);

const kurz = (g: Geraet): Geraet => {
	if (g.art === 'homepod') {
		const { id, art, raum, an, weg, platz, radius } = g;
		return { id, art, raum, an, weg, platz, radius, name: '', lang: '', symbol: 'homepod', rang: 0, seit: 0 };
	}
	const { id, art, name, lang, raum, symbol, rang, weg, seit, an, hell, pos, behang, neigung, faehrt, stand, vermutet, form, innen, nur_weg, tuer, leise, fertig_um, fertig_etwa, fertig, programm, wartet, melder, weitergesagt } = g;
	const alles = { id, art, name, lang, raum, symbol, rang, weg, seit, an, hell, pos, behang, neigung, faehrt, stand, vermutet, form, innen, nur_weg, tuer, leise, fertig_um, fertig_etwa, fertig, programm, wartet, melder, weitergesagt };
	return Object.fromEntries(Object.entries(alles).filter(([, w]) => w !== undefined)) as typeof alles;
};

/** Maschinen, die im Haus Schalter sind. */
const AM_SCHALTER: readonly string[] = ['kaffee'];
/** An der Wand schaltet niemand. Hinaus geht nur die Maschine: ob sie arbeitet, an welchem Programm und worauf sie wartet. */
const als_maschine = (g: Geraet): Geraet => (g.art === 'schalter' && AM_SCHALTER.includes(g.symbol) ? { ...g, id: g.id.replace(/^[^.]*/, 'maschine'), art: 'maschine', an: !!g.laeuft } : g);

/**
 * Schlösser sieht die Wand nicht. Weiß nur eins davon, dass die Tür offen steht, kommt statt seiner die Tür: Sonst stünde dort „Alles zu“.
 *
 * Hat die Tür keinen Kontakt, zählt sie nur, solange die Falle gezogen ist. Mitgeschickt wird sie auch sonst, als Innentür ohne Namen und
 * ohne Raum: Was beim Laden fehlt, kommt später nicht mehr dazu (lib/haus.ts › einarbeiten), und so zählt sie nicht und steht in keinem Plan.
 */
const mit_tuer = (h: Haus) => (g: Geraet): Geraet[] => {
	if (g.art !== 'schloss') return [als_maschine(g)];
	const tuer = tuer_am_schloss(h, g);
	if (g.kontakt) return tuer ? [tuer] : [];
	return [tuer ? { ...tuer, raum: null } : { id: tuer_kennung(g), art: 'oeffnung', form: 'tuer', innen: true, stand: 'zu', name: '', lang: '', raum: null, symbol: '', rang: 0, weg: false, seit: 0 }];
};

/** Ob jemand da ist, nie wer: Eine Tür in den Garten darf offen stehen, solange jemand zu Hause ist. */
function jemand(h: Haus): Geraet[] {
	const l = von_art(h, 'person');
	if (!l.length) return [];
	const da = jemand_da(h);
	return [{ id: 'jemand', art: 'person', name: '', lang: '', raum: null, symbol: 'person', rang: 0, weg: !da && l.some((p) => p.weg), seit: 0, da }];
}

/** Etagen mit Zimmern. Der Garten und ein einzelner Dachboden darüber sind das Blatt „Draußen“, das hängt nicht an der Wand. */
function etagen_der_wand(h: Haus): Etage[] {
	const plaene = plan_schluessel(h);
	const zahl = (id: string) => h.raeume.filter((r) => r.etage === id).length;
	return h.etagen.filter((e) => e.art === 'haus' || (e.art === 'dach' && (zahl(e.id) > 1 || plaene.has(e.id))));
}

/** Wo Kameras hängen, geht niemanden etwas an, der davorsteht. Und ein Bildschirm, von dem nur der Schein zu sehen ist, ist meist der, auf dem man das gerade liest: Er wäre immer an. */
const ohne_kameras = (p: PlanEtage | PlanRaster): PlanEtage | PlanRaster => {
	if (!('raeume' in p)) return p;
	const { kameras: _k, bildschirme: _b, maeher: _m, ...rest } = p;
	return rest;
};
/**
 * Die Pläne der gezeigten Etagen, jeder unter ihrem Namen. Welcher zu welcher gehört und was inzwischen woanders liegt, weiß nur das ganze Haus (lib/grundriss.ts › bauen): An der
 * Wand fehlt das Grundstück, und ein Raum, der dorthin zog, sähe aus wie ein leerer Platz.
 */
function plaene(h: Haus, etagen: Etage[]): [string, PlanEtage | PlanRaster][] {
	const schluessel = plan_schluessel(h);
	const wo = new Map(h.raeume.map((r) => [r.id, r.etage]));
	return etagen.flatMap((e): [string, PlanEtage | PlanRaster][] => {
		const k = schluessel.get(e.id);
		if (k === undefined) return [];
		const p = h.grundriss!.etagen![k];
		const weg = gezeichnet(h.grundriss, k) ? [] : genannt(p).filter((id) => wo.has(id) && wo.get(id) !== e.id);
		const rest = weg.length ? ohne(vermessen(h.grundriss, p), weg) : p;
		return rest ? [[e.id, ohne_kameras(rest)]] : [];
	});
}
function plan(h: Haus, etagen: Etage[]): Grundriss | null {
	const g = h.grundriss;
	if (!g) return null;
	const { spalten, arten, wand, himmel } = g;
	return {
		...(spalten && { spalten }),
		...(arten && { arten }),
		...(wand !== undefined && { wand }),
		...(himmel && { himmel: { norden: himmel.norden } }),
		...(g.etagen && { etagen: Object.fromEntries(plaene(h, etagen)) })
	};
}

function auswahl(h: Haus) {
	const etagen = etagen_der_wand(h);
	const raeume = new Set(h.raeume.filter((r) => etagen.some((e) => e.id === r.etage)).map((r) => r.id));
	const nur_als_schein = bildschirme(h.grundriss);
	return {
		etagen,
		raeume: (r: Raum) => raeume.has(r.id),
		geraete: (g: Geraet) => IM_SATZ.includes(g.art) || (g.art === 'maschine' && AN_DER_WAND.includes(g.symbol)) || (raeume.has(g.raum ?? '') && !nur_als_schein.includes(g.id) && (IM_PLAN.includes(g.art) || (g.art === 'maschine' && GEZEICHNET.includes(g.symbol)))),
		leuchten: (l: Pick<Leuchte, 'lampe' | 'raum'>) => raeume.has(l.raum ?? h.geraete[l.lampe]?.raum ?? '')
	};
}

/** Die Temperaturen und die Luftfeuchte für die Wand kommen mit `/wand/daten`. */
const nur_der_raum = ({ id, name, etage, rang, gross }: Raum): Raum => ({ id, name, etage, rang, gross, temperatur: null, feuchte: null });
const strom = ({ netz, sonne, speicher }: Leistung): Leistung => ({ netz, sonne, ...(speicher !== undefined ? { speicher } : {}), haus: null });

export function fuer_die_wand(h: Haus): Haus {
	const zeigt = auswahl(h);
	return {
		...LEER,
		leitung: h.leitung,
		etagen: zeigt.etagen,
		raeume: h.raeume.filter(zeigt.raeume).map(nur_der_raum),
		geraete: Object.fromEntries([...Object.values(h.geraete).flatMap(mit_tuer(h)).filter(zeigt.geraete).map(kurz), ...jemand(h)].map((g) => [g.id, g])),
		leistung: h.leistung && strom(h.leistung),
		grundriss: plan(h, zeigt.etagen),
		leuchten: h.leuchten.filter(zeigt.leuchten),
		leuchten_stand: h.leuchten_stand,
		himmel: h.himmel,
		geklingelt: h.geklingelt,
		muell_draussen: h.muell_draussen,
		auto: h.auto,
		zeitzone: h.zeitzone
	};
}

/** Dasselbe für eine Änderung. `h` ist das ganze Haus von jetzt. `null`: Davon geht die Wand nichts an. */
export function aenderung_fuer_die_wand(a: Aenderung, h: Haus): Aenderung | null {
	const zeigt = auswahl(h);
	const r: Aenderung = {};
	const geraete = [...(a.geraete ?? []).flatMap(mit_tuer(h)).filter(zeigt.geraete).map(kurz), ...(a.anwesend !== undefined || a.geraete?.some((g) => g.art === 'person') ? jemand(h) : [])];
	if (geraete.length) r.geraete = geraete;
	const da = new Map(h.leuchten.map((l) => [l.id, l]));
	const leuchten = a.leuchten?.filter((l) => da.has(l.id) && zeigt.leuchten(da.get(l.id)!));
	if (leuchten?.length) r.leuchten = leuchten;
	if (a.leistung) r.leistung = strom(a.leistung);
	if (a.leitung) r.leitung = a.leitung;
	if (a.himmel !== undefined) r.himmel = a.himmel;
	if (a.geklingelt !== undefined) r.geklingelt = a.geklingelt;
	if (a.muell_draussen !== undefined) r.muell_draussen = a.muell_draussen;
	if (a.auto !== undefined) r.auto = a.auto;
	return Object.keys(r).length ? r : null;
}
