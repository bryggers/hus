/**
 * Das Haus, wie Server und Browser es sich teilen: Räume, Geräte und ihr
 * Zustand in der Sprache von Hus, nicht in der von Home Assistant. Rein,
 * ohne Abhängigkeiten nach außen.
 */
import type { LaufStand, Pruefung } from './ablauf';
import type { Apps } from './apps';
import type { Grundriss } from './grundriss';
import type { Zimmerart } from './moebel';
import type { Musik } from './musik';
import type { Punkt } from './flaechen';
import type { Leuchte } from './leuchten';
import type { Regner } from './regner';
import type { Rasen, Rasenaenderung, Taetigkeit } from './maeher';
import type { Melderart } from './melder';
import type { Lichtplan } from './raumlicht';
import { tuer_unklar, tuer_von, tuername } from './riegel';
import type { Gruppe } from './rollen';
import type { Saugt } from './sauger';
import type { Himmelsblick } from './sonne';
import type { Symbolname } from './symbole';

export type Art = 'licht' | 'rollladen' | 'markise' | 'tor' | 'schloss' | 'oeffnung' | 'klima' | 'schalter' | 'szene' | 'person' | 'maschine' | 'kalender' | 'tv' | 'kamera' | 'maeher' | 'sauger' | 'melder' | 'ventil' | 'homepod';

export type Stellung = 'zu' | 'gekippt' | 'offen';

/**
 * Was alle Kontakte einer Tür zusammen sagen. Einer genügt für „offen“, und meldet sich einer nicht, steht sein Name in
 * `fehlt`: Dann weiß niemand, ob sie ganz zu ist. `stand`: `null`, wenn sich gar keiner meldet.
 */
export type Kontakt = { /** Wenn der Kontakt zusätzlich als Griff zu sehen ist. */ griff?: string; ueberfaellig?: number; name: string; stand: Stellung | null; seit: number; fehlt?: string; /** Eine Innentür. */ innen?: true };

/** Wann ein Fernseher am iPhone ganz oben auf „Jetzt“ steht: immer, wenn man zu Hause ist, oder nur zwischen diesen vollen Stunden und nur, solange in seinem Raum Licht brennt (lib/jetzt.ts › fernseher_oben). */
export type Oben = true | { von?: number; bis?: number; licht?: true };

/** Was eine Maschine in Worten sagt, und seit wann, Sekunden. */
export type Angabe = { text: string; seit: number };

/**
 * Ein Gerät mit seinem Zustand. Ein Typ für alle Arten, damit Änderungen
 * einfach als ganzes Gerät über die Leitung gehen; welche Felder eine Art
 * trägt, steht daneben.
 */
