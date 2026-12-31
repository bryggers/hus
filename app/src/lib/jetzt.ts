/**
 * Was „Jetzt“ sagt: ein Satz über das Haus und darunter, was offen oder am
 * Laufen ist, jeweils mit dem Handgriff dazu. Rein und getestet.
 */
import { wie_lange } from './beregnung';
import { auffaellig, darf_offen, jemand_da, lichter_an, nach_aussen, oeffnung_symbol, offene, tuer_am_schloss, tuer_kennung, ungewisse, von_art, type Geraet, type Haus } from './haus';
import { lamellen_wort } from './lamellen';
import { ist_unterwegs, maeher_pfad, neben as maeher_neben, was_er_tut } from './maeher';
import { alarm_satz, anschlagende, MELDER } from './melder';
import { abgeschlossen, tuer_auf } from './riegel';
import { darf_schalten, type Rolle } from './rollen';
import { faellt_auf, neben as sauger_neben, sauger_pfad, was_er_macht } from './sauger';
import { kw } from './strom';
import { datum_fest } from './umbruch';
import { seit_wann, stunde_jetzt, uhrzeit, zwischen } from './zeit';

export type Teil = { text: string; art?: 'offen' | 'gut' | 'alarm' };

const ZAHL = ['Keiner', 'Einer', 'Zwei', 'Drei', 'Vier', 'Fünf', 'Sechs'];

/** „seit 14:45“, „seit gestern, 21:35“, oder nichts, wenn es niemand weiß. */
export const seit_text = (g: Geraet, jetzt: Date) => seit_wann(g.seit, jetzt);

/** „Fenster Ida gekippt“ */
export const mit_stand = (g: Geraet) => `${g.lang} ${g.ueberfaellig && !g.fehlt ? 'zuletzt ' : ''}${g.stand ?? ''}`.trim();

export function wer_ist_da(h: Haus): string | null {
	const n = von_art(h, 'person').filter((p) => p.da).length;
	if (n) return `${ZAHL[n] ?? n} zu Hause.`;
	return alle_weg(h) ? `${h.anwesend === 'wohl_niemand' ? 'Vermutlich keiner' : 'Keiner'} zu Hause.` : null;
}

/**
 * Keiner da, und Home Assistant weiß es auch. Weiß es das von jemandem nur gerade nicht, etwa gleich nach seinem Neustart, heißt es nicht so,
 * und auch nicht, wenn jemand da ist, den Hus nicht zeigt. Wer dort gar keine Ortung hat, hält es nicht auf: Dann hieße es nie so.
 */
export const alle_weg = (h: Haus) => von_art(h, 'person').length > 0 && h.anwesend !== 'jemand' && von_art(h, 'person').every((p) => !p.da && !p.weg);
/** „und keiner ist da“ */
const und_keiner = (h: Haus) => (h.anwesend === 'wohl_niemand' ? 'und vermutlich ist keiner da' : 'und keiner ist da');

/** „Eine Meldung fehlt“, „Hoftor unbekannt“, oder nichts. Dann heißt es nie einfach „Alles zu“, sondern „sonst alles zu“: Von einer Tür weiß es ja niemand. */
export function fehlt(h: Haus): string {
	// Schweigt mit dem Schloss auch der Kontakt an seiner Tür, ist das eine.
	const n = nach_aussen(h).filter((g) => g.weg).length + von_art(h, 'schloss').filter((g) => g.weg && !tuer_am_schloss(h, g)?.weg).length;
	const [erstes, ...mehr] = ungewisse(h).map((g) => g.lang);
	const wer = !mehr.length ? erstes : `${erstes} und ${mehr.length === 1 ? mehr[0] : `${mehr.length}\u00a0mehr`}`;
	return [!n ? '' : n === 1 ? 'Eine Meldung fehlt' : `${n}\u00a0Meldungen fehlen`, wer ? `${wer} unbekannt` : ''].filter(Boolean).join(', ');
}
/** Dasselbe mitten im Satz: „ eine Meldung fehlt,“ */
export const fehlt_mitten = (h: Haus) => (fehlt(h) ? ` ${fehlt(h).replace(/^Eine M/, 'eine M')},` : '');

