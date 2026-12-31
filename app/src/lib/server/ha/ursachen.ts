/**
 * Aus Verlauf und Logbuch von Home Assistant wird, was mit einem Gerät war und wodurch.
 * Rein und getestet (tests/was_war.test.ts).
 *
 * Es braucht beides: Der Verlauf kennt jeden Zustand, auch „meldet sich nicht“, aber keine
 * Ursache. Das Logbuch kennt die Ursache, verschweigt aber, was vor einem Neustart war: Eine
 * Lampe, die danach als „aus“ wiederkommt, sähe dort aus, als hätte sie jemand ausgeschaltet.
 *
 * Nie steht da, welche Person es war. Kennungen von Benutzern vergleicht Hus nur mit der
 * eigenen. Beim Namen nennt es als Auslöser nur Tore, Türen, Fenster, Rollläden und Lampen, die
 * es ohnehin zeigt, sonst die Art und den Raum. Alles andere bleibt ungenannt: In Automationen,
 * Skripten, Helfern, Telefonen steckt oft ein Mensch („Anna kommt heim“, „Bens iPhone“).
 *
 * Und nichts ist geraten. Was eine Entity ist, sagt ihre Klasse oder das Modell ihres Geräts, nie
 * ihr Name. Gehört eine Ursache nicht eindeutig zu einer Änderung, ist sie nicht bekannt.
 */
import { oeffnung_symbol, type Art, type Geraet } from '#lib/haus';
import type { Vorgang } from '#lib/was_war';
import { deuten, schweigt, type Def } from './modell';

/** Ein Zustand aus `history/history_during_period`, der älteste zuerst. */
export type Verlaufszeile = { s: string; lu: number; lc?: number };

/** Eine Zeile aus `logbook/get_events`, soweit Hus sie liest. */
export type Logzeile = {
	when: number;
	entity_id?: string;
	state?: string;
	/** Womit die Kette begann, die hierher führte. */
	context_event_type?: string;
	context_domain?: string;
	context_service?: string;
	context_message?: string;
	/** Bei einer Automation ihr Auslöser: „state of binary_sensor.…“, „sun event sunset“. */
	context_source?: string;
	context_user_id?: string;
};

/** Was Home Assistant über das Gerät hinter einem MQTT-Thema führt. */
export type MqttGeraet = { /** So beschreibt es Zigbee2MQTT: „Hue dimmer switch“. */ modell: string | null; /** Klassen seiner Entities. */ klassen: string[]; raum: string | null };

/** Was Hus über die Entity weiß, die eine Automation ausgelöst hat. */
export type Umfeld = {
	/** Der Benutzer, als der Hus in Home Assistant angemeldet ist. `null`: unbekannt. */
	hus: string | null;
	/** Benutzt ihn sonst niemand, kein Browser und kein anderes Programm? Nur dann war es Hus. */
	allein: boolean;
	klasse: (id: string) => string | null;
	/** Gehört sie zu einem wirklichen Gerät? Ein Helfer („Anna schläft“) hat keins. */
	am_geraet: (id: string) => boolean;
	/** Der Raum, in dem sie steht, wie er in Hus heißt. */
	raum: (id: string) => string | null;
	/** Das eine Gerät von Zigbee2MQTT, das so heißt. */
	mqtt: (name: string) => MqttGeraet | null;
	/** Das Gerät, wenn Hus es zeigt. */
	geraet: (id: string) => Pick<Def, 'art' | 'lang'> | undefined;
	/** Nimmt Home Assistant ihren Stand nur an? Dann sagt der Verlauf, was es schickte, und nicht, was geschah. */
	geraten?: (id: string) => boolean;
	/** Dreht sie nur Lamellen? Dann fuhr nichts hoch oder herunter. */
	dreht_nur?: (id: string) => boolean;
	/** Oder kann sie auch das? Dann meldet mancher Antrieb eine Fahrt, wenn sich nur die Lamellen drehen. */
	dreht_auch?: (id: string) => boolean;
};

