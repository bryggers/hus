/**
 * Aus den Registern und Zuständen von Home Assistant wird der Bauplan des
 * Hauses: Etagen, Räume und Geräte. Das meiste erkennt Hus selbst, damit
 * ein Haus ohne Einrichtung etwas zeigt; was in den Tabellen `geraet` und
 * `raum` steht, geht vor. Rein und getestet (tests/modell.test.ts).
 */
import { behang_von } from '#lib/behang';
import { hat_regel } from '#lib/durchgang';
import { in_watt } from '#lib/einheit';
import { antrieb_klar } from '#lib/einstellungen';
import { hoehe_von, OHNE_HOEHE, wohin } from '#lib/etagen';
import type { Art, Etage, Geraet, Kontakt, Raum, Stellung } from '#lib/haus';
import { NACH_TAGEN } from '#lib/kontakt';
import { GRENZEN } from '#lib/leuchten';
import { MELDER, melder_text } from '#lib/melder';
import { art_nach_symbol, art_von, type Zimmerart } from '#lib/moebel';
import { ist_platz, ist_radius } from '#lib/musik';
import { kann_pflege } from '#lib/pflege';
import { als_weiss } from '#lib/raumlicht';
import { tuername } from '#lib/riegel';
import type { Saugt } from '#lib/sauger';
import { fremdes_wort, lage } from '#lib/selbst';
import type { GeraetAbweichung, GeraetAngaben, RaumAbweichung } from '../db/schema';
import { kennt_tage } from '../wetterquelle';
import { an_einem_geraet, antrieb_erkennen, fernseher_rang, ist_apple_tv, ist_fernseher, ist_lampengruppe, ist_sauger, klasse_sagt_etwas, klingt_nach_innentuer, klingt_nach_oeffner, kontakt_klingt, meint_den_raum, melderart, meldet_schaden, nicht_am_haus, nur_licht, sagt_nur_weiter, type Antriebsart, type Erkannt } from './erkennen';
import { ueberfaellig, zuletzt_gesehen } from './meldepause';
import { musik_lesen } from './musik';
import { laut_hersteller } from './leuchtmittel';
import { lamellen, lamellen_stopp, mit_enden, nur_lamellen } from './lamellen';

export type HaZustand = { state: string; attributes: Record<string, unknown>; seit: number; /** last_reported und Zeitpunkt der Abfrage, beide in Sekunden. */ bericht?: { um: number; geprueft: number } };

export type Register = {
	/** In welcher Sprache Home Assistant läuft. So heißen dort meist auch die Geräte. */
	sprache?: string;
	fahrenheit?: true;
	bereiche: { area_id: string; name: string; floor_id?: string | null; temperature_entity_id?: string | null; humidity_entity_id?: string | null; icon?: string | null }[];
	etagen: { floor_id: string; name: string; level?: number | null }[];
	geraete: { id: string; area_id?: string | null; name?: string | null; name_by_user?: string | null; manufacturer?: string | null; model?: string | null; model_id?: string | null; identifiers?: string[][]; /** `service`: gar kein Gerät, etwa ein Wetterdienst. */ entry_type?: string | null; disabled_by?: string | null }[];
	entities: {
		/** Ihre Nummer. Sie bleibt, wenn jemand die Entity umbenennt (umbenannt.ts). */
		id?: string;
		entity_id: string;
		/** Wie jemand sie dort genannt hat. */
		name?: string | null;
		area_id?: string | null;
		device_id?: string | null;
		platform?: string;
		/** Womit ihre Integration sie benennt, in jeder Sprache gleich. */
		translation_key?: string | null;
		config_entry_id?: string | null;
		entity_category?: string | null;
		hidden_by?: string | null;
		disabled_by?: string | null;
		/** Ein Schloss, zu dem dort kein Standardcode steht. */
		ohne_code?: true;
		/** Jemand lässt dort einen Schalter als Licht, Schloss oder Abdeckung anzeigen: Das hier ist sie, und das der Schalter. */
		steht_fuer?: string;
	}[];
};

export type Abweichungen = { geraete: Map<string, GeraetAbweichung>; raeume: Map<string, RaumAbweichung>; /** Was Hus davor selbst erkannt hat (`Bauplan.erkannt`). */ erkannt?: Erkanntes; /** Was für ein Zimmer das ist, wo es jemand im Grundriss gesagt hat. */ zimmer?: Readonly<Record<string, Zimmerart>> };
/** Entity → was Hus an Name oder Raum gesehen hat und welche Klasse sie da hatte: `tor:shutter`, `markise:`. `schalter:` öffnet wohl eine Tür. */
export type Erkanntes = ReadonlyMap<string, string>;

/** Was am selben Griff noch sagt, ob es zu ist: Mancher meldet sich doppelt, mit drei Stellungen und als Kontakt. */
type Doppelt = (id: string) => readonly string[];
type Kontakte = {
	id: string;
	name?: string;
	innen?: true;
	griff?: string;
	doppelt: Doppelt;
	/** Der Sensor für „zuletzt gesehen“ am jeweiligen Gerät, auch in einer Gruppe. */
	gesehen?: ReadonlyMap<string, string>;
	tage?: number;
};

/** Alles an einem Gerät, was sich nicht mit dem Zustand ändert. */
export type Def = Pick<Geraet, 'id' | 'art' | 'name' | 'lang' | 'raum' | 'symbol' | 'rang' | 'form' | 'behang' | 'innen' | 'nur_weg' | 'tuer' | 'zweck' | 'leise' | 'freigabe' | 'schalter' | 'oben' | 'platz' | 'radius' | 'dosiert' | 'fahrenheit' | 'melder' | 'weitergesagt' | 'ohne_fernbedienung'> & { fern?: Fern; begleiter?: Begleiter; /** Woran Hus merkt, dass ein Thermostat heizt, wenn es selbst nichts sagt (`angaben.heizt`, `heizt_ab`). */ heizsensor?: { entity: string; ab?: number; ort?: string }; /** So viele Stunden ohne Pause sind zu lange (`angaben.dauerlauf`). */ dauerlauf?: number; /** Ist das aus, ruht es (`angaben.nur_wenn`). */ nur_wenn?: string; /** Wer sagt, ob es zu ist: an einer Öffnung sie selbst, am Tor der Torkontakt, an Schloss und Rollladen die Tür davor (`tuer`), wie die heißt und ob sie eine Innentür ist. */ kontakte?: Kontakte; /** Ein Schloss, für das in Home Assistant kein Standardcode steht. */ ohne_code?: true; /** Ein Mähroboter, dessen Integration auch seine Karte schickt (dreame.ts). */ dreame?: true; /** Welches Gerät in Pleje dasselbe ist, `false`: keins (pflege.ts). */ pflege?: number | false; /** Hier legen Boten Pakete ab, und was dabei aufgeht (lib/abwesend.ts). */ paket?: string; paket_tuer?: string; /** Woran Hus merkt, dass eine Kamera eine Person sieht, und wo das ist. */ person?: { entity: string; ort?: string } };

/** Was zu einem Apple TV gehört: die Fernbedienung, ob ein Textfeld wartet, und der Eintrag, über den Text geht. */
export type Fern = { remote: string; tastatur: string | null; eintrag: string | null };

/** Was etwas über die Maschine hinter einem Schalter verrät, etwa eine Pumpe: ob sie arbeitet, was sie zieht, ob sie sich abgeschaltet hat, und welches Programm sie durchläuft. */
export type Begleiter = Pick<GeraetAngaben, 'musik_assistant' | 'laeuft' | 'leistung' | 'stoerung' | 'programm' | 'fertig_um' | 'zuletzt' | 'liter' | 'wartet' | 'ladung' | 'rest' | 'aus_um'>;

/** Für die Einstellungen eines Raums: auch, was gerade nicht gezeigt wird. */
export type Kandidat = {
	/** Bei eigener Wahl zum Zurückstellen im Geräteblatt. */
	symbol_vorschlag?: string;
	eigenes_symbol?: string;
	rang?: number;
	id: string;
	art: Art;
	name: string;
	ha_name: string;
	raum: string | null;
	sichtbar: boolean;
	/** Eine Klimaanlage, keine Heizung. */
	kuehlt?: true;
	/** Jemand hat es in Hus ausgeblendet. Danach fragt Hus nicht noch einmal. */
	abgelehnt?: true;
	/** Eingeblendet, aber gerade nicht zu sehen (`nur_wenn`). */
	ruht?: true;
	/** Eine Person, von der Home Assistant nie weiß, wo sie ist. */
	ohne_ort?: true;
	/** Fehlt in Hus nur, weil Home Assistant keinen Bereich dafür nennt. */
	ohne_raum?: true;
	/** Tür oder Fenster, auch mit Antrieb. */
	form?: Geraet['form'];
	behang?: Geraet['behang'];
	/** Ein Tor mit einem einzelnen Antrieb kann seinen Stand von einem Kontakt bekommen. */
	einzelnes_tor?: true;
	/** Ein Antrieb: was er ist, und woran Hus das sieht. `gesagt`: Jemand hat es in Hus eingestellt. `gruppe`: Er steckt in einer Torgruppe. `erkannt`: was er ohne das wäre. `klasse`: wie Home Assistant ihn nennt, bei `relais` heißt dort jeder so. */
	antrieb?: { ist: Antriebsart; weil?: Erkannt['weil'] | 'gesagt' | 'gruppe' | 'schalter'; erkannt: Erkannt; klasse?: string; relais?: true };
	/** Schalter, Skript, Szene: fragt nach Face ID. `vermutet`: Das täte es auch, ohne dass es jemand eingestellt hat, bei `frueher` nur noch, weil es einmal nach Türöffner klang. */
	freigabe?: true;
	vermutet?: true;
	frueher?: true;
	/** Eine Szene oder Gruppe: was darin nur mit Face ID geht. Dann fragt sie auch, egal, was für sie selbst eingestellt ist. */
	darin?: { id: string; name: string; raum: string | null };
	/** Ein Schloss, Rollladen oder Tor und der Kontakt dazu. `false`: Jemand will keine. */
	tuer?: string | false;
	/** Der sichtbare Griff, der denselben Kontakt schon anzeigt. */
	griff?: string;
	/** Eine Innentür, hat jemand gesagt. */
	innen?: true;
	/** Warum Hus es von selbst nicht zeigt. `dort`: Home Assistant blendet es aus oder führt es unter Diagnose. `ersetzt`: Dafür steht schon etwas anderes da, der Griff am selben Gerät oder eine Gruppe. `fremd`: Es gehört zu einem Auto, einem Kühlschrank oder etwas anderem, durch das niemand ins Haus kommt. */
	verborgen?: 'dort' | 'ersetzt' | 'fremd';
	/** Eine Tür, die wohl nur in ein anderes Zimmer führt. Hus fragt danach, bis jemand antwortet. */
	wohl_innen?: true;
	/** Ein Kontakt, dem in Home Assistant die Klasse fehlt. Hus zeigt ihn erst auf Wunsch. Klingt sein Name nach Tür oder Fenster, steht hier, wonach. */
	ohne_klasse?: Geraet['form'] | true;
	/** Die Tür an einem Kühlschrank, einem Schrank oder am Briefkasten. Das sieht Hus am Namen oder am Modell, und zeigen soll es sie nur auf Wunsch. */
	am_geraet?: true;
	/** Rauch, Wasser, Gas: was der Melder meldet. */
	melder?: Geraet['melder'];
};

type Raumfuehler = { temperatur: string | null; feuchte: string | null };
export type Messstelle = { id: string; was: keyof Raumfuehler; raum: string | null };

export type Bauplan = {
	etagen: Etage[];
	raeume: Raum[];
	/** Woher Temperatur und Feuchte eines Raums kommen, und woher sie kämen, wäre in Hus nichts gewählt. */
	fuehler: Map<string, Raumfuehler & { von_selbst: Raumfuehler }>;
	/** Alles, was dafür zur Wahl steht. */
	messstellen: Messstelle[];
	geraete: Map<string, Def>;
	kandidaten: Kandidat[];
	/** Gibt diese Entity Einlass, auch als Gruppe? Sieht bei jedem Aufruf in die Zustände. */
	einlass: (id: string) => boolean;
	/** Nur einzeln freigegebene Geräte dürfen vom Tablet aus schalten. */
	einzeln: (id: string) => boolean;
	/** Was Hus selbst als Tor, Fenster, Markise oder Türöffner erkannt hat und wozu niemand etwas gesagt hat, auch Skripte, die an so etwas kommen. Das nächste Mal gilt es weiter, auch wenn es dann anders heißt. */
	erkannt: Erkanntes;
	/** Was dafür außerdem zu hören ist, auch wenn Hus es nicht zeigt: jeder Antrieb, jede Gruppe aus Antrieben, Schaltern oder Kontakten und was hinter einer steckt. */
	wachsam: string[];
	/** Woran hängt, ob ein Gerät überhaupt zu sehen ist (`nur_wenn`). */
	bedingungen: ReadonlySet<string>;
	/** Lampe oder Leuchtmittel → Lumen laut Hersteller. Was fehlt, weiß niemand. */
	lumen: ReadonlyMap<string, number>;
};

/** So sieht eine Kennung in Home Assistant aus (dort `core.py › valid_entity_id`). Steht in einer Anfrage eine andere, lehnt es die ganze ab. */
export const ENTITY = /^(?!.+__)(?!_)[\da-z_]+(?<!_)\.(?!_)[\da-z_]+(?<!_)$/;
const domain = (id: string) => id.slice(0, id.indexOf('.'));
const text = (w: unknown) => (typeof w === 'string' && w ? w : null);
const zahl = (w: unknown) => {
	const n = typeof w === 'number' ? w : typeof w === 'string' && w.trim() !== '' ? Number(w) : NaN;
	return Number.isFinite(n) ? n : null;
};
export const mitglieder = (z: HaZustand | undefined): string[] => {
	const m = z?.attributes.entity_id ?? z?.attributes.group_entities;
	return Array.isArray(m) ? m.map(String) : [];
};
/**
 * Fällt eine ganze Gruppe aus, nennt Home Assistant ihre Mitglieder nicht mehr. Es sind
 * noch dieselben: Sonst wäre die Torgruppe solange ein Rollladen, und „Alles zu“
 * übersähe sie.
 */
