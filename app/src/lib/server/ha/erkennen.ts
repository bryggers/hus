/**
 * Was etwas ist, wenn Home Assistant es nicht sagt oder nicht wissen kann. Einem Antrieb fehlt dort oft die Klasse, und an einem Relais
 * heißt alles Rollladen, auch das Garagentor. Dann zählen sein Name, sein Raum und die Integration, aus der er kommt.
 *
 * Geraten wird auf die vorsichtige Seite: Ein Rollladen, der nach Face ID fragt, ist lästig. Ein Garagentor, das ein Kind mit einem Tipp
 * öffnet und das in „Alles zu“ fehlt, ist es nicht. Richtigstellen lässt es sich im Blatt des Geräts (components/GeraetBlatt.svelte).
 * Rein und getestet (tests/erkennen.test.ts).
 */
import type { Geraet } from '#lib/haus';
import type { Melderart } from '#lib/melder';
import type { Zimmerart } from '#lib/moebel';

/* ------------------------------------------------------------------ */
/* Woher es kommt                                                       */
/* ------------------------------------------------------------------ */

/** Ihre Szenen stellen nur Lampen. Was die einer anderen Integration tun, sagt Home Assistant nicht: Eine von Tuya oder SmartThings schließt vielleicht auf. */
const NUR_LICHT = new Set(['hue', 'lutron_caseta', 'wled', 'deconz', 'lifx', 'lifx_cloud', 'nanoleaf', 'sunricher_dali']);
export const nur_licht = (platform: string | undefined) => NUR_LICHT.has(platform ?? '');

/** Diese nennen jeden Antrieb an ihrem Relais Rollladen oder Jalousie, egal, was daran hängt. */
const IMMER_ROLLLADEN = new Set(['shelly', 'switchbee', 'switcher_kis', 'netatmo', 'comelit', 'chacon_dio', 'dynalite', 'microbees', 'iotty', 'pglab', 'freebox', 'velbus', 'qbus', 'devolo_home_control']);
/** Und diese jeden Rollladen Fenster, wenn sie nichts Besseres wissen. */
const IMMER_FENSTER = new Set(['zwave_js', 'somfy_mylink']);
/** Steht an einem Antrieb eine Klasse, und zwar eine, die dort nicht jeder bekommt? */
export const klasse_sagt_etwas = (klasse: string | null, platform = '') => !!klasse && !(klasse === 'window' ? IMMER_FENSTER : IMMER_ROLLLADEN).has(platform);

/** Autos, Wallboxen und Tierklappen haben auch Schlösser und Türen. Dazu Geräte, deren Tür nicht ins Freie führt, bis zu Sauna, Ofen und Pool, und Thermostate, die ein offenes Fenster nur aus der Temperatur erraten. */
const NICHT_AM_HAUS = new Set([
	...['tesla_fleet', 'teslemetry', 'tessie', 'tesla_custom', 'volvo', 'subaru', 'starline', 'renault', 'skoda', 'myskoda', 'bmw_connected_drive', 'mbapi2020', 'audiconnect', 'volkswagencarnet', 'volkswagen_we_connect_id', 'pycupra', 'kia_uvo', 'fordpass', 'polestar_api', 'stellantis_vehicles', 'mg_saic', 'toyota'],
	...['wallbox', 'keba', 'easee'],
	...['surepetcare', 'petkit'],
	...['home_connect', 'home_connect_alt', 'miele', 'lg_thinq', 'smartthinq_sensors', 'electrolux', 'electrolux_status', 'midea', 'midea_ac_lan', 'whirlpool', 'hon', 'dremel_3d_printer', 'tankerkoenig'],
	...['huum', 'saunum', 'tolo', 'smarttub', 'neopool', 'fumis', 'econet', 'danfoss_air', 'plaato'],
	...['tado', 'eq3btsmart', 'vicare']
]);
export const nicht_am_haus = (platform: string | undefined) => NICHT_AM_HAUS.has(platform ?? '');

/** Für Home Assistant ist auch das selbstreinigende Katzenklo ein Staubsauger. */
export const ist_sauger = (platform: string | undefined) => platform !== 'litterrobot';