/* ------------------------------------------------------------------ */
/* Wodurch                                                              */
/* ------------------------------------------------------------------ */

export const UNBEKANNT = 'Ursache nicht bekannt';
/** Hier fehlen die Worte dann: Ein Kontakt meldet nur, ob auf oder zu ist, und eine Maschine startet man an ihr selbst. Sonst stünde zwanzigmal dasselbe da. Schaltet eine Automation, etwa eine Heizung, steht sie auch hier. */
const VON_HAND: ReadonlySet<Art> = new Set<Art>(['oeffnung', 'maschine']);

type Richtung = 'auf' | 'zu';
/** Worüber etwas kam, und was dabei verlangt war, wenn Home Assistant es nennt. */
type Ursache = { text: string; aus?: string; befehl?: Befehl };
type Befehl = { wort: string; will: Richtung | 'halt' };

const KONTAKT = new Set(['door', 'window', 'opening', 'garage_door']);
const MESSWERT: Record<string, string> = { illuminance: 'Helligkeit', temperature: 'Temperatur', humidity: 'Feuchte', power: 'Leistung', wind_speed: 'Wind', precipitation: 'Regen' };
/** Beim Namen nur, was einen festen Platz hat, und nur in der Form, in der Home Assistant so etwas führt: Auch wenn jemand einen Helfer oder ein Telefon als Licht einrichtet, bleibt es eins. */
const BENANNT: Partial<Record<Art, string[]>> = { tor: ['cover'], rollladen: ['cover'], markise: ['cover'], schloss: ['lock'], oeffnung: ['binary_sensor', 'sensor'], licht: ['light', 'switch'] };
/** So beschreibt Zigbee2MQTT, was man in der Hand hat oder an der Wand drückt. „switch“ allein genügt nicht: So heißen auch Relais, und die melden sich auch, wenn sie jemand aus der Ferne schaltet. */
const HANDSENDER = /push ?button|\bbuttons?\b|\bremote\b|wireless .*\bswitch|\bdimmer switch|hue wall switch module|tr[aå]dfri on\/off switch|friends of hue|\bknob\b|\bscene (switch|controller)/i;
const SCHALTET_SELBST = /relay|plug|socket|outlet|light|bulb|siren|thermostat|curtain|blind|shutter/i;

const domain = (id: string) => id.slice(0, id.indexOf('.'));

