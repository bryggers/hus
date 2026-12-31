/**
 * Räume, Geräte, Abläufe und Einstellungen aus der App heraus als Datei sichern und laden, und Abläufe bearbeiten. Was in der Datei
 * stehen darf und wie sie ergänzt, was da ist, steht in einrichtung_pruefen.ts, dasselbe gilt auf der Kommandozeile
 * (werkzeuge/einrichtung.ts). Beschrieben ist das Format in docs/einrichtung.md.
 */
import { randomUUID } from 'node:crypto';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import { von_selbst } from '#lib/ablauf_form';
import type { Geladen, Posten, Vorschau } from '#lib/geladen';
import { blaetter, type Grundriss } from '#lib/grundriss';
import type { Haus } from '#lib/haus';
import { dazugezeichnet } from '#lib/umraeumen';
import { nacheinander } from './anpassen';
import { liegt_am_skript } from './ablaufschutz';
import { db } from './db';
import { ablauf, einstellung, geraet, raum, type Ablauf } from './db/schema';
import { ablauf_pruefen, als_wert, datei_aus, datei_lesen, inhalt, nennt, stand_aus, wechsel, zusammenfuehren, type Datei, type Stand } from './einrichtung_pruefen';
import { EingabeFehler } from './fehler';
import { fremdes, type Inhalt } from './fremdes';
import { alle_bereiche, alle_etagen, bestand, haus, name_von, neu_bauen, reichweite, skripte, wetter_holen } from './haus';
import { vorschau } from './vorschau';

type Roh = Record<string, unknown>;

/* ------------------------------------------------------------------ */
/* Sichern und laden                                                    */
/* ------------------------------------------------------------------ */

type Lesend = Pick<typeof db, 'select'>;
async function stand_lesen(q: Lesend = db): Promise<Stand> {
	const [r, g, a, e] = [await q.select().from(raum).orderBy(asc(raum.id)), await q.select().from(geraet).orderBy(asc(geraet.id)), await q.select().from(ablauf).orderBy(asc(ablauf.rang), asc(ablauf.id)), await q.select().from(einstellung).orderBy(asc(einstellung.schluessel))];
	return stand_aus({ raum: r, geraet: g, ablauf: a, einstellung: e });
}
export const einrichtung_ausgeben = async () => datei_aus(await stand_lesen());

/** Geschrieben wird nur, was sich ändert, und alles auf einmal oder nichts. */
const tauschen = <T extends { neu: Stand }>(rechnen: (jetzt: Stand) => T): Promise<T> =>
	db.transaction(async (tx) => {
		const jetzt = await stand_lesen(tx);
		const r = rechnen(jetzt);
		const { neu } = r;
		for (const [tabelle, l] of [[raum, wechsel(jetzt.raeume, neu.raeume)], [geraet, wechsel(jetzt.geraete, neu.geraete)], [ablauf, wechsel(jetzt.ablaeufe, neu.ablaeufe)]] as const) {
			for (let i = 0; i < l.length; i += 1000) {
				const stueck = l.slice(i, i + 1000);
				await tx.delete(tabelle).where(inArray(tabelle.id, stueck.map((x) => x.id)));
				const zeilen = stueck.flatMap(({ id, neu }) => (neu ? [{ id, ...neu }] : []));
				if (zeilen.length) await tx.insert(tabelle).values(zeilen as never);
			}
		}
		for (const { id, neu: w } of wechsel(jetzt.einstellungen, neu.einstellungen, als_wert)) {
			if (w === undefined) await tx.delete(einstellung).where(eq(einstellung.schluessel, id));
			else await tx.insert(einstellung).values({ schluessel: id, wert: als_wert(w) }).onConflictDoUpdate({ target: einstellung.schluessel, set: { wert: als_wert(w) } });
		}
		return r;
	});

