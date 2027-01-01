/**
 * Das Haus im Speicher des Servers. Hält die Leitung zu Home Assistant,
 * baut aus Registern, Zuständen und den Abweichungen aus der Datenbank das
 * Haus (ha/modell.ts) und meldet jede Änderung an die offenen Seiten
 * (live.ts). Alles andere liest hier: `haus()`.
 */
import { asc } from 'drizzle-orm';
import { LEER, anwesenheit, sagt_nichts, tuer_am_schloss, tuer_kennung, type AblaufKurz, type Aenderung, type Auto, type Da, type Geraet, type Haus, type Leistung, type Leitungsstand, type Raum, type Vorhersage, type Woran } from '#lib/haus';
import type { Reichweite } from '#lib/ablauf_form';
import { nachholen } from '#lib/ablauf';
import { Aufsicht, type Fuehler } from '#lib/aufsicht';
import { Heizwache } from '#lib/heizung';
import { Wache, type Oeffnung, type Schaltername } from '#lib/abwesend';
import { in_watt } from '#lib/einheit';
import { appwahl_lesbar, bereinigt, gleich, type Apps, type Appwahl } from '#lib/apps';
import type { Grundriss } from '#lib/grundriss';
import { quellen_suchen, type Quelle } from '#lib/maschinenquelle';
import { maschinenwahl } from './ha/maschinenwahl';
import { HOECHSTENS as REGNER_HOECHSTENS, regner_fehler, type Regner } from '#lib/regner';
import { alle_teile, type Lampenteil, type Leuchte, type Leuchtenplan } from '#lib/leuchten';
import { tuername } from '#lib/riegel';
import type { Lichtplan } from '#lib/raumlicht';
import { GRUPPEN, ist_gruppe, type Gruppe } from '#lib/rollen';
import { blick, STEHT_S, type Himmelsblick } from '#lib/sonne';
import { kwh_je_tag } from '#lib/strom';
import { tueren_satz } from '#lib/tueren';
import { stunde_jetzt, tag_beginn, tag_plus, tag_schluessel, zeitzone } from '#lib/zeit';
import { hindernis, ZU_ALT, zu_alt } from '#lib/zugang';
import { abwesend_melden, klingel_erledigt, klingel_verwerfen, maschine_erledigt, maschinen_vergessen, personen_verwerfen, not_aus_unsicher, wieder_da } from './abwesend';
import { apps_lesen, apps_neu_fragen, aufgeloest, bekannte_apps, bilder_holen, kennungen_lesen } from './apps';
import { fahrten, reihenfolge } from './auftraege';
import { db } from './db';
import { ablauf, geraet, raum, type Ablauf, type GeraetAbweichung } from './db/schema';
import { einstellung_ersetzen, einstellung_lesen } from './einstellung';
import { ereignis, geaendert } from './ereignisse';
import { erkanntes, erkanntes_lesen, erkanntes_merken } from './erkannt';
import type { Bestand } from './fremdes';
import { grundriss_fehler } from './grundriss_pruefen';
import { lamellen, neigen, nur_lamellen } from './ha/lamellen';
import { ha_holen, HaFehler, Leitung, mit_frage } from './ha/leitung';
import { meldezeit } from './ha/meldepause';
import { ENTITY, ablesen, angenommen, antrieb_zustand, bauplan, deuten, einzelne, etagen_bauen, kann_stopp, kern, koennen, kontakt_steht, kurzname, merkmal, mit_allem, mit_mitgliedern, nimmt_an, schweigt, ungewisse, zuhoeren, type Bauplan, type Def, type HaZustand, type Kandidat, type Register } from './ha/modell';
import { ohne_art } from './ha/ohne_art';
import { eilig, folge, HAEUFUNG_MS, sammeln_ms, SAMMELN_MS, wovon, type Registermeldung } from './ha/register';
import { abgelehnt_merken, abgewiesen, ist_abgelehnt, zugang_herkunft, zugang_lesen } from './ha/zugang';
import { Laeufe, type LaufEreignis } from './lauf';
import { leuchten_bauen, leuchten_lesbar, leuchtet, meldung, mit_teilen } from './leuchten';
import { geht_auf, juengstes, klingel_lesbar, klingelt, type Klingel } from './klingel';
import { aus_dem_strom, ergaenzen as mit_strom, gemessen, laeuft_gerade, maschinen_einrichten, maschinen_lesen, rechnen, strom_von, vorbilder_lesen, wartezeit, zu_ende } from './durchgaenge';
import { fertig_melden } from './fertig';
import { auto_lesbar, auto_stand, euro_je_liter, type Autoquelle } from './auto';
import { muell_lesbar, steht_draussen, type Muell } from './muell';
import { bildweg, unterwegs_lesbar, type Unterwegsplan } from './unterwegsplan';
import { gaeste_modus } from './gaeste';
import { einzeilig, grund, ist_abfragefehler } from './log';
import { melden, serverzeit } from './live';
import { festhalten } from './momente';
import { vermutete_oeffnungen } from './nachfragen';
import { ergaenzen, fahrt, folgen, neu_verbunden, rasen, rasen_neu, vergessen } from './maeher';
import type { Abfuhr, Wanddaten } from '#lib/wand';
import { namen_mitgeben, type Wer } from './protokoll';
import { lichtplan_lesbar } from './raumlicht';
import { in_reichweite, nennt_nichts, type Zusammenhang } from './reichweite';
import { kennungen_merken, nachziehen, verlegen } from './umbenannt';
import { Merkzettel, type Lampe, type Mittel } from './rueckgaengig';
import { schlange } from './schlange';
import { OHNE_STROM, quellen_aus, type Eigene, type Prefs, type Stromquellen } from './stromquellen';
import { mit_eigener_angabe, selbst_einrichten, selbst_gemeldet, selbst_laeuft, selbst_lesen, selbst_rechnen, selbst_von, selbst_zu_ende } from './selbst';
import { haus_json } from './uebersicht';
import { kennt_tage, wetter_suchen } from './wetterquelle';
import { zone_aus_home_assistant } from './zeitzone';

let leitung: Leitung | null = null;
let leitungsstand: Leitungsstand = 'aus';
/** Warum sie weg ist, wenn Home Assistant durchaus antwortet. */
let woran: Woran | undefined;
/** Woran es genau liegt, in einem Satz für „Technik“. Auch wenn die Leitung steht und Hus nur nicht mehr lesen kann, was sich ändert. */
let im_weg: string | null = null;
export const was_im_weg_ist = () => im_weg;
/** Woran ein Einlesen scheiterte. Nimmt die Datenbank nichts an, hat das mit Home Assistant nichts zu tun, und die Abfrage gehört niemandem auf den Schirm. */
export function was_schiefging(f: unknown): string | null {
	if (!(f instanceof Error) || ist_abfragefehler(f)) return null;
	const { code, frage, message } = f instanceof HaFehler ? f : { message: grund(f) };
	// Dann ist es schon ein Satz von Hus.
	if (code === 'abgewiesen') return message;
	return hindernis({ code, frage, message: einzeilig(message, 200) }, leitung?.version ?? null);
}
let register: Register | null = null;
const zustaende = new Map<string, HaZustand>();
/**
 * Wovon Hus Meldungen bekommt. Von allem anderen kennt es nur, was beim letzten Einlesen galt, und das kann Stunden her sein.
 * `null`: Es hat eben erst alles gelesen.
 */
let hoert: Set<string> | null = new Set();
const gehoert = { get: (id: string) => (!hoert || hoert.has(id) ? zustaende.get(id) : undefined) };
/** Wie alles in Home Assistant heißt oder zuletzt hieß. Wer verschwindet, soll trotzdem beim Namen genannt werden. */
const namen = new Map<string, string>();
const ha_name = (id: string) => namen.get(id) ?? id.slice(id.indexOf('.') + 1).replaceAll('_', ' ');
/** In welcher Einheit ein Sensor misst oder zuletzt maß. Fällt er aus, sagt er es manchmal nicht mehr. */
const einheiten = new Map<string, string>();
export const einheit_von = (id: string) => einheiten.get(id);
function zustand_setzen(id: string, z: HaZustand, vorher: HaZustand | undefined) {
	zustaende.set(id, mit_mitgliedern(z, vorher));
	if (z.attributes.friendly_name) namen.set(id, String(z.attributes.friendly_name));
	if (typeof z.attributes.unit_of_measurement === 'string') einheiten.set(id, z.attributes.unit_of_measurement);
}
let plan: Bauplan | null = null;
let ablaeufe: Ablauf[] = [];
/** Was davon gerade läuft, mit Nachprüfen. */
export const laeufe = new Laeufe();

let geraete: Record<string, Geraet> = {};
let raeume: Raum[] = [];
let strom: Stromquellen = OHNE_STROM;
let mitte = 50;
let vorhersage: Vorhersage | null = null;
let nur_zeigen: Gruppe[] = [];
let grundriss: Grundriss | null = null;
/** Welche Lampen in einem Raum zusammen gedimmt werden. */
let lichtplan: Lichtplan = {};
let himmel: Himmelsblick | null = null;
/** Was unter Einstellungen › Leuchten steht, und was mit dem Haus daraus wird. */
let leuchtenplan: Leuchtenplan = {};
let leuchten: Leuchte[] = [];
/** Was unter Einstellungen › Regner steht. */
let regner: Regner[] = [];
let regner_stand = Date.now();
/** Zählt mit jeder Änderung hoch, auch über einen Neustart hinweg: So weiß eine offene Seite, was neuer ist, egal in welcher Reihenfolge es ankommt. */
let leuchten_stand = Date.now();
/** Wie oft die Verbindung zu Home Assistant weg war, seit Hus läuft. */
let abrisse = 0;
/** Zählt jeden Abriss, auch einen, während Home Assistant noch hochfährt. */
let leitung_nr = 0;
export const zahl_der_abrisse = () => abrisse;
/** Seit wann sie steht. */
let verbunden_seit: Date | null = null;
/** Seit wann die Verbindung davor weg war, Sekunden. 0: Hus läuft noch nicht so lange. */
let weg_seit = 0;

/**
 * Seit wann ein Zustand gilt. Home Assistant stellt die Uhr nach jedem
 * Neustart und nach jedem Aussetzer neu; dann bleibt hier die alte Zeit
 * stehen, solange sich der Zustand nicht geändert hat.
 */
const gedaechtnis = new Map<string, { kern: string; seit: number }>();
function mit_gedaechtnis(g: Geraet): Geraet {
	if (sagt_nichts(g)) return { ...g, seit: gedaechtnis.get(g.id)?.seit ?? g.seit };
	const k = kern(g);
	const alt = gedaechtnis.get(g.id);
	if (alt && alt.kern === k && alt.seit <= g.seit) return { ...g, seit: alt.seit };
	gedaechtnis.set(g.id, { kern: k, seit: g.seit });
	return g;
}

/**
 * Wann auf einem Fernseher zuletzt etwas lief, `true`: Es läuft noch. An `seit` ist das nicht zu sehen: Bei einer Pause bleibt er an, und
 * oft bleibt auch der Titel stehen, dann zählt es weiter ab dem Anfang des Films.
 */
const lief = new Map<string, number | true>();
function mit_lauf(g: Geraet): Geraet {
	if (g.laeuft) lief.set(g.id, true);
	else if (lief.get(g.id) === true) lief.set(g.id, g.seit || jetzt_s());
	const zuletzt = lief.get(g.id);
	return typeof zuletzt === 'number' ? { ...g, lief: zuletzt } : g;
}

const zahl_von = (id: string | null) => {
	const s = id ? zustaende.get(id)?.state : undefined;
	const n = s === undefined || s === '' ? NaN : Number(s);
	return Number.isFinite(n) ? n : null;
};

/** Alle zusammen, in Watt. Fehlt einer, weiß es niemand. `reicht_eine`: Dann zählt, wer sich meldet, denn mancher Wechselrichter schweigt, sobald die Sonne weg ist. */
function summe(l: string[], reicht_eine = false): number | null {
	const da = l.filter((id) => zahl_von(id) !== null);
	// Ohne den in einer fremden Einheit wäre die Summe zu klein und sähe richtig aus.
	if (!da.length || (da.length < l.length && !reicht_eine) || da.some((id) => in_watt(einheiten.get(id)) === null)) return null;
	return da.reduce((s, id) => s + gerundet(zahl_von(id)! * in_watt(einheiten.get(id))!), 0);
}
/** 0,123 kW sind 123 W und nicht 122,99999999999999. */
const gerundet = (n: number) => Math.round(n * 1000) / 1000;
const leistung = (): Leistung | null => {
	if (!strom.netz.length && !strom.sonne.length && !strom.speicher.length) return null;
	const [netz, sonne, speicher] = [summe(strom.netz), summe(strom.sonne, true), summe(strom.speicher)];
	const gerechnet = netz === null || (strom.speicher.length && speicher === null) ? null : Math.max(0, netz + (sonne ?? 0) + (speicher ?? 0));
	return { netz, sonne, ...(strom.speicher.length ? { speicher } : {}), haus: (strom.haus ? summe([strom.haus]) : null) ?? gerechnet };
};

/* ------------------------------------------------------------------ */
/* Lesen                                                                */
/* ------------------------------------------------------------------ */

export const jetzt_s = () => Math.floor(Date.now() / 1000);

const ablaeufe_kurz = (): AblaufKurz[] => ablaeufe.map((a) => ({ id: a.id, name: a.name, titel: a.titel, neben: a.neben, symbol: a.symbol, von: a.von, bis: a.bis, ...laeufe.kurz(a) }));