/** Der Auslöser einer Automation. `hier`: Im selben Raum braucht er nicht noch einmal zu stehen. */
function ausloeser(quelle: string, u: Umfeld, hier: string | null): string {
	const mit_raum = (was: string, raum: string | null) => (raum && raum !== hier ? `${was} ${raum}` : was);
	const id = /^(?:numeric )?state of ([\da-z_]+\.[\da-z_]+)/.exec(quelle)?.[1];
	if (id) {
		const klasse = u.klasse(id) ?? '';
		const g = u.geraet(id);
		if (g && BENANNT[g.art]?.includes(domain(id))) return `Automation: ${g.lang}`;
		switch (domain(id)) {
			case 'zone':
			case 'person':
			case 'device_tracker':
				return 'Automation: Anwesenheit';
			case 'event':
				// Ohne Klasse kann es alles sein, auch eine neue Fassung oder eine Nachricht.
				return klasse === 'button' ? mit_raum('Taster', u.raum(id)) : klasse === 'doorbell' ? mit_raum('Klingel', u.raum(id)) : klasse === 'motion' ? mit_raum('Bewegungsmelder', u.raum(id)) : 'Automation';
			case 'binary_sensor':
				// „occupancy“ heißt auch „Bett belegt“, als Helfer aus einer Waage. `presence` meint in Home Assistant, ob jemand zu Hause ist.
				if (klasse === 'motion' || (klasse === 'occupancy' && u.am_geraet(id))) return mit_raum('Bewegungsmelder', u.raum(id));
				return klasse === 'presence' ? 'Automation: Anwesenheit' : KONTAKT.has(klasse) ? mit_raum('Automation: Kontakt', u.raum(id)) : 'Automation';
			case 'switch':
				return u.am_geraet(id) ? mit_raum('Automation: Schalter', u.raum(id)) : 'Automation';
			case 'light':
				return mit_raum('Automation: Licht', u.raum(id));
			case 'climate':
				return mit_raum('Automation: Thermostat', u.raum(id));
			case 'sensor':
				return Object.hasOwn(MESSWERT, klasse) ? mit_raum(`Automation: ${MESSWERT[klasse]}`, u.raum(id)) : 'Automation';
			case 'sun':
				return 'Automation: Sonnenstand';
			case 'schedule':
				return 'Automation: Zeitplan';
			case 'calendar':
				return 'Automation: Kalender';
			default:
				// Helfer, Knöpfe auf einer Seite, Fernseher, Unbekanntes.
				return 'Automation';
		}
	}
	if (/^sun event sunset/.test(quelle)) return 'Automation: Sonnenuntergang';
	if (/^sun event sunrise/.test(quelle)) return 'Automation: Sonnenaufgang';
	if (/^time\b/.test(quelle)) return 'Automation: Uhrzeit';
	const m = mqtt_geraet(quelle, u);
	if (m && (m.klassen.includes('button') || (HANDSENDER.test(m.modell ?? '') && !SCHALTET_SELBST.test(m.modell ?? '')))) return mit_raum('Taster', m.raum);
	if (m && (m.klassen.includes('motion') || m.klassen.includes('occupancy'))) return mit_raum('Bewegungsmelder', m.raum);
	return 'Automation';
}

/** Zigbee2MQTT: „zigbee2mqtt/Flur Taster/action“ oder ohne „/action“. Ein Schrägstrich darf vorn wie im Namen stehen, also gilt der längste Teil, der so heißt wie ein Gerät. Was der Name sagt, zählt nicht. */
function mqtt_geraet(quelle: string, u: Umfeld): MqttGeraet | null {
	const teile = /^mqtt topic (.+?)(?:\/action)?$/.exec(quelle)?.[1].split('/') ?? [];
	for (let i = 1; i < teile.length; i++) {
		const m = u.mqtt(teile.slice(i).join('/'));
		if (m) return m;
	}
	return null;
}

export function ursache(z: Logzeile | undefined, u: Umfeld, hier: string | null = null): Ursache | null {
	if (!z) return null;
	if (z.context_domain === 'automation') return { text: ausloeser(z.context_source ?? z.context_message?.replace(/^triggered by /, '') ?? '', u, hier) };
	if (z.context_domain === 'homekit') {
		const m = /^send command (\w+)(?: to (\d+)\b)?/.exec(z.context_message ?? '');
		return { text: 'Home-App', aus: 'aus der Home-App', befehl: befehl(m?.[1], m?.[2]) };
	}
	if (z.context_domain === 'alexa') return { text: 'Alexa' };
	if (z.context_domain === 'google_assistant') return { text: 'Google Assistant' };
	if (z.context_user_id) {
		// Dahinter steht ein Mensch oder ein Programm mit seinem Zugang. Wer, bleibt hier. Startet jemand ein Skript, heißt das auch `turn_on`, sagt aber nichts über die Lampe.
		const b = AM_GERAET.has(z.context_domain ?? '') ? befehl(z.context_service) : undefined;
		if (u.hus && z.context_user_id !== u.hus) return { text: 'in Home Assistant', aus: 'in Home Assistant', befehl: b };
		return u.hus && u.allein ? { text: 'Hus', aus: 'aus Hus', befehl: b } : { text: 'Hus oder Home Assistant', aus: 'aus Hus oder Home Assistant', befehl: b };
	}
	return z.context_event_type === 'script_started' ? { text: 'Skript' } : null;
}