export type Geraet = {
	/** entity_id in Home Assistant. */
	id: string;
	art: Art;
	/** Im Raum: „Esstisch“. */
	name: string;
	/** In einem Satz: „Fenster Ida“, „Garagentür“. */
	lang: string;
	raum: string | null;
	symbol: string;
	rang: number;
	/** Meldet sich gerade nicht (`unavailable`). */
	weg: boolean;
	/** tor, oeffnung, als Gruppe: wer darin sich nicht meldet, während die anderen „zu“ sagen. Dann weiß niemand, ob sie zu ist. */
	fehlt?: string[];
	/** Tür oder Fenster: letzte Meldung in Sekunden, nur wenn sie zu alt ist. */
	ueberfaellig?: number;
	/** Seit wann der Zustand gilt, Sekunden. */
	seit: number;

	/** licht, schalter, maschine, tv, kamera, maeher, sauger, klima. ventil: offen. homepod: spielt. melder: Er schlägt gerade an. */
	an?: boolean;
	/** licht: Prozent, null = nicht dimmbar oder aus */
	hell?: number | null;
	dimmbar?: boolean;
	/** licht: Sie kann Farbe. */
	farbig?: true;
	/** licht: Sie kann warm und kalt, von bis in Kelvin. */
	weiss?: [warm: number, kalt: number];
	/** licht: was davon gerade gilt, der Weißton in Kelvin oder die Farbe in Grad und Prozent. Ist sie aus, fehlt beides. */
	kelvin?: number;
	farbe?: [ton: number, satt: number];
	/** Was vor dem Fenster hängt. Ohne Angabe ist es ein Rollladen. */
	behang?: 'vorhang' | 'jalousie' | 'plissee' | 'rollo';
	/** rollladen: Prozent offen, `null`, wenn er es nicht sagt. markise: Prozent ausgefahren */
	pos?: number | null;
	/** rollladen, markise: Er kennt nur ganz auf und ganz zu. */
	ohne_stellung?: true;
	/** rollladen, markise, tor: Unterwegs anhalten kann der Antrieb nicht. */
	ohne_stopp?: true;
	/** klima, tv, sauger: Einschalten (losfahren), ausschalten oder zur Station schicken lässt es sich in Home Assistant nicht. */
	ohne_an?: true;
	ohne_aus?: true;
	ohne_heim?: true;
	/** rollladen, als Jalousie oder Raffstore: wie die Lamellen stehen, 100 offen, 0 zu, `null`, wenn er es nicht sagt. Fehlt es, hat er keine. */
	neigung?: number | null;
	/** Dieselben: wie er sie stellen kann, auf jedes Prozent oder nur ganz auf und ganz zu. */
	neigbar?: 'genau' | 'ganz';
	/** Dieselben, auch markise: Hoch und herunter fährt nichts, `pos` ist immer 0. „Auf“ und „Zu“ meinen dann die Lamellen. */
	nur_lamellen?: true;
	/** rollladen, markise, tor, schloss, ventil */
	faehrt?: 'auf' | 'zu' | null;
	/**
	 * Dieselben: Home Assistant nimmt den Stand nur an, weil das Gerät sich nicht zurückmeldet. Hier steht, was es annimmt, und das ist, was
	 * Home Assistant zuletzt schickte. Zu ist es deshalb nie, `stand` und `zu` sind dann `null`.
	 */
	vermutet?: 'zu' | 'offen' | 'unbekannt';
	/** Der Kontakt kennt die Stellung, der Antrieb selbst meldet sie nicht. */
	impuls?: true;
	antrieb_weg?: true;
	/** Dieselben, je Antrieb dahinter: die Nummer seiner letzten Fahrt, solange er noch fährt, um ein halb kleiner (server/fahrten.ts). In einer Gruppe steht mit 0, wer noch nie fuhr. */
	fahrten?: Record<string, number>;
	/** rollladen: wohin er fahren soll. Nur im Browser, bis er dort ist (lib/vorab.ts). */
	ziel?: number;
	/** Eben geschaltet, Home Assistant hat es noch nicht bestätigt. Nur im Browser. */
	vorab?: true;
	/** tor: Jemand hat hier „Stopp“ getippt, und ob es schon steht, weiß noch niemand. Nur im Browser. */
	haelt?: true;
	/** tor, markise ohne Rückmeldung: Eben losgeschickt, und vielleicht fährt es immer noch. „Stopp“ steht dann neben den anderen beiden. Nur im Browser. */
	faehrt_wohl?: true;
	/** oeffnung, tor */
	stand?: Stellung | null;
	/** oeffnung. Hat ein Tor eine Form, ist es ein Fenster oder eine Tür mit Antrieb. */
	form?: 'fenster' | 'terrasse' | 'tuer';
	/** Innentür: zählt nicht zu „Alles zu“. */
	innen?: boolean;
	/** oeffnung: fällt nur auf, wenn alle weg sind, etwa die Tür zum Garten. person: steht nur da, wenn sie unterwegs ist. */
	nur_weg?: true;
	/** rollladen, schloss, tor: die Öffnung davor oder der Kontakt daran */
	tuer?: string;
	kontakt?: Kontakt;
	/** schloss: abgeschlossen */
	zu?: boolean | null;
	/** schloss: Es kann auch die Falle ziehen, dann geht die Tür von außen auf. `gezogen`: Das ist sie gerade. */
	falle?: true;
	gezogen?: true;
	/** schloss: Es verlangt einen Code, und in Home Assistant steht keiner. */
	code_fehlt?: true;
	/** klima */
	ist?: number | null;
	soll?: number | null;
	min?: number;
	max?: number;
	schritt?: number;
	/** klima: statt eines Ziels zwei Grenzen, dazwischen lässt sie es. */
	spanne?: [von: number, bis: number];
	/** klima: Dann ist es eine Klimaanlage und keine Heizung. */
	kann_kuehlen?: true;
	/** klima: Dort zählen ganze Grad. */
	fahrenheit?: true;
	/** klima: heizt gerade */
	heizt?: boolean;
	/** klima: seit wann, wenn ein Sensor es weiß, und mit wie viel Watt, wenn es einer misst (`angaben.heizt`) */
	heizt_seit?: number;
	heizt_watt?: number;
	/** maschine: steht nur im Raum, nicht auf „Jetzt“ */
	leise?: boolean;
	/** kamera: der Schalter, mit dem sie an- und ausgeht. Ohne ihn ist sie immer an. */
	schalter?: string;
	/** schalter */
	zweck?: 'kameras' | 'gaeste' | 'abwesend';
	/** person: Ort. kalender: was als Nächstes kommt. tv, homepod: was läuft, sonst die Quelle. maeher: was mit ihm ist, „findet nicht heim“. klima: was sie gerade tut oder worauf sie steht. maschine: was sie meldet, wenn Hus das Wort nicht kennt. */
	text?: string;
	/** person: zu Hause */
	da?: boolean;
	/** kalender: Tag des nächsten Termins, JJJJ-MM-TT */
	tag?: string | null;
	/** kalender: Ist der heute, der nächste Tag, an dem etwas ist. */
	danach?: { tag: string; text: string };
	/** tv: spielt gerade. schalter: arbeitet gerade, etwa eine Pumpe, die Wasser fördert; an ist sie auch, wenn sie nur bereitsteht. */
	laeuft?: boolean;
	/** Läuft sie dann immer noch, stimmt vermutlich etwas nicht, Sekunden (`angaben.dauerlauf`). */
	dauerlauf?: number;
	/** schalter: hat sich selbst abgeschaltet und wartet, dass jemand nachsieht. schloss: klemmt. maeher, sauger: braucht jemanden */
	stoerung?: true;
	/** schalter: Leistung, Watt */
	watt?: number;
	/** maschine, eine USV: Ladung in Prozent, so viele Minuten reicht sie noch, und wann ausgeht, was an ihr hängt, Sekunden. Ladung auch maeher. */
	ladung?: number;
	rest?: number;
	aus_um?: number;
	/** spuelmaschine, waschmaschine, trockner: wann sie fertig ist, Sekunden, geschätzt aus ihrem Strom (lib/durchgang.ts). Fehlt, solange sich Hus nicht sicher ist. schalter: wann das `programm` fertig ist, sagt die Maschine selbst. ventil: wann es wieder zugeht. */
	fertig_um?: number;
	/** ventil: Hus kann sagen, für wie lange es aufgeht, und zu geht es dann von selbst. Ohne das lässt es sich hier nur schließen. */
	dosiert?: true;
	/** ventil: wann es zuletzt lief, Sekunden, und wie viel Wasser dabei floss */
	zuletzt?: number;
	liter?: number;
	/** Letzter abgeschlossener Durchgang für die Wand. Wann er anfing und wann Hus das Ende bestätigt hat, in Sekunden. */
	fertig?: { von: number; erkannt: number };
	/** spuelmaschine: Solange `fertig_um` fehlt, ist sie ungefähr dann fertig, Sekunden (lib/durchgang.ts). */
	fertig_etwa?: number;
	/** schalter: ein Programm, das mehr ist als ihre gewöhnliche Arbeit, als Tätigkeit: Die Kaffeemaschine „entkalkt“. */
	programm?: Angabe;
	/** schalter: der Handgriff, auf den sie dabei wartet, „Wassertank füllen“. Ohne ihn geht es nicht weiter. */
	wartet?: Angabe;
	/** maeher, sauger: was er gerade tut. Meldet sich der Mäher nicht, was er zuletzt tat. */
	macht?: Taetigkeit | Saugt;
	/** melder: was er meldet. `weitergesagt`: nur, dass irgendein anderer im Haus anschlägt. */
	melder?: Melderart;
	weitergesagt?: true;
	/** maeher: Beginn dieser Runde, Sekunden, und wie viel Prozent davon geschafft sind */
	beginn?: number;
	anteil?: number;
	/** maeher: wo er auf seiner Karte steht, in Zentimetern nach rechts und nach oben, und wohin er schaut, in Grad gegen den Uhrzeiger ab rechts. Weiß das niemand, fehlt es. */
	ort?: [x: number, y: number, blick: number | null];
	/** maeher: wo seine Station steht, genauso gezählt */
	station?: [x: number, y: number, blick: number | null];
	/** maeher: auf welcher Karte, wenn er mehrere hat */
	karte?: number;
	/** maeher: Seit wann er sich nicht meldet, Sekunden. Nach ein paar Tagen fehlt es, und mit ihm der Ort: Dann ist er nicht verschwunden, sondern abgestellt. */
	gesehen?: number;
	/** HomePod im Grundriss, in Metern ab der linken oberen Ecke der Etage. */
	platz?: Punkt;
	/** Bis wohin die Schallwellen im Plan reichen, in Metern. */
	radius?: number;
	musik?: Musik;
	/** tv: was sich starten lässt */
	apps?: string[];
	/** tv: Auf dem Bildschirm wartet ein Textfeld. */
	tippt?: boolean;
	/** tv: kein Apple TV. Dafür hat Hus keine Fernbedienung, nur an und aus. */
	ohne_fernbedienung?: true;
	/** tv: wann er ganz oben steht. Ohne steht er nur weiter unten in der Liste. */
	oben?: Oben;
	/** tv: wann dort zuletzt etwas lief, Sekunden. Es fehlt, solange etwas läuft und wenn es niemand weiß. */
	lief?: number;
	/** szene, schalter: nur mit Face ID, weil ein Schloss oder Tor dazugehört oder jemand es so eingestellt hat. */
	freigabe?: boolean;
};