/* ------------------------------------------------------------------ */
/* Wie es heißt                                                         */
/* ------------------------------------------------------------------ */

/** Bei jedem Einlesen kommen dieselben paar tausend Namen wieder. */
const bekannt = new Map<string, string>();
/** „Garagentoröffner“, „garagentoroeffner“ und `garage_toroffner` klingen gleich, „Schränke“ und „Schranke“ nicht. Jedes Wort steht zwischen zwei Leerzeichen. */
function klang(name: string | null | undefined): string {
	if (!name) return '';
	const da = bekannt.get(name);
	if (da !== undefined) return da;
	const so = ` ${name.toLowerCase().normalize('NFC').replaceAll('schränk', 'schrenk').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ø', 'o').replaceAll('ł', 'l').replaceAll('ß', 'ss').replace(/([aou])e/g, '$1').replace(/\d+/g, ' $& ').replace(/[^a-z\d]+/g, ' ').trim()} `;
	if (bekannt.size > 20_000) bekannt.clear();
	bekannt.set(name, so);
	return so;
}
/** Mehrere auf einmal, wo es genügt, dass einer so heißt. */
const klaenge = (namen: (string | null | undefined)[]) => namen.map(klang).join('|');

/** Welcher Art etwas ist, nicht welches: „Tür“, „Kontakt 5“, „Türsensor“. */
const GATTUNG = /^(?:tur(?:en?|kontakt|sensor|status|zustand)?|offnung|offen|schloss|smart|lock|doors?|opening|kontakt|sensor|contact|status|zustand|state|\d+)$/;
const eigene_worte = (name: string) => klang(name).split(' ').filter((w) => w.length > 2 && !GATTUNG.test(w));
/** Teilen sich zwei Namen ein Wort, das mehr sagt als „Tür“ oder „Schloss“? „Haustür Schloss“ und „Haustür Kontakt“ schon. */
export function gleiches_wort(a: string, b: string): boolean {
	const da = new Set(eigene_worte(a));
	return eigene_worte(b).some((w) => da.has(w));
}

/** Vorn, hinten, seitlich, zum Keller, zur Garage. „Haustür“ und „Eingang“ sind dieselbe Tür. */
const WELCHE = [/haus|wohnungs|eingang|vorder|front|entry|entrance|main/, /hinter|garten|terrass|balkon|back|rear|patio/, /neben|seiten| side/, /keller|basement|cellar/, /garage/];
/** Nennen zwei Namen verschiedene Türen, wie „Hintertür“ und „Haustür“? Sagt einer nichts dazu („Nuki“), dann nicht. */
export function andere_tuer(a: string, b: string): boolean {
	const welche = (n: string) => ((k) => WELCHE.filter((w) => w.test(k)))(klang(n));
	const [x, y] = [welche(a), welche(b)];
	return x.length > 0 && y.length > 0 && !x.some((w) => y.includes(w));
}

/**
 * Dieselbe Schreibweise wie bei den Namen, auch für die Kennungen von Home Assistant. „Garageport“ und „garage_port“ zählen beide,
 * „Garageportlys“ nicht. Ein „Port“ allein kann auch ein Netzwerkanschluss sein.
 */
