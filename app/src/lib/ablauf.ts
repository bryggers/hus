/**
 * Abläufe wie „Ins Bett gehen“: Home Assistant führt ein Skript aus, Hus
 * liest danach den echten Zustand und sagt, was davon wirklich eingetreten
 * ist. Ein Skript kann mittendrin abbrechen, ohne dass es jemand merkt;
 * hier fällt es auf. Rein und getestet.
 */
import { ist_tor, type Geraet, type Haus } from './haus';
import { tor_tut, vermutet_text } from './jetzt';
import { abgeschlossen, NIEMAND_MELDET, tuer_auf, tuer_unklar } from './riegel';
import { zwischen } from './zeit';

/** Was nach dem Ablauf stimmen soll. */
export type Pruefung = {
	/** `zu`: Tore und Öffnungen; `ab`: Schlösser; `licht_aus`: alle Lampen der Räume; `an`/`aus`: Schalter und Maschinen. */
	soll: 'zu' | 'ab' | 'licht_aus' | 'an' | 'aus';
	/** So steht es unter „Erledigt“: „Garagentor zu“. */
	text: string;
	neben?: string;
	ids?: string[];
	raeume?: string[];
	/** Erst so viele Sekunden nach dem Start (das Skript wartet selbst). */
	nach?: number;
	/** So lange darf es danach dauern, bis es als hängend gilt. Standard 20 s. */
	frist?: number;
};

export type Ergebnis = {
	stand: 'gut' | 'wartet' | 'haengt';
	/** Wartet noch: Sekunden, bis es dran ist. */
	noch: number;
	/** Was nicht stimmt. */
	schuld: Geraet[];
};

/** Danach zeigt Hus den Ablauf nicht mehr von selbst: nach einer Viertelstunde, oder etwas nach dem letzten Punkt. */
export const lauf_ende_s = (pruefungen: readonly Pruefung[]) => Math.max(15 * 60, ...pruefungen.map((p) => (p.nach ?? 0) + (p.frist ?? FRIST_S) + 60));

/** So lange darf ein Punkt brauchen, wenn nichts anderes dasteht. */
export const FRIST_S = 20;
/** Gleich nach dem Start stimmt manches noch vom Vorabend. Erst danach zählt es als geschafft. */
export const ANLAUF_S = 3;

/** Hus zeigt es nicht (mehr) und weiß also nichts davon. Das darf nie als erledigt gelten. */
const fehlend = (id: string): Geraet => ({ id, art: id.startsWith('light.') ? 'licht' : 'oeffnung', name: id, lang: id, raum: null, symbol: '', rang: 100, weg: true, seit: 0 });

function betroffen(p: Pruefung, h: Haus): Geraet[] {
	const nach_id = (p.ids ?? []).map((id) => h.geraete[id] ?? fehlend(id));
	if (p.soll !== 'licht_aus') return nach_id;
	return [...nach_id, ...Object.values(h.geraete).filter((g) => g.art === 'licht' && g.raum !== null && (p.raeume ?? []).includes(g.raum))];
}

function stimmt(p: Pruefung, g: Geraet): boolean {
	// Wer sich nicht meldet, von dem weiß Hus es nicht. Eine stumme Lampe, die aus sein soll, ist aber kein Grund, wach zu bleiben.
	if (g.weg) return p.soll !== 'an' && (g.art === 'licht' || g.art === 'maschine');
	switch (p.soll) {
		case 'zu':
			return g.stand === 'zu';
		case 'ab':
			// Steht die Tür offen oder weiß niemand, ob sie zu ist, nützt der Riegel nichts.
			return abgeschlossen(g);
		case 'licht_aus':
		case 'aus':
			return !g.an;
		case 'an':
			return !!g.an;
	}
}

/**
 * Ein späterer Punkt will von diesem Gerät etwas anderes, ist schon dran und hat es bekommen. „Lichter aus“, dann
 * „Nachtlicht an“: Das Nachtlicht hält den ersten Punkt nicht auf, und „Erneut versuchen“ darf es nicht ausschalten.
 */
