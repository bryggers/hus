/**
 * Was eine Einrichtungsdatei ändert, in Worten, bevor sie gilt: „3 Räume“, „12 Geräte“, „Grundriss Erdgeschoss“, und einzeln, was dabei
 * wegfällt. Verglichen wird, was jetzt gilt, mit dem, was danach gälte (einrichtung_pruefen.ts). Rein und getestet.
 */
import { und } from '#lib/ablauf_form';
import type { Posten } from '#lib/geladen';
import { GRUPPEN, ist_gruppe } from '#lib/rollen';
import { HAUSTUER, SPALTEN } from '#lib/vorschlag';
import { inhalt, wechsel, type Felder, type Stand } from './einrichtung_pruefen';
import { raeume_auf } from './grundriss_pruefen';

/** Bei einer Liste, was eins davon ist und was mehrere sind: Wird sie kürzer, steht da, wie viele fehlen. */
type Worte = Record<string, string | readonly [eins: string, viele: string]>;
/** Wie jedes Feld heißt, so weit es geht wie in der App. */
export const WORTE = {
	raum: { sichtbar: 'ob er zu sehen ist', name: 'Name', etage: 'Etage', rang: 'Reihenfolge', gross: 'ganze Breite im Grundriss', temperatur: 'Temperatur', feuchte: 'Luftfeuchte' },
	geraet: {
		sichtbar: 'ob es zu sehen ist', name: 'Name', symbol: 'Symbol', raum: 'Raum', art: 'was es ist', rang: 'Reihenfolge',
		lang: 'Name im Satz', tuer: 'Tür dazu', torkontakt: 'Kontakt am Tor', behang: 'Art des Sonnenschutzes', meldetage: 'Tage ohne Meldung', form: 'ob Tür oder Fenster', innen: 'Innentür', nur_weg: 'Nur melden, wenn alle weg sind', paket: 'Pakete', paket_tuer: 'was bei Paketen aufgeht', person: 'woran die Kamera Personen erkennt', ort: 'Ort im Satz', zweck: 'Zweck', leise: 'steht nur im Raum', freigabe: 'Nur mit Passkey', schalter: 'An mit', lumen: 'Leuchtkraft', oben: 'ganz oben auf „Jetzt“', pflege: 'Pflege',
		heizt: 'Heizsensor', heizt_ab: 'Leistungsgrenze', zuletzt: 'letzte Beregnung', liter: 'Wassermenge', platz: 'Platz im Grundriss', radius: 'Radius', musik_assistant: 'Kennung in Music Assistant',
		laeuft: 'woran man sieht, ob es läuft', leistung: 'Leistung', stoerung: 'Störung', dauerlauf: 'wann sie zu lange läuft', programm: 'Programm', fertig_um: 'wann es fertig ist', wartet: 'worauf es wartet', nur_wenn: 'wann es zu sehen ist', ladung: 'Ladung', rest: 'Restzeit', aus_um: 'wann es ausgeht'
	},
	ablauf: { name: 'Name', titel: 'Titel', neben: 'zweite Zeile', symbol: 'Symbol', entity: 'Skript', von: 'Zeitraum', bis: 'Zeitraum', rang: 'Reihenfolge', freigabe: 'Nur mit Passkey', pruefungen: ['Punkt', 'Punkte'] },
	etage: {
		raeume: 'Räume', zeilen: 'Räume', hoehen: 'Höhen der Zeilen', spalten: 'Breiten der Spalten', seiten: 'Seiten der Fenster', leer: ['leere Stelle', 'leere Stellen'], tueren: ['Tür', 'Türen'], fenster: ['Fenster', 'Fenster'], tore: ['Tor', 'Tore'], treppen: ['Treppe', 'Treppen'],
		moebel: ['Möbelstück', 'Möbel'], pflaster: ['Stück Pflaster', 'Stücke Pflaster'], fliesen: ['Fläche mit Fliesen', 'Flächen mit Fliesen'], kameras: ['Kamera', 'Kameras'], bildschirme: ['Bildschirm', 'Bildschirme'], maeher: ['Mähroboter', 'Mähroboter']
	},
	grundriss: { wand: 'Außenwand', spalten: 'Breiten der Spalten', norden: 'Himmelsrichtung', solar: 'Solarmodule', wetter: 'Wetter' },
	leuchte: { raum: 'Raum', ort: 'Platz', bis: 'das andere Ende', weitere: ['weitere Stelle', 'weitere Stellen'], lumen: 'Leuchtkraft', weite: 'Reichweite' },
	licht: { ecken: ['Ecke', 'Ecken'], regler: ['Regler', 'Regler'], ohne: ['Lampe ohne Schieber', 'Lampen ohne Schieber'], nebenan: ['Raum nebenan', 'Räume nebenan'] },
	regner: { id: 'Kennung', modell: 'Modell', raum: 'Raum', ort: 'Platz', ventil: 'Zone', richtung: 'Richtung', form: 'Form', weit: 'Reichweite', winkel: 'Winkel', vor: 'Reichweite nach vorn', hinter: 'Reichweite nach hinten', breit: 'Breite' },
	einstellung: { rollladen_mitte: 'Mitte der Rollläden', strom: 'Strom', nur_zeigen: 'Nur zeigen', ha_namen: 'Sagen, wer es war', klingel: 'Klingel', muell: 'Müll', auto: 'Auto', unterwegs: 'Wer an der Wand steht, wenn er weg ist', wetter: 'Wetter', apps: 'Apps in der Fernbedienung' },
	/** Was in einer Einstellung steht. */
	darin: { netz: 'Netz', sonne: 'Sonne', speicher: 'Speicher', haus: 'Haus', entity: 'Sensor', bei: 'was er dann meldet', tuer: 'Tür dazu', name: 'Name', symbol: 'Symbol', reichweite: 'Reichweite', personen: ['Person', 'Personen'], orte: 'Namen der Orte', stand: 'wann es sich gemeldet hat', preis: 'Preis', gross: ['große App', 'große Apps'], klein: ['kleine App', 'kleine Apps'] }
} as const satisfies Record<string, Worte>;