const ganze_worte = (...namen: string[]) => new RegExp(` (?:${namen.map((n) => klang(n).trim().replaceAll(' ', ' ?')).join('|')}) `);
const WEITERE_TORE = ganze_worte(
	'portail', 'portails', 'portillon', 'porte garage', 'porte de garage', 'porte du garage', 'ouvre portail',
	'garage port', 'garage porten', 'garasje port', 'garasje porten', 'indkørselsport', 'innkjørselsport', 'haveport', 'hageport', 'grind', 'grinden', 'infartsgrind', 'trädgårdsgrind',
	'port åbner', 'port åpner', 'port öppnare', 'garage port åbner', 'garage port öppnare', 'garasje port åpner', 'grind öppnare',
	'poort', 'garage poort', 'garage deur', 'toegangspoort', 'inrijpoort', 'opritpoort', 'schuifpoort', 'tuinpoort', 'hek', 'tuinhek', 'inrijhek',
	'poort opener', 'hek opener', 'garage deur opener', 'garage poort opener',
	'cancello', 'cancelletto', 'portone', 'porta garage', 'porta del garage', 'apri portone', 'apri cancello',
	'portón', 'cancela', 'puerta garaje', 'puerta de garaje', 'puerta del garaje', 'puerta de cochera',
	'portão', 'portões', 'porta garagem', 'porta de garagem', 'porta da garagem',
	'brama', 'bramy', 'bramę', 'furtka', 'furtki', 'furtkę'
);
const WEITERE_EINGAENGE = ganze_worte(
	'porte d’entrée', 'hoveddør', 'inngangsdør', 'ytterdør', 'ytterdörr', 'entrédörr', 'voordeur', 'achterdeur',
	'porta d’ingresso', 'porta di ingresso', 'puerta de entrada', 'porta de entrada', 'drzwi wejściowe'
);
const WEITERE_OEFFNER = ganze_worte(
	'ouvre porte', 'ouvrir porte', 'ouvrir la porte', 'ouverture porte', 'ouverture de la porte', 'ouverture de porte', 'gâche électrique', 'serrure électrique',
	'dør åbner', 'dør åpner', 'dörr öppnare', 'åbn dør', 'åbn døren', 'åpne dør', 'åpne døren', 'åpne døra', 'öppna dörr', 'öppna dörren',
	'deur opener', 'voordeur opener', 'deur openen', 'voordeur openen', 'open de voordeur', 'open de deur', 'deurslot',
	'apri porta', 'apri la porta', 'apertura porta', 'elettroserratura',
	'abre puertas', 'abre puerta', 'abrir puerta', 'abrir la puerta', 'cerradura eléctrica',
	'abre portas', 'abre porta', 'abrir porta', 'abrir a porta', 'fechadura elétrica',
	'elektrozaczep', 'otwórz drzwi', 'otwieranie drzwi', 'otwarcie drzwi'
);
const WEITERE_ROLLLAEDEN = ganze_worte('volet', 'volets', 'rolluik', 'rolluiken', 'rullgardin', 'rullegardin', 'tapparella', 'tapparelle', 'persiana', 'persianas', 'roleta', 'rolety');
const WEITERES_LICHT = ganze_worte('éclairage', 'lumière', 'lys', 'ljus', 'belysning', 'verlichting', 'luce', 'luci', 'luz', 'luces', 'iluminación', 'iluminação', 'oświetlenie', 'światło');

/** Was hinter „Tor“ noch im selben Wort steht. */
const AM_TOR = '(?:offner|antrieb|steurung|motor|flugel|anlage|einfahrt|relais|impuls|taster|schalter)?';
/**
 * „Hoftor“, „Kipptor“, „Einfahrtstor links“, „Törchen“, „Pforte“, „Garage Door“. Nicht „Motor“, „Monitor“, „Aktor“ oder „Kontor“, und nicht
 * „Lamellenstoren“: So heißen in der Schweiz die Rollläden.
 */