/** Es gibt Türen nach draußen, aber von keiner weiß Hus etwas, etwa weil in Home Assistant die Integration nicht lädt, an der sie hängen. „Sonst alles zu“ hieße es dann von nichts. */
export const taub = (h: Haus) => ((l) => l.length > 0 && l.every((g) => g.weg || !g.stand))(nach_aussen(h));
/** Was dann dasteht. Ist es nur eine, genügt es, dass ihre Meldung fehlt. */
export const taub_text = (h: Haus, auch_licht = false): string => (nach_aussen(h).length > 1 && nach_aussen(h).some((g) => g.weg) ? `Von keiner Tür${auch_licht ? ', keinem Fenster und keiner Lampe' : ' und keinem Fenster'} kommt gerade eine Meldung` : fehlt(h));

/** „2 Lampen melden sich nicht“. Dann weiß niemand, ob alles aus ist. */
function lampen_stumm(h: Haus): string {
	const alle = von_art(h, 'licht');
	const n = alle.filter((g) => g.weg).length;
	return !n ? '' : n > 1 && n === alle.length ? 'keine Lampe meldet sich' : n === 1 ? 'eine Lampe meldet sich nicht' : `${n}\u00a0Lampen melden sich nicht`;
}
const gross = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Was außer Licht und Öfen noch an ist: Schalter, Fernseher, Musik, Beregnung und Heizbetrieb. Was einen Zweck hat, oft kurz läuft oder nur bereitsteht, zählt nicht, und
 * ein Apple TV erst, wenn er etwas spielt: In Home Assistant heißt er oft noch „an“, wenn er schläft.
 */
export const sonst_an = (h: Haus): Geraet[] => [...von_art(h, 'schalter'), ...von_art(h, 'tv', 'homepod', 'ventil', 'klima')].filter((g) => {
	if (g.weg) return false;
	if (g.art === 'klima') return g.heizt;
	if (g.art === 'tv') return g.ohne_fernbedienung ? g.an : g.laeuft;
	return g.an && g.laeuft !== false && !g.zweck && !g.leise;
});