const ueberholt = (punkte: readonly Pruefung[], i: number, g: Geraet, h: Haus, vergangen_s: number): boolean =>
	punkte.some((q, j) => {
		const [dieser, dann] = [punkte[i].nach ?? 0, q.nach ?? 0];
		return (dann > dieser || (dann === dieser && j > i)) && dann <= vergangen_s && stimmt(q, g) && betroffen(q, h).some((x) => x.id === g.id);
	});

export function pruefen(p: Pruefung, h: Haus, vergangen_s: number): Ergebnis {
	const schuld = betroffen(p, h).filter((g) => !stimmt(p, g));
	const noch = Math.max(0, (p.nach ?? 0) - vergangen_s);
	// Vor seiner Zeit stimmt es vielleicht nur zufällig schon.
	if (noch) return { stand: 'wartet', noch, schuld };
	if (!schuld.length) return { stand: 'gut', noch: 0, schuld: [] };
	if (vergangen_s < (p.nach ?? 0) + (p.frist ?? FRIST_S)) return { stand: 'wartet', noch: 0, schuld };
	return { stand: 'haengt', noch: 0, schuld };
}

export type LaufStand = 'laeuft' | 'haengt' | 'fertig';

/**
 * Wie es um einen Lauf steht. `geschafft` sind die Punkte, die schon einmal
 * gestimmt haben, als sie dran waren: Macht danach jemand wieder Licht an, hat
 * der Ablauf trotzdem geklappt.
 */
export function auswerten(pruefungen: readonly Pruefung[], h: Haus, vergangen_s: number, geschafft: ReadonlySet<number>): { stand: LaufStand; wartet: number; ergebnisse: Ergebnis[]; geschafft: Set<number> } {
	const ergebnisse = pruefungen.map((p, i): Ergebnis => {
		if (geschafft.has(i)) return { stand: 'gut', noch: 0, schuld: [] };
		const e = pruefen(p, h, vergangen_s);
		const schuld = e.schuld.filter((g) => !ueberholt(pruefungen, i, g, h, vergangen_s));
		return schuld.length || e.noch ? { ...e, schuld } : { stand: 'gut', noch: 0, schuld };
	});
	const zahl = (s: Ergebnis['stand']) => ergebnisse.filter((e) => e.stand === s).length;
	return {
		stand: zahl('haengt') ? 'haengt' : zahl('wartet') || vergangen_s < ANLAUF_S ? 'laeuft' : 'fertig',
		wartet: zahl('wartet'),
		ergebnisse,
		geschafft: new Set(ergebnisse.flatMap((e, i) => (e.stand === 'gut' && vergangen_s >= Math.max(ANLAUF_S, pruefungen[i].nach ?? 0) ? [i] : [])))
	};
}

/** Der Handgriff, der eine hängende Prüfung nachholt. */
export function nachholen(p: Pruefung): 'zu' | 'ab' | 'an' | 'aus' {
	return p.soll === 'licht_aus' ? 'aus' : p.soll;
}

/** Steht der Ablauf um diese Uhrzeit oben auf „Jetzt“? Auch über Mitternacht. */
export function ist_dran(a: { von: number | null; bis: number | null }, stunde: number): boolean {
	if (a.von === null || a.bis === null || a.von === a.bis) return false;
	return zwischen(a.von, a.bis, stunde);
}

/* ------------------------------------------------------------------ */
/* Auf der Seite                                                        */
/* ------------------------------------------------------------------ */

const kern = (p: Pruefung) =>
	p.text
		.replace(/^Licht aus(: | in )/, '')
		.replace(/\s+(zu|aus|an|ab|abgeschlossen|geschlossen|verschlossen)$/i, '')
		.split(/,| und /)[0]
		.trim() || p.text;
/**
 * Je Schritt ein Wort, das unter ein Symbol passt: „Garagentor zu“ wird „Tor“, „Fernseher und
 * Radio aus“ „Fernseher“. Hießen zwei gleich, etwa bei zwei Toren, steht mehr da.
 */
export function stichworte(l: readonly Pruefung[], h: Haus): string[] {
	const wort = (p: Pruefung) => {
		const viele = (p.ids?.length ?? 0) > 1;
		if (p.soll === 'ab') return viele ? 'Schlösser' : 'Schloss';
		if (p.soll === 'zu' && p.ids?.every((id) => h.geraete[id] && ist_tor(h.geraete[id]))) return viele ? 'Tore' : 'Tor';
		return p.soll === 'licht_aus' && p.text.startsWith('Licht aus') ? 'Licht' : kern(p);
	};
	let worte = l.map(wort);
	for (const genauer of [kern, (p: Pruefung) => p.text]) worte = worte.map((w, i) => (worte.indexOf(w) === worte.lastIndexOf(w) ? w : genauer(l[i])));
	return worte;
}

