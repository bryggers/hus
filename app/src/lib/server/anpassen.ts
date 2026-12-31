/**
 * Abweichungen vom Vorschlag aus Home Assistant (Einstellungen, je Raum):
 * was zu sehen ist, wie es heißt, welche Tür vor welchem Rollladen liegt.
 * Gespeichert wird nur, was anders ist.
 */
import { eq } from 'drizzle-orm';
import { ist_behang } from '#lib/behang';
import { geraetesymbole, hat_symbolwahl } from '#lib/geraetesymbole';
import { von_selbst as fragt_von_selbst } from '#lib/ablauf_form';
import { liegt_am_skript } from './ablaufschutz';
import { db } from './db';
import { geraet, raum, type GeraetAbweichung, type GeraetAngaben, type RaumAbweichung } from './db/schema';
import { einstellung_setzen } from './einstellung';
import { skript_merken } from './erkannt';
import { EingabeFehler } from './fehler';
import type { Antriebsart } from './ha/erkennen';
import { ENTITY } from './ha/modell';
import { alle_ablaeufe, alle_bereiche, apps_aufloesen, apps_neu_lesen, dreht_nur, geraete_ohne_art, gibt_integration, haus, kandidaten, lampen_zum_setzen, leuchten_neu_bauen, messstellen, neu_bauen, probeplan, regner_neu_lesen, reichweite, wetter_holen, wetter_zur_wahl } from './haus';
import { leuchte_fehler } from './leuchten';
import { appwahl_lesbar, gleich, zum_aendern, type Appwahl } from '#lib/apps';
import { meldetage, NACH_TAGEN } from '#lib/kontakt';
import { kann_pflege } from '#lib/pflege';
import { geaendert, HOECHSTENS, mit_neuem as mit_regner_neu, regner_fehler, type RegnerNeu } from '#lib/regner';
import { alle_teile, mit_neuem, OHNE_ALLES, type LeuchteEigen, type LeuchteNeu } from '#lib/leuchten';
import { ist_platz, ist_radius, passt, RADIUS } from '#lib/musik';
import { blatt_mit } from '#lib/raumplan';
import type { Gruppe } from '#lib/rollen';
import { beim_einstellen as nacheinander } from './haus';

/**
 * Jede Änderung liest erst, was da ist, und schreibt dann. Zwei auf einmal verlören sonst
 * eine, etwa den Haken „Nur mit Face ID“, und zwei harmlose ließen zusammen eine Tür
 * verschwinden, ohne dass jemand gefragt würde. Auch neu eingelesen wird solange nicht.
 */
export { nacheinander };

type Plan = NonNullable<ReturnType<typeof probeplan>>;
/** Türen, Fenster, Tore und Schlösser, die für „Alles zu“ zählen. Auch die Tür, die nur noch das Schloss daran kennt (lib/haus.ts › tuer_am_schloss). */
const bewacht = (p: Plan) =>
	[...p.geraete.values()]
		.filter((d) => !d.innen && (d.art === 'oeffnung' || d.art === 'tor' || d.art === 'schloss'))
		.flatMap((d) => [d.id, ...(d.art === 'schloss' && d.kontakte && !d.kontakte.innen && !p.geraete.has(d.kontakte.id) ? [d.kontakte.id] : [])]);
/** Was nur mit Face ID aufgeht, auch wenn es gerade nicht zu sehen ist: Sonst ließe sich ein verborgenes Tor erst zum Rollladen machen und dann zeigen, und niemand würde gefragt. */
const verschlossen = (p: Plan) => p.kandidaten.filter((k) => k.antrieb && p.einlass(k.id)).map((k) => k.id);
/**
 * Was sich ohne Face ID auslösen lässt, ohne dass Hus weiß, was es tut: Ein Skript kann
 * die Haustür öffnen, ein Schalter der Türöffner sein. Es zählt, was geschieht, und nicht
 * der eigene Haken: Der Schalter mit dem Haken steckt vielleicht verborgen in einer
 * Szene, das Skript hinter einem Ablauf.
 */
const blind_schaltbar = (p: Plan) => [
	...[...p.geraete.values()].filter((d) => (d.art === 'schalter' || d.art === 'szene') && !d.freigabe && !p.einlass(d.id)).map((d) => d.id),
	...alle_ablaeufe().filter((a) => !p.einlass(a.entity)).map((a) => `ablauf:${a.id}`)
];