/** Weiß Hus, wer zu Hause ist, steht das im ersten Teil. Schlägt ein Melder an, steht nichts anderes da. */
export function standsatz(h: Haus, jetzt = new Date()): Teil[] {
	const alarm = anschlagende(h);
	if (alarm.length) return [{ text: alarm_satz(alarm, jetzt), art: 'alarm' }];
	const teile: Teil[] = [];
	const da = wer_ist_da(h);
	if (da) teile.push({ text: `${da} ` });
	if (strom_weg(h)) teile.push({ text: 'Strom ist weg.', art: 'offen' }, { text: ' ' });
	const auf = auffaellig(h);
	const n = lichter_an(h).length;
	/** Kennt Hus keine Tür nach draußen oder meldet sich keine, behauptet es auch nicht, dass alles zu ist. */
	const nicht_zu = offene(h).length > 0 || !nach_aussen(h).length || taub(h);
	/** Und nicht, dass alles aus ist, solange eine Lampe schweigt. */
	const dunkel = lampen_stumm(h);
	const noch = sonst_an(h);
	const aus = dunkel || (noch.length ? 'kein Licht an' : 'alles aus');
	const zu_und_aus = noch.length ? 'alles zu, kein Licht an' : 'alles zu und aus';
	const alles_stumm = taub(h) && !n && dunkel.startsWith('keine') && nach_aussen(h).length > 1;
	/** Wo nichts davon steht, dass alles zu ist, genügt es am Ende. */
	const stumm: Teil[] = taub(h) ? [{ text: ` ${taub_text(h)}.` }] : fehlt(h) ? [{ text: ` ${fehlt(h)}.` }] : [];
	const hilflos = von_art(h, 'schloss').find((s) => s.stoerung && faellt_schloss_auf(h, s, stunde_jetzt(jetzt))) ?? von_art(h, 'maeher', 'sauger').find((g) => g.stoerung);
	// „Alles aus“ darf nicht dastehen, solange ein Ofen heizt. Sind alle weg, steht auch da, was sonst noch an ist.
	const vergessen = [...heizende_oefen(h).map((g) => g.name), ...(alle_weg(h) ? noch.map((g) => g.lang) : [])];
	const oefen = vergessen.length > 2 ? `${vergessen[0]} und ${vergessen.length - 1}\u00a0mehr an` : vergessen.map((name) => `${name} an`).join(', ');
	const ofen: Teil = { text: oefen, art: alle_weg(h) ? 'offen' : undefined };
	if (hilflos) {
		teile.push({ text: hilflos.art === 'schloss' ? `${hilflos.lang} klemmt` : `${hilflos.name} ${hilflos.art === 'sauger' ? was_er_macht(hilflos) : was_er_tut(hilflos)}`, art: 'offen' });
		if (!auf.length && !n && !oefen && !dunkel) return [...teile, ...(nicht_zu ? [{ text: noch.length ? ', kein Licht an.' : ', sonst alles aus.' }, ...stumm] : [{ text: `,${fehlt_mitten(h)} sonst ${zu_und_aus}.` }])];
		teile.push({ text: '. ' });
	}
	// Steht etwas offen, das gerade darf, sagt der Satz nichts davon, aber auch nicht „Alles zu“.
	if (!auf.length && !oefen && alles_stumm) return [...teile, { text: `${taub_text(h, true)}.` }];
	if (!auf.length && !n && nicht_zu) return [...teile, ...(oefen ? [ofen, { text: '.' }] : [{ text: `${gross(aus)}.` }]), ...stumm];
	if (!auf.length && !n && oefen) return [...teile, { text: stumm.length ? `${fehlt(h)}, sonst alles zu, ` : 'Alles zu, ' }, ofen, { text: '.' }];
	if (!auf.length && !n && dunkel) return [...teile, { text: `${stumm.length ? `${fehlt(h)}, sonst alles zu` : 'Alles zu'}, ${dunkel}.` }];
	if (!auf.length && !n) return [...teile, stumm.length ? { text: `${fehlt(h)}, sonst ${zu_und_aus}.` } : { text: `Alles zu, ${aus}.`, art: 'gut' }];
	if (auf.length) {
		const text = auf.length <= 2 ? auf.map(mit_stand).join(', ') : `${mit_stand(auf[0])} und ${auf.length - 1}\u00a0mehr`;
		teile.push({ text, art: 'offen' });
		if (n || !oefen) teile.push({ text: n ? ', ' : `, ${aus}.` });
		else teile.push({ text: ', ' }, ofen, { text: '.' });
	}
	// Ohne offene Tür beginnt der Satz mit dem Licht.
	if (n) teile.push({ text: `${n === 1 ? (auf.length ? 'ein Licht' : 'Ein Licht') : `${n}\u00a0Lichter`} an${oefen ? ', ' : '.'}` }, ...(oefen ? [ofen, { text: '.' }] : []));
	return [...teile, ...stumm];
}

export type Meldung = {
	id: string;
	symbol: string;
	art: 'offen' | 'licht' | 'ruhig' | 'warnung';
	titel: string;
	neben: string;
	/** Handgriff: geht so an /schalten. `laeuft`: Er ist schon unterwegs, der Knopf steht noch da, nimmt aber nichts an. */
	tun?: { text: string; id: string; was: string; laeuft?: boolean };
	/** Sonst führt die Zeile hierhin. */
	href?: string;
	/** Es geht um genau dieses Gerät: Führt die Zeile sonst nirgendwohin, dann dorthin, wo steht, was mit ihm war. */
	geraet?: string;
};

/** Backöfen, die gerade heizen. */
export const heizende_oefen = (h: Haus) => von_art(h, 'maschine').filter((g) => g.symbol === 'backofen' && g.an && !g.weg);

/** Die USV, wenn sie auf Akku läuft. Dann ist der Strom weg. */
export const strom_weg = (h: Haus) => von_art(h, 'maschine').find((g) => g.symbol === 'usv' && g.an && !g.weg);

