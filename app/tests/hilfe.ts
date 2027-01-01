import { sql } from 'drizzle-orm';
import type { Geraet, Haus, Raum } from '#lib/haus';
import { LEER } from '#lib/haus';
import { db } from '#lib/server/db';
import { benutzer, type Benutzer } from '#lib/server/db/schema';
import { AUFTRAG_KOPF, GILT_MS, zettel_schreiben } from '#lib/reihenfolge';
import { serverzeit } from '#lib/server/live';
import { handle } from '../src/hooks.server';
import { echte_arbeit, unterwegs } from './gestellte_zeit';

/** Leert alle Tabellen. */
export async function leeren() {
	await db.execute(sql`truncate table haushalt, benutzer, benutzer_bild, sitzung, einladung, passwort_link, passkey, api_schluessel, einstellung, zugang, anmeldung, raum, geraet, ablauf, kennung, protokoll, fernsehapp restart identity cascade`);
}

export async function person(name = 'Anna', werte: Partial<typeof benutzer.$inferInsert> = {}): Promise<Benutzer> {
	const [b] = await db.insert(benutzer).values({ benutzername: name.toLowerCase(), anzeigename: name, oidcIssuer: 'https://sso.test/', oidcSub: `sub-${name}`, ...werte }).returning();
	return b;
}

/* ---------- Ein Haus aus wenigen Zeilen ---------- */

export const g = (id: string, art: Geraet['art'], werte: Partial<Geraet> = {}): Geraet => ({ id, art, name: id, lang: id, raum: null, symbol: '', rang: 100, weg: false, seit: 0, ...werte });
export const r = (id: string, werte: Partial<Raum> = {}): Raum => ({ id, name: id, etage: 'eg', rang: 100, gross: false, temperatur: null, feuchte: null, ...werte });
export const h = (geraete: Geraet[], raeume: Raum[] = [], werte: Partial<Haus> = {}): Haus => ({ ...LEER, leitung: 'ja', geraete: Object.fromEntries(geraete.map((x) => [x.id, mit_kontakt(x, geraete)])), raeume, ...werte });
/** Wie der Server es tut (ha/modell.ts): Schloss und Rollladen sagen selbst, wie es um ihre Tür steht. */
function mit_kontakt(x: Geraet, alle: Geraet[]): Geraet {
	if (!x.tuer || x.kontakt) return x;
	const t = alle.find((y) => y.id === x.tuer);
	const [name, stand] = [t?.lang ?? x.tuer, (!t?.weg && t?.stand) || null];
	return { ...x, kontakt: { name, stand, seit: t?.seit ?? 0, ...(stand ? {} : { fehlt: name }) } };
}

/* ---------- Ein Aufruf durch hooks.server.ts ---------- */

type Modul = Record<string, unknown>;
/** Ein Weg mit Platzhaltern (`[id]`, `[...rest]`) als Muster. */
const muster = (datei: string, ende: string) => {
	const namen: string[] = [];
	const m = datei.replace('../src/routes', '').replace(ende, '').replace(/\[(\.\.\.)?(\w+)\]/g, (_, rest: string | undefined, n: string) => (namen.push(n), rest ? '(.+)' : '([^/]+)'));
	return { regel: new RegExp(`^${m || '/'}$`), namen };
};
const einlesen = (l: Record<string, () => Promise<Modul>>, ende: string) => Object.entries(l).map(([datei, laden]) => ({ ...muster(datei, ende), laden: () => echte_arbeit(laden()) }));
const wege = einlesen(import.meta.glob<Modul>('../src/routes/**/+server.ts'), '/+server.ts');
const seiten = einlesen(import.meta.glob<Modul>('../src/routes/**/+page.server.ts'), '/+page.server.ts');
/** Rahmen über einer Seite, deren Daten mit in ihre gehen. Nicht der ganz oben: Der bringt das ganze Haus mit, das ist hier nie gemeint. */
const rahmen = Object.entries(import.meta.glob<Modul>(['../src/routes/*/+layout.server.ts', '../src/routes/*/**/+layout.server.ts'])).map(([datei, laden]) => ({ weg: datei.replace('../src/routes', '').replace('/+layout.server.ts', ''), laden: () => echte_arbeit(laden()) }));
/** Welchen Weg SvelteKit nähme. Es dekodiert den Pfad vorher, `/%61pi/…` ist also derselbe. */
const weg_ids = Object.keys({ ...import.meta.glob('../src/routes/**/+server.ts'), ...import.meta.glob('../src/routes/**/+page.svelte') }).map((datei) => {
	const ende = datei.endsWith('.svelte') ? '/+page.svelte' : '/+server.ts';
	return { id: datei.replace('../src/routes', '').replace(ende, '') || '/', regel: muster(datei, ende).regel };
});
const entziffert = (pfad: string) => pfad.split('%25').map(decodeURI).join('%25');