/**
 * Drei Wirkungen will Hus bestätigt haben: Danach ließe sich etwas Neues blind
 * schalten, „Alles zu“ übersähe eine Tür, oder ein Tor ginge ohne Face ID auf.
 * Verglichen wird das ganze Haus vorher und nachher, denn dahin führen viele Wege:
 * verbergen, zur Innentür machen, in einen verborgenen Raum stecken, den Raum
 * verbergen, das Tor umbenennen, von dem Hus nur am Namen sah, dass es eins ist.
 */
async function wirkung_bestaetigen(aenderung: { geraet?: GeraetAbweichung; raum?: RaumAbweichung }, bestaetigen: () => Promise<void>) {
	const [g, r] = await Promise.all([db.select().from(geraet), db.select().from(raum)]);
	const karte = <T extends { id: string }>(l: T[], neu?: T) => new Map([...l, ...(neu ? [neu] : [])].map((x) => [x.id, x]));
	const vorher = probeplan({ geraete: karte(g), raeume: karte(r) });
	const nachher = probeplan({ geraete: karte(g, aenderung.geraet), raeume: karte(r, aenderung.raum) });
	// Auch an etwas, das Hus nicht zeigt: Ein Ablauf fragt nach Face ID, weil sein Skript daran kommt (reichweite.ts).
	const id = aenderung.geraet?.id;
	if (id && vorher?.einlass(id) && !nachher?.einlass(id)) return bestaetigen();
	if (!vorher || !nachher) return;
	const [wache, zu, blind] = [new Set(bewacht(nachher)), new Set(verschlossen(nachher)), new Set(blind_schaltbar(vorher))];
	if (bewacht(vorher).some((id) => !wache.has(id)) || verschlossen(vorher).some((id) => !zu.has(id)) || blind_schaltbar(nachher).some((id) => !blind.has(id))) await bestaetigen();
}

