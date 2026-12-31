/**
 * Was in einer Einrichtungsdatei stehen darf (docs/einrichtung.md), und was daraus mit dem wird, was schon da ist. Ohne Datenbank und
 * ohne Home Assistant: Der Server (einrichtung.ts) und die Kommandozeile (werkzeuge/einrichtung.ts) prüfen damit dasselbe. Was von
 * außen kommt, wird hier ganz geprüft: Ein falscher Typ in der Datenbank ließe sonst das ganze Haus verschwinden. Rein und getestet.
 *
 * Eine Datei ergänzt, was da ist. Für sich steht an Räumen und Geräten jedes Feld, im Grundriss je Etage jeder Schlüssel, jede
 * Leuchte und das Licht jedes Raums. Alles andere gilt im Ganzen, und `null` nimmt weg, egal, wie tief es steht.
 */
import type { Pruefung } from '#lib/ablauf';
import { appwahl_lesbar } from '#lib/apps';
import { ist_behang } from '#lib/behang';
import type { Oben } from '#lib/haus';
import { meldetage } from '#lib/kontakt';
import { ist_platz, ist_radius } from '#lib/musik';
import { regner_liste_fehler } from '#lib/regner';
import { GRENZEN } from '#lib/leuchten';
import { SYMBOLE } from '#lib/symbole';
import { FREI, SPALTEN, woerter } from '#lib/vorschlag';
import { auto_lesbar } from './auto';
import { EingabeFehler } from './eingabefehler';
import { nahe } from './fremdes';
import { grundriss_fehler, raeume_auf, taugt_als_kennung } from './grundriss_pruefen';
import { ENTITY, kann_freigabe } from './ha/modell';
import { klingel_lesbar } from './klingel';
import { leuchten_fehler, leuchten_lesbar } from './leuchten';
import { muell_lesbar } from './muell';
import { unterwegs_lesbar } from './unterwegsplan';
import { lichtplan_lesbar, lichtplan_lesen } from './raumlicht';

export type Felder = Record<string, unknown>;
/** Alles, was in der Datei stehen kann, je Kennung und ohne Leeres. */
export type Stand = { raeume: Map<string, Felder>; geraete: Map<string, Felder>; ablaeufe: Map<string, Felder>; einstellungen: Map<string, unknown> };
/** Eine gelesene Datei. `null`: Das soll weg. */
export type Datei = { raeume: Map<string, Felder | null>; geraete: Map<string, Felder | null>; ablaeufe: Map<string, Felder>; einstellungen: Map<string, unknown> };

const KENNUNG = /^[a-z0-9][a-z0-9_-]{0,60}$/;

/* ------------------------------------------------------------------ */
/* Einzelne Felder                                                      */
/* ------------------------------------------------------------------ */

const ist_objekt = (w: unknown): w is Felder => !!w && typeof w === 'object' && !Array.isArray(w);
const objekt = (w: unknown, wo: string): Felder => {
	if (ist_objekt(w)) return w;
	throw new EingabeFehler(`${wo}: Hier gehört ein Objekt hin.`);
};
const ohne_null = (o: Felder): Felder => Object.fromEntries(Object.entries(o).filter(([, w]) => w != null));

/** Bei manchem hilft es zu wissen, was stattdessen ginge. */
function stattdessen(feld: string, w: unknown): string {
	if (feld === 'art') return ` Es gibt ${ARTEN.join(', ')}.`;
	if (feld !== 'symbol') return '';
	const gemeint = typeof w === 'string' ? nahe(w, Object.keys(SYMBOLE)) : undefined;
	return `${gemeint ? ` Vielleicht „${gemeint}“?` : ''} Alle Symbole mit Namen zeigt die Anleitung.`;
}

/** Liest die genannten Felder. `null` bleibt stehen. Unbekannte sind ein Fehler: Ein Tippfehler fiele sonst nie auf. */
function felder<T extends Record<string, (w: unknown, wo: string) => unknown>>(roh: Felder, wo: string, was: T): { [K in keyof T]?: Exclude<ReturnType<T[K]>, undefined> | null } {
	const fremd = Object.keys(roh).filter((k) => !Object.hasOwn(was, k));
	if (fremd.length) throw new EingabeFehler(`${wo}: ${fremd.join(', ')} kennt Hus nicht.`);
	const r: Felder = {};
	for (const [k, w] of Object.entries(roh)) {
		const v = w == null ? null : was[k](w, `${wo}, ${k}`);
		if (v === undefined) throw new EingabeFehler(`${wo}: „${k}“ passt so nicht.${stattdessen(k, w)}`);
		r[k] = v;
	}
	return r as never;
}
const ja_nein = (w: unknown) => (typeof w === 'boolean' ? w : undefined);
/** Ohne Nullzeichen und halbe Zeichen: Die nimmt Postgres nicht. */
const text = (max: number) => (w: unknown) => (typeof w === 'string' && w.trim() && w.trim().length <= max && w.isWellFormed() && !w.includes('\0') ? w.trim() : undefined);
const muster = (m: RegExp) => (w: unknown) => (typeof w === 'string' && m.test(w) ? w : undefined);
const ganz = (min: number, max: number) => (w: unknown) => (typeof w === 'number' && Number.isInteger(w) && w >= min && w <= max ? w : undefined);
const eins_von =
	<T extends string>(...l: T[]) =>
	(w: unknown) =>
		l.includes(w as T) ? (w as T) : undefined;