/** Was an einem Raum im Grundriss stehen kann. */
const AM_RAUM: Record<string, string> = { feld: 'Maße', text: 'Platz des Namens', wert: 'Platz der Temperatur', licht: 'Platz der Lampen', wand: 'eigene Wandstärke', boden: 'Boden', dach: 'Dach', ziegel: 'Ziegel', hoehe: 'Höhe' };
const OEFFNUNG = { id: 'Gerät dazu', band: 'Anschlag', auf: 'wohin sie aufgeht', schiebt: 'dass sie schiebt', fluegel: 'Zahl der Flügel', hoehe: 'Höhe' };
const REGLER = { name: 'Name', schalter: 'nur an und aus' };
/** Was in einem Feld für sich fehlen kann, bei einer Liste an jedem Eintrag. Sie gilt im Ganzen: Wer sie neu schreibt, vergisst das leicht. */
const DARIN: Record<string, Record<string, string>> = {
	oben: { von: 'Uhrzeit', bis: 'Uhrzeit', licht: 'nur bei Licht' },
	pruefungen: { neben: 'zweite Zeile', nach: 'Wartezeit', frist: 'Frist' },
	tueren: OEFFNUNG, fenster: OEFFNUNG, tore: OEFFNUNG, treppen: { stufen: 'Zahl der Stufen' }, kameras: { weite: 'Reichweite' }, maeher: { drehung: 'Drehung', karte: 'Karte' },
	ecken: REGLER, regler: REGLER, nebenan: { name: 'Name' }
};

const ALLES = 'alles, was dazu eingestellt ist';
/** Geht an einem Gerät alles weg, steht trotzdem dabei, was davon schützt: Danach geht vielleicht etwas auf, ohne dass jemand gefragt wird. */
function alles_am_geraet(w: Felder): string {
	const schutz = [w.tuer && 'tuer', w.torkontakt && 'torkontakt', /^(tor|schloss|oeffnung)$/.test(String(w.art)) && 'art', w.freigabe === true && 'freigabe'].flatMap((k) => (k ? [WORTE.geraet[k as keyof typeof WORTE.geraet]] : []));
	return schutz.length ? `${ALLES}, auch ${und(schutz)}` : ALLES;
}
const VON_SELBST = 'ganz, Hus ordnet die Räume wieder selbst an';