export const haus = (): Haus => ({ leitung: leitungsstand, ...(woran ? { woran } : {}), etagen: plan?.etagen ?? [], raeume, geraete, leistung: leistung(), ablaeufe: ablaeufe_kurz(), mitte, vorhersage, ...(leitung?.zugang.nurLesen ? { nur_lesen: true, nur_zeigen: ['alles' as const, ...Object.keys(GRUPPEN) as Gruppe[]] } : { nur_zeigen }), grundriss, leuchten, leuchten_stand, regner, regner_stand, licht: lichtplan, himmel, rasen: rasen(), geklingelt, muell_draussen, anwesend: da, bau: bau_nr, auto, apps, zeitzone: zeitzone() });
export const ablauf_von = (id: string): Ablauf | undefined => ablaeufe.find((a) => a.id === id);
export const alle_ablaeufe = (): readonly Ablauf[] => ablaeufe;
/** Für Einstellungen › Leuchten: jede Lampe mit allem, was in ihr steckt, und was eingestellt ist. */
export const lampen_zum_setzen = () => ({
	stand: leuchten_stand,
	eigen: leuchtenplan,
	lampen: [...(plan?.geraete.values() ?? [])]
		.filter((d) => d.art === 'licht' && d.id.startsWith('light.') && leuchtet(d.id, plan!.geraete, zustaende))
		.sort((a, b) => a.rang - b.rang || a.name.localeCompare(b.name, 'de', { numeric: true }))
		.map((d) => {
			const bereich = register?.bereiche.find((b) => b.area_id === d.raum)?.name ?? null;
			// „Pendelreihe 4“ statt „Wohnzimmer Pendelreihe 4“, wie bei den Lampen selbst.
			const kurz = (t: Lampenteil): Lampenteil => ({ ...t, name: kurzname(t.name, bereich), mittel: t.mittel.map(kurz) });
			const ganz = mit_teilen(d, plan!.geraete, zustaende, plan!.lumen);
			return { ...ganz, raum: d.raum, mittel: ganz.mittel.map(kurz) };
		})
});
/** Alles, was in den Lampen steckt. Auch darauf hört Hus: Wer etwas aufteilt oder blinken lässt, braucht den Stand von jetzt. */
const in_den_lampen = () => lampen_zum_setzen().lampen.flatMap((l) => [...alle_teile([l]).map((t) => t.id), ...einzelne(l.id, zustaende)]);
const mittel_stand = (id: string) => ({ ...meldung(id, zustaende.get(id)), brightness: zustaende.get(id)?.attributes.brightness }) satisfies Mittel;
const lampe_stand = (id: string): Lampe => ({ ...mittel_stand(id), mitglieder: einzelne(id, zustaende), einzeln: einzelne(id, zustaende).filter((x) => x.startsWith('light.') && zustaende.has(x)).map(mittel_stand) });
/** Was eine Lampe oder ein Teil von ihr gerade meldet, bei einer Gruppe auch jedes Leuchtmittel. Andere Lampen gibt es nicht. */
export const leuchtmittel_stand = (id: string) => (zustaende.has(id) && alle_teile(lampen_zum_setzen().lampen).some((x) => x.id === id) ? lampe_stand(id) : null);
/** Für „Rückgängig“ nach „Alle aus“ (rueckgaengig.ts). */
const zettel = new Merkzettel();
export const licht_merken = (wer: string, ziel: string, ids: string[]) => zettel.merken(wer, ziel, ids.filter((x) => x.startsWith('light.')).map(lampe_stand), Date.now());
export const licht_einloesen = (wer: string, ziel: string, nr: number | undefined) => zettel.einloesen(wer, ziel, nr, Date.now(), lampe_stand);
export const licht_worum = (wer: string, ziel: string, nr: number | undefined) => zettel.worum(wer, ziel, nr, Date.now());
/** Die Fernbedienung eines Apple TV. */
export const fern_von = (id: string) => plan?.geraete.get(id)?.fern;
export const kandidaten = (): Kandidat[] => plan?.kandidaten ?? [];
/** Alles, was Temperatur oder Feuchte misst, und was Hus in diesem Raum von selbst nimmt (raumfuehler.ts). */
export const messstellen = (raum: string) => ({ alle: plan?.messstellen ?? [], von_selbst: plan?.fuehler.get(raum)?.von_selbst });
export const alle_bereiche = () =>
	(register?.bereiche ?? []).map((b) => {
		const r = plan?.raeume.find((x) => x.id === b.area_id);
		return { id: b.area_id, name: r?.name ?? b.name, ha_name: b.name, sichtbar: !!r };
	});
/** Alle Etagen, auch die, auf denen noch kein Raum liegt. */
export const alle_etagen = () => (register ? etagen_bauen(register) : []);
/** Was es in diesem Haus gibt, um in einer geladenen Datei zu finden, was es nicht gibt (fremdes.ts). `null`: Hus kennt noch keins. */
export const bestand = (): Bestand | null =>
	register && plan && { etagen: [...new Set([...plan.etagen.map((e) => e.id), ...register.etagen.map((e) => e.floor_id)])], raeume: register.bereiche.map((b) => b.area_id), entities: zustaende };
/**
 * An welche Schlösser und Tore ein Skript oder eine Szene kommt. Jedes Mal frisch gefragt: Dass jemand ein Skript ändert, meldet Home
 * Assistant nicht.
 */
export async function reichweite(entity: string): Promise<Reichweite> {
	const immer = !!plan?.einlass(entity);
	const [l, r, da] = [wenn_da(), register, zustaende.get(entity)];
	// Was gerade fehlt oder ausgefallen ist, dazu nennt Home Assistant auch nichts.
	if (!l || !r || !da || da.state === 'unavailable') return { immer, nahe: null, stumm: true };
	const z: Zusammenhang | null = entity.startsWith('script.') ? await l.frage<Zusammenhang>({ type: 'search/related', item_type: 'script', item_id: entity }, 5000).catch(() => null) : { entity: einzelne(entity, zustaende) };
	if (!z) return { immer, nahe: null, stumm: true };
	const nahe = z ? in_reichweite(z, r, entity).filter((x) => x !== entity && gibt_einlass(x)) : [];
	if (!z || (!nahe.length && nennt_nichts(z, r, entity))) return { immer, nahe: null };
	// Eine Szene steht neben dem Schloss, das in ihr steckt, nicht noch einmal da. Sortiert, denn Home Assistant nennt sie jedes Mal anders.
	return { immer, nahe: [...new Set(nahe.filter((x) => !einzelne(x, zustaende).some((y) => y !== x && nahe.includes(y))).map(name_von))].sort((a, b) => a.localeCompare(b, 'de', { numeric: true })) };
}
/** Woraus ein Ablauf werden kann. */
export const skripte = () =>
	[...zustaende]
		.filter(([id]) => /^(script|scene)\./.test(id))
		.map(([id, z]) => ({ id, name: String(z.attributes.friendly_name ?? id) }))
		.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
export const stromquellen = () => strom;
/** Nur Namen und mögliche Ereignisse, keine Zustände oder Kamerabilder. Erst beim Öffnen von „Klingel und Kamera“. */
export function besuchsquellen() {
	return [...zustaende].flatMap(([id, z]) => {
		if (!ENTITY.test(id) || !/^(binary_sensor|input_boolean|event|switch)\./.test(id)) return [];
		const arten = z.attributes.event_types;
		return [{ id, name: name_von(id), arten: id.startsWith('event.') && Array.isArray(arten) ? arten.filter((a): a is string => typeof a === 'string' && /^[\w-]{1,40}$/.test(a)) : undefined }];
	});
}
/** Auswahl für die Wand. Keine Standorte oder Bildadressen. Die Vorschau fragt erst nach der Wahl einer Person nach dem Bild. */
export function wandquellen() {
	type Quelle = { id: string; name: string };
	const tank: Quelle[] = [], reichweite: Quelle[] = [], stand: Quelle[] = [], muell: Quelle[] = [];
	const personen: (Quelle & { bild: boolean })[] = [];
	const preis: (Quelle & { statistik: boolean })[] = [];
	const zonen = new Set<string>();
	for (const [id, { attributes: a }] of zustaende) {
		if (!ENTITY.test(id)) continue;
		const q = { id, name: name_von(id) };
		const einheit = a.unit_of_measurement ?? einheit_von(id);
		if (id.startsWith('person.')) personen.push({ id, name: String(a.friendly_name ?? id.slice(7)), bild: !!bildweg(a.entity_picture) });
		else if (id.startsWith('zone.') && id !== 'zone.home' && typeof a.friendly_name === 'string' && a.friendly_name.trim()) zonen.add(a.friendly_name);
		else if (/^(binary_sensor|input_boolean|switch)\./.test(id)) muell.push(q);
		else if (id.startsWith('sensor.')) {
			if (a.device_class === 'timestamp') stand.push(q);
			else if (einheit === '%') tank.push(q);
			else if (einheit === 'km') reichweite.push(q);
			else if (euro_je_liter(einheit)) preis.push({ ...q, statistik: a.state_class === 'measurement' });
		}
	}
	const nach_name = (a: Quelle, b: Quelle) => a.name.localeCompare(b.name, 'de', { numeric: true });
	for (const liste of [tank, reichweite, stand, preis, muell, personen]) liste.sort(nach_name);
	const kalender = Object.values(geraete).some((g) => g.art === 'kalender' && g.symbol === 'muell');
	return { tank, reichweite, stand, preis, muell, personen, zonen: [...zonen].sort((a, b) => a.localeCompare(b, 'de')), kalender };
}
/** Woran sich eine Maschine erkennen ließe, für „Erste Schritte“. Was schon einer gehört oder das ganze Haus misst, fehlt. */
export function maschinenquellen(jetzt: ReadonlyMap<string, Pick<HaZustand, 'state' | 'attributes'>> = zustaende): Quelle[] {
	if (!register) return [];
	const maschinen = [...(plan?.geraete.values() ?? [])].filter((d) => d.art === 'maschine' || d.begleiter);
	const vergeben = maschinen.flatMap((d) => [d.id, d.begleiter?.leistung ?? '', d.begleiter?.laeuft ?? '']);
	// Manche meldet sich gleich mehrfach. An einer Steckdosenleiste hängen dagegen zwei.
	const geraet_von = new Map(register.entities.map((e) => [e.entity_id, e.device_id]));
	const eingetragen = maschinen.map((d) => ({ geraet: geraet_von.get(d.id), sorte: d.symbol }));
	return quellen_suchen(jetzt, register.entities, register.geraete, new Set([...vergeben, ...strom.netz, ...strom.sonne, ...strom.speicher, strom.haus ?? ''])).filter(
		(q) => !eingetragen.some((m) => m.geraet && m.geraet === geraet_von.get(q.id) && (q.wie === 'selbst' || q.passt === m.sorte))
	);
}
/** Dasselbe, frisch gefragt: Auf diese Entities hört Hus nicht, und manche Maschine erkennt es nur an dem, was sie gerade sagt. */
export async function maschinenquellen_frisch(geraete: GeraetAbweichung[]) {
	const roh = await wenn_da()?.frage<RohZustand[]>({ type: 'get_states' }).catch(() => null);
	return maschinenwahl(register, roh ? new Map(roh.map((z) => [z.entity_id, z])) : zustaende, kandidaten(), geraete, new Set([...strom.netz, ...strom.sonne, ...strom.speicher, strom.haus ?? '']));
}
/** Kontakte, von denen niemand sagt, was sie sind. Hus zeigt sie nicht, hört aber darauf: Unter „Türen durchgehen“ springt ihr Stand mit, und so findet man heraus, welche Tür das ist. */
const raetsel = () => vermutete_oeffnungen(plan?.kandidaten ?? []).map((k) => k.id);
export const stand_der_raetsel = () => Object.fromEntries(raetsel().map((id) => [id, kontakt_steht(gehoert.get(id))]));
/** Was es in Home Assistant gibt und Hus nicht zeigt, für die Suche in den Einstellungen. */
export const geraete_ohne_art = () => (register && plan ? ohne_art(register, zustaende, plan.kandidaten, maschinenquellen(), (id) => !!hoert?.has(id)) : []);
export const zahl_der_entities = () => zustaende.size;

/** Ein Gerät, wie der Bauplan es kennt, ohne Zustand. */
export const def_von = (id: string): Def | undefined => plan?.geraete.get(id);
/** Die einzelnen Tore, Türen oder Fenster einer Gruppe, durch Gruppen hindurch, mit ihrem Zustand von jetzt. Sonst leer. */
export const teile_von = (id: string): { id: string; state: string }[] => einzelne(id, zustaende).flatMap((x) => (x !== id && zustaende.has(x) ? [{ id: x, state: zustaende.get(x)!.state }] : []));
const klasse_von = (id: string): string | null => {
	const k = zustaende.get(id)?.attributes.device_class;
	return typeof k === 'string' ? k : null;
};
/** Klasse und Raum einer Entity, auch einer, die Hus nicht zeigt, etwa eines Tasters, und ob sie zu einem wirklichen Gerät gehört. */
export function entity_info(id: string): { klasse: string | null; raum: string | null; am_geraet: boolean } {
	const e = register?.entities.find((x) => x.entity_id === id);
	return { klasse: klasse_von(id), raum: e?.area_id ?? register?.geraete.find((g) => g.id === e?.device_id)?.area_id ?? null, am_geraet: !!e?.device_id };
}
/** Das Gerät von Zigbee2MQTT, das so heißt, wie Home Assistant es führt. Heißen zwei so, weiß niemand, welches gemeint ist. */
export function zigbee_geraet(name: string): { modell: string | null; klassen: string[]; raum: string | null } | null {
	const l = register?.geraete.filter((g) => (g.name === name || g.name_by_user === name) && g.identifiers?.some((x) => x[0] === 'mqtt' && String(x[1]).startsWith('zigbee2mqtt_'))) ?? [];
	if (l.length !== 1) return null;
	const klassen = register!.entities.filter((e) => e.device_id === l[0].id && /^(event|binary_sensor)\./.test(e.entity_id)).flatMap((e) => klasse_von(e.entity_id) ?? []);
	return { modell: l[0].model ?? null, klassen, raum: l[0].area_id ?? null };
}
/** Gibt es diese Integration in Home Assistant? */
export const gibt_integration = (name: string): boolean => !!register?.entities.some((e) => e.platform === name && !e.disabled_by);
/** Welche Geräte in Pleje schon zu einem hier gehören (pflege.ts). */
export const gepflegte = (): Set<number> => new Set([...(plan?.geraete.values() ?? [])].flatMap((d) => d.pflege || []));
/** Wer in Home Assistant eine Person ist, auch wenn Hus sie nicht zeigt. */
export const namen_der_personen = (): string[] => [...zustaende].filter(([id]) => id.startsWith('person.')).map(([id, z]) => String(z.attributes.friendly_name ?? id.slice(7)));

/** Die Leitung für alles, was darüber hinausgeht (Schalten, Verlauf). */
export function noetig(): Leitung {
	if (!leitung?.steht || leitungsstand !== 'ja') throw new HaFehler(leitungsstand === 'startet' ? 'Home Assistant startet gerade.' : woran ? 'Hus kommt gerade nicht an Home Assistant heran.' : 'Home Assistant ist gerade nicht erreichbar.', 'getrennt');
	return leitung;
}

/** Für die Einstellungen: mit wem Hus verbunden ist und als wer. */
export async function verbindung_info() {
	if (!leitung?.steht || leitungsstand !== 'ja') return null;
	const l = leitung;
	const [c, u] = await Promise.all([
		l.frage<{ version?: string; location_name?: string }>({ type: 'get_config' }, 5000).catch(() => null),
		l.frage<{ name?: string; is_admin?: boolean }>({ type: 'auth/current_user' }, 5000).catch(() => null)
	]);
	return { version: c?.version ?? null, name: c?.location_name ?? null, benutzer: u?.name ?? null, admin: u?.is_admin ?? null, seit: verbunden_seit?.toISOString() ?? null, raeume: raeume.length, geraete: Object.keys(geraete).length, entities: zustaende.size };
}

/* ------------------------------------------------------------------ */
/* Abläufe                                                              */
/* ------------------------------------------------------------------ */

/** Skript oder Szene eines Ablaufs → wann zuletzt gestartet, Sekunden. */
const gestartet = new Map<string, number>();
function startzeit(entity: string): number {
	const z = zustaende.get(entity);
	const t = Date.parse(String(entity.startsWith('scene.') ? z?.state : z?.attributes.last_triggered));
	return sekunden(t / 1000);
}

/**
 * Eigene Starts, die Home Assistant noch melden wird, je Skript. Die Meldung
 * kommt mal vor und mal nach der Antwort auf den Aufruf, und beides zusammen ist
 * ein Start. An der Uhrzeit ließe sich das nicht erkennen, die Uhren gehen
 * verschieden.
 */