/** Das Haus mit diesem Grundriss. Die Räume liegen, wo sie nach `s` liegen. */
const mit_grundriss = (s: Stand, g: unknown): Haus => ({ ...haus(), raeume: haus().raeume.map((r) => ({ ...r, etage: (s.raeume.get(r.id)?.etage as string | null | undefined) ?? r.etage })), grundriss: (g ?? null) as Grundriss | null });
/** Was mit der Datei gälte, auch dort, wo es davon abhängt, was gerade auf welcher Etage liegt. */
function danach(alt: Stand, d: Datei): Stand {
	const neu = zusammenfuehren(alt, d);
	const g = neu.einstellungen.get('grundriss') as Grundriss | undefined;
	if (d.einstellungen.has('grundriss') && g?.etagen) neu.einstellungen.set('grundriss', dazugezeichnet(mit_grundriss(neu, alt.einstellungen.get('grundriss')), g));
	return neu;
}
/** Treppen, die Hus selbst gesetzt hat und danach nicht mehr: Nennt die Datei zu einer Etage mehr als Zimmer, nennt sie auch die Treppe, und über einer einzelnen steht keine mehr. */
function treppen_weg(alt: Stand, neu: Stand): Posten[] {
	const [davor, dann] = [alt, neu].map((s) => blaetter(mit_grundriss(s, s.einstellungen.get('grundriss'))));
	const etagen = (alt.einstellungen.get('grundriss') as Grundriss | undefined)?.etagen ?? {};
	const steht = (b: (typeof davor)[number]) => b.zimmer.some((x) => x.treppen.length);
	return davor.flatMap((b) => {
		const plan = b.schluessel === null ? null : etagen[b.schluessel];
		const nachher = dann.find((x) => x.id === b.id);
		return steht(b) && !(plan && 'treppen' in plan) && nachher && !steht(nachher) ? [{ titel: `Grundriss ${b.name}`, neben: 'Treppe' }] : [];
	});
}
/** Zu einer Zeile, die es schon gibt, kommt es dazu. */
const ergaenzt = (l: Posten[], dazu: Posten[]): Posten[] => [
	...l.map((x) => ((d) => (d ? { ...x, neben: `${x.neben}, ${d.neben}` } : x))(dazu.find((y) => y.titel === x.titel))),
	...dazu.filter((y) => !l.some((x) => x.titel === y.titel))
];

/** Was die Datei ändert, mit den Namen aus dem Haus, und was sie nennt, obwohl es das hier nicht gibt. */
function ansehen(alt: Stand, neu: Stand, d: Datei): Vorschau {
	const gibt = bestand();
	const namen = (l: { id: string; name: string }[]) => ((m) => (id: string) => m.get(id))(new Map(l.map((x) => [x.id, x.name])));
	const genannt = <T extends { id: string }>(was: 'raeume' | 'geraete') => Object.entries(nennt(Object.fromEntries(d[was]), Object.fromEntries(alt[was])) as Record<string, object | null>).map(([id, w]) => ({ id, ...w }) as T);
	const inhalt_der_datei: Inhalt = {
		raeume: genannt('raeume'),
		geraete: genannt('geraete'),
		ablaeufe: [...d.ablaeufe.values()] as Inhalt['ablaeufe'],
		einstellungen: [...d.einstellungen].map(([schluessel, w]) => ({ schluessel, wert: JSON.stringify(nennt(w, alt.einstellungen.get(schluessel))) }))
	};
	const v = vorschau(alt, neu, {
		raum: namen(alle_bereiche()),
		geraet: (id) => (gibt?.entities.has(id) ? name_von(id) : undefined),
		etage: namen(alle_etagen())
	});
	return {
		...v,
		weg: d.einstellungen.has('grundriss') ? ergaenzt(v.weg, treppen_weg(alt, neu)) : v.weg,
		fremd: gibt && fremdes(inhalt_der_datei, gibt, { raeume: alt.raeume.keys(), geraete: alt.geraete.keys() }),
		gibt: { etagen: gibt?.etagen ?? [], raeume: gibt?.raeume ?? [] }
	};
}