const zahl = (n: number, eins: string, viele: string) => `${n}\u00a0${n === 1 ? eins : viele}`;
/** Mehr liest dort niemand. */
const NAMEN = 4;
const aufgezaehlt = (l: string[]) => und(l.length > NAMEN + 1 ? [...l.slice(0, NAMEN), `${l.length - NAMEN}\u00a0weitere`] : l);

const ist_objekt = (w: unknown): w is Felder => !!w && typeof w === 'object' && !Array.isArray(w);
/** Früher nahm die Kommandozeile auch, was nicht passt. */
const objekt = (w: unknown): Felder => (ist_objekt(w) ? w : {});
const texte = (w: unknown): string[] => (typeof w === 'string' ? [w] : w && typeof w === 'object' ? Object.values(w).flatMap(texte) : []);
/** Welche Geräte, Räume und Apps eine Liste nennt. */
const genannt = (w: unknown): string[] => (Array.isArray(w) ? w.flatMap((x) => (typeof x === 'string' ? [x] : ist_objekt(x) ? [...[x.id, x.raum].filter((y) => typeof y === 'string'), ...Object.values(x).flatMap(genannt)] : [])) : []);

type Als = (w: unknown) => string;

/** Wie etwas im Haus heißt. `undefined`: Hus kennt es nicht. */
export type Namen = Record<'raum' | 'geraet' | 'etage', (id: string) => string | undefined>;

