/**
 * Was Hus zu einer Entity gespeichert hat, hängt an ihrer Kennung (`cover.garagentor`). Wird sie in Home Assistant umbenannt, wäre
 * sie für Hus eine andere: Aus dem Tor würde wieder ein Rollladen, „Nur mit Face ID“ gälte nicht mehr, im Grundriss fehlte sie. Im
 * Register hat sie aber auch eine Nummer, und die bleibt. Hus merkt sie sich (Tabelle `kennung`) und zieht beim nächsten Einlesen
 * alles um, auch wenn es beim Umbenennen nicht lief.
 *
 * Manchmal gibt es die alte Nummer nicht mehr: Eine Integration hat ihre Entities neu angelegt, oder jemand hat das Gerät getauscht.
 * Dann weiß niemand, was wozu gehört, und im Zweifel gilt das Vorsichtige, bis jemand etwas anderes einstellt: Wo eben noch etwas nur mit
 * Face ID ging, gilt das auch für das, was neu an seine Stelle tritt, und eine Tür zählt wieder für „Alles zu“, auch wenn die davor
 * ausgeblendet war.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { db } from './db';
import { ablauf, einstellung, fertigMeldung, geraet, kennung, raum, type GeraetAbweichung } from './db/schema';
import { ENTITY, gibt_einlass, mitglieder, type HaZustand, type Register } from './ha/modell';
import { grund } from './log';

type Merk = typeof kennung.$inferSelect;
type Entity = Register['entities'][number];
type Zustaende = ReadonlyMap<string, HaZustand>;
/** Alte Kennung → neue. */
export type Umzug = ReadonlyMap<string, string>;
type Wie = (id: string) => string;

/* ------------------------------------------------------------------ */
/* Rechnen                                                              */
/* ------------------------------------------------------------------ */

const ist_entity = (w: unknown): w is string => typeof w === 'string' && ENTITY.test(w);

/** Wer umzieht, bekommt den Platz. Was dort noch steht, gehörte etwas, das es nicht mehr gibt. */
function platz_machen<T>(l: T[], alt: (z: T) => string, neu: (z: T) => string): T[] {
	const kommt = new Set(l.filter((z) => neu(z) !== alt(z)).map(neu));
	return l.filter((z) => neu(z) !== alt(z) || !kommt.has(alt(z)));
}

/** Jede Entity in einem Stück JSON unter ihrem neuen Namen, als Wert und als Schlüssel, egal in welchem Feld. In einer Liste steht danach jede einmal. */
export function umgezogen<T>(w: T, wie: Wie): T {
	const heisst = (x: string) => (ist_entity(x) ? wie(x) : x);
	if (typeof w === 'string') return heisst(w) as T;
	if (Array.isArray(w)) {
		const l = w.map((x) => umgezogen(x, wie));
		return l.filter((x, i) => !ist_entity(x) || l.indexOf(x) === i) as T;
	}
	if (!w || typeof w !== 'object') return w;
	return Object.fromEntries(platz_machen(Object.entries(w), ([k]) => k, ([k]) => heisst(k)).map(([k, x]) => [heisst(k), umgezogen(x, wie)])) as T;
}

/** Eine Einstellung ist meist JSON, das gewählte Wetter eine bloße Kennung. */
function wert_umgezogen(wert: string, wie: Wie): string {
	try {
		const w: unknown = JSON.parse(wert);
		const [alt, neu] = [w, umgezogen(w, wie)].map((x) => JSON.stringify(x));
		return alt === neu ? wert : neu;
	} catch {
		return ist_entity(wert) ? wie(wert) : wert;
	}
}

const ohne_leere = (angaben: GeraetAbweichung['angaben']) => (angaben && Object.keys(angaben).length ? angaben : null);
/** Zwei Zeilen für dieselbe Entity: Es gilt, was umzieht, denn das gehört schon länger zu ihr. Von der anderen, deren Entity es nicht mehr gibt, bleibt nur, was schützt. */
function vereint(zieht: GeraetAbweichung, da: GeraetAbweichung | undefined): GeraetAbweichung {
	if (!da) return zieht;
	const { tuer, freigabe } = da.angaben ?? {};
	return { ...zieht, art: da.art === 'tor' ? 'tor' : zieht.art, angaben: ohne_leere({ ...(tuer ? { tuer } : {}), ...zieht.angaben, ...(freigabe ? { freigabe } : {}) }) };
}
function geraete_umgezogen(l: GeraetAbweichung[], wie: Wie): GeraetAbweichung[] {
	const r = new Map(l.filter((z) => wie(z.id) === z.id).map((z) => [z.id, umgezogen(z, wie)]));
	for (const z of l) if (wie(z.id) !== z.id) r.set(wie(z.id), vereint(umgezogen(z, wie), r.get(wie(z.id))));
	return [...r.values()];
}