const liste =
	<T>(f: (w: unknown) => T | undefined, max: number) =>
	(w: unknown): T[] | undefined => {
		if (!Array.isArray(w) || w.length > max) return undefined;
		const l = w.map(f);
		return l.includes(undefined) ? undefined : ([...new Set(l)] as T[]);
	};
/** Eine Entity, oder mehrere, die zusammen zählen. */
const eine_oder_mehrere = (w: unknown) => muster(ENTITY)(w) ?? liste(muster(ENTITY), 10)(w);
/** `moon` setzte die Tabelle früher selbst ein, wenn über die Kommandozeile keins kam. */
const symbol = (w: unknown) => (w === 'moon' ? 'mond' : typeof w === 'string' && Object.hasOwn(SYMBOLE, w) ? w : undefined);

/** `true`, oder die Stunden und ob dort Licht brennen muss. Steht darin nur, was weg soll, zeigt sich erst mit dem, was da ist, ob es passt (geraet_dazu). */
function oben(w: unknown, wo: string): Oben | undefined {
	if (w === true) return true;
	const genannt = felder(objekt(w, wo), wo, { von: ganz(0, 23), bis: ganz(0, 23), licht: (x) => (x === true ? x : undefined) });
	if (nur_weg(genannt)) return genannt as Oben;
	const o = ohne_null(genannt) as Exclude<Oben, true>;
	if ((o.von === undefined) !== (o.bis === undefined) || (o.von !== undefined && o.von === o.bis)) throw new EingabeFehler(`${wo}: „von“ und „bis“ gehören zusammen und sind zwei verschiedene volle Stunden.`);
	return Object.keys(o).length ? o : undefined;
}
export const ARTEN = ['licht', 'rollladen', 'markise', 'tor', 'schloss', 'oeffnung', 'klima', 'schalter', 'szene', 'person', 'maschine', 'kalender', 'tv', 'homepod', 'kamera'] as const;
export const RAUM = { sichtbar: ja_nein, name: text(60), etage: text(80), rang: ganz(-1000, 1000), gross: ja_nein, temperatur: muster(ENTITY), feuchte: muster(ENTITY) };
const HOMEPOD = { radius: (w: unknown) => ist_radius(w) ? w : undefined, platz: (w: unknown) => ist_platz(w) ? w : undefined, musik_assistant: (w: unknown) => typeof w === 'string' && w.startsWith('media_player.') && ENTITY.test(w) ? w : undefined };
export const ANGABEN = { ...HOMEPOD, behang: (w: unknown) => ist_behang(w) ? w : undefined, torkontakt: muster(/^(binary_sensor|sensor|group)\.[a-z0-9_]+$/), heizt: muster(ENTITY), heizt_ab: ganz(1, 10_000), zuletzt: muster(ENTITY), liter: muster(ENTITY), lang: text(80), meldetage, tuer: (w: unknown) => (w === false ? (false as const) : muster(ENTITY)(w)), form: eins_von('fenster', 'terrasse', 'tuer'), innen: ja_nein, nur_weg: ja_nein, paket: text(40), paket_tuer: text(40), person: muster(/^(binary_sensor|input_boolean)\.[a-z0-9_]+$/), ort: text(40), zweck: eins_von('kameras', 'gaeste', 'abwesend'), leise: ja_nein, freigabe: ja_nein, schalter: muster(ENTITY), laeuft: muster(ENTITY), leistung: muster(ENTITY), stoerung: muster(ENTITY), dauerlauf: ganz(1, 48), programm: muster(ENTITY), fertig_um: muster(ENTITY), wartet: muster(ENTITY), nur_wenn: muster(ENTITY), ladung: muster(ENTITY), rest: muster(ENTITY), aus_um: muster(ENTITY), lumen: ganz(...GRENZEN.lumen), oben, pflege: (w: unknown) => (w === false ? false : ganz(1, 2_147_483_647)(w)) };
/** Was eine Maschine hinter einem Schalter beschreibt. Eine Tür verschwände damit aus „Alles zu“. */
const NUR_SCHALTER = ['laeuft', 'leistung', 'stoerung', 'dauerlauf', 'programm', 'fertig_um', 'wartet', 'nur_wenn'] as const;
/** Davon auch bei Spülmaschine, Waschmaschine und Trockner. */
const AUCH_VENTIL: readonly string[] = ['stoerung', 'fertig_um', 'nur_wenn'];
const AUCH_MASCHINE: readonly string[] = ['leistung', 'fertig_um'];
export const GERAET = { sichtbar: ja_nein, name: text(60), symbol, raum: text(80), art: eins_von(...ARTEN), rang: ganz(-1000, 1000), angaben: (w: unknown, wo: string) => felder(objekt(w, wo), wo, ANGABEN) };
const PRUEFUNG = { soll: eins_von('zu', 'ab', 'licht_aus', 'an', 'aus'), text: text(80), neben: text(120), ids: liste(muster(ENTITY), 60), raeume: liste(text(80), 60), nach: ganz(0, 3600), frist: ganz(5, 1800) };