export function mit_mitgliedern(z: HaZustand, vorher: HaZustand | undefined): HaZustand {
	const m = z.state === 'unavailable' && !mitglieder(z).length ? mitglieder(vorher) : [];
	return m.length ? { ...z, attributes: { ...z.attributes, entity_id: m } } : z;
}
/** Wo jemand nachliest, was Home Assistant zu einer Entity sagt. */
type Sicht = Pick<ReadonlyMap<string, HaZustand>, 'get'>;
/** Was hinter einer Entity steckt, durch Gruppen hindurch. Ohne Mitglieder sie selbst. */
export function einzelne(id: string, zustaende: Sicht, gesehen = new Set<string>()): string[] {
	if (gesehen.has(id)) return [];
	gesehen.add(id);
	const m = mitglieder(zustaende.get(id));
	return m.length ? m.flatMap((x) => einzelne(x, zustaende, gesehen)) : [id];
}
/** Wie ein Rollladen dasteht. Bei einer Gruppe steht dabei, wo ihre Lamellen offen sind. */
export function antrieb_zustand(id: string, zustaende: Sicht): HaZustand | undefined {
	const teile = einzelne(id, zustaende);
	return mit_enden(zustaende.get(id), teile[0] === id ? [] : teile.map((x) => zustaende.get(x)));
}
/** Sie selbst und alles dahinter, auch die Gruppen dazwischen. Bei Kontakten zählt jeder: Sagt eine innere Gruppe „offen“, ist die Tür nicht zu. */
export function mit_allem(id: string, zustaende: Sicht, gesehen = new Set<string>()): string[] {
	if (gesehen.has(id)) return [];
	gesehen.add(id);
	return [id, ...mitglieder(zustaende.get(id)).flatMap((x) => mit_allem(x, zustaende, gesehen))];
}
/** Meldet sich nicht. Auch, was eine Gruppe noch nennt und es gerade gar nicht gibt: Vielleicht stand es eben noch offen. Wer etwas abbaut, nimmt es aus der Gruppe. */
export const schweigt = (z: HaZustand | undefined) => !z || z.state === 'unavailable' || z.state === 'unknown';
/** Home Assistant nimmt den Stand nur an (`assumed_state`): Es weiß, was es zuletzt schickte, und nicht, ob jemand am Handsender war. Bedienen lässt es sich trotzdem, auch wenn der Stand „unknown“ heißt. */
export const angenommen = (z: HaZustand | undefined) => z?.attributes.assumed_state === true && z.state !== 'unavailable';
/** Auch als Gruppe. Für Antriebe und Lampen gibt Home Assistant es an sie weiter, für Schlösser nicht: Da hieße sie „locked“, und von einem Riegel darin weiß es niemand. */
export const nimmt_an = (id: string, zustaende: Sicht) => angenommen(zustaende.get(id)) || (domain(id) === 'lock' && einzelne(id, zustaende).some((x) => angenommen(zustaende.get(x))));
/**
 * Welche dieser Antriebe da sind, ohne dass jemand weiß, wie sie stehen: Home Assistant nimmt es nur an oder sagt „unknown“, manchmal für
 * immer, wenn am Tor kein Kontakt sitzt. Bedienen lassen sie sich. Weiß es in einer Gruppe wenigstens einer, zählt „unknown“ daneben als
 * Schweigen: Dann schließt „Zu“ den offenen und lässt den anderen in Ruhe, statt nach Face ID zu fragen.
 */
export function ungewisse(ids: string[], zustaende: Sicht): ReadonlySet<string> {
	const alle = ids.every((x) => angenommen(zustaende.get(x)) || (domain(x) === 'cover' && zustaende.get(x)?.state === 'unknown'));
	return new Set(alle ? ids : ids.filter((x) => angenommen(zustaende.get(x))));
}
/** Kann das Gerät das? Nennt Home Assistant nichts, gilt ja. */
const kann = (at: Record<string, unknown>, was: number) => typeof at.supported_features !== 'number' || (at.supported_features & was) !== 0;
/** `CoverEntityFeature.SET_POSITION` und `STOP`. */
const [KANN_STELLUNG, KANN_STOPP] = [4, 8];
/** `TURN_ON` und `TURN_OFF`, bei Klimaanlagen und bei Fernsehern. Und `VacuumEntityFeature.START` und `RETURN_HOME`. */
const [KLIMA_AN, KLIMA_AUS, TV_AN, TV_AUS, SAUGER_LOS, SAUGER_HEIM] = [256, 128, 128, 256, 8192, 16];
export const kann_stopp = (z: HaZustand | undefined) => !z || (nur_lamellen(z) ? lamellen_stopp(z) : kann(z.attributes, KANN_STOPP));

/* ------------------------------------------------------------------ */
/* Erkennen                                                             */
/* ------------------------------------------------------------------ */

const OEFFNUNG = new Set(['door', 'window', 'opening', 'garage_door']);

/** Ein Griff, der drei Stellungen meldet (Homematic und andere). */
const drei_stellungen = (z: HaZustand) => {
	const o = z.attributes.options;
	return Array.isArray(o) && o.includes('closed') && o.includes('open') && (o.includes('tilted') || o.includes('tilt'));
};
/** Sagt Home Assistant, was in einer Szene steckt? Nur seine eigenen tun das. */
const nennt_mitglieder = (z: HaZustand) => Array.isArray(z.attributes.entity_id);

/** `MediaPlayerEntityFeature.SELECT_SOURCE`: Apps starten. HomePods kommen aus derselben Integration, können das aber nicht. */
const KANN_APPS = 2048;

/** Für Hus ist ein Fenster mit Antrieb ein Tor in der Form eines Fensters: Es öffnet nur mit Face ID, zählt für „Alles zu“ und fährt nie mit den Rollläden mit. */
const als_art = (ist: Antriebsart): Art => (ist === 'fenster' ? 'tor' : ist);
const kennung = (id: string) => id.slice(id.indexOf('.') + 1);

/** `antrieb`: was jemand eingestellt hat oder Raum und Name dazu sagen, sonst zählt nur, was Home Assistant nennt. `modell`: wie es im Geräteregister steht. */
export function erkennen(id: string, z: HaZustand, platform?: string, antrieb?: Antriebsart, modell?: string | null): Art | null {
	const klasse = text(z.attributes.device_class);
	switch (domain(id)) {
		case 'light':
			return 'licht';
		case 'cover':
			return als_art(antrieb ?? antrieb_erkennen({ klasse, platform, namen: [text(z.attributes.friendly_name), kennung(id)], gruppe: mitglieder(z).length > 0 }).ist);
		case 'lock':
			return 'schloss';
		case 'climate':
			return 'klima';
		case 'person':
			return 'person';
		case 'lawn_mower':
			return 'maeher';
		case 'scene':
			return 'szene';
		case 'media_player':
			if (platform === 'apple_tv' && /^HomePod\b/i.test(modell ?? '')) return 'homepod';
			return (platform === 'apple_tv' ? ist_apple_tv(modell, (Number(z.attributes.supported_features) & KANN_APPS) !== 0) : ist_fernseher(klasse, platform)) ? 'tv' : null;
		case 'vacuum':
			return ist_sauger(platform) ? 'sauger' : null;
		case 'alarm_control_panel':
			return 'melder';
		case 'binary_sensor':
			return klasse && OEFFNUNG.has(klasse) ? 'oeffnung' : melderart(klasse) && meldet_schaden(klasse, [text(z.attributes.friendly_name), kennung(id)]) ? 'melder' : null;
		case 'sensor':
			return drei_stellungen(z) ? 'oeffnung' : null;
		default:
			// Schalter, Skripte und Kalender gibt es zu viele, und ob Hus Kameras zeigt, entscheidet der Haushalt: nur, was jemand ausgewählt hat.
			return null;
	}
}

/** Was ein Antrieb sein kann, auch als Gruppe. */
const antrieb = (id: string) => domain(id) === 'cover' || domain(id) === 'group';

/** Gibt etwas für sich Einlass, abgesehen von dem, was darin steckt? Der Bauplan weiß mehr, etwa welcher Schalter nur mit Face ID geht. */
type Selbst = (id: string, z: HaZustand | undefined) => boolean;
const von_haus_aus: Selbst = (id, z) => domain(id) === 'lock' || domain(id) === 'alarm_control_panel' || (!!z && erkennen(id, z) === 'tor');
/** Es selbst oder etwas darin. */
const einlass_darin = (id: string, zustaende: Sicht, selbst: Selbst) => mit_allem(id, zustaende).some((x) => selbst(x, zustaende.get(x)));

/**
 * Kommt man damit hinein: Schloss, Tor, Tür mit Antrieb, Alarmanlage? Auch über Gruppen, und zwar in beide Richtungen: Eine
 * Gruppe aus Home Assistant sagt nicht, dass ein Garagentor darunter ist, und ein Antrieb nicht, dass erst seine Gruppe eins
 * ist. Steckt dagegen nur irgendwo daneben ein Tor, bleibt der Rollladen in so einer Gruppe einer.
 */
export function gibt_einlass(id: string, zustaende: ReadonlyMap<string, HaZustand>, selbst = von_haus_aus, darueber = gruppen_mit): boolean {
	if (einlass_darin(id, zustaende, selbst)) return true;
	const l = mit_allem(id, zustaende).filter(antrieb);
	if (!l.length) return false;
	const gruppen = darueber(zustaende);
	for (const x of l) l.push(...(gruppen.get(x) ?? []).filter((g) => !l.includes(g)));
	return l.some((x) => selbst(x, zustaende.get(x)));
}
/** Zu jedem Antrieb die Gruppen, die ihn nennen. */
function gruppen_mit(zustaende: ReadonlyMap<string, HaZustand>): Map<string, string[]> {
	const r = new Map<string, string[]>();
	for (const [id, z] of zustaende) if (antrieb(id)) for (const x of mitglieder(z)) r.set(x, [...(r.get(x) ?? []), id]);
	return r;
}

/** Eine Person, der in Home Assistant kein Gerät zugeordnet ist. Wo sie ist, erfährt dort niemand: „unbekannt“ stünde für immer da, und „Keiner zu Hause“ nie. */
const ohne_ort = (z: HaZustand | undefined) => Array.isArray(z?.attributes.device_trackers) && !z.attributes.device_trackers.length;

/** Woran sich zeigt, dass eine Entity jetzt etwas anderes ist: neue Mitglieder, eine andere Klasse, ein anderer Name an einem Antrieb, das erste Handy einer Person. */
export const merkmal = (z: HaZustand | undefined, id = ''): string => `${mitglieder(z).join()}|${text(z?.attributes.device_class) ?? ''}${antrieb(id) ? `|${text(z?.attributes.friendly_name) ?? ''}` : ''}${ohne_ort(z) ? '|ohne' : ''}`;

/**
 * Was eine Entity kann, wo daran hängt, was sie für Hus ist: Apps starten, kühlen, drei Stellungen melden, ganze Tage vorhersagen. Das ändert
 * sich auch im Betrieb: Ein Apple TV sagt erst, wenn er verbunden ist, dass er Apps hat, und bis dahin sieht er aus wie ein HomePod. Mancher
 * Fernseher lässt sich nur einschalten, solange er an ist, und dann steht vielleicht besser sein zweiter Eintrag da (`fernseher_rang`). Aus dem
 * Register erfährt es Hus nicht (register.ts). Wer etwas Neues an `supported_features` oder `capabilities` erkennt, trägt es hier ein, und was Hus
 * bis dahin nicht zeigt, dazu bei `wachsam`.
 */
export function koennen(z: HaZustand | undefined, id: string): boolean | number {
	if (!z) return false;
	switch (domain(id)) {
		case 'media_player':
			return Number(z.attributes.supported_features) & (KANN_APPS | TV_AN | TV_AUS);
		case 'climate':
			return kann_kuehlen(z.attributes);
		case 'sensor':
			return drei_stellungen(z);
		case 'weather':
			return kennt_tage(z);
		default:
			return false;
	}
}

/** So meldet sich ein Griff, der nicht dazusagt, was er sonst noch melden könnte. */
const WIE_EIN_GRIFF = new Set(['closed', 'open', 'tilt', 'tilted']);
/** Was sich auswählen lässt, obwohl Hus es nicht von selbst zeigt. Ein Kontakt ohne Klasse kann eine Tür sein, aber auch alles andere, und ein Chromecast an einem Fernseher hängen oder ein Bildschirm in der Küche sein. */
export function waehlbar(id: string, z?: HaZustand, platform?: string): Art | null {
	const klasse = text(z?.attributes.device_class);
	switch (domain(id)) {
		case 'switch':
		case 'input_boolean':
		case 'fan':
		case 'humidifier':
			return 'schalter';
		case 'script':
			return 'szene';
		case 'calendar':
			return 'kalender';
		case 'camera':
			return 'kamera';
		case 'valve':
			return 'ventil';
		case 'binary_sensor':
			return z && !klasse ? 'oeffnung' : melderart(klasse) ? 'melder' : null;
		case 'media_player':
			return z && !klasse && platform === 'cast' ? 'tv' : null;
		case 'sensor':
			return z && WIE_EIN_GRIFF.has(z.state) ? 'oeffnung' : null;
		default:
			return null;
	}
}

/** „Nur mit Face ID“ gibt es an Schaltern, Skripten und Szenen. An einer Lampe sperrte es „Licht aus“ im ganzen Haus. */
export function kann_freigabe(id: string, art: string | null | undefined): boolean {
	const x = art ?? waehlbar(id) ?? (domain(id) === 'scene' ? 'szene' : null);
	return x === 'schalter' || x === 'szene';
}
/** Ein Taster in Home Assistant, etwa „Tür öffnen“ an der Sprechanlage. Hus zeigt keinen, aber ein Skript drückt ihn vielleicht. */
const taster = (id: string) => domain(id) === 'button' || domain(id) === 'input_button';

/* ------------------------------------------------------------------ */
/* Namen und Symbole                                                    */
/* ------------------------------------------------------------------ */