/** Was etwas öffnen kann, ohne dass Home Assistant es sagt. Schlösser und Alarmanlagen verrät schon ihre Kennung. */
const sorte = (id: string) => (/^(cover|group)\./.test(id) ? 'antrieb' : /^(switch|input_boolean)\./.test(id) ? 'schalter' : null);
/** Eine Tür, ein Fenster, ein Schloss oder Tor: zählt für „Alles zu“. */
const zaehlt = (k: Merk | undefined) => !!k && (/^(binary_sensor|sensor|lock)\./.test(k.id) || (sorte(k.id) === 'antrieb' && k.geschuetzt));
/** Dass so etwas ausgeblendet, eine Innentür oder in einem Raum war, den Hus nicht zeigt, hat jemand über das davor gesagt. Was jetzt so heißt, zählt wieder mit. */
function wieder_dabei(z: GeraetAbweichung, verborgen: ReadonlySet<string>): GeraetAbweichung {
	const { innen: _, ...angaben } = z.angaben ?? {};
	return { ...z, sichtbar: z.sichtbar || null, raum: z.raum && verborgen.has(z.raum) ? null : z.raum, angaben: ohne_leere(angaben) };
}

/** Liefert eine Integration sie nicht mehr, steht sie im Register oft noch, und Home Assistant merkt an ihr an, dass es sie nur wiederhergestellt hat. */
const lebt = (e: Entity, zustaende: Zustaende) => !e.disabled_by && zustaende.has(e.entity_id) && zustaende.get(e.entity_id)!.attributes.restored !== true;
/** Ein ganzes Funknetz fällt mit seinen Gruppen aus, und dann nennen die ihre Antriebe nicht mehr. Das sagt nichts. */
const meldet = (e: Entity, zustaende: Zustaende) => lebt(e, zustaende) && zustaende.get(e.entity_id)!.state !== 'unavailable';
const klasse_von = (id: string, zustaende: Zustaende) => zustaende.get(id)?.attributes.device_class;
/** So nennt Home Assistant ein Tor. */
const TOR = new Set<unknown>(['garage', 'gate', 'door']);
/** Woran es das bei einem einzelnen Antrieb sagt. Was in Hus eingetragen oder nur vermutet ist, zählt hier nicht: Ändert das jemand, soll es auch gelten. */
function wegen(id: string, zustaende: Zustaende): Merk['wegen'] {
	if (sorte(id) !== 'antrieb' || mitglieder(zustaende.get(id)).length) return null;
	const ist_tor = (x: string) => TOR.has(klasse_von(x, zustaende));
	return ist_tor(id) ? 'klasse' : gibt_einlass(id, zustaende, ist_tor) ? 'gruppe' : null;
}

/** `von`: wer dort eben noch geschützt war. Er selbst, wenn das nur niemand mehr sagt. */
type Erbe = { id: string; von: string };
/**
 * Was eben noch nur mit Face ID ging und es jetzt von selbst nicht mehr täte, und was neu an so eine Stelle tritt: unter demselben
 * Namen, oder am selben Gerät aus derselben Integration. `g`: was zu den Geräten gespeichert ist, schon unter den neuen Namen.
 */
