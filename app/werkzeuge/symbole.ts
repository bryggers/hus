/**
 * Holt die Symbole aus Framework7 Icons und schreibt `src/lib/symbole.ts`
 * (aus Styr übernommen). Aufruf im Ordner `app/`:
 *
 *   node --experimental-strip-types werkzeuge/symbole.ts
 *
 * Ein neues Symbol: unten eine Zeile eintragen, laufen lassen, die
 * erzeugte Datei mit einchecken. Links steht der Name in Hus, rechts
 * der Name bei Framework7 (https://framework7.io/icons/), wenn es eine
 * gefüllte Fassung gibt, als zweiter Eintrag.
 *
 * Hus lädt die Symbole nicht zur Laufzeit und hat kein Paket dafür:
 * Es stecken nur die Pfade der Symbole in der App, die sie benutzt.
 */
import { writeFileSync } from 'node:fs';

const FASSUNG = 'v5.0.5';
const QUELLE = `https://raw.githubusercontent.com/framework7io/framework7-icons/${FASSUNG}/package/svg/`;

/** Strichstärke der Umrissfassung im Raster 56 × 56, so dick wie die Linien der übrigen Symbole. */
const STRICH = 3.4;

const SYMBOLE: Record<string, [strich: string, gefuellt?: string]> = {
	// Der vierte Bereich; die anderen drei sind eigene Zeichnungen
	energie: ['bolt', 'bolt_fill'],

	// Licht, Szenen
	licht: ['lightbulb', 'lightbulb_fill'],
	fernseher: ['tv'],
	funkeln: ['sparkles'],
	mond: ['moon', 'moon_fill'],
	nacht: ['moon_zzz', 'moon_zzz_fill'],
	sonne: ['sun_max', 'sun_max_fill'],
	baum: ['tree'],
	aus: ['power'],

	// Türen, Kameras, Personen
	schloss: ['lock', 'lock_fill'],
	'schloss-offen': ['lock_open', 'lock_open_fill'],
	kamera: ['videocam', 'videocam_fill'],
	person: ['person_crop_circle', 'person_crop_circle_fill'],
	personen: ['person_2', 'person_2_fill'],
	schild: ['lock_shield', 'lock_shield_fill'],

	// Melder
	rauch: ['smoke', 'smoke_fill'],
	wasser: ['drop_triangle', 'drop_triangle_fill'],
	gas: ['flame', 'flame_fill'],
	alarm: ['exclamationmark_shield', 'exclamationmark_shield_fill'],

	// Haus und Alltag
	muell: ['trash', 'trash_fill'],
	pumpe: ['drop', 'drop_fill'],
	paket: ['cube_box', 'cube_box_fill'],

	// Wetter
	wolke: ['cloud', 'cloud_fill'],
	heiter: ['cloud_sun', 'cloud_sun_fill'],
	regen: ['cloud_rain', 'cloud_rain_fill'],
	schnee: ['cloud_snow', 'cloud_snow_fill'],
	nebel: ['cloud_fog', 'cloud_fog_fill'],
	gewitter: ['cloud_bolt_rain', 'cloud_bolt_rain_fill'],
	wind: ['wind'],
	kalender: ['calendar'],
	schalter: ['power'],
	thermometer: ['thermometer'],

	// Stände, Knöpfe
	warnung: ['exclamationmark_triangle', 'exclamationmark_triangle_fill'],
	erledigt: ['checkmark_circle', 'checkmark_circle_fill'],
	'zu-tun': ['arrow_right_circle', 'arrow_right_circle_fill'],
	klingel: ['bell', 'bell_fill'],
	uhr: ['clock', 'clock_fill'],
	haken: ['checkmark_alt'],
	kreuz: ['xmark'],
	plus: ['plus'],
	minus: ['minus'],
	hoch: ['arrow_up'],
	runter: ['arrow_down'],
	stopp: ['stop_fill'],

	// Fernbedienung
	wiedergabe: ['playpause_fill'],
	abspielen: ['play', 'play_fill'],
	pause: ['pause', 'pause_fill'],
	voriger: ['backward_end_fill'],
	naechster: ['forward_end_fill'],
	lauter: ['speaker_3_fill'],
	leiser: ['speaker_1_fill'],
	zurueck: ['arrow_uturn_left'],
	tastatur: ['keyboard'],
	'ohne-netz': ['wifi_slash'],
	extern: ['arrow_up_right_square'],
	zahnrad: ['gear_alt'],
	suche: ['search'],
	'winkel-links': ['chevron_left'],
	'winkel-rechts': ['chevron_right'],
	seitenleiste: ['sidebar_left']
};