/** „Bad Decke“ im Raum „Bad“ heißt „Decke“; „Diele Spiegel“ im Raum „Diele unten“ „Spiegel“. */
export function kurzname(name: string, raum: string | null): string {
	if (!raum) return name;
	for (const vorn of [raum, raum.split(' ')[0]]) {
		if (name.toLowerCase().startsWith(`${vorn.toLowerCase()} `) && name.length > vorn.length + 1) return gross(name.slice(vorn.length + 1).trim());
	}
	return name;
}
const gross = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Welche Tür das ist, sagt der Name für sich, wenn es sie nur einmal gibt. */
const EINE_TUER = /^(haus|wohnungs|eingangs|terrassen|balkon|keller|garten|hof|neben|hinter)t(ür|or)$|^(garagen|einfahrts)tor$/i;
/** Welcher Art etwas ist, nicht wo. */
const GATTUNG = /^(fenster|tür|tor|türen|licht|lampe|decke|leuchte|rollladen|rollo|jalousie|vorhang|plissee|heizung|thermostat|zimmer|raum|haus)$/i;
const worte = (s: string) => s.toLowerCase().split(/[^\p{L}]+/u).filter((w) => w && !GATTUNG.test(w));
/** „Fenster Bad“ im Badezimmer, „Nachtlicht Mia“ im Kinderzimmer Mia: Der Name sagt schon, wo es ist. */
const nennt_raum = (name: string, raum: string): boolean =>
	name.toLowerCase().includes(raum.toLowerCase()) || worte(name).some((w) => worte(raum).some((r) => w === r || (Math.min(w.length, r.length) > 2 && (w.includes(r) || r.includes(w)))));

/**
 * Wie etwas in einem Satz heißt: „Decke Bad“. Nennt der Name den Raum schon oder braucht er keinen, bleibt er. Endet er auf eine Nummer
 * oder spricht Home Assistant nicht Deutsch, gilt die Reihenfolge von dort: „Kind 1 Fenster 1“, „Garage Door“.
 */
export function im_satz(name: string, raum: string | null, { ha_name, bereich, sprache }: { ha_name: string; bereich: string | null; sprache?: string }): string {
	if (!raum || EINE_TUER.test(name)) return name;
	const vorn = raum === bereich && ha_name.toLowerCase().startsWith(`${raum.toLowerCase()} `);
	if (sprache && !sprache.startsWith('de')) return vorn ? ha_name : name;
	if (vorn && /\d$/.test(name) && /\d$/.test(raum)) return ha_name;
	return nennt_raum(name, raum) ? name : `${name} ${raum}`;
}

function oeffnung_name(name: string): string {
	// „Tür- und Fensterkontakt“, wie er aus der Packung kommt: Ohne das Ende bliebe ein halbes Wort.
	if (/-\s*und\s/i.test(name)) return name;
	const ohne = name.replace(/\b(Fenster|Tür)(griff|kontakt|zustand)\b/gi, '$1').replace(/\b(Binary|Zustand|Fensterzustand|Contact)\b/gi, '').replace(/\s+/g, ' ').trim();
	return ohne.replace(/^(Tür) (Terrasse.*)$/i, '$2') || name;
}

function form_von(name: string, klasse: string | null): Geraet['form'] {
	if (/terrass|balkon|patio/i.test(name)) return 'terrasse';
	if (/fenster/i.test(name) || (klasse === 'window' && !/tür/i.test(name))) return 'fenster';
	return 'tuer';
}

const LEUCHTEN: [RegExp, string][] = [
	// Am Mond erkennt Hus, dass es an bleiben soll, wenn jemand von nebenan das Licht ausmacht (lib/raumlicht.ts).
	[/nachtlicht|schlummerlicht|night ?light/i, 'mond'],
	[/tv|fernseh/i, 'fernseher'],
	[/strip|band|leiste|zeile/i, 'licht-band'],
	[/schrank|schränk|vitrine|regal|cabinet|closet/i, 'licht-schrank'],
	[/weihnacht|stern|kette|vorhang|christmas|string/i, 'funkeln'],
	[/stehlampe|stehleuchte|ständer|floor ?lamp/i, 'licht-steh'],
	[/esstisch|pendel|hänge|papier|kronleuchter|pendant|chandelier/i, 'licht-pendel'],
	[/spot|strahler|kochfeld|wandleuchte/i, 'licht-strahler'],
	[/tisch|sideboard|nacht|kleine|bett|bedside|desk|table/i, 'licht-tisch']
];

function symbol_von(id: string, art: Art, name: string, form: Geraet['form'], melder: Geraet['melder']): string {
	if (melder) return MELDER[melder].symbol;
	if (domain(id) === 'fan' || domain(id) === 'humidifier') return domain(id) === 'fan' ? 'ventilator' : 'befeuchter';
	if (art === 'licht') return LEUCHTEN.find(([m]) => m.test(name))?.[1] ?? 'licht-decke';
	if (art === 'oeffnung' || (art === 'tor' && form)) return `${form ?? 'fenster'}-zu`;
	if (art === 'szene') return /bett|nacht|schlaf/i.test(name) ? 'mond' : /hell/i.test(name) ? 'sonne' : /aus$/i.test(name) ? 'aus' : 'funkeln';
	return { rollladen: 'rollladen-halb', markise: 'markise', tor: 'tor-zu', schloss: 'schloss', klima: 'heizung', schalter: 'schalter', person: 'person', maschine: 'waschmaschine', kalender: 'kalender', tv: 'fernseher', kamera: 'kamera', maeher: 'maeher', sauger: 'sauger', melder: 'warnung', homepod: 'homepod', ventil: 'pumpe' }[art];
}

/* ------------------------------------------------------------------ */
/* Der Bauplan                                                          */
/* ------------------------------------------------------------------ */

/** Eine Etage, die keine ist: In Home Assistant liegen dort Garten, Garage und Hof. */
const nur_draussen = (name: string) => /drau(ß|ss)en|au(ß|ss)en|garten|hof|outdoor|outside/i.test(name);
const nur_dach = (name: string) => /dach|speicher|attic/i.test(name);

/** Misst etwas in einem Raum, aber nicht den Raum. */
const NICHT_DER_RAUM = /taupunkt|dew|gef(ü|ue|u)hlt|spreizung|chip|cpu|device|ger(ä|ae|a)te|wasser|water|vorlauf|r(ü|ue|u)cklauf|k(ü|ue|u)hl(schrank|fach|truhe|box)|gefrier|tiefk(ü|ue|u)hl|fridge|refrigerator|freezer|(back|kachel|kamin|pizza)ofen|(?<![a-z])(ofen|oven)/i;

/** Misst draußen, auch wenn sein Gerät drinnen steht, etwa die Wärmepumpe im Heizungsraum. */
const MISST_DRAUSSEN = /au(ß|ss)en|outdoor|outside/i;

export function etagen_bauen(r: Pick<Register, 'etagen'>): Etage[] {
	const liste = r.etagen.map((e): Etage => ({
		id: e.floor_id,
		name: e.name,
		art: nur_draussen(e.name) ? 'draussen' : nur_dach(e.name) ? 'dach' : 'haus',
		rang: e.level ?? hoehe_von(e.name)
	}));
	// Wird „Dach“ in Home Assistant umbenannt, bleibt die Kennung `dach`. Zweimal dieselbe bräche die Seiten ab.
	const frei = (id: string): string => (liste.some((e) => e.id === id) ? frei(`_${id}`) : id);
	if (!liste.some((e) => e.art === 'dach')) liste.push({ id: frei('dach'), name: 'Dach', art: 'dach', rang: 90 });
	if (!liste.some((e) => e.art === 'draussen')) liste.push({ id: frei('draussen'), name: 'Draußen', art: 'draussen', rang: -90 });
	// Kennt Home Assistant gar keine, ist das keine Lücke, sondern die ganze Wohnung.
	liste.push({ id: frei('ohne'), name: r.etagen.length ? 'Ohne Etage' : 'Zuhause', art: 'haus', rang: OHNE_HOEHE });
	return liste;
}

/** Was es auch an einem Auto oder einer Tierklappe gibt. */
const AM_HAUS = new Set<Art>(['tor', 'schloss', 'oeffnung', 'rollladen', 'markise']);
const ANTRIEBE = new Set<Art>(['tor', 'rollladen', 'markise']);
/** Ohne Raum wüsste niemand, welche gemeint ist. */
const BRAUCHT_RAUM = new Set<Art>(['licht', 'rollladen', 'markise', 'klima']);
const TUERKONTAKT = new Set(['door', 'opening', 'garage_door']);
/** Wie viel daran hängt, dass Hus es weiß: Ein Tor öffnet nur mit Face ID, und eine Markise fährt nie mit den Rollläden. */
const SCHUTZ: Record<Antriebsart, number> = { rollladen: 0, markise: 1, tor: 2, fenster: 2 };