type GeraetAenderung = { symbol?: string | null; /** Ein Antrieb: was er ist. */ ist?: Antriebsart; platz?: unknown; radius?: unknown; sichtbar?: boolean; name?: string | null; raum?: string | null; tuer?: string | null; torkontakt?: string | null; behang?: string | null; meldetage?: number; innen?: boolean; nur_weg?: boolean; freigabe?: boolean; schalter?: string | null; pflege?: number | false | null };
export const geraet_anpassen = (id: string, w: GeraetAenderung, bestaetigen: () => Promise<void>) => nacheinander(() => geraet_aendern(id, w, bestaetigen));
const geraet_aendern = (id: string, w: GeraetAenderung, bestaetigen: () => Promise<void>) => neu_bauen(async () => {
	const k = kandidaten().find((x) => x.id === id);
	if (!k) throw new EingabeFehler('Dieses Gerät gibt es in Home Assistant nicht mehr.', 404);
	if (w.symbol !== undefined && !hat_symbolwahl(k.art)) throw new EingabeFehler('Bei diesem Gerät zeigt das Symbol den Zustand und bleibt fest.');
	if (w.symbol != null && !geraetesymbole(k.art, k.eigenes_symbol).includes(w.symbol)) throw new EingabeFehler('Dieses Symbol passt nicht zum Gerät. Wähle ein anderes.');
	if (w.raum && !alle_bereiche().some((b) => b.id === w.raum)) throw new EingabeFehler('Diesen Bereich gibt es in Home Assistant nicht mehr.', 404);
	if (w.tuer !== undefined && k.art !== 'rollladen' && k.art !== 'schloss') throw new EingabeFehler('Nur ein Rollladen oder ein Schloss bekommt eine Tür.');
	if (w.tuer && (!ENTITY.test(w.tuer) || !kandidaten().some((x) => x.id === w.tuer && x.art === 'oeffnung'))) throw new EingabeFehler('Diese Tür gibt es in Home Assistant nicht mehr.', 404);
	if (w.torkontakt !== undefined) {
		if (!k.einzelnes_tor || (w.ist && w.ist !== 'tor')) throw new EingabeFehler('Nur ein einzelnes Tor bekommt einen Torkontakt.');
		if (w.torkontakt && !kandidaten().some((x) => x.id === w.torkontakt && x.art === 'oeffnung' && /^(binary_sensor|sensor|group)\./.test(x.id))) throw new EingabeFehler('Der Kontakt fehlt in Home Assistant. Wähle einen anderen.', 404);
	}
	if (w.behang !== undefined && ((w.ist ?? k.art) !== 'rollladen' || (w.behang && !ist_behang(w.behang)))) throw new EingabeFehler('Wähle die Art des Sonnenschutzes.');
	if (w.schalter && !(k.art === 'kamera' && kandidaten().some((x) => x.id === w.schalter && x.art === 'schalter'))) throw new EingabeFehler('Diesen Schalter gibt es in Home Assistant nicht mehr.', 404);
	if ((w.pflege ?? null) !== null && !kann_pflege(k.art)) throw new EingabeFehler('Für diese Art Gerät zeigt Hus keine Pflege.');
	const [alt] = await db.select().from(geraet).where(eq(geraet.id, id));
	const angaben: GeraetAngaben = { ...alt?.angaben };
	/** Woran ein Skript kommt, an dem noch niemand etwas eingestellt hat, sobald es darauf ankommt. */
	const r = id.startsWith('script.') && typeof angaben.freigabe !== 'boolean' && (w.sichtbar || w.freigabe === false) ? await reichweite(id) : null;
	if (r && liegt_am_skript(r)) await skript_merken(id);
	const wohl = !!k.vermutet || (!!r && fragt_von_selbst(r));
	if (w.ist !== undefined && !k.antrieb) throw new EingabeFehler('Das ist kein Antrieb.');
	if (k.art === 'homepod' && w.raum !== undefined && w.raum !== k.raum) {
		delete angaben.platz;
		delete angaben.lang;
	}
	if (w.radius !== undefined) {
		if (k.art !== 'homepod' || !ist_radius(w.radius)) throw new EingabeFehler(`Der Radius für den HomePod muss zwischen ${RADIUS.min.toLocaleString('de-DE')} und ${RADIUS.max} Metern liegen.`);
		if (w.radius === RADIUS.normal) delete angaben.radius;
		else angaben.radius = w.radius;
	}
	if (w.platz !== undefined) {
		if (k.art !== 'homepod') throw new EingabeFehler('Nur ein HomePod bekommt hier einen Platz.');
		if (w.platz === null) delete angaben.platz;
		else {
			const hier = w.raum === undefined ? k.raum : w.raum;
			const zimmer = hier && blatt_mit(haus(), hier)?.zimmer.find((x) => x.raum?.id === hier);
			if (!zimmer || !ist_platz(w.platz) || !passt(zimmer, w.platz)) throw new EingabeFehler('Der Platz liegt außerhalb des Raums. Tipp im Grundriss auf eine Stelle im Raum.');
			angaben.platz = w.platz;
		}
	}
	if (w.torkontakt !== undefined) {
		if (w.torkontakt) {
			angaben.torkontakt = w.torkontakt;
			delete angaben.behang;
		} else delete angaben.torkontakt;
	}
	if (w.behang !== undefined) {
		if (ist_behang(w.behang)) {
			angaben.behang = w.behang;
			delete angaben.torkontakt;
		} else delete angaben.behang;
	}
	// „Keine Tür“ ist eine Antwort. Am Schloss gilt dann auch der Kontakt am selben Gerät nicht.
	if (w.tuer !== undefined) angaben.tuer = w.tuer || false;
	/**
	 * Sagt Home Assistant selbst dasselbe, steht davon nichts in der Datenbank. Sah es nur Hus am Namen, schon. Einen Rollladen merkt es sich nur
	 * gegen das, was es sieht: Heißt er morgen „Garagentor“, soll das noch etwas gelten.
	 */
	const von_selbst = w.ist === k.antrieb?.erkannt.ist && (k.antrieb?.erkannt.weil === 'klasse' || w.ist === 'rollladen');
	if (w.ist) {
		if (w.ist === 'fenster' && !von_selbst) angaben.form = 'fenster';
		else if (w.ist !== 'tor' || angaben.form === 'fenster') delete angaben.form;
		// Eine Tür davor hat nur ein Rollladen, und offen stehen darf nur ein Fenster.
		if (w.ist !== 'rollladen') {
			delete angaben.tuer;
			delete angaben.behang;
		}
		if (w.ist !== 'tor') delete angaben.torkontakt;
		if (w.ist !== 'fenster') delete angaben.nur_weg;
	}
	if (w.schalter !== undefined) {
		if (w.schalter) angaben.schalter = w.schalter;
		else delete angaben.schalter;
	}
	if (w.meldetage !== undefined) {
		if (k.art !== 'oeffnung' || meldetage(w.meldetage) === undefined) throw new EingabeFehler('Wähle für den Kontakt, nach wie vielen Tagen Hus warnen soll.');
		if (w.meldetage === NACH_TAGEN) delete angaben.meldetage;
		else angaben.meldetage = w.meldetage;
	}
	if (w.innen !== undefined) {
		if (w.innen) angaben.innen = true;
		else if (k.wohl_innen) angaben.innen = false;
		else delete angaben.innen;
	}
	if (w.nur_weg !== undefined) {
		if (w.nur_weg) angaben.nur_weg = true;
		else delete angaben.nur_weg;
	}
	if (w.freigabe !== undefined) {
		if (w.freigabe || wohl) angaben.freigabe = w.freigabe;
		else delete angaben.freigabe;
	}
	if (w.pflege !== undefined) {
		if (w.pflege === null) delete angaben.pflege;
		else angaben.pflege = w.pflege;
	}
	// Ein eigener Name gilt auch im Satz; der alte „lang“ passte sonst nicht mehr dazu.
	if (w.name !== undefined && w.name !== alt?.name) delete angaben.lang;
	const werte = {
		symbol: w.symbol !== undefined ? w.symbol : (alt?.symbol ?? null),
		sichtbar: w.sichtbar ?? alt?.sichtbar ?? null,
		name: w.name !== undefined ? w.name : (alt?.name ?? null),
		raum: w.raum !== undefined ? w.raum : (alt?.raum ?? null),
		// Was Hus nicht von selbst erkennt (Schalter, Skripte, Kalender), braucht seine Art. Ein Antrieb, sobald jemand gesagt hat, was er ist. Ein Kontakt ohne Klasse behält sie: Sonst fehlte er, sobald er sich einmal nicht meldet.
		art: !w.ist ? (alt?.art ?? (k.ohne_klasse && w.sichtbar ? 'oeffnung' : null)) : von_selbst ? null : w.ist === 'fenster' ? 'tor' : w.ist,
		angaben: Object.keys(angaben).length ? angaben : null
	};
	// Auch das Entfernen oder Tauschen der Tür und eine längere Frist können Abschließen oder Herunterfahren wieder erlauben.
	const bisher = alt?.angaben?.meldetage ?? NACH_TAGEN;
	const spaeter = w.meldetage !== undefined && bisher > 0 && (w.meldetage === 0 || w.meldetage > bisher);
	const andere_tuer = k.tuer && ((w.tuer !== undefined && w.tuer !== k.tuer) || (w.ist && w.ist !== k.art));
	const anderer_kontakt = angaben.torkontakt !== alt?.angaben?.torkontakt;
	if (andere_tuer || anderer_kontakt || spaeter || (r && w.freigabe === false && wohl)) await bestaetigen();
	else await wirkung_bestaetigen({ geraet: { ...(alt ?? { rang: null }), id, ...werte } }, bestaetigen);
	await db.insert(geraet).values({ id, ...werte }).onConflictDoUpdate({ target: geraet.id, set: werte });
});

