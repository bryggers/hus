/**
 * Was die Einstellungen gemeinsam haben: wie Arten heißen und in welcher Reihenfolge sie
 * stehen, wohin „Zurück“ führt, und die Suche über alles. Rein, ohne Zustand.
 */
import type { LayoutData } from '../routes/einstellungen/$types';
import { BEHAENGE, bezeichnung, behang_von, ist_behang } from './behang';
import { etagen_folge } from './etagen';
import { hat_symbolwahl } from './geraetesymbole';
import { ist_tor, type Art, type Haus, type Raum } from './haus';
import { MELDER } from './melder';
import { zuordnen } from './personen';
import type { Rolle } from './rollen';

export type EinstellungenDaten = LayoutData;
export type Eintrag = LayoutData['geraete'][number];

/** „?“ ist noch offen, die leere Wahl heißt ausdrücklich „keine Tür“. */
export const tuer_wert = (g: Eintrag) => (g.art === 'rollladen' && g.tuer === null ? '?' : g.tuer || '');

export const als_tuer = (k: Pick<Eintrag, 'sichtbar' | 'verborgen' | 'abgelehnt' | 'ohne_klasse' | 'art'>) =>
	k.art === 'oeffnung' && (k.sichtbar || (!k.verborgen && !k.abgelehnt && k.ohne_klasse !== true));