/** Abgerundetes Rechteck und Kreis als Teilpfade im Raster 56 × 56. */
const r = (x: number, y: number, b: number, h: number, e = 2) =>
	`M${x + e} ${y}h${b - 2 * e}a${e} ${e} 0 0 1 ${e} ${e}v${h - 2 * e}a${e} ${e} 0 0 1 ${-e} ${e}h${-(b - 2 * e)}a${e} ${e} 0 0 1 ${-e} ${-e}v${-(h - 2 * e)}a${e} ${e} 0 0 1 ${e} ${-e}z`;
const k = (x: number, y: number, radius: number) =>
	`M${x - radius} ${y}a${radius} ${radius} 0 1 0 ${2 * radius} 0a${radius} ${radius} 0 1 0 ${-2 * radius} 0z`;

/** Ein Teil: `s` als Strich in STRICH, `f` als Fläche (nach „evenodd“, ein Teilpfad darin ist ein Loch). */
type Teil = { s: string; f?: never } | { f: string; s?: never };

/**
 * Die Wortmarke von Apple TV, unverändert aus Simple Icons (https://simpleicons.org), nur auf unser
 * Raster vergrößert. Sie gehört Apple und steht hier allein dafür, dass die Zeile einen Apple TV bedient.
 */
const APPLE_TV =
	'M40.86 36.68h-2.72l-5.01 -13.8h2.45l3.03 8.98c0.11 0.35 0.41 1.35 0.88 3.02l0.45 -1.5l0.49 -1.51l3.14 -9.01H46zm-8.02 -0.1a8.64 8.64 0 0 1 -2.33 0.31c-1.84 0 -2.76 -1.04 -2.76 -3.13V24.54h-1.59V22.87h1.68V20.7l2.21 -0.9v3.09h2.56v1.67H30.07v8.71c0 0.67 0.11 1.12 0.32 1.4c0.21 0.27 0.59 0.4 1.12 0.4c0.31 0 0.74 -0.06 1.32 -0.17zm-10.94 -8.01c0.03 2.65 2.33 3.54 2.35 3.55c-0.03 0.06 -0.37 1.26 -1.21 2.49c-0.73 1.06 -1.48 2.13 -2.69 2.15c-1.17 0.02 -1.54 -0.69 -2.9 -0.69c-1.33 0 -1.75 0.67 -2.87 0.72c-1.14 0.04 -2.02 -1.16 -2.76 -2.23c-1.5 -2.18 -2.65 -6.15 -1.1 -8.82c0.77 -1.33 2.14 -2.18 3.62 -2.19c1.12 -0.02 2.2 0.77 2.9 0.77c0.69 0 1.99 -0.94 3.35 -0.8c0.57 0.02 2.18 0.24 3.2 1.73c-0.09 0.05 -1.92 1.11 -1.91 3.33M19.7 22.06c0.61 -0.74 1.03 -1.77 0.92 -2.8c-0.88 0.04 -1.94 0.58 -2.58 1.32c-0.57 0.66 -1.06 1.71 -0.93 2.71c0.98 0.08 1.99 -0.51 2.6 -1.24Z';

/**
 * Selbst gezeichnet, wo Framework7 nichts hat: Fenster, Türen und Tor in
 * ihren Stellungen, Rollladen, Markise, Leuchten, Wärme und Strom, dazu drei der vier
 * Bereiche. Was offen steht, ist gefüllt oder zeigt die Lücke.
 */