const TOR = new RegExp(
	[
		`(?: |[bdefghlmrtz]|(?<!ko|ka|me|ve)n|[cnr]k|pp)tor(?:en?|chen)?${AM_TOR} `,
		`[bgkstu]stor(?:e|chen)?${AM_TOR} `,
		'pforte|pfortchen| (?:(?:ein|aus|zu)fahrts?|hof|tor|weg|park(?:platz|haus)?)?schranken? ',
		' gates? |garage ?doors? |overhead ?door|roller ?door|roll ?up ?door'
	].join('|')
);
const ROLLLADEN = /rol+aden|rollo|jalous|raffstore|storen |[lnr]stores? | stores? |(?:fenster|klapp|schiebe|schlag)laden|plisse|lamell|vorhang|gardine|blinds? |shutter|shades? |screens? |curtain|drapes? |verdunk|beschatt|sonnenschutz/;
const LICHT = /licht(?!hof)|leucht|lamp| lights? | led /;
const nennt_rollladen = (n: string) => ROLLLADEN.test(n) || WEITERE_ROLLLAEDEN.test(n);
const nennt_licht = (n: string) => LICHT.test(n) || WEITERES_LICHT.test(n);
/** „Volet portail“ nennt auch den Rollladen. Eine eigene Kennung wie „cover.portail“ zählt trotzdem für sich. */
const nennt_tor = (n: string) => TOR.test(n) || (WEITERE_TORE.test(n) && !nennt_licht(n) && !nennt_rollladen(n));
const MARKISE = /markise|awning|sonnensegel|pergola/;
const FENSTER = /fenster|oberlicht|lichtkuppel|dachluke|gaube|window|skylight/;
/** Ein Antrieb, der bloß so heißt, ist vermutlich das Tor dazu. */
const GARAGE = /garagen? | carports? |(?:ein|zu|aus|auf)fahrt(?:en)? | driveway /;
/** Durch diese kommt man herein. */
const EINGANG = /(?:haus|wohnungs|eingangs|aussen|hof|garten|garagen?|keller|neben|hinter|vorder|seiten) ?tur(?:en?)? | (?:front|back|rear|side|main|entry|entrance|cellar|basement|garage) ?doors? /;
/** Irgendeine Tür, nicht „Temperatur“ oder „Kultur“. „-türe“ nur, wo es sicher eine ist: „Fixture“ klingt sonst auch so. */
const TUER = /(?<!era|ara|arma|asta|struk| na|kul)tur(?:en)? |(?: |terrassen|balkon|schiebe|zimmer|kuchen|bad)ture | doors? /;

export type Antriebsart = 'rollladen' | 'tor' | 'fenster' | 'markise';
export const ist_antriebsart = (w: unknown): w is Antriebsart => w === 'rollladen' || w === 'tor' || w === 'fenster' || w === 'markise';
/** `weil`: woran Hus es sieht. `klasse`: Home Assistant sagt es selbst. `frueher`: Es sah einmal so aus (modell.ts). Fehlt es, nimmt Hus es nur an. */
export type Erkannt = { ist: Antriebsart; weil?: 'klasse' | 'name' | 'garage' | 'frueher' };

/** Was ein Antrieb auffährt und wo man danach hindurchgehen kann. Sagt das Home Assistant selbst, bleibt es dabei. */
export const DURCHGANG: ReadonlySet<string> = new Set(['garage', 'gate', 'door']);

type Antrieb = {
	/** `device_class` in Home Assistant. */
	klasse: string | null;
	platform?: string;
	/** Wie er in Home Assistant heißt, seine Kennung dort und sein Name in Hus. */
	namen: (string | null | undefined)[];
	/** Hängt in einer Garage. */
	garage?: boolean;
	/** Eine Gruppe hat nie eine Klasse, und was darin steckt, sagt es für sich. Ihr Name macht nur ein Tor aus ihr, wenn er nichts anderes nennt. */
	gruppe?: boolean;
};
export function antrieb_erkennen({ klasse, platform = '', namen, garage = false, gruppe = false }: Antrieb): Erkannt {
	const sagt_etwas = klasse_sagt_etwas(klasse, platform);
	if (klasse && DURCHGANG.has(klasse)) return { ist: 'tor', weil: 'klasse' };
	if (klasse === 'awning') return { ist: 'markise', weil: 'klasse' };
	if (klasse === 'window' && sagt_etwas) return { ist: 'fenster', weil: 'klasse' };
	// Ein „Rollladenaktor“ ist das Relais. Was daran hängt, sagt das nicht.
	const alle = namen.map((n) => klang(n).replace(/rol+aden(?=aktor|relais|modul|schalter|steurung)/g, ''));
	const name = alle.join('|');
	const [laden, fenster] = [nennt_rollladen(name), FENSTER.test(name)];
	if (alle.some(nennt_tor) && !(gruppe && (laden || fenster))) return { ist: 'tor', weil: 'name' };
	if (gruppe) return { ist: 'rollladen', ...(laden ? { weil: 'name' } : {}) };
	if (MARKISE.test(name)) return { ist: 'markise', weil: 'name' };
	if (fenster && !laden && (!klasse || klasse === 'window')) return { ist: 'fenster', weil: 'name' };
	const eingang = !laden && !fenster && (GARAGE.test(name) || EINGANG.test(name) || WEITERE_EINGAENGE.test(name));
	// „Terrassentür“ heißt am Relais eher der Rollladen davor, die „Haustür“ nicht.
	if (!sagt_etwas && (eingang || (!klasse && !laden && !fenster && TUER.test(name)))) return { ist: 'tor', weil: 'name' };
	if (garage && (!klasse || (!sagt_etwas && !laden && !fenster))) return { ist: 'tor', weil: 'garage' };
	// Eine „Haustür“, die Home Assistant Rollladen nennt: Wahrscheinlich stimmt das, gewiss ist es nicht.
	return { ist: 'rollladen', ...(sagt_etwas && !eingang ? { weil: 'klasse' as const } : laden ? { weil: 'name' as const } : {}) };
}