function erben(g: GeraetAbweichung[], bekannt: Merk[], entities: Entity[], zustaende: Zustaende): Erbe[] {
	const zeile = new Map(g.map((z) => [z.id, z]));
	/** Weil Home Assistant es sagt oder weil es hier so eingetragen ist, beides auch über Gruppen. */
	const geschuetzt = (id: string) => gibt_einlass(id, zustaende) || gibt_einlass(id, zustaende, (x) => zeile.get(x)?.art === 'tor' || !!zeile.get(x)?.angaben?.freigabe);
	/** Hat hier jemand gesagt, was es ist, bleibt es dabei. */
	const gesagt = (id: string) => (sorte(id) === 'antrieb' ? !!zeile.get(id)?.art : typeof zeile.get(id)?.angaben?.freigabe === 'boolean');
	const davor = new Map(bekannt.map((k) => [k.nummer, k]));
	const da = entities.filter((e) => lebt(e, zustaende));
	const nummern = new Set(da.map((e) => e.id));
	const fehlt = bekannt.filter((k) => k.geschuetzt && !nummern.has(k.nummer));
	return da.flatMap((e) => {
		const [id, k, klasse] = [e.entity_id, davor.get(e.id ?? ''), klasse_von(e.entity_id, zustaende)];
		if (!sorte(id) || gesagt(id)) return [];
		// Fehlt nur die Klasse oder die Gruppe, hat niemand gesagt, dass es kein Tor mehr ist. Nennt Home Assistant eine andere Klasse, schon.
		const sagt_nur_nichts = !!k?.wegen && meldet(e, zustaende) && !(k.wegen === 'klasse' && klasse);
		// Umbenannt, und nur der alte Name sagte es.
		const hiess_so = !!k?.geschuetzt && k.id !== id && (!klasse || geschuetzt(k.id));
		const von = sagt_nur_nichts || hiess_so ? k!.id : fehlt.find((x) => sorte(x.id) === sorte(id) && (x.id === id || (!k && !!x.geraet && x.geraet === e.device_id && x.integration === (e.platform ?? null))))?.id;
		return von && !geschuetzt(id) ? [{ id, von }] : [];
	});
}
const NICHTS = { sichtbar: null, name: null, symbol: null, raum: null, art: null, rang: null, angaben: null };
/** Ein Antrieb ist dann ein Tor, ein Schalter geht nur mit Face ID. */
function geerbt(l: GeraetAbweichung[], wer: Erbe[]): GeraetAbweichung[] {
	const r = new Map(l.map((z) => [z.id, z]));
	for (const { id } of wer) {
		const z = r.get(id) ?? { id, ...NICHTS };
		r.set(id, sorte(id) === 'antrieb' ? { ...z, art: 'tor' } : { ...z, angaben: { ...z.angaben, freigabe: true } });
	}
	return [...r.values()];
}

/** Geschrieben wird nur, was sich ändert. */
function unterschied<T>(vorher: T[], nachher: T[]): { weg: T[]; dazu: T[] } {
	const [alt, neu] = [vorher, nachher].map((l) => new Set(l.map((z) => JSON.stringify(z))));
	return { weg: vorher.filter((z) => !neu.has(JSON.stringify(z))), dazu: nachher.filter((z) => !alt.has(JSON.stringify(z))) };
}

/** Dasselbe für etwas, das nur im Speicher steht, Kennung → irgendetwas. */
export function verlegen(m: Map<string, unknown>, umzug: Umzug) {
	const l = [...umzug].flatMap(([alt, neu]) => (m.has(alt) ? [[neu, m.get(alt)] as const] : []));
	for (const alt of umzug.keys()) m.delete(alt);
	for (const [neu, w] of l) m.set(neu, w);
}

/* ------------------------------------------------------------------ */
/* Speichern                                                            */
/* ------------------------------------------------------------------ */

/** Jede Tabelle, in der eine Entity steht. Nur das Protokoll nicht: Dort steht, was damals war. Zurück kommen die Geräte von davor. */
const umziehen = (umzug: Umzug, besetzt: string[], zeilen: (l: GeraetAbweichung[]) => GeraetAbweichung[]) =>
	db.transaction(async (tx) => {
		const wie: Wie = (id) => umzug.get(id) ?? id;
		const alle_geraete = await tx.select().from(geraet);
		const g = unterschied(alle_geraete, zeilen(alle_geraete));
		if (g.weg.length) await tx.delete(geraet).where(inArray(geraet.id, g.weg.map((z) => z.id)));
		if (g.dazu.length) await tx.insert(geraet).values(g.dazu);

		if (besetzt.length) await tx.delete(kennung).where(inArray(kennung.id, besetzt));
		const [raeume, ablaeufe, einstellungen, meldungen, gemerkt] = [await tx.select().from(raum), await tx.select().from(ablauf), await tx.select().from(einstellung), await tx.select().from(fertigMeldung), await tx.select().from(kennung)];
		for (const z of unterschied(raeume, umgezogen(raeume, wie)).dazu) await tx.update(raum).set(z).where(eq(raum.id, z.id));
		for (const z of unterschied(ablaeufe, umgezogen(ablaeufe, wie)).dazu) await tx.update(ablauf).set(z).where(eq(ablauf.id, z.id));
		for (const z of unterschied(einstellungen, einstellungen.map((z) => ({ ...z, wert: wert_umgezogen(z.wert, wie) }))).dazu) await tx.update(einstellung).set(z).where(eq(einstellung.schluessel, z.schluessel));

		const m = unterschied(meldungen, platz_machen(meldungen, (z) => `${z.benutzerId} ${z.geraetId}`, (z) => `${z.benutzerId} ${wie(z.geraetId)}`).map((z) => ({ ...z, geraetId: wie(z.geraetId) })));
		for (const z of m.weg) await tx.delete(fertigMeldung).where(and(eq(fertigMeldung.benutzerId, z.benutzerId), eq(fertigMeldung.geraetId, z.geraetId)));
		if (m.dazu.length) await tx.insert(fertigMeldung).values(m.dazu);

		const k = unterschied(gemerkt, platz_machen(gemerkt, (z) => z.id, (z) => wie(z.id)).map((z) => ({ ...z, id: wie(z.id) })));
		if (k.weg.length) await tx.delete(kennung).where(inArray(kennung.id, k.weg.map((z) => z.id)));
		if (k.dazu.length) await tx.insert(kennung).values(k.dazu);
		return alle_geraete;
	});

