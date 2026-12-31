/**
 * „Was war“, die Seite zu einem Gerät (routes/geraet/[id]): was Server und Browser davon
 * teilen, der Satz zum Stand und die Zeiten. Woher die Ursachen kommen, steht in
 * lib/server/ha/ursachen.ts. Rein und getestet.
 */
import { darf_offen, type Art, type Geraet, type Haus } from './haus';
import { hat_regel } from './durchgang';
import { arbeitet, markise_text, maschine_text, seit_text, vermutet_text, type Teil } from './jetzt';
import { behang_satz } from './lamellen';
import { NIEMAND_MELDET, tuer_auf, tuer_unklar, tuer_von } from './riegel';
import { tag_schluessel, uhrzeit, uhrzeit_genau, um_uhrzeit, zeitpunkt } from './zeit';

/** Eine Änderung, fertig in Worten. Mehr geht nicht an den Browser: keine Kennung aus Home Assistant, kein Benutzer. */
export type Vorgang = {
	/** Millisekunden. */
	am: number;
	titel: string;
	/** Wodurch. `null`, wo die Frage nicht passt: Ein Kontakt meldet nur, ob auf oder zu ist, eine Maschine startet man an ihr selbst, und wer sich nicht mehr meldet, sagt auch nicht, wieso. */
	grund: string | null;
	symbol: string;
	/** So steht das Gerät seitdem: offen, an, verklemmt. Farbe bekommt nur der neueste, und nur, solange es noch stimmt. */
	danach?: 'offen' | 'an' | 'klemmt';
	/** Fing an zu schließen und blieb offen: seit wann, Millisekunden. */
	angefangen?: number;
	/** So lange hat es sich davor nicht gemeldet. Was in der Zeit geschah, weiß niemand. */
	bis?: number;
};

/** `anzahl`: Es gab noch mehr. `ende`: Weiter zurück weiß Home Assistant nichts. `rueckblick`: Weiter fragt Hus nicht. */
export type Reichweite = 'anzahl' | 'ende' | 'rueckblick';
export type Liste = { vorgaenge: Vorgang[]; reicht: Reichweite };
/** `tuer`: Am Schloss für sich, was mit der Tür war, an der es sitzt. In einer Liste verdrängte sie, wer aufgeschlossen hat: Sie geht viel öfter auf. */
export type WasWar = Liste & { tuer?: Liste };

/** Womit etwas geschieht, das man nachsehen will. Personen nie: Das wäre ein Bewegungsprofil. Heizung und Fernseher ändern sich in Werten, die das Logbuch nicht führt. */
const ARTEN: Art[] = ['tor', 'schloss', 'oeffnung', 'licht', 'rollladen', 'markise', 'schalter', 'maschine'];
export const hat_verlauf = (g: Pick<Geraet, 'art'> | undefined): boolean => !!g && ARTEN.includes(g.art);

export const geraet_pfad = (id: string) => `/geraet/${encodeURIComponent(id)}`;

const MINUTE = 60_000;
/** Wird die Uhr zurückgestellt, gibt es eine Stunde zweimal. War es eine Stunde früher schon genauso spät, ist das die zweite. */
const winterzeit = (d: Date) => (uhrzeit(d) === uhrzeit(new Date(d.getTime() - 3_600_000)) ? ' Winterzeit' : '');

/** „08:20“, „Gestern, 21:35“, und mit Sekunden, wo die Zeile darüber oder darunter keine Minute entfernt ist: Sonst stünde zweimal dieselbe Zeit da. */
export function zeiten(l: Pick<Vorgang, 'am' | 'bis'>[], jetzt: Date): string[] {
	return l.map((v, i) => {
		const eng = [l[i - 1], l[i + 1]].some((x) => x && Math.abs(x.am - v.am) < MINUTE);
		const am = new Date(v.am);
		const wann = zeitpunkt(am, jetzt);
		const genau = `${eng ? wann.replace(uhrzeit(am), uhrzeit_genau(am)) : wann}${winterzeit(am)}`;
		if (v.bis === undefined) return genau;
		const ende = new Date(v.bis);
		return `${genau} bis ${tag_schluessel(ende) === tag_schluessel(am) ? uhrzeit(ende) : zeitpunkt(ende, jetzt)}${winterzeit(ende)}`;
	});
}

/** Farbe bekommt nur die neueste Zeile, und nur, solange es noch so ist: Orange, was offen steht, Gelb eine Lampe, die brennt, Rot ein Schloss, das klemmt. */
export function farbe(h: Haus, g: Geraet, v: Vorgang): 'offen' | 'licht' | 'warnung' | 'ruhig' {
	if (v.danach === 'klemmt') return g.stoerung && !g.weg ? 'warnung' : 'ruhig';
	if (v.danach === 'an') return g.art === 'licht' && g.an && !g.weg ? 'licht' : 'ruhig';
	return v.danach === 'offen' && !g.weg && g.stand && g.stand !== 'zu' && !g.innen && !darf_offen(h, g) ? 'offen' : 'ruhig';
}