export function bauplan(r: Register, zustaende: Map<string, HaZustand>, a: Abweichungen): Bauplan {
	const etagen = etagen_bauen(r);
	const ohne = etagen.at(-1)!.id;
	/** Einen Raum ohne Etage verrät manchmal sein Name: Die Terrasse ist draußen. */
	const vermutet = (name: string, wohl: Zimmerart | null) => {
		const wo = wohin(name, r.etagen.length > 0, wohl);
		return wo === 'haus' ? ohne : etagen.find((e) => e.art === wo)!.id;
	};
	const etage_von = (wunsch: string | null | undefined) =>
		(etagen.find((e) => e.id === wunsch) ?? (wunsch === 'dach' || wunsch === 'draussen' ? etagen.find((e) => e.art === wunsch) : undefined))?.id;
	const am_geraet = new Map(r.geraete.map((g) => [g.id, g]));
	const eintrag = new Map(r.entities.map((e) => [e.entity_id, e]));
	const bereich = new Map(r.bereiche.map((b) => [b.area_id, b]));
	const raumname = (id: string | null) => (id ? (a.raeume.get(id)?.name ?? bereich.get(id)?.name ?? null) : null);

	const raum_von = (id: string): string | null => {
		const wunsch = a.geraete.get(id)?.raum;
		if (wunsch !== undefined && wunsch !== null) return bereich.has(wunsch) ? wunsch : null;
		const e = eintrag.get(id);
		// Den Bereich des Schalters übernimmt Home Assistant nicht. Am Relais mit zwei Kanälen steht er oft nur dort.
		if (!e?.area_id && e?.steht_fuer && !eintrag.get(e.steht_fuer)?.steht_fuer) return raum_von(e.steht_fuer);
		return e?.area_id ?? (e?.device_id ? (am_geraet.get(e.device_id)?.area_id ?? null) : null);
	};

	/** Was die Integration von Hus dort anlegt: „Etwas offen“ läse Hus sonst als offenes Fenster, und das Haus wäre nie mehr zu. */
	const eigene = new Set(r.entities.filter((e) => e.platform === 'hus').map((e) => e.entity_id));

	/** Was für ein Zimmer das ist, wie im Grundriss (lib/grundriss.ts): was jemand gesagt hat, sonst der Name, sonst das Symbol in Home Assistant. */
	const zimmerart = (b: Register['bereiche'][number]): Zimmerart | null => (a.zimmer && Object.hasOwn(a.zimmer, b.area_id) ? a.zimmer[b.area_id] : null) ?? art_von(a.raeume.get(b.area_id)?.name ?? b.name) ?? art_nach_symbol(b.icon);
	// Heißt sie in Home Assistant Garage, bleibt sie das für jeden Antrieb darin, auch wenn sie im Grundriss als Hobbyraum dasteht: Das Tor hat sie noch.
	const garagen = new Set(r.bereiche.filter((b) => art_von(b.name) === 'garage' || zimmerart(b) === 'garage').map((b) => b.area_id));
	/** Home Assistant setzt den Bereich gern vor die Kennung: `cover.garage_kanal_2`. Das sagt nichts darüber, was es ist. */
	const vorsatz = new Map(r.bereiche.map((b) => [b.area_id, `${b.name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').replace(/[^a-z\d]+/g, '_')}_`]));
	const ohne_bereich = (id: string) => {
		const e = eintrag.get(id);
		const vorn = vorsatz.get(e?.area_id ?? am_geraet.get(e?.device_id ?? '')?.area_id ?? '');
		return vorn && kennung(id).startsWith(vorn) ? kennung(id).slice(vorn.length) : kennung(id);
	};
	const namen_von = (id: string) => [text(zustaende.get(id)?.attributes.friendly_name), ohne_bereich(id), a.geraete.get(id)?.name];
	/** Was jemand über einen Antrieb gesagt hat. Ein Fenster steht als Tor mit dieser Form da, oder, wie früher, als Öffnung. */
	const gesagt_ist = (w: GeraetAbweichung | undefined): Antriebsart | undefined =>
		w?.art === 'oeffnung' || (w?.art === 'tor' && w.angaben?.form === 'fenster') ? 'fenster' : w?.art === 'tor' || w?.art === 'rollladen' || w?.art === 'markise' ? w.art : undefined;
	/**
	 * Was Hus sieht. War er für Hus schon einmal ein Tor, bleibt er eins, auch wenn er inzwischen anders heißt oder woanders hängt: Sonst
	 * nähme ein neuer Name in Home Assistant den Schutz still mit weg. Nur eine andere Klasse dort sagt, dass er etwas anderes ist.
	 */
	const antrieb_sehen = (id: string, klasse: string | null, gruppe: boolean): Erkannt => {
		const platform = eintrag.get(id)?.platform;
		const jetzt = antrieb_erkennen({ klasse, platform, namen: namen_von(id), garage: garagen.has(raum_von(id) ?? ''), gruppe });
		const [ist, damals = ''] = a.erkannt?.get(id)?.split(':') ?? [];
		if (ist && ist !== 'schalter' && SCHUTZ[jetzt.ist] < SCHUTZ[ist as Antriebsart] && !(klasse !== damals && klasse_sagt_etwas(klasse, platform))) return { ist: ist as Antriebsart, weil: 'frueher' };
		// Eine Gruppe ist, was darin steckt.
		if (gruppe && !jetzt.weil && einzelne(id, zustaende).every((x) => antrieb_klar(antrieb_von(x)))) return { ...jetzt, weil: 'klasse' };
		return jetzt;
	};
	/** Nennt Home Assistant ihn selbst Tor, Garagentor oder Tür, bleibt er etwas, das nur mit Face ID aufgeht. Sonst gilt, was jemand in Hus gesagt hat, und dann, was Hus erkennt. */
	const antrieb_von = (id: string, z = zustaende.get(id)): NonNullable<Kandidat['antrieb']> => {
		const klasse = text(z?.attributes.device_class);
		const erkannt = antrieb_sehen(id, klasse, mitglieder(z).length > 0);
		const dort = { erkannt, ...(klasse ? { klasse, ...(klasse_sagt_etwas(klasse, eintrag.get(id)?.platform) ? {} : { relais: true as const }) } : {}) };
		const ist = gesagt_ist(a.geraete.get(id));
		return !ist || (erkannt.ist === 'tor' && erkannt.weil === 'klasse' && als_art(ist) !== 'tor') ? { ...erkannt, ...dort } : { ist, weil: 'gesagt', ...dort };
	};
	const gezeigt_als = new Map(r.entities.flatMap((e) => (e.steht_fuer && !e.disabled_by ? [[e.steht_fuer, e.entity_id] as const] : [])));
	/** Ist das wohl ein Türöffner? Lässt ihn jemand in Home Assistant als Licht oder als Schloss anzeigen, ist er das, egal, wie er heißt. */
	function klingt(id: string): boolean {
		if (!(['switch', 'input_boolean'].includes(domain(id)) || taster(id)) || nicht_am_haus(eintrag.get(id)?.platform)) return false;
		const als = gezeigt_als.get(id);
		if (als) return domain(als) === 'lock' || (domain(als) === 'cover' && als_art(antrieb_von(als).ist) === 'tor');
		return klingt_nach_oeffner(namen_von(id), r.sprache, [raumname(raum_von(id)), bereich.get(raum_von(id) ?? '')?.name]);
	}
	/** Öffnet das vielleicht eine Tür? Was die Szene einer fremden Integration tut, sagt niemand, und was „Türöffner“ heißt oder hieß, ist wohl einer. */
	const oeffnet_wohl = (id: string, z = zustaende.get(id)): boolean =>
		domain(id) === 'scene' ? !!z && !nennt_mitglieder(z) && !nur_licht(eintrag.get(id)?.platform) : klingt(id) || (!gezeigt_als.has(id) && !!a.erkannt?.get(id)?.startsWith('schalter'));
	/** „Nur mit Face ID“: was jemand eingestellt hat, sonst was Hus vermutet. */
	const fragt = (id: string, z = zustaende.get(id)): boolean => kann_freigabe(id, a.geraete.get(id)?.art) && (a.geraete.get(id)?.angaben?.freigabe ?? oeffnet_wohl(id, z));
	/** Ein Skript, das schon einmal an ein Schloss oder Tor kam (ablaufschutz.ts): Als Knopf fragt es, bis jemand etwas anderes einstellt. Zu `fragt` gehört das nicht, sonst fragte auch ein Ablauf davor, an dem es jemand ausgeschaltet hat. */
	const knopf_fragt = (id: string) => domain(id) === 'script' && a.erkannt?.get(id) === 'skript:' && typeof a.geraete.get(id)?.angaben?.freigabe !== 'boolean';
	/** Der Schalter, für den dies in Home Assistant steht („Anzeigen als“), wenn jemand an ihm „Nur mit Face ID“ eingeschaltet hat. Sein Name zählt dafür nicht. */
	const geschuetzt_dahinter = (id: string): string | undefined => ((x) => (x && a.geraete.get(x)?.angaben?.freigabe === true ? x : undefined))(eintrag.get(id)?.steht_fuer);
	const selbst: Selbst = (id, z) => {
		const d = domain(id);
		if (geschuetzt_dahinter(id)) return true;
		if (d === 'cover') return als_art(antrieb_von(id, z).ist) === 'tor';
		return d === 'lock' || d === 'alarm_control_panel' || ['tor', 'schloss'].includes(a.geraete.get(id)?.art ?? '') || fragt(id, z) || (taster(id) && oeffnet_wohl(id, z));
	};
	/** Fragt später jemand, zählen die Gruppen von dann. */
	const einlass = (id: string) => gibt_einlass(id, zustaende, selbst);
	const gruppen = gruppen_mit(zustaende);
	/**
	 * Schloss, Tor und Szene bleiben es, egal was in der Einrichtung steht: Als
	 * Rollladen oder Schalter gingen sie ohne Face ID. Umgekehrt wird aus einem
	 * Schalter kein Tor, denn niemand sähe, ob es offen ist; dafür gibt es „nur mit
	 * Face ID“. `null`: Hus zeigt es gar nicht.
	 */
	const fest = (id: string, art: Art): Art | null => {
		if (art === 'homepod' && domain(id) !== 'media_player') return null;
		switch (domain(id)) {
			case 'lock':
				return 'schloss';
			case 'scene':
				return 'szene';
			case 'cover':
			case 'group':
				return gibt_einlass(id, zustaende, selbst, () => gruppen) ? 'tor' : art;
			case 'camera':
				return 'kamera';
			case 'lawn_mower':
				return 'maeher';
			case 'valve':
				// Als Schalter ginge es auf, ohne dass jemand sagt, für wie lange.
				return 'ventil';
			case 'alarm_control_panel':
				return 'melder';
			default:
				// Ein Licht fragt nie. Geht der Schalter dahinter nur mit Face ID, steht es deshalb als Schalter da.
				if (art === 'licht' && einlass(id)) return 'schalter';
				return ['tor', 'schloss', 'kamera', 'maeher', 'markise', 'ventil'].includes(art) ? null : art;
		}
	};

	const geraet_zu = (id: string) => am_geraet.get(eintrag.get(id)?.device_id ?? '');
	const daneben = Map.groupBy(r.entities.filter((e) => e.device_id && !e.disabled_by), (e) => e.device_id!);
	/** Die Tür eines Kühlschranks oder am Briefkasten. Nach draußen führt sie nicht. */
	const nur_am_geraet = (id: string): boolean => {
		const g = geraet_zu(id);
		const nachbarn = (daneben.get(g?.id ?? '') ?? []).filter((e) => e.entity_id !== id).map((e) => e.entity_id);
		// Die Kennung zählt nicht. Beim Umbenennen bleibt sie meist die alte.
		return an_einem_geraet({ platform: eintrag.get(id)?.platform, eigene: [a.geraete.get(id)?.name, eintrag.get(id)?.name], namen: [text(zustaende.get(id)?.attributes.friendly_name), g?.name_by_user ?? g?.name], hersteller: g?.manufacturer, modell: g?.model, nachbarn });
	};

	/* Was von selbst zu sehen ist. */
	const arten = new Map<string, Art>();
	for (const [id, z] of zustaende) {
		if (eigene.has(id)) continue;
		const w = a.geraete.get(id);
		const platform = eintrag.get(id)?.platform;
		const wunsch = (w?.art as Art | null | undefined) ?? erkennen(id, z, platform, domain(id) === 'cover' ? antrieb_von(id, z).ist : undefined, geraet_zu(id)?.model) ?? (w?.sichtbar ? waehlbar(id, z, platform) : null);
		const art = wunsch && fest(id, wunsch);
		if (art) arten.set(id, art);
	}
	const versteckt = new Set<string>();
	/** Davon, was gar nicht zum Haus gehört. In einer Gruppe fehlt es niemandem. */
	const kein_zugang = new Set<string>();
	for (const [id, art] of arten) {
		const e = eintrag.get(id);
		if (e?.hidden_by || e?.disabled_by || e?.entity_category) versteckt.add(id);
		// Hat jemand in Hus gesagt, wann sie zählt, etwa als Innentür nie, bleibt sie stehen.
		const { innen, nur_weg } = a.geraete.get(id)?.angaben ?? {};
		if (AM_HAUS.has(art) && (nicht_am_haus(e?.platform) || (art === 'oeffnung' && !innen && !nur_weg && nur_am_geraet(id)))) [versteckt, kein_zugang].forEach((l) => l.add(id));
		// Mit `scene.create` merkt sich eine Automation, wie das Licht vorher war. Einen Knopf dafür wollte niemand. Und was die Szene einer fremden Integration tut, weiß Hus nicht: Vielleicht geht damit das Garagentor auf.
		if (domain(id) === 'scene' && (!e || (!nennt_mitglieder(zustaende.get(id)!) && !nur_licht(e.platform)))) versteckt.add(id);
	}
	/** Was Home Assistant ausblendet und in Hus niemand wieder einblendet, steht für nichts anderes: Sonst fehlte mit dem Griff auch der Kontakt und mit der Gruppe jedes Tor darin, und „Alles zu“ übersähe sie. */
	const eingeblendet = (id: string) => a.geraete.get(id)?.sichtbar === true;
	const ausgeblendet = new Set([...versteckt].filter((id) => !eingeblendet(id)));
	// Griffe mit drei Stellungen gehen vor dem Kontakt desselben Geräts.
	const griffe = new Set([...arten].filter(([id, art]) => art === 'oeffnung' && domain(id) === 'sensor' && !ausgeblendet.has(id)).map(([id]) => eintrag.get(id)?.device_id));
	for (const [id, art] of arten) {
		const d = eintrag.get(id)?.device_id;
		if (art === 'oeffnung' && domain(id) === 'binary_sensor' && d && griffe.has(d)) versteckt.add(id);
	}
	const heisst = (id: string) => text(zustaende.get(id)?.attributes.friendly_name) ?? id;
	const lampengruppe = (id: string) => zustaende.get(id)?.attributes.is_deconz_group === true || ist_lampengruppe(geraet_zu(id)?.model);
	const einzeln = (id: string) => {
		const z = zustaende.get(id);
		return !!z && z.attributes.entity_id == null && z.attributes.group_entities == null && eintrag.get(id)?.platform !== 'group' && !lampengruppe(id);
	};
	const zu_sehen = (id: string) => a.geraete.get(id)?.sichtbar !== false && a.raeume.get(raum_von(id) ?? '')?.sichtbar !== false;
	// Gruppen: Heißen die Mitglieder wie die Gruppe („Esstisch 1“ bis „3“), zeigt Hus die Gruppe, sonst die Mitglieder. Sagt erst sie, dass es ein Tor ist, auch dann sie.
	for (const [id, art] of arten) {
		const m = mitglieder(zustaende.get(id)).filter((x) => arten.get(x) === art);
		if (!m.length || art === 'szene' || ausgeblendet.has(id)) continue;
		const vorn = `${id}_`;
		const erst_sie = art === 'tor' && zu_sehen(id) && !m.some((x) => einlass_darin(x, zustaende, selbst));
		/** Auch durch Gruppen hindurch: Zeigt Hus eine Lampe ganz innen, zählte sie mit der äußeren doppelt. */
		const darin = mit_allem(id, zustaende).filter((x) => x !== id && arten.get(x) === art);
		if (erst_sie || (raum_von(id) && m.every((x) => x.startsWith(vorn)))) m.forEach((x) => versteckt.add(x));
		// Hat in Home Assistant nur sie einen Raum, steht sie für alles darin. Sonst fehlte beides.
		else if (raum_von(id) && BRAUCHT_RAUM.has(art) && darin.every((x) => raum_von(x) === null && !eingeblendet(x))) darin.forEach((x) => versteckt.add(x));
		else if (darin.some((x) => !versteckt.has(x) || kein_zugang.has(x))) versteckt.add(id);
	}
	// Welche Lampen in ihr stecken, sagt manche Gruppe nicht. Heißt sie wie ihr Raum und hängen dort noch zwei aus derselben Integration, sind es wohl die. Blendet Home Assistant dort eine aus, steht sie vielleicht für die.
	for (const [id, art] of arten) {
		const [e, raum] = [eintrag.get(id), raum_von(id)];
		if (art !== 'licht' || !raum || versteckt.has(id) || a.geraete.has(id) || mitglieder(zustaende.get(id)).length || !lampengruppe(id) || !meint_den_raum(heisst(id), bereich.get(raum)?.name ?? '')) continue;
		const lampen = r.entities.filter((x) => x.platform === e?.platform && x.entity_id !== id && arten.get(x.entity_id) === 'licht' && !lampengruppe(x.entity_id) && raum_von(x.entity_id) === raum);
		if (lampen.length > 1 && lampen.every((x) => !versteckt.has(x.entity_id))) versteckt.add(id);
	}
	// Nur dasselbe Gerät oder eine gemeinsame Kennung aus dem Geräteregister belegen einen Doppeleintrag. Ein Apple TV bleibt eigenständig.
	const tv_geraete = new Set<string>();
	const tv_kennungen = new Set<string>();
	const rang_von = (id: string) => (eingeblendet(id) ? -10 : fernseher_rang(eintrag.get(id)?.platform, [TV_AN, TV_AUS].every((f) => kann(zustaende.get(id)!.attributes, f))));
	for (const id of [...arten].flatMap(([id, art]) => (art === 'tv' && !versteckt.has(id) && eintrag.get(id)?.platform !== 'apple_tv' ? [id] : [])).sort((x, y) => rang_von(x) - rang_von(y) || x.localeCompare(y))) {
		const geraet = eintrag.get(id)?.device_id;
		if (!geraet) continue;
		const kennungen = (am_geraet.get(geraet)?.identifiers ?? []).flatMap(([art, wert]) => (art && wert ? [JSON.stringify([art, wert])] : []));
		if (tv_geraete.has(geraet) || kennungen.some((k) => tv_kennungen.has(k))) versteckt.add(id);
		tv_geraete.add(geraet);
		for (const k of kennungen) tv_kennungen.add(k);
	}
	// Steckt in so einer Gruppe etwas, das nirgends für sich steht, etwa ein Kontakt, den Home Assistant ausblendet oder dem dort die Klasse fehlt, bleibt sie: Dass er offen ist, sagt nur sie. Auch, wenn jemand sie selbst ein Tor genannt hat.
	const gesehen = new Set<string>();
	// Eine Szene nennt ihre Mitglieder auch, zeigt aber nicht, ob sie offen sind.
	const steht_da = new Set([...arten].filter(([id]) => !versteckt.has(id) || eingeblendet(id)).flatMap(([id, art]) => (art === 'oeffnung' || art === 'tor' ? einzelne(id, zustaende, gesehen) : [id])));
	const am_griff = (id: string) => !!eintrag.get(id)?.device_id && griffe.has(eintrag.get(id)!.device_id);
	for (const [id, art] of arten) {
		if ((art !== 'oeffnung' && art !== 'tor') || !versteckt.has(id) || ausgeblendet.has(id) || !mitglieder(zustaende.get(id)).length) continue;
		if (a.geraete.get(id)?.art || einzelne(id, zustaende).some((x) => zustaende.has(x) && !steht_da.has(x) && !am_griff(x) && !kein_zugang.has(x) && arten.get(x) !== 'rollladen')) versteckt.delete(id);
	}

	const klasse_von = (id: string) => text(zustaende.get(id)?.attributes.device_class);
	/** Hängt am Gerät eines Schlosses genau ein Türkontakt, ist es seiner, wie bei Nuki. Hängen dort mehrere, weiß Hus nicht, welcher. */
	function tuer_am_schloss(id: string): string | undefined {
		const d = eintrag.get(id)?.device_id;
		const hier = d ? [...arten].filter(([x]) => eintrag.get(x)?.device_id === d) : [];
		const tueren = hier.filter(([x, art]) => art === 'oeffnung' && TUERKONTAKT.has(klasse_von(x) ?? ''));
		return tueren.length === 1 && hier.filter(([, art]) => art === 'schloss').length === 1 ? tueren[0][0] : undefined;
	}
	/** `false`: Jemand will keine. Eine Markise fährt auch bei offener Tür ein, und ein Tor ist selbst eine. */
	const tuer_von = (id: string, art: Art) => (art === 'schloss' || art === 'rollladen' ? (a.geraete.get(id)?.angaben?.tuer ?? (art === 'schloss' ? tuer_am_schloss(id) : undefined)) || undefined : undefined);
	/** Der Kontakt daran heißt in Home Assistant „Haustür Türsensor“ oder „Smart Lock Türsensor“. Offen ist aber die Haustür. */
	const wie_das_schloss = new Map([...arten].flatMap(([id, art]) => (art === 'schloss' && a.geraete.get(id)?.angaben?.tuer === undefined && tuer_am_schloss(id) ? [[tuer_am_schloss(id)!, a.geraete.get(id)?.name ?? heisst(id)] as const] : [])));
	/** Ein Fenster oder eine Tür mit Antrieb. Ein Tor hat keine Form, und eine Gruppe die, die alles darin hat. */
	function form_am_antrieb(id: string): Geraet['form'] {
		const l = new Set(einzelne(id, zustaende).map((x) => (domain(x) !== 'cover' ? undefined : antrieb_von(x).ist === 'fenster' ? 'fenster' : klasse_von(x) === 'door' ? 'tuer' : undefined)));
		return l.size === 1 ? [...l][0] : undefined;
	}

	/** Was in einer Szene oder Gruppe für sich nur mit Face ID geht. */
	function schuld(id: string): Kandidat['darin'] {
		const x = geschuetzt_dahinter(id) ?? mit_allem(id, zustaende).find((x) => x !== id && selbst(x, zustaende.get(x)));
		return x === undefined ? undefined : { id: x, name: a.geraete.get(x)?.name ?? heisst(x), raum: raum_von(x) };
	}

	/** Davon gibt es im Haus viele: In einem Satz gehört dazu, wo. */
	const MIT_RAUM = new Set<Art>(['licht', 'rollladen', 'markise', 'klima', 'tor', 'schloss', 'oeffnung', 'tv', 'homepod']);
	const geraete = new Map<string, Def>();
	const kandidaten: Kandidat[] = [];
	for (const [id, z] of zustaende) {
		const w = a.geraete.get(id);
		const e = eintrag.get(id);
		// Hat jemand eine Art eingetragen, die nicht geht, zeigt Hus nicht einfach eine andere.
		const art = arten.get(id) ?? (w?.art ? null : waehlbar(id, z, e?.platform));
		if (!art || eigene.has(id)) continue;
		/** Von diesen Kontakten kennt Home Assistant leicht Hunderte. Was dort zur Diagnose zählt oder ausgeblendet ist, steht auch hier nicht zur Wahl. */
		const ohne_klasse = art === 'oeffnung' && (!arten.has(id) || w?.art === 'oeffnung') && !erkennen(id, z, e?.platform);
		const melder = art === 'melder' ? (domain(id) === 'alarm_control_panel' ? 'alarm' : melderart(klasse_von(id))) ?? undefined : undefined;
		if (ohne_klasse && !arten.has(id) && (e?.entity_category || e?.hidden_by || e?.disabled_by || nicht_am_haus(e?.platform))) continue;
		const raum = raum_von(id);
		const ha_name = heisst(id);
		// Wer einen Raum ausblendet, weil es dort nichts zu schalten gibt, will vom Wasser darin trotzdem wissen.
		let sichtbar = arten.has(id) && !versteckt.has(id) && (raum !== null || !BRAUCHT_RAUM.has(art)) && (art === 'melder' || a.raeume.get(raum ?? '')?.sichtbar !== false);
		// Ein Raum, den es nur in Home Assistant gibt (keine Etage, nichts gewählt), zeigt trotzdem seine Geräte.
		const nirgends = art === 'person' && ohne_ort(z);
		if (nirgends) sichtbar = false;
		const fehlt = raum === null && BRAUCHT_RAUM.has(art) && arten.has(id) && !versteckt.has(id) && typeof w?.sichtbar !== 'boolean';
		if (w?.sichtbar !== null && w?.sichtbar !== undefined) sichtbar = w.sichtbar;
		const n = raumname(raum);
		const vom_schloss = wie_das_schloss.get(id);
		const kurz = kurzname(vom_schloss ?? ha_name, bereich.get(raum ?? '')?.name ?? null);
		const roh = vom_schloss ? tuername(kurz) : kurz;
		const angaben = w?.angaben ?? {};
		const form = art === 'oeffnung' ? (angaben.form ?? form_von(ha_name, klasse_von(id))) : art === 'tor' ? (angaben.form ?? form_am_antrieb(id)) : undefined;
		const freigabe = fragt(id, z) || knopf_fragt(id);
		const einzelnes_tor = art === 'tor' && form !== 'fenster' && domain(id) === 'cover' && !mitglieder(z).length;
		const tuer = einzelnes_tor ? angaben.torkontakt : tuer_von(id, art);
		const antrieb = domain(id) === 'cover' && ANTRIEBE.has(art) ? antrieb_von(id, z) : undefined;
		const wahl = art === 'rollladen' ? angaben.behang ?? behang_von(antrieb?.klasse, ha_name) : undefined;
		const behang = wahl === 'rollladen' ? undefined : wahl;
		const darin = kann_freigabe(id, art) ? schuld(id) : undefined;
		const name = w?.name ?? (art === 'oeffnung' ? oeffnung_name(roh) : roh);
		// Weiß niemand, ob es ruht, ist es zu sehen: Vielleicht läuft es gerade.
		const ruht = (art === 'schalter' || art === 'ventil') && !!angaben.nur_wenn && zustaende.get(angaben.nur_wenn)?.state === 'off';
		const vorschlag = art === 'klima' && kann_kuehlen(z.attributes) ? 'wind' : symbol_von(id, art, ha_name, form, melder);
		kandidaten.push({
			...(w?.symbol ? { eigenes_symbol: w.symbol } : {}),
			...(w?.symbol || !sichtbar || ruht ? { symbol_vorschlag: vorschlag } : {}),
			...(w?.rang != null ? { rang: w.rang } : {}),
			id,
			art,
			name,
			ha_name,
			raum,
			sichtbar,
			...(w?.sichtbar === false ? { abgelehnt: true as const } : {}),
			...(ruht ? { ruht: true as const } : {}),
			...(nirgends ? { ohne_ort: true as const } : {}),
			...(fehlt ? { ohne_raum: true as const } : {}),
			...(art === 'klima' && kann_kuehlen(z.attributes) ? { kuehlt: true as const } : {}),
			...(form ? { form } : {}),
			...(behang ? { behang } : {}),
			...(einzelnes_tor ? { einzelnes_tor: true as const } : {}),
			...(antrieb ? { antrieb: als_art(antrieb.ist) === art ? antrieb : { ...antrieb, ist: 'tor' as const, weil: geschuetzt_dahinter(id) ? ('schalter' as const) : ('gruppe' as const) } } : {}),
			...(freigabe ? { freigabe } : {}),
			...(knopf_fragt(id) ? { vermutet: true as const } : {}),
			...(kann_freigabe(id, art) && oeffnet_wohl(id, z) ? { vermutet: true as const, ...(domain(id) !== 'scene' && !klingt(id) ? { frueher: true as const } : {}) } : {}),
			...(darin ? { darin } : {}),
			...(tuer || angaben.tuer === false ? { tuer: tuer ?? (false as const) } : {}),
			...(art === 'oeffnung' && angaben.innen ? { innen: true as const } : {}),
			...(!sichtbar && versteckt.has(id) ? { verborgen: kein_zugang.has(id) ? ('fremd' as const) : ausgeblendet.has(id) ? ('dort' as const) : ('ersetzt' as const) } : {}),
			...(art === 'oeffnung' && form === 'tuer' && angaben.innen === undefined && klingt_nach_innentuer(name, bereich.has(raum ?? '') ? zimmerart(bereich.get(raum!)!) : null) ? { wohl_innen: true as const } : {}),
			...(ohne_klasse ? { ohne_klasse: kontakt_klingt(ha_name) ?? (true as const) } : {}),
			...(kein_zugang.has(id) && !nicht_am_haus(e?.platform) ? { am_geraet: true as const } : {}),
			...(melder ? { melder } : {})
		});
		if (!sichtbar || ruht) continue;
		const fern = art === 'tv' ? fern_von(id) : undefined;
		const symbol = w?.symbol ?? vorschlag;
		const ohne_fernbedienung = art === 'tv' && e?.platform !== 'apple_tv';
		const weitergesagt = !!melder && sagt_nur_weiter(e?.translation_key);
		const musik = angaben.musik_assistant;
		const mit_musik = art === 'homepod' && typeof musik === 'string' && musik !== id && musik.startsWith('media_player.') && ENTITY.test(musik) && eintrag.get(musik)?.platform === 'music_assistant';
		geraete.set(id, {
			id,
			art,
			name,
			lang: angaben.lang ?? (melder ? melder_text(melder, n, name, weitergesagt) : art === 'kamera' ? (/kamera|cam\b/i.test(name) ? name : `Kamera ${name}`) : MIT_RAUM.has(art) ? im_satz(name, n, { ha_name: vom_schloss ? tuername(vom_schloss) : ha_name, bereich: bereich.get(raum ?? '')?.name ?? null, sprache: r.sprache }) : name),
			// Dort, wo er hängt, ist vielleicht gar nichts.
			raum: weitergesagt ? null : raum,
			symbol,
			rang: w?.rang ?? 100,
			...(form ? { form } : {}),
			...(behang ? { behang } : {}),
			...(angaben.innen ? { innen: true } : {}),
			...(angaben.nur_weg && (art === 'person' || (art === 'oeffnung' && !angaben.innen) || (art === 'tor' && form === 'fenster')) ? { nur_weg: true as const } : {}),
			...(angaben.paket && art === 'oeffnung' && !angaben.innen ? { paket: angaben.paket, ...(angaben.paket_tuer ? { paket_tuer: angaben.paket_tuer } : {}) } : {}),
			...(angaben.person && art === 'kamera' ? { person: { entity: angaben.person, ...(angaben.ort ? { ort: angaben.ort } : {}) } } : {}),
			...(tuer ? { tuer } : {}),
			...(angaben.zweck ? { zweck: angaben.zweck } : {}),
			...(angaben.leise ? { leise: true } : {}),
			...(art === 'klima' && r.fahrenheit ? { fahrenheit: true as const } : {}),
			...(art === 'kamera' && angaben.schalter ? { schalter: angaben.schalter } : {}),
			...(freigabe || (domain(id) === 'script' && angaben.freigabe === false) ? { freigabe } : {}),
			...(art === 'schloss' && e?.ohne_code ? { ohne_code: true as const } : {}),
			...(art === 'schalter' && (angaben.laeuft || angaben.stoerung || angaben.programm) ? { begleiter: { laeuft: angaben.laeuft, leistung: angaben.leistung, stoerung: angaben.stoerung, programm: angaben.programm, fertig_um: angaben.fertig_um, wartet: angaben.wartet } } : {}),
			...(art === 'schalter' && angaben.laeuft && Number.isInteger(angaben.dauerlauf) && angaben.dauerlauf! >= 1 && angaben.dauerlauf! <= 48 ? { dauerlauf: angaben.dauerlauf } : {}),
			...(art === 'ventil' && eintrag.get(id)?.platform === 'gardena_smart_system' ? { dosiert: true as const } : {}),
			...(art === 'ventil' ? { begleiter: { fertig_um: angaben.fertig_um, stoerung: angaben.stoerung, zuletzt: angaben.zuletzt, liter: angaben.liter } } : {}),
			...(art === 'klima' && angaben.heizt ? { heizsensor: { entity: angaben.heizt, ...(angaben.heizt_ab ? { ab: angaben.heizt_ab } : {}), ...(angaben.ort ? { ort: angaben.ort } : {}) } } : {}),
			...((art === 'schalter' || art === 'ventil') && angaben.nur_wenn ? { nur_wenn: angaben.nur_wenn } : {}),
			...(art === 'maschine' && (angaben.ladung || angaben.rest || angaben.aus_um) ? { begleiter: { ladung: angaben.ladung, rest: angaben.rest, aus_um: angaben.aus_um } } : {}),
			...(art === 'maschine' && (angaben.leistung || angaben.fertig_um) && hat_regel(symbol) ? { begleiter: { leistung: angaben.leistung, fertig_um: angaben.fertig_um } } : {}),
			...(art === 'maeher' && eintrag.get(id)?.platform === 'dreame_mower' ? { dreame: true as const } : {}),
			...(angaben.pflege !== undefined && kann_pflege(art) ? { pflege: angaben.pflege } : {}),
			...(melder ? { melder } : {}),
			...(weitergesagt ? { weitergesagt } : {}),
			...(ohne_fernbedienung ? { ohne_fernbedienung: true as const } : {}),
			// Die Kachel ganz oben führt zur Fernbedienung.
			...(art === 'tv' && angaben.oben && !ohne_fernbedienung ? { oben: angaben.oben } : {}),
			...(art === 'homepod' && ist_radius(angaben.radius) ? { radius: angaben.radius } : {}),
			...(art === 'homepod' && ist_platz(angaben.platz) ? { platz: angaben.platz } : {}),
			...(mit_musik ? { begleiter: { musik_assistant: musik } } : {}),
			...(fern ? { fern } : {})
		});
	}

	/* Fällt an einem Griff, der sich doppelt meldet, der eine aus, weiß es der andere. Zwei Kontakte an einem Kasten sind dagegen zwei Türen. */
	const am_kasten = Map.groupBy([...arten].flatMap(([id, art]) => (art === 'oeffnung' ? [id] : [])), (id) => eintrag.get(id)?.device_id);
	const doppelt: Doppelt = (id) => (eintrag.get(id)?.device_id ? (am_kasten.get(eintrag.get(id)!.device_id)?.filter((x) => domain(x) !== domain(id)) ?? []) : []);
	/** Wie die Tür an einem Schloss im Satz heißt, wenn sie selbst nicht dasteht. */
	const tuer_im_satz = (d: Def) => {
		const eigen = a.geraete.get(d.id)?.angaben?.lang;
		return eigen ? tuername(eigen) : im_satz(tuername(d.name), raumname(d.raum), { ha_name: tuername(heisst(d.id)), bereich: bereich.get(d.raum ?? '')?.name ?? null, sprache: r.sprache });
	};
	const als_griff = new Map<string, string>();
	for (const k of kandidaten) {
		if (k.art !== 'oeffnung' || k.verborgen !== 'ersetzt' || domain(k.id) !== 'binary_sensor') continue;
		const [griff, mehr] = doppelt(k.id);
		if (griff && !mehr && geraete.has(griff) && doppelt(griff).length === 1) {
			k.griff = griff;
			als_griff.set(k.id, griff);
		}
	}
	const meldezeiten = zuletzt_gesehen(r.entities);
	const kontakte = (id: string): Kontakte => {
		const tage = [id, ...doppelt(id)].map((x) => a.geraete.get(x)?.angaben?.meldetage).find((n) => n !== undefined);
		return { id, doppelt, griff: als_griff.get(id), gesehen: meldezeiten, tage };
	};
	for (const d of geraete.values()) {
		if (d.art === 'oeffnung') d.kontakte = kontakte(d.id);
		else if (d.tuer) d.kontakte = { ...kontakte(d.tuer), name: [d.tuer, ...doppelt(d.tuer)].map((id) => geraete.get(id)?.lang).find(Boolean) ?? (wie_das_schloss.has(d.tuer) ? tuer_im_satz(d) : undefined), ...(a.geraete.get(d.tuer)?.angaben?.innen ? { innen: true as const } : {}) };
	}

	/** Fernbedienung und Tastatur hängen am selben Gerät wie der `media_player`. */
	function fern_von(id: string): Fern | undefined {
		const e = eintrag.get(id);
		const dabei = e?.device_id ? r.entities.filter((x) => x.device_id === e.device_id && !x.disabled_by).map((x) => x.entity_id) : [];
		const remote = dabei.find((x) => domain(x) === 'remote');
		return remote ? { remote, tastatur: dabei.find((x) => domain(x) === 'binary_sensor') ?? null, eintrag: e?.config_entry_id ?? null } : undefined;
	}

	/* Räume: jeder Bereich mit mindestens einem Gerät, das man sieht. Ein Melder ist nur zu sehen, wenn etwas ist. */
	const belegt = new Set([...geraete.values()].filter((g) => g.art !== 'melder').map((g) => g.raum));
	const fuehler: Bauplan['fuehler'] = new Map();
	const messstellen = [...zustaende].flatMap(([id, z]): Messstelle[] => {
		const was = z.attributes.device_class === 'temperature' ? 'temperatur' : z.attributes.device_class === 'humidity' ? 'feuchte' : null;
		return was && domain(id) === 'sensor' && !eintrag.get(id)?.entity_category && !eintrag.get(id)?.hidden_by ? [{ id, was, raum: raum_von(id) }] : [];
	});
	const raeume: Raum[] = [];
	for (const b of r.bereiche) {
		const w = a.raeume.get(b.area_id);
		if (!(w?.sichtbar ?? belegt.has(b.area_id))) continue;
		const wohl = art_von(w?.name ?? b.name) ? null : art_nach_symbol(b.icon);
		raeume.push({
			id: b.area_id,
			name: w?.name ?? b.name,
			...(wohl ? { wohl } : {}),
			etage: etage_von(w?.etage) ?? etage_von(b.floor_id) ?? vermutet(b.name, art_nach_symbol(b.icon)),
			rang: w?.rang ?? 100,
			gross: w?.gross ?? false,
			temperatur: null,
			feuchte: null
		});
		const draussen = etagen.find((e) => e.id === raeume.at(-1)!.etage)?.art === 'draussen';
		const von_selbst = { temperatur: fuehler_suchen('temperatur', b.area_id, draussen, b.temperature_entity_id), feuchte: fuehler_suchen('feuchte', b.area_id, draussen, b.humidity_entity_id) };
		fuehler.set(b.area_id, { temperatur: w?.temperatur ?? von_selbst.temperatur, feuchte: w?.feuchte ?? von_selbst.feuchte, von_selbst });
	}

	/** Der Raumfühler: der, den der Bereich in Home Assistant nennt, sonst der mit der kürzesten Kennung. */
	function fuehler_suchen(was: Messstelle['was'], raum: string, draussen: boolean, genannt?: string | null): string | null {
		if (genannt && zustaende.has(genannt)) return genannt;
		const taugt = (id: string) => ((name) => !NICHT_DER_RAUM.test(name) && (draussen || !MISST_DRAUSSEN.test(name)))(`${id} ${text(zustaende.get(id)?.attributes.friendly_name) ?? ''}`);
		return (
			messstellen
				.filter((x) => x.was === was && x.raum === raum && taugt(x.id))
				.map(({ id }) => id)
				.sort((x, y) => x.length - y.length || x.localeCompare(y))[0] ?? null
		);
	}

	/* Woran sich zeigt, dass etwas inzwischen Einlass gibt oder sich nicht mehr meldet. */
	const wachsam = new Set<string>();
	for (const [id, z] of zustaende) {
		const m = mitglieder(z);
		// Bekommt sie ihr erstes Handy, weiß Home Assistant von da an, wo sie ist.
		if (domain(id) === 'person') wachsam.add(id);
		// Was etwas anderes wäre, sobald es mehr kann (`koennen`): Kein HomePod hat Apps, und nennt ein Sensor, der wie ein Griff klingt, seine drei Stellungen, ist er ein Fenster.
		if ((domain(id) === 'media_player' && (eintrag.get(id)?.platform === 'apple_tv' || arten.get(id) === 'tv')) || (domain(id) === 'sensor' && WIE_EIN_GRIFF.has(z.state)) || domain(id) === 'weather') wachsam.add(id);
		// Nennt eine von Home Assistant selbst ihre Mitglieder nicht, lädt sie dort gerade neu.
		if (domain(id) === 'scene' && !nennt_mitglieder(z) && eintrag.get(id)?.platform === 'homeassistant') wachsam.add(id);
		// Eine Gruppe aus Schaltern steckt vielleicht in einer Szene. Kommt der Türöffner in sie hinein, fragt auch die nach Face ID. Und in eine aus Kontakten kommt vielleicht einer, den nur sie zeigt.
		if (antrieb(id) || (m.length && ['switch', 'binary_sensor'].includes(domain(id)))) wachsam.add(id);
		// Auch, was es in Home Assistant gerade gar nicht gibt: Taucht es auf, ist es vielleicht ein Tor oder die Gruppe mit dem Türöffner.
		if (antrieb(id) || ['scene', 'switch'].includes(domain(id))) m.filter((x) => antrieb(x) || (domain(x) === 'switch' && !zustaende.has(x))).forEach((x) => wachsam.add(x));
	}
	for (const d of geraete.values()) if (d.art === 'oeffnung') mit_allem(d.id, zustaende).forEach((x) => wachsam.add(x));

	/* Wie hell die Lampen laut Hersteller sind. Kennt Home Assistant das Leuchtmittel genau, gilt das, auch nach einem Tausch, sonst die Einrichtung. */
	const lichter = r.entities.filter((e) => domain(e.entity_id) === 'light' && !e.disabled_by).map((e) => e.device_id);
	const moeglich = (n: unknown) => (Number.isInteger(n) && (n as number) >= GRENZEN.lumen[0] && (n as number) <= GRENZEN.lumen[1] ? (n as number) : undefined);
	const lumen = new Map<string, number>();
	for (const id of zustaende.keys()) {
		if (domain(id) !== 'light') continue;
		const g = am_geraet.get(eintrag.get(id)?.device_id ?? '');
		// Zwei Lampen an einem Gerät: Welche von beiden gemeint ist, weiß niemand.
		const n = moeglich(g && lichter.filter((x) => x === g.id).length === 1 ? laut_hersteller(g) : undefined) ?? moeglich(a.geraete.get(id)?.angaben?.lumen);
		if (n) lumen.set(id, n);
	}

	/* Was es in Home Assistant gerade nicht gibt, kommt vielleicht wieder, und dann unter einem anderen Namen. */
	const erkannt = new Map([...(a.erkannt ?? [])].filter(([id]) => !zustaende.has(id)));
	for (const [id, z] of zustaende) {
		if (domain(id) === 'cover') {
			const { ist, weil } = antrieb_von(id, z);
			// Nennt Home Assistant selbst es ein Tor, merkt sich das schon umbenannt.ts.
			if (ist !== 'rollladen' && weil !== 'gesagt' && !(ist === 'tor' && weil === 'klasse')) erkannt.set(id, `${ist}:${klasse_von(id) ?? ''}`);
		} else if (knopf_fragt(id)) erkannt.set(id, 'skript:');
		else if (domain(id) !== 'scene' && typeof a.geraete.get(id)?.angaben?.freigabe !== 'boolean' && oeffnet_wohl(id, z)) erkannt.set(id, 'schalter:');
	}

	const benutzt = new Set(raeume.map((x) => x.etage));
	return { etagen: etagen.filter((e) => benutzt.has(e.id)), raeume, fuehler, messstellen, geraete, kandidaten, einlass, einzeln, erkannt, wachsam: [...wachsam], bedingungen: new Set([...a.geraete.values()].flatMap((w) => w.angaben?.nur_wenn ?? [])), lumen };
}