function pruefung(w: unknown, wo: string): Pruefung {
	const p = ohne_null(felder(objekt(w, wo), wo, PRUEFUNG)) as Partial<Pruefung>;
	if (!p.soll || !p.text) throw new EingabeFehler(`${wo}: „soll“ und „text“ werden gebraucht.`);
	if (!p.ids?.length && !(p.soll === 'licht_aus' && p.raeume?.length)) throw new EingabeFehler(`„${p.text}“: Bitte auswählen, was Hus dafür ansehen soll.`);
	return p as Pruefung;
}

const ABLAUF = {
	id: muster(KENNUNG),
	name: text(40),
	titel: text(40),
	neben: text(80),
	symbol,
	entity: muster(/^(script|scene)\.[a-z0-9_]+$/),
	von: ganz(0, 23),
	bis: ganz(0, 23),
	rang: ganz(-1000, 1000),
	freigabe: ja_nein,
	pruefungen: (w: unknown) => (Array.isArray(w) && w.length <= 20 ? w.map((x, i) => pruefung(x, `Punkt ${i + 1}`)) : undefined)
};

/** Ein Ablauf gilt im Ganzen: Was er nicht nennt, bekommt, was Hus von selbst nimmt. */
export function ablauf_pruefen(w: unknown) {
	const a = felder(objekt(w, 'Ablauf'), 'Ablauf', ABLAUF);
	if (!a.id || !a.name) throw new EingabeFehler('Der Ablauf braucht einen Namen.');
	if (!a.entity) throw new EingabeFehler(`„${a.name}“: Bitte ein Skript oder eine Szene aus Home Assistant wählen.`);
	const [von, bis] = [a.von ?? null, a.bis ?? null];
	if ((von === null) !== (bis === null)) throw new EingabeFehler(`„${a.name}“: Zum Zeitraum gehören Anfang und Ende.`);
	return { id: a.id, name: a.name, titel: a.titel ?? a.name, neben: a.neben ?? null, symbol: a.symbol ?? 'mond', entity: a.entity, von, bis, rang: a.rang ?? 0, freigabe: a.freigabe ?? null, pruefungen: a.pruefungen ?? [] };
}