type EigenerStart = { wer: Wer; begonnen: boolean };
const eigene_starts = new Map<string, EigenerStart>();
const MELDUNG_MS = 10_000;

/** Home Assistant meldet einen Start, den vielleicht jemand anders ausgelöst hat: Siri, ein Taster, eine Automation. */
function start_bemerken(entity: string) {
	const wann = startzeit(entity);
	if (wann <= (gestartet.get(entity) ?? 0)) return;
	gestartet.set(entity, wann);
	const eigener = eigene_starts.get(entity);
	if (eigener?.begonnen) eigene_starts.delete(entity);
	// Es war eben. Nach der Uhr von Home Assistant gerechnet hinge sofort alles, wenn sie nachgeht.
	else beginnen(entity, jetzt_s(), eigener);
}

/** Löst einen Ablauf aus und prüft ihn von da an nach. */
export async function ablauf_ausloesen<T>(entity: string, wer: Wer, ausloesen: () => Promise<T>): Promise<T> {
	const eigener: EigenerStart = { wer, begonnen: false };
	const vergessen = () => void (eigene_starts.get(entity) === eigener && eigene_starts.delete(entity));
	eigene_starts.set(entity, eigener);
	const r = await ausloesen().catch((e: unknown) => {
		vergessen();
		throw e;
	});
	if (eigener.begonnen) vergessen();
	else {
		beginnen(entity, jetzt_s(), eigener);
		setTimeout(vergessen, MELDUNG_MS).unref();
	}
	return r;
}

function beginnen(entity: string, seit: number, eigener: EigenerStart | undefined) {
	if (eigener) eigener.begonnen = true;
	const neu = ablaeufe.filter((a) => a.entity === entity).map((a) => laeufe.beginnen(a, seit, eigener?.wer ?? null));
	ticken();
	laeufe_zeigen();
	neu.forEach(erzaehlen);
}

let takt: ReturnType<typeof setInterval> | undefined;
function ticken() {
	if (laeufe.laeuft) (takt ??= setInterval(laeufe_pruefen, 1000)).unref?.();
	else {
		clearInterval(takt);
		takt = undefined;
	}
}

/** Jede Sekunde, solange etwas läuft, und sofort, wenn sich am Haus etwas tut. */
function laeufe_pruefen() {
	if (!laeufe.laeuft) return;
	const r = laeufe.pruefen(ablaeufe, haus(), jetzt_s());
	if (r.anders) laeufe_zeigen();
	r.ereignisse.forEach(erzaehlen);
	ticken();
}

function laeufe_zeigen() {
	melden({ art: 'aenderung', daten: { ablaeufe: ablaeufe_kurz() } });
	geaendert('ablaeufe');
}

function erzaehlen(e: LaufEreignis) {
	if (e.stand === 'haengt') console.warn(`Hus: „${e.ablauf.name}“ hängt: ${e.haengt.map((x) => x.text).join(', ')}.`);
	void namen_mitgeben()
		.catch(() => false)
		.then((namen) => ereignis({ art: 'ablauf', namen, daten: { id: e.ablauf.id, name: e.ablauf.name, stand: e.stand, haengt: e.haengt, wer: e.wer?.name ?? null, gestartet_am: new Date(e.seit * 1000).toISOString() } }));
}

/** Was bei diesem Ablauf hängt, als Aufträge zum Nachholen. */
export const nachzuholen = (a: Ablauf) => laeufe.haengendes(a, haus(), jetzt_s()).flatMap(({ pruefung, schuld }) => schuld.map((g) => ({ id: g.id, name: g.lang, was: nachholen(pruefung) })));

/* ------------------------------------------------------------------ */
/* Änderungen sammeln                                                   */
/* ------------------------------------------------------------------ */

/** Nur, welche: Bis es hinausgeht, kann das Haus schon neu gebaut sein, etwa mit einem anderen Namen. */
const wartend = new Set<string>();
const wartende_raeume = new Set<string>();
const wartende_leuchten = new Set<string>();
let leistung_wartet = false;
let da_wartet = false;
let uhr: ReturnType<typeof setTimeout> | undefined;

/** Kurz sammeln: Eine Szene ändert zwanzig Lampen auf einmal. */
function bald_melden() {
	uhr ??= setTimeout(() => {
		uhr = undefined;
		const daten: Aenderung = {};
		if (wartend.size) daten.geraete = [...wartend].flatMap((id) => geraete[id] ?? []);
		if (wartende_raeume.size) daten.raeume = raeume.filter((r) => wartende_raeume.has(r.id)).map(({ id, temperatur, feuchte }) => ({ id, temperatur, feuchte }));
		if (wartende_leuchten.size) daten.leuchten = leuchten.filter((l) => l.id !== l.lampe && wartende_leuchten.has(l.id)).map(({ id, an, hell, weg }) => ({ id, an, hell, weg }));
		if (leistung_wartet) daten.leistung = leistung() ?? undefined;
		if (da_wartet) daten.anwesend = da;
		wartend.clear();
		wartende_raeume.clear();
		wartende_leuchten.clear();
		leistung_wartet = da_wartet = false;
		if (Object.keys(daten).length) melden({ art: 'aenderung', daten });
		if (daten.geraete) {
			laeufe_pruefen();
			fuer_programme();
		}
	}, 60);
}

let zuletzt_erzaehlt = '';
let maschinenende: ReturnType<typeof setTimeout> | undefined;
/** Auch ohne neue Meldung der Maschine kann eine Vorhersage ablaufen. */
function bis_maschinenende(um: number) {
	clearTimeout(maschinenende);
	if (!Number.isFinite(um)) return;
	const ms = Math.min(2_147_483_647, Math.max(1, um - Date.now()));
	maschinenende = setTimeout(() => Date.now() < um ? bis_maschinenende(um) : fuer_programme(), ms).unref();
}

/** Programme erfahren nur, wenn sich an `GET /api/v1/haus` etwas ändert, nicht jede Helligkeit. */
function fuer_programme() {
	const daten = haus_json(haus());
	const jetzt = JSON.stringify(daten);
	if (jetzt === zuletzt_erzaehlt) return;
	bis_maschinenende(Math.min(...daten.maschinen.flatMap((m) => m.fertig_um ? [Date.parse(m.fertig_um)] : [])));
	zuletzt_erzaehlt = jetzt;
	geaendert('haus');
}

const LEISTUNG_MS = 2000;
let leistung_zuletzt = 0;
let leistung_uhr: ReturnType<typeof setTimeout> | undefined;
/** Der Stromzähler meldet jede Sekunde; alle zwei genügt fürs Auge. Was dazwischen kam, geht danach hinaus: Sonst stünde der Wert von davor da, bis sich wieder etwas rührt. */
function leistung_geaendert() {
	leistung_uhr ??= setTimeout(
		() => {
			leistung_uhr = undefined;
			leistung_zuletzt = Date.now();
			leistung_wartet = true;
			bald_melden();
		},
		Math.max(0, Math.min(LEISTUNG_MS, leistung_zuletzt + LEISTUNG_MS - Date.now()))
	);
}

/**
 * Kommt man damit hinein? Schloss, Tor, Alarmanlage, jede Gruppe und Szene mit so
 * etwas darin, und was jemand auf „nur mit Face ID“ gestellt hat. Ob eine Szene
 * öffnet oder schließt, verrät Home Assistant nicht. Immer mit den Zuständen von
 * jetzt: Szenen und Gruppen lassen sich dort jederzeit ändern. Solange Hus das Haus
 * nicht kennt, gilt ja.
 */
export const gibt_einlass = (id: string) => !plan || plan.einlass(id);

/** Geräte mit Mitgliedern werden nicht einzeln an ein Tablet freigegeben. */
export const einzelgeraet = (id: string) => !!plan?.einzeln(id) && !gibt_einlass(id);

/** `unklar`: Er ist da, aber wie er steht, weiß niemand. `ohne_stopp`: Unterwegs anhalten kann er nicht. `nur_lamellen`: An ihm fährt nichts, es drehen sich nur Lamellen. */
export type Antrieb = { id: string; name: string; stand: 'zu' | 'offen' | 'stumm' | 'unklar'; ohne_stopp?: true; nur_lamellen?: true };
/** Wie etwas heißt. Zeigt Hus nur die Gruppe darum, dann wie in Home Assistant. */
export const name_von = (id: string) => plan?.geraete.get(id)?.lang ?? ha_name(id);
/** Fährt Hus ein geschlossenes Tor auf, gilt es hier ein paar Sekunden schon als offen, auch wenn Home Assistant noch „zu“ sagt: Sonst ginge „Stopp“ gleich nach dem Tippen nicht. */
function antrieb(id: string, unklar: boolean): Antrieb {
	const z = gehoert.get(id);
	return { id, name: name_von(id), stand: unklar ? 'unklar' : schweigt(z) ? 'stumm' : z!.state === 'closed' && fahrten.geht_auf(id, serverzeit()) === null ? 'zu' : 'offen', ...(kann_stopp(z) ? {} : { ohne_stopp: true as const }), ...(nur_lamellen(z) ? { nur_lamellen: true as const } : {}) };
}
/** Was hinausgeht, damit die Lamellen danach so weit offen sind. */
export const drehen = (id: string, neigung: number) => neigen(antrieb_zustand(id, zustaende), neigung);
/** Hat dieser Antrieb nur Lamellen? Dann ist „auf“ und „zu“ im Verlauf, wie sie standen. */
export const dreht_nur = (id: string) => nur_lamellen(zustaende.get(id));
/** Oder hat er auch welche? */
export const dreht_auch = (id: string) => 'neigung' in lamellen(zustaende.get(id), false);
/** Nimmt Home Assistant ihren Stand nur an? */
export const nur_angenommen = (id: string) => nimmt_an(id, zustaende);
/** Meldet sich die Entity selbst? Eine Gruppe fällt manchmal aus, während ihre Antriebe weiter melden. */
export const meldet_sich = (id: string) => !schweigt(gehoert.get(id));
/** Die einzelnen Antriebe dahinter, durch Gruppen hindurch, auch wenn sich einer nicht meldet. */
export function antriebe(id: string): Antrieb[] {
	const l = einzelne(id, zustaende);
	const unklar = ungewisse(l, gehoert);
	return l.map((x) => antrieb(x, unklar.has(x)));
}

/** Was eine Szene bewegt: was Home Assistant an ihr nennt, und was ein Ablauf mit ihr danach prüft. Was ein Skript tut, verrät es nicht. */
export const bewegt_von = (entity: string): string[] | 'alles' => {
	const l = einzelne(entity, zustaende).filter((x) => x !== entity);
	return entity.startsWith('scene.') && l.length ? [...l, ...ablaeufe.filter((a) => a.entity === entity).flatMap((a) => a.pruefungen.flatMap((p) => (p.ids ?? []).flatMap((id) => einzelne(id, zustaende))))] : 'alles';
};

/** Wie das Haus mit anderen Abweichungen aussähe, ohne etwas zu ändern (anpassen.ts). */
export const probeplan = (a: Parameters<typeof bauplan>[2]): Bauplan | null => register && bauplan(register, zustaende, { ...a, erkannt: erkanntes(), zimmer: grundriss?.arten });

/** Was ein Gerät ist und tut, aus den Meldungen von jetzt. Danach richtet sich, was gleich hinausgeht. */
export function abgelesen(id: string): Geraet | undefined {
	const d = plan?.geraete.get(id);
	return d && ablesen(d, zustaende, name_von, gehoert);
}
const ANTRIEB = new Set<Geraet['art']>(['tor', 'rollladen', 'markise', 'schloss']);
const strom_sagt_es = (d: Def | undefined) => !!d?.begleiter?.leistung && aus_dem_strom(d.id, zustaende.get(d.begleiter.leistung));
function lesen(d: Def): Geraet {
	const g = ablesen(d, zustaende, name_von, gehoert);
	if (d.art === 'maeher') return ergaenzen(g, jetzt_s(), (seit) => vom_neustart(seit));
	// Ihr Strom sagt genau, seit wann. Lief gleich danach die nächste Ladung, gälte sonst noch die Zeit der ersten.
	if (strom_sagt_es(d)) return mit_strom(g, zustaende.get(d.begleiter!.leistung!), zustaende.get(d.begleiter?.fertig_um ?? ''));
	if (selbst_von(d)) return mit_eigener_angabe(mit_gedaechtnis(g), jetzt_s());
	if (d.art === 'tv') return mit_gedaechtnis(mit_lauf(g));
	const einzeln = ANTRIEB.has(d.art) ? einzelne(d.id, zustaende) : [];
	// In einer Gruppe steht auch, wer noch nie fuhr: Geht die Antwort auf einen Tipp verloren, wartet die Seite sonst nur auf die anderen.
	const nummern = einzeln.map((x) => [x, fahrten.nummer(x)] as const).filter(([, nr]) => nr || einzeln.length > 1);
	return mit_gedaechtnis({ ...g, ...(nummern.length ? { fahrten: Object.fromEntries(nummern) } : {}), ...((d.art === 'szene' || d.art === 'schalter') && gibt_einlass(d.id) ? { freigabe: true } : {}) });
}

/** Was hinter einem gezeigten Gerät steckt → das Gerät: der Tastaturfokus eines Apple TV, der Schalter einer Kamera, ob eine Pumpe läuft, die Antriebe und Fenster einer Gruppe, die Kontakte an der Tür vor einem Rollladen. */
let dahinter = new Map<string, string[]>();
const kontakt_ids = new Set<string>();
function dahinter_sammeln(p: Bauplan) {
	dahinter = new Map();
	kontakt_ids.clear();
	for (const d of p.geraete.values()) {
		const teile = ANTRIEB.has(d.art) ? mit_allem(d.id, zustaende) : [];
		const kontakte = d.kontakte ? mit_allem(d.kontakte.id, zustaende).flatMap((x) => [x, ...d.kontakte!.doppelt(x)]) : [];
		for (const x of kontakte) kontakt_ids.add(x);
		const gesehen = kontakte.flatMap((x) => d.kontakte?.gesehen?.get(x) ?? []);
		for (const x of new Set([...gesehen, d.fern?.tastatur, d.schalter, d.heizsensor?.entity, ...Object.values(d.begleiter ?? {}), ...teile, ...kontakte])) if (x && x !== d.id) dahinter.set(x, [...(dahinter.get(x) ?? []), d.id]);
	}
}

/** Ein Tor, Rollladen oder Schloss sagt, was es tut. Eine Gruppe steht auch, wenn einer angekommen ist und der andere offen blieb: Es zählen die Antriebe selbst. */
function antrieb_gemeldet(entity: string) {
	if (!/^(cover|lock)\./.test(entity) || einzelne(entity, zustaende)[0] !== entity) return;
	const z = zustaende.get(entity);
	const { state = '', attributes: { current_position: pos } = {} as Record<string, unknown> } = z ?? {};
	// Hat ein Schloss die Falle gezogen, ist es auch aufgeschlossen. Und dreht einer nur Lamellen, ist das seine Stellung.
	const stellung = typeof pos === 'number' ? pos : entity.startsWith('lock.') && state === 'open' ? 100 : nur_lamellen(z) ? (lamellen(z, false).neigung ?? null) : null;
	const ausser = fahrten.gemeldet(entity, state, stellung, serverzeit(), angenommen(z));
	// Er blieb unterwegs stehen. Das ist wie ein „Stopp“ in Hus, egal, ob jemand am Taster in der Garage war oder eine Automation ihn dort haben will.
	if (ausser && entity.startsWith('cover.')) reihenfolge.angehalten([entity], serverzeit(), '', ausser);
}