/** Damit geht etwas auf, egal, was sonst im Namen steht. Eine Verriegelung auch: Ausgeschaltet gibt sie die Tür frei. */
const OEFFNET = new RegExp(
	[
		'offner |riegel(?:n|ung)? | entsperr| aufsperr| (?:auf|ab)schlie| einlass |(?:tur|elektro|motor)schloss | buzzer |unlock|unlatch| lock (?:[a-z]+ ){0,2}doors? |open (?:[a-z]+ ){0,2}(?:doors?|garage|gate) ',
		'door ?(?:opener|release|strike|latch|lock|buzzer) |(?:garage|gate) ?opener|(?:doorbird|intercom|sprechanlage|sprechstelle) (?:[a-z\\d]+ ){0,3}rela(?:is|y) ',
		'(?:tur(?:en?)?|garagen?|fahrt|schloss) (?:[a-z]+ )?(?:offn|auf )| offne[nt]? .*(?:tur|garage|fahrt|schloss)| garagen? (?:relais|relay|impuls|taster) '
	].join('|')
);
/** Hängt nur am Tor oder an der Tür und öffnet beides nicht. */
const WEITERES_ZUBEHOER = ganze_worte('sonnette', 'capteur', 'détecteur', 'deurbel', 'campanello', 'timbre', 'campainha', 'dzwonek', 'czujnik');
const NUR_DARAN = /stern |weihnacht|christmas|steckdose|outlet|pump|heiz|(?<!t)heat|klingel|gong|chime|bell |kamera|camera|beweg|motion|sensor|meld|alarm|siren|ventil| fan |bewasser|sprinkler|radio|musik|speaker|lautsprecher|erinner|benachricht|mitteil|hinweis|notif|remind|alert/;
/** Was ein Relais sonst im Namen trägt. */
const TECHNIK = /^(?:relais|relay|aktor|impuls|pulse|taster|button|schalter|switch|kanal|channel|ausgang|output|shelly|sonoff|plus|pro|mini|e|links|rechts|vorne?|hinten|oben|unten|aussen|nord|ost|sud|west|eg|og|ug|kg|left|right|front|back|rear|side|main|entry|entrance|\d+)$/;
const BLOSS_TUER = /^(?:(?:[a-z]*(?:haus|wohnungs|eingangs|aussen|hof|garten|garagen|keller|neben|hinter|vorder|seiten|terrassen|balkon|schiebe))?tur(?:en?)?|doors?|schloss)$/;
/**
 * Schaltet dieser Schalter vermutlich eine Tür auf? Es genügt, dass einer seiner Namen so klingt: Hängt am selben Relais das Treppenlicht,
 * steht das oft in der Kennung. `sprache`: In einem englischen Haus ist „Summer“ die Jahreszeit. `raum`: wie sein Raum heißt.
 */