/** Ließ sich der letzte Umzug nicht speichern, steht alles noch unter den alten Namen. Merkte sich Hus dann schon die neuen, zöge nie mehr etwas um. */
let gespeichert = true;

/**
 * Am Anfang jedes Umbaus, vor allem anderen, was das Gespeicherte liest. `gespeichert`: `false`, wenn die Datenbank nichts nahm, etwa
 * auf einer vollen Platte. Dann macht `zeilen` für diesen einen Umbau trotzdem daraus, was gelten soll: Ein Tor bleibt ein Tor.
 */
export async function nachziehen(r: Register, zustaende: Zustaende): Promise<{ umzug: Umzug; gespeichert: boolean; zeilen: (l: GeraetAbweichung[]) => GeraetAbweichung[] }> {
	gespeichert = false;
	const [bekannt, jetzt, verborgen] = await Promise.all([db.select().from(kennung), db.select().from(geraet), db.select({ id: raum.id }).from(raum).where(eq(raum.sichtbar, false)).then((l) => new Set(l.map((x) => x.id)))]);
	const heisst = new Map(r.entities.map((e) => [e.id, e.entity_id]));
	const umzug: Umzug = new Map(bekannt.flatMap((k) => (heisst.has(k.nummer) && heisst.get(k.nummer) !== k.id ? [[k.id, heisst.get(k.nummer)!]] : [])));
	/** Kennungen, unter denen es jetzt etwas anderes gibt: Das davor ist aus dem Register verschwunden. */
	const besetzt = new Map(bekannt.filter((k) => !heisst.has(k.nummer) && zustaende.has(k.id)).map((k) => [k.id, k]));
	const entities = [...r.entities, ...[...besetzt.keys()].filter((id) => !r.entities.some((e) => e.entity_id === id)).map((entity_id) => ({ entity_id }))];

	const dabei = (z: GeraetAbweichung) => (zaehlt(besetzt.get(z.id)) ? wieder_dabei(z, verborgen) : z);
	const nachher = (g: GeraetAbweichung[]) => geraete_umgezogen(g.map(dabei), (id) => umzug.get(id) ?? id);
	const wer_erbt = (g: GeraetAbweichung[]) => erben(nachher(g), bekannt, entities, zustaende);
	const zeilen = (g: GeraetAbweichung[]) => geerbt(nachher(g), wer_erbt(g));
	let vorher = jetzt;
	if (umzug.size || besetzt.size || wer_erbt(jetzt).length) {
		try {
			vorher = await umziehen(umzug, [...besetzt.keys()], zeilen);
		} catch (e) {
			console.error('Hus: Etwas heißt in Home Assistant jetzt anders oder ist neu, und das ließ sich nicht speichern:', grund(e));
			return { umzug: new Map(), gespeichert, zeilen };
		}
	}
	gespeichert = true;
	if (umzug.size) console.log(`Hus: In Home Assistant umbenannt, hier mit umgezogen: ${[...umzug].slice(0, 20).map(([alt, neu]) => `${alt} → ${neu}`).join(', ')}${umzug.size > 20 ? ` und ${umzug.size - 20} weitere` : ''}.`);
	for (const { id, von } of wer_erbt(vorher)) console.warn(id === von ? `Hus: Dass ${id} ein Tor ist, sagt in Home Assistant nichts mehr. Hier bleibt es eins, bis jemand etwas anderes einstellt.` : `Hus: ${id} ist an die Stelle von ${von} getreten, und das ging nur mit Passkey. Das gilt weiter.`);
	for (const z of vorher) if (JSON.stringify(dabei(z)) !== JSON.stringify(z)) console.warn(`Hus: ${z.id} ist in Home Assistant jetzt etwas anderes als vorher. Dass es hier nicht mitzählte, gilt dafür nicht mehr.`);
	return { umzug, gespeichert, zeilen: (g) => g };
}