export type Raum = {
	id: string;
	name: string;
	/** Was für ein Zimmer es laut seinem Symbol in Home Assistant ist. Nur, wenn der Name es nicht verrät. */
	wohl?: Zimmerart;
	etage: string;
	rang: number;
	gross: boolean;
	temperatur: number | null;
	feuchte: number | null;
};

export type Etage = { id: string; name: string; art: 'dach' | 'haus' | 'draussen'; rang: number };

/** Leistung in Watt. `netz` negativ heißt einspeisen, `speicher` positiv, dass er abgibt. Ohne Speicher fehlt er. */
export type Leistung = { netz: number | null; sonne: number | null; speicher?: number | null; haus: number | null };

/** `ja`, oder warum Hus gerade nichts weiß. */
export type Leitungsstand = 'ja' | 'aus' | 'getrennt' | 'startet';
/** Warum `getrennt`, obwohl Home Assistant antwortet: Es kennt den Token von Hus nicht (mehr), oder Hus kann nicht lesen, was es schickt. `token_app`: Als App in Home Assistant bekommt Hus ihn bei jedem Start neu. */
export type Woran = 'token' | 'token_app' | 'unlesbar';

export type AblaufKurz = {
	id: string;
	name: string;
	titel: string;
	neben: string | null;
	symbol: string;
	von: number | null;
	bis: number | null;
	/** Was danach stimmen soll. Es kommt mit dem Stand, damit die Nummern unten immer dazu passen. */
	punkte: Pruefung[];
	/** Läuft oder lief gerade: gestartet, Sekunden. */
	seit: number | null;
	stand: 'ruht' | LaufStand;
	/** Punkte, die hängen (Stelle in der Liste). Entschieden wird das nur auf dem Server. */
	haengt: number[];
	/** Punkte, die schon einmal gestimmt haben. */
	geschafft: number[];
	/** Wie der Lauf davor ausging, und bei welchen Punkten es an welchen Geräten lag. `null` nach einem Neustart von Hus. */
	davor: { stand: 'haengt' | 'fertig'; seit: number; haengt: { punkt: number; ids: string[] }[] } | null;
};