/** Ein Ofen läuft nicht, er heizt. Hat sie ein Programm, sagt es, was sie tut: Die Kaffeemaschine entkalkt. */
export const tut = (g: Geraet) => (g.programm ? g.programm.text : g.symbol === 'usv' ? 'läuft auf Akku' : g.symbol === 'backofen' || g.symbol === 'warmwasser' ? 'heizt' : 'läuft');

/** „Akku 88 %, reicht noch etwa 40 Min.“ Was davon niemand weiß, fehlt. */
const akku = (g: Geraet) => [g.ladung !== undefined ? `Akku ${g.ladung}\u00a0%` : '', g.rest ? `reicht ${g.an ? 'noch ' : ''}etwa ${g.rest}\u00a0Min.` : ''].filter(Boolean).join(', ');

/** Was unter einer Maschine steht, dort, wo sie immer zu sehen ist. */
export function maschine_text(g: Geraet, jetzt: Date): string {
	if (g.weg) return 'meldet sich nicht';
	if (g.symbol === 'usv') return [g.an ? `auf Akku ${seit_text(g, jetzt)}`.trim() : 'am Netz', akku(g)].filter(Boolean).join(', ');
	return g.an ? `${tut(g)} ${seit_text(g, jetzt)}`.trim() : g.text ? `meldet „${g.text}“` : g.symbol === 'warmwasser' ? 'bereit' : 'aus';
}

/** Bei Stromausfall zählt, wie lange Hus noch da ist: „seit 13:55, um 14:10 geht Hus aus“. */
function ohne_strom(g: Geraet, jetzt: Date): string {
	const aus = g.aus_um ? new Date(g.aus_um * 1000) : null;
	return [seit_text(g, jetzt), aus ? (aus > jetzt ? `um ${uhrzeit(aus)} geht Hus aus` : 'Hus geht gleich aus') : akku(g)].filter(Boolean).join(', ');
}

/** Was in ihrem Programm gerade ist: „entkalkt seit 10:20“, „wartet: Wassertank füllen“. */
const am_programm = (g: Geraet, jetzt: Date) => (g.wartet ? `wartet: ${g.wartet.text}` : `${tut(g)} ${seit_text({ ...g, seit: g.programm!.seit }, jetzt)}`.trim());

/** Was ein Schalter antreibt: „läuft seit 13:55, 640 W“, „bereit“, „aus“. */
export const arbeitet = (g: Geraet, jetzt: Date) => (g.stoerung ? 'Not-Aus' : g.programm ? am_programm(g, jetzt) : g.laeuft ? [`läuft ${seit_text(g, jetzt)}`.trim(), g.watt ? kw(g.watt) : ''].filter(Boolean).join(', ') : g.an ? 'bereit' : 'aus');

/**
 * Abgeschlossene Schlösser, wenn keiner da ist: Unterwegs beruhigt auch, was in Ordnung ist. `sicher` heißt: Auch der
 * Kontakt an der Tür sagt, dass sie zu ist. Meldet er sich nicht oder gibt es keinen, weiß es niemand. Steht die Tür offen, fehlt das
 * Schloss hier: Der Riegel ist dann ins Leere gefahren, und das steht schon bei der Tür (`meldungen`).
 */
export function abgeschlossene(h: Haus): { g: Geraet; sicher: boolean }[] {
	if (!alle_weg(h)) return [];
	return von_art(h, 'schloss')
		.filter((g) => g.zu && !g.weg && !g.faehrt && !tuer_auf(g))
		.map((g) => ({ g, sicher: !!g.kontakt && abgeschlossen(g) }));
}

/** Die Tür an diesem Schloss darf gerade offen stehen. Dann muss sie auch nicht abgeschlossen sein. */
function tuer_darf(h: Haus, s: Geraet): boolean {
	const tuer = h.geraete[s.tuer ?? ''];
	return !!tuer && darf_offen(h, tuer);
}
/** Nachts und wenn keiner da ist, gehört das Schloss zu. Darf es zu Hause offen bleiben, steht nachts nur da, wenn es klemmt. */
const schloss_soll_zu = (h: Haus, s: Geraet, stunde: number) => alle_weg(h) || ((stunde >= 21 || stunde < 5) && (!!s.stoerung || !tuer_darf(h, s)));