type Geraetefelder = { art?: string; angaben?: { [K in keyof typeof ANGABEN]?: unknown } };
/** Woran Hus diese Arten schaltet oder abliest. An etwas anderem stünde zwar etwas da, aber es täte nichts. */
const NUR_AN: Partial<Record<string, [was: string, an: RegExp]>> = {
	licht: ['ein Licht', /^(light|group)\./],
	klima: ['ein Thermostat', /^(climate|group)\./],
	szene: ['eine Szene oder ein Skript', /^(scene|script)\./],
	tv: ['ein Fernseher', /^(media_player|group)\./],
	rollladen: ['ein Antrieb', /^(cover|group)\./],
	kalender: ['ein Kalender', /^calendar\./]
};
/** Was an einem Gerät nicht zusammenpasst: das Feld, und warum. */
function unpassend(id: string, { art, angaben: a = {} }: Geraetefelder): { feld: string; text: string } | null {
	const falsch = (feld: string, warum: string) => ({ feld, text: `${id}${warum}` });
	const antrieb = /^(cover|group)\./.test(id);
	if ((art === 'tor' && !antrieb) || (art === 'schloss' && !id.startsWith('lock.'))) {
		return falsch('art', ` kann kein ${art === 'tor' ? 'Tor' : 'Schloss'} sein: Hus sähe nicht, ob es offen ist. Damit ein Schalter oder Skript nur mit Passkey geht, gibt es „freigabe“ unter „angaben“.`);
	}
	const ventil = id.startsWith('valve.');
	if (art && ventil) return falsch('art', ': Ein Ventil bleibt eins, „art“ passt hier nicht.');
	const nur_ventil = ventil ? undefined : (['zuletzt', 'liter'] as const).find((k) => a[k]);
	if (nur_ventil) return falsch(nur_ventil, ': „' + nur_ventil + '“ gibt es nur bei Ventilen.');
	if (a.heizt && !id.startsWith('climate.')) return falsch('heizt', ': „heizt“ gibt es nur bei Thermostaten.');
	if (a.heizt_ab && !a.heizt) return falsch('heizt_ab', ': „heizt_ab“ braucht „heizt“, sonst weiß Hus nicht, was es messen soll.');
	const musik = (['platz', 'radius', 'musik_assistant'] as const).find((k) => a[k]);
	if ((art === 'homepod' || musik) && (!id.startsWith('media_player.') || (art && art !== 'homepod'))) return falsch(musik ?? 'art', ': Ein HomePod braucht eine Kennung mit „media_player.“.');
	if (a.musik_assistant === id) return falsch('musik_assistant', ': „musik_assistant“ braucht die zweite Kennung des HomePods.');
	const nur_an = art ? NUR_AN[art] : undefined;
	if (nur_an && !nur_an[1].test(id)) return falsch('art', `: „art“ ${art} geht nur, wo es auch in Home Assistant ${nur_an[0]} ist.${art === 'licht' ? ' Hängt eine Lampe an einem Schalter, stell ihn dort unter „Anzeigen als“ auf Licht.' : ''}`);
	if (a.behang && (!antrieb || (art && art !== 'rollladen'))) return falsch('behang', ': „behang“ gibt es nur beim Sonnenschutz.');
	if (a.torkontakt && (!id.startsWith('cover.') || (art && art !== 'tor') || a.form === 'fenster' || a.behang)) return falsch('torkontakt', ': „torkontakt“ gehört zu einem einzelnen Tor.');
	if (art === 'markise' && !antrieb) return falsch('art', ' kann keine Markise sein, nur ein Antrieb.');
	if (art === 'markise' && a.tuer != null) return falsch('tuer', ': „tuer“ gibt es bei einer Markise nicht. Sie fährt auch bei offener Tür ein.');
	if (art === 'kamera' && !id.startsWith('camera.')) return falsch('art', ' ist keine Kamera. „art“ passt hier nicht.');
	if (a.meldetage != null && (!/^(binary_sensor|sensor|group)\./.test(id) || (art && art !== 'oeffnung'))) return falsch('meldetage', ': „meldetage“ gibt es nur bei Tür- und Fensterkontakten.');
	if (a.tuer === false && !id.startsWith('lock.') && !(antrieb && (!art || art === 'rollladen'))) return falsch('tuer', ': „tuer“ false gibt es nur bei Schlössern und Rollläden.');
	if (a.freigabe && !kann_freigabe(id, art)) return falsch('freigabe', ': „freigabe“ gibt es nur bei Schaltern, Skripten und Szenen. Schlösser und Tore gehen ohnehin nur mit Passkey auf.');
	const nur_kamera = (['schalter', 'person', 'ort'] as const).find((k) => a[k] && !(k === 'ort' && id.startsWith('climate.')));
	if (nur_kamera && !id.startsWith('camera.')) return falsch(nur_kamera, ` ist keine Kamera. „${nur_kamera}“ passt hier nicht.`);
	const fremd = /^(switch|input_boolean)\./.test(id) ? undefined : NUR_SCHALTER.find((k) => a[k] && !(ventil && AUCH_VENTIL.includes(k)) && !(AUCH_MASCHINE.includes(k) && art === 'maschine'));
	if (fremd) return falsch(fremd, `: „${fremd}“ gibt es nur bei Schaltern${AUCH_MASCHINE.includes(fremd) ? ' und bei „art“ maschine' : ''}.`);
	const allein = ventil ? undefined : (['fertig_um', 'wartet'] as const).find((k) => a[k] && !a.programm && !(k === 'fertig_um' && art === 'maschine'));
	if (allein) return falsch(allein, `: „${allein}“ gehört zu einem „programm“, sonst zeigt Hus es nie.`);
	if (a.dauerlauf && !a.laeuft) return falsch('dauerlauf', ': „dauerlauf“ braucht „laeuft“, sonst weiß Hus nicht, wie lange sie läuft.');
	if (a.oben && !id.startsWith('media_player.')) return falsch('oben', ': „oben“ gibt es nur bei Fernsehern.');
	const paket = (['paket', 'paket_tuer'] as const).find((k) => a[k]);
	if (paket && !/^(binary_sensor|sensor|group)\./.test(id)) return falsch(paket, `: „${paket}“ gibt es nur bei Türen und Fenstern.`);
	if (a.lumen && !id.startsWith('light.')) return falsch('lumen', ': „lumen“ gibt es nur bei Lampen.');
	return null;
}

/* ------------------------------------------------------------------ */
/* Zusammenführen                                                       */
/* ------------------------------------------------------------------ */

const leer = (w: unknown) => w == null || (ist_objekt(w) && Object.values(w).every((x) => x === undefined));
/** Was `neu` nennt, gilt, alles andere bleibt. `null` und was danach leer ist, geht weg. */
const dazu = (alt: unknown, neu: Felder): Felder => Object.fromEntries(Object.entries({ ...(ist_objekt(alt) ? alt : {}), ...neu }).filter(([, w]) => !leer(w)));
const eigen = (o: unknown, k: string): unknown => (ist_objekt(o) && Object.hasOwn(o, k) ? o[k] : undefined);

/** Steht darin nichts als `null`? */
const nur_weg = (w: unknown): w is Felder => ist_objekt(w) && Object.keys(w).length > 0 && Object.values(w).every((x) => x === null || nur_weg(x));
/** Feld für Feld. Was weg soll, steht bis zur Prüfung noch als `undefined` da: Ein vertippter Name fiele sonst nie auf. */
const je_feld = (alt: unknown, neu: Felder): Felder => ({ ...(ist_objekt(alt) ? alt : {}), ...Object.fromEntries(Object.entries(neu).map(([k, w]) => [k, im_ganzen(eigen(alt, k), w)])) });
/** Das Neue statt dem, was da war. Nennt es nur, was weg soll, bleibt der Rest: Sonst nähme `"preis": null` das ganze Auto weg. */
function im_ganzen(alt: unknown, neu: unknown): unknown {
	if (neu === null) return undefined;
	if (nur_weg(neu)) return ist_objekt(alt) ? je_feld(alt, neu) : alt;
	if (Array.isArray(neu)) return neu.map((x) => (x === null ? x : im_ganzen(undefined, x)));
	return ist_objekt(neu) ? je_feld(undefined, neu) : neu;
}
/** Dasselbe für jede Kennung. Eine auf `null` geht ganz weg. */
const je_kennung = (alt: unknown, neu: Felder): Felder => Object.fromEntries(Object.entries(neu).map(([id, w]) => [id, im_ganzen(eigen(alt, id), w) ?? null]));
/** Geprüft ist es, jetzt fehlt es wirklich. */
const ohne_fehlendes = (w: Felder): Felder => JSON.parse(JSON.stringify(w)) as Felder;