export function klingt_nach_oeffner(namen: (string | null | undefined)[], sprache = 'de', raum: (string | null | undefined)[] = []): boolean {
	const alle = namen.map(klang).filter(Boolean);
	/** Aus „Schränke“ macht Home Assistant die Kennung `schranke`. */
	const schraenke = alle.some((n) => n.includes('schrenk'));
	const hier = new Set(raum.flatMap((r) => klang(r).split(' ')));
	return alle.some((n) => {
		if (LICHT.test(n)) return false;
		if (OEFFNET.test(n) || WEITERE_OEFFNER.test(n) || (sprache.startsWith('de') && /summer /.test(n))) return true;
		if (NUR_DARAN.test(n)) return false;
		if (TOR.test(n) && !(schraenke && n.includes('schranke'))) return true;
		if (WEITERES_LICHT.test(n) || WEITERES_ZUBEHOER.test(n)) return false;
		if (WEITERE_TORE.test(n) && !nennt_rollladen(n)) return true;
		// Heißt er bloß „Haustür“, ist es meist der Öffner. „Stern Haustür“ nicht.
		const worte = n.replace(WEITERE_EINGAENGE, ' haustur ').split(' ').filter((w) => w && !hier.has(w) && !TECHNIK.test(w));
		return worte.length > 0 && worte.every((w) => BLOSS_TUER.test(w));
	});
}

/** Klingt nach Tür, gehört aber zu einem Schrank, einem Gerät oder ist gar kein Kontakt. */
const KEINE_TUER = /klingel|bell|batter|akku|sabotage|tamper|verbind|connect|update|licht|leucht|lamp| lights? |beweg|motion|alarm|schloss| locks? |riegel|kuhl|gefrier|fridge|freezer|schrank(?!en? )|schrenk|cabinet|spulm|waschm|trockner|dishwasher|washer|dryer|ofen |oven| auto | car |kofferraum|briefkasten|mailbox|putz|kraftwerk|solar|regen| rain|heiz(?:ung|er|stab|korper|lufter|strahler) |(?<!t)heat|zahler |meter |feucht| nass |moist/;
/** Was ein Kontakt vermutlich ist, dem in Home Assistant die Klasse fehlt, nach seinem Namen. `null`: Danach klingt er nicht. */
export function kontakt_klingt(name: string): NonNullable<Geraet['form']> | null {
	const n = klang(name).replace('oberlicht', 'fenster');
	if (KEINE_TUER.test(n)) return null;
	const tuer = nennt_tor(n) || EINGANG.test(n) || TUER.test(n) || /tur(?:kontakt|sensor|griff|zustand|status|offen) |klappe |luke |hatch |kontakt |contact |reed/.test(n);
	// Auf der Terrasse und dem Balkon hängt auch anderes.
	if (/terrass|balkon|patio|balcony/.test(n)) return tuer || FENSTER.test(n) || /griff | handle | offen | open /.test(n) ? 'terrasse' : null;
	return FENSTER.test(n) ? 'fenster' : tuer ? 'tuer' : null;
}

const INNEN: readonly (Zimmerart | null)[] = ['schlafen', 'kind', 'ankleide', 'bad', 'wanne', 'wc', 'buero'];
/** Führt diese Tür vermutlich nur in ein anderes Zimmer? Hus nimmt das nie von selbst an, es fragt: Sonst fehlte in „Alles zu“ vielleicht eine, die ins Freie führt. */
export function klingt_nach_innentuer(name: string, zimmer: Zimmerart | null): boolean {
	const n = klang(name);
	if (/haus|wohnungs|eingang|terrass|balkon|garten|keller|neben|hinter|aussen|garage|hof|front|back|patio|entry|outside|outdoor/.test(n)) return false;
	return INNEN.includes(zimmer) || /zimmertur|innentur|bad(?:ezimmer)?tur|(?:wc|toiletten|kuchen|wohnzimmer|buro|flur)tur|abstell|speisekammer|inner|bedroom|bathroom|closet|pantry/.test(n);
}

/* ------------------------------------------------------------------ */
/* Türen, durch die niemand geht                                        */
/* ------------------------------------------------------------------ */

/** Kühlschrank, Spülmaschine, Schrank, Briefkasten. „Waschmaschinenraum“ und „Washer Room“ sind Zimmer, und „Schranken“ gehören zu keinem Schrank. */
const BEHAELTER =
	/(?:kuhl(?:schrank|truhe|box|gerat|gefrier)|weinkuhl|gefrier|tiefkuhl|schrank|(?:wasch|spul|kaffee)masch|wasch(?:autom|trockn)|waschetrockn|tresor)(?!en? |\w*(?:raum|zimmer|keller|kammer|haus))|geschirrspul| spuler | trockner(?:tur)? |backofen| ofentur |dampfgarer|mikrowelle|schublade|briefkasten|postkasten|paket(?:kasten|box)|(?: fridge| washer| dryer| oven|drawer) (?!room )|(?:refrigerator|freezer|dish ?washer|washing ?machine|microwave|cabinet|cupboard|(?:mail|letter|post|parcel) ?box)(?! ?room)/;