/** Steht ein Schloss auf „Jetzt“? Meldet sich der Kontakt an der Tür nicht, ist es trotzdem auf. Steht die Tür offen, steht das schon bei ihr. Darf sie das, hat sie keine Zeile: Dann bleibt, dass das Schloss klemmt. */
const faellt_schloss_auf = (h: Haus, s: Geraet, stunde: number) => !s.weg && s.zu === false && schloss_soll_zu(h, s, stunde) && (!tuer_auf(s) || tuer_darf(h, s));

function raeume_mit_licht(h: Haus): string {
	const zahl = new Map<string, number>();
	for (const g of lichter_an(h)) if (g.raum) zahl.set(g.raum, (zahl.get(g.raum) ?? 0) + 1);
	const namen = [...zahl].sort((a, b) => b[1] - a[1]).flatMap(([id]) => h.raeume.find((r) => r.id === id)?.name ?? []);
	return namen.length < 3 ? namen.join(', ') : `${namen[0]}, ${namen[1]} und ${namen.length - 2}\u00a0mehr`;
}

export function kontakt_hinweis(um: number, jetzt: Date, wer?: string[]): string {
	const tage = Math.max(1, Math.floor((jetzt.getTime() / 1000 - um) / 86_400));
	const von = wer?.length ? ` von ${wer.join(', ')}` : '';
	return `Letzte Meldung${von} vor ${tage === 1 ? 'einem Tag' : `${tage} Tagen`}. Prüfe Kontakt und Batterie.`;
}