/** Aktionen dieser Bereiche gelten dem Gerät selbst. */
const AM_GERAET = new Set(['light', 'switch', 'input_boolean', 'cover', 'lock', 'homeassistant']);
const BEFEHLE: Record<string, Befehl> = {
	open_cover: { wort: 'Öffnen', will: 'auf' },
	close_cover: { wort: 'Schließen', will: 'zu' },
	stop_cover: { wort: 'Stopp', will: 'halt' },
	unlock: { wort: 'Aufschließen', will: 'auf' },
	open: { wort: 'Öffnen', will: 'auf' },
	lock: { wort: 'Abschließen', will: 'zu' },
	turn_on: { wort: 'An', will: 'auf' },
	turn_off: { wort: 'Aus', will: 'zu' }
};
/** Nur, wohin es gehen sollte, steht fest: „auf 30 %“ kann hoch wie herunter heißen. */
function befehl(was?: string, wert?: string): Befehl | undefined {
	if (was === 'set_cover_position' && (wert === '100' || wert === '0')) return { wort: `auf ${wert} %`, will: wert === '0' ? 'zu' : 'auf' };
	return was && Object.hasOwn(BEFEHLE, was) ? BEFEHLE[was] : undefined;
}

/**
 * Home Assistant schreibt alles, was sich in den fünf Sekunden nach einem Befehl tut, diesem
 * Befehl zu (`CONTEXT_RECENT_TIME_SECONDS`). Ging das Tor auf, obwohl „Schließen“ kam, nennt Hus
 * deshalb beides und behauptet nicht, das eine komme vom anderen. `dabei`: Die Ursache erklärt
 * schon etwas anderes, sicher ist nur, dass es kurz danach war.
 */
function grund(x: Ursache | null, wohin: Richtung, dabei = false): string {
	if (!x) return UNBEKANNT;
	if (x.befehl && x.aus && (dabei || x.befehl.will !== wohin)) return `kurz nach „${x.befehl.wort}“ ${x.aus}`;
	return dabei ? `kurz nach ${x.text}` : x.text;
}

/* ------------------------------------------------------------------ */
/* Was                                                                  */
/* ------------------------------------------------------------------ */

type Lage = { am: number; roh: string; g: Geraet; /** Davor hat es sich nicht gemeldet, seit: */ luecke?: number };
const wann = (z: Verlaufszeile) => z.lc ?? z.lu;

/** Gleiches zusammengefasst, Aussetzer herausgenommen und am nächsten Zustand vermerkt. `stumm_seit`: Es meldet sich auch jetzt nicht. */
function lagen(d: Def, verlauf: Verlaufszeile[]): { l: Lage[]; stumm_seit: number | null } {
	const l: Lage[] = [];
	let weg_seit: number | null = null;
	for (const z of verlauf) {
		const am = wann(z);
		const so = { state: z.s, attributes: {}, seit: am };
		const g = deuten(d, so);
		if (g.weg || schweigt(so)) {
			weg_seit ??= am;
			continue;
		}
		if (weg_seit === null && l.at(-1) && lage(l.at(-1)!.g) === lage(g)) continue;
		l.push({ am, roh: z.s, g, ...(weg_seit === null ? {} : { luecke: weg_seit }) });
		weg_seit = null;
	}
	return { l, stumm_seit: weg_seit };
}
const lage = (g: Geraet) => [g.an, g.stand, g.zu, g.faehrt, g.stoerung, ist_laden(g) ? g.pos : ''].join('|');
/** Was sich nur weit oder weniger weit ausfahren lässt. */
const ist_laden = (g: Pick<Geraet, 'art'>) => g.art === 'rollladen' || g.art === 'markise';