type Optionen = {
	body?: unknown;
	/** Eine Formular-Aktion der Seite statt eines Wegs: `aktion: 'person_einladen'`. */
	aktion?: string;
	felder?: Record<string, string | Blob>;
	kopf?: Record<string, string>;
	cookies?: Record<string, string>;
	herkunft?: string | null;
	/** `null`: An `/schalten` ohne Zettel, wie von einer Seite von vor dem Update. Sonst hängt hier einer dran, wie bei jeder offenen Seite. */
	zettel?: null;
	/** Von welcher Adresse die Anfrage kommt. */
	von?: string;
	/** Erfährt, welche Cookies die Antwort setzt. */
	cookie_gesetzt?: (name: string, wert: string) => void;
	basis?: string;
	/**
	 * Nur die Daten, wie SvelteKit sie beim Wechseln der Seite holt (`/__data.json`). Der Browser sagt dabei
	 * selbst, welche Teile er noch hat. Wer fragt, bekommt also auch den Rahmen ohne die Seite, oder umgekehrt.
	 */
	daten?: 'alle' | 'rahmen' | 'seite';
	/** Der Inhalt der Seite, bevor hooks.server.ts die Platzhalter ersetzt. */
	html?: string;
};

let tipps = 0;
export async function rufen(method: string, pfad: string, o: Optionen = {}) {
	const url = new URL(pfad, o.basis ?? 'https://hus.test');
	const headers = new Headers(o.kopf);
	if ((pfad === '/schalten' || pfad === '/wand/schalten') && o.zettel !== null && !headers.has(AUFTRAG_KOPF)) headers.set(AUFTRAG_KOPF, zettel_schreiben({ seite: 'offene-seite', nr: ++tipps, bis: serverzeit() + GILT_MS }));
	if (o.herkunft !== null) headers.set('origin', o.herkunft ?? url.origin);
	let body: BodyInit | undefined;
	if (o.felder || o.aktion) {
		body = new FormData();
		for (const [k, w] of Object.entries(o.felder ?? {})) (body as FormData).set(k, w);
		headers.set('x-sveltekit-action', 'true');
	} else if (o.body instanceof ReadableStream) {
		// Der Inhalt kommt nach und nach.
		headers.set('content-type', 'application/json');
		body = o.body;
	} else if (o.body !== undefined) {
		headers.set('content-type', 'application/json');
		body = JSON.stringify(o.body);
	}
	const request = new Request(url, { method, headers, body, ...(body instanceof ReadableStream ? { duplex: 'half' } : {}) } as RequestInit);
	const jar = new Map(Object.entries(o.cookies ?? {}));
	await unterwegs();
	const event = {
		request,
		url,
		locals: {} as App.Locals,
		params: {} as Record<string, string>,
		route: { id: weg_ids.find((w) => w.regel.test(entziffert(url.pathname)))?.id ?? null },
		isDataRequest: !!o.daten,
		cookies: { get: (n: string) => jar.get(n), set: (n: string, w: string) => (o.cookie_gesetzt?.(n, w), jar.set(n, w)), delete: (n: string) => jar.delete(n) },
		setHeaders: () => {},
		getClientAddress: () => o.von ?? '127.0.0.1'
	};
	const treffer = <T extends { regel: RegExp; namen: string[] }>(l: T[], p: string) => {
		for (const w of l) {
			const m = w.regel.exec(p);
			if (m) return Object.assign(event.params, Object.fromEntries(w.namen.map((n, i) => [n, decodeURIComponent(m[i + 1])]))) && w;
		}
		return undefined;
	};
	/** Was `load` oder eine Aktion zurückgab. */
	let ergebnis: any;
	const antwort = await (async () => handle({
		event: event as never,
		resolve: (async (e: typeof event, wie?: { transformPageChunk?: (x: { html: string }) => string }) => {
			const w = treffer(o.aktion ? [] : wege, entziffert(e.url.pathname));
			if (w) {
				const f = (await w.laden())[method] as ((e: unknown) => Promise<Response>) | undefined;
				return f ? f(e) : new Response(null, { status: 405 });
			}
			const s = treffer(seiten, entziffert(e.url.pathname));
			const modul = s && ((await s.laden()) as { load?: (e: unknown) => unknown; actions?: Record<string, (e: unknown) => unknown> });
			if (o.aktion) {
				const r = (await modul!.actions![o.aktion](e)) as { status?: number; data?: unknown };
				ergebnis = r && typeof r.status === 'number' && 'data' in r ? r.data : r;
				return new Response(null, { status: r && typeof r.status === 'number' && 'data' in r ? r.status : 200 });
			}
			const mit = { ...e, depends: () => undefined };
			const davor = [];
			if (o.daten !== 'seite') for (const r of rahmen) if (`${entziffert(e.url.pathname)}/`.startsWith(`${r.weg}/`)) davor.push(await ((await r.laden()) as { load: (e: unknown) => unknown }).load(mit));
			ergebnis = o.daten === 'rahmen' ? undefined : await modul?.load?.(mit);
			if (davor.length) ergebnis = Object.assign({}, ...davor, ergebnis);
			return new Response(o.html === undefined ? 'Seite' : (wie?.transformPageChunk?.({ html: o.html }) ?? o.html), { headers: { 'x-benutzer': encodeURIComponent(e.locals.benutzer?.anzeigename ?? '') } });
		}) as never
	}))().catch((x: { status?: number; location?: string }) => {
		// `redirect()` wirft; SvelteKit macht daraus die Antwort.
		if (x?.location) return new Response(null, { status: x.status, headers: { location: x.location } });
		throw x;
	});
	const json = antwort.headers.get('content-type')?.includes('json') ? ((await antwort.json()) as any) : null;
	return { status: antwort.status, kopf: antwort.headers, cookies: jar, daten: json ?? ergebnis ?? null, antwort };
}