/** „meldet sich nicht“. In einer Gruppe steht da, wer: „Links meldet sich nicht“. */
export const weg_text = ({ fehlt: l = [] }: Geraet) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} und ${l.at(-1)} melden sich nicht` : [...l, 'meldet sich nicht'].join(' '));

/** Von einem Antrieb oder Schloss, das sich nicht zurückmeldet: was Home Assistant zuletzt schickte, und dass es niemand besser weiß. */
export function vermutet_text(g: Geraet): string {
	if (g.vermutet === 'unbekannt') return 'Stand unbekannt';
	const [auf, zu, ob] = g.art === 'schloss' ? ['aufgeschlossen', 'abgeschlossen', 'abgeschlossen'] : ['geöffnet', 'geschlossen', 'es zu'];
	return `zuletzt ${g.vermutet === 'zu' ? zu : auf}, ob ${ob} ist, meldet niemand`;
}

/** Eine Markise schließt nichts: Offen heißt bei ihr, dass sie ausgefahren ist. Ein Dach aus Lamellen ist dagegen offen oder zu. */
export function markise_text(g: Geraet): string {
	if (g.weg) return weg_text(g);
	const [aus, ein, faehrt_aus, faehrt_ein] = g.nur_lamellen ? ['offen', 'zu', 'öffnet …', 'schließt …'] : ['ausgefahren', 'eingefahren', 'fährt aus …', 'fährt ein …'];
	if (g.faehrt) return g.faehrt === 'auf' ? faehrt_aus : faehrt_ein;
	if (g.vermutet && g.vermutet !== 'unbekannt') return `zuletzt ${g.vermutet === 'zu' ? ein : aus}`;
	if (typeof g.pos !== 'number') return 'Stand unbekannt';
	if (g.nur_lamellen) return `Lamellen ${lamellen_wort(g.neigung!)}`;
	return g.pos <= 2 ? 'eingefahren' : g.pos >= 98 ? 'ausgefahren' : `${g.pos}\u00a0% ausgefahren`;
}

/** Was ein Tor gerade tut. Nach „Stopp“ schließt es vielleicht noch, vielleicht steht es schon. Und meldet es sich nie zurück, weiß niemand, ob es auf den Tipp hörte. */
export function tor_tut(g: Geraet): string {
	const [zu, soll] = [g.faehrt === 'zu', g.vorab && (g.vermutet || g.impuls)];
	return g.haelt ? 'wird angehalten …' : soll ? `soll ${zu ? 'schließen' : 'öffnen'} …` : zu ? 'schließt gerade' : 'öffnet gerade';
}

/** Was ein Saugroboter meldet: „Robi saugt“, „Robi braucht Hilfe“. */
const saugzeile = (g: Geraet, jetzt: Date): Meldung => ({ id: g.id, symbol: g.symbol, art: g.stoerung ? 'offen' : 'ruhig', titel: `${g.name} ${was_er_macht(g)}`, neben: sauger_neben(g, jetzt), href: sauger_pfad(g.id) });

/** Was auf „Jetzt“ steht, das Wichtigste zuerst. Fährt das Tor, heißt sein Knopf „Stopp“, wie unter „Türen“. */
export function meldungen(h: Haus, jetzt: Date, stunde: number): Meldung[] {
	const l: Meldung[] = [];
	for (const g of auffaellig(h)) {
		const riegel = von_art(h, 'schloss').some((s) => s.tuer === g.id && s.zu && !s.weg);
		const neben = `${g.stand} ${seit_text(g, jetzt)}`.trim() + (riegel ? ', der Riegel ist ausgefahren' : '');
		l.push(
			g.art === 'tor'
				? { id: g.id, symbol: oeffnung_symbol(g), art: 'offen', titel: g.lang, neben: g.faehrt ? tor_tut(g) : g.vermutet ? vermutet_text(g) : neben, geraet: g.id, ...(g.antrieb_weg ? {} : !g.faehrt ? { tun: { text: 'Schließen', id: g.id, was: 'zu' } } : g.ohne_stopp ? {} : { tun: { text: 'Stopp', id: g.id, was: 'stopp' } }) }
				: { id: g.id, symbol: oeffnung_symbol(g), art: 'offen', titel: g.lang, neben, href: '/tueren' }
		);
	}
	// Auch der Kontakt, den nur noch Schloss oder Rollladen kennt. Je Tür einmal, selbst wenn beides daran hängt.
	const genannt = new Set<string>();
	for (const g of von_art(h, 'oeffnung', 'schloss', 'rollladen')) {
		const um = g.ueberfaellig ?? g.kontakt?.ueberfaellig;
		const id = g.kontakt?.griff ?? g.tuer ?? g.id;
		if (!um || genannt.has(id)) continue;
		genannt.add(id);
		const tuer = h.geraete[id];
		const schloss = !tuer && von_art(h, 'schloss').find((s) => s.tuer === id);
		const titel = tuer?.lang ?? g.kontakt?.name ?? g.lang;
		const neben = kontakt_hinweis(um, jetzt, tuer?.fehlt);
		const offen = l.find((m) => m.id === (schloss ? tuer_kennung(schloss) : id));
		if (offen) offen.neben = `${tuer?.fehlt ? '' : 'zuletzt '}${offen.neben}. ${neben}`;
		else l.push({ id: `kontakt:${id}`, symbol: 'warnung', art: 'warnung', titel, neben, href: tuer || schloss ? '/tueren' : g.raum ? `/raeume/${g.raum}` : undefined });
	}
	for (const s of von_art(h, 'schloss')) {
		if (!faellt_schloss_auf(h, s, stunde)) continue;
		// Bei offener Tür ginge Abschließen nicht.
		const offen = !!tuer_auf(s) || !!s.kontakt?.ueberfaellig;
		l.push({ id: s.id, symbol: 'schloss-offen', art: s.stoerung ? 'warnung' : 'offen', titel: s.lang, neben: s.stoerung ? 'klemmt' : s.faehrt ? (s.faehrt === 'zu' ? 'schließt ab …' : 'schließt auf …') : s.vermutet ? vermutet_text(s) : 'nicht abgeschlossen', geraet: s.id, ...(offen || s.code_fehlt ? {} : { tun: { text: 'Abschließen', id: s.id, was: 'ab', laeuft: !!s.faehrt } }) });
	}
	/* Mäh- und Saugroboter, wenn sie unterwegs sind. Kommt einer nicht weiter, steht er bei dem, was offen ist. */
	const roboter = [
		...von_art(h, 'maeher').filter(ist_unterwegs).map((g): Meldung => ({ id: g.id, symbol: g.symbol, art: g.stoerung ? 'offen' : 'ruhig', titel: `${g.name} ${was_er_tut(g)}`, neben: maeher_neben(g, jetzt), href: maeher_pfad(g.id) })),
		...von_art(h, 'sauger').filter(faellt_auf).map((g) => saugzeile(g, jetzt))
	];
	l.push(...roboter.filter((m) => m.art === 'offen'));
	const lichter = lichter_an(h);
	const n = lichter.length;
	// Zu Hause brennt eben Licht, wie viel, sagt schon der Satz oben. Zu tun ist erst etwas, wenn es niemand mehr braucht.
	if (n && !jemand_da(h)) l.push({ id: 'licht', symbol: 'licht', art: 'licht', titel: n === 1 ? 'Ein Licht an' : `${n}\u00a0Lichter an`, neben: raeume_mit_licht(h), ...(n === 1 ? { geraet: lichter[0].id } : {}), tun: { text: n === 1 ? 'Aus' : 'Alle aus', id: 'haus', was: 'licht_aus' } });
	for (const k of von_art(h, 'schalter').filter((g) => g.zweck === 'kameras' && !g.weg)) {
		if (alle_weg(h) && !k.an) l.push({ id: k.id, symbol: 'kamera-aus', art: 'warnung', titel: `${k.lang} aus`, neben: und_keiner(h), geraet: k.id, tun: { text: 'Einschalten', id: k.id, was: 'an' } });
	}
	/* Was an einem Schalter hängt, etwa eine Pumpe: wenn sie arbeitet oder sich abgeschaltet hat. Eine Kaffeemaschine arbeitet alle paar Stunden eine Minute, das steht nur bei ihr (`leise`). */
	const zonen = von_art(h, 'ventil').filter((g) => g.an && !g.weg);
	for (const p of von_art(h, 'schalter').filter((g) => !g.weg)) {
		if (p.stoerung) l.push({ id: p.id, symbol: p.symbol, art: 'warnung', titel: p.lang, neben: `Not-Aus ${seit_text(p, jetzt)}`.trim(), geraet: p.id, tun: { text: 'Einschalten', id: p.id, was: 'an' } });
		else if (p.laeuft && p.dauerlauf && jetzt.getTime() / 1000 >= p.dauerlauf) l.push({ id: p.id, symbol: p.symbol, art: 'warnung', titel: p.lang, neben: arbeitet(p, jetzt), geraet: p.id, tun: { text: 'Ausschalten', id: p.id, was: 'aus' } });
		// Läuft eine Zone, sagt sie schon, wohin das Wasser geht. Not-Aus und Dauerlauf stehen trotzdem da.
		else if (p.laeuft && !p.leise && !(p.symbol === 'pumpe' && zonen.length)) l.push({ id: p.id, symbol: p.symbol, art: 'ruhig', titel: p.lang, neben: arbeitet(p, jetzt), href: p.raum ? `/raeume/${p.raum}` : undefined });
	}
	for (const z of zonen) l.push({ id: z.id, symbol: z.symbol, art: 'ruhig', titel: `${z.lang} wird bewässert`, neben: wie_lange(z, jetzt), href: z.raum ? `/raeume/${z.raum}` : undefined, tun: { text: 'Stopp', id: z.id, was: 'stopp' } });
	/* Eine Heizung, die gerade läuft. Aus steht sie nirgends hier: Das ist der Normalfall. */
	for (const k of von_art(h, 'klima').filter((g) => g.heizt && !g.weg)) {
		const neben = [`läuft${k.heizt_seit ? ` ${seit_wann(k.heizt_seit, jetzt)}` : ''}`, k.heizt_watt ? kw(k.heizt_watt) : ''].filter(Boolean).join(', ');
		l.push({ id: k.id, symbol: 'heizung', art: 'ruhig', titel: k.lang, neben, geraet: k.id, ...(k.ohne_aus ? {} : { tun: { text: 'Ausschalten', id: k.id, was: 'aus' } }) });
	}
	for (const m of von_art(h, 'maschine').filter((g) => g.an && !g.weg && !g.leise && g.symbol !== 'usv')) {
		// Wäsche darf laufen, wenn keiner da ist. Ein Ofen nicht.
		const vergessen = m.symbol === 'backofen' && alle_weg(h);
		// Das steht dann vor allem anderen.
		l[vergessen ? 'unshift' : 'push']({ id: m.id, symbol: m.symbol, art: vergessen ? 'warnung' : 'ruhig', titel: vergessen ? `${m.name} ist an` : m.name, neben: vergessen ? [seit_text(m, jetzt), und_keiner(h)].filter(Boolean).join(', ') : `${tut(m)} ${seit_text(m, jetzt)}`.trim(), geraet: m.id });
	}
	l.push(...roboter.filter((m) => m.art !== 'offen'));
	// Fehlt der Strom, erklärt das vieles von dem, was darunter steht.
	const usv = strom_weg(h);
	if (usv) l.unshift({ id: usv.id, symbol: 'usv', art: 'warnung', titel: 'Strom ist weg', neben: ohne_strom(usv, jetzt), href: usv.raum ? `/raeume/${usv.raum}` : undefined });
	/* Rauch und Wasser gehen allem vor. Den Raum gibt es vielleicht nicht, wenn dort sonst nichts ist. */
	l.unshift(...anschlagende(h).map((g): Meldung => ({ id: g.id, symbol: MELDER[g.melder!].symbol, art: 'warnung', titel: g.lang, neben: seit_text(g, jetzt), href: h.raeume.some((r) => r.id === g.raum) ? `/raeume/${g.raum}` : undefined })));
	return l;
}

/** So lange zählt noch als „läuft“, was eben lief: Zwischen zwei Folgen steht das Bild kurz still, und nach dem Film will ihn jemand ausschalten. */
const NACHLAUF_S = 30 * 60;

/**
 * Welche Fernseher am iPhone ganz oben stehen: die, nach denen gerade jemand greift. `ich`: welche Person in Home Assistant Hus
 * gerade benutzt. Weiß das niemand, genügt, dass jemand zu Hause ist. Wer keine Fernseher bedienen darf, sieht dort keinen.
 *
 * Soll dafür Licht brennen, bleibt er auch im Dunkeln, solange dort etwas läuft: Das Licht ausmachen und weitersehen ist der
 * gewöhnliche Fall. „An“ genügt dafür nicht. Dass einer aus ist, merkt Home Assistant manchmal erst Stunden später. Und meldet er
 * sich mittendrin nicht, bleibt er: Das ist meist gleich vorbei.
 */
export function fernseher_oben(h: Haus, { rolle, ich }: { rolle: Rolle; ich: string | null }, jetzt: Date): Geraet[] {
	if (!darf_schalten(rolle, 'tv', h.nur_zeigen)) return [];
	const person = ich ? h.geraete[ich] : undefined;
	if (person ? !person.da || person.weg : !jemand_da(h) && von_art(h, 'person').length) return [];
	const stunde = stunde_jetzt(jetzt);
	const laeuft = (g: Geraet) => !!g.laeuft || (!!(g.an || g.weg) && !!g.lief && jetzt.getTime() / 1000 - g.lief < NACHLAUF_S);
	const hell = (g: Geraet) => !!g.raum && lichter_an(h, g.raum).length > 0;
	return von_art(h, 'tv').filter((g) => {
		if (!g.oben || g.oben === true) return !!g.oben;
		const { von, bis, licht } = g.oben;
		if (von !== undefined && bis !== undefined && !zwischen(von, bis, stunde)) return false;
		return !licht || hell(g) || laeuft(g);
	});
}

/** „heute“, „morgen“, „übermorgen, Donnerstag“, „Montag, 4. Januar“ */
export function tag_in_worten(tag: string, heute: string): string {
	const tage = Math.round((Date.parse(`${tag}T12:00:00Z`) - Date.parse(`${heute}T12:00:00Z`)) / 86_400_000);
	if (tage <= 0) return 'heute';
	if (tage === 1) return 'morgen';
	const wochentag = new Intl.DateTimeFormat('de-DE', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${tag}T12:00:00Z`));
	if (tage === 2) return `übermorgen, ${wochentag}`;
	return tage < 7 ? wochentag : datum_fest(new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${tag}T12:00:00Z`)));
}