/** Das Symbol dazu, vom ersten Gerät, um das es geht. */
export function zeichen(p: Pruefung, h: Haus): string {
	const g = (p.ids ?? []).map((id) => h.geraete[id]).find(Boolean);
	if (p.soll === 'licht_aus') return 'licht';
	if (p.soll === 'ab') return 'schloss';
	if (p.soll === 'zu') return g && (g.art === 'oeffnung' || g.form) ? `${g.form ?? 'fenster'}-zu` : 'tor-zu';
	return g?.art === 'tv' && !g.ohne_fernbedienung ? 'appletv' : g?.zweck === 'kameras' ? 'kamera' : (g?.symbol ?? 'schalter');
}

export type Abweichung = { /** Punkt, Stelle in der Liste. */ i: number; p: Pruefung; g: Geraet };
/** Was von diesen Punkten im Haus gerade nicht stimmt, jedes Gerät einmal. */
export function abweichungen(punkte: readonly Pruefung[], nummern: Iterable<number>, h: Haus, vergangen_s = Infinity): Abweichung[] {
	const je = new Map<string, Abweichung>();
	for (const i of nummern) {
		const p = punkte[i];
		if (!p) continue;
		for (const g of betroffen(p, h)) if (!je.has(g.id) && !stimmt(p, g) && !ueberholt(punkte, i, g, h, vergangen_s)) je.set(g.id, { i, p, g });
	}
	return [...je.values()];
}

const HANDGRIFF: Partial<Record<Geraet['art'], Pruefung['soll'][]>> = { licht: ['licht_aus', 'aus', 'an'], schalter: ['an', 'aus'], tv: ['an', 'aus'], tor: ['zu'], schloss: ['ab'] };
/** Ein Fenster macht von hier niemand zu. Was sich nicht meldet oder gerade schließt, bekommt keinen zweiten Auftrag, und ein Schloss keinen, solange seine Tür nicht zu ist. Was seinen Stand nie zurückmeldet, fragt auch dafür nach Face ID. */
export const nachholbar = (p: Pruefung, g: Geraet) => !g.weg && !g.vermutet && !g.impuls && !g.antrieb_weg && !g.code_fehlt && g.faehrt !== 'zu' && !!HANDGRIFF[g.art]?.includes(p.soll) && (p.soll !== 'ab' || (!g.zu && !tuer_auf(g) && !tuer_unklar(g)));

/** „brennt noch“, „steht wieder offen“: was an diesem Gerät nicht stimmt. Ohne `wort` nur, wie es jetzt ist. */
export function was_ist(p: Pick<Pruefung, 'soll'>, g: Geraet, wort: 'noch' | 'wieder' | ''): string {
	if (g.weg) return 'meldet sich nicht';
	if (g.vermutet && !g.faehrt && (p.soll === 'zu' || p.soll === 'ab')) return vermutet_text(g);
	const mit = (...l: string[]) => l.filter(Boolean).join(' ');
	switch (p.soll) {
		case 'zu':
			return g.faehrt === 'zu' ? tor_tut(g) : mit('steht', wort, g.stand === 'gekippt' ? 'gekippt' : 'offen');
		case 'ab': {
			const auf = tuer_auf(g);
			if (auf) return [mit('Tür', wort, auf), g.zu ? 'der Riegel ist ausgefahren' : ''].filter(Boolean).join(', ');
			if (g.zu && tuer_unklar(g)) return NIEMAND_MELDET;
			return g.faehrt === 'zu' ? 'schließt gerade ab' : wort === 'wieder' ? 'wieder aufgeschlossen' : 'nicht abgeschlossen';
		}
		case 'licht_aus':
			return mit('brennt', wort);
		case 'aus':
			return g.art === 'licht' ? mit('brennt', wort) : mit(wort, 'an');
		case 'an':
			return mit(wort, 'aus');
	}
}