export type Haus = {
	anzeige?: import('./anzeige').Wandprofil;
	leitung: Leitungsstand;
	woran?: Woran;
	etagen: Etage[];
	raeume: Raum[];
	geraete: Record<string, Geraet>;
	leistung: Leistung | null;
	ablaeufe: AblaufKurz[];
	/** Der mittlere Knopf unter den Rollläden, Prozent offen. */
	mitte: number;
	/** Sonne laut Vorhersage in Home Assistant, kWh. */
	vorhersage: Vorhersage | null;
	/** Was Hus in diesem Haushalt nur zeigt und nicht schaltet. */
	nur_zeigen: (Gruppe | 'alles')[];
	nur_lesen?: boolean;
	/** Wie das Haus aufgeteilt ist, aus der Einrichtung (lib/grundriss.ts). */
	grundriss: Grundriss | null;
	/** Was im Grundriss leuchtet: jede Lampe, oder jedes ihrer Leuchtmittel, wenn sie einzeln hängen. */
	leuchten: Leuchte[];
	/** Welcher Stand der Leuchten das ist. Mehr heißt neuer. */
	leuchten_stand: number;
	/** Regner im Garten, und was sie beregnen (lib/regner.ts). */
	regner: Regner[];
	/** Welcher Stand das ist. Mehr heißt neuer. */
	regner_stand: number;
	/** Je Raum, was dort zusammen gedimmt wird. Fehlt er, hat jede Lampe ihren Regler (lib/raumlicht.ts). */
	licht: Lichtplan;
	/** Wo die Sonne steht und wie viel davon durchkommt. `null`: Sie ist unten, oder Hus weiß es nicht. */
	himmel: Himmelsblick | null;
	/** Je Mähroboter sein Rasen und wo er heute gemäht hat. Ist beides von gestern, fehlt er. */
	rasen: Record<string, Rasen>;
	/** Wann es zuletzt geklingelt hat, Sekunden. `null`: Die Tür ging danach auf, oder niemand weiß es. */
	geklingelt: number | null;
	/** Der Müll steht schon draußen, sagt Home Assistant. Weiß es niemand, ist das `false`. */
	muell_draussen: boolean;
	/** Fehlt es, etwa an der Wand, gilt, was die gezeigten Personen sagen. */
	anwesend?: Da;
	/** Eine andere Zahl heißt: Hus hat das Haus seitdem umgebaut. Was der Server nur beim Laden sagt, ist dann vielleicht alt. */
	bau?: number;
	/** `null`: Es ist keins eingetragen. */
	auto: Auto | null;
	/** Die Apps auf den Fernsehern, und welche davon in der Fernbedienung stehen (lib/apps.ts). */
	apps: Apps;
	/** Nach welcher Uhr es lebt (lib/zeit.ts). */
	zeitzone?: string;
};