/** Nennt der Name so eine Tür, zählt sie, auch wenn der Kühlschrank danebensteht. */
const NACH_DRAUSSEN = /(?:haus|wohnungs|eingangs|terrassen|balkon|garten|keller|neben|hinter|garagen|hof|vorder|seiten|aussen)(?:tur|tor|eingang)|pforte| (?:front|back|rear|side|entry|entrance|main|patio|cellar|basement|garage) ?door/;
/** Diese führen den Kühlschrank und den Kontakt der Haustür. Hier zählt auch, was sonst am selben Gerät hängt. An einem selbst gebauten Kasten mit vielen Sensoren sagte das nichts. */
const GEMISCHT = new Set(['smartthings', 'tuya', 'localtuya', 'tuya_local', 'matter', 'xiaomi_home', 'xiaomi_miot']);
/** Woran eine Maschine zu erkennen ist: Sie nennt ihr Programm und wie weit es ist. */
const PROGRAMM = /(?:machine|job|operation|operating|program|appliance|cycle) ?(?:state|status|phase|progress)|(?:active|selected) ?program|completion time|remaining (?:program )?time|spin (?:speed|level)|betriebszustand|programm|restzeit|drehzahl/;
/** Samsung schreibt es ins Modell: `TP2X_REF_20K`, `DA_WM_TP2_20_COMMON`. */
const SAMSUNG = / (?:ref|wm|dw|df) /;

type Kontakt = {
	platform?: string;
	/** Wie ihn jemand selbst genannt hat, in Hus und in Home Assistant. Sagt einer davon, welche Tür es ist, zählt nur der: Ist der Sensor umgezogen, heißt sonst noch alles nach dem Kühlschrank. */
	eigene?: (string | null | undefined)[];
	/** Wie er und sein Gerät sonst heißen. */
	namen: (string | null | undefined)[];
	hersteller?: string | null;
	modell?: string | null;
	/** Was außer ihm am selben Gerät hängt, mit Kennung oder Namen. */
	nachbarn?: string[];
};
/** Sitzt dieser Kontakt an einem Kühlschrank, einem Schrank oder am Briefkasten? Im Zweifel nicht: Eine Haustür, die in „Alles zu“ fehlt, ist schlimmer als ein Kühlschrank, der darin steht. */
export function an_einem_geraet({ platform = '', eigene = [], namen, hersteller, modell, nachbarn = [] }: Kontakt): boolean {
	const eigener = eigene.find((n) => n && eigene_worte(n).length);
	const [name, art, daneben] = [klaenge(eigener ? [eigener] : namen), klang(modell), nachbarn.map((n) => klang(n))];
	if (FENSTER.test(name) || NACH_DRAUSSEN.test(name)) return false;
	if (BEHAELTER.test(name) || BEHAELTER.test(art)) return true;
	// Über MQTT kommt auch mancher selbst gebaute Kasten: Zwei müssen nach Programm klingen, und steht dabei, nach welcher Maschine („kasten_waschmaschine_programm“), hängt die nur mit daran.
	if (platform === 'mqtt') return daneben.filter((n) => PROGRAMM.test(n) && !BEHAELTER.test(n)).length > 1;
	if (!GEMISCHT.has(platform)) return false;
	return (/samsung/i.test(hersteller ?? '') && SAMSUNG.test(art)) || daneben.some((n) => BEHAELTER.test(n) || PROGRAMM.test(n));
}

/* ------------------------------------------------------------------ */
/* Melder, Fernseher, Lampengruppen                                     */
/* ------------------------------------------------------------------ */