/**
 * Eine Gruppe nennt Home Assistant „zu“, auch wenn sich eins ihrer Tore oder Fenster nicht
 * meldet. Dann weiß es niemand, wie in modell.ts › ablesen. Fiele ein offenes aus, stünde hier
 * sonst „ging zu“. In diesen Zeiten gilt die Gruppe deshalb als stumm.
 */
export function mit_ausfaellen(gruppe: Verlaufszeile[], mitglieder: Verlaufszeile[][]): Verlaufszeile[] {
	if (!mitglieder.length) return gruppe;
	const aus: Verlaufszeile[] = [];
	const stand: (string | undefined)[] = mitglieder.map(() => undefined);
	let eigener: string | undefined;
	const zu = (s: string) => s === 'closed' || s === 'off';
	const alle = [...mitglieder.flatMap((l, i) => l.map((z) => ({ z, i }))), ...gruppe.map((z) => ({ z, i: -1 }))].sort((a, b) => wann(a.z) - wann(b.z));
	for (const { z, i } of alle) {
		if (i < 0) eigener = z.s;
		else stand[i] = z.s;
		if (eigener === undefined) continue;
		const stumm = zu(eigener) && stand.some((s) => s !== undefined && schweigt({ state: s, attributes: {}, seit: 0 }));
		// Die Gruppe rechnet einen Augenblick später nach als ihr Mitglied. Bis dahin gilt, was vorher galt.
		if (!stumm && zu(eigener) && stand.some((s) => s !== undefined && !zu(s))) continue;
		const s = stumm ? 'unknown' : eigener;
		if (aus.at(-1)?.s !== s) aus.push({ s, lu: wann(z) });
	}
	return aus;
}

/** Stand es nach dem Aussetzer anders da als davor? Fährt es gerade, zählt, von wo es kam: Ein Tor, das zufährt, war offen. */
const anders = (davor: Geraet, g: Geraet) => (davor.faehrt || g.faehrt ? ziel(davor) !== woher(g) : lage(davor) !== lage(g));

type Worte = { titel: string; symbol: string; danach?: Vorgang['danach'] };

/** `ab`: wann es losging, Millisekunden. So weit zurück muss das Logbuch reichen, damit die Ursache darin steht. */
export type Gedeutet = Vorgang & { ab: number };

/** So lange schreibt Home Assistant einem Befehl zu, was sich tut, in Sekunden. */
const NACHLAUF_S = 5;

