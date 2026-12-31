/**
 * Prüft einen Grundriss aus einer Datei oder der Datenbank. Ein falscher Typ ließe
 * sonst die ganze Seite verschwinden, und seine Zahlen stehen später in der Zeichnung.
 */
import { DREHUNG, schneidet, umriss, type Himmel, type Punkt, type Rechteck, type Richtung } from '#lib/flaechen';
import type { PlanBildschirm, PlanKamera, PlanMaeher, PlanOeffnung, PlanTreppe } from '#lib/grundriss';
import { ARTEN, STUECKE } from '#lib/moebel';
import { aus_zellen, FREI, SPALTEN, woerter } from '#lib/vorschlag';

type Roh = Record<string, unknown>;
const ist_objekt = (w: unknown): w is Roh => !!w && typeof w === 'object' && !Array.isArray(w);
const liste_aus = <T>(w: unknown, f: (x: unknown) => x is T, max = 60): w is T[] => Array.isArray(w) && w.length <= max && w.every(f);
const zahl = (w: unknown): w is number => typeof w === 'number' && Number.isFinite(w) && Math.abs(w) <= 500;
const verhaeltnis = (w: unknown): w is number => zahl(w) && w > 0;
const ist_rechteck = (w: unknown): w is Rechteck => Array.isArray(w) && w.length === 4 && w.every(zahl) && w[2] > 0.02 && w[3] > 0.02;
const ist_punkt = (w: unknown): w is Punkt => Array.isArray(w) && w.length === 2 && w.every(zahl);
const ist_himmel = (w: unknown): w is Himmel => typeof w === 'string' && /^[nosw]$/.test(w);
const ist_richtung = (w: unknown): w is Richtung => typeof w === 'string' && Object.hasOwn(DREHUNG, w);
const fremdes = (o: Roh, ...namen: string[]) => Object.keys(o).filter((k) => !namen.includes(k));
/**
 * Kann eine Etage oder ein Raum so heißen? `__proto__` ist in JavaScript kein gewöhnlicher Name: Steht er im Haus, lässt sich keine Seite
 * mehr ausliefern, auch die nicht, auf der man es wieder ändern könnte.
 */
export const taugt_als_kennung = (id: string): boolean => id.length <= 80 && id !== '__proto__';
/** Unterkante und Oberkante über dem Fußboden. */
const ist_hoehe = (w: unknown, bis: number): w is Punkt => ist_punkt(w) && w[0] >= 0 && w[1] > w[0] && w[1] <= bis;
const ist_oeffnung = (w: unknown): w is PlanOeffnung =>
	ist_objekt(w) && !fremdes(w, 'feld', 'id', 'band', 'auf', 'schiebt', 'fluegel', 'hoehe').length && (w.hoehe === undefined || ist_hoehe(w.hoehe, 10)) && ist_rechteck(w.feld) && (w.id === undefined || typeof w.id === 'string') && [w.band, w.auf, w.schiebt].every((x) => x === undefined || ist_himmel(x)) && [undefined, 1, 2].includes(w.fluegel as number);
/** Eine Schiebetür fährt an der Wand entlang, „auf“ nennt die Seite davor, also quer dazu. */
const schiebt_richtig = ({ schiebt, auf, band }: PlanOeffnung) => !schiebt || (!!auf && !band && /[ns]/.test(auf) !== /[ns]/.test(schiebt));
const ist_treppe = (w: unknown): w is PlanTreppe => ist_objekt(w) && !fremdes(w, 'feld', 'nach', 'stufen').length && ist_rechteck(w.feld) && ist_himmel(w.nach) && (w.stufen === undefined || (verhaeltnis(w.stufen) && w.stufen <= 40));

const ist_kamera = (w: unknown): w is PlanKamera =>
	ist_objekt(w) && !fremdes(w, 'id', 'ort', 'blick', 'weite').length && typeof w.id === 'string' && /^camera\.[a-z0-9_]+$/.test(w.id) && ist_punkt(w.ort) && zahl(w.blick) && w.blick >= 0 && w.blick <= 360 && (w.weite === undefined || (verhaeltnis(w.weite) && w.weite <= 50));