export function vorschau(alt: Stand, neu: Stand, namen: Namen): { anders: Posten[]; weg: Posten[] } {
	const [anders, weg]: [Posten[], Posten[]] = [[], []];
	/** Von vielen Namen stehen nur die ersten da, von dem, was wegfällt, alles. */
	const dazu = (l: Posten[], titel: string, was: string[]) => void (was.length && l.push({ titel, neben: l === anders ? aufgezaehlt(was) : und(was) }));
	const raum = (id: string) => namen.raum(id) ?? id;
	const geraet = (id: string) => namen.geraet(id) ?? id;
	const etage = (id: string) => namen.etage(id) ?? ({ draussen: 'Draußen', dach: 'Dach' } as Record<string, string>)[id] ?? id;
	const wer = (id: string) => namen.geraet(id) ?? namen.raum(id) ?? (id === HAUSTUER ? 'Haustür' : id);

	/** Was an einem Eintrag neu oder anders ist, und was fehlt, auch in dem, was noch da ist. */
	function vergleich(alt: Felder, neu: Felder, worte: Worte, als: Als = inhalt): { anders: string[]; weg: string[] } {
		const heisst = (k: string) => [Object.hasOwn(worte, k) ? worte[k] : k].flat() as [string, string?];
		const noch = new Set(texte(neu));
		/** Eine Liste ist kürzer, oder ein Gerät daraus kommt nirgends mehr vor, oder an einem Eintrag fehlt etwas. */
		function in_der_liste(k: string, a: unknown[], b: unknown[]): string[] {
			const [eins, viele = eins] = heisst(k);
			const weniger = Array.isArray(worte[k]) ? Math.max(0, a.length - b.length) : 0;
			// An einer Tür oder einem Fenster fehlt vielleicht nur das Gerät. Welche ganz weg sind, sagt ihr Platz.
			const oeffnung = !!DARIN[k]?.id;
			const platz = (x: unknown) => JSON.stringify(objekt(x).feld);
			const l = [...new Set(genannt(oeffnung ? a.filter((x) => !b.some((y) => platz(x) === platz(y))) : a))].filter((x) => !noch.has(x)).map(wer);
			const welche = oeffnung && l.length > weniger ? '' : aufgezaehlt(l);
			const teile = (l: unknown[]) => (k === 'ecken' ? l.flatMap((e) => objekt(e).regler ?? []) : l);
			const [vorher, nachher] = [teile(a), teile(b)];
			const an_einem = Object.entries(DARIN[k] ?? {}).flatMap(([x, was]) => {
				const mit = (l: unknown[]) => l.filter((y) => objekt(y)[x] !== undefined).length;
				// Mit einem Eintrag, der ganz fehlt, ging auch das.
				const n = mit(vorher) - mit(nachher) - Math.max(0, vorher.length - nachher.length);
				return n > 0 ? [`${was} (${zahl(n, ...(k === 'ecken' ? WORTE.licht.regler : ([eins, viele] as const)))})`] : [];
			});
			if (!weniger) return [...(welche ? [`${welche} (${viele})`] : []), ...an_einem];
			return [zahl(weniger, eins, viele) + (welche && ` (${l.length < weniger ? 'darunter ' : ''}${welche})`), ...an_einem];
		}
		const fehlt = (k: string): string[] => {
			const [a, b, wort] = [alt[k], neu[k], heisst(k).at(-1)!];
			// Eine leere Liste heißt „keine“. Fällt sie weg, setzt Hus wieder selbst welche.
			if (b === undefined && !(Array.isArray(a) && a.length && Array.isArray(worte[k]))) return [wort];
			// Wo ein Raum im Grundriss bleibt, zeigt sich erst über alle Etagen.
			if (k === 'raeume' || k === 'zeilen') return [];
			if (Array.isArray(a)) return in_der_liste(k, a, [b ?? []].flat());
			const l = Object.keys(objekt(a)).filter((x) => !Object.hasOwn(objekt(b), x));
			return l.length ? [`${aufgezaehlt([...new Set(l.map((x) => DARIN[k]?.[x] ?? wer(x)))])} (${wort})`] : [];
		};
		return {
			anders: [...new Set(Object.keys(neu).filter((k) => !Object.hasOwn(alt, k) || als(alt[k]) !== als(neu[k])).map((k) => heisst(k).at(-1)!))],
			weg: [...new Set(Object.keys(alt).flatMap(fehlt))]
		};
	}

	/** Gezählt, was neu oder anders ist, und einzeln, was wegfällt. */
	function tabelle(davor: ReadonlyMap<string, Felder>, danach: ReadonlyMap<string, Felder>, worte: Worte, name: (id: string) => string, einzeln: (name: string) => string, viele: (n: number) => string, ganz: (w: Felder) => string = () => ALLES, als: Als = inhalt) {
		const hier: string[] = [];
		for (const x of wechsel(davor, danach, als)) {
			const v = vergleich(x.alt ?? {}, x.neu ?? {}, worte, als);
			if (x.neu && (v.anders.length || !v.weg.length)) hier.push(name(x.id));
			dazu(weg, einzeln(name(x.id)), x.neu ? v.weg : [ganz(x.alt!)]);
		}
		dazu(anders, viele(hier.length), hier);
	}
	const flach = (m: ReadonlyMap<string, Felder>) => new Map([...m].map(([id, { angaben, ...w }]) => [id, { ...w, ...(angaben as Felder | undefined) }] as const));
	const eintraege = (w: unknown) => new Map(Object.entries(objekt(w) as Record<string, Felder>));

	tabelle(alt.raeume, neu.raeume, WORTE.raum, raum, (n) => `Raum ${n}`, (n) => zahl(n, 'Raum', 'Räume'));
	tabelle(flach(alt.geraete), flach(neu.geraete), WORTE.geraet, geraet, (n) => n, (n) => zahl(n, 'Gerät', 'Geräte'), alles_am_geraet);
	tabelle(alt.ablaeufe, neu.ablaeufe, WORTE.ablauf, (id) => String((neu.ablaeufe.get(id) ?? alt.ablaeufe.get(id))?.name ?? id), (n) => `Ablauf ${n}`, (n) => zahl(n, 'Ablauf', 'Abläufe'));

	/* Was in den Einstellungen steht, kommt als Text aus der Datenbank. Dort zählt auch die Reihenfolge: Nach ihr richtet sich im Grundriss, was auf was liegt. */
	const wort = (w: unknown) => JSON.stringify(w);
	const [e, f] = [alt.einstellungen, neu.einstellungen];
	const [davor, danach] = [e, f].map((x) => objekt(x.get('grundriss')));
	if (davor.etagen && !danach.etagen && Object.keys(danach).length === 0) dazu(weg, 'Grundriss', [VON_SELBST]);
	else {
		/** Jeder Raum danach mit dem, was an ihm steht, egal auf welcher Etage. In Zeilen ist das nichts. */
		const dort = new Map(Object.values(objekt(danach.etagen)).flatMap((e) => raeume_auf(e).map((id) => [id, objekt(objekt(objekt(e).raeume)[id])] as const)));
		const oder_zahl = (l: string[]) => (l.length > NAMEN ? [zahl(l.length, 'Raum', 'Räume')] : l);
		for (const x of wechsel(eintraege(davor.etagen), eintraege(danach.etagen), wort)) {
			const titel = `Grundriss ${etage(x.id)}`;
			const { raeume: a, zeilen: b, ...vorher } = x.alt ?? {};
			const jetzt = { ...x.neu };
			// Gelten für das Haus andere Spalten, stehen ihre jetzt bei ihr selbst, damit sie bleibt, wie sie war.
			if (!vorher.spalten && wort(davor.spalten) !== wort(danach.spalten) && wort(jetzt.spalten) === wort(davor.spalten ?? SPALTEN)) delete jetzt.spalten;
			const v = vergleich({ ...vorher, ...('raeume' in jetzt ? { raeume: a } : { zeilen: b }) }, jetzt, WORTE.etage, wort);
			dazu(anders, titel, x.neu ? v.anders : []);
			const ohne_platz = [...new Set(raeume_auf(x.alt))].filter((id) => !dort.has(id)).map(raum);
			const am_raum = Object.entries(AM_RAUM).flatMap(([k, was]) => {
				const l = Object.entries(objekt(a)).filter(([id, r]) => objekt(r)[k] !== undefined && dort.has(id) && dort.get(id)![k] === undefined);
				return l.length ? [`${was} (${und(oder_zahl(l.map(([id]) => raum(id))))})`] : [];
			});
			dazu(weg, titel, x.neu ? [...oder_zahl(ohne_platz), ...v.weg, ...am_raum] : [VON_SELBST]);
		}
		const ohne_etagen = ({ etagen: _, arten: __, himmel, ...rest }: Felder) => ({ ...rest, ...objekt(himmel) });
		const [haus, arten] = [vergleich(ohne_etagen(davor), ohne_etagen(danach), WORTE.grundriss, wort), wechsel(eintraege(davor.arten), eintraege(danach.arten))];
		const zimmer = (l: typeof arten) => (l.length ? [`Zimmerart von ${aufgezaehlt(l.map((x) => raum(x.id)))}`] : []);
		dazu(anders, 'Grundriss', [...haus.anders, ...zimmer(arten.filter((x) => x.neu))]);
		dazu(weg, 'Grundriss', [...haus.weg, ...zimmer(arten.filter((x) => !x.neu))]);
	}
	const regner = (w: unknown) => new Map<string, Felder>(Array.isArray(w) ? w.map((r) => [String(objekt(r).id), objekt(r)]) : []);
	tabelle(regner(e.get('regner')), regner(f.get('regner')), WORTE.regner, (id) => id, (id) => 'Regner ' + id, (n) => zahl(n, 'Regner', 'Regner'), undefined, wort);
	const lampen = eintraege(e.get('leuchten'));
	if (lampen.size > 1 && !f.has('leuchten')) dazu(weg, 'Leuchten im Grundriss', [`alle ${lampen.size}`]);
	else tabelle(lampen, eintraege(f.get('leuchten')), WORTE.leuchte, geraet, (n) => `Leuchte ${n}`, (n) => zahl(n, 'Leuchte', 'Leuchten'), undefined, wort);
	tabelle(eintraege(e.get('licht')), eintraege(f.get('licht')), WORTE.licht, raum, (n) => `Licht, ${n}`, () => 'Licht nach Ecken', undefined, wort);

	const uebrige: string[] = [];
	for (const x of wechsel(e, f, wort)) {
		if (x.id === 'grundriss' || x.id === 'leuchten' || x.id === 'regner' || x.id === 'licht') continue;
		const name = (WORTE.einstellung as Record<string, string>)[x.id] ?? x.id;
		if (x.neu !== undefined) uebrige.push(name);
		if (x.id === 'nur_zeigen' && [x.alt ?? []].flat().length) dazu(weg, name, [x.alt].flat().filter((g) => ist_gruppe(g) && ![x.neu ?? []].flat().includes(g)).map((g) => GRUPPEN[g as keyof typeof GRUPPEN].name));
		else if (x.neu === undefined) dazu(weg, name, [ALLES]);
		else dazu(weg, name, vergleich(objekt(x.alt), objekt(x.neu), WORTE.darin, wort).weg);
	}
	dazu(anders, zahl(uebrige.length, 'Einstellung', 'Einstellungen'), uebrige);
	return { anders, weg };
}