/** Was sich mit dieser Datei ändern würde. Es bleibt dabei alles, wie es ist. */
export async function einrichtung_ansehen(datei: string): Promise<Vorschau> {
	const d = datei_lesen(datei);
	const jetzt = await stand_lesen();
	return ansehen(jetzt, danach(jetzt, d), d);
}

/** Alles aus der Datei gilt gleich. Nach dem Wetter fragt Hus sonst nur jede halbe Stunde. */
const gelten_lassen = async () => {
	await neu_bauen();
	void wetter_holen();
};

/** So lange gilt „Rückgängig“: Wer die App weglegt, findet es beim Wiederkommen noch vor. */
const RUECKGAENGIG_MS = 10 * 60_000;
/** Was vor dem letzten Laden galt und was danach. Nur im Speicher: Nach einem Neustart weiß es niemand mehr. */
let zuletzt: { nr: string; wer: string; bis: number; datei: string; v: Vorschau; davor: Stand; danach: Stand; /** Schon zurückgenommen. Kam die Antwort nicht an, fragt die Seite noch einmal. */ fertig?: { blieb: number } } | null = null;
const noch_offen = (wer: string) => (zuletzt?.wer === wer && Date.now() <= zuletzt.bis ? zuletzt : null);

/** Erst alles prüfen, dann schreiben. */
export async function einrichtung_laden(datei: string, wer = ''): Promise<Geladen> {
	const d = datei_lesen(datei);
	// In einer Schlange mit den einzelnen Änderungen: Eine, die eben noch das Alte gelesen hat, schriebe es sonst hierüber.
	return nacheinander(async () => {
		const { davor, neu, v } = await tauschen((davor) => {
			const neu = danach(davor, d);
			// Noch vor dem Schreiben: Geht daran etwas schief, gilt auch nichts davon.
			return { davor, neu, v: ansehen(davor, neu, d) };
		});
		const nr = v.anders.length || v.weg.length ? randomUUID() : null;
		if (nr) zuletzt = { nr, wer, bis: Date.now() + RUECKGAENGIG_MS, datei, v, davor, danach: neu };
		await gelten_lassen();
		if (nr) return { ...v, nr };
		// Dieselbe Datei gleich noch einmal: Die erste Antwort kam nicht an. Es galt schon, und zurücknehmen soll man es trotzdem können.
		const eben = noch_offen(wer);
		return eben?.datei === datei && !eben.fertig ? { ...eben.v, nr: eben.nr } : { ...v, nr: null };
	});
}

/** Wieder wie vor dem Laden. Woran seitdem jemand anders etwas geändert hat, bleibt, wie es ist: Das soll nicht still verschwinden. */
export const einrichtung_zuruecknehmen = (nr: string, wer = ''): Promise<{ blieb: number }> =>
	nacheinander(async () => {
		const z = noch_offen(wer);
		if (z?.nr !== nr) throw new EingabeFehler('Das lässt sich nicht mehr zurücknehmen.', 409);
		if (z.fertig) return z.fertig;
		let blieb = 0;
		await tauschen((jetzt) => {
			const neu: Stand = { raeume: new Map(jetzt.raeume), geraete: new Map(jetzt.geraete), ablaeufe: new Map(jetzt.ablaeufe), einstellungen: new Map(jetzt.einstellungen) };
			for (const was of ['raeume', 'geraete', 'ablaeufe', 'einstellungen'] as const) {
				const m = neu[was] as Map<string, unknown>;
				for (const { id, alt, neu: geladen } of wechsel<unknown>(z.davor[was], z.danach[was])) {
					// Steht bei den Apps nur ein Name, setzt Hus gleich danach selbst die Kennung ein.
					if (id !== 'apps' && inhalt(m.get(id)) !== inhalt(geladen)) blieb++;
					else if (alt === undefined) m.delete(id);
					else m.set(id, alt);
				}
			}
			return { neu };
		});
		z.fertig = { blieb };
		await gelten_lassen();
		return z.fertig;
	});