const ist_bildschirm = (w: unknown): w is PlanBildschirm =>
	ist_objekt(w) && !fremdes(w, 'id', 'ort', 'breite', 'nach').length && typeof w.id === 'string' && /^(switch|input_boolean|media_player)\.[a-z0-9_]+$/.test(w.id) && ist_punkt(w.ort) && verhaeltnis(w.breite) && w.breite <= 5 && ist_himmel(w.nach);

const ist_maeher = (w: unknown): w is PlanMaeher =>
	ist_objekt(w) && !fremdes(w, 'id', 'ort', 'drehung', 'karte').length && typeof w.id === 'string' && /^lawn_mower\.[a-z0-9_]+$/.test(w.id) && ist_punkt(w.ort) && (w.drehung === undefined || (zahl(w.drehung) && Math.abs(w.drehung) <= 360)) && (w.karte === undefined || Number.isInteger(w.karte));

/** Wie eine Etage zu ihren Räumen kommt: in Zeilen oder mit Maßen. */
const IN_ZEILEN = ['zeilen', 'hoehen', 'spalten'];
const MIT_MASSEN = ['raeume', 'seiten', 'leer', 'tueren', 'fenster', 'tore', 'treppen', 'moebel', 'pflaster', 'fliesen', 'kameras', 'bildschirme', 'maeher'];
/** Was mit `undefined` dasteht, soll weg (einrichtung_pruefen.ts). Das darf auch aus der anderen Art stammen, nur geben muss es das. */
const nicht_dabei = (e: Roh, hier: string[]) => fremdes(e, ...hier).filter((k) => e[k] !== undefined || ![...IN_ZEILEN, ...MIT_MASSEN].includes(k));

/** Mehr hat kein Haus. Jeder Raum wird mit jedem verglichen: Zehntausende hielten Hus minutenlang an, und bei jedem Start wieder. */
const [ETAGEN, RAEUME] = [12, 60];

function raeume_fehler(wo: string, raeume: Roh): string | null {
	if (Object.keys(raeume).length > RAEUME) return `${wo}: Es gehen höchstens ${RAEUME} Räume.`;
	const innen: [string, Rechteck[]][] = [];
	for (const [r, p] of Object.entries(raeume)) {
		const hier = `${wo}, „${r}“`;
		if (!ist_objekt(p)) return `${hier}: Hier gehört ein Objekt mit „feld“ hin.`;
		const fremd = fremdes(p, 'feld', 'text', 'wert', 'licht', 'wand', 'boden', 'dach', 'ziegel', 'hoehe');
		if (fremd.length) return `${hier}: ${fremd.join(', ')} kennt Hus nicht.`;
		if (!liste_aus(p.feld, ist_rechteck, 20) || !p.feld.length) return `${hier}: „feld“ ist eine Liste aus Rechtecken: von links, von oben, Breite, Tiefe, in Metern.`;
		if (!umriss(p.feld)) return `${hier}: Die Teile hängen nicht zusammen oder lassen ein Loch.`;
		for (const was of ['text', 'wert'] as const) if (p[was] !== undefined && !ist_rechteck(p[was])) return `${hier}: „${was}“ ist ein Rechteck.`;
		if (p.licht !== undefined && !liste_aus(p.licht, ist_punkt, 12)) return `${hier}: „licht“ ist eine Liste aus Punkten.`;
		if (p.wand !== undefined && !(verhaeltnis(p.wand) && p.wand <= 1)) return `${hier}: „wand“ ist eine Stärke in Metern.`;
		if (p.boden !== undefined && typeof p.boden !== 'boolean') return `${hier}: „boden“ ist wahr oder falsch.`;
		if (p.dach !== undefined && p.dach !== 'quer' && p.dach !== 'laengs') return `${hier}: „dach“ ist „quer“ oder „laengs“.`;
		if (p.ziegel !== undefined && !(p.dach && (p.ziegel === 'schiefer' || p.ziegel === 'rot'))) return `${hier}: „ziegel“ ist „schiefer“ oder „rot“ und gehört zu einem „dach“.`;
		if (p.hoehe !== undefined && !(verhaeltnis(p.hoehe) && p.hoehe <= 50) && !(p.dach && ist_hoehe(p.hoehe, 50))) return `${hier}: „hoehe“ ist eine Höhe in Metern, bei einem Dach auch zwei: Traufe und First.`;
		if (p.boden || p.dach) continue;
		const auf = innen.find(([, f]) => f.some((a) => (p.feld as Rechteck[]).some((b) => schneidet(a, b, -0.03))));
		if (auf) return `${wo}: „${auf[0]}“ und „${r}“ überschneiden sich.`;
		innen.push([r, p.feld]);
	}
	return null;
}