type RaumAenderung = { sichtbar?: boolean; name?: string | null; gross?: boolean; temperatur?: string | null; feuchte?: string | null };
export const raum_anpassen = (id: string, w: RaumAenderung, bestaetigen: () => Promise<void>) => nacheinander(() => raum_aendern(id, w, bestaetigen));
const raum_aendern = (id: string, w: RaumAenderung, bestaetigen: () => Promise<void>) => neu_bauen(async () => {
	if (!alle_bereiche().some((b) => b.id === id)) throw new EingabeFehler('Diesen Bereich gibt es in Home Assistant nicht mehr.', 404);
	const [alt] = await db.select().from(raum).where(eq(raum.id, id));
	const fuehler = (was: 'temperatur' | 'feuchte') => {
		const neu = w[was];
		if (neu && neu !== alt?.[was] && !messstellen(id).alle.some((x) => x.id === neu && x.was === was)) throw new EingabeFehler('Diesen Sensor gibt es in Home Assistant nicht mehr.', 404);
		return neu !== undefined ? neu : (alt?.[was] ?? null);
	};
	const werte = {
		sichtbar: w.sichtbar ?? alt?.sichtbar ?? null,
		name: w.name !== undefined ? w.name : (alt?.name ?? null),
		gross: w.gross ?? alt?.gross ?? null,
		temperatur: fuehler('temperatur'),
		feuchte: fuehler('feuchte')
	};
	await wirkung_bestaetigen({ raum: { ...(alt ?? { etage: null, rang: null }), id, ...werte } }, bestaetigen);
	await db.insert(raum).values({ id, ...werte }).onConflictDoUpdate({ target: raum.id, set: werte });
});