const MELDER: Record<string, Melderart> = { smoke: 'rauch', moisture: 'wasser', gas: 'gas', carbon_monoxide: 'kohlenmonoxid' };
/** Regen, ein Wassertank, feuchte Erde und feuchte Luft sind kein Schaden. Es zählen ganze Wörter: „Rainer“ und „Blumenladen“ sagen nichts darüber, was nass ist. */
const NUR_FEUCHT = / (?:regen(?:sensor|melder|wachter|fuhler|erkennung|warnung|alarm|status|zustand|tonne|fass|rinne|wasser\w*)?|(?:be)?regnet|rain(?:ing|fall|sensor)?|erde|soil|\w*beet|\w*pflanzen?(?:sensor|topf|kubel|erde)?|blumen?(?:topf|kasten|kubel|erde)?|plants?(?! room)) |niederschlag|wassertank|water ?tank|(?:boden|erd|luft)feucht|bewasser|irrigat|schimmel|taupunkt|humidity| mou?ld /;
/** Heißt er so, ist er einer, auch an der Regentonne. */
const LECK = /leck|leak|undicht| wasser(?:melder|sensor|schaden|alarm|einbruch)|flood|uberschwemm|uberflut/;
export const melderart = (klasse: string | null): Melderart | null => (klasse && Object.hasOwn(MELDER, klasse) ? MELDER[klasse] : null);
/** Rauch und Gas sind immer ein Schaden, Nässe nicht. Im Zweifel ja: Einen Melder zu viel blendet man aus, einer, der fehlt, fällt erst auf, wenn der Keller voll Wasser steht. */
export function meldet_schaden(klasse: string | null, namen: (string | null | undefined)[]): boolean {
	if (klasse !== 'moisture') return true;
	const name = klaenge(namen);
	return LECK.test(name) || !NUR_FEUCHT.test(name);
}
/** Ein vernetzter Melder hat dafür eine zweite Entity: Sie sagt, dass irgendein anderer anschlägt, nicht, welcher. Heute kennt das nur Matter. */
export const sagt_nur_weiter = (schluessel: string | null | undefined): boolean => /^interconnected_(?:smoke|co)_alarm$/.test(schluessel ?? '');

/**
 * Ein Apple TV und kein HomePod? Das sagt sein Modell. Was er kann, zählt nur, wenn das niemand weiß: Verliert Home Assistant die Verbindung,
 * nennt es bloß noch, was jeder kann, und er verschwände.
 */
export function ist_apple_tv(modell: string | null | undefined, startet_apps: boolean): boolean {
	const m = klang(modell);
	return / apple ?tv/.test(m) || (startet_apps && !/home ?pod|air ?port|audio ?accessory|itunes/.test(m));
}

/** Music Assistant nennt jeden Bildschirm so, auf dem es seine eigene Seite zeigt. */
export const ist_fernseher = (klasse: string | null, platform: string | undefined): boolean => klasse === 'tv' && platform !== 'music_assistant';
/** Diese spiegeln einen Fernseher, den es meist auch selbst gibt, die ungenaueren hinten. */
const SPIEGELT = ['smartthings', 'homekit_controller', 'androidtv_remote', 'androidtv', 'dlna_dmr', 'cast'];
/** Derselbe Fernseher über zwei Integrationen: Der mit der kleineren Zahl steht für beide. Zuerst einer, den jemand aus beiden gebaut hat, dann, wer an- und ausschalten kann. */
export const fernseher_rang = (platform: string | undefined, schaltet: boolean): number => (platform === 'universal' ? -1 : (schaltet ? 0 : 10) + SPIEGELT.indexOf(platform ?? '') + 1);

/** ZHA, deCONZ und Zigbee2MQTT führen eine Gruppe als eigenes Gerät. */
export const ist_lampengruppe = (modell: string | null | undefined): boolean => /^ (?:deconz )?group $/.test(klang(modell));
/** Heißt sie bloß wie ihr Raum, „Wohnzimmer“ oder „Wohnzimmer Alle“? Dann meint sie wohl alles darin. */
export const meint_den_raum = (name: string, raum: string): boolean => /^(?: |alles?|gruppe|group|all|zimmer|raum|room|licht(?:er)?|lampen?|leuchten?|lights?|lamps?)*$/.test(klang(name).replace(klang(raum), ' '));