function geraet_aktualisieren(id: string) {
	const d = plan?.geraete.get(id);
	if (!d || d.art === 'kalender') return;
	const [g, davor] = [lesen(d), geraete[id]];
	if (JSON.stringify(g) === JSON.stringify(davor)) return;
	geraete = { ...geraete, [id]: g };
	wartend.add(id);
	bald_melden();
	if (d.art === 'tv' && JSON.stringify(g.apps) !== JSON.stringify(davor?.apps)) apps_anders();
}

function entity_geaendert(entity: string) {
	if (gestartet.has(entity)) start_bemerken(entity);
	gemessen(entity, zustaende.get(entity));
	selbst_gemeldet(entity, zustaende.get(entity));
	if (entity.startsWith('light.')) zettel.gehoert(mittel_stand(entity), Date.now());
	for (const id of [entity, ...(dahinter.get(entity) ?? [])]) geraet_aktualisieren(id);
	for (const [raum_id, f] of plan?.fuehler ?? []) {
		if (f.temperatur !== entity && f.feuchte !== entity) continue;
		raeume = raeume.map((r) => (r.id === raum_id ? { ...r, temperatur: zahl_von(f.temperatur), feuchte: zahl_von(f.feuchte) } : r));
		wartende_raeume.add(raum_id);
		bald_melden();
	}
	const teil = leuchten.find((l) => l.id === entity && l.lampe !== entity);
	if (teil) {
		const neu = { ...teil, ...meldung(entity, zustaende.get(entity)) };
		if (JSON.stringify(neu) !== JSON.stringify(teil)) {
			leuchten = leuchten.map((l) => (l === teil ? neu : l));
			wartende_leuchten.add(entity);
			bald_melden();
		}
	}
	if (leistungsmesser().includes(entity)) leistung_geaendert();
}

/* ------------------------------------------------------------------ */
/* Klingel (klingel.ts)                                                 */
/* ------------------------------------------------------------------ */

let klingel: Klingel | null = null;
/** Wie lange es danach noch dasteht, entscheidet, wer es zeigt (lib/wand.ts). */
let geklingelt: number | null = null;
/** Das jüngste Ereignis der Klingel, das Hus kennt, Millisekunden. */
let letztes_klingeln = 0;
/** Ohne `bei` meldet ein Kontakt `on`. */
const taste = (k: Klingel | null) => k && `${k.entity} ${k.bei ?? (k.entity.startsWith('event.') ? '' : 'on')}`;
/** Eine andere Tür allein ändert nichts daran, dass es geklingelt hat. */
function klingel_stellen(neu: Klingel | null) {
	if (klingel && taste(klingel) !== taste(neu)) {
		geklingelt = null;
		letztes_klingeln = 0;
		wache.klingel_vergessen();
		klingel_verwerfen();
	}
	klingel = neu;
}
function klingel_hoeren(id: string, alt: HaZustand | undefined, neu: HaZustand | undefined) {
	if (!klingel || (id !== klingel.entity && id !== klingel.tuer)) return;
	const vorher = geklingelt;
	if (id === klingel.entity && klingelt(klingel, alt, neu, letztes_klingeln)) {
		geklingelt = jetzt_s();
		abwesend_melden(wache.klingel(klingel.entity, da, geklingelt));
	}
	if (id === klingel.entity) letztes_klingeln = juengstes(letztes_klingeln, alt, neu);
	if (id === klingel.tuer && geht_auf(alt, neu)) {
		if (wache.oeffnet()) void klingel_erledigt();
		geklingelt = null;
	}
	if (geklingelt !== vorher) melden({ art: 'aenderung', daten: { geklingelt } });
}

/* ------------------------------------------------------------------ */
/* Was Hus von selbst meldet (lib/abwesend.ts)                          */
/* ------------------------------------------------------------------ */

let wache = new Wache();
let aufsicht = new Aufsicht();
let heizwache = new Heizwache();
/** Für welches Haus sie gilt: seine Adresse. */
let aufsicht_fuer: string | null = null;
// Ohne Leitung weiß Hus nicht, ob er noch besteht.
not_aus_unsicher((id) => leitungsstand !== 'ja' || aufsicht.schwankt(id));
gaeste_modus(() => leitungsstand === 'ja' && Object.values(geraete).some((g) => g.art === 'schalter' && g.zweck === 'gaeste' && !g.weg && g.an === true));
let da: Da = null;
let wache_uhr: ReturnType<typeof setTimeout> | undefined;
/** Türen und Fenster nach draußen. Der Taster der Klingel ist oft selbst ein Türkontakt. */
const nach_draussen = () => [...(plan?.geraete.values() ?? [])].filter((d) => d.art === 'oeffnung' && !d.innen && d.id !== klingel?.entity);
/** Türen, die nur noch ihr Schloss kennt. Ohne Kontakt ist sie für Hus offen, solange das Schloss die Falle zieht, und sonst zu. */
const am_schloss = (): Oeffnung[] =>
	Object.values(geraete).flatMap((s): Oeffnung[] => {
		if (s.art !== 'schloss') return [];
		const tuer = tuer_am_schloss({ geraete }, s);
		if (tuer) return tuer.innen ? [] : [tuer];
		return s.falle && !s.kontakt && !geraete[s.tuer ?? ''] ? [{ id: tuer_kennung(s), lang: tuername(s.lang), stand: 'zu', weg: s.weg }] : [];
	});