/* ------------------------------------------------------------------ */
/* Abläufe                                                              */
/* ------------------------------------------------------------------ */

export const ablaeufe_lesen = (): Promise<Ablauf[]> => db.select().from(ablauf).orderBy(asc(ablauf.rang), asc(ablauf.id));

/** „Ins Bett gehen“ → `ins-bett-gehen`, mit Zahl dahinter, wenn es das schon gibt. */
function kennung_aus(name: string, vergeben: Set<string>): string {
	const basis =
		name
			.toLowerCase()
			.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
			.normalize('NFD')
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 40) || 'ablauf';
	for (let n = 1; ; n++) {
		const id = n === 1 ? basis : `${basis}-${n}`;
		if (!vergeben.has(id)) return id;
	}
}

/**
 * Neu, wenn `id` fehlt. Die Kennung bleibt beim Umbenennen gleich: An ihr hängen Adresse und Home Assistant. „Nur mit Face ID“ schickt
 * das Blatt nur mit, wenn es jemand angefasst hat. Sonst bleibt es dabei, und hinter einem anderen Skript fängt es von vorn an.
 * `bestaetigen`: Danach genügt womöglich ein Tipp, wo es bisher Face ID brauchte.
 */
export const ablauf_sichern = (roh: Roh, bestaetigen: () => Promise<void>): Promise<{ id: string }> => nacheinander(async () => {
	const alle = await ablaeufe_lesen();
	const alt = roh.id ? alle.find((a) => a.id === roh.id) : undefined;
	if (roh.id && !alt) throw new EingabeFehler('Diesen Ablauf gibt es nicht mehr.', 404);
	const id = alt?.id ?? kennung_aus(String(roh.name ?? ''), new Set(alle.map((a) => a.id)));
	const a = ablauf_pruefen({ ...roh, id, rang: alt?.rang ?? Math.max(0, ...alle.map((x) => x.rang)) + 1 });
	const dasselbe = a.entity === alt?.entity;
	const bisher = dasselbe ? alt!.freigabe : null;
	// Nur einmal gefragt: Fiele eine zweite Antwort anders aus, wäre Face ID ausgeschaltet, ohne dass es jemand bestätigt hat.
	const r = await reichweite(a.entity);
	const aus = roh.freigabe === false && (bisher ?? von_selbst(r));
	if (!dasselbe || aus) await bestaetigen();
	if (!dasselbe && !skripte().some((s) => s.id === a.entity)) throw new EingabeFehler(`${a.entity} gibt es in Home Assistant nicht mehr.`);
	a.freigabe = aus ? false : roh.freigabe === true ? true : (bisher ?? (liegt_am_skript(r) || null));
	const { id: _, ...werte } = a;
	await db.insert(ablauf).values(a).onConflictDoUpdate({ target: ablauf.id, set: werte });
	await neu_bauen();
	return { id };
});

export async function ablauf_loeschen(id: string) {
	const weg = await db.delete(ablauf).where(eq(ablauf.id, id)).returning({ id: ablauf.id });
	if (!weg.length) throw new EingabeFehler('Diesen Ablauf gibt es nicht mehr.', 404);
	await neu_bauen();
}

/** Eine Stelle nach oben. */
export async function ablauf_hoch(id: string) {
	const l = (await ablaeufe_lesen()).map((a) => a.id);
	const i = l.indexOf(id);
	if (i > 0) [l[i - 1], l[i]] = [l[i], l[i - 1]];
	await db.transaction(async (tx) => {
		for (const [n, x] of l.entries()) await tx.update(ablauf).set({ rang: sql`${n + 1}` }).where(eq(ablauf.id, x));
	});
	await neu_bauen();
}