/** Jede Entity, auf die Hus hören muss. */
export function zuhoeren(b: Bauplan, dazu: (string | null | undefined)[] = []): string[] {
	const l = new Set<string>([...b.geraete.keys(), ...b.wachsam, ...b.bedingungen]);
	for (const f of b.fuehler.values()) for (const x of [f.temperatur, f.feuchte]) if (x) l.add(x);
	for (const d of b.geraete.values()) for (const x of [d.fern?.tastatur, d.schalter, d.person?.entity, d.heizsensor?.entity, ...Object.values(d.begleiter ?? {})]) if (x) l.add(x);
	for (const x of dazu) if (x) l.add(x);
	return [...l];
}

/* ------------------------------------------------------------------ */
/* Zustand                                                              */
/* ------------------------------------------------------------------ */

/** Wie eine Tür oder ein Fenster steht. `null`: Das versteht Hus nicht, oder sie meldet sich nicht. */
export const kontakt_steht = (z: HaZustand | undefined): Stellung | null => (z && Object.hasOwn(STELLUNG, z.state) ? STELLUNG[z.state] : null);
const STELLUNG: Record<string, Stellung> = { closed: 'zu', off: 'zu', tilted: 'gekippt', tilt: 'gekippt', open: 'offen', on: 'offen', opening: 'offen', closing: 'offen' };
/** Mehr sagt Home Assistant über einen Mäher nicht. Ein Fehler heißt: Er steht irgendwo und kommt allein nicht weiter. */
const MAEHER: Record<string, NonNullable<Geraet['macht']>> = { mowing: 'maeht', returning: 'heim', docked: 'station', paused: 'steht', error: 'steht' };
/** Angehalten oder irgendwo liegen geblieben, ohne dass er es einen Fehler nennt: Er steht. */
const SAUGER: Record<string, Saugt> = { cleaning: 'saugt', returning: 'heim', docked: 'station', paused: 'steht', idle: 'steht', error: 'steht' };
/** Scharf oder nicht, geht niemanden etwas an. Und solange sie zählt, während jemand das Haus verlässt, ist nichts. */
const ALARM: Record<string, string> = { triggered: 'Alarmanlage ausgelöst', pending: 'Alarmanlage löst gleich aus' };
const FARBMODI = new Set(['hs', 'xy', 'rgb', 'rgbw', 'rgbww']);
/** Welche Weißtöne und ob eine Lampe Farben kann, und was davon gerade gilt. Auf zehn Kelvin genau: Eine Automation, die das Licht dem Tag angleicht, schickte sonst dauernd etwas an alle offenen Seiten. */
function lichtton(at: Record<string, unknown>, an: boolean): Pick<Geraet, 'farbig' | 'weiss' | 'kelvin' | 'farbe'> {
	const kann = Array.isArray(at.supported_color_modes) ? at.supported_color_modes.map(String) : [];
	const [farbig, weiss] = [kann.some((x) => FARBMODI.has(x)), kann.includes('color_temp')];
	// Noch wärmer gemischt, sähe es aus wie Orange (lib/raumlicht.ts › als_weiss).
	const [warm, kalt] = weiss ? [zahl(at.min_color_temp_kelvin) ?? 2000, zahl(at.max_color_temp_kelvin) ?? 6500] : [2100, 6500];
	const jetzt = an ? String(at.color_mode) : '';
	const [kelvin, hs] = [zahl(at.color_temp_kelvin), Array.isArray(at.hs_color) ? at.hs_color.map(zahl) : []];
	const farbe: [number, number] | null = FARBMODI.has(jetzt) && typeof hs[0] === 'number' && typeof hs[1] === 'number' ? [Math.round(hs[0]) % 360, Math.round(hs[1])] : null;
	/** Kann eine Lampe nur Farben, mischt Home Assistant den Weißton daraus, und zurück kommt er als Farbe. */
	const gemischt = farbe && !weiss ? als_weiss(farbe) : null;
	return {
		...(farbig ? { farbig: true as const } : {}),
		...((weiss || farbig) && warm > 0 && warm < kalt ? { weiss: [warm, kalt] as [number, number] } : {}),
		...(jetzt === 'color_temp' && kelvin ? { kelvin: Math.round(kelvin / 10) * 10 } : gemischt ? { kelvin: gemischt } : {}),
		...(farbe && !gemischt ? { farbe } : {})
	};
}