function geraet_dazu(id: string, alt: Felder | undefined, neu: Felder): Felder {
	const z = dazu(alt, ist_objekt(neu.angaben) ? { ...neu, angaben: dazu(alt?.angaben, neu.angaben) } : neu);
	if (nur_weg(eigen(neu.angaben, 'oben'))) {
		const rest = im_ganzen(eigen(alt?.angaben, 'oben'), eigen(neu.angaben, 'oben'));
		z.angaben = dazu(z.angaben, { oben: leer(rest) ? null : oben(rest, `${id}, angaben, oben`) });
	}
	const wert = (w: Felder, k: string) => (k === 'art' ? w.art : eigen(w.angaben, k)) ?? null;
	for (let x = unpassend(id, z); x; x = unpassend(id, z)) {
		// Was von vorher nicht mehr dazu passt, geht: das Feld selbst, oder was das Gerät bisher war. Sonst ließe sich eine gesicherte Datei vielleicht nicht mehr laden.
		const von_vorher = [x.feld, 'art'].find((k) => wert(z, k) !== null && wert(neu, k) === null);
		if (!von_vorher) throw new EingabeFehler(x.text);
		if (von_vorher === 'art') delete z.art;
		else z.angaben = dazu(z.angaben, { [von_vorher]: null });
	}
	return dazu(z, {});
}

function etage_dazu(alt: unknown, neu: unknown): unknown {
	if (!ist_objekt(neu)) return neu;
	const [weg, in_zeilen] = [neu.raeume, eigen(alt, 'zeilen')];
	// In Zeilen hat ein Raum keinen eigenen Eintrag. Weg soll er trotzdem.
	if (in_zeilen && !neu.zeilen && nur_weg(weg)) return ohne_raeume(je_feld(alt, { ...neu, raeume: null }), new Set(Object.keys(weg).filter((id) => weg[id] === null)));
	// Zeilen und Maße schließen einander aus, und zu neuen Zeilen gehören keine alten Höhen: Dann gilt die Etage ganz.
	const e = je_feld(neu.zeilen || (neu.raeume && in_zeilen) ? undefined : alt, neu);
	for (const k of ['raeume', 'seiten']) if (ist_objekt(e[k])) e[k] = ohne_null(e[k]);
	if (leer(e.seiten)) e.seiten = undefined;
	// Gehen ihre Räume weg, ist dort nichts mehr zu zeichnen.
	return nur_weg(neu) && raeume_auf(alt).length && !raeume_auf(e).length ? null : e;
}
/** `null`: Damit nennt sie keinen Raum mehr. */
function ohne_raeume(e: Felder, weg: ReadonlySet<string>): Felder | null {
	if (Array.isArray(e.zeilen)) {
		const zeilen = e.zeilen.map((z) => woerter(String(z)).map((x) => (weg.has(x) ? FREI : x)));
		return zeilen.flat().some((x) => x !== FREI) ? { ...e, zeilen: zeilen.map((z) => z.join(' ')) } : null;
	}
	const raeume = Object.fromEntries(Object.entries(e.raeume as Felder).filter(([id]) => !weg.has(id)));
	return Object.keys(raeume).length ? { ...e, raeume } : null;
}
function etagen_dazu(alt: unknown, neu: Felder): Felder {
	const alle = dazu(alt, Object.fromEntries(Object.entries(neu).map(([id, e]) => [id, etage_dazu(eigen(alt, id), e)])));
	// Ein Raum liegt auf einer Etage, und zwar auf der, die ihn in der Datei nennt.
	const genannt = new Map(Object.entries(neu).map(([id, e]) => [id, new Set(raeume_auf(e)).intersection(new Set(raeume_auf(alle[id])))]));
	const wo = new Set([...genannt.values()].flatMap((l) => [...l]));
	return dazu(
		undefined,
		Object.fromEntries(
			Object.entries(alle).map(([id, e]) => {
				const weg = new Set(raeume_auf(e).filter((raum) => wo.has(raum) && !genannt.get(id)?.has(raum)));
				return [id, weg.size ? ohne_raeume(e as Felder, weg) : e];
			})
		)
	);
}
/**
 * Eine Etage in Zeilen behält die Spalten, mit denen sie gemeint war, wenn neben `etagen` jetzt eine andere Zahl steht. Sonst ließe sich eine
 * gesicherte Datei nicht mehr laden, sobald jemand das geändert hat.
 */