/** Ein Gerät dieser Art, und die Überschrift über mehreren. */
export const ARTEN: Record<Art, { eins: string; viele: string; symbol: string }> = {
	rollladen: { eins: BEHAENGE.rollladen.eins, viele: BEHAENGE.rollladen.viele, symbol: 'rollladen-halb' },
	markise: { eins: 'Markise', viele: 'Markisen', symbol: 'markise' },
	licht: { eins: 'Licht', viele: 'Licht', symbol: 'licht' },
	szene: { eins: 'Szene', viele: 'Szenen', symbol: 'funkeln' },
	homepod: { eins: 'HomePod', viele: 'HomePods', symbol: 'homepod' },
	tv: { eins: 'Fernseher', viele: 'Fernseher', symbol: 'fernseher' },
	klima: { eins: 'Heizung', viele: 'Heizung', symbol: 'heizung' },
	tor: { eins: 'Tor', viele: 'Tor und Schloss', symbol: 'tor-zu' },
	schloss: { eins: 'Schloss', viele: 'Tor und Schloss', symbol: 'schloss' },
	oeffnung: { eins: 'Fenster oder Tür', viele: 'Fenster und Türen', symbol: 'fenster-zu' },
	kamera: { eins: 'Kamera', viele: 'Kameras', symbol: 'kamera' },
	maschine: { eins: 'Gerät', viele: 'Geräte', symbol: 'waschmaschine' },
	maeher: { eins: 'Mähroboter', viele: 'Mähroboter', symbol: 'maeher' },
	sauger: { eins: 'Saugroboter', viele: 'Saugroboter', symbol: 'sauger' },
	schalter: { eins: 'Schalter', viele: 'Schalter', symbol: 'schalter' },
	melder: { eins: 'Melder', viele: 'Melder', symbol: 'warnung' },
	ventil: { eins: 'Ventil', viele: 'Beregnung', symbol: 'pumpe' },
	kalender: { eins: 'Kalender', viele: 'Kalender', symbol: 'kalender' },
	person: { eins: 'Person', viele: 'Personen', symbol: 'person' }
};
/** Was es ist, und unter welcher Überschrift es steht. Ein Fenster mit Antrieb gehört zu den Fenstern. Kontakte, bei denen nichts nach Tür oder Fenster klingt, bleiben unter sich, bis jemand sie zeigt. */
export function eintrag_art(g: Pick<Eintrag, 'art' | 'form' | 'behang' | 'kuehlt' | 'ohne_klasse' | 'sichtbar' | 'melder'>) {
	if (g.behang) return { ...ARTEN.rollladen, ...bezeichnung(g) };
	if (g.melder) return { ...ARTEN.melder, eins: MELDER[g.melder].eins, symbol: MELDER[g.melder].symbol };
	if (g.ohne_klasse === true && !g.sichtbar) return ANDERE;
	if (g.art === 'tor' && !ist_tor(g)) return ARTEN.oeffnung;
	return g.kuehlt ? KLIMA : ARTEN[g.art];
}
export const TORKONTAKT = 'Wähle den Kontakt, der nur bei ganz geschlossenem Tor „zu“ meldet. So erkennt Hus auch Fahrten mit dem Handsender.';
export const antrieb_wert = (g: Eintrag) => g.eigener_behang ? 'behang:' + g.eigener_behang : g.antrieb!.ist;
export const antriebsart = (wahl: string) => wahl.startsWith('behang:') ? 'rollladen' : wahl;
export function gewaehlter_behang(g: Eintrag, wahl: string) {
	const art = wahl.split(':')[1];
	return ist_behang(art) ? art : behang_von(g.antrieb?.klasse, g.ha_name) ?? 'rollladen';
}
/** Eine Korrektur des Behangs legt die Art des Antriebs nicht fest. Ein später erkanntes Tor bleibt geschützt. */
export function antrieb_felder(g: Eintrag, wahl: string): Record<string, string> {
	const ist = antriebsart(wahl);
	const behang = wahl.split(':')[1];
	return {
		...(ist !== g.antrieb!.ist ? { ist } : {}),
		...(ist === 'rollladen' && wahl !== antrieb_wert(g) ? { behang: ist_behang(behang) ? behang : '' } : {})
	};
}
/** Was sich für einen Antrieb wählen lässt. Führt ihn Home Assistant selbst als Tor oder steckt er in einem, wird er hier nicht zum Rollladen. */
export function antrieb_wahl(g: Pick<Eintrag, 'antrieb' | 'ha_name'>) {
	const a = g.antrieb;
	const art = bezeichnung({ behang: behang_von(a?.klasse, g.ha_name) });
	const liste = [['rollladen', art.eins], ['tor', 'Tor'], ['fenster', 'Fenster'], ['markise', 'Markise']] as const;
	return a?.weil === 'gruppe' || a?.weil === 'schalter' || (a?.erkannt.weil === 'klasse' && a.erkannt.ist === 'tor') ? liste.filter(([ist]) => ist === 'tor' || ist === 'fenster') : liste;
}
/** So heißen die Klassen dort. */
const HEISST_DORT: Record<string, string> = { shutter: 'Rollladen', blind: 'Jalousie', curtain: 'Vorhang', shade: 'Rollo oder Plissee', window: 'Fenster', damper: 'Klappe' };
/** Unter „Das ist“: woran Hus es sieht, solange niemand etwas anderes wählt, und was daraus folgt. */
export function antrieb_text(a: NonNullable<Eintrag['antrieb']>, ist: string, passkey_wort: string): string {
	const dort = a.klasse && `In Home Assistant heißt er ${HEISST_DORT[a.klasse] ?? a.klasse}`;
	const unklar = !dort ? 'In Home Assistant steht nicht, was er ist.' : a.relais ? `${dort}, aber an diesem Relais heißt alles so.` : `${dort}, sein Name klingt aber nach einem Eingang.`;
	const weil: Record<NonNullable<typeof a.weil>, string> = {
		gesagt: 'So ist es hier eingestellt.',
		gruppe: 'Er gehört in Home Assistant zu einer Gruppe, die ein Tor ist.',
		schalter: `Der Schalter dahinter geht nur mit ${passkey_wort}.`,
		klasse: a.ist === 'tor' ? 'So führt ihn Home Assistant. Stimmt es nicht, ändere dort „Anzeigen als“.' : '',
		name: 'Das sieht Hus am Namen.',
		garage: `${unklar} Weil er in der Garage hängt, hält Hus ihn für ein Tor.`,
		frueher: 'Früher war das zu erkennen, inzwischen nicht mehr. Dabei bleibt es, bis du hier etwas anderes wählst.'
	};
	const folgt: Record<string, string> = {
		tor: `Ein Tor öffnet nur mit ${passkey_wort} und zählt mit, wenn Hus sagt, ob alles zu ist.`,
		fenster: `Ein Fenster mit Antrieb öffnet nur mit ${passkey_wort}, zählt mit, wenn Hus sagt, ob alles zu ist, und fährt nie mit den Rollläden.`,
		markise: 'Eine Markise fährt nur einzeln, nie mit den Rollläden.'
	};
	return [ist !== a.ist ? '' : a.weil ? weil[a.weil] : `${unklar} Hängt ein Tor daran, wähl es hier aus.`, folgt[ist]].filter(Boolean).join(' ');
}
/** Was Hus nur vermutet und wobei etwas auf dem Spiel steht, lässt sich mit einem Tipp bestätigen: „Stimmt, das ist ein Tor“. Ein Rollladen nicht: Heißt er morgen „Garagentor“, soll das noch gelten. */
export const antrieb_stimmt = (a: NonNullable<Eintrag['antrieb']>): string | undefined => (a.weil === 'name' || a.weil === 'garage' || a.weil === 'frueher' ? { tor: 'ein Tor', fenster: 'ein Fenster', markise: 'eine Markise', rollladen: undefined }[a.ist] : undefined);
/** Muss niemand mehr hinsehen? Home Assistant sagt es selbst, hier hat es jemand eingestellt, oder er heißt Rollladen. Nennt ihn nur sein Relais so, kann ein Tor daran hängen. */
export const antrieb_klar = ({ ist, weil }: Pick<NonNullable<Eintrag['antrieb']>, 'ist' | 'weil'>) => weil === 'klasse' || weil === 'gesagt' || weil === 'gruppe' || weil === 'schalter' || (ist === 'rollladen' && weil === 'name');
/** Dieselbe Reihenfolge wie auf der Seite des Raums, damit man dort findet, was man hier sah. */
const FOLGE = Object.keys(ARTEN) as Art[];
type Zeile = { name: string; art?: Art };
export const automatisch_sortiert = (a: Zeile, b: Zeile) => (a.art && b.art ? FOLGE.indexOf(a.art) - FOLGE.indexOf(b.art) : 0) || a.name.localeCompare(b.name, 'de', { numeric: true });