/** Was in Home Assistant einen angenommenen Stand haben kann und hier zählt. */
const MELDET_VIELLEICHT_NIE = new Set<Art>(['tor', 'rollladen', 'markise', 'schloss']);
/** `LockEntityFeature.OPEN`: die Falle ziehen, dann geht die Tür auch von außen auf. */
const KANN_FALLE = 1;
const zieht_falle = (z: HaZustand | undefined) => typeof z?.attributes.supported_features === 'number' && (z.attributes.supported_features & KANN_FALLE) !== 0;
const KLIMA_TUT: Record<string, string> = { heating: 'heizt gerade', preheating: 'heizt gerade', cooling: 'kühlt gerade', drying: 'entfeuchtet gerade', fan: 'lüftet gerade', defrosting: 'taut gerade ab' };
const KLIMA_STEHT_AUF: Record<string, string> = { heat: 'auf Heizen', cool: 'auf Kühlen', dry: 'auf Entfeuchten', fan_only: 'auf Lüften', heat_cool: 'auf Automatik', auto: 'auf Automatik' };
const kann_kuehlen = (at: Record<string, unknown>) => Array.isArray(at.hvac_modes) && at.hvac_modes.some((x) => x === 'cool' || x === 'heat_cool');
/** Was sie gerade tut. Tut eine Klimaanlage nichts oder sagt es nicht, steht da, worauf sie steht: Sonst sähe man nicht, ob 23° warm oder kalt gemeint sind. */
function klima(s: string, at: Record<string, unknown>): Pick<Geraet, 'text' | 'kann_kuehlen'> {
	const kuehlt = kann_kuehlen(at);
	const tut = String(at.hvac_action ?? '');
	const wort = s === 'off' ? undefined : Object.hasOwn(KLIMA_TUT, tut) ? KLIMA_TUT[tut] : kuehlt && Object.hasOwn(KLIMA_STEHT_AUF, s) ? KLIMA_STEHT_AUF[s] : undefined;
	return { ...(wort ? { text: wort } : {}), ...(kuehlt ? { kann_kuehlen: true as const } : {}) };
}
function grenzen(at: Record<string, unknown>): Pick<Geraet, 'spanne'> {
	const [von, bis] = [zahl(at.target_temp_low), zahl(at.target_temp_high)];
	return von !== null && bis !== null ? { spanne: [von, bis] } : {};
}