const alle_kameras = () => [...(plan?.geraete.values() ?? [])].filter((d) => d.art === 'kamera' && d.person);
/** Was an einem Schalter hängt und sagt, wenn es Hilfe braucht. Im Winter ist die Pumpe nicht dabei (`nur_wenn`), auch in den Sekunden nicht, bis Hus neu eingelesen hat. */
const alle_maschinen = () => [...(plan?.geraete.values() ?? [])].filter((d) => d.art === 'schalter' && (d.begleiter?.stoerung || d.dauerlauf) && !(d.nur_wenn && zustaende.get(d.nur_wenn)?.state === 'off'));
/** Thermostate, bei denen Hus sagt, wann sie heizen (`angaben.heizt`). */
const alle_heizungen = () => [...(plan?.geraete.values() ?? [])].filter((d) => d.art === 'klima' && d.heizsensor);
const fuehler = (id: string | undefined): Fuehler | undefined => {
	if (!id) return undefined;
	const z = zustaende.get(id);
	return z && (z.state === 'on' || z.state === 'off') ? { an: z.state === 'on', seit: z.seit } : null;
};
/** Eine Kamera sieht jemanden. Es zählt nur der Wechsel: Meldet sich ihr Sensor nach einem Aussetzer zurück, ist niemand gekommen. */
function person_hoeren(id: string, alt: HaZustand | undefined, neu: HaZustand | undefined) {
	if (alt?.state !== 'off' || neu?.state !== 'on') return;
	for (const d of alle_kameras()) {
		if (d.person!.entity !== id) continue;
		const [jetzt, wie] = [jetzt_s(), tueren_satz(haus()).map((t) => t.text).join('')];
		const { bild, anlaesse } = wache.person({ id: d.id, lang: d.lang, ort: d.person!.ort }, da, wie === 'Alles zu.' ? 'Alle Türen sind zu.' : wie, jetzt);
		if (bild) void festhalten(d.id, jetzt);
		abwesend_melden(anlaesse);
	}
}
/** Welche Zuordnungen im Konto zur Wahl stehen. Ohne Leitung zählen Änderungen in Hus auch schon vor dem nächsten Einlesen. */
let sensoren = new Map<string, string>();
let paketorte = new Map<string, string>();
function besuch_nachsehen(p: Bauplan | null) {
	const neu = new Map<string, string>();
	paketorte = new Map();
	for (const d of p?.geraete.values() ?? []) {
		if (d.art === 'kamera' && d.person) neu.set(d.id, d.person.entity);
		if (d.art === 'oeffnung' && d.paket) paketorte.set(d.id, d.paket);
	}
	const weg = new Set([...sensoren].filter(([id, entity]) => neu.get(id) !== entity).map(([id]) => id));
	sensoren = neu;
	if (!weg.size) return;
	wache.kameras_vergessen(weg);
	personen_verwerfen(weg);
}
/** Nach jeder Meldung und nach jedem Einlesen: Ging eben etwas auf, und ist niemand da? Sofort, nicht gesammelt: Der Bote hat die Tür oft nach einer Sekunde wieder zu. */
function abwesend_nachsehen() {
	if (leitungsstand !== 'ja') return;
	const vorher = da;
	// Wer in Home Assistant keine Ortung hat, fehlt hier, und vielleicht ist er da. Hat ihn jemand selbst ausgeblendet, zählt er nicht.
	const ohne_ort = kandidaten().filter((k) => k.ohne_ort && !k.sichtbar && !k.abgelehnt).map(() => ({ da: false, weg: true }));
	da = anwesenheit([...Object.values(geraete).filter((g) => g.art === 'person'), ...ohne_ort], zustaende.get('zone.home')?.state);
	if (da !== vorher) {
		da_wartet = true;
		bald_melden();
	}
	if (da === 'jemand' && vorher !== 'jemand') wieder_da();
	const tueren = nach_draussen().flatMap((d) => (geraete[d.id] ? [{ ...geraete[d.id], paket: d.paket, paket_tuer: d.paket_tuer }] : []));
	const tore = Object.values(geraete).flatMap((g) => (g.art === 'tor' ? [{ ...g, stumm: true as const }] : []));
	abwesend_melden(wache.sehen([...tueren, ...am_schloss(), ...tore], da, jetzt_s()));
	const { neu, vorbei } = aufsicht.sehen(alle_maschinen().map((d) => ({ id: d.id, lang: d.lang, stoerung: fuehler(d.begleiter!.stoerung), laeuft: fuehler(d.begleiter!.laeuft), stunden: d.dauerlauf })), jetzt_s());
	if (vorbei.length) void maschine_erledigt(vorbei);
	abwesend_melden(neu);
	abwesend_melden(heizwache.sehen(alle_heizungen().map((d) => ({ id: d.id, lang: d.heizsensor!.ort ? `Heizung ${d.heizsensor!.ort}` : d.lang, laeuft: geraete[d.id]?.weg || geraete[d.id]?.heizt === undefined ? null : geraete[d.id].heizt!, seit: geraete[d.id]?.heizt_seit, watt: geraete[d.id]?.heizt_watt })), jetzt_s()));
	clearTimeout(wache_uhr);
	const wann = [wache.naechste(), aufsicht.naechste(), heizwache.naechste()].filter((x) => x !== null).sort((a, b) => a - b)[0];
	if (wann !== undefined) (wache_uhr = setTimeout(abwesend_nachsehen, Math.max(0, wann * 1000 - Date.now()))).unref?.();
}
/** Was sich melden kann, wenn niemand da ist. Ohne Personen weiß Hus das nie, und ohne Klingel nicht, dass es ein Bote war. */
export function meldende_anlaesse(): { id: Schaltername; name: string; symbol: string }[] {
	const l = nach_draussen();
	if ((!l.length && !am_schloss().length) || ![...plan!.geraete.values()].some((d) => d.art === 'person')) return [];
	const orte = klingel ? l.flatMap((d) => paketorte.get(d.id) ?? []) : [];
	return [{ id: 'tueren', name: 'Türen und Fenster', symbol: 'tuer-offen' }, ...(orte.length ? [{ id: 'paket' as const, name: orte.length > 1 ? 'Pakete' : `Paket ${orte[0]}`, symbol: 'paket' }] : [])];
}
/** `warten`: Hus erfährt, ob jemand aufmacht. */
export const meldet_klingel = (): { warten: boolean } | null => (klingel ? { warten: !!klingel.tuer } : null);
export const meldende_schalter = (): { id: string; name: string; symbol: string; not_aus: boolean; dauerlauf: boolean }[] => alle_maschinen().map((d) => ({ id: d.id, name: d.lang, symbol: d.symbol, not_aus: !!d.begleiter?.stoerung, dauerlauf: !!d.dauerlauf }));
/** Welche Heizungen sich melden können, für die Wahl im Konto. */
export const meldende_heizungen = (): { id: string; name: string; symbol: string }[] => alle_heizungen().map((d) => ({ id: d.id, name: d.lang.replace(/^Heizung\s+/, ''), symbol: 'heizung' })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
export const meldet_person = (): boolean => sensoren.size > 0;

/* ------------------------------------------------------------------ */
/* Müll (muell.ts)                                                      */
/* ------------------------------------------------------------------ */

let muell: Muell | null = null;
let muell_draussen = false;
const muell_lesen = () => steht_draussen(muell, muell ? zustaende.get(muell.entity) : undefined);
function muell_nachsehen() {
	const neu = muell_lesen();
	if (neu === muell_draussen) return;
	muell_draussen = neu;
	melden({ art: 'aenderung', daten: { muell_draussen } });
}

/* ------------------------------------------------------------------ */
/* Auto (auto.ts)                                                       */
/* ------------------------------------------------------------------ */

let autoquelle: Autoquelle | null = null;
let auto: Auto | null = null;
/** Alles, was das Auto betrifft. */
const am_auto = () => [autoquelle?.entity, autoquelle?.reichweite, autoquelle?.stand, autoquelle?.preis].filter((x) => x !== undefined);
/** Der Sensor mit dem Preis, wenn einer eingetragen ist, und was er gerade sagt (kraftstoff.ts). */
export const kraftstoff = () => (autoquelle?.preis ? { entity: autoquelle.preis, zustand: zustaende.get(autoquelle.preis) } : null);
const auto_lesen = () => auto_stand(autoquelle, (id) => zustaende.get(id));
function auto_nachsehen() {
	const neu = auto_lesen();
	if (JSON.stringify(neu) === JSON.stringify(auto)) return;
	auto = neu;
	melden({ art: 'aenderung', daten: { auto } });
}

/* ------------------------------------------------------------------ */
/* Wer unterwegs ist (unterwegs.ts)                                     */
/* ------------------------------------------------------------------ */

let unterwegsplan: Unterwegsplan | null = null;
/** Wer eingetragen ist, und was Home Assistant gerade über ihn sagt. */
export const unterwegs_eingetragen = () => ({ plan: unterwegsplan, von: (entity: string) => zustaende.get(entity) });

/* ------------------------------------------------------------------ */
/* Apps auf den Fernsehern (apps.ts)                                    */
/* ------------------------------------------------------------------ */

let appwahl: Appwahl | null = null;
/** Steigt mit jeder Änderung an der Auswahl um genau eins, sonst nie: Daran sieht eine Seite, ob jemand dazwischenkam. Nach einem Neustart höher als alles davor, wie `leuchten_stand`. */
let apps_stand = Date.now();
let apps: Apps = LEER.apps;
/** Ausgeschaltet nennt Home Assistant weiter, was es zuletzt wusste. Meldet sich einer gar nicht, ist seine Liste leer. */
const fernseher = () => Object.values(geraete).flatMap((g) => (g.art === 'tv' && g.apps?.length ? [{ id: g.id, apps: g.apps }] : []));
const appnamen = () => fernseher().flatMap((f) => f.apps);
/** Eine Auswahl, wie sie jetzt gilt, jede App einmal. */
export function apps_aufloesen(w: Appwahl): Appwahl {
	const namen = appnamen();
	return bereinigt({ gross: w.gross.map((e) => aufgeloest(e, namen)), klein: w.klein.map((e) => aufgeloest(e, namen)) }, []);
}
/** Was in der Datenbank steht, gilt. Weiß Hus zu einem Namen inzwischen die Kennung, ist das keine Änderung. */
function appwahl_stellen(neu: Appwahl | null) {
	const [davor, jetzt] = [appwahl, neu].map((w) => apps_aufloesen(w ?? { gross: [], klein: [] }));
	if (!gleich(davor, jetzt)) apps_stand++;
	appwahl = neu;
}
/** `true`: Es ist etwas anders als eben. */
function apps_stellen(): boolean {
	const wahl = appwahl && apps_aufloesen(appwahl);
	const neu: Apps = { bekannt: bekannte_apps(appnamen(), wahl ? [...wahl.gross, ...wahl.klein] : []), wahl, stand: apps_stand };
	if (JSON.stringify(neu) === JSON.stringify(apps)) return false;
	apps = neu;
	return true;
}
const apps_zeigen = () => void (apps_stellen() && melden({ art: 'aenderung', daten: { apps } }));

/** In welchem App Store Hus nachsieht: dem des Landes, das in Home Assistant steht. */
async function land(l: Leitung): Promise<string> {
	const { country } = await l.frage<{ country?: unknown }>({ type: 'get_config' }, 5000);
	return typeof country === 'string' && /^[A-Z]{2}$/.test(country) ? country : 'DE';
}
/** Steht in der Auswahl nur ein Name, etwa aus einer Datei, und Hus weiß inzwischen die Kennung, merkt es sich die: Nach einer Umbenennung fände es den Namen nicht mehr. */
async function apps_festhalten() {
	const alt = await einstellung_lesen('apps');
	const wahl = appwahl_deuten(alt);
	const neu = wahl && JSON.stringify(apps_aufloesen(wahl));
	if (!alt || !neu || neu === alt) return;
	await einstellung_ersetzen('apps', alt, neu);
	await apps_neu_lesen();
}
const apps_nacheinander = schlange();
/** Nach jedem Aufbau, wenn ein Fernseher eine andere Liste nennt, und ab und zu aus hooks.server.ts. Meist ist nichts zu tun. */
export const apps_pruefen = () =>
	apps_nacheinander(async () => {
		const l = wenn_da();
		// Zeigt Hus die Fernseher nur an, kommt niemand zur Fernbedienung.
		if (!l || !fernseher().length || nur_zeigen.includes('fernseher')) return;
		await kennungen_lesen(l, fernseher());
		await apps_festhalten();
		apps_zeigen();
		await bilder_holen(apps.bekannt, () => land(l));
		apps_zeigen();
	});
const apps_nachsehen = () => void apps_pruefen().catch((e) => console.warn('Hus: Die Apps auf dem Apple TV nicht gelesen:', grund(e)));
function apps_anders() {
	apps_zeigen();
	apps_nachsehen();
}

/* ------------------------------------------------------------------ */
/* Spülmaschine, Waschmaschine, Trockner (durchgaenge.ts, selbst.ts)    */
/* ------------------------------------------------------------------ */

const maschinen_rechnen = () => [...rechnen(jetzt_s()), ...selbst_rechnen(jetzt_s())].forEach(entity_geaendert);
const maschinen_nacheinander = schlange();
/** Nach jedem Aufbau und jede Minute aus hooks.server.ts: Dass eine fertig ist, meldet niemand, sie hört nur auf. Ohne Verbindung sähe es immer so aus. */
export const maschinen_pruefen = () =>
	maschinen_nacheinander(async () => {
		const l = wenn_da();
		if (!l) return;
		await maschinen_lesen(l, jetzt_s(), neustart(), weg_seit).catch((e) => console.warn('Hus: Strom der Maschinen nicht gelesen:', grund(e)));
		await selbst_lesen(l, jetzt_s(), (id) => zustaende.get(id)).catch((e) => console.warn('Hus: Verlauf der Maschinen nicht gelesen:', grund(e)));
		maschinen_rechnen();
		if (await vorbilder_lesen(l, jetzt_s())) maschinen_rechnen();
		void mitteilen_nacheinander(maschinen_melden).catch((e) => console.warn('Hus: Fertige Maschinen nicht gemeldet:', grund(e)));
	});

/** Für sich: Antwortet ein Push-Dienst nicht, soll das Rechnen nicht darauf warten. */
const mitteilen_nacheinander = schlange();
/** Schweigt die Steckdose, weiß niemand, ob die Maschine fertig ist. */
const maschinen_melden = () =>
	fertig_melden(
		[...zu_ende(jetzt_s()).filter(({ id }) => strom_sagt_es(plan?.geraete.get(id))).map((f) => ({ ...f, wartet: wartezeit(f.id) })), ...selbst_zu_ende(jetzt_s())],
		{ name: (id) => plan?.geraete.get(id)?.lang ?? null, laeuft: (id) => laeuft_gerade(id) || selbst_laeuft(id, jetzt_s()), jetzt: jetzt_s() }
	);
const REIHE = ['spuelmaschine', 'waschmaschine', 'trockner'];
/** Welche sich melden, wenn sie fertig sind, am Strom erkannt oder von ihnen selbst. */
export const meldende_maschinen = () =>
	[...(plan?.geraete.values() ?? [])]
		.filter((d) => strom_von(d) || selbst_von(d))
		.map((d) => ({ id: d.id, name: d.lang, symbol: d.symbol }))
		.sort((a, b) => REIHE.indexOf(a.symbol) - REIHE.indexOf(b.symbol) || a.name.localeCompare(b.name, 'de'));

/* ------------------------------------------------------------------ */
/* Mähroboter (maeher.ts)                                               */
/* ------------------------------------------------------------------ */

const alle_maeher = () => [...(plan?.geraete.values() ?? [])].filter((d) => d.art === 'maeher');
/** An ihm hat sich etwas getan: wo er ist, was ihm fehlt, wo gemäht ist. */
function maeher_nachsehen(id: string) {
	entity_geaendert(id);
	const neu = geraete[id] && rasen_neu(geraete[id], jetzt_s());
	if (neu !== undefined) melden({ art: 'aenderung', daten: { rasen: { [id]: neu } } });
}
/** Ab und zu aus hooks.server.ts: Dass der Tag um ist oder er seit Tagen schweigt, meldet niemand. */
export const maeher_pruefen = () => alle_maeher().forEach((d) => maeher_nachsehen(d.id));
/** Wo er in einer seiner letzten Runden fuhr. */
export const maeherfahrt = (id: string, am: number) => fahrt(noetig(), id, am);

/* ------------------------------------------------------------------ */
/* Aufbauen                                                             */
/* ------------------------------------------------------------------ */

type RohZustand = { entity_id: string; state: string; attributes: Record<string, unknown>; last_changed: string; last_reported?: string };
/** Verdichtet, wie `subscribe_entities` es schickt: a = neu, c = geändert, r = weg. */
type Strom = {
	a?: Record<string, { s: string; a: Record<string, unknown>; lc: number; lu?: number }>;
	c?: Record<string, { '+'?: { s?: string; a?: Record<string, unknown>; lc?: number; lu?: number }; '-'?: { a?: string[] } }>;
	r?: string[];
};

/** Sekunden, aus denen ein Datum wird, sonst 0: „weiß niemand“. Eine unmögliche Zeit beendete Hus beim Ausgeben. */
const sekunden = (w: unknown): number => (typeof w === 'number' && w > 0 && w < 4e9 ? Math.floor(w) : 0);

/**
 * Was Hus schon kannte oder jemand eingerichtet hat und es in Home Assistant gerade nicht
 * gibt, etwa weil dort jemand die YAML neu lädt. Kommt es wieder, liest Hus neu ein: In
 * keinem Register steht es, also sagte es sonst niemand.
 */
let vermisst = new Set<string>();

function bericht_von(z: RohZustand, geprueft: number): HaZustand['bericht'] {
	if (!/^(binary_sensor|sensor|group)\./.test(z.entity_id)) return;
	const um = meldezeit(z.last_reported, geprueft);
	return um ? { um, geprueft } : undefined;
}

/** Das Abo nennt nur Änderungen. Sie belegen eine neuere Meldung, aber nie das Ausbleiben einer Meldung. */
function weitergemeldet(alt: HaZustand | undefined, um: number | undefined): HaZustand['bericht'] {
	const b = alt?.bericht;
	const zeit = sekunden(um);
	return b && zeit > b.um && zeit <= jetzt_s() + 60 ? { um: zeit, geprueft: zeit } : b;
}

/** Auch ein unverändertes „zu“ kann neu gemeldet sein. Dazu muss Hus last_reported gelegentlich eigens abfragen.
 * Nur die Zeiten übernehmen, nie einen inzwischen überholten Zustand oder eine Antwort aus einer alten Verbindung. */
export async function kontakte_pruefen() {
	const l = wenn_da();
	if (!l || !kontakt_ids.size) return;
	const [nr, bau, geprueft] = [leitung_nr, bau_nr, jetzt_s()];
	const aktuell = () => l === wenn_da() && nr === leitung_nr && bau === bau_nr;
	try {
		const nachsehen = [...kontakt_ids].some((id) => {
			const b = gehoert.get(id)?.bericht;
			return b && geprueft - b.um >= 86_400;
		});
		if (!nachsehen) return;
		const roh = await l.frage<RohZustand[]>({ type: 'get_states' });
		if (!aktuell()) return;
		for (const r of roh) {
			if (!kontakt_ids.has(r.entity_id)) continue;
			const z = gehoert.get(r.entity_id);
			if (!z || z.state !== r.state) continue;
			const bericht = bericht_von(r, geprueft);
			if (bericht && bericht.um >= (z.bericht?.um ?? 0) && bericht.um >= z.seit) zustaende.set(r.entity_id, { ...z, bericht });
		}
	} finally {
		// last_seen vom Gerät gilt auch dann, wenn die Abfrage nicht nötig war oder ausfiel.
		if (aktuell()) {
			for (const d of plan?.geraete.values() ?? []) if (d.kontakte) geraet_aktualisieren(d.id);
			abwesend_nachsehen();
		}
	}
}

/** Hängt daran, ob ein Gerät zu sehen ist, und ist es jetzt anders? */
const bedingung_anders = (id: string, alt: HaZustand | undefined) => !!plan?.bedingungen.has(id) && (zustaende.get(id)?.state === 'off') !== (alt?.state === 'off');

/** Was zu tun ist, wenn etwas jetzt etwas anderes ist: `bauen` aus dem, was Hus schon weiß, oder vorher `alles` neu einlesen. */
type Umbau = 'bauen' | 'alles';

/**
 * Ist etwas jetzt etwas anderes, etwa eine Gruppe mit neuen Mitgliedern, liest Hus neu ein: Dann ist es womöglich ein Tor. Kann es nur etwas
 * Neues, etwa ein Apple TV, der sich eben erst verbunden hat, steht alles, was Hus dafür braucht, schon in der Meldung.
 */
function strom_einarbeiten(e: Strom) {
	const ids = new Set<string>();
	const [andere, koennen_mehr]: string[][] = [[], []];
	const vergleichen = (id: string, alt: HaZustand | undefined) => {
		const neu = zustaende.get(id);
		if (merkmal(neu, id) !== merkmal(alt, id) || (!alt && vermisst.has(id)) || bedingung_anders(id, alt)) andere.push(id);
		else if (koennen(neu, id) !== koennen(alt, id)) koennen_mehr.push(id);
	};
	for (const [id, z] of Object.entries(e.a ?? {})) {
		const alt = zustaende.get(id);
		zustand_setzen(id, { state: z.s, attributes: z.a, seit: sekunden(z.lc), bericht: weitergemeldet(alt, z.lu ?? z.lc) }, alt);
		vergleichen(id, alt);
		ids.add(id);
		hoert?.add(id);
	}
	for (const [id, { '+': dazu, '-': weg }] of Object.entries(e.c ?? {})) {
		const alt = zustaende.get(id);
		if (!alt) continue;
		const attributes = { ...alt.attributes, ...dazu?.a };
		for (const k of weg?.a ?? []) delete attributes[k];
		zustand_setzen(id, { state: dazu?.s ?? alt.state, attributes, seit: dazu?.lc ? sekunden(dazu.lc) : alt.seit, bericht: weitergemeldet(alt, dazu?.lu ?? dazu?.lc) }, alt);
		vergleichen(id, alt);
		klingel_hoeren(id, alt, zustaende.get(id));
		person_hoeren(id, alt, zustaende.get(id));
		ids.add(id);
	}
	for (const id of e.r ?? []) {
		zustaende.delete(id);
		ids.add(id);
	}
	for (const id of ids) inzwischen?.add(id);
	if (muell && ids.has(muell.entity)) muell_nachsehen();
	if (am_auto().some((id) => ids.has(id))) auto_nachsehen();
	// Neu eingelesen wird erst in drei Sekunden. Geht am neuen Türflügel inzwischen etwas auf, muss es das Schloss trotzdem wissen.
	if (andere.length && plan) dahinter_sammeln(plan);
	ids.forEach(antrieb_gemeldet);
	for (const id of ids) entity_geaendert(id);
	abwesend_nachsehen();
	if (andere.length || koennen_mehr.length) bald_neu_einlesen(andere.length ? 'alles' : 'bauen', true, [...andere, ...koennen_mehr][0]);
}

let abbestellen: (() => void) | null = null;

/** Woher der Strom kommt: aus den Einstellungen, sonst aus dem Energie-Dashboard (stromquellen.ts). */
async function strom_lesen(l: Leitung) {
	const lesbar = (w: unknown) => (typeof w === 'string' ? ENTITY.test(w) : Array.isArray(w) && w.every((x) => ENTITY.test(String(x))));
	const eigene = lesen_als<Eigene>('strom', await einstellung_lesen('strom'), (w) => (w && typeof w === 'object' ? Object.fromEntries(Object.entries(w).filter(([, x]) => lesbar(x))) : undefined), {});
	const p = await l.frage<Prefs>({ type: 'energy/get_prefs' }).catch((): Prefs => ({}));
	const { fehlt } = strom;
	strom = quellen_aus(p, eigene, register, (id) => namen.get(id) ?? id, (id) => zustaende.has(id));
	for (const id of strom.fehlt) if (!fehlt.includes(id)) console.warn(`Hus: ${id} steht im Energie-Dashboard, in Home Assistant gibt es ihn nicht. Er zählt nicht mit.`);
}
/** Alles, woran hängt, was gerade fließt. */
const leistungsmesser = () => [...strom.netz, ...strom.sonne, ...strom.speicher, ...(strom.haus ? [strom.haus] : [])];

/** Über die Kommandozeile kommt auch Ungeprüftes in die Datenbank. Eine Zeile, die nicht passt, nimmt nicht das ganze Haus mit: `als` gibt dann `undefined`, und es gilt `unlesbar`. */
function lesen_als<T>(name: string, wert: string | null, als: (w: unknown) => T | undefined, standard: T, unlesbar = standard): T {
	if (wert === null) return standard;
	try {
		const w = als(JSON.parse(wert));
		if (w !== undefined) return w;
	} catch {
		// unten
	}
	console.warn(`Hus: Die Einstellung „${name}“ ist nicht lesbar.`);
	return unlesbar;
}

/** Stimmt am Grundriss etwas nicht, teilt Hus lieber selbst auf. */
function grundriss_deuten(g: unknown): Grundriss | null {
	const fehler = grundriss_fehler(g);
	if (fehler) console.warn(`Hus: ${fehler}`);
	return fehler ? null : (g as Grundriss);
}

/** Passt ein Regner nicht, fehlt nur er. */
const regner_lesbar = (w: unknown): Regner[] | undefined => {
	if (!Array.isArray(w)) return undefined;
	const gut = w.filter((r) => !regner_fehler(r)) as Regner[];
	if (gut.length < w.length) console.warn(`Hus: ${regner_fehler(w.find((r) => regner_fehler(r)))}`);
	return gut.slice(0, REGNER_HOECHSTENS);
};
export const klingel_deuten = (w: string | null) => lesen_als<Klingel | null>('klingel', w, klingel_lesbar, null);
export const wand_deuten = {
	muell: (w: string | null) => lesen_als<Muell | null>('muell', w, muell_lesbar, null),
	auto: (w: string | null) => lesen_als<Autoquelle | null>('auto', w, auto_lesbar, null),
	unterwegs: (w: string | null) => lesen_als<Unterwegsplan | null>('unterwegs', w, unterwegs_lesbar, null)
};
const appwahl_deuten = (w: string | null) => lesen_als<Appwahl | null>('apps', w, appwahl_lesbar, null);

const worte = (l: unknown) => l === undefined || l === null || (Array.isArray(l) && l.every((x) => typeof x === 'string'));
const zahl_oder_nichts = (n: unknown) => n === undefined || n === null || typeof n === 'number';
/** Kann Hus die Punkte prüfen? Sonst stolperte es jede Sekunde darüber. */
const punkte_lesbar = ({ pruefungen: l }: Ablauf) => Array.isArray(l) && l.every((p) => p && typeof p === 'object' && typeof p.text === 'string' && worte(p.ids) && worte(p.raeume) && zahl_oder_nichts(p.nach) && zahl_oder_nichts(p.frist));

/** Was nicht von Home Assistant kommt. Es gilt auch, solange der noch nicht da ist, und zwar ab dem Aufruf dessen, was zurückkommt. */
async function eigenes_lesen(): Promise<() => void> {
	const [alle, m, n, g, lt, rg, li, kl, mu, au, un, we, ap] = await Promise.all([db.select().from(ablauf).orderBy(asc(ablauf.rang), asc(ablauf.id)), einstellung_lesen('rollladen_mitte'), einstellung_lesen('nur_zeigen'), einstellung_lesen('grundriss'), einstellung_lesen('leuchten'), einstellung_lesen('regner'), einstellung_lesen('licht'), einstellung_lesen('klingel'), einstellung_lesen('muell'), einstellung_lesen('auto'), einstellung_lesen('unterwegs'), einstellung_lesen('wetter'), einstellung_lesen('apps'), apps_lesen().catch((e) => console.warn('Hus: Die Bilder der Apps sind nicht lesbar:', grund(e)))]);
	const a = alle.filter(punkte_lesbar);
	for (const x of alle) if (!a.includes(x)) console.warn(`Hus: Am Ablauf „${x.name}“ sind die Punkte nicht lesbar, er fehlt.`);
	const prozent = Number(m ?? 50);
	// Weiß Hus nicht, was es nur zeigen soll, schaltet es lieber zu wenig als zu viel.
	const nur = lesen_als<Gruppe[]>('nur_zeigen', n, (w) => (Array.isArray(w) ? w.filter(ist_gruppe) : w === null ? [] : undefined), [], Object.keys(GRUPPEN) as Gruppe[]);
	const plan_des_hauses = lesen_als('grundriss', g, grundriss_deuten, null);
	const plaetze = lesen_als<Leuchtenplan>('leuchten', lt, leuchten_lesbar, {});
	const sprenger = lesen_als<Regner[]>('regner', rg, regner_lesbar, []);
	const zusammen = lesen_als<Lichtplan>('licht', li, lichtplan_lesbar, {});
	const taster = klingel_deuten(kl);
	const draussen = wand_deuten.muell(mu);
	const wagen = wand_deuten.auto(au);
	const abwesende = wand_deuten.unterwegs(un);
	const ausgesucht = appwahl_deuten(ap);
	return () => {
		for (const alt of ablaeufe) if (JSON.stringify(alt.pruefungen) !== JSON.stringify(a.find((x) => x.id === alt.id)?.pruefungen)) laeufe.vergessen(alt.id);
		ablaeufe = a;
		mitte = prozent >= 0 && prozent <= 100 ? prozent : 50;
		nur_zeigen = nur;
		grundriss = plan_des_hauses;
		leuchtenplan = plaetze;
		regner = sprenger;
		regner_stand++;
		lichtplan = zusammen;
		klingel_stellen(taster);
		muell = draussen;
		autoquelle = wagen;
		wetterwahl = we;
		unterwegsplan = abwesende;
		appwahl_stellen(ausgesucht);
		// Geht mit dem ganzen Haus hinaus, das danach neu gemeldet wird.
		muell_draussen = muell_lesen();
		auto = auto_lesen();
		apps_stellen();
	};
}
const eigenes_holen = async () => (await eigenes_lesen())();

/**
 * Was das Haus neu baut, geht nacheinander. Überholte ein älteres Einlesen ein neueres, gälte
 * danach wieder, was davor war, etwa ein Skript ohne „Nur mit Face ID“, und jedes ließe einen
 * Zuhörer zurück.
 */
const nacheinander = schlange();

/** Zählt mit jedem Umbau: Was an Räumen, Lampen und Geräten hängt und gemerkt ist, gilt danach nicht mehr. */
let bau_nr = 0;
/** Etwas, das eine Seite nur beim Laden erfährt, ist anders: Offene fragen dann nach (routes/+layout.svelte). */
export function seiten_neu() {
	bau_nr++;
	melden({ art: 'neu' });
}

/** Alles neu aus dem, was da ist: nach dem Verbinden, bei neuen Geräten, nach Änderungen in den Einstellungen. Nur über `nacheinander`. */
async function bauen(l: Leitung) {
	if (!register) return;
	const nr = leitung_nr;
	// Zuerst: Was in Home Assistant inzwischen anders heißt, heißt danach auch hier so.
	const nachgezogen = await nachziehen(register, zustaende);
	for (const m of [gedaechtnis, lief, termine]) verlegen(m, nachgezogen.umzug);
	await erkanntes_lesen(nachgezogen.umzug);
	await strom_lesen(l);
	// Erst die Abläufe lesen, dann die Geräte: Kommt beides auf einmal dazu, kennt Hus so eher den Haken „Nur mit Face ID“ als den Ablauf, vor dem er steht.
	const eigenes_gilt = await eigenes_lesen();
	const [g, r] = await Promise.all([db.select().from(geraet).then(nachgezogen.zeilen), db.select().from(raum)]);
	// Ab hier ohne Warten: Abläufe, Bauplan und Geräte gehören zusammen.
	eigenes_gilt();
	// Riss die Leitung währenddessen ab, fährt Home Assistant vielleicht gerade hoch, und aus dem halben Haus würde hier das ganze. Nach dem Verbinden liest Hus ohnehin neu ein.
	if (leitung_nr !== nr) throw new HaFehler('Die Verbindung zu Home Assistant ist abgerissen.', 'abgerissen');
	vermisst = new Set([...vermisst, ...(plan?.geraete.keys() ?? []), ...g.map((x) => x.id), ...Object.keys(leuchtenplan), ...strom.fehlt].filter((id) => !zustaende.has(id)));
	bau_nr++;
	plan = bauplan(register, zustaende, { geraete: new Map(g.map((x) => [x.id, x])), raeume: new Map(r.map((x) => [x.id, x])), erkannt: erkanntes(), zimmer: grundriss?.arten });
	besuch_nachsehen(plan);
	wetter_stellen();
	vergessen(alle_maeher().map((d) => d.id));
	geraete = Object.fromEntries([...plan.geraete.values()].map((d) => [d.id, d.art === 'kalender' ? kalender_stand(d.id, deuten(d, zustaende.get(d.id))) : lesen(d)]));
	dahinter_sammeln(plan);
	apps_stellen();
	maschinen_einrichten([...plan.geraete.values()], einheit_von);
	selbst_einrichten([...plan.geraete.values()]);
	leuchten_stellen();
	raeume = plan.raeume.map((x) => ({ ...x, temperatur: zahl_von(plan!.fuehler.get(x.id)?.temperatur ?? null), feuchte: zahl_von(plan!.fuehler.get(x.id)?.feuchte ?? null) }));
	gestartet.clear();
	for (const x of ablaeufe) gestartet.set(x.entity, startzeit(x.entity));
	// Nur hören, was gebraucht wird: 4000 Entities melden sonst jede Sekunde irgendetwas. Das Alte erst danach abbestellen: Lehnt Home Assistant das Neue ab, hörte Hus sonst nichts mehr und hielte seinen letzten Stand für den von jetzt.
	const vorher = abbestellen;
	const ids = zuhoeren(plan, [...leistungsmesser(), wetter_id, klingel?.entity, klingel?.tuer, 'zone.home', muell?.entity, ...am_auto(), ...(unterwegsplan?.personen ?? []).map((p) => p.entity), ...ablaeufe.map((x) => x.entity), ...in_den_lampen(), ...dahinter.keys(), ...raetsel(), ...vermisst]).filter((x) => zustaende.has(x) || ENTITY.test(x));
	abbestellen = await l.abonnieren<Strom>({ type: 'subscribe_entities', entity_ids: ids }, strom_einarbeiten);
	vorher?.();
	// Was nur in den Einstellungen neu dazukam, zählt erst mit seiner ersten Meldung.
	hoert = new Set(ids.filter((id) => !hoert || hoert.has(id)));
	if (leitungsstand !== 'ja') verbunden_seit = new Date();
	leitungsstand = 'ja';
	woran = undefined;
	abwesend_nachsehen();
	for (const x of ablaeufe) laeufe.fortsetzen(x, haus(), gestartet.get(x.entity)!, jetzt_s());
	ticken();
	for (const d of alle_maeher()) rasen_neu(geraete[d.id], jetzt_s());
	melden({ art: 'neu' });
	folgen(l, alle_maeher().filter((d) => d.dreame).map((d) => d.id), maeher_nachsehen);
	fuer_programme();
	geaendert('ablaeufe');
	void seit_nachlesen(l).catch((e) => console.warn('Hus: Verlauf nicht gelesen:', grund(e)));
	void maschinen_pruefen().catch((e) => console.warn('Hus: Maschinen nicht gerechnet:', grund(e)));
	apps_nachsehen();
	await erkanntes_merken(plan.erkannt);
	// Jede Minute wieder: In Home Assistant tut sich vielleicht lange nichts mehr.
	clearTimeout(umzug_steht_aus);
	umzug_steht_aus = nachgezogen.gespeichert ? undefined : setTimeout(bald_neu_einlesen, 60_000);
	umzug_steht_aus?.unref?.();
	await kennungen_merken(register, zustaende, plan.einlass);
}
/** Etwas heißt in Home Assistant jetzt anders, und das ließ sich nicht speichern, etwa auf voller Platte. */
let umzug_steht_aus: ReturnType<typeof setTimeout> | undefined;

/** Die ältesten Zeiten sind die vom Start von Home Assistant. Was in die Minuten danach fällt, war vielleicht schon lange so. Ist etwas älter, hat Hus es sich gemerkt. */
const neustart = () => Math.min(...[...zustaende.values()].map((z) => z.seit).filter((s) => s > 0));
const vom_neustart = (seit: number, start = neustart()) => seit >= start - 5 && seit <= start + 300;

/** Wo „seit wann“ in der App steht. */
const MIT_SEIT = new Set<Geraet['art']>(['tor', 'schloss', 'oeffnung', 'person', 'schalter', 'maschine', 'sauger', 'melder']);
const RUECKBLICK_S = 10 * 86_400;

/**
 * Nach einem Neustart von Home Assistant gilt alles erst „seit eben“. Was in
 * diese Minuten fällt, liest Hus im Verlauf nach. War es schon vor dem
 * Rückblick so, weiß es niemand: 0, dann steht kein „seit“ da.
 */
async function seit_nachlesen(l: Leitung) {
	const start = neustart();
	const unklar = Object.values(geraete).filter((g) => MIT_SEIT.has(g.art) && !(g.art === 'tor' && g.tuer) && !sagt_nichts(g) && vom_neustart(g.seit, start) && !strom_sagt_es(plan?.geraete.get(g.id)));
	if (!unklar.length) return;
	const r = await l.frage<Record<string, { s: string; lu: number }[]>>(
		{ type: 'history/history_during_period', start_time: new Date((jetzt_s() - RUECKBLICK_S) * 1000).toISOString(), entity_ids: unklar.map((g) => g.id), minimal_response: true, no_attributes: true },
		60_000
	);
	for (const g of unklar) {
		const d = plan?.geraete.get(g.id);
		const da = geraete[g.id];
		// Inzwischen hat sich etwas getan: Dann stimmt die neue Zeit. Auch in derselben Sekunde.
		if (!d || da?.seit !== g.seit || (!sagt_nichts(da) && kern(da) !== kern(g))) continue;
		const seit = seit_aus_verlauf(d, kern(g), r[g.id] ?? []);
		gedaechtnis.set(g.id, { kern: kern(g), seit });
		// Nur die Zeit. Meldet es sich inzwischen nicht mehr, stünde sonst wieder „zu“ da.
		geraete = { ...geraete, [g.id]: { ...da, seit } };
		wartend.add(g.id);
	}
	bald_melden();
}

/** Beginn des letzten ununterbrochenen Laufs dieses Zustands; Aussetzer („unavailable“) unterbrechen ihn nicht. */
export function seit_aus_verlauf(d: Def, jetzt_kern: string, verlauf: { s: string; lu: number }[]): number {
	const l = verlauf.filter((z) => z.s && z.s !== 'unavailable' && z.s !== 'unknown');
	let anfang = 0;
	l.forEach((z, i) => {
		const gleich = kern(deuten(d, { state: z.s, attributes: {}, seit: 0 })) === jetzt_kern;
		const davor = i > 0 && kern(deuten(d, { state: l[i - 1].s, attributes: {}, seit: 0 })) === jetzt_kern;
		if (gleich && !davor) anfang = i;
	});
	return anfang === 0 ? 0 : sekunden(l[anfang].lu);
}

/** Die gibt es in Home Assistant seit 2024.4. Vorher liegt das ganze Haus auf einer. Scheitert es an etwas anderem, weiß niemand, welche es gibt, und Hus stellte alles um. */
function ohne_etagen(e: unknown): Register['etagen'] {
	if (e instanceof HaFehler && e.code === 'unknown_command') return [];
	throw e;
}

/** Was sich meldete, während Hus nach allen Zuständen fragte. Kam es im selben Paket gleich hinter der Antwort, ist es schon verarbeitet, ehe sie gilt, und jünger als sie. */
let inzwischen: Set<string> | null = null;
async function alles_holen(l: Leitung) {
	const juenger = (inzwischen = new Set());
	const [ha, bereiche, etagen, geraete_, entities, roh] = await Promise.all([
		// Nur für die Namen, die Uhr und die Grade: Ohne Antwort gelten sie als deutsch.
		l.frage<{ language?: unknown; time_zone?: unknown; unit_system?: { temperature?: unknown } }>({ type: 'get_config' }).catch(() => null),
		l.frage<Register['bereiche']>({ type: 'config/area_registry/list' }),
		l.frage<Register['etagen']>({ type: 'config/floor_registry/list' }).catch(ohne_etagen),
		l.frage<Register['geraete']>({ type: 'config/device_registry/list' }),
		// Unter `options` steht am Schloss sein Code im Klartext. Hus merkt sich nur, ob einer da ist, und welcher Schalter hinter einem Licht oder Schloss steckt.
		l.frage<(Register['entities'][number] & { options?: { lock?: { default_code?: unknown } | null; switch_as_x?: { entity_id?: unknown } | null } | null })[]>({ type: 'config/entity_registry/list' }).then((x) =>
			x.map(({ options, ...e }) => {
				const schalter = options?.switch_as_x?.entity_id;
				return { ...e, ...(options && e.entity_id.startsWith('lock.') && !options.lock?.default_code ? { ohne_code: true as const } : {}), ...(typeof schalter === 'string' ? { steht_fuer: schalter } : {}) };
			})
		),
		l.frage<RohZustand[]>({ type: 'get_states' })
	]);
	zone_aus_home_assistant(ha?.time_zone);
	register = { ...(typeof ha?.language === 'string' ? { sprache: ha.language } : {}), ...(ha?.unit_system?.temperature === '°F' ? { fahrenheit: true as const } : {}), bereiche, etagen, geraete: geraete_, entities };
	const vorher = new Map(zustaende);
	zustaende.clear();
	hoert = null;
	const geprueft = jetzt_s();
	for (const z of roh) zustand_setzen(z.entity_id, { state: z.state, attributes: z.attributes, seit: sekunden(Date.parse(z.last_changed) / 1000), bericht: bericht_von(z, geprueft) }, vorher.get(z.entity_id));
	// Die erste Meldung eines Abos kann mit der Abfrage zusammenfallen. Sie hat Vorrang, enthält aber kein last_reported.
	for (const id of juenger) {
		const z = vorher.get(id);
		const stand = zustaende.get(id);
		if (!z) zustaende.delete(id);
		else if (stand?.bericht && stand.state === z.state) zustaende.set(id, { ...z, bericht: weitergemeldet(stand, Math.max(z.seit, z.bericht?.um ?? 0)) });
		else zustaende.set(id, z);
	}
	inzwischen = null;
	for (const { entity_id: id } of roh) antrieb_gemeldet(id);
}

/** Die Leitung, wenn sie steht und das Haus schon ganz da ist. Fährt Home Assistant noch hoch, stünde nach einem Umbau das halbe da, als wäre es das ganze. */
const wenn_da = (): Leitung | null => (leitungsstand === 'ja' && leitung?.steht ? leitung : null);

/** Wie `nacheinander`. Gelingt es nicht, geht es bald noch einmal los: Sonst gälte nicht, was eben gespeichert wurde, oder es stünde etwas da, worauf Hus gar nicht hört. Scheitert schon `davor`, ist nichts geschehen. */
const umbauen = (tun: () => Promise<void>, davor = async () => {}) =>
	nacheinander(async () => {
		await davor();
		await tun().catch((e) => {
			bald_neu_einlesen();
			throw e;
		});
	});

/**
 * Eingelesen wird nie, während jemand in den Einstellungen etwas ändert. Zöge dazwischen etwas um, weil es in Home Assistant jetzt anders
 * heißt, stünde die Änderung unter dem alten Namen, und niemand erführe es. Erst diese Schlange, dann `nacheinander`, nie umgekehrt.
 */
const einstellungen = schlange();
/** Für alles in den Einstellungen, was erst liest und dann schreibt (anpassen.ts). Steht noch ein Umzug aus, kommt der zuerst. */
export const beim_einstellen = <T>(tun: () => Promise<T>): Promise<T> =>
	einstellungen(async () => {
		const l = umzug_steht_aus ? wenn_da() : null;
		if (l) await umbauen(() => bauen(l));
		return tun();
	});

/** Register, Zustände und daraus das Haus. Nur über `einstellungen` und `nacheinander`. */
async function einlesen(l: Leitung) {
	const vorher = hoert;
	try {
		await alles_holen(l);
		// Vor dem Bauen: Danach holen die offenen Seiten sich, was hier steht.
		im_weg = null;
		await bauen(l);
		gescheitert = '';
	} catch (e) {
		hoert = vorher;
		im_weg = was_schiefging(e);
		throw e;
	}
}

let neubau: ReturnType<typeof setTimeout> | undefined;
/** Wann es so weit ist, nach `serverzeit()`. */
let neubau_um = Infinity;
let baut = false;
/** `wegen`: was es zuletzt auslöste, fürs Log. */
let faellig: { was: Umbau; eilt: boolean; wegen: string } | null = null;
/** Nimmt, was ansteht. Was ab jetzt kommt, sammelt sich fürs nächste Mal. */
function abholen() {
	const jetzt = faellig!;
	faellig = null;
	return jetzt;
}
/** Wann das in letzter Zeit geschah. Was jemand ändert, zählt für sich: Sonst wartete nach ein paar neuen Namen ein neues Gerät eine Minute lang. */
let umbauten: { um: number; eilt: boolean }[] = [];
/** Dass es sich häuft, steht schon im Log, und woran es zuletzt scheiterte. */
let haeuft_sich = false;
let gescheitert = '';
/**
 * Räume oder Geräte haben sich in Home Assistant geändert, meist gleich mehrere
 * hintereinander. Die drei Sekunden zählen ab dem ersten: Eine Gruppe, die ständig
 * kommt und geht, schöbe das Einlesen sonst endlos auf. Häuft es sich, werden es mehr
 * (ha/register.ts). Gelingt es nicht, geht es noch einmal los, aber ohne Eile: Vielleicht hat
 * Home Assistant nur zu viel zu tun. Ist Hus nicht verbunden, liest es beim Verbinden ohnehin
 * neu ein.
 */
export function bald_neu_einlesen(was: Umbau = 'alles', eilt = true, wegen = '') {
	faellig = { was: faellig?.was === 'alles' ? 'alles' : was, eilt: eilt || !!faellig?.eilt, wegen };
	if (baut) return;
	const jetzt = serverzeit();
	umbauten = umbauten.filter((u) => u.um > jetzt - HAEUFUNG_MS);
	if (!umbauten.length) haeuft_sich = false;
	const ms = sammeln_ms(umbauten.filter((u) => u.eilt === faellig!.eilt).length, faellig.eilt);
	if (jetzt + ms >= neubau_um) return;
	if (wegen && ms === SAMMELN_MS.at(-1) && !haeuft_sich) {
		haeuft_sich = true;
		console.log(`Hus: In Home Assistant ändert sich ständig etwas, zuletzt ${wegen}. Neu eingelesen wird deshalb nur noch einmal in der Minute.`);
	}
	clearTimeout(neubau);
	neubau_um = jetzt + ms;
	neubau = setTimeout(async () => {
		const { was, eilt } = abholen();
		baut = true;
		umbauten.push({ um: serverzeit(), eilt });
		try {
			await einstellungen(() => nacheinander(async () => {
				const l = wenn_da();
				if (l) await (was === 'bauen' ? bauen(l) : einlesen(l));
			}));
		} catch (e) {
			const satz = mit_frage(e);
			if (satz !== gescheitert) console.warn('Hus: Neu einlesen fehlgeschlagen, neuer Versuch:', satz);
			gescheitert = satz;
			if (!(e instanceof HaFehler && (e.code === 'abgerissen' || e.code === 'getrennt'))) bald_neu_einlesen('alles', false, faellig?.wegen);
		}
		baut = false;
		neubau_um = Infinity;
		if (faellig) bald_neu_einlesen(faellig.was, faellig.eilt, faellig.wegen);
	}, ms);
	neubau.unref?.();
}
/** In einem Register steht etwas anderes. Kommt es, während Hus gerade alles liest, ist vielleicht schon das Alte unterwegs. */
function register_gemeldet(l: Leitung, was: string, e: Registermeldung) {
	const f = folge(was, e);
	if (f === 'labels' && !inzwischen) void labels_lesen(l, e.data!.entity_id!);
	else if (f !== 'nichts') bald_neu_einlesen('alles', eilig(was, e), wovon(e));
}
async function labels_lesen(l: Leitung, id: string) {
	const neu = await l.frage<{ labels?: string[] }>({ type: 'config/entity_registry/get', entity_id: id }).catch(() => null);
	const da = register?.entities.find((x) => x.entity_id === id);
	if (neu && da) Object.assign(da, { labels: neu.labels });
	else bald_neu_einlesen();
}
/** Hus liest jetzt ohnehin alles neu. Was noch ausstand, hat sich damit erledigt. */
function nichts_faellig() {
	faellig = null;
	umbauten = [];
	if (baut) return;
	clearTimeout(neubau);
	neubau_um = Infinity;
}

/** Nach einer Änderung in den Einstellungen von Hus, oder gleich mit ihr (`aendern`): Dann baut dazwischen auch sonst niemand um. */
export const neu_bauen = (aendern?: () => Promise<void>) =>
	umbauen(async () => {
		const l = wenn_da();
		if (l) {
			await bauen(l);
			// Eben erst eingeblendet: Bis zur nächsten vollen Runde stünde dort sonst kein Termin.
			if ([...(plan?.geraete.values() ?? [])].some((d) => d.art === 'kalender' && !termine.has(d.id))) void kalender_holen();
			return;
		}
		await eigenes_holen();
		if (plan) {
			const [g, r] = await Promise.all([db.select().from(geraet), db.select().from(raum)]);
			besuch_nachsehen(probeplan({ geraete: new Map(g.map((x) => [x.id, x])), raeume: new Map(r.map((x) => [x.id, x])) }));
		}
		leuchten_stellen();
		melden({ art: 'neu' });
		geaendert('ablaeufe');
		if (register && plan) await kennungen_merken(register, zustaende, plan.einlass);
	}, aendern);

/** Nur die Leuchten haben sich geändert: Das Haus bleibt, wie es ist, und worauf Hus hört, auch. Es gilt auch, solange Home Assistant weg ist. */
export const leuchten_neu_bauen = () =>
	nacheinander(async () => {
		leuchtenplan = lesen_als<Leuchtenplan>('leuchten', await einstellung_lesen('leuchten'), leuchten_lesbar, {});
		leuchten_stellen();
		melden({ art: 'neu' });
		if (register && plan) await kennungen_merken(register, zustaende, plan.einlass);
	});
/** Nur die Regner haben sich geändert. */
export const regner_neu_lesen = () =>
	nacheinander(async () => {
		regner = lesen_als<Regner[]>('regner', await einstellung_lesen('regner'), regner_lesbar, []);
		regner_stand++;
		melden({ art: 'neu' });
	});
/** Nur, was in der Fernbedienung steht, hat sich geändert. */
export const apps_neu_lesen = () =>
	nacheinander(async () => {
		appwahl_stellen(appwahl_deuten(await einstellung_lesen('apps')));
		apps_zeigen();
	});
const leuchten_stellen = () => {
	leuchten_stand++;
	if (plan) leuchten = leuchten_bauen(plan.geraete, zustaende, leuchtenplan, new Set(plan.raeume.map((r) => r.id)), plan.lumen);
};

function stand_setzen(s: Leitungsstand, weil?: Woran) {
	if (leitungsstand === s && woran === weil) return;
	leitungsstand = s;
	woran = weil;
	zettel.vergessen();
	melden({ art: 'aenderung', daten: { leitung: s, woran } });
	fuer_programme();
}

/** Beim Start und wenn in den Einstellungen ein anderer Zugang steht. */
export function verbinden() {
	// Gleich, sonst wartete der neue Zugang, bis der alte aufgibt.
	leitung?.beenden();
	return nacheinander(neu_verbinden);
}

async function neu_verbinden() {
	// Zwei auf einmal: Die Leitung des ersten steht vielleicht schon.
	leitung?.beenden();
	leitung = null;
	abbestellen = null;
	// Vielleicht ein anderes Haus, an einem anderen Ort.
	if (himmel) melden({ art: 'aenderung', daten: { himmel: null } });
	himmel = ort = genau = null;
	vergessen();
	lief.clear();
	wache = new Wache();
	bau_nr++;
	// Auch wer Hus schon offen hat, erfährt es: Kommt der neue Zugang nicht zustande, stünde dort sonst weiter „Alles zu“.
	im_weg = null;
	stand_setzen('getrennt');
	await eigenes_holen();
	const [z, herkunft] = [await zugang_lesen(), await zugang_herkunft()];
	// Beim selben Haus wartet vielleicht ein Not-Aus auf den Morgen, und wer ihn schon hat, soll ihn nicht noch einmal bekommen.
	if ((z?.url ?? null) !== aufsicht_fuer) {
		aufsicht = new Aufsicht();
		heizwache = new Heizwache();
		maschinen_vergessen();
		aufsicht_fuer = z?.url ?? null;
	}
	if (!z) {
		plan = null;
		besuch_nachsehen(plan);
		register = null;
		geraete = {};
		raeume = [];
		leuchten = [];
		apps_stellen();
		leitungsstand = 'aus';
		melden({ art: 'neu' });
		fuer_programme();
		return;
	}
	const l: Leitung = new Leitung(z, {
		bereit: async () => {
			// Geprüft ist die Fassung sonst nur, wenn jemand den Zugang eben eingetragen hat, nicht bei einem aus der Umgebung.
			if (zu_alt(l.version)) throw new Error(ZU_ALT(l.version!));
			abbestellen = null;
			nichts_faellig();
			neu_verbunden();
			apps_neu_fragen();
			// Erst zuhören, dann lesen: Fährt Home Assistant gerade hoch, kommt währenddessen noch etwas dazu.
			await Promise.all(['area', 'floor', 'device', 'entity'].map((was) => l.abonnieren<Registermeldung>({ type: 'subscribe_events', event_type: `${was}_registry_updated` }, (e) => register_gemeldet(l, was, e)).catch(() => undefined)));
			await einstellungen(() => nacheinander(() => einlesen(l)));
			abgelehnt_merken(null);
			console.log(`Hus: Mit Home Assistant verbunden: ${raeume.length} Räume, ${Object.keys(geraete).length} Geräte.`);
			void kalender_holen();
			void vorhersage_holen();
			void wetter_holen();
			himmel_sehen();
		},
		getrennt: (weil, fehler) => {
			leitung_nr++;
			if (leitungsstand === 'ja') {
				abrisse++;
				weg_seit = jetzt_s();
			}
			if (weil === 'token') {
				if (ist_abgelehnt(z)) l.mitzaehlen();
				abgelehnt_merken(z);
			}
			im_weg = was_schiefging(fehler);
			// Als App in Home Assistant bekommt Hus seinen Token bei jedem Start neu. Eintragen lässt sich dort keiner.
			stand_setzen('getrennt', weil === 'token' && herkunft === 'app' ? 'token_app' : weil);
		},
		startet: () => stand_setzen('startet'),
		abgewiesen: z.socket ? undefined : () => abgewiesen(z.url)
	});
	leitung = l;
	l.oeffnen();
}

/** „Erneut versuchen“: sofort, statt zu warten. Hat Home Assistant den Token abgelehnt, geschieht es nur noch so. */
export const erneut_versuchen = async () => void (await leitung?.nochmal());

/** Von Hand: Räume und Geräte noch einmal ganz aus Home Assistant lesen. */
export async function neu_einlesen() {
	await einstellungen(() => umbauen(async () => einlesen(noetig())));
	void kalender_holen();
	void vorhersage_holen();
	void wetter_holen();
}

export function haus_beenden() {
	leitung?.beenden();
	clearTimeout(maschinenende);
}

/* ------------------------------------------------------------------ */
/* Kalender                                                             */
/* ------------------------------------------------------------------ */

/** Was Home Assistant schickt, und was Hus davon behält: den Tag, wie man ihn hier zählt, und wann es vorbei ist, in Sekunden. */
type HaTermin = { start?: unknown; end?: unknown; summary?: unknown };
type Termin = { tag: string; start: string; ende: number; was: string };
const termine = new Map<string, Termin[]>();
/** Manche Gemeinde schreibt „Weihnachts&shy;bäume“. */
const ohne_trenner = (t: string) => t.replace(/&shy;|\u00ad/g, '').trim();
/** `Date` versteht auch „2026/12/29“, der Rest von Hus nicht. */
const ist_zeit = (w: unknown): w is string => typeof w === 'string' && /^\d{4}-\d\d-\d\d([T ]|$)/.test(w) && Number.isFinite(Date.parse(w));
/** Der Reihe nach, am selben Tag zuerst, was den ganzen Tag gilt. Was kein Datum hat, fällt einzeln weg. */
const als_termine = (l: HaTermin[]): Termin[] =>
	l
		.flatMap(({ start, end, summary }) => {
			if (!ist_zeit(start)) return [];
			// Ein ganzer Tag hat keine Uhrzeit. Eine mit steht vielleicht in einer anderen Zeitzone.
			const ganzer_tag = start.length === 10;
			const frueher = ganzer_tag ? tag_beginn(tag_plus(start, 1)) : Date.parse(start) / 1000;
			const ende = ist_zeit(end) ? Math.max(frueher, end.length === 10 ? tag_beginn(end) : Date.parse(end) / 1000) : frueher;
			return [{ tag: ganzer_tag ? start : tag_schluessel(start), start, ende, was: ohne_trenner(String(summary ?? '')) }];
		})
		.sort((a, b) => a.tag.localeCompare(b.tag) || a.start.localeCompare(b.start));

/** So weit voraus sieht „Jetzt“. */
const KALENDER_TAGE = 21;
/** Und so weit die Wand beim Müll: Papier holt mancher Ort nur alle vier Wochen. */
const MUELL_TAGE = 42;
const ist_muell = (d: Def | undefined) => d?.art === 'kalender' && d.symbol === 'muell';

/**
 * Der nächste Termin, und ist er heute, der Tag danach: Wer abends ins Bett geht, will wissen, was morgen ist. Einer von heute zählt, bis er vorbei ist, der
 * Müll nur bis mittags: Danach steht die Tonne wieder drin. Was schon seit gestern läuft, steht erst da, wenn sonst nichts kommt. Sonst verdeckten die
 * Ferien jeden Zahnarzt.
 */
function kalender_stand(id: string, g: Geraet): Geraet {
	const jetzt = new Date();
	const heute = tag_schluessel(jetzt);
	const bis = tag_plus(heute, KALENDER_TAGE);
	const alle = (termine.get(id) ?? []).filter((t) => t.tag < bis);
	const ab_heute = alle.filter((t) => t.tag >= heute);
	const offen = (l: Termin[]) => l.filter((t) => t.ende > jetzt.getTime() / 1000);
	const kommend = ist_muell(plan?.geraete.get(id)) ? ab_heute.filter((t) => t.tag > heute || stunde_jetzt(jetzt) < 12) : [offen(ab_heute), offen(alle).map((t) => ({ ...t, tag: heute }))].find((l) => l.length) ?? [];
	const [erster, zweiter] = [...Map.groupBy(kommend, (t) => t.tag)].map(([tag, l]) => ({ tag, text: [...new Set(l.map((t) => t.was))].join(' und ') }));
	return { ...g, weg: false, tag: erster?.tag ?? null, text: erster?.text, ...(erster?.tag === heute && zweiter && { danach: zweiter }) };
}

/** Für die Wand: jeder Termin aus den Müllkalendern, der früheste zuerst. Einen Kalender erkennt Hus am Symbol. */
export const abfuhren = (): Abfuhr[] =>
	[...(plan?.geraete.values() ?? [])]
		.filter(ist_muell)
		.flatMap((d) => (termine.get(d.id) ?? []).map(({ tag, was }) => ({ tag, was })))
		.sort((a, b) => a.tag.localeCompare(b.tag));

async function kalender_lesen(l: Leitung, id: string, start: string, tage: number) {
	const end = new Date(tag_beginn(tag_plus(tag_schluessel(start), tage)) * 1000).toISOString();
	const antwort = await ha_holen(l.zugang, `/api/calendars/${encodeURIComponent(id)}?${new URLSearchParams({ start, end })}`, AbortSignal.timeout(20_000));
	if (!antwort.ok) throw new HaFehler(`Kalender nicht lesbar (HTTP ${antwort.status}).`);
	type Zeit = { date?: string; dateTime?: string };
	const termine = await antwort.json() as { start: Zeit; end: Zeit; summary: string }[];
	return termine.map(({ start, end, summary }) => ({ start: start?.dateTime ?? start?.date, end: end?.dateTime ?? end?.date, summary }));
}

export async function kalender_holen() {
	const ids = [...(plan?.geraete.values() ?? [])].filter((d) => d.art === 'kalender').map((d) => d.id);
	const l = leitung;
	if (!ids.length || !l?.steht) return;
	const heute = new Date(tag_beginn(tag_schluessel(new Date())) * 1000).toISOString();
	const wann = (id: string) => ({ start_date_time: heute, duration: { days: ist_muell(plan?.geraete.get(id)) ? MUELL_TAGE : KALENDER_TAGE } });
	// Jeden für sich: Kann Home Assistant einen davon nicht lesen, scheiterte sonst der ganze Aufruf.
	await Promise.all(
		ids.map((id) =>
			(l.zugang.nurLesen ? kalender_lesen(l, id, heute, wann(id).duration.days)
				: l.rufen<{ response: Record<string, { events: HaTermin[] }> }>('calendar', 'get_events', wann(id), [id], true)
					.then((r) => r.response[id]?.events ?? []))
				.then((events) => { if (leitung === l) termine.set(id, als_termine(events)); })
				.catch((e) => console.warn(`Hus: ${id} nicht gelesen:`, grund(e)))
		)
	);
	kalender_nachsehen();
}

/** Was heute war, ist irgendwann vorbei. Dafür muss niemand neu fragen. */
export function kalender_nachsehen() {
	const neu = [...(plan?.geraete.values() ?? [])].filter((d) => d.art === 'kalender').map((d) => kalender_stand(d.id, deuten(d, zustaende.get(d.id)))).filter((g) => JSON.stringify(g) !== JSON.stringify(geraete[g.id]));
	if (!neu.length) return;
	geraete = { ...geraete, ...Object.fromEntries(neu.map((g) => [g.id, g])) };
	melden({ art: 'aenderung', daten: { geraete: neu } });
}

/* ------------------------------------------------------------------ */
/* Sonne laut Vorhersage                                                */
/* ------------------------------------------------------------------ */

/** Aus dem Energie-Dashboard, wenn dort eine Vorhersage eingetragen ist. */
export async function vorhersage_holen() {
	if (!leitung?.steht) return;
	try {
		const r = await leitung.frage<Record<string, { wh_hours?: Record<string, number> }>>({ type: 'energy/solar_forecast' });
		vorhersage = kwh_je_tag(Object.values(r).map((x) => x.wh_hours ?? {}));
		melden({ art: 'aenderung', daten: { vorhersage } });
	} catch (e) {
		console.warn('Hus: Vorhersage nicht gelesen:', grund(e));
	}
}

/* ------------------------------------------------------------------ */
/* Sonne im Grundriss                                                   */
/* ------------------------------------------------------------------ */

/** Auf ein Zehntel Grad, für die Sonne macht das nichts aus. Mitgeschickt wird er nicht. */
let ort: [breite: number, laenge: number] | null = null;
async function ort_lesen(l: Leitung) {
	const c = await l.frage<{ latitude?: number; longitude?: number }>({ type: 'get_config' }, 5000).catch(() => null);
	ort = Number.isFinite(c?.latitude) && Number.isFinite(c?.longitude) ? [Math.round(c!.latitude! * 10) / 10, Math.round(c!.longitude! * 10) / 10] : null;
	// Im Rückblick fehlte bis hierhin die Sonne.
	bau_nr++;
}

export function modulleistung(): number | null {
	const zuletzt = Math.max(0, ...strom.sonne.map((id) => zustaende.get(id)?.seit ?? 0));
	return jetzt_s() - zuletzt > STEHT_S ? null : summe(strom.sonne, true);
}

/** Unter „Technik“ gewählt. */
let wetterwahl: string | null = null;
/** Ohne Wahl gilt das am Grundriss, sonst sucht Hus eins (wetterquelle.ts). */
const wetter_von_selbst = () => ((id) => (id && zustaende.has(id) ? id : wetter_suchen(zustaende, register?.entities ?? [])))(grundriss?.himmel?.wetter);
/** Woher das Wetter kommt, neu bei jedem Bau. `null`: Das Haus hat keins. */
let wetter_id: string | null = null;
function wetter_stellen() {
	const neu = wetterwahl && zustaende.has(wetterwahl) ? wetterwahl : wetter_von_selbst();
	if (neu !== wetter_id) wettertage = [];
	wetter_id = neu;
}
/** Für die Einstellungen. */
export const wetter_zur_wahl = () => {
	const selbst = wetter_von_selbst();
	const ids = new Set([...zustaende.keys()].filter((id) => id.startsWith('weather.')).concat(wetterwahl ?? []));
	return { gewaehlt: wetterwahl ?? '', von_selbst: selbst && ha_name(selbst), alle: [...ids].map((id) => ({ id, name: ha_name(id) })).sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })) };
};