const EIGENE: Record<string, Teil[]> = {
	/** HomePod mini von vorn, mit den beiden Tasten auf der Oberseite. */
	homepod: [{ s: 'M12 12C3 20 2 34 10 43C15 49 19 50 28 50S41 49 46 43C54 34 53 20 44 12' }, { s: 'M11 13a17 6.7 0 1 0 34 0a17 6.7 0 1 0 -34 0Z' }, { f: 'M17 12h7v2h-7zM34 10h2v2h3v2h-3v2h-2v-2h-3v-2h3z' }],
	// ---- Fenster: zu, gekippt, offen -------------------------------------
	'fenster-zu': [{ s: r(9, 6, 38, 44, 4) }, { s: 'M28 6V50' }, { s: 'M33.5 25V32' }],
	'fenster-gekippt': [{ s: 'M47 13V10a4 4 0 0 0 -4 -4H13a4 4 0 0 0 -4 4V46a4 4 0 0 0 1.2 2.8' }, { f: 'M10.5 50.500L20.8 17.700C21.4 15.9 22.5 15 24.4 15H50.300C52.5 15 53.5 16.4 52.9 18.500L45.3 47.300C44.7 49.6 43.5 51.2 41 51.200H11.800C10.7 51.2 10.2 51.4 10.5 50.500Z' }],
	'fenster-offen': [{ s: 'M27 6H43a4 4 0 0 1 4 4V46a4 4 0 0 1 -4 4H27' }, { f: 'M9 8.6 C9 6.6 10.3 5.7 12.1 6.3 L27.4 11.6 C28.6 12 29 12.7 29 13.8 V50.4 C29 52.4 27.8 53.2 26 52.6 L10.8 47.4 C9.5 47 9 46.3 9 45 Z' }],
	// ---- Terrassentür: zu, gekippt, offen --------------------------------
	'terrasse-zu': [{ s: r(13, 3.7, 30, 48.6, 4) }, { s: 'M37 25V32' }, { s: 'M8 52.3H48' }],
	'terrasse-gekippt': [{ s: 'M42 11V7.700a4 4 0 0 0 -4 -4H16a4 4 0 0 0 -4 4V48a4 4 0 0 0 0.5 2' }, { f: 'M12.8 52L21.5 16.500C22 14.5 23 13.5 25 13.500H45.800C47.8 13.5 48.8 14.9 48.3 16.900L40.7 49C40.2 51.3 39 52.7 36.8 52.700H13.700C12.8 52.7 12.6 52.8 12.8 52Z' }, { s: 'M41 52.300H48' }],
	'terrasse-offen': [{ s: 'M29 3.7H39a4 4 0 0 1 4 4V52.3' }, { f: 'M13 6.2 C13 4.2 14.3 3.3 16.1 4 L28.6 8.8 C29.8 9.3 30.4 10.1 30.4 11.4 V52 C30.4 54 29.1 54.8 27.3 54.2 L14.8 49.9 C13.5 49.4 13 48.7 13 47.4 Z' }, { s: 'M43 52.3H49' }],
	// ---- Haustür ---------------------------------------------------------
	'tuer-zu': [{ s: r(13, 3.7, 30, 48.6, 4) }, { f: k(36, 29, 2.7) }, { s: 'M8 52.3H48' }],
	'tuer-offen': [{ s: 'M29 3.7H39a4 4 0 0 1 4 4V52.3' }, { f: 'M13 6.2 C13 4.2 14.3 3.3 16.1 4 L28.6 8.8 C29.8 9.3 30.4 10.1 30.4 11.4 V52 C30.4 54 29.1 54.8 27.3 54.2 L14.8 49.9 C13.5 49.4 13 48.7 13 47.4 Z M26 28.6 a2.3 2.3 0 1 0 0.01 0 Z' }, { s: 'M43 52.3H49' }],
	// ---- Garagentor ------------------------------------------------------
	'tor-zu': [{ s: 'M4.5 51.5V21.4c0-1.6 .8-2.7 2.2-3.4L26 7.3c1.4-.7 2.6-.7 4 0L49.3 18c1.4 .7 2.2 1.8 2.2 3.400V51.5' }, { s: 'M13.5 51.500V27.500H42.500V51.5' }, { s: 'M13.5 35.500H42.500M13.5 43.500H42.5' }],
	'tor-offen': [{ s: 'M4.5 51.5V21.4c0-1.6 .8-2.7 2.2-3.4L26 7.3c1.4-.7 2.6-.7 4 0L49.3 18c1.4 .7 2.2 1.8 2.2 3.400V51.5' }, { s: 'M13.5 51.500V27.500H42.500V51.5' }, { f: 'M13.5 27.500H42.500V33.500H13.500Z' }],
	// ---- Rollladen -------------------------------------------------------
	'rollladen-auf': [{ f: r(5, 4, 46, 8.5, 2.5) }, { s: 'M10 12V51.500H46V12' }],
	'rollladen-halb': [{ f: r(5, 4, 46, 8.5, 2.5) }, { s: 'M10 12V51.500H46V12' }, { s: 'M15.5 19H40.500M15.5 26H40.500M15.5 33H40.5' }],
	'rollladen-zu': [{ f: r(5, 4, 46, 8.5, 2.5) }, { s: 'M10 12V51.500H46V12' }, { s: 'M15.5 19H40.500M15.5 26H40.500M15.5 33H40.500M15.5 40H40.500M15.5 46.300H40.5' }],
	/** Von vorn: der Kasten an der Wand, das Tuch und sein Saum. */
	markise: [{ f: r(6, 8, 44, 7.5, 2.5) }, { s: 'M11 15.500L5.5 37H50.500L45 15.5' }, { s: 'M21.7 15.500L19 37M34.3 15.500L37 37' }, { s: 'M5.5 37a5.620 5.620 0 0 0 11.250 0a5.620 5.620 0 0 0 11.250 0a5.620 5.620 0 0 0 11.250 0a5.620 5.620 0 0 0 11.250 0' }],
	// ---- Leuchten --------------------------------------------------------
	'licht-pendel': [{ s: 'M28 3V17' }, { f: 'M28 15.500C40.5 15.5 48.5 24.5 50 35.200C50.2 36.9 49.3 38 47.6 38H8.400C6.7 38 5.8 36.9 6 35.200C7.5 24.5 15.5 15.5 28 15.500Z' }, { f: 'M20 42H36A8 8 0 0 1 20 42Z' }],
	'licht-decke': [{ s: 'M12 7H44' }, { f: 'M10 12.500H46C46 25 38 32 28 32S10 25 10 12.500Z' }, { s: 'M28 39V47M14.5 36L10.5 43M41.5 36L45.5 43' }],
	'licht-steh': [{ f: 'M20.2 4.500H35.800C37 4.5 37.8 5 38.2 6.100L43.3 20.400C43.9 22 43 23 41.4 23H14.600C13 23 12.1 22 12.7 20.400L17.8 6.100C18.2 5 19 4.5 20.2 4.500Z' }, { s: 'M28 24V50.500M18 51.300H38' }],
	'licht-tisch': [{ f: 'M20.2 8H35.800C37 8 37.8 8.5 38.2 9.600L44.3 26.400C44.9 28 44 29 42.4 29H13.600C12 29 11.1 28 11.7 26.400L17.8 9.600C18.2 8.5 19 8 20.2 8Z' }, { s: 'M28 30V45' }, { f: r(16.5, 44, 23, 7, 3.5) }],
	'licht-band': [{ f: r(4, 13, 48, 9, 4.5) }, { s: 'M11 29V34M22.3 29V40M33.7 29V40M45 29V34' }],
	'licht-strahler': [{ s: 'M7 8H49' }, { f: 'M13 12.500H23L25.5 23H10.500ZM33 12.500H43L45.5 23H30.500Z' }, { s: 'M18 30V38M10.5 29L6.5 36M25.5 29L27 33M38 30V38M45.5 29L49.5 36M30.5 29L29 33' }],
	'licht-schrank': [{ s: r(8, 5, 40, 46, 4) }, { s: 'M8 21H48M8 36H48' }, { f: k(28, 13, 2.8) + k(28, 28.5, 2.8) + k(28, 43.5, 2.8) }],
	// ---- Wärme -----------------------------------------------------------
	heizung: [{ s: r(6, 14, 8, 30, 3.5) + r(17.3, 14, 8, 30, 3.5) + r(28.7, 14, 8, 30, 3.5) + r(40, 14, 8, 30, 3.5) }, { s: 'M10 44V50M44 44V50' }],
	warmwasser: [{ s: r(12, 4, 32, 45, 9) }, { f: 'M28 17C33 23.5 35.5 27 35.5 31a7.5 7.5 0 0 1 -15 0C20.5 27 23 23.5 28 17Z' }, { s: 'M19 49V53M37 49V53' }],
	waermepumpe: [{ s: r(4, 9, 48, 36, 5) }, { s: k(21, 27, 11) }, { f: k(21, 27, 2.8) }, { s: 'M21 16V22M31 31L26 29M11.5 32L16.5 29.3' }, { s: 'M39 20H45M39 27H45M39 34H45' }, { s: 'M12 45V50M44 45V50' }],
	// ---- Strom -----------------------------------------------------------
	netz: [{ s: 'M21 52L26 5H30L35 52' }, { s: 'M9 17H47M12.5 28H43.5' }, { s: 'M23.3 38L34.5 48M32.7 38L21.5 48' }, { s: 'M9 17V21.500M47 17V21.500M12.5 28V32.500M43.5 28V32.5' }],
	solar: [{ s: 'M13.8 20H42.200C43.5 20 44.3 20.6 44.6 21.900L51 45.600C51.4 47.3 50.5 48.3 48.9 48.300H7.100C5.5 48.3 4.6 47.3 5 45.600L11.4 21.900C11.7 20.6 12.5 20 13.8 20Z' }, { s: 'M8.7 34H47.300M23 20L20 48M33 20L36 48' }, { s: 'M28 5V11M14 8.500L17 13M42 8.500L39 13' }],
	/** Ein Akku mit Blitz, der Strom hält, wenn keiner kommt. */
	usv: [{ s: r(4, 14, 43, 28, 7) }, { f: r(49.5, 22.5, 4, 11, 1.9) }, { f: 'M19.57 29.8L24.87 29.8L22.07 37.39C21.71 38.36 22.71 38.88 23.35 38.09L31.86 27.44C32.02 27.24 32.1 27.05 32.1 26.84C32.1 26.48 31.83 26.2 31.44 26.2L26.13 26.2L28.94 18.61C29.29 17.64 28.3 17.12 27.66 17.92L19.15 28.56C18.99 28.77 18.9 28.96 18.9 29.16C18.9 29.53 19.18 29.8 19.57 29.8Z' }],
	// ---- Apple TV von oben -----------------------------------------------
	appletv: [{ s: r(4, 4, 48, 48, 12) }, { f: APPLE_TV }],
	// ---- Kamera ----------------------------------------------------------
	'kamera-aus': [{ s: 'M20 14.500H34.500a5 5 0 0 1 5 5V34M36 41.500H9.500a5 5 0 0 1 -5 -5V19.500a5 5 0 0 1 4 -4.8' }, { s: 'M40 25.500L51.5 17.500V38.500L45 34' }, { s: 'M7 5L49 51' }],
	// ---- Bereiche --------------------------------------------------------
	hus: [{ s: 'M7 26.500L25.3 8.600C27 7 29 7 30.7 8.600L49 26.5' }, { s: 'M11 24V46.500C11 49.3 12.7 51 15.5 51H40.500C43.3 51 45 49.3 45 46.500V24' }, { f: r(18, 27.5, 8, 7.5, 1.8) + r(30, 27.5, 8, 7.5, 1.8) + r(18, 38.5, 8, 7.5, 1.8) + r(30, 38.5, 8, 7.5, 1.8) }],
	'hus-voll': [{ f: 'M25 6.500C27 4.8 29 4.8 31 6.500L51.5 24.800C53.3 26.5 52.3 29 50 29H47.500V46.500C47.5 50.5 45 53 41 53H15C11 53 8.5 50.5 8.5 46.500V29H6C3.7 29 2.7 26.5 4.5 24.800ZM19.5 27a2 2 0 0 0 -2 2V33.500a2 2 0 0 0 2 2H24a2 2 0 0 0 2 -2V29a2 2 0 0 0 -2 -2ZM32 27a2 2 0 0 0 -2 2V33.500a2 2 0 0 0 2 2H36.500a2 2 0 0 0 2 -2V29a2 2 0 0 0 -2 -2ZM19.5 39a2 2 0 0 0 -2 2V45.500a2 2 0 0 0 2 2H24a2 2 0 0 0 2 -2V41a2 2 0 0 0 -2 -2ZM32 39a2 2 0 0 0 -2 2V45.500a2 2 0 0 0 2 2H36.500a2 2 0 0 0 2 -2V41a2 2 0 0 0 -2 -2Z' }],
	raeume: [{ s: r(5.5, 5.5, 45, 45, 6) }, { s: 'M5.5 27H31M31 5.500V50.500M31 35H50.5' }],
	'raeume-voll': [{ f: 'M11 3.800H29.300V25.300H3.800V11A7.2 7.2 0 0 1 11 3.800Z M32.7 3.800H45A7.2 7.2 0 0 1 52.2 11V33.300H32.700Z M3.8 28.700H29.300V52.200H11A7.2 7.2 0 0 1 3.8 45Z M32.7 36.700H52.200V45A7.2 7.2 0 0 1 45 52.200H32.700Z' }],
	tueren: [{ s: 'M12.5 51V9A5 5 0 0 1 17.5 4H38.500A5 5 0 0 1 43.5 9V51' }, { s: 'M6 51.500H50' }, { f: k(35.5, 29, 2.9) }],
	'tueren-voll': [{ f: 'M17.5 2.300H38.500A6.7 6.7 0 0 1 45.2 9V49.800H48.500a1.7 1.7 0 0 1 0 3.400H7.500a1.7 1.7 0 0 1 0 -3.400H10.800V9A6.7 6.7 0 0 1 17.5 2.300ZM35.5 25.600a3.4 3.4 0 1 0 0.010 0Z' }],
	waschmaschine: [{ f: r(7, 3, 42, 50, 7) + k(15, 11, 3) + r(30, 9, 13, 4) + k(28, 34, 14) + k(28, 34, 8) }],
	trockner: [{ f: r(7, 3, 42, 50, 7) + k(15, 11, 3) + r(30, 9, 13, 4) + k(28, 34, 14) + r(20, 27, 4, 14) + r(26, 27, 4, 14) + r(32, 27, 4, 14) }],
	spuelmaschine: [{ f: r(7, 3, 42, 50, 7) + r(13, 9, 30, 5) + r(14, 21, 6, 24, 3) + r(25, 21, 6, 24, 3) + r(36, 21, 6, 24, 3) }],
	backofen: [{ f: r(7, 3, 42, 50, 7) + k(15, 11, 3) + k(24, 11, 3) + r(31, 9, 12, 4) + r(13, 19, 30, 4) + r(13, 27, 30, 19, 3) }],
	kaffee: [{ f: 'M7 22H40V36C40 44 33 48 23.5 48S7 44 7 36ZM40 25C55 23 55 42 39 41L39.5 36C48 37 48 29 40 30Z' + r(14, 5, 5, 13, 2.5) + r(27, 5, 5, 13, 2.5) + r(5, 50, 38, 4) }],
	/** Ein Trinkbrunnen für Tiere. */
	napf: [{ f: 'M4.8 33.500H51.200C52.8 33.5 53.7 34.7 53.3 36.200L50.1 47.900C49.3 50.7 47.3 52.2 44.4 52.200H11.600C8.7 52.2 6.7 50.7 5.9 47.900L2.7 36.200C2.3 34.7 3.2 33.5 4.8 33.500Z' }, { f: 'M28 3.500C32.88 10.25 35.88 15.74 35.88 20.62a7.88 7.88 0 0 1 -15.75 0C20.12 15.74 23.12 10.25 28 3.500Z' }],
	/** Vor dem Namen eines Autos, statt „Tank“ zu schreiben. */
	zapfsaeule: [{ f: 'M15.5 3.700H29.500A5.5 5.5 0 0 1 35 9.200V50H10V9.200A5.5 5.5 0 0 1 15.5 3.700Z' + r(15, 9.5, 15, 12.5, 2) }, { s: 'M6.2 51.300H38.8' }, { s: 'M35 29.500H37.300A4.2 4.2 0 0 1 41.5 33.700V41.500A4.2 4.2 0 0 0 49.9 41.500V20.800C49.9 19.4 49.4 18.2 48.4 17.200L41 9.8' }],
	/** Von oben, wie im Grundriss: vorn rund, hinten die Räder. */
	maeher: [{ s: 'M18 45H38C40.5 45 42 43.5 42 41V25C42 16 36 10 28 10S14 16 14 25V41C14 43.5 15.5 45 18 45Z' }, { s: 'M21 21C22.6 17.8 25 16.2 28 16.2S33.4 17.8 35 21' }, { f: r(5.7, 31, 5.5, 14, 2.7) + r(44.8, 31, 5.5, 14, 2.7) }, { f: k(28, 33.5, 5) }],
	/** Auch von oben: rund, vorn der Stoßfänger, in der Mitte der Knopf. */
	sauger: [{ s: k(28, 28, 22) }, { s: 'M14.6 22.5A14.500 14.500 0 0 1 41.4 22.5' }, { f: k(28, 32, 5) }],
	ventilator: [{ f: 'M26.5 22.500C15 19 15 4 27 3.800C37 3.6 37.5 14 31.6 22.800ZM33.51 29.450C42.29 21.24 55.28 28.74 49.46 39.230C44.63 47.99 35.37 43.23 30.7 33.720ZM23.99 32.050C26.71 43.76 13.72 51.26 7.54 40.970C2.37 32.41 11.13 26.77 21.7 27.480Z' }, { f: k(28, 28, 3.6) }],
	befeuchter: [{ s: r(11, 21, 34, 31, 7) }, { f: 'M28 27.500C31.7 32.4 33.7 35.4 33.7 38.400a5.7 5.7 0 0 1 -11.400 0C22.3 35.4 24.3 32.4 28 27.500Z' }, { s: 'M18 14.500C15.5 11.5 20.5 8.5 18 5.500M28 14.500C25.5 11.5 30.5 8.5 28 5.500M38 14.500C35.5 11.5 40.5 8.5 38 5.500' }]
};
/** Eigene Zeichnungen mit gefüllter Fassung für den gewählten Tab. */
const PAARE: Record<string, [strich: string, gefuellt: string]> = { jetzt: ['hus', 'hus-voll'], raeume: ['raeume', 'raeume-voll'], tueren: ['tueren', 'tueren-voll'] };