/** „com.netflix.ninja“: Manche Integration kennt nur die Kennung eines Programms, nicht seinen Namen. */
const KENNUNG_EINER_APP = /^(?:(?:com|org|net|tv|air|de|uk|nl|fr)\.|(?:\w+\.){2})\S+$/i;
/** Was auf einem Fernseher zu sehen ist: das Programm oder die Quelle und der Titel. Jedes einmal. */
function was_laeuft(at: Record<string, unknown>): string | undefined {
	const app = text(at.app_name);
	return [...new Set([app && !KENNUNG_EINER_APP.test(app) ? app : text(at.source), text(at.media_title)])].filter(Boolean).join(', ') || undefined;
}

/** Der Zustand eines Geräts in der Sprache von Hus. Dazu die Tastatur am Apple TV oder Music Assistant am HomePod. */
export function deuten({ fern: _, begleiter: _b, dreame: _d, kontakte: _k, pflege: _p, paket: _a, paket_tuer: _t, person: _e, heizsensor: _h, dauerlauf: _l, nur_wenn: _w, ohne_code, ...d }: Def, z: HaZustand | undefined, zweiter?: HaZustand): Geraet {
	// Leer steht er im Verlauf, solange es die Entity nicht gab.
	const s = z?.state || 'unavailable';
	const at = z?.attributes ?? {};
	const geraten = angenommen(z) && MELDET_VIELLEICHT_NIE.has(d.art);
	/** Ein Antrieb ohne Rückmeldung heißt in Home Assistant oft für immer „unknown“ und fährt trotzdem. */
	const offenbar_da = s === 'unknown' && (geraten || (domain(d.id) === 'cover' && ANTRIEBE.has(d.art)));
	const g: Geraet = { ...d, weg: s === 'unavailable' || (s === 'unknown' && !offenbar_da && d.art !== 'szene' && d.art !== 'kalender'), seit: z?.seit ?? 0 };
	if (geraten || (offenbar_da && d.art === 'tor')) g.vermutet = s === 'unknown' ? 'unbekannt' : s === 'closed' || s === 'locked' ? 'zu' : 'offen';
	switch (d.art) {
		case 'licht': {
			g.an = s === 'on';
			const m = at.supported_color_modes;
			g.dimmbar = Array.isArray(m) ? m.some((x) => x !== 'onoff') : at.brightness !== undefined;
			const b = zahl(at.brightness);
			g.hell = g.an && b !== null ? Math.max(1, Math.round((b / 255) * 100)) : null;
			Object.assign(g, lichtton(at, g.an));
			break;
		}
		case 'rollladen':
		case 'markise':
			g.pos = zahl(at.current_position) ?? (geraten ? null : s === 'open' ? 100 : s === 'closed' ? 0 : null);
			g.faehrt = s === 'opening' ? 'auf' : s === 'closing' ? 'zu' : null;
			if (!kann(at, KANN_STELLUNG)) g.ohne_stellung = true;
			if (!kann_stopp(z)) g.ohne_stopp = true;
			// Auch ein Dach aus Lamellen über der Terrasse nennt Home Assistant eine Markise.
			if (d.art === 'rollladen' || nur_lamellen(z)) Object.assign(g, lamellen(z, geraten));
			break;
		case 'tor':
			// Angenommen ist es nie zu: Vielleicht hat es jemand mit dem Handsender geöffnet.
			g.stand = g.weg || s === 'unknown' || (geraten && s === 'closed') ? null : s === 'closed' ? 'zu' : 'offen';
			g.faehrt = s === 'opening' ? 'auf' : s === 'closing' ? 'zu' : null;
			if (!kann(at, KANN_STOPP)) g.ohne_stopp = true;
			break;
		case 'schloss':
			g.zu = s === 'locked' ? (geraten ? null : true) : s === 'unlocked' || s === 'jammed' || s === 'open' ? false : null;
			g.faehrt = s === 'locking' ? 'zu' : s === 'unlocking' || s === 'opening' ? 'auf' : null;
			if (s === 'jammed') g.stoerung = true;
			if (zieht_falle(z)) g.falle = true;
			// Die Falle ist gezogen. Ohne Kontakt an der Tür weiß Hus nicht mehr, als dass sie jetzt aufgeht.
			if (s === 'open' || s === 'opening') g.gezogen = true;
			if (ohne_code && text(at.code_format)) g.code_fehlt = true;
			break;
		case 'oeffnung':
			g.stand = Object.hasOwn(STELLUNG, s) ? STELLUNG[s] : null;
			// Was Hus nicht versteht, sähe sonst aus wie zu.
			g.weg = g.stand === null;
			break;
		case 'klima':
			g.ist = zahl(at.current_temperature);
			g.soll = zahl(at.temperature);
			g.min = zahl(at.min_temp) ?? (d.fahrenheit ? 45 : 5);
			g.max = zahl(at.max_temp) ?? (d.fahrenheit ? 95 : 30);
			g.schritt = zahl(at.target_temp_step) ?? (d.fahrenheit ? 1 : 0.5);
			g.an = s !== 'off';
			g.heizt = at.hvac_action === 'heating';
			Object.assign(g, klima(s, at));
			if (g.soll === null) Object.assign(g, grenzen(at));
			// Hier gilt nur, was da steht: Ein Knopf, der nichts einschaltet, ist schlimmer als keiner.
			if (!(Number(at.supported_features) & KLIMA_AN)) g.ohne_an = true;
			if (!(Number(at.supported_features) & KLIMA_AUS)) g.ohne_aus = true;
			break;
		case 'schalter':
			g.an = s === 'on';
			break;
		case 'ventil':
			// Zu ist es erst, wenn es das sagt. Bis dahin läuft vielleicht Wasser.
			g.an = !g.weg && s !== 'closed';
			g.faehrt = s === 'opening' ? 'auf' : s === 'closing' ? 'zu' : null;
			break;
		case 'maschine':
			g.an = lage(d.id, s) === 'laeuft';
			g.text = fremdes_wort(d.id, s) ?? undefined;
			break;
		case 'kamera':
			g.an = true;
			break;
		case 'person':
			g.da = s === 'home';
			g.text = s === 'home' ? 'zu Hause' : s === 'not_home' ? 'unterwegs' : s;
			break;
		case 'maeher':
			if (Object.hasOwn(MAEHER, s)) g.macht = MAEHER[s];
			// Was Hus nicht versteht, sähe sonst aus, als stünde er in der Station.
			else g.weg = true;
			g.an = g.macht === 'maeht';
			if (s === 'error') Object.assign(g, { stoerung: true, text: 'braucht Hilfe' });
			break;
		case 'sauger':
			if (Object.hasOwn(SAUGER, s)) g.macht = SAUGER[s];
			// Wie beim Mäher: Sonst sähe es aus, als stünde er in der Station.
			else g.weg = true;
			g.an = g.macht === 'saugt';
			if (s === 'error') g.stoerung = true;
			if (!kann(at, SAUGER_LOS)) g.ohne_an = true;
			if (!kann(at, SAUGER_HEIM)) g.ohne_heim = true;
			break;
		case 'melder':
			g.an = !g.weg && (d.melder === 'alarm' ? Object.hasOwn(ALARM, s) : s === 'on');
			if (g.an && d.melder === 'alarm') g.lang = ALARM[s];
			// Seit wann nichts ist, verriete bei der Alarmanlage, wann sie jemand scharf stellte.
			if (!g.an) g.seit = 0;
			break;
		case 'kalender':
			g.text = undefined;
			g.tag = null;
			break;
		case 'homepod':
			return musik_lesen(g, z, zweiter, _b?.musik_assistant);
		case 'tv': {
			g.an = !['off', 'standby', 'unavailable', 'unknown'].includes(s);
			g.laeuft = s === 'playing' || s === 'buffering';
			g.text = g.an ? was_laeuft(at) : undefined;
			if (!kann(at, TV_AN)) g.ohne_an = true;
			if (!kann(at, TV_AUS)) g.ohne_aus = true;
			// Apps kommen in die Fernbedienung. „HDMI 1“ ist keine.
			if (!d.ohne_fernbedienung) g.apps = Array.isArray(at.source_list) ? at.source_list.map(String) : [];
			g.tippt = g.an && zweiter?.state === 'on';
			break;
		}
	}
	return g;
}

const stellung = (z: HaZustand | undefined): Stellung | undefined => (z ? STELLUNG[z.state] : undefined);
const RANG = ['zu', 'gekippt', 'offen'];
/** Was davon am weitesten offen steht, bei gleich weit das Jüngere. Wer sich nicht meldet, fehlt hier. */
const weiteste = (l: (HaZustand | undefined)[]): { stand: Stellung; seit: number } | undefined =>
	l.flatMap((z) => (stellung(z) ? [{ stand: stellung(z)!, seit: z!.seit }] : [])).sort((a, b) => RANG.indexOf(b.stand) - RANG.indexOf(a.stand) || b.seit - a.seit)[0];

/**
 * Eine Gruppe aus Toren. Es zählt, was die Antriebe selbst melden: Die Gruppe hinkt hinterher, bleibt manchmal hängen, und „zu“ heißt sie auch,
 * wenn sich einer gar nicht meldet. Was sie sagt, gilt nur für den, der schweigt. Zu ist sie erst, wenn alle zu sind, und sie fährt, sobald
 * einer fährt.
 */
function aus_antrieben({ vermutet: _, ...g }: Geraet, gehoert: Sicht, name: (id: string) => string): Geraet {
	const ids = einzelne(g.id, gehoert).filter((x) => x !== g.id);
	if (!ids.length) return _ ? { ...g, vermutet: _ } : g;
	const geraten = ungewisse(ids, gehoert);
	const stumm = ids.filter((x) => schweigt(gehoert.get(x)) && !geraten.has(x));
	const l = (stumm.length ? [...ids, g.id] : ids).map((x) => gehoert.get(x));
	const [faehrt, wie] = [l.some((z) => z?.state === 'opening') ? 'auf' : l.some((z) => z?.state === 'closing') ? 'zu' : null, weiteste(l)] as const;
	// Weiß von einem niemand, ob er zu ist, ist es die Gruppe auch nicht.
	if (geraten.size && !stumm.length && wie?.stand !== 'offen') return { ...g, weg: false, faehrt, seit: wie?.seit ?? g.seit, stand: null, vermutet: ids.some((x) => gehoert.get(x)?.state === 'unknown') ? 'unbekannt' : 'zu' };
	if (wie && (wie.stand !== 'zu' || !stumm.length)) return { ...g, weg: false, faehrt, ...wie, ...(geraten.size ? { vermutet: 'offen' as const } : {}) };
	return { ...g, weg: true, faehrt: null, stand: null, ...(stumm.length < ids.length ? { fehlt: stumm.map(name) } : {}) };
}