/** Leer: Hus sucht wieder selbst. */
export const wetter_waehlen = (id: string | null) =>
	nacheinander(async () => {
		if (id && !wetter_zur_wahl().alle.some((x) => x.id === id)) throw new EingabeFehler('Dieses Wetter gibt es in Home Assistant nicht mehr.', 404);
		await einstellung_setzen('wetter', id);
		await neu_bauen();
		await wetter_holen();
	});

/** Darf Hus das schalten oder nur zeigen? Bestätigt hat es die Person vorher. */
export const gruppe_erlauben = (g: Gruppe, an: boolean) =>
	nacheinander(async () => {
		const nur_zeigen = haus().nur_zeigen.filter((x) => x !== g);
		if (!an) nur_zeigen.push(g);
		await einstellung_setzen('nur_zeigen', nur_zeigen.length ? JSON.stringify(nur_zeigen) : null);
		await neu_bauen();
	});

/**
 * Welche Apps in der Fernbedienung stehen, für alle Fernseher zusammen. Ist keine dabei, stehen dort wieder alle. Was gerade auf
 * keinem ist, gilt auch: Vielleicht meldet sich einer nur nicht. Eine Seite kennt vielleicht erst den Namen einer App, wo Hus schon ihre
 * Kennung weiß: verglichen und gemerkt wird sie damit.
 *
 * `vorher`: der Stand, von dem die Seite weiß, und was sie danach geschickt hat, ohne dass eine Antwort kam (lib/appentwurf.svelte.ts). War
 * inzwischen jemand anders da, nimmt Hus es nicht: Das soll nicht still verschwinden. Die Antwort nennt immer, was jetzt gilt.
 */
export const apps_waehlen = (roh: unknown, vorher: unknown) =>
	nacheinander(async () => {
		const lesen = (x: unknown) => {
			const w = appwahl_lesbar(x);
			return w && apps_aufloesen(w);
		};
		const w = lesen(roh);
		const { stand, auch } = (vorher ?? {}) as { stand?: unknown; auch?: unknown };
		if (!w || typeof stand !== 'number' || !Array.isArray(auch)) throw new EingabeFehler('Das versteht Hus nicht.');
		const jetzt = zum_aendern(haus().apps);
		const steht_da = (x: Appwahl | undefined) => !!x && gleich(x, jetzt);
		const seither = haus().apps.stand - stand;
		const von_dort = seither > 0 && seither <= auch.length && auch.some((x) => steht_da(lesen(x)));
		const genommen = seither === 0 || von_dort || steht_da(w);
		if (genommen && !steht_da(w)) {
			await einstellung_setzen('apps', w.gross.length + w.klein.length ? JSON.stringify(w) : null);
			await apps_neu_lesen();
		}
		return { genommen, wahl: haus().apps.wahl, stand: haus().apps.stand };
	});

type Aenderung = Record<string, unknown>;
/** Welche offene Seite etwas schickt, und ihre wievielte Änderung es ist. */
type Absender = { von: string; nr: number };
/** Je offener Seite, zu jedem Feld jeder Lampe: die Nummer der jüngsten Änderung. Verlässt jemand die Seite, geht die letzte neben der vorletzten hinaus und kann sie überholen. */
const juengste = new Map<string, Map<string, number>>();
/** Was von einer Änderung noch gilt: Hat eine jüngere von derselben Seite dasselbe Feld gestellt, gilt die. */
function ohne_ueberholtes(w: Aenderung, { von, nr }: Absender): Aenderung {
	const j = juengste.get(von);
	if (!j) return w;
	return Object.fromEntries(
		Object.entries(w).flatMap(([id, x]) => {
			const felder = Object.entries(x ?? OHNE_ALLES);
			const rest = felder.filter(([feld]) => !(nr < (j.get(`${id} ${feld}`) ?? 0)));
			return rest.length === felder.length ? [[id, x]] : rest.length ? [[id, Object.fromEntries(rest)]] : [];
		})
	);
}
function merken(w: Aenderung, { von, nr }: Absender) {
	if (!von || !Number.isSafeInteger(nr)) return;
	const j = juengste.get(von) ?? new Map<string, number>();
	for (const [id, x] of Object.entries(w)) for (const feld of Object.keys(x ?? OHNE_ALLES)) j.set(`${id} ${feld}`, Math.max(nr, j.get(`${id} ${feld}`) ?? 0));
	juengste.delete(von);
	juengste.set(von, j);
	if (juengste.size > 100) juengste.delete(juengste.keys().next().value!);
}