/** `norden` allein genügt. Mit den Modulen oder einem Wetter weiß Hus auch, ob die Sonne scheint. */
function himmel_fehler(w: unknown): string | null {
	const wo = 'Grundriss, himmel';
	if (!ist_objekt(w) || fremdes(w, 'norden', 'solar', 'wetter').length) return `${wo}: Hier gehört ein Objekt mit „norden“ hin, dazu gehen „solar“ und „wetter“.`;
	if (!zahl(w.norden) || Math.abs(w.norden) > 180) return `${wo}: „norden“ sagt, wie viele Grad rechts von oben Norden liegt, von -180 bis 180.`;
	if (w.wetter !== undefined && !(typeof w.wetter === 'string' && /^weather\.[a-z0-9_]+$/.test(w.wetter))) return `${wo}: „wetter“ ist eine Entity wie weather.zuhause.`;
	const s = w.solar;
	if (s !== undefined && !(ist_objekt(s) && !fremdes(s, 'kwp', 'neigung', 'nach').length && verhaeltnis(s.kwp) && zahl(s.neigung) && s.neigung >= 0 && s.neigung <= 90 && ist_himmel(s.nach))) return `${wo}: „solar“ braucht „kwp“, „neigung“ in Grad und „nach“ (n, o, s, w).`;
	return null;
}

/** Welche Räume eine Etage nennt, in Zeilen oder mit Maßen. */
export const raeume_auf = (e: unknown): string[] => (!ist_objekt(e) ? [] : Array.isArray(e.zeilen) ? e.zeilen.flatMap((z) => (typeof z === 'string' ? woerter(z).filter((x) => x !== FREI) : [])) : ist_objekt(e.raeume) ? Object.keys(e.raeume) : []);