/** Wie voll Tank oder Akku ist, wie viele Kilometer das noch reicht, und wann das Auto es gesagt hat, Sekunden. `null`: weiß niemand. */
export type Auto = { name: string; /** Vor dem Namen. */ symbol?: Symbolname; prozent: number | null; km: number | null; gemeldet: number | null };

/** Tag (JJJJ-MM-TT) → kWh. Ein Tag, den die Vorhersage nicht nennt, fehlt: Kurz nach Mitternacht kennt sie den nächsten oft noch nicht, und das sind keine null Kilowattstunden. */
export type Vorhersage = Record<string, number>;

/** Was über den Live-Kanal kommt, wenn sich etwas ändert. */
export type Aenderung = {
	geraete?: Geraet[];
	raeume?: Pick<Raum, 'id' | 'temperatur' | 'feuchte'>[];
	/** Nur Leuchtmittel, die nicht selbst unter `geraete` stehen. */
	leuchten?: Pick<Leuchte, 'id' | 'an' | 'hell' | 'weg'>[];
	leistung?: Leistung;
	/** Mit ihr immer auch, woran es liegt. Fehlt das, antwortet Home Assistant nicht. */
	leitung?: Leitungsstand;
	woran?: Woran;
	ablaeufe?: AblaufKurz[];
	vorhersage?: Vorhersage | null;
	himmel?: Himmelsblick | null;
	/** `null`: Davon ist nichts mehr zu zeigen. */
	rasen?: Record<string, Rasenaenderung | null>;
	geklingelt?: number | null;
	muell_draussen?: boolean;
	anwesend?: Da;
	auto?: Auto | null;
	apps?: Apps;
};