/**
 * Leuchten versetzen, heller oder dunkler machen, aus dem Grundriss nehmen (`null`). Mehrere auf
 * einmal: die Leuchtmittel einer Gruppe gehören zusammen. Was nicht genannt ist, bleibt, `null` nimmt
 * ein Feld weg. So gilt beides, wenn einer verschiebt und der andere am Handy die Helligkeit stellt.
 * Gibt zurück, welcher Stand danach gilt.
 */
export const leuchten_anpassen = (aenderung: Aenderung, absender: Absender) =>
	nacheinander(async () => {
		const { lampen, eigen } = lampen_zum_setzen();
		const bekannt = new Set(alle_teile(lampen).map((x) => x.id));
		const neu = new Map(Object.entries(eigen));
		for (const [id, w] of Object.entries(ohne_ueberholtes(aenderung, absender))) {
			if (w === null) {
				neu.delete(id);
				continue;
			}
			if (!bekannt.has(id)) throw new EingabeFehler('Diese Lampe gibt es in Home Assistant nicht mehr.', 404);
			const ganz = typeof w === 'object' && !Array.isArray(w) ? mit_neuem(neu.get(id), w as LeuchteNeu) : (w as LeuchteEigen);
			const fehler = leuchte_fehler(id, ganz);
			if (fehler) throw new EingabeFehler(fehler);
			if (Object.keys(ganz).length) neu.set(id, ganz);
			else neu.delete(id);
		}
		await einstellung_setzen('leuchten', neu.size ? JSON.stringify(Object.fromEntries(neu)) : null);
		merken(aenderung, absender);
		await leuchten_neu_bauen();
		return haus().leuchten_stand;
	});

/** Je offener Seite und Regner die Nummer der jüngsten Änderung. Beim Verlassen geht noch einmal alles Offene zusammen hinaus: Was davor losging und danach ankommt, gilt nicht mehr. */
const regner_nr = new Map<string, number>();
/** Einen Regner setzen oder ändern, `null`: wegnehmen. Genannt ist nur, was sich ändert. Gibt zurück, welcher Stand danach gilt. */
export const regner_setzen = (id: string, w: unknown, { von, nr }: Absender) =>
	nacheinander(async () => {
		const da = haus().regner;
		const seite = von && Number.isSafeInteger(nr) ? `${von} ${id}` : null;
		if (seite && nr < (regner_nr.get(seite) ?? 0)) return haus().regner_stand;
		if (w !== null) {
			if (typeof w !== 'object' || Array.isArray(w)) throw new EingabeFehler('Das versteht Hus nicht.');
			const alt = da.find((r) => r.id === id);
			// Nur beim Setzen steht das Modell dabei.
			if (!alt && !('modell' in (w as object))) throw new EingabeFehler('Diesen Regner hat inzwischen jemand entfernt.', 404);
			const fehler = regner_fehler({ ...mit_regner_neu(alt, w as Record<string, unknown>), id });
			if (fehler) throw new EingabeFehler(fehler);
			if (!alt && da.length >= HOECHSTENS) throw new EingabeFehler(`Mehr als ${HOECHSTENS} Regner gehen nicht.`);
		}
		const neu = geaendert(da, id, w as RegnerNeu);
		await einstellung_setzen('regner', neu.length ? JSON.stringify(neu) : null);
		if (seite) {
			regner_nr.delete(seite);
			regner_nr.set(seite, nr);
			if (regner_nr.size > 500) regner_nr.delete(regner_nr.keys().next().value!);
		}
		await regner_neu_lesen();
		return haus().regner_stand;
	});