/**
 * Was alle Kontakte einer Tür zusammen sagen, auch die Gruppen dazwischen. `stumm`: von wem niemand etwas weiß, auch nicht der andere am
 * selben Griff. `name`: wie etwas in Home Assistant heißt oder zuletzt hieß.
 *
 * Ein Kontakt und eine Gruppe kennen nur „zu“ und „nicht zu“: Sagt der Griff daneben oder darin „gekippt“, meint ihr „an“ dasselbe. Steht der
 * Griff auf „zu“ und der Kontakt sagt „an“, ist die Tür offen und nur der Griff schon gedreht.
 */
function kontakt_lesen({ id, name: tuer, doppelt, gesehen, tage = NACH_TAGEN }: Kontakte, gehoert: Sicht, name: (id: string) => string, jetzt = Math.floor(Date.now() / 1000)): { kontakt: Kontakt; stumm: string[] } {
	const mit_doppelten = (l: string[]) => [...new Set(l.flatMap((x) => [x, ...doppelt(x)]))];
	const baum = mit_allem(id, gehoert);
	const alle = mit_doppelten(baum);
	const nur_gekippt = (x: string) => mit_doppelten(mit_allem(x, gehoert)).some((y) => stellung(gehoert.get(y)) === 'gekippt');
	const l = alle.map((x) => {
		const z = gehoert.get(x);
		return z?.state === 'on' && nur_gekippt(x) ? { ...z, state: 'tilted' } : z;
	});
	// Eine Gruppe meldet oft nur, wenn sich ihr Stand ändert. Entscheidend ist das letzte Lebenszeichen jedes einzelnen Griffs.
	let alt: { id: string; um: number } | undefined;
	const stumm: string[] = [];
	for (const x of baum) {
		const da = mit_doppelten([x]).flatMap((y) => {
			const z = gehoert.get(y);
			return z && stellung(z) ? [z] : [];
		});
		if (!da.length) stumm.push(x);
		else if (!mitglieder(gehoert.get(x)).length) {
			const sensor = gesehen?.get(x);
			const um = ueberfaellig(da, sensor ? gehoert.get(sensor)?.state : undefined, tage, jetzt);
			if (um) {
				stumm.push(x);
				if (!alt || um < alt.um) alt = { id: x, um };
			}
		}
	}
	const fehlt = alt?.id ?? alle.find((_, i) => !stellung(l[i]));
	const wie = weiteste(l);
	// Ein altes „offen“ schützt weiter vor dem Aussperren. Ein altes „zu“ gibt weder Schloss noch Sammelfahrt frei.
	const stand = alt && wie?.stand === 'zu' ? null : wie?.stand ?? null;
	return { kontakt: { name: tuer ?? name(id), stand, seit: wie?.seit ?? 0, ...(fehlt ? { fehlt: name(fehlt) } : {}), ...(alt ? { ueberfaellig: alt.um } : {}) }, stumm };
}
/** Eine Tür oder ein Fenster, mit demselben Stand, den auch Schloss und Rollladen lesen. Widersprechen sich zwei, ist sie nicht zu. */
function aus_kontakten(g: Geraet, k: NonNullable<Def['kontakte']>, gehoert: Sicht, name: (id: string) => string): Geraet {
	const { kontakt: { stand, seit, ueberfaellig }, stumm } = kontakt_lesen(k, gehoert, name);
	const darin = stumm.filter((x) => x !== g.id);
	if (ueberfaellig) g = { ...g, ueberfaellig, ...(darin.length ? { fehlt: darin.map(name) } : {}) };
	if (stand && (stand !== 'zu' || !stumm.length)) return { ...g, weg: false, stand, seit };
	return { ...g, weg: true, stand: null, ...(stand && darin.length ? { fehlt: darin.map(name) } : {}) };
}

/** Auch nach einer Änderung in Home Assistant darf etwa ein Bewegungsmelder mit „aus“ kein geschlossenes Tor bestätigen. */
function meldet_selbst(k: Kontakte, gehoert: Sicht): boolean {
	return mit_allem(k.id, gehoert).every((x) => [x, ...k.doppelt(x)].every((id) => {
		const z = gehoert.get(id);
		if (!z || !stellung(z)) return true; // Ob es einen zweiten Kontakt gibt, prüft kontakt_lesen.
		if (angenommen(z)) return false;
		if (domain(id) === 'group') return mitglieder(z).length > 0;
		return erkennen(id, z) === 'oeffnung' || (id === k.id && waehlbar(id, z) === 'oeffnung');
	}));
}

/**
 * Ein Handsender ändert nur den Kontakt. Der letzte Befehl eines Funkantriebs sagt dann nichts mehr über die Stellung.
 * Eine echte Meldung „offen“ zählt immer, auch während der Fahrt. Für den Impuls bleibt die Bestätigung nötig.
 */
export function mit_torkontakt({ vermutet, ...g }: Geraet, k: Kontakte, gehoert: Sicht, name: (id: string) => string, jetzt?: number): Geraet {
	const { kontakt, stumm } = kontakt_lesen(k, gehoert, name, jetzt);
	const motor_offen = !!g.faehrt || (!vermutet && g.stand === 'offen');
	const offen = kontakt.stand === 'offen' || kontakt.stand === 'gekippt';
	const zu = kontakt.stand === 'zu' && !stumm.length && meldet_selbst(k, gehoert);
	const stand = motor_offen || offen ? 'offen' : zu ? 'zu' : null;
	return {
		...g, tuer: k.griff ?? k.id, stand, seit: motor_offen && !offen ? g.seit : kontakt.seit,
		weg: g.weg && !stand,
		...(g.weg ? { antrieb_weg: true } : {}),
		...(vermutet ? { impuls: true } : {}),
		...(!stand ? { vermutet: 'unbekannt' as const } : {}),
		...(kontakt.ueberfaellig ? { ueberfaellig: kontakt.ueberfaellig } : {})
	};
}

/** Läuft keins, meldet die Entity nichts, und auch die beiden anderen gelten nicht. */
function programm_lesen(b: Begleiter, zustaende: Sicht): Pick<Geraet, 'programm' | 'fertig_um' | 'wartet'> {
	const [programm, wartet] = [b.programm, b.wartet].map((x) => {
		const z = x ? zustaende.get(x) : undefined;
		return z && !schweigt(z) && z.state.trim() ? { text: z.state.trim(), seit: z.seit } : undefined;
	});
	const um = b.fertig_um ? Date.parse(zustaende.get(b.fertig_um)?.state ?? '') / 1000 : NaN;
	return programm ? { programm, ...(Number.isFinite(um) ? { fertig_um: Math.round(um) } : {}), ...(wartet ? { wartet } : {}) } : {};
}

/** Auf fünf Minuten gerundet. Eine Endzeit von vor dem laufenden Durchgang gehört zum letzten Mal. */
export function maschinenende(seit: number, zustand: string | undefined): number | undefined {
	const um = Date.parse(zustand ?? '') / 1000;
	return um > seit ? Math.round(um / 300) * 300 : undefined;
}

/**
 * Ein Gerät mit allem, was sein Zustand bedeutet. `gehoert`: wovon Hus gerade Meldungen bekommt. Bei Kontakten und in Gruppen
 * zählt nur das: Was niemand gemeldet hat, ist nicht zu, auch wenn es das heute Morgen einmal war.
 */
export function ablesen(d: Def, zustaende: Sicht, name: (id: string) => string = (id) => text(zustaende.get(id)?.attributes.friendly_name) ?? id, gehoert = zustaende): Geraet {
	const zweiter = d.fern?.tastatur ?? d.begleiter?.musik_assistant;
	const z = d.art === 'rollladen' || d.art === 'markise' ? antrieb_zustand(d.id, zustaende) : zustaende.get(d.id);
	const g = deuten(d, z && d.art === 'schloss' && nimmt_an(d.id, gehoert) ? { ...z, attributes: { ...z.attributes, assumed_state: true } } : z, zweiter ? zustaende.get(zweiter) : undefined);
	// Eine Gruppe aus Schlössern behauptet immer, sie könne die Falle ziehen. Kann es eins darin nicht, lehnt Home Assistant den ganzen Auftrag ab.
	if (g.falle && !einzelne(d.id, gehoert).every((x) => zieht_falle(gehoert.get(x)))) delete g.falle;
	if (d.kontakte && d.art === 'oeffnung') return aus_kontakten(g, d.kontakte, gehoert, name);
	if (d.art === 'tor' && d.kontakte) return mit_torkontakt(g, d.kontakte, gehoert, name);
	if (d.kontakte) g.kontakt = { ...kontakt_lesen(d.kontakte, gehoert, name).kontakt, ...(d.kontakte.griff ? { griff: d.kontakte.griff } : {}), ...(d.kontakte.innen ? { innen: true as const } : {}) };
	if (d.schalter) {
		// Weiß niemand, ob sie an sein soll, zeigt Hus lieber nichts.
		const s = zustaende.get(d.schalter);
		if (!s || schweigt(s)) return { ...g, weg: true };
		// Hängt sie an einer Steckdose, meldet sie sich ausgeschaltet nicht. Sie ist dann aus, nicht verschwunden.
		return s.state === 'on' ? { ...g, an: true } : { ...g, an: false, weg: false };
	}
	if (d.art === 'maschine' && d.begleiter && !g.weg) {
		const [ladung, rest] = [d.begleiter.ladung, d.begleiter.rest].map((x) => (x ? zahl(zustaende.get(x)?.state) : null));
		const { aus_um: aus, fertig_um: ende } = d.begleiter;
		const aus_um = g.an && aus ? Date.parse(zustaende.get(aus)?.state ?? '') / 1000 : NaN;
		const fertig_um = g.an && ende ? maschinenende(g.seit, zustaende.get(ende)?.state) : undefined;
		return { ...g, ...(fertig_um !== undefined ? { fertig_um } : {}), ...(ladung !== null ? { ladung: Math.round(ladung) } : {}), ...(rest !== null ? { rest: Math.round(rest) } : {}), ...(Number.isFinite(aus_um) ? { aus_um: Math.round(aus_um) } : {}) };
	}
	if (d.art === 'ventil') {
		const { fertig_um, stoerung, zuletzt, liter } = d.begleiter ?? {};
		const zeit = (x: string | undefined) => (x ? Date.parse(zustaende.get(x)?.state ?? '') / 1000 : NaN);
		const [bis, davor, menge] = [zeit(fertig_um), zeit(zuletzt), liter ? zahl(zustaende.get(liter)?.state) : null];
		return {
			...g,
			...(g.an && Number.isFinite(bis) ? { fertig_um: Math.round(bis) } : {}),
			...(stoerung && zustaende.get(stoerung)?.state === 'on' ? { stoerung: true as const } : {}),
			...(Number.isFinite(davor) ? { zuletzt: Math.round(davor) } : {}),
			...(menge !== null && menge >= 0.5 ? { liter: Math.round(menge) } : {})
		};
	}
	if (d.begleiter && !g.weg) {
		Object.assign(g, programm_lesen(d.begleiter, zustaende));
		const [laeuft, leistung, stoerung] = [d.begleiter.laeuft, d.begleiter.leistung, d.begleiter.stoerung].map((x) => (x ? zustaende.get(x) : undefined));
		if (stoerung?.state === 'on') return { ...g, laeuft: false, stoerung: true, seit: stoerung.seit };
		if (!laeuft || schweigt(laeuft)) return g;
		if (laeuft.state !== 'on') return { ...g, laeuft: false };
		// Auf zehn Watt genau: Sonst ginge jede Schwankung an alle offenen Seiten.
		const [n, je] = [zahl(leistung?.state), in_watt(leistung?.attributes.unit_of_measurement)];
		return { ...g, laeuft: true, seit: laeuft.seit, ...(d.dauerlauf ? { dauerlauf: laeuft.seit + d.dauerlauf * 3600 } : {}), ...(n !== null && je !== null ? { watt: Math.round((n * je) / 10) * 10 } : {}) };
	}
	if (d.art === 'klima' && d.heizsensor && !g.weg) {
		const s = zustaende.get(d.heizsensor.entity);
		// Meldet er sich nicht, gilt, was das Thermostat selbst sagt.
		if (!s || schweigt(s)) return g;
		// Ohne Einheit gilt die in der Einrichtung angegebene Einheit Watt.
		const je = s.attributes.unit_of_measurement == null ? 1 : in_watt(s.attributes.unit_of_measurement);
		const n = zahl(s.state);
		const watt = d.heizsensor.ab && n !== null && je !== null ? n * je : null;
		if (d.heizsensor.ab && watt === null) return g;
		const heizt = d.heizsensor.ab ? watt !== null && watt >= d.heizsensor.ab : s.state === 'on';
		// Auf zehn Watt genau: Sonst ginge jede Schwankung an alle offenen Seiten.
		return { ...g, heizt, ...(heizt && !d.heizsensor.ab ? { heizt_seit: s.seit } : {}), ...(heizt && watt !== null ? { heizt_watt: Math.round(watt / 10) * 10 } : {}) };
	}
	return d.art === 'tor' ? aus_antrieben(g, gehoert, name) : g;
}

/** Woran man erkennt, dass sich wirklich etwas geändert hat, nicht nur die Helligkeit. An einer Maschine zählt nur, ob sie läuft, nicht das Wort dafür. */
export const kern = (g: Geraet): string => [g.an, g.stand, g.zu, g.da, g.art === 'maschine' ? '' : g.text, ...(g.vermutet ? [g.vermutet] : []), ...(g.art === 'schalter' ? [g.laeuft, g.stoerung] : []), ...(g.art === 'klima' ? [g.heizt, g.heizt_watt] : []), ...(g.art === 'maeher' || g.art === 'sauger' ? [g.macht, g.stoerung] : []), ...(g.art === 'melder' ? [g.lang] : [])].map((x) => String(x)).join('|');