function mit_ihren_spalten(e: unknown, id: string, haus: unknown, alt: Felder, neu: Felder): unknown {
	const hier = eigen(neu.etagen, id);
	const frisch = !!eigen(hier, 'zeilen');
	// Sagt die Datei selbst, wie viele es sind, gilt das.
	if (!ist_objekt(e) || !Array.isArray(e.zeilen) || e.spalten || (frisch ? 'spalten' in neu : eigen(hier, 'spalten') === null)) return e;
	const breit = woerter(String(e.zeilen[0])).length;
	const gemeint = ((!frisch && alt.spalten) || SPALTEN) as number[];
	return breit === gemeint.length && breit !== ((haus ?? SPALTEN) as number[]).length ? { ...e, spalten: gemeint } : e;
}
function grundriss_dazu(w: unknown, davor: unknown): Felder {
	const neu = objekt(w, 'Grundriss');
	// Einen, der nicht stimmt, zeichnet Hus auch nicht.
	const alt = grundriss_fehler(davor) === null ? (davor as Felder) : {};
	const g = je_feld(alt, neu);
	if (ist_objekt(neu.etagen)) g.etagen = etagen_dazu(alt.etagen, neu.etagen);
	if (ist_objekt(neu.arten)) g.arten = dazu(alt.arten, neu.arten);
	if (ist_objekt(neu.himmel)) g.himmel = je_feld(alt.himmel, neu.himmel);
	if (leer(g.himmel)) g.himmel = undefined;
	if (ist_objekt(g.etagen)) g.etagen = Object.fromEntries(Object.entries(g.etagen).map(([id, e]) => [id, mit_ihren_spalten(e, id, g.spalten, alt, neu)]));
	const fehler = grundriss_fehler(g);
	if (fehler) throw new EingabeFehler(fehler);
	return dazu(undefined, ohne_fehlendes(g));
}
function leuchten_dazu(w: unknown, davor: unknown): Felder {
	const da = leuchten_lesbar(davor);
	const neu = ist_objekt(w) ? je_kennung(da, w) : w;
	const l = ist_objekt(neu) ? dazu(da, neu) : {};
	const fehler = leuchten_fehler(ist_objekt(neu) ? ohne_null(neu) : neu) ?? leuchten_fehler(l);
	if (fehler) throw new EingabeFehler(fehler);
	return ohne_fehlendes(l);
}
function licht_dazu(w: unknown, davor: unknown): Felder {
	const lesen = (x: unknown) => {
		const l = lichtplan_lesen(x);
		if ('fehler' in l) throw new EingabeFehler(l.fehler);
		return l.plan;
	};
	if (!ist_objekt(w)) return lesen(w);
	const da = lichtplan_lesbar(davor);
	const neu = je_kennung(da, w);
	return lesen(dazu(da, { ...neu, ...lesen(ohne_null(neu)) }));
}
/** Was als Ganzes gilt. `null`: Davon ist nichts mehr übrig. */
const ganze = (lesen: (w: unknown) => unknown) => (w: unknown, davor: unknown) => {
	const neu = im_ganzen(ist_objekt(davor) ? davor : undefined, w);
	return nur_weg(w) && leer(neu) ? null : lesen(neu);
};

/** Einstellungen, die in der Datei stehen dürfen: was mit dem, was schon da ist, daraus wird. `undefined`: Das passt so nicht. */
const EINSTELLUNGEN: Record<string, (w: unknown, alt: unknown) => unknown> = {
	rollladen_mitte: (w) => (/^\d{1,3}$/.test(String(w)) && Number(w) <= 100 ? String(w) : undefined),
	strom: ganze((w) => ohne_null(felder(objekt(w, 'strom'), 'strom', { netz: eine_oder_mehrere, sonne: eine_oder_mehrere, speicher: eine_oder_mehrere, haus: muster(ENTITY) }))),
	nur_zeigen: liste(eins_von('oeffnen', 'heizung', 'schalter', 'fernseher', 'musik'), 5),
	ha_namen: eins_von('aus', 'an'),
	grundriss: grundriss_dazu,
	leuchten: leuchten_dazu,
	regner: (w) => {
		const fehler = regner_liste_fehler(w);
		if (fehler) throw new EingabeFehler(fehler);
		return w;
	},
	licht: licht_dazu,
	klingel: ganze((w) => {
		const k = klingel_lesbar(w);
		if (!k) throw new EingabeFehler('Klingel: „entity“ ist ein Ereignis oder ein Kontakt, „bei“, was sie dann meldet, und „tuer“ die Tür, die danach aufgeht.');
		return k;
	}),
	muell: ganze((w) => {
		const m = muell_lesbar(w);
		if (!m) throw new EingabeFehler('Müll: „entity“ ist ein Sensor oder Schalter, der „on“ oder „off“ meldet, und „bei“, was davon heißt, dass alles draußen steht.');
		return m;
	}),
	unterwegs: ganze((w) => {
		const u = unterwegs_lesbar(w);
		if (!u) throw new EingabeFehler('Unterwegs: „personen“ nennt höchstens vier, jede einmal, mit „entity“ wie „person.anna“. Dazu gehen „ausschnitt“ mit „x“, „y“ und „breit“ in Prozent vom Bild und „hell“ von 0,5 bis 3. „orte“ sagt, wie eine Zone an der Wand heißt, höchstens 20 Zeichen.');
		return u;
	}),
	auto: ganze((w) => {
		const a = auto_lesbar(w);
		if (!a) throw new EingabeFehler('Auto: „entity“ ist ein Sensor in Prozent, „name“, was darüber steht, höchstens 16 Zeichen, mit einem „symbol“ davor 13, mit einem „preis“ dahinter 8 und mit beidem 7. „reichweite“ ist ein Sensor in Kilometern, „stand“ einer mit dem Zeitpunkt, zu dem sich das Auto zuletzt gemeldet hat, und „preis“ einer in Euro je Liter.');
		return a;
	}),
	wetter: muster(/^weather\.[a-z0-9_]+$/),
	apps: ganze((w) => {
		const a = appwahl_lesbar(w);
		if (!a) throw new EingabeFehler('Apps: „gross“ nennt höchstens drei und „klein“ höchstens vier, jede einmal, mit ihrer Kennung wie „com.netflix.Netflix“ oder so, wie sie in Home Assistant heißt.');
		return a;
	})
};
export const EINSTELLUNG_NAMEN = Object.keys(EINSTELLUNGEN);
/** Einfache Wörter, in der Datenbank wie in der Datei. Alles andere steht in der Datenbank als JSON. */
const WOERTER = ['rollladen_mitte', 'ha_namen', 'wetter'];