const ANDERE = { eins: 'Kontakt', viele: 'Andere Kontakte', symbol: 'schalter' };
/** Kann eins davon auch kühlen, steht es über allen. */
const KLIMA = { ...ARTEN.klima, eins: 'Klima', viele: 'Klima' };
const UEBERSCHRIFTEN = [...new Set([...FOLGE.flatMap((art) => (art === 'rollladen' ? Object.values(BEHAENGE).map((w) => w.viele) : art === 'klima' ? [ARTEN.klima.viele, KLIMA.viele] : [ARTEN[art].viele])), ANDERE.viele])];
/** Nach Art gruppiert. Personen stehen unter „Personen“, nicht unter den Geräten. */
export function nach_art<T extends Pick<Eintrag, 'art' | 'name' | 'form' | 'behang' | 'kuehlt' | 'ohne_klasse' | 'sichtbar' | 'melder' | 'rang'>>(l: T[]) {
	const alle = l.filter((g) => g.art !== 'person').sort((a, b) => (a.rang ?? 100) - (b.rang ?? 100) || automatisch_sortiert(a, b));
	const ueber = (g: T) => (g.art === 'klima' && alle.some((x) => x.kuehlt) ? KLIMA : eintrag_art(g)).viele;
	return UEBERSCHRIFTEN.map((name) => ({ name, l: alle.filter((g) => ueber(g) === name) })).filter((a) => a.l.length);
}

/** Die Räume, die Hus zeigt, nach Etage und in derselben Reihenfolge wie unter „Räume“. */
export function nach_etage(h: Haus): { id: string; name: string; raeume: Raum[] }[] {
	return [...h.etagen]
		.sort(etagen_folge)
		.map((e) => ({ ...e, raeume: h.raeume.filter((r) => r.etage === e.id).sort((a, b) => a.rang - b.rang || a.name.localeCompare(b.name, 'de', { numeric: true })) }))
		.filter((e) => e.raeume.length);
}