/** Was mit einem Gerät war, das Neueste zuerst. */
export function vorgaenge(d: Def, verlauf: Verlaufszeile[], log: Logzeile[], u: Umfeld, hier: string | null = null): Gedeutet[] {
	const { l, stumm_seit } = lagen(d, verlauf);
	/** Verlauf und Logbuch lesen dieselbe Zeit aus derselben Zeile. Passt keine genau oder passen zwei, wäre jede geraten. */
	const zeile = (x: Lage) => {
		const p = log.filter((z) => z.entity_id === d.id && z.state === x.roh && Math.abs(z.when - x.am) < 0.001);
		return p.length === 1 ? p[0] : undefined;
	};
	const aus: Gedeutet[] = [];
	const geraten = !!u.geraten?.(d.id);
	const dreht_nur = !!u.dreht_nur?.(d.id);
	const dreht_auch = !!u.dreht_auch?.(d.id);
	const ms = (x: Lage) => Math.round(x.am * 1000);
	const dazu = (x: Lage, w: Worte, g: string | null, mehr: Partial<Vorgang> = {}) => void aus.push({ am: ms(x), ab: ms(x), titel: w.titel, symbol: w.symbol, grund: g, ...(w.danach ? { danach: w.danach } : {}), ...mehr });

	/** Was zuletzt einer Ursache zugeschrieben wurde. Kommt im selben Nachlauf noch eine Änderung mit derselben, war sie vielleicht nur dabei. */
	let zuletzt: { schluessel: string; am: number } | null = null;
	const wodurch = (x: Lage, wohin: Richtung, dabei = false): string => {
		const z = zeile(x);
		const w = ursache(z, u, hier);
		if (!z || !w) return UNBEKANNT;
		const schluessel = [z.context_event_type, z.context_domain, z.context_service, z.context_message, z.context_source, z.context_user_id].join('|');
		if (zuletzt?.schluessel === schluessel && x.am - zuletzt.am <= NACHLAUF_S) return grund(w, wohin, true);
		zuletzt = { schluessel, am: x.am };
		return grund(w, wohin, dabei);
	};

	for (let i = 1; i < l.length; i++) {
		const [davor, x, danach] = [l[i - 1], l[i], l[i + 1]];
		/** So ist es noch, und es meldet sich. */
		const noch = !danach && stumm_seit === null;
		if (x.luecke !== undefined) {
			// Kam es wieder und stand anders da, ist das kein „ging auf“: Wann es geschah und wodurch, hat niemand gesehen.
			if (anders(davor.g, x.g)) aus.push({ am: Math.round(x.luecke * 1000), ab: Math.round(x.luecke * 1000), bis: ms(x), titel: 'meldete sich nicht', symbol: 'ohne-netz', grund: `danach ${steht(x.g, dreht_nur)}`, ...(!x.g.faehrt && ist_auf(x.g) ? { danach: ist_auf(x.g) } : {}) });
			if (!x.g.faehrt) continue;
		}
		if (x.g.stoerung) {
			dazu(x, { titel: noch ? 'klemmt' : 'klemmte', symbol: 'warnung', danach: 'klemmt' }, wodurch(x, 'zu', true));
			continue;
		}
		const wohin = richtung(davor.g, x.g);
		if (geraten && !x.g.faehrt && !davor.g.faehrt) {
			dazu(x, sollte(d, wohin, dreht_nur), wodurch(x, wohin));
			continue;
		}
		if (ist_laden(d)) {
			const [jetzt, vorhin, hin, her] = dreht_nur || d.behang === 'vorhang' ? ['geht', 'ging', 'auf', 'zu'] : ['fährt', 'fuhr', ...(d.art === 'markise' ? ['aus', 'ein'] : ['hoch', 'herunter'])];
			// Mancher meldet auch, dass er fährt, wenn sich nur seine Lamellen drehen. Danach steht der Behang, wo er war, und gibt es nur sie, war es weder „auf“ noch „zu“.
			// Den Befehl nennt Home Assistant nicht immer. Hing er davor und gleich danach ganz unten, waren es die Lamellen: Wer hochfährt und wieder herunter, meldet beides.
			const z = zeile(x);
			const befohlen = /_cover_tilt/.test(`${z?.context_service} ${z?.context_message}`);
			const an_lamellen = dreht_nur ? !!danach : befohlen || (dreht_auch && davor.roh === 'closed' && danach?.roh === 'closed');
			if (x.g.faehrt && an_lamellen && (!danach || danach.roh === davor.roh)) {
				dazu(x, { titel: `${noch ? 'stellt' : 'stellte'} die Lamellen`, symbol: 'rollladen-halb' }, wodurch(x, wohin));
				continue;
			}
			// Wo er stehen blieb, steht nicht im Verlauf. Unterwegs anzuhalten ist hier nichts Besonderes.
			if (x.g.faehrt || !davor.g.faehrt) dazu(x, { titel: `${x.g.faehrt && noch ? jetzt : vorhin} ${wohin === 'auf' ? hin : her}`, symbol: d.art === 'markise' ? 'markise' : `rollladen-${wohin}` }, wodurch(x, wohin));
			continue;
		}
		if (x.g.faehrt) {
			// Ist auch das Ende nur angenommen, bleibt es dabei, dass es losfuhr.
			const fertig = danach && !geraten && danach.luecke === undefined && !danach.g.faehrt && !danach.g.stoerung && ziel(danach.g) === wohin;
			// Wie bei „seit“ überall in Hus: Offen ist es ab dem ersten Spalt, zu erst, wenn es zu ist.
			dazu(x, bewegt(d, wohin, fertig ? 'ganz' : noch ? 'gerade' : 'halb', davor.g.zu === false && !davor.g.stoerung), wodurch(x, wohin), fertig && wohin === 'zu' ? { am: ms(danach) } : {});
			continue;
		}
		// Die Bewegung davor steht schon da, mit ihrer Ursache.
		if (davor.g.faehrt && x.luecke === undefined) {
			if (ziel(x.g) !== davor.g.faehrt) dazu(x, blieb(d, x.g), wodurch(x, ziel(x.g), true), d.art === 'tor' && davor.g.faehrt === 'zu' ? { angefangen: ms(davor) } : {});
			continue;
		}
		const g = wodurch(x, wohin);
		// Ob es auf war, als es klemmte, weiß niemand. Dass es jetzt auf ist, heißt also nicht, dass es jemand aufschloss.
		dazu(x, davor.g.stoerung && !x.g.zu ? { titel: 'klemmte nicht mehr', symbol: 'schloss-offen' } : geschah(d, x.g), VON_HAND.has(d.art) && g === UNBEKANNT ? null : g);
	}
	// Seitdem weiß niemand, was ist, auch nicht, wie eine angefangene Fahrt ausging.
	if (stumm_seit !== null && l.length) aus.push({ am: Math.round(stumm_seit * 1000), ab: Math.round(stumm_seit * 1000), titel: 'meldet sich nicht mehr', symbol: 'ohne-netz', grund: null });
	return aus.reverse();
}