/* ------------------------------------------------------------------ */
/* Die ganze Datei                                                      */
/* ------------------------------------------------------------------ */

/** Mehr braucht kein Haushalt, und jede Zeile ist ein Weg zur Datenbank. */
const HOECHSTENS = { raeume: 500, geraete: 5000, ablaeufe: 100 };
function zu_viele(was: keyof typeof HOECHSTENS, n: number) {
	if (n > HOECHSTENS[was]) throw new EingabeFehler(`„${was}“: Es gehen höchstens ${HOECHSTENS[was]}.`);
}

/** Was in der Datei steht, für sich geprüft. */
export function datei_lesen(datei: string): Datei {
	let d: Felder;
	try {
		d = objekt(JSON.parse(datei), 'Datei');
	} catch (e) {
		const zeile = /\(line (\d+)/.exec((e as Error).message)?.[1];
		throw e instanceof EingabeFehler ? e : new EingabeFehler(`Das ist keine Einrichtung von Hus: Die Datei ist kein lesbares JSON.${zeile ? ` Der Fehler steckt etwa in Zeile ${zeile}.` : ''}`);
	}
	const { raeume: r, geraete: g, ablaeufe: a, einstellungen: e, ...fremd } = d;
	const [verirrt] = Object.keys(fremd).flatMap((k) => (Object.hasOwn(EINSTELLUNGEN, k) ? [[k, 'einstellungen']] : ENTITY.test(k) ? [[k, 'geraete']] : []));
	if (verirrt) throw new EingabeFehler(`„${verirrt[0]}“ steht zu weit oben, es gehört unter „${verirrt[1]}“.`);
	if (Object.keys(fremd).length || !(r || g || a || e)) throw new EingabeFehler('Das ist keine Einrichtung von Hus. Darin stehen „raeume“, „geraete“, „ablaeufe“ oder „einstellungen“.');
	if (a !== undefined && !Array.isArray(a)) throw new EingabeFehler('„ablaeufe“ muss eine Liste sein.');
	for (const [was, l] of Object.entries({ raeume: r, geraete: g, ablaeufe: a })) if (l) zu_viele(was as keyof typeof HOECHSTENS, Object.keys(l).length);
	return {
		raeume: new Map(
			Object.entries(objekt(r ?? {}, 'raeume')).map(([id, w]) => {
				if (text(80)(id) !== id || !taugt_als_kennung(id)) throw new EingabeFehler(`„${id.slice(0, 80)}“ ist kein Bereich aus Home Assistant.`);
				return [id, w === null ? null : felder(objekt(w, `Raum ${id}`), `Raum ${id}`, RAUM)];
			})
		),
		geraete: new Map(
			Object.entries(objekt(g ?? {}, 'geraete')).map(([id, w]) => {
				if (!ENTITY.test(id)) throw new EingabeFehler(`„${id}“ ist keine Entity aus Home Assistant.`);
				return [id, w === null ? null : felder(objekt(w, id), id, GERAET)];
			})
		),
		ablaeufe: new Map(
			((a ?? []) as unknown[]).map((w) => {
				const { id, ...z } = ablauf_pruefen(w);
				return [id, ohne_null(z)];
			})
		),
		einstellungen: new Map(
			Object.entries(objekt(e ?? {}, 'einstellungen')).map(([name, w]) => {
				if (!Object.hasOwn(EINSTELLUNGEN, name)) throw new EingabeFehler(`Eine Einstellung „${name.slice(0, 80)}“ kennt Hus nicht. Es gibt ${EINSTELLUNG_NAMEN.join(', ')}.`);
				// Mancher sicherte sie früher als Text.
				return [name, typeof w === 'string' && !WOERTER.includes(name) ? (als_json(w) ?? w) : w];
			})
		)
	};
}

/** Was mit dieser Datei gälte. Stimmt etwas nicht, gilt nichts davon, und der Fehler sagt, was. */
export function zusammenfuehren(alt: Stand, d: Datei): Stand {
	const setzen = <T>(m: Map<string, T>, id: string, w: T | null) => void (leer(w) ? m.delete(id) : m.set(id, w as T));
	const neu: Stand = { raeume: new Map(alt.raeume), geraete: new Map(alt.geraete), ablaeufe: new Map([...alt.ablaeufe, ...d.ablaeufe]), einstellungen: new Map(alt.einstellungen) };
	for (const [id, w] of d.raeume) setzen(neu.raeume, id, w && dazu(alt.raeume.get(id), w));
	for (const [id, w] of d.geraete) setzen(neu.geraete, id, w && geraet_dazu(id, alt.geraete.get(id), w));
	for (const [name, w] of d.einstellungen) {
		const wert = w === null ? null : EINSTELLUNGEN[name](w, alt.einstellungen.get(name));
		if (wert === undefined) throw new EingabeFehler(`Einstellung „${name}“ passt so nicht.`);
		setzen(neu.einstellungen, name, wert);
	}
	// Sonst ließe sich, was danach gilt, sichern, aber nicht wieder laden.
	for (const was of ['raeume', 'geraete', 'ablaeufe'] as const) zu_viele(was, neu[was].size);
	return neu;
}

/**
 * Was die Datei beim Namen nennt, ohne das, was hier eingestellt war und weg soll: Das steht schon unter „Fällt weg“. War dort nichts
 * eingestellt, bleibt es dabei, vielleicht ist es vertippt.
 */
export const nennt = (d: unknown, davor: unknown): unknown =>
	!ist_objekt(d)
		? d
		: Object.fromEntries(
				Object.entries(d).flatMap(([k, w]) => {
					const da = eigen(davor, k);
					const rest = nennt(w, da);
					return (w === null && da !== undefined) || (nur_weg(w) && leer(rest)) ? [] : [[k, rest]];
				})
			);

/* ------------------------------------------------------------------ */
/* Von der Datenbank in die Datei und zurück                            */
/* ------------------------------------------------------------------ */

type Zeile = { id: string } & object;
/** Alle Zeilen der vier Tabellen, so wie die Datenbank sie nennt. */
export type Zeilen = { raum: Zeile[]; geraet: Zeile[]; ablauf: Zeile[]; einstellung: { schluessel: string; wert: string }[] };

/** Früher nahm die Kommandozeile auch, was kein JSON ist. Sichern soll man es trotzdem können. */
function als_json(wert: string): unknown {
	try {
		return JSON.parse(wert);
	} catch {
		return wert;
	}
}

export function stand_aus(z: Zeilen): Stand {
	const tabelle = (l: Zeile[]) => new Map(l.map(({ id, ...w }) => [id, dazu(undefined, w as Felder)] as const).filter(([, w]) => !leer(w)));
	return {
		raeume: tabelle(z.raum),
		geraete: tabelle(z.geraet),
		ablaeufe: tabelle(z.ablauf),
		einstellungen: new Map(z.einstellung.filter((e) => Object.hasOwn(EINSTELLUNGEN, e.schluessel)).map((e) => [e.schluessel, WOERTER.includes(e.schluessel) ? e.wert : als_json(e.wert)]))
	};
}

/**
 * So steht es in der gesicherten Datei. Was an einem Gerät nach den Regeln von heute nicht mehr passt, fehlt darin: Es bewirkt ohnehin nichts,
 * und Hus nähme die Datei sonst nicht wieder an.
 */
export const datei_aus = (s: Stand) => ({
	raeume: Object.fromEntries(s.raeume),
	geraete: Object.fromEntries([...s.geraete].map(([id, w]) => [id, geraet_dazu(id, w, {})] as const).filter(([, w]) => !leer(w))),
	ablaeufe: [...s.ablaeufe].map(([id, z]) => ({ id, ...z })),
	einstellungen: Object.fromEntries(s.einstellungen)
});
/** Und so in der Datenbank. */
export const als_wert = (w: unknown): string => (typeof w === 'string' ? w : JSON.stringify(w));

/** Zwei gleiche Dinge ergeben denselben Text, egal in welcher Reihenfolge die Felder stehen: Postgres ordnet sie um. */
export const inhalt = (w: unknown): string =>
	ist_objekt(w) ? `{${Object.entries(w).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${inhalt(x)}`).join()}}` : Array.isArray(w) ? `[${w.map(inhalt).join()}]` : (JSON.stringify(w) ?? 'null');

export type Wechsel<T> = { id: string; alt?: T; neu?: T };
/** Was in einer Tabelle dazukommt, anders wird oder geht. `als`: woran man sieht, dass etwas anders ist. */
export function wechsel<T>(alt: ReadonlyMap<string, T>, neu: ReadonlyMap<string, T>, als: (w: T) => string = inhalt): Wechsel<T>[] {
	const ids = new Set([...alt.keys(), ...neu.keys()]);
	return [...ids].map((id) => ({ id, alt: alt.get(id), neu: neu.get(id) })).filter((x) => x.alt === undefined || x.neu === undefined || als(x.alt) !== als(x.neu));
}
