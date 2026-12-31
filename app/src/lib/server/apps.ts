/**
 * Die Apps auf den Apple TVs und ihre Bilder. Welche es gibt, sagt Home Assistant, zuerst nur mit Namen und auf Nachfrage mit der Kennung. Das
 * Bild dazu holt Hus einmal bei Apple und liefert es danach selbst aus: Kein iPhone fragt dafür bei Apple, und ohne Internet steht es auch da.
 *
 * Gefragt wird nur mit APP_BILDER=an, und hinaus gehen nur die Kennungen der Apps und das Land. Sonst steht statt des Bildes der Name da. Was
 * schon in der Datenbank liegt, bleibt zu sehen.
 *
 * Das breite Bild, wie man es vom Fernseher kennt, nennt Apple nur auf der Seite der App im App Store, als Vorschau für Links (`og:image`). Das
 * quadratische kommt aus der öffentlichen Suche (https://itunes.apple.com/lookup). Fehlt das eine, nimmt Hus das andere.
 */
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { APP_BILDER } from '$app/env/private';
import type { App, Appbild } from '#lib/apps';
import { db } from './db';
import { fernsehapp } from './db/schema';
import type { Leitung } from './ha/leitung';
import { einzeilig, grund } from './log';

/** Womit Hus nach draußen fragt. `null`: gar nicht. Anders nur in den Tests. */
export const APPLE: { abruf: typeof fetch | null } = { abruf: APP_BILDER ? (...a) => fetch(...a) : null };

const SUCHE = 'https://itunes.apple.com/lookup';
const STORE = 'https://apps.apple.com';
/** Seine eigenen Apps führt Apple im Store unter der Kennung, die sie auf dem iPhone haben. */
const IM_STORE: Record<string, string> = { 'com.apple.TVMusic': 'com.apple.Music', 'com.apple.TVWatchList': 'com.apple.tv', 'com.apple.TVPhotos': 'com.apple.mobileslideshow' };

const TAG_MS = 86_400_000;
/** So lange gilt ein Bild, danach sieht Hus nach, ob es ein neues gibt. Wer keins hat, ist am nächsten Tag wieder dran: Vielleicht stand in Home Assistant das falsche Land. */
const frisch_ms = (z: Zeile) => (z.bild ? 30 : 1) * TAG_MS;
/** So lange fragt es nach einem Fehler nicht wieder. */
const PAUSE_MS = 6 * 3_600_000;
/** So viele Kennungen je Frage, und so viele Bilder zugleich. */
const JE_FRAGE = 50;
const ZUGLEICH = 4;
/** Das Bild einer App hat 10 kB, der Kopf ihrer Seite auch. */
const BILD_HOECHSTENS = 500_000;
const KOPF_HOECHSTENS = 1_000_000;
const TYPEN = ['image/webp', 'image/jpeg', 'image/png'];

/* ------------------------------------------------------------------ */
/* Was Hus weiß                                                         */
/* ------------------------------------------------------------------ */

type Zeile = { kennung: string; name: string; bild: Appbild | null; geholt: number };
const zeilen = new Map<string, Zeile>();
/** Name → Kennung, wie Home Assistant es zuletzt sagte. Heißt eine neue App wie eine, die es nicht mehr gibt, gilt die neue. */
const kennungen = new Map<string, string>();
/** Fernseher → die Liste, zu der Hus zuletzt gefragt hat. */
const gefragt = new Map<string, string>();
/** Kennung → wann Hus ihr Bild zuletzt holen wollte. */
const versucht = new Map<string, number>();
let gelesen: Promise<void> | null = null;

/** Nach jedem Verbinden: Vielleicht ist es ein anderes Haus, und eine App kann ersetzt sein, ohne dass sich ihr Name ändert. */
export const apps_neu_fragen = () => gefragt.clear();

/** Nur für die Tests: als hätte Hus eben erst angefangen. */
export function apps_vergessen() {
	for (const m of [zeilen, kennungen, gefragt, versucht]) m.clear();
	gelesen = null;
}