/**
 * Am Ende: die Nummern von allem, was Hus jetzt irgendwo nennt, und von jedem Antrieb. Neben einem geschützten Schalter auch die
 * anderen am selben Gerät. Einen Antrieb, den es kennt, vergisst Hus nie: Käme er nach einem Neustart von Home Assistant vor dem Tor
 * daneben zurück, sähe er sonst aus wie neu.
 */
export async function kennungen_merken(r: Register, zustaende: Zustaende, einlass: (id: string) => boolean): Promise<void> {
	if (!gespeichert) return;
	try {
		const [bekannt, geraete, raeume, ablaeufe, einstellungen, meldungen] = await Promise.all([db.select().from(kennung), db.select().from(geraet), db.select().from(raum), db.select().from(ablauf), db.select().from(einstellung), db.selectDistinct({ id: fertigMeldung.geraetId }).from(fertigMeldung)]);
		const genannt = new Set<string>();
		const nennen: Wie = (id) => (genannt.add(id), id);
		umgezogen([geraete, raeume, ablaeufe, meldungen], nennen);
		for (const z of einstellungen) wert_umgezogen(z.wert, nennen);

		const nach_nummer = new Map(bekannt.map((k) => [k.nummer, k]));
		const nummern = new Set(r.entities.map((e) => e.id));
		// Auch neben einem, das es nicht mehr gibt: Beim nächsten Einlesen sähen sie sonst aus wie neu, und damit wie sein Nachfolger.
		const neben_geschuetztem = new Set([...r.entities.filter((e) => sorte(e.entity_id) === 'schalter' && einlass(e.entity_id)).map((e) => e.device_id), ...bekannt.filter((k) => sorte(k.id) === 'schalter' && k.geschuetzt).map((k) => k.geraet)]);
		// Was es gerade nicht gibt, kommt vielleicht unter einem anderen Namen wieder, oder etwas Neues tritt an seine Stelle.
		const soll = new Map(bekannt.filter((k) => !nummern.has(k.nummer) && (k.geschuetzt || sorte(k.id) === 'antrieb' || genannt.has(k.id))).map((k) => [k.id, k]));
		for (const e of r.entities) {
			if (!e.id) continue;
			const [da, davor] = [lebt(e, zustaende), nach_nummer.get(e.id)];
			const dazu = (da || davor) && (sorte(e.entity_id) === 'antrieb' || (sorte(e.entity_id) === 'schalter' && !!e.device_id && neben_geschuetztem.has(e.device_id)));
			if (!genannt.has(e.entity_id) && !dazu && !davor?.geschuetzt) continue;
			const jetzt = einlass(e.entity_id);
			const weil = (jetzt ? wegen(e.entity_id, zustaende) : null) ?? (meldet(e, zustaende) ? null : (davor?.wegen ?? null));
			soll.set(e.entity_id, { id: e.entity_id, nummer: e.id, geraet: e.device_id ?? null, integration: e.platform ?? null, geschuetzt: jetzt || !!weil || (!da && !!davor?.geschuetzt), wegen: weil });
		}
		const { weg, dazu } = unterschied(bekannt, [...soll.values()]);
		if (!weg.length && !dazu.length) return;
		await db.transaction(async (tx) => {
			if (weg.length) await tx.delete(kennung).where(inArray(kennung.id, weg.map((k) => k.id)));
			for (let i = 0; i < dazu.length; i += 1000) await tx.insert(kennung).values(dazu.slice(i, i + 1000));
		});
	} catch (e) {
		console.warn('Hus: Die Nummern aus Home Assistant ließen sich nicht merken:', grund(e));
	}
}