export const LEER: Haus = { leitung: 'aus', etagen: [], raeume: [], geraete: {}, leistung: null, ablaeufe: [], mitte: 50, vorhersage: null, nur_zeigen: [], grundriss: null, leuchten: [], leuchten_stand: 0, regner: [], regner_stand: 0, licht: {}, himmel: null, rasen: {}, geklingelt: null, muell_draussen: false, auto: null, apps: { bekannt: [], wahl: null, stand: 0 } };
/** Ging es am Server auf eine ältere Fassung zurück, fehlt in deren Haus, was sie noch nicht kannte. Fehlt nichts, bleibt es dasselbe, und die Seite rechnet nicht noch einmal. */
export const ergaenzt = (h: Haus): Haus => (Object.keys(LEER).every((k) => k in h) ? h : { ...LEER, ...h });

const namen = new Intl.Collator('de', { numeric: true });
const nach_rang = (a: { rang: number; name: string }, b: { rang: number; name: string }) => a.rang - b.rang || namen.compare(a.name, b.name);

/** Geräte einer Art, sortiert. */
export function von_art(h: Haus, ...arten: Art[]): Geraet[] {
	return Object.values(h.geraete)
		.filter((g) => arten.includes(g.art))
		.sort(nach_rang);
}

export function im_raum(h: Haus, raum: string, ...arten: Art[]): Geraet[] {
	return Object.values(h.geraete)
		.filter((g) => g.raum === raum && arten.includes(g.art))
		.sort(nach_rang);
}

/** „Licht aus“ nur, wenn sich jede dieser Lampen meldet. Sonst weiß niemand, ob es dunkel ist. */
export const licht_text = (l: Geraet[]): 'Licht an' | 'Licht aus' | null => (l.some((g) => g.an && !g.weg) ? 'Licht an' : l.length && l.every((g) => !g.weg) ? 'Licht aus' : null);

/** Die Fernseher, für die Hus eine Fernbedienung hat. */
export const mit_fernbedienung = (h: Haus): Geraet[] => von_art(h, 'tv').filter((g) => !g.ohne_fernbedienung);
/** Geht in diesem Haus etwas nur mit Passkey auf? Sonst muss niemand einen einrichten. */
export const etwas_zu_oeffnen = (h: Haus): boolean => Object.values(h.geraete).some((g) => g.art === 'tor' || g.art === 'schloss' || !!g.freigabe);

export const lichter_an = (h: Haus, raum?: string): Geraet[] => (raum ? im_raum(h, raum, 'licht') : von_art(h, 'licht')).filter((g) => g.an && !g.weg);