/** Einmal nach dem Start. Danach weiß Hus es selbst besser: Läse es noch einmal, während gerade ein Bild kommt, gälte wieder das Alte. */
export function apps_lesen(): Promise<void> {
	return (gelesen ??= (async () => {
		const l = await db.select({ kennung: fernsehapp.kennung, name: fernsehapp.name, art: fernsehapp.art, stand: sql<string | null>`left(md5(${fernsehapp.daten}), 8)`, geholtAm: fernsehapp.geholtAm }).from(fernsehapp);
		for (const z of l) zeilen.set(z.kennung, { kennung: z.kennung, name: z.name, bild: z.art && z.stand ? { art: z.art, stand: z.stand } : null, geholt: z.geholtAm?.getTime() ?? 0 });
	})().catch((e) => {
		gelesen = null;
		throw e;
	}));
}

const zeile_namens = (name: string): Zeile | undefined => zeilen.get(kennungen.get(name) ?? '') ?? [...zeilen.values()].find((z) => z.name === name);
/** Was davon für den Browser zählt: jeder Name auf den Fernsehern, und was gewählt ist, auch wenn es gerade keiner hat. */
export function bekannte_apps(namen: readonly string[], gewaehlt: readonly string[]): App[] {
	const da = new Map<string, App>();
	const dazu = (z: Zeile | undefined, name = z?.name) => void (z && !da.has(name!) && da.set(name!, { id: z.kennung, name: name!, ...(z.bild ? { bild: z.bild } : {}) }));
	for (const n of namen) dazu(zeile_namens(n), n);
	const auf_einem = new Set([...da.values()].map((a) => a.id));
	for (const e of gewaehlt) if (!auf_einem.has(e)) dazu(zeilen.get(e));
	return [...da.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
}

const KENNUNG = /^[A-Za-z0-9][\w.-]{0,154}$/;
/**
 * Ein Eintrag aus der Auswahl, wie er jetzt gilt. In einer Datei steht vielleicht nur der Name, gemerkt wird die Kennung. Und hat ein Anbieter
 * seine App durch eine andere ersetzt, die genauso heißt, gilt die neue: Die gewählte gibt es dann nirgends mehr.
 */
export function aufgeloest(eintrag: string, namen: readonly string[]): string {
	const auf = (n: string) => zeile_namens(n)?.kennung;
	const name = zeilen.get(eintrag)?.name;
	if (name === undefined) return auf(eintrag) ?? eintrag;
	return namen.includes(name) && !namen.some((n) => auf(n) === eintrag) ? (auf(name) ?? eintrag) : eintrag;
}

/** Für die Seite: das Bild, wie es in der Datenbank liegt. */
export async function appbild(kennung: string): Promise<{ mime: string; daten: Uint8Array } | null> {
	if (!KENNUNG.test(kennung)) return null;
	const [b] = await db.select({ mime: fernsehapp.mime, daten: fernsehapp.daten }).from(fernsehapp).where(and(eq(fernsehapp.kennung, kennung), isNotNull(fernsehapp.daten)));
	return b?.mime && b.daten ? { mime: b.mime, daten: b.daten } : null;
}

/* ------------------------------------------------------------------ */
/* Von Home Assistant: welche Apps das sind                             */
/* ------------------------------------------------------------------ */

export type Fernseher = { id: string; apps: string[] };

/** Fragt je Fernseher einmal, und wieder, sobald sich seine Liste ändert. */
export async function kennungen_lesen(l: Leitung, fernseher: Fernseher[]): Promise<void> {
	for (const f of fernseher) {
		const liste = JSON.stringify(f.apps);
		if (gefragt.get(f.id) === liste) continue;
		let r: { children?: unknown } | null;
		try {
			r = await l.frage<{ children?: unknown } | null>({ type: 'media_player/browse_media', entity_id: f.id, media_content_type: 'apps', media_content_id: 'apps' }, 10_000);
		} catch (e) {
			// Dann gelten die Namen, und beim nächsten Mal fragt Hus wieder.
			console.warn(`Hus: Die Apps auf ${f.id} ließen sich nicht lesen:`, einzeilig(grund(e)));
			continue;
		}
		for (const k of Array.isArray(r?.children) ? (r.children as { title?: unknown; media_content_id?: unknown }[]) : []) {
			const [name, kennung] = [k?.title, k?.media_content_id];
			if (typeof name !== 'string' || typeof kennung !== 'string' || !f.apps.includes(name) || !KENNUNG.test(kennung)) continue;
			kennungen.set(name, kennung);
			const z = zeilen.get(kennung);
			if (z?.name === name) continue;
			await db.insert(fernsehapp).values({ kennung, name }).onConflictDoUpdate({ target: fernsehapp.kennung, set: { name } });
			zeilen.set(kennung, z ? { ...z, name } : { kennung, name, bild: null, geholt: 0 });
		}
		// Erst jetzt: Ging beim Merken etwas schief, fragt es beim nächsten Mal wieder.
		gefragt.set(f.id, liste);
	}
}

/* ------------------------------------------------------------------ */
/* Von Apple: die Bilder                                                */
/* ------------------------------------------------------------------ */

type Bild = { art: Appbild['art']; mime: string; daten: Uint8Array };
type Treffer = { nummer: number; quadrat: string | null };

async function holen(adresse: string, ms: number, redirect: 'follow' | 'error' = 'error'): Promise<Response> {
	const r = await APPLE.abruf!(adresse, { signal: AbortSignal.timeout(ms), redirect });
	if (r.ok && r.body) return r;
	await r.body?.cancel();
	throw new Error(`${r.status} von ${new URL(adresse).host}`);
}

/** Kennung → Nummer im App Store. Wer fehlt, steht dort nicht, etwa die Einstellungen. */
async function suchen(l: string[], land: string): Promise<Map<string, Treffer>> {
	const treffer = new Map<string, Treffer>();
	for (let i = 0; i < l.length; i += JE_FRAGE) {
		const im_store = Map.groupBy(l.slice(i, i + JE_FRAGE), (k) => IM_STORE[k] ?? k);
		const r = await holen(`${SUCHE}?${new URLSearchParams({ country: land, bundleId: [...im_store.keys()].join(',') })}`, 10_000);
		// Apple nennt es JavaScript, es ist JSON.
		const { results } = JSON.parse(await r.text()) as { results?: { bundleId?: string; trackId?: number; artworkUrl512?: string }[] };
		if (!Array.isArray(results)) throw new Error('Apple antwortet anders als erwartet.');
		for (const x of results) if (Number.isSafeInteger(x.trackId)) for (const k of im_store.get(x.bundleId ?? '') ?? []) treffer.set(k, { nummer: x.trackId!, quadrat: x.artworkUrl512 ?? null });
	}
	return treffer;
}

/** Alles bis zum Dateinamen. Den hängt Hus selbst an: Apple rechnet das Bild in jede Größe und jedes Format um. */
const BASIS = /^https:\/\/is\d+-ssl\.mzstatic\.com\/image\/thumb\/[\w./%+~-]+(?=\/[^/]+$)/;
async function bild(basis: string, datei: string, art: Bild['art']): Promise<Bild> {
	const r = await holen(`${basis}/${datei}`, 10_000);
	const mime = (r.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase();
	if (!TYPEN.includes(mime) || Number(r.headers.get('content-length') ?? 0) > BILD_HOECHSTENS) {
		await r.body!.cancel();
		throw new Error(`Das ist kein Bild einer App (${mime || 'ohne Typ'}).`);
	}
	const daten = new Uint8Array(await r.arrayBuffer());
	if (!daten.length || daten.length > BILD_HOECHSTENS) throw new Error(`Ein Bild mit ${daten.length} Bytes nimmt Hus nicht.`);
	return { art, mime, daten };
}

/** Es steht ganz vorn. Den Rest der Seite, ein halbes Megabyte, liest Hus nicht. */
async function vorschaubild(r: Response): Promise<string | null> {
	const lesen = new TextDecoder();
	let text = '';
	for await (const stueck of r.body!) {
		text += lesen.decode(stueck, { stream: true });
		const meta = /<meta\b[^>]*\bproperty=["']og:image["'][^>]*>/i.exec(text)?.[0];
		if (meta) return /\bcontent=["']([^"']+)["']/i.exec(meta)?.[1].replaceAll('&amp;', '&') ?? null;
		if (text.includes('</head>') || text.length > KOPF_HOECHSTENS) return null;
	}
	return null;
}

/** `null`: Auf dem Fernseher gibt es die App bei Apple nicht, etwa weil es eine eigene ist. Dann nennt die Seite das Bild vom iPhone. */
async function breites(t: Treffer, land: string): Promise<Bild | null> {
	const basis = BASIS.exec((await vorschaubild(await holen(`${STORE}/${land.toLowerCase()}/app/id${t.nummer}?platform=tv`, 15_000, 'follow'))) ?? '')?.[0];
	return basis?.endsWith('.lsr') ? bild(basis, '640x384.webp', 'breit') : null;
}
async function quadratisches(t: Treffer): Promise<Bild | null> {
	const basis = BASIS.exec(t.quadrat ?? '')?.[0];
	return basis ? bild(basis, '512x512bb.webp', 'quadrat') : null;
}

/** Alle nacheinander, aber `ZUGLEICH` auf einmal. */
async function der_reihe_nach<T>(l: readonly T[], tun: (x: T) => Promise<void>) {
	const rest = [...l];
	await Promise.all(Array.from({ length: ZUGLEICH }, async () => {
		for (let x; (x = rest.shift()) !== undefined; ) await tun(x);
	}));
}

/** Holt, was noch fehlt oder alt ist. `land`: in welchem App Store. Wirft nicht. */
export async function bilder_holen(apps: readonly App[], land: () => Promise<string>, jetzt = Date.now()): Promise<void> {
	if (!APPLE.abruf) return;
	const dran = [...new Set(apps.map((a) => a.id))].map((id) => zeilen.get(id)).filter((z) => z !== undefined && jetzt - z.geholt >= frisch_ms(z) && jetzt - (versucht.get(z.kennung) ?? -Infinity) >= PAUSE_MS) as Zeile[];
	if (!dran.length) return;
	// Weiß Home Assistant es gerade nicht, war Apple noch nicht gefragt: Beim nächsten Mal geht es von vorn los.
	const store = await land().catch(() => null);
	if (!store) return;
	for (const { kennung } of dran) versucht.set(kennung, jetzt);
	const fehler = new Set<string>();
	const merken = (e: unknown) => void fehler.add(einzeilig(grund(e)));
	try {
		const treffer = await suchen(dran.map((z) => z.kennung), store);
		const eine = async ({ kennung }: Zeile) => {
			const t = treffer.get(kennung);
			/** Ging etwas schief, versucht es Hus später wieder, auch wenn es bis dahin schon eins hat. */
			let ganz = true;
			const oder_nichts = (e: unknown) => {
				ganz = false;
				merken(e);
				return null;
			};
			const b = t ? ((await breites(t, store).catch(oder_nichts)) ?? (await quadratisches(t).catch(oder_nichts))) : null;
			const da = zeilen.get(kennung)!;
			// Ein breites Bild weicht nur einem breiten: Baut Apple die Seite um, bleibt stehen, was Hus schon hat.
			const nehmen = b && !(da.bild?.art === 'breit' && b.art !== 'breit') ? b : null;
			if (!nehmen && !ganz) return;
			const [z] = await db
				.update(fernsehapp)
				.set({ ...(nehmen ? { art: nehmen.art, mime: nehmen.mime, daten: nehmen.daten } : {}), ...(ganz ? { geholtAm: new Date(jetzt) } : {}) })
				.where(eq(fernsehapp.kennung, kennung))
				.returning({ stand: sql<string | null>`left(md5(${fernsehapp.daten}), 8)` });
			zeilen.set(kennung, { ...zeilen.get(kennung)!, ...(nehmen && z?.stand ? { bild: { art: nehmen.art, stand: z.stand } } : {}), ...(ganz ? { geholt: jetzt } : {}) });
		};
		// Jede für sich: Nimmt die Datenbank ein Bild nicht, kommen die anderen trotzdem.
		await der_reihe_nach(dran, (z) => eine(z).catch(merken));
	} catch (e) {
		merken(e);
	}
	if (fehler.size) console.warn('Hus: Nicht alle Bilder der Apps kamen von Apple:', [...fehler].slice(0, 3).join(' | '));
}