/** Alles, was sich zeigen lässt, nach Bereich. `mit_pflege`: auch, welches Gerät in Pleje dasselbe ist. */
export async function auswahl(mit_pflege: boolean) {
	const [g, r] = await Promise.all([db.select().from(geraet), db.select().from(raum)]);
	const eigene = new Map(g.map((x) => [x.id, x]));
	const raeume = new Map(r.map((x) => [x.id, x]));
	const l = kandidaten();
	// Auch bei alten Zuordnungen nur eine Wahl je Griff. Die gespeicherte Kennung bleibt beim Bearbeiten anderer Felder erhalten.
	const griffe = new Map(l.flatMap((k) => k.griff ? [[k.id, k.griff] as const] : []));
	const tuer = (k: (typeof l)[number]) => k.tuer ? griffe.get(k.tuer) ?? k.tuer : k.tuer;
	const an_etwas = new Set(l.flatMap((k) => tuer(k) || []));
	// Von den Kontakten ohne Klasse nur, was nach Tür oder Fenster klingt, zu sehen oder schon eingetragen ist: Mancher Haushalt hat davon Hunderte.
	const kontakte = l.filter((k) => k.art === 'oeffnung' && !k.griff && (an_etwas.has(k.id) || k.sichtbar || (k.ohne_klasse !== true && k.verborgen !== 'fremd')));
	const gleich = Map.groupBy(kontakte, (k) => k.ha_name);
	const hier = Map.groupBy(kontakte, (k) => `${k.raum}:${k.name}`);
	const tueren = kontakte.map((k) => {
		const name = gleich.get(k.ha_name)!.length > 1 ? `${k.ha_name} (${k.id})` : k.ha_name;
		return { id: k.id, name, kurz: hier.get(`${k.raum}:${k.name}`)!.length > 1 ? name : k.name, raum: k.raum };
	});
	// Hunderte Schalter zur Auswahl halfen niemandem: die, die Hus zeigt, und der, der schon eingetragen ist.
	const gewaehlt = new Set(g.flatMap((x) => x.angaben?.schalter ?? []));
	const mit_pleje = mit_pflege && gibt_integration('pleje');
	const schalter = l.filter((k) => k.art === 'schalter' && (k.sichtbar || gewaehlt.has(k.id))).map((k) => ({ id: k.id, name: k.name }));
	return {
		tueren,
		schalter,
		ohne_art: geraete_ohne_art(),
		/** `ausgeblendet`: So will es jemand. Fehlt der Raum sonst, gibt es darin nichts zu zeigen. */
		bereiche: alle_bereiche().map((b) => ({ ...b, ausgeblendet: raeume.get(b.id)?.sichtbar === false, gross: raeume.get(b.id)?.gross ?? false })),
		geraete: l.map((k) => ({
			...k,
			tuer: k.art === 'rollladen' ? tuer(k) ?? null : k.art === 'schloss' || k.einzelnes_tor ? tuer(k) || null : undefined,
			...(k.art === 'rollladen' && eigene.get(k.id)?.angaben?.behang ? { eigener_behang: eigene.get(k.id)!.angaben!.behang } : {}),
			...(k.art === 'rollladen' && dreht_nur(k.id) ? { nur_lamellen: true as const } : {}),
			schalter: k.art === 'kamera' ? (eigene.get(k.id)?.angaben?.schalter ?? null) : undefined,
			...(k.art === 'oeffnung' ? { meldetage: eigene.get(k.id)?.angaben?.meldetage ?? NACH_TAGEN } : {}),
			innen: k.art === 'oeffnung' ? !!eigene.get(k.id)?.angaben?.innen : undefined,
			nur_weg: k.art === 'oeffnung' || k.art === 'person' || k.antrieb ? !!eigene.get(k.id)?.angaben?.nur_weg : undefined,
			freigabe: k.art === 'schalter' || k.art === 'szene' ? !!k.freigabe : undefined,
			/** Ein Skript, an dem niemand etwas eingestellt hat: Ob es fragt, hängt daran, woran es kommt. Das holt erst das Blatt. */
			...(k.id.startsWith('script.') && !k.freigabe && typeof eigene.get(k.id)?.angaben?.freigabe !== 'boolean' ? { nachsehen: true as const } : {}),
			/** Welches Gerät in Pleje dasselbe ist. Welche es dort gibt, holt erst das Blatt (routes/einstellungen/pflege). */
			pflege: mit_pleje && kann_pflege(k.art) ? eigene.get(k.id)?.angaben?.pflege || null : undefined
		}))
	};
}