/** Ein Tor, durch das man geht oder fährt. Ein Fenster oder eine Tür mit Antrieb hat eine Form. */
export const ist_tor = (g: Pick<Geraet, 'art' | 'form'>) => g.art === 'tor' && !g.form;
/** Hier fährt oder geht man hinein, durchs Tor oder durch eine Tür mit Antrieb. Durchs Dachfenster nicht. */
export const ist_einfahrt = (g: Pick<Geraet, 'art' | 'form'>) => g.art === 'tor' && g.form !== 'fenster';
/** Das Symbol für ein Tor, eine Tür oder ein Fenster, so wie es dasteht. Weiß von einem Antrieb niemand, ob er zu ist, sieht er nicht geschlossen aus. */
export const oeffnung_symbol = (g: Pick<Geraet, 'art' | 'form' | 'stand'>) => (ist_tor(g) ? (g.stand === 'zu' ? 'tor-zu' : 'tor-offen') : `${g.form ?? 'fenster'}-${g.stand ?? (g.art === 'tor' ? 'offen' : 'zu')}`);

/** Unter dieser Kennung steht die Tür, die nur ihr Schloss kennt. */
export const tuer_kennung = (schloss: Pick<Geraet, 'id'>) => `tuer:${schloss.id.slice(schloss.id.indexOf('.') + 1)}`;
/** Die Tür an einem Schloss, wenn sie sonst nirgends steht: Ihr Kontakt ist ausgeblendet, oder sie hat keinen, und das Schloss hat gerade die Falle gezogen. */
export function tuer_am_schloss(h: Pick<Haus, 'geraete'>, s: Geraet): Geraet | undefined {
	if (h.geraete[s.tuer ?? '']) return undefined;
	const tuer = tuer_von(h, s);
	const eigen = { id: tuer_kennung(s), form: 'tuer' as const };
	if (tuer) return { ...tuer, ...eigen, ...(tuer_unklar(s) ? { weg: true, stand: null } : {}), ...(s.kontakt!.innen ? { innen: true } : {}) };
	return s.gezogen && !s.weg ? { ...eigen, art: 'oeffnung', name: tuername(s.name), lang: tuername(s.lang), raum: s.raum, symbol: '', rang: s.rang, weg: false, stand: 'offen', seit: s.seit } : undefined;
}
/** Tore, Türen und Fenster der Außenhaut. Ist es keins, sagt Hus auch nicht, ob alles zu ist. */
export function nach_aussen(h: Haus): Geraet[] {
	const am_tor = new Set(von_art(h, 'tor').map((g) => g.tuer));
	return [...von_art(h, 'tor', 'oeffnung'), ...von_art(h, 'schloss').flatMap((s) => tuer_am_schloss(h, s) ?? [])].filter((g) => !g.innen && !am_tor.has(g.id));
}
/** Was davon nicht zu ist. */
export const offene = (h: Haus): Geraet[] =>
	nach_aussen(h)
		.filter((g) => !g.weg && g.stand && g.stand !== 'zu')
		.sort((a, b) => Number(ist_einfahrt(b)) - Number(ist_einfahrt(a)) || Number(b.stand === 'offen') - Number(a.stand === 'offen') || nach_rang(a, b));
/** Gerade ist nichts von ihm bekannt. Auch ein Tor, zu dem Home Assistant „unknown“ sagt: Bedienen lässt es sich, aber nach einem Neustart ist es oft nur kurz so, und danach ist es zu wie davor. */
export const sagt_nichts = (g: Geraet) => g.weg || g.vermutet === 'unbekannt';
/** Von diesen Antrieben weiß niemand, ob sie zu sind: Home Assistant nimmt es nur an. */
export const ungewisse = (h: Haus): Geraet[] => nach_aussen(h).filter((g) => !g.weg && !g.stand);