/** Was unter dem Titel einer Zeile steht. */
export const neben_text = (v: Vorgang, zeit: string) => [zeit, v.grund].filter(Boolean).join(', ');

const gross = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const satz = (...worte: string[]) => `${gross(worte.filter(Boolean).join(' '))}.`;

/** „Offen seit 08:20. Fing um 15:05 an zu schließen und blieb offen.“ */
export function stand_satz(h: Haus, g: Geraet, jetzt: Date, neuester?: Vorgang): Teil[] {
	if (g.weg) return [{ text: 'Meldet sich nicht.' }];
	const seit = seit_text(g, jetzt);
	const auf = (x: Geraet): Teil => ({ text: satz(x.stand!, seit_text(x, jetzt)), art: x.innen || darf_offen(h, x) ? undefined : 'offen' });
	switch (g.art) {
		case 'tor': {
			if (g.faehrt) return [{ text: g.faehrt === 'zu' ? 'Schließt gerade.' : 'Öffnet gerade.' }];
			if (g.vermutet) return [{ text: satz(vermutet_text(g)), art: g.stand ? 'offen' : undefined }];
			if (g.stand === 'zu') return [{ text: satz('zu', seit) }];
			// Ging es seit dem Laden zu und wieder auf, gehört das nicht mehr dazu.
			return [auf(g), ...(neuester?.angefangen && g.seit * 1000 <= neuester.am ? [{ text: ` Fing ${um_uhrzeit(new Date(neuester.angefangen), jetzt)} an zu schließen und blieb offen.` }] : [])];
		}
		case 'oeffnung':
			return [g.stand === 'zu' ? { text: satz('zu', seit) } : auf(g)];
		case 'schloss': {
			const offen = !!tuer_auf(g);
			const riegel = g.faehrt ? (g.faehrt === 'zu' ? 'Schließt gerade ab.' : 'Schließt gerade auf.') : g.vermutet ? satz(vermutet_text(g)) : g.zu ? (offen ? 'Der Riegel ist ausgefahren.' : satz('abgeschlossen', seit)) : g.zu === false ? 'Nicht abgeschlossen.' : 'Ob abgeschlossen ist, weiß niemand.';
			const l: Teil[] = g.stoerung ? [{ text: 'Klemmt.', art: 'offen' }, { text: ' Ob abgeschlossen ist, weiß niemand.' }] : [{ text: riegel }];
			// Kein „seit“: Von da an war vielleicht nur der Riegel draußen.
			if (g.zu && !g.faehrt && !g.stoerung && tuer_unklar(g)) return [{ text: `Abgeschlossen, ${NIEMAND_MELDET}.` }];
			return offen ? [auf(tuer_von(h, g)!), { text: ' ' }, ...l] : l;
		}
		case 'licht':
			return [{ text: !g.an ? 'Aus.' : g.dimmbar && g.hell ? `An, ${g.hell}\u00a0%.` : 'An.' }];
		case 'rollladen':
			if (g.faehrt && (g.nur_lamellen || g.behang === 'vorhang')) return [{ text: g.faehrt === 'zu' ? 'Schließt gerade.' : 'Öffnet gerade.' }];
			if (g.faehrt) return [{ text: g.faehrt === 'zu' ? 'Fährt gerade herunter.' : 'Fährt gerade hoch.' }];
			if (g.vermutet && g.vermutet !== 'unbekannt') return [{ text: `Zuletzt ${g.vermutet === 'zu' ? 'zu' : 'auf'}. Ob das noch stimmt, meldet niemand.` }];
			return [{ text: behang_satz(g) }];
		case 'markise':
			return [{ text: satz(markise_text(g).replace(/ …$/, ' gerade')) }];
		case 'schalter':
			return [{ text: g.laeuft !== undefined ? satz(arbeitet(g, jetzt)) : satz(g.an ? 'an' : 'aus', seit) }];
		case 'maschine':
			// Hierher führt „Spülmaschine ist fertig“ (server/fertig.ts), da soll es auch stehen.
			if (!g.an && hat_regel(g.symbol) && seit) return [{ text: satz('fertig', seit) }];
			return [{ text: satz(maschine_text(g, jetzt).replace(/\.$/, '')) }];
		default:
			return [];
	}
}

/** Die kleine Zeile unter der Liste. Wie viele Tage Home Assistant aufhebt, sagt es nicht, also steht hier auch keine Zahl. */
export function fuss_text(g: Geraet, w: Liste): string {
	const kontakt = g.art === 'oeffnung' && w.vorgaenge.every((v) => v.grund === null || v.bis) ? 'Ursache nicht bekannt: Ein Kontakt meldet nur, ob auf oder zu ist.' : '';
	const reicht = { anzahl: `Die letzten ${w.vorgaenge.length}\u00a0Änderungen.`, ende: 'Älteres weiß Home Assistant nicht mehr.', rueckblick: 'Weiter als einen Monat sieht Hus nicht zurück.' }[w.reicht];
	return [kontakt, reicht].filter(Boolean).join(' ');
}
