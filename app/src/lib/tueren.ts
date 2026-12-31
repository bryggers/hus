/** Die Seite „Türen“: Gruppen nach Etage, was offen ist zuerst, viele geschlossene in einer Zeile. Rein und getestet. */
import { auffaellig, darf_offen, ist_einfahrt, nach_aussen, offene, von_art, type Geraet, type Haus } from './haus';
import { fehlt, fehlt_mitten, taub, taub_text, vermutet_text, weg_text, type Teil } from './jetzt';
import { NIEMAND_MELDET, tuer_auf, tuer_unklar, tuername } from './riegel';

/** Ein Gerät, oder mehrere geschlossene Fenster und Türen eines Raums zusammen. */
export type Eintrag = { art: 'einzeln'; g: Geraet } | { art: 'viele'; id: string; titel: string; neben: string; symbol: string };
export type Gruppe = { id: string; name: string; eintraege: Eintrag[]; innen: boolean };

const ZAHL = ['', 'eine', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn'];
/** Ein Fenster mit Antrieb steht bei den Fenstern. */
const rang = (g: Geraet) => (ist_einfahrt(g) ? 0 : g.art === 'schloss' ? 1 : 2);
/** Tor, Schloss, dann was offen ist. */
export const sortiert = (l: Geraet[]) => [...l].sort((a, b) => rang(a) - rang(b) || Number(a.stand === 'zu') - Number(b.stand === 'zu') || a.rang - b.rang || a.lang.localeCompare(b.lang, 'de', { numeric: true }));

function zusammenfassen(l: Geraet[], raumname: (id: string | null) => string): Eintrag[] {
	const zu = l.filter((g) => g.art === 'oeffnung' && g.stand === 'zu' && !g.weg);
	const viele = new Map<string, Geraet[]>();
	for (const g of zu) {
		const k = `${g.raum}|${g.form}`;
		viele.set(k, [...(viele.get(k) ?? []), g]);
	}
	const fertig = new Set<string>();
	const eintraege: Eintrag[] = [];
	for (const g of sortiert(l)) {
		const k = `${g.raum}|${g.form}`;
		const gleiche = zu.includes(g) ? viele.get(k)! : [];
		if (gleiche.length < 3) eintraege.push({ art: 'einzeln', g });
		else if (!fertig.has(k)) {
			fertig.add(k);
			const wort = g.form === 'fenster' ? 'Fenster' : g.form === 'terrasse' ? 'Terrassentüren' : 'Türen';
			eintraege.push({ art: 'viele', id: k, titel: raumname(g.raum), neben: `${ZAHL[gleiche.length] ?? gleiche.length} ${wort}`, symbol: g.symbol });
		}
	}
	return eintraege;
}

/** Der Kontakt an einer Tür mit Schloss steht schon in der Zeile des Schlosses. */
export function ohne_doppelte(h: Haus, l: Geraet[]): Geraet[] {
	const am_schloss = new Set(von_art(h, 'schloss').map((s) => s.tuer));
	return l.filter((g) => g.art !== 'oeffnung' || !am_schloss.has(g.id));
}

/** Die Gruppe eines Raums trägt dessen Kennung. Die anderen haben einen Doppelpunkt: In Home Assistant heißt ein Bereich oft genauso wie die Etage, und zweimal dieselbe Kennung bräche die Seite ab. */
export function gruppen(h: Haus): Gruppe[] {
	const alle = ohne_doppelte(h, von_art(h, 'tor', 'schloss', 'oeffnung'));
	const raumname = (id: string | null) => h.raeume.find((r) => r.id === id)?.name ?? 'Haus';
	const etage_von = (g: Geraet) => h.raeume.find((r) => r.id === g.raum)?.etage ?? 'ohne';
	// Wo ein Tor oder Schloss ist, bekommt der Raum eine eigene Gruppe: Das ist der wichtigste Zugang.
	const eigene = [...new Set(alle.filter((g) => rang(g) < 2 && g.raum).map((g) => g.raum!))];
	const l: Gruppe[] = eigene.map((id) => ({ id, name: raumname(id), innen: false, eintraege: zusammenfassen(alle.filter((g) => g.raum === id && !g.innen), raumname) }));
	const rest = alle.filter((g) => !g.innen && !eigene.includes(g.raum ?? ''));
	const wo = { haus: 0, dach: 1, draussen: 2 };
	for (const e of [...h.etagen].sort((a, b) => wo[a.art] - wo[b.art] || b.rang - a.rang)) {
		const hier = rest.filter((g) => etage_von(g) === e.id);
		if (hier.length) l.push({ id: `etage:${e.id}`, name: e.name, innen: false, eintraege: zusammenfassen(hier, raumname) });
	}
	const ohne = rest.filter((g) => !h.etagen.some((e) => e.id === etage_von(g)));
	if (ohne.length) l.push({ id: 'haus:ohne', name: 'Haus', innen: false, eintraege: zusammenfassen(ohne, raumname) });
	const innen = alle.filter((g) => g.innen);
	if (innen.length) l.push({ id: 'haus:innen', name: 'Drinnen', innen: true, eintraege: sortiert(innen).map((g) => ({ art: 'einzeln', g })) });
	return l;
}

/**
 * Wie ein Tor oder Schloss dasteht, in einem Satz zum Vorlesen. `h` ist das bestätigte Haus
 * (lib/live.svelte.ts), sonst sagte Hus „zu“, bevor es zu ist.
 */
export function zugang_satz(h: Haus, g: Geraet): string {
	if (g.weg) return `${g.lang}${g.fehlt ? ':' : ''} ${weg_text(g)}.`;
	if (g.art === 'tor' && g.faehrt) return `${g.lang} ${g.faehrt === 'zu' ? 'schließt' : 'öffnet'} gerade.`;
	if (g.faehrt) return `${g.lang} schließt ${g.faehrt === 'zu' ? 'ab' : 'auf'}.`;
	if (g.vermutet) return `${g.lang}: ${vermutet_text(g)}.`;
	if (g.art === 'tor') return `${g.lang} ${g.stand === 'offen' ? 'steht offen' : (g.stand ?? 'meldet nicht, wie es steht')}.`;
	if (g.stoerung) return `${g.lang} klemmt.`;
	const auf = tuer_auf(g);
	// Steht sie offen, ist der Riegel ins Leere gefahren.
	if (auf) return `${tuername(g.lang)} ${auf}${g.zu ? ', der Riegel ist ausgefahren' : ''}.`;
	if (g.zu) return `${g.lang} abgeschlossen${tuer_unklar(g) ? `, ${NIEMAND_MELDET}` : ''}.`;
	return `${g.lang} ${g.zu === false ? 'nicht abgeschlossen' : 'meldet nicht, ob abgeschlossen ist'}.`;
}

/** Kennt Hus nur Schlösser und keine Tür nach draußen, sagt es auch nur, ob abgeschlossen ist. */
function schloss_satz(h: Haus): Teil[] {
	const l = von_art(h, 'schloss');
	if (l.length < 2) return l.map((g) => ({ text: zugang_satz(h, g) }));
	const text = l.some((g) => g.zu === false) ? 'Nicht alles abgeschlossen.' : l.every((g) => g.zu && !g.weg) ? 'Alles abgeschlossen.' : '';
	return [{ text: [fehlt(h) && `${fehlt(h)}.`, text].filter(Boolean).join(' ') || 'Ob alles abgeschlossen ist, meldet niemand.' }];
}

/** „Garagentor offen, Fenster Ida gekippt, sonst alles zu.“ Fehlt eine Meldung, steht das davor. */
export function tueren_satz(h: Haus): Teil[] {
	if (!nach_aussen(h).length) return schloss_satz(h);
	const auf = auffaellig(h);
	/** Hier steht auch, was offen stehen darf, nur ohne Farbe: Wer nachsieht, will es wissen. */
	const erlaubt = offene(h).filter((g) => darf_offen(h, g)).map((g) => `${g.lang} ${g.stand}`);
	const offenes_schloss = von_art(h, 'schloss').some((s) => s.zu === false);
	if (taub(h)) return [{ text: `${taub_text(h)}.${offenes_schloss ? ' Nicht alles abgeschlossen.' : ''}` }];
	if (!auf.length && erlaubt.length) return [{ text: `${erlaubt.join(', ')},${fehlt_mitten(h)} sonst alles zu.` }];
	const rest = `alles zu${offenes_schloss ? ', aber nicht alles abgeschlossen' : ''}.`;
	if (!auf.length) return fehlt(h) ? [{ text: `${fehlt(h)}, sonst ${rest}` }] : [{ text: rest.replace(/^a/, 'A'), art: 'gut' }];
	const l = auf.slice(0, 3).map((g) => `${g.lang} ${g.stand}`);
	if (auf.length > 3) l.push(`${auf.length - 3}\u00a0mehr`);
	return [{ text: `${l.join(', ')},`, art: 'offen' }, { text: `${erlaubt.map((x) => ` ${x},`).join('')}${fehlt_mitten(h)} sonst alles zu.` }];
}