/** Ist jemand zu Hause? `wohl_niemand`: Von einer Person weiß niemand, wo sie ist, und alle anderen sind weg. `null`: Das weiß Hus von keiner. */
export type Da = 'jemand' | 'niemand' | 'wohl_niemand' | null;
/** `personen`: auch die ohne Ortung, die Hus nicht zeigt. `zone.home` zählt außerdem, wen jemand ausgeblendet hat, etwa einen Gast. */
export function anwesenheit(personen: Pick<Geraet, 'da' | 'weg'>[], zone: string | undefined): Da {
	if (Number(zone) > 0 || personen.some((p) => p.da && !p.weg)) return 'jemand';
	if (personen.every((p) => p.weg)) return null;
	return personen.some((p) => p.weg) ? 'wohl_niemand' : 'niemand';
}
/** Jemand ist zu Hause, und Home Assistant weiß es. */
export const jemand_da = (h: Haus) => h.anwesend === 'jemand' || von_art(h, 'person').some((p) => p.da && !p.weg);
/** Steht sie offen, ist das gerade in Ordnung: Es ist jemand da. */
export const darf_offen = (h: Haus, g: Geraet) => !!g.nur_weg && jemand_da(h);
/** Was offen steht und auffallen soll. Ob wirklich alles zu ist, sagt nur `offene`. */
export const auffaellig = (h: Haus): Geraet[] => offene(h).filter((g) => !darf_offen(h, g));

/** Änderungen aus dem Live-Kanal einarbeiten, ohne das alte Haus anzufassen. */
export function einarbeiten(h: Haus, a: Aenderung): Haus {
	const neu = { ...h };
	if (a.geraete?.length) {
		neu.geraete = { ...h.geraete };
		for (const g of a.geraete) if (neu.geraete[g.id]) neu.geraete[g.id] = g;
	}
	if (a.raeume?.length) {
		const m = new Map(a.raeume.map((r) => [r.id, r]));
		neu.raeume = h.raeume.map((r) => (m.has(r.id) ? { ...r, ...m.get(r.id) } : r));
	}
	if (a.leuchten?.length) {
		const m = new Map(a.leuchten.map((l) => [l.id, l]));
		neu.leuchten = h.leuchten.map((l) => (m.has(l.id) ? { ...l, ...m.get(l.id) } : l));
	}
	if (a.leistung) neu.leistung = a.leistung;
	if (a.leitung) Object.assign(neu, { leitung: a.leitung, woran: a.woran });
	if (a.ablaeufe) neu.ablaeufe = a.ablaeufe;
	if (a.vorhersage !== undefined) neu.vorhersage = a.vorhersage;
	if (a.himmel !== undefined) neu.himmel = a.himmel;
	if (a.geklingelt !== undefined) neu.geklingelt = a.geklingelt;
	if (a.muell_draussen !== undefined) neu.muell_draussen = a.muell_draussen;
	if (a.anwesend !== undefined) neu.anwesend = a.anwesend;
	if (a.auto !== undefined) neu.auto = a.auto;
	if (a.apps) neu.apps = a.apps;
	if (a.rasen) {
		neu.rasen = { ...h.rasen };
		for (const [id, x] of Object.entries(a.rasen)) {
			const da = x && (x.rasen ?? h.rasen[id]);
			if (da) neu.rasen[id] = { ...da, bahnen: [...(h.rasen[id]?.bahnen ?? []).slice(0, x.ab), ...x.bahnen] };
			else delete neu.rasen[id];
		}
	}
	return neu;
}

/** Wie hell ein Raum im Grundriss leuchtet: 0 dunkel bis 3. Zählt die mittlere Helligkeit der Lampen, die an sind, und wie viele es sind. */
export function leuchten(lampen: Geraet[]): 0 | 1 | 2 | 3 {
	const an = lampen.filter((g) => g.an && !g.weg);
	if (!an.length) return 0;
	const mittel = an.reduce((s, g) => s + (g.hell ?? 100), 0) / an.length;
	const kraft = mittel * Math.min(1, 0.55 + an.length * 0.15);
	return kraft < 32 ? 1 : kraft < 60 ? 2 : 3;
}