/**
 * Ein Symbol als Text für die erzeugte Datei: der Pfad auf zwei
 * Nachkommastellen und ohne Leerraum. Die wenigen Symbole, die
 * Framework7 selbst gezeichnet hat (Haken, Keule), sind in ihrer Datei
 * verschoben und füllen teils nach der Regel „evenodd“ – beides kommt
 * dann als Objekt mit.
 */
async function symbol(angabe: string): Promise<string> {
	const [name, art] = angabe.split('/');
	const antwort = await fetch(`${QUELLE}${name}.svg`);
	if (!antwort.ok) throw new Error(`${name}: ${antwort.status}`);
	const svg = await antwort.text();
	if (!svg.includes('viewBox="0 0 56 56"')) throw new Error(`${name}: anderes Raster als 56 × 56`);
	const pfade = [...svg.matchAll(/<path\b([^>]*?)\sd="([^"]+)"([^>]*)>/g)];
	if (pfade.length !== 1) throw new Error(`${name}: ${pfade.length} Pfade statt einem`);
	const merkmale = `${pfade[0][1]} ${pfade[0][3]}`;
	const fremd = merkmale.replace(/fill-rule="evenodd"|transform="translate\([^)]*\)"|\//g, '').trim();
	if (fremd || /<g\b/.test(svg)) throw new Error(`${name}: unbekannter Aufbau (${fremd || 'Gruppe'})`);

	const d = pfade[0][2]
		.replace(/-?\d+\.\d+/g, (z) => String(Number(Number(z).toFixed(2))))
		.replace(/\s*([A-Za-z,])\s*/g, '$1')
		.replace(/\s+/g, ' ')
		.trim();
	const versatz = merkmale.match(/transform="translate\(([-\d.]+)[ ,]+([-\d.]+)\)"/);
	const gerade = merkmale.includes('fill-rule="evenodd"');
	if (!versatz && !gerade && !art) return `'${d}'`;
	const teile = [`d: '${d}'`];
	if (versatz) teile.push(`versatz: [${Number(versatz[1])}, ${Number(versatz[2])}]`);
	if (art === 'umriss') teile.push(`umriss: ${STRICH}`);
	else if (gerade) teile.push('gerade: true');
	return `{ ${teile.join(', ')} }`;
}

const zeilen: string[] = [];
for (const [name, [strich, gefuellt]] of Object.entries(SYMBOLE)) {
	const schluessel = /^[a-z]+$/.test(name) ? name : `'${name}'`;
	zeilen.push(`\t// ${strich}${gefuellt ? `, ${gefuellt}` : ''}`);
	zeilen.push(
		gefuellt
			? `\t${schluessel}: { strich: ${await symbol(strich)}, gefuellt: ${await symbol(gefuellt)} },`
			: `\t${schluessel}: { strich: ${await symbol(strich)} },`
	);
}

const teile = (name: string) => JSON.stringify(EIGENE[name].map((x) => (x.s !== undefined ? { d: x.s, umriss: STRICH } : { d: x.f, gerade: true }))).replace(/"([a-z]+)":/g, '$1: ').replaceAll('"', "'");
const gepaart = new Set(Object.values(PAARE).flat());
zeilen.push('\t// eigene Zeichnungen');
for (const [name, [strich, gefuellt]] of Object.entries(PAARE)) zeilen.push(`\t${name}: { strich: ${teile(strich)}, gefuellt: ${teile(gefuellt)} },`);
for (const name of Object.keys(EIGENE)) if (!gepaart.has(name)) zeilen.push(`\t${/^[a-z]+$/.test(name) ? name : `'${name}'`}: { strich: ${teile(name)} },`);

const datei = `/**
 * Symbole aus Framework7 Icons ${FASSUNG}, je Symbol ein Pfad im Raster
 * 56 × 56. ERZEUGT von \`werkzeuge/symbole.ts\` – nicht von Hand ändern,
 * sondern dort eine Zeile eintragen und neu erzeugen.
 *
 * Framework7 Icons, https://github.com/framework7io/framework7-icons
 *
 * The MIT License (MIT)
 *
 * Copyright (c) 2016 Vladimir Kharlampidi
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of
 * this software and associated documentation files (the "Software"), to deal in
 * the Software without restriction, including without limitation the rights to
 * use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 * the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
 * FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 * COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
 * IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
 * CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
/**
 * Meist nur der Pfad. Verschobene oder nach „evenodd“ gefüllte Symbole
 * bringen das mit; \`umriss\` zeichnet den Pfad als Linie dieser Stärke
 * statt als Fläche. Eigene Zeichnungen bestehen aus mehreren Teilen.
 */
type Teil = { d: string; versatz?: [number, number]; gerade?: true; umriss?: number };
export type Symbolpfad = string | Teil | Teil[];

export const SYMBOLE = {
${zeilen.join('\n')}
} satisfies Record<string, { strich: Symbolpfad; gefuellt?: Symbolpfad }>;

export type Symbolname = keyof typeof SYMBOLE;
`;

writeFileSync(new URL('../src/lib/symbole.ts', import.meta.url), datei);
console.log(`${Object.keys(SYMBOLE).length + Object.keys(EIGENE).length} Symbole, ${Math.round(datei.length / 1024)} kB`);