/** Was an einem Grundriss nicht stimmt, in einem Satz, sonst `null`. */
export function grundriss_fehler(w: unknown): string | null {
	if (!ist_objekt(w)) return 'Grundriss: Hier gehört ein Objekt hin.';
	const { spalten: haus_spalten, etagen = {}, arten = {}, wand, himmel } = w;
	const fremd = fremdes(w, 'spalten', 'etagen', 'arten', 'wand', 'himmel');
	if (fremd.length) return `Grundriss: ${fremd.join(', ')} kennt Hus nicht.`;
	const ist_spalten = (x: unknown) => liste_aus(x, verhaeltnis, 6) && x.length > 0;
	if (haus_spalten !== undefined && !ist_spalten(haus_spalten)) return 'Grundriss: „spalten“ sind ein bis sechs Zahlen über null.';
	if (wand !== undefined && !(verhaeltnis(wand) && wand <= 1)) return 'Grundriss: „wand“ ist die Stärke der Außenwand in Metern.';
	const am_himmel = himmel === undefined ? null : himmel_fehler(himmel);
	if (am_himmel) return am_himmel;
	if (!ist_objekt(arten) || !Object.values(arten).every((x) => (ARTEN as readonly unknown[]).includes(x))) return `Grundriss: „arten“ nennt je Raum eins von ${ARTEN.join(', ')}.`;
	if (Object.keys(arten).length > ETAGEN * RAEUME) return `Grundriss: „arten“ nennt höchstens ${ETAGEN * RAEUME} Räume.`;
	if (!ist_objekt(etagen)) return 'Grundriss: „etagen“ ist kein Objekt.';
	if (Object.keys(etagen).length > ETAGEN) return `Grundriss: Es gehen höchstens ${ETAGEN} Etagen.`;
	const untauglich = [...Object.keys(arten), ...Object.keys(etagen), ...Object.values(etagen).flatMap(raeume_auf)].find((id) => !taugt_als_kennung(id));
	if (untauglich !== undefined) return `Grundriss: „${untauglich.slice(0, 80)}“ ist keine Kennung aus Home Assistant.`;

	const steht = new Map<string, string>();
	const doppelt = (id: string, etage: string) => (steht.has(id) ? `Grundriss: „${id}“ steht in „${steht.get(id)}“ und in „${etage}“.` : (steht.set(id, etage), null));
	for (const [id, e] of Object.entries(etagen)) {
		const wo = `Grundriss, ${id}`;
		if (!ist_objekt(e)) return `${wo}: Hier gehört ein Objekt hin.`;
		if (e.zeilen !== undefined) {
			const nur_mit_massen = nicht_dabei(e, IN_ZEILEN);
			if (nur_mit_massen.length) return `${wo}: ${nur_mit_massen.join(', ')} geht nur mit Maßen, nicht neben „zeilen“.`;
			if (!liste_aus(e.zeilen, (x): x is string => typeof x === 'string', 40) || !e.zeilen.length) return `${wo}: „zeilen“ ist eine Liste von Zeilen mit Räumen.`;
			if (e.spalten !== undefined && !ist_spalten(e.spalten)) return `${wo}: „spalten“ sind ein bis sechs Zahlen über null.`;
			if (e.hoehen !== undefined && !(liste_aus(e.hoehen, verhaeltnis) && e.hoehen.length === e.zeilen.length)) return `${wo}: „hoehen“ braucht für jede Zeile eine Zahl über null.`;
			const spalten = ((e.spalten ?? haus_spalten ?? SPALTEN) as number[]).length;
			const zellen = e.zeilen.map(woerter);
			const falsch = zellen.findIndex((x) => x.length !== spalten);
			if (falsch >= 0) return `${wo}: In Zeile ${falsch + 1} stehen ${zellen[falsch].length} Räume, es gibt aber ${spalten} Spalten.${e.spalten === undefined && haus_spalten === undefined ? ' Ohne „spalten“ sind es drei.' : ''}`;
			const raeume = Object.entries(aus_zellen({ spalten: Array.from({ length: spalten }, () => 1), hoehen: zellen.map(() => 1), zellen }, 0));
			if (!raeume.length) return `${wo}: In „zeilen“ steht kein Raum.`;
			for (const [r, p] of raeume) {
				const zweimal = doppelt(r, id);
				if (zweimal) return zweimal;
				if (!umriss(p.feld)) return `${wo}: Die Felder von „${r}“ hängen nicht zusammen.`;
			}
			continue;
		}
		const fremd_hier = nicht_dabei(e, MIT_MASSEN);
		if (fremd_hier.length) return `${wo}: ${fremd_hier.join(', ')} kennt Hus nicht.`;
		if (!ist_objekt(e.raeume) || !Object.keys(e.raeume).length) return `${wo}: „raeume“ nennt je Bereich ein „feld“.`;
		const fehler = raeume_fehler(wo, e.raeume);
		if (fehler) return fehler;
		for (const r of Object.keys(e.raeume)) {
			const zweimal = doppelt(r, id);
			if (zweimal) return zweimal;
		}
		if (e.seiten !== undefined && !(ist_objekt(e.seiten) && Object.keys(e.seiten).length <= 1000 && Object.values(e.seiten).every(ist_himmel))) return `${wo}: „seiten“ nennt je Fenster die Seite seines Zimmers: n, o, s oder w.`;
		for (const was of ['leer', 'pflaster', 'fliesen'] as const) if (e[was] !== undefined && !liste_aus(e[was], ist_rechteck)) return `${wo}: „${was}“ ist eine Liste aus Rechtecken.`;
		for (const was of ['tueren', 'fenster', 'tore'] as const) {
			const l = e[was];
			if (l === undefined) continue;
			if (!Array.isArray(l) || l.length > 60) return `${wo}: „${was}“ ist eine Liste.`;
			const falsch = l.findIndex((x) => !ist_oeffnung(x));
			if (falsch >= 0) return `${wo}: An „${was}“, Nummer ${falsch + 1}, stimmt etwas nicht. Es braucht „feld“; dazu gehen „id“, „band“ und „auf“ (n, o, s, w) und „fluegel“ (1 oder 2), bei Schiebetüren „schiebt“ statt „band“.`;
			const schief = (l as PlanOeffnung[]).findIndex((x) => (was === 'tueren' ? !schiebt_richtig(x) : x.schiebt));
			if (schief >= 0) return `${wo}: An „${was}“, Nummer ${schief + 1}, stimmt „schiebt“ nicht. Das gibt es nur bei Türen: Es nennt, wohin sie an der Wand entlang fährt, „auf“ die Seite davor. „band“ entfällt.`;
		}
		if (e.treppen !== undefined && !liste_aus(e.treppen, ist_treppe, 6)) return `${wo}: „treppen“ brauchen „feld“ und „nach“ (n, o, s, w).`;
		if (e.kameras !== undefined && !liste_aus(e.kameras, ist_kamera, 30)) return `${wo}: „kameras“ brauchen „id“ (camera.…), „ort“ (von links, von oben) und „blick“ in Grad: 0 ist oben, 90 rechts, 180 unten, 270 links. „weite“ in Metern darf fehlen.`;
		if (e.bildschirme !== undefined && !liste_aus(e.bildschirme, ist_bildschirm, 20)) return `${wo}: „bildschirme“ brauchen „id“ (switch.…, input_boolean.… oder media_player.…), „ort“, wo die Mitte der Scheibe ist (von links, von oben), „breite“ in Metern und „nach“, wohin sie schaut (n, o, s, w).`;
		if (e.maeher !== undefined && !liste_aus(e.maeher, ist_maeher, 10)) return `${wo}: „maeher“ brauchen „id“ (lawn_mower.…) und „ort“, wo der Nullpunkt seiner Karte liegt (von links, von oben). „drehung“ in Grad nach rechts und „karte“ dürfen fehlen.`;
		if ((e.maeher as PlanMaeher[] | undefined)?.some((p, i, l) => l.slice(0, i).some((q) => q.id === p.id && (p.karte === undefined || q.karte === undefined || p.karte === q.karte)))) return `${wo}: Steht ein Mäher in „maeher“ mehrmals, braucht jeder Eintrag seine eigene „karte“.`;
		if (e.moebel !== undefined) {
			if (!Array.isArray(e.moebel) || e.moebel.length > 200) return `${wo}: „moebel“ ist eine Liste.`;
			const falsch = e.moebel.findIndex((m) => !Array.isArray(m) || m.length < 5 || m.length > 6 || !(STUECKE as unknown[]).includes(m[0]) || !ist_rechteck(m.slice(1, 5)) || (m[5] !== undefined && !ist_richtung(m[5])));
			if (falsch >= 0) return `${wo}: An „moebel“, Nummer ${falsch + 1}, stimmt etwas nicht. Es braucht den Namen, von links, von oben, Breite, Tiefe und die Seite mit der Wand (n, o, s, w), schräg in einer Ecke no, so, sw oder nw. Namen: ${STUECKE.join(', ')}.`;
		}
	}
	return null;
}