/** Liest einen Ereignisstrom mit und sammelt, was kommt. */
export function mithoeren(antwort: Response) {
	const leser = antwort.body!.pipeThrough(new TextDecoderStream()).getReader();
	const ereignisse: { art: string; daten: any }[] = [];
	const stand = { zu: false };
	void (async () => {
		let rest = '';
		for (;;) {
			const { value, done } = await leser.read().catch(() => ({ value: undefined, done: true }));
			if (done) break;
			rest += value;
			const teile = rest.split('\n\n');
			rest = teile.pop()!;
			for (const t of teile) {
				const art = /^event: (.*)$/m.exec(t)?.[1];
				if (art) ereignisse.push({ art, daten: JSON.parse(/^data: (.*)$/m.exec(t)?.[1] ?? 'null') });
			}
		}
		stand.zu = true;
	})();
	return { ereignisse, stand, von: (art: string) => ereignisse.filter((e) => e.art === art).map((e) => e.daten), schliessen: () => leser.cancel() };
}

/**
 * Läuft ab dem Aufruf und nennt, wie lange seitdem gerechnet wurde, in Millisekunden. Wie lange es auf der Uhr dauert, hängt daran, was
 * der Rechner sonst noch zu tun hat, und sagt nichts über Hus.
 */
export function rechenzeit(): () => number {
	const davor = process.threadCpuUsage();
	return () => (({ user, system }) => (user + system) / 1000)(process.threadCpuUsage(davor));
}

/**
 * Warten, bis etwas stimmt, höchstens `ms`. Gezählt wird, wie oft dieser Prozess drankam: Hat der Rechner viel zu tun, kommt auch Hus
 * seltener dran, und mit der Uhr hieße das „nicht eingetreten“.
 */
export async function bis(wahr: () => boolean | Promise<boolean>, ms = 10_000) {
	for (let n = 0; !(await wahr()); n++) {
		if (n * 10 > ms) throw new Error('Das ist nicht eingetreten.');
		await new Promise((f) => setTimeout(f, 10));
	}
}

/** Dasselbe für eine Erwartung. Tritt sie nicht ein, steht da, was stattdessen war. */
export async function bald<T>(erwartung: () => T | Promise<T>, ms = 10_000): Promise<T> {
	for (let n = 0; ; n++) {
		try {
			return await erwartung();
		} catch (e) {
			if (n * 10 > ms) throw e;
		}
		await new Promise((f) => setTimeout(f, 10));
	}
}