/** Tiefste und höchste Temperatur je Tag, für die Wand. */
let wettertage: { tag: string; von: number; bis: number }[] = [];
type Tag = { datetime?: string; temperature?: number | null; templow?: number | null };

async function wetter_lesen(l: Leitung, id: string) {
	const { promise, resolve } = Promise.withResolvers<Tag[]>();
	const ab = await l.abonnieren<{ forecast: Tag[] | null }>({ type: 'weather/subscribe_forecast', entity_id: id, forecast_type: 'daily' }, (e) => resolve(e.forecast ?? []));
	const uhr = setTimeout(() => resolve([]), 20_000);
	try {
		return await promise;
	} finally {
		clearTimeout(uhr);
		ab();
	}
}

export async function wetter_holen() {
	const [l, id] = [wenn_da(), wetter_id];
	if (!l || !id || !kennt_tage(zustaende.get(id))) return;
	try {
		const tage = l.zugang.nurLesen ? await wetter_lesen(l, id)
			: (await l.rufen<{ response: Record<string, { forecast?: Tag[] | null }> }>('weather', 'get_forecasts', { type: 'daily' }, [id], true)).response[id]?.forecast ?? [];
		if (leitung === l && id === wetter_id) wettertage = tage.flatMap(({ datetime, temperature: bis, templow: von }) => (datetime && typeof bis === 'number' && typeof von === 'number' ? [{ tag: tag_schluessel(datetime), von, bis }] : []));
	} catch (e) {
		// Dann steht dort weiter, was zuletzt galt: Die Tage tragen ihr Datum.
		console.warn('Hus: Wetter nicht gelesen:', grund(e));
	}
}
export function wetter(): Wanddaten['wetter'] {
	const z = wetter_id && zustaende.get(wetter_id);
	if (!z) return null;
	const [still, t] = [schweigt(z), z.attributes.temperature];
	return { zustand: still ? null : z.state, temperatur: !still && typeof t === 'number' ? t : null, tage: wettertage };
}