const ziel = (g: Geraet): 'auf' | 'zu' => (g.stand === 'zu' || g.zu === true || g.an === false || (ist_laden(g) && g.pos === 0) ? 'zu' : 'auf');
/** Wo es war, bevor es losfuhr. */
const woher = (g: Geraet): 'auf' | 'zu' => (g.faehrt ? (g.faehrt === 'auf' ? 'zu' : 'auf') : ziel(g));
const richtung = (davor: Geraet, g: Geraet): 'auf' | 'zu' => g.faehrt ?? (ist_laden(g) && davor.pos === g.pos ? 'auf' : ziel(g));
const ist_auf = (g: Geraet): Vorgang['danach'] => (g.stoerung ? 'klemmt' : g.stand === 'offen' || g.stand === 'gekippt' ? 'offen' : g.an ? 'an' : undefined);

function steht(g: Geraet, dreht_nur: boolean): string {
	if (g.stoerung) return 'verklemmt';
	if (g.art === 'schloss') return woher(g) === 'zu' ? 'abgeschlossen' : 'nicht abgeschlossen';
	if (dreht_nur || g.behang === 'vorhang') return woher(g) === 'zu' ? 'zu' : 'offen';
	if (g.art === 'rollladen') return woher(g) === 'zu' ? 'unten' : 'nicht mehr unten';
	if (g.art === 'markise') return woher(g) === 'zu' ? 'eingefahren' : 'ausgefahren';
	if (g.faehrt) return woher(g) === 'zu' ? 'zu' : 'offen';
	return g.stand ?? (g.an ? 'an' : 'aus');
}

/** Meldet sich das Gerät nicht zurück, steht im Verlauf nur, was Home Assistant ihm schickte. */
function sollte(d: Def, wohin: 'auf' | 'zu', dreht_nur: boolean): Worte {
	const auf = wohin === 'auf';
	if (d.art === 'schloss') return { titel: auf ? 'sollte aufschließen' : 'sollte abschließen', symbol: auf ? 'schloss-offen' : 'schloss' };
	const an_der_art = d.art === 'markise' ? 'markise' : d.art === 'rollladen' ? `rollladen-${wohin}` : tor_symbol(d, auf);
	if (d.art === 'markise' && !dreht_nur) return { titel: auf ? 'sollte ausfahren' : 'sollte einfahren', symbol: an_der_art };
	if (d.art === 'rollladen' && !dreht_nur && d.behang !== 'vorhang') return { titel: auf ? 'sollte hochfahren' : 'sollte herunterfahren', symbol: an_der_art };
	return { titel: auf ? 'sollte aufgehen' : 'sollte zugehen', symbol: an_der_art };
}
/** Auch ein Fenster mit Antrieb ist ein Tor, sieht aber aus wie ein Fenster. */
const tor_symbol = (d: Def, offen: boolean) => oeffnung_symbol({ art: 'tor', form: d.form, stand: offen ? 'offen' : 'zu' });