/** „‹ Wohnen“ für jemanden, der aus dem Raum kommt, sonst zurück zur Übersicht. */
export function zurueck_nach(davor: string | null, h: Haus, sonst = { href: '/einstellungen', text: 'Einstellungen' }): { href: string; text: string } {
	const p = davor?.split(/[?#]/)[0] ?? '';
	const raum = /^(?:\/einstellungen)?\/raeume\/(.+)$/.exec(p)?.[1];
	const name = raum ? h.raeume.find((r) => r.id === decodeURIComponent(raum))?.name : { '/jetzt': 'Jetzt', '/raeume': 'Räume', '/tueren': 'Türen', '/energie': 'Energie', '/einstellungen': 'Einstellungen', '/einstellungen/konto': 'Konto', '/einstellungen/grundriss': 'Grundriss', '/einstellungen/bildschirme': 'Bildschirme', '/einstellungen/maschinen': 'Maschinen' }[p];
	const ablauf = /^\/ablauf\/(.+)$/.exec(p)?.[1];
	const geraet = /^\/geraet\/(.+)$/.exec(p)?.[1];
	return name ? { href: davor!, text: name } : geraet ? { href: davor!, text: h.geraete[decodeURIComponent(geraet)]?.lang ?? 'Zurück' } : ablauf ? { href: davor!, text: h.ablaeufe.find((a) => a.id === ablauf)?.titel ?? 'Ablauf' } : sonst;
}

/* ---------- Personen ---------- */

export type Mensch = {
	/** Das Konto in Hus, ohne eins die Entity in Home Assistant. */
	id: string;
	name: string;
	ich: boolean;
	konto: { id: string; rolle: Rolle; art: string | null; nur_mit_code: boolean; passwort: boolean; passkeys: number; programme: string[] } | null;
	/** Dieselbe Person in Home Assistant (lib/personen.ts). `name`: wie sie auf „Jetzt“ heißt. `nur_weg`: steht dort nur, wenn unterwegs. */
	da: { id: string; name: string; ha_name: string; sichtbar: boolean; nur_weg: boolean } | null;
};

/** Jede Person einmal, auch wenn sie ein Konto hat und in Home Assistant steht. */
export function menschen(d: Pick<EinstellungenDaten, 'geraete' | 'personen'> & { ich: { id: string } }): Mensch[] {
	const in_ha = d.geraete.filter((g) => g.art === 'person');
	const paare = zuordnen(d.personen.filter((p) => p.rolle !== 'anzeige').map((p) => ({ id: p.id, namen: [p.anzeigename] })), in_ha.map((g) => ({ id: g.id, namen: [g.name, g.ha_name] })));
	const dabei = new Set(paare.values());
	const da = (g: Eintrag | undefined) => (g ? { id: g.id, name: g.name, ha_name: g.ha_name, sichtbar: g.sichtbar, nur_weg: !!g.nur_weg } : null);
	return [
		...d.personen.map((p) => ({ id: p.id, name: p.anzeigename, ich: p.id === d.ich.id, konto: p, da: da(in_ha.find((g) => g.id === paare.get(p.id))) })),
		...in_ha.filter((g) => !dabei.has(g.id)).map((g) => ({ id: g.id, name: g.name, ich: false, konto: null, da: da(g) }))
	];
}
/** Ohne Konto und nicht auf „Jetzt“: Dann hat Hus mit dieser Person nichts zu tun. */
export const gehoert_dazu = (m: Mensch) => !!m.konto || !!m.da?.sichtbar;

/* ---------- Suche ---------- */

/** Umlaute und Akzente zählen nicht: „turen“ findet Türen. */
const glatt = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss');

/** Gibt es irgendetwas, das sich melden könnte? */
export const meldet_sich_etwas = (m: Pick<EinstellungenDaten['mitteilungen'], 'maschinen' | 'klingel' | 'person' | 'stoerung' | 'heizung' | 'abwesend'>) => !!(m.maschinen.length || m.klingel || m.person || m.stoerung.length || m.heizung.length || m.abwesend.length);

export type Ziel = { text: string; wo: string; href: string; symbol: string };
/** Steht auf der Seite eines Fernsehers. Ist er aus, führt nur die Suche dorthin. */
const APPS = { text: 'Apps in der Fernbedienung', wo: 'Apple\u00a0TV', symbol: 'fernseher', worte: 'aussuchen auswahl reihenfolge ausblenden streaming mediathek netflix fernseher fernsehen tv kacheln starten' };
/** Was sich einstellen lässt, mit den Wörtern, unter denen man es suchen würde. */
const STELLEN: (Ziel & { worte: string })[] = [
	{ text: 'Grundriss', wo: 'Zimmer verschieben, Größe, Fenster', href: '/einstellungen/grundriss', symbol: 'raeume', worte: 'plan wand wände zimmer raum räume tauschen maße meter breite tiefe etage aufteilung haus' },
	{ text: 'Leuchten im Grundriss', wo: 'versetzen, Leuchtkraft, Reichweite', href: '/einstellungen/leuchten', symbol: 'licht', worte: 'lampe lampen licht platz helligkeit lumen schein plan verschieben' },
	{ text: 'Regner im Grundriss', wo: 'setzen, Reichweite, Zone', href: '/einstellungen/regner', symbol: 'pumpe', worte: 'beregnung bewässerung rasensprenger sprinkler garten ventil radius plan verschieben' },
	{ text: 'Türen durchgehen', wo: 'Türen, Tore und Rollläden zuordnen', href: '/einstellungen/tueren', symbol: 'tuer-zu', worte: 'tür innentür haustür fenster tor garage garagentor antrieb markise schloss kontakt alles zu offen zuordnen aussperrschutz rollladen vorhang jalousie plissee rollo sonnenschutz tür davor' },
	{ text: 'Abläufe', wo: 'anlegen und ändern', href: '/einstellungen/ablaeufe', symbol: 'wiedergabe', worte: 'skript szene bett gute nacht nachsehen knopf' },
	{ text: 'Person einladen', wo: 'Personen', href: '/einstellungen/personen#einladen', symbol: 'personen', worte: 'konto kind gast link zugang neu hinzufügen familie' },
	{ text: 'Zu Hause nicht zeigen', wo: 'Personen', href: '/einstellungen/personen', symbol: 'personen', worte: 'wer ist da anwesend unterwegs jetzt ausblenden' },
	{ text: 'Passkey', wo: 'Konto', href: '/einstellungen/konto', symbol: 'person', worte: 'passkey face id touch id fingerabdruck windows hello schloss tor aufschliessen einrichten geraet' },
	{ text: 'Bildschirme', wo: 'Ansicht, Geräte und Unterwegs', href: '/einstellungen/bildschirme', symbol: 'fernseher', worte: 'wand ipad tablet verbinden koppeln lichtplan nachtmodus wandanzeige anzeige tank tankfüllung akku akkustand reichweite tankstelle benzin diesel kraftstoffpreis müll tonnen abfuhr erinnerung personen bild foto zuschneiden ort ortsnamen aufenthaltsort zone' },
	{ text: 'Klingel und Kamera', wo: 'Taster, Personensensor und Paketablage', href: '/einstellungen/klingel', symbol: 'klingel', worte: 'türklingel haustür klingeln gong türkontakt sensor kamera personenerkennung personen paket pakete ablageort bote einrichten zuordnen' },
	{ text: 'Mitteilungen', wo: 'Konto', href: '/einstellungen/konto', symbol: 'klingel', worte: 'push benachrichtigung melden bescheid fertig spülmaschine waschmaschine trockner nachtruhe ruhe nachts probe handy alarm tür fenster offen niemand da paket bote klingel klingeln kamera person garten pumpe störung not-aus dauerlauf leck heizung heizen läuft thermostat' },
	{ text: 'Maschinen', wo: 'Geräte hinzufügen und Sensoren zuordnen', href: '/einstellungen/maschinen', symbol: 'waschmaschine', worte: 'waschmaschine trockner spülmaschine geschirrspüler steckdose strom fertig melden bescheid wäsche hinzufügen leistung endzeit backofen dampfgarer kaffeemaschine gartenpumpe pumpe dauerlauf not-aus usv notstrom' },
	{ text: 'Passwort', wo: 'Konto', href: '/einstellungen/konto', symbol: 'person', worte: 'kennwort aendern festlegen' },
	{ text: 'Abmelden', wo: 'Konto', href: '/einstellungen/konto', symbol: 'person', worte: 'ausloggen logout konto' },
	{ text: 'Verbindung zu Home Assistant', wo: 'Technik', href: '/einstellungen/technik#verbindung', symbol: 'zahnrad', worte: 'adresse token server url einlesen' },
	{ text: 'Was Hus schalten darf', wo: 'Technik', href: '/einstellungen/technik#darf', symbol: 'zahnrad', worte: 'erlauben sperren tor schloss heizung fernseher musik homepod beregnung kameras nur zeigen' },
	{ text: 'Wetter', wo: 'Technik', href: '/einstellungen/technik#verbindung', symbol: 'zahnrad', worte: 'wetterdienst vorhersage sonne wolken regen' },
	{ text: 'Anmeldung', wo: 'Technik', href: '/einstellungen/technik#anmeldung', symbol: 'zahnrad', worte: 'passwort anbieter sso oidc openid connect login' },
	{ text: 'Schlüssel für Programme', wo: 'Technik', href: '/einstellungen/technik#programme', symbol: 'zahnrad', worte: 'api token integration prometheus zugang' },
	{ text: 'Einrichtung als Datei', wo: 'Technik', href: '/einstellungen/technik#datei', symbol: 'zahnrad', worte: 'sichern laden backup export import json' }
];

/** Warum ein Gerät aus Home Assistant hier fehlt, für eins und für mehrere. */
const WEIL = {
	art: ['Diese Art Gerät zeigt Hus nicht.', 'Solche Geräte zeigt Hus nicht.'],
	aus: ['Dort ist die Entität dazu deaktiviert, deshalb fehlt es hier.', 'Dort sind die Entitäten dazu deaktiviert, deshalb fehlen sie hier.'],
	maschine: ['Trag die Maschine unter „Maschinen“ ein, dann zeigt Hus sie.', 'Trag die Maschinen unter „Maschinen“ ein, dann zeigt Hus sie.'],
	strom: ['Hus zeigt davon nur, was dort im Energie-Dashboard steht.', 'Hus zeigt davon nur, was dort im Energie-Dashboard steht.'],
	genutzt: ['Hus nimmt davon schon, was es braucht.', 'Hus nimmt davon schon, was es braucht.'],
	misst: ['Hus nimmt davon nur Temperatur und Feuchte für seinen Raum.', 'Hus nimmt davon nur Temperatur und Feuchte für ihre Räume.']
} as const;
type Weil = keyof typeof WEIL;
/** Ein Gerät aus Home Assistant, das Hus nicht zeigt (server/ha/ohne_art.ts), mit den Wörtern, unter denen man es suchen würde. Ohne `weil` hat Hus für seine Art nichts. */
export type OhneArt = { name: string; worte: string; raum: string | null; weil?: Exclude<Weil, 'art'> };
/** Was dann statt „Nichts gefunden“ dasteht, je Grund ein Satz. Wovon Hus schon etwas nimmt, steht nur da, wenn es sonst nichts gibt. */
export function ohne_art_text(l: OhneArt[]): string {
	const weil = (g: OhneArt): Weil => g.weil ?? 'art';
	const alle = [...new Set(l.map(weil))];
	const fehlt = alle.filter((w) => w !== 'misst' && w !== 'genutzt');
	return (fehlt.length ? fehlt : alle.slice(0, 1))
		.map((w) => {
			const [erstes, ...mehr] = l.filter((g) => weil(g) === w);
			return `„${erstes.name}“${!mehr.length ? '' : mehr.length === 1 ? ` und „${mehr[0].name}“` : ` und ${mehr.length}\u00a0weitere`} gibt es in Home Assistant. ${WEIL[w][mehr.length ? 1 : 0]}`;
		})
		.join(' ');
}

/** Alles, was zu den Worten passt. Was mit ihnen anfängt, steht oben. Was nicht `zu_sehen` ist, kommt für sich: Home Assistant kennt vieles, das niemand sucht. `fernseher`: der erste, den Hus bedienen darf. `im_plan`: Der Grundriss lässt sich in der App zurechtrücken. `passkey_wort`: So heißt der Passkey auf diesem Gerät, gefunden wird er unter jedem der Wörter. */
export function finden(begriff: string, d: Pick<EinstellungenDaten, 'geraete' | 'bereiche' | 'personen' | 'ablaeufe'> & { ich: { id: string }; ohne_art?: OhneArt[]; lokale_anzeige?: boolean }, zu_sehen: ReadonlySet<string>, { fernseher = null, im_plan = false, passkey_wort = 'Passkey' }: { fernseher?: string | null; im_plan?: boolean; passkey_wort?: string } = {}) {
	const worte = glatt(begriff).split(/\s+/).filter(Boolean);
	if (!worte.length) return null;
	const passt = (...felder: (string | null | undefined)[]) => {
		const alles = glatt(felder.filter(Boolean).join(' '));
		return worte.every((w) => alles.includes(w));
	};
	/** Bei Einstellungen zählt nur der Anfang eines Worts, sonst fände „Ben“ auch „verschieben“. Geräte heißen „Stehlampe“, da zählt auch die Mitte. */
	const am_wortanfang = (s: string) => {
		const da = glatt(s).split(/[^\p{L}\p{N}]+/u);
		return worte.every((w) => da.some((x) => x.startsWith(w)));
	};
	const vorn = (s: string) => Number(!glatt(s).startsWith(worte[0]));
	const raum = new Map(d.bereiche.map((b) => [b.id, b.name]));
	const personen = menschen(d).filter((m) => passt(m.name, m.da?.name, m.da?.ha_name, d.personen.find((p) => p.id === m.id)?.benutzername)).map((m): Ziel => ({ text: m.name, wo: 'Personen', href: `/einstellungen/personen?person=${m.id}`, symbol: 'person' }));
	const ablaeufe = d.ablaeufe.filter((a) => passt(a.name, a.titel)).map((a): Ziel => ({ text: a.name, wo: 'Ablauf', href: `/einstellungen/ablaeufe?ablauf=${a.id}`, symbol: a.symbol }));
	const geraete = d.geraete
		.filter((g) => g.art !== 'person' && passt(g.name, g.ha_name, g.id, raum.get(g.raum ?? ''), eintrag_art(g).eins, g.kuehlt ? ARTEN.klima.eins : '', g.art === 'sauger' ? 'Staubsauger' : '', hat_symbolwahl(g.art) && worte.includes('symbol') ? 'Symbol' : '', g.art === 'oeffnung' && g.form !== 'fenster' && (g.sichtbar || g.ohne_klasse !== true) ? 'Innentür' : '', g.ohne_klasse ? 'Kontakt' : ''))
		.sort((a, b) => vorn(a.name) - vorn(b.name) || a.name.localeCompare(b.name, 'de', { numeric: true }));
	const stellen = [...STELLEN.filter((s) => im_plan || s.href !== '/einstellungen/grundriss').map((s) => (s.text === 'Passkey' ? { ...s, text: passkey_wort } : s)), ...(fernseher ? [{ ...APPS, href: `/fernbedienung/${fernseher}?apps` }] : [])];
	if (worte.some((w) => /^(ecke|regler|lichtgruppe|zusammenfass)/.test(w))) {
		const mit_licht = new Set(d.geraete.filter((g) => g.art === 'licht' && g.sichtbar).map((g) => g.raum));
		for (const b of d.bereiche) if (b.sichtbar && mit_licht.has(b.id)) stellen.push({
			text: 'Licht nach Ecken', wo: b.name, href: `/einstellungen/raeume/${encodeURIComponent(b.id)}#licht`, symbol: 'licht', worte: 'regler lichtgruppe lampen zusammenfassen'
		});
	}
	if (d.lokale_anzeige) stellen.push({ text: 'Bildschirm an der Wand', wo: 'Personen', href: '/einstellungen/personen#einladen', symbol: 'personen', worte: 'anzeige passwort einrichten' });
	return {
		raeume: d.bereiche.filter((b) => passt(b.name, b.ha_name)),
		ziele: [...ablaeufe, ...personen, ...stellen.filter((s) => am_wortanfang(`${s.text} ${s.wo} ${s.worte}`)).sort((a, b) => vorn(a.text) - vorn(b.text))],
		geraete: geraete.filter((g) => zu_sehen.has(g.id)),
		uebrig: geraete.filter((g) => !zu_sehen.has(g.id)),
		ohne_art: (d.ohne_art ?? []).filter((g) => passt(g.name, g.worte, raum.get(g.raum ?? ''))).sort((a, b) => vorn(a.name) - vorn(b.name) || a.name.localeCompare(b.name, 'de', { numeric: true }))
	};
}