let genau: number | null = null;
/** Alle Viertelminute aus hooks.server.ts. Ohne `himmel` im Grundriss bleibt es dunkel. */
export function himmel_sehen() {
	const p = grundriss?.himmel;
	const l = wenn_da();
	if (p && l && !ort) return void ort_lesen(l).then(() => ort && himmel_sehen());
	const wetter = zustaende.get(wetter_id ?? '');
	const neu = p && ort && leitungsstand === 'ja' ? blick(Date.now(), ort, p, modulleistung(), wetter && !schweigt(wetter) ? wetter.state : null, genau) : { genau: null, himmel: null };
	genau = neu.genau;
	if (JSON.stringify(neu.himmel) === JSON.stringify(himmel)) return;
	himmel = neu.himmel;
	melden({ art: 'aenderung', daten: { himmel } });
}

/** Was der Rückblick auf einen Tag braucht (rueckblick.ts). */
export const fuer_den_rueckblick = () => ({
	torkontakte: (id: string) => [...dahinter].flatMap(([x, geraete]) => geraete.includes(id) ? [x] : []),
	geraete: [...(plan?.geraete.values() ?? [])],
	lampen: leuchten.filter((l) => l.id !== l.lampe).map((l) => l.id),
	personen: [...(plan?.geraete.values() ?? [])].filter((d) => d.art === 'person').map((d) => d.id),
	sonne: strom.sonne,
	wetter: grundriss?.himmel ? wetter_id : null,
	grundriss,
	ort,
	bau_nr,
	/** Was ein Rollladen kann und wo seine Lamellen offen sind, hebt Home Assistant im Verlauf nicht auf. Es ist noch wie damals. */
	immer: (id: string) => Object.fromEntries(['supported_features', 'open_tilt_position', 'closed_tilt_positions'].flatMap((k) => ((w) => (w === undefined ? [] : [[k, w]]))(antrieb_zustand(id, zustaende)?.attributes[k])))
});