/** Eine Bewegung: zu Ende gebracht, abgebrochen oder noch im Gang. `war_auf`: Ein Schloss, das schon auf ist, zieht nur noch die Falle, und die Tür springt auf. */
function bewegt(d: Def, wohin: 'auf' | 'zu', wie: 'ganz' | 'halb' | 'gerade', war_auf = false): Worte {
	if (d.art === 'schloss') {
		if (wohin === 'auf' && war_auf) return { titel: { ganz: 'geöffnet', halb: 'fing an zu öffnen', gerade: 'öffnet' }[wie], symbol: 'schloss-offen' };
		const w = wohin === 'zu' ? { ganz: 'abgeschlossen', halb: 'fing an abzuschließen', gerade: 'schließt ab' } : { ganz: 'aufgeschlossen', halb: 'fing an aufzuschließen', gerade: 'schließt auf' };
		return { titel: w[wie], symbol: wohin === 'zu' ? 'schloss' : 'schloss-offen' };
	}
	const w = wohin === 'zu' ? { ganz: 'ging zu', halb: 'fing an zu schließen', gerade: 'schließt' } : { ganz: 'ging auf', halb: 'fing an zu öffnen', gerade: 'öffnet' };
	return { titel: w[wie], symbol: tor_symbol(d, wohin === 'auf'), ...(wohin === 'auf' ? { danach: 'offen' as const } : {}) };
}

/** Wollte in die eine Richtung und steht doch noch da, wo es war. */
function blieb(d: Def, g: Geraet): Worte {
	if (d.art === 'schloss') return { titel: g.zu ? 'blieb abgeschlossen' : 'blieb offen', symbol: g.zu ? 'schloss' : 'schloss-offen' };
	return g.stand === 'zu' ? { titel: 'blieb zu', symbol: tor_symbol(d, false) } : { titel: 'blieb offen stehen', symbol: tor_symbol(d, true), danach: 'offen' };
}

/** Ein Wechsel ohne Bewegung dazwischen. */
function geschah(d: Def, g: Geraet): Worte {
	switch (d.art) {
		case 'schloss':
			return { titel: g.zu ? 'abgeschlossen' : 'aufgeschlossen', symbol: g.zu ? 'schloss' : 'schloss-offen' };
		case 'tor':
			return bewegt(d, ziel(g), 'ganz');
		case 'oeffnung':
			return { titel: g.stand === 'gekippt' ? 'wurde gekippt' : g.stand === 'zu' ? 'ging zu' : 'ging auf', symbol: `${d.form ?? 'fenster'}-${g.stand}`, danach: ist_auf(g) };
		case 'schalter':
			return { titel: g.an ? 'eingeschaltet' : 'ausgeschaltet', symbol: d.zweck === 'kameras' ? (g.an ? 'kamera' : 'kamera-aus') : d.symbol, danach: ist_auf(g) };
		case 'maschine':
			return { titel: d.symbol === 'usv' ? (g.an ? 'Strom fiel aus' : 'wieder am Netz') : g.an ? 'fing an' : 'hörte auf', symbol: d.symbol, danach: ist_auf(g) };
		default:
			return { titel: g.an ? 'ging an' : 'ging aus', symbol: d.symbol, danach: ist_auf(g) };
	}
}
