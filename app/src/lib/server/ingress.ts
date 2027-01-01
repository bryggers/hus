/**
 * Hus als App in Home Assistant, geöffnet über die Seitenleiste (Ingress,
 * Muster aus Styr und Pleje). Home Assistant reicht die Seite unter
 * `/api/hassio_ingress/<token>/` durch und nennt, wer davorsitzt.
 *
 * Nur aktiv, wenn `HA_INGRESS=an` UND die TCP-Gegenstelle in
 * `HA_INGRESS_VERTRAUT` steht (Standard: 172.30.32.2, der Supervisor). Ohne
 * beides werden `X-Ingress-Path` und `X-Remote-User-*` ignoriert.
 *
 * SvelteKit rechnet Pfade im Browser von selbst relativ. Hier kommt die
 * Serverseite dazu: Weiterleitungen, Cookie-Pfade, die Prüfung der Herkunft
 * und die Anmeldung.
 */
import { json } from '@sveltejs/kit';
import { count, eq, sql } from 'drizzle-orm';
import { HA_APP_SLUG, HA_INGRESS, HA_INGRESS_ANMELDUNG, HA_INGRESS_ROLLE, HA_INGRESS_VERTRAUT } from '$app/env/private';
import { ADRESSE_EINTRAGEN } from '#lib/ha_app';
import { ROLLEN, type Rolle } from '#lib/rollen';
import { nur_hier } from '#lib/zugang';
import { db } from './db';
import { benutzer, type Benutzer } from './db/schema';
import { anzeige_zuruecksetzen } from './einstellung';
import { einzeilig } from './log';

/** Dieselbe Advisory-Sperre wie in konten.ts („hus!“). */
const ERSTES_KONTO = 0x68757321;

export type IngressKonfig = { aktiv: boolean; vertraut: string[]; anmeldung: 'eingeladen' | 'alle'; rolle: Rolle };
export type HaBenutzer = {
	id: string;
	benutzername: string;
	anzeigename: string;
	/** Darf in Home Assistant nur zusehen. `false` auch, wenn der Supervisor die Gruppen nicht nennt (vor 2026.11). */
	nur_lesen: boolean;
};

let konfig_override: IngressKonfig | undefined;
let origin_override: string | null | undefined;

/** `::ffff:172.30.32.2` ist dieselbe Adresse wie `172.30.32.2`. */
const ip_glatt = (ip: string) => ip.trim().replace(/^::ffff:/i, '').toLowerCase();

export function ingress_konfig(): IngressKonfig {
	return (
		konfig_override ?? {
			aktiv: HA_INGRESS === 'an',
			vertraut: (HA_INGRESS_VERTRAUT ?? ['172.30.32.2']).map(ip_glatt),
			anmeldung: HA_INGRESS_ANMELDUNG ?? 'eingeladen',
			rolle: HA_INGRESS_ROLLE ?? 'alles'
		}
	);
}

/** Ob sich außerdem ein Link weitergeben lässt, ändert nichts am Zugang über die Seitenleiste. */
export function einlass_hinweis(ort: 'hier' | 'dort') {
	const k = ingress_konfig();
	if (!k.aktiv) return null;
	if (k.anmeldung === 'eingeladen') return ort === 'hier' ? 'Wer Hus in Home Assistant öffnet, steht danach hier oben unter „Möchte herein“.' : 'Wer Hus in Home Assistant öffnet, steht danach dort zum Zulassen';
	return `Wer in Home Assistant schalten darf, bekommt beim ersten Öffnen von Hus sofort die Rolle „${ROLLEN[k.rolle].name}“. Das änderst du in den Optionen der App.`;
}

/** Für Tests. */
export function ingress_konfig_setzen(k: Partial<IngressKonfig> | undefined) {
	konfig_override = k && { aktiv: true, anmeldung: 'eingeladen', rolle: 'alles', ...k, vertraut: (k.vertraut ?? ['172.30.32.2']).map(ip_glatt) };
}
/** Für Tests: `undefined` stellt `process.env.ORIGIN` wieder her. */
export function direkte_origin_setzen(origin: string | null | undefined) {
	origin_override = origin;
}

/** `ORIGIN`, die Adresse für Browser. `null`, wenn es keine gibt, dann ist Hus nur über Home Assistant erreichbar. */
export function direkte_origin_lesen(): string | null {
	const roh = origin_override !== undefined ? origin_override : process.env.ORIGIN;
	try {
		const u = new URL((roh ?? '').trim());
		return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : null;
	} catch {
		return null;
	}
}

/** Seite von Hus in Home Assistant, wenn es dort als App läuft. */
export const ha_seitenpfad = () => (HA_APP_SLUG ? `/app/${HA_APP_SLUG}` : null);

/* ------------------------------------------------------------------ */
/* Anfragen                                                            */
/* ------------------------------------------------------------------ */

export const ist_vertraute_ip = (ip: string | null, vertraut: readonly string[]) => !!ip && vertraut.includes(ip_glatt(ip));

/**
 * Die echte Gegenstelle, direkt vom Socket: Ein gesetztes
 * `ADDRESS_HEADER=x-forwarded-for` taugt sonst zum Fälschen der Adresse des
 * Supervisors. Trennt die Gegenseite sofort wieder, hat der Socket keine Adresse
 * mehr, und dann ist sie unbekannt. `getClientAddress()` nur für Tests und
 * `npm run dev`, wo es keinen Socket gibt.
 */
export function peer_ip_lesen(event: { platform?: unknown; getClientAddress?: () => string }): string | null {
	const { req } = (event.platform ?? {}) as { req?: { socket?: { remoteAddress?: string } } };
	if (req) return req.socket?.remoteAddress ?? null;
	try {
		return event.getClientAddress?.() ?? null;
	} catch {
		return null;
	}
}

/** `/api/hassio_ingress/abc123` ohne Schrägstrich am Ende, oder `''`. Fremde Adressen und Sonderzeichen fallen weg. */
export function ingress_pfad_pruefen(roh: string | null | undefined): string {
	const p = (roh ?? '').trim().replace(/\/+$/, '');
	return /^\/(?!\/)[\w./~-]+$/.test(p) && !p.includes('..') && !p.includes('//') ? p : '';
}

export function ha_benutzer_lesen(headers: Headers): HaBenutzer | null {
	/** Home Assistant schickt UTF-8, Node liest Kopfzeilen als Latin-1: Aus „Jörg“ wurde „JÃ¶rg“. */
	const lies = (n: string) => {
		const roh = headers.get(n) ?? '';
		const t = Buffer.from(roh, 'latin1').toString('utf8');
		return (t.includes('\ufffd') ? roh : t).trim();
	};
	const id = lies('x-remote-user-id');
	if (!id || id.length > 128) return null;
	const name = lies('x-remote-user-name') || id;
	const gruppen = lies('x-remote-user-groups').split(',').map((g) => g.trim()).filter(Boolean);
	return {
		id,
		benutzername: name.slice(0, 60),
		anzeigename: (lies('x-remote-user-display-name') || name).slice(0, 60),
		nur_lesen: gruppen.length > 0 && gruppen.every((g) => g === 'system-read-only')
	};
}

/**
 * Schreibende Anfragen nur von der eigenen Seite. SvelteKit prüft das nur für
 * Formulare; hier hängen Licht und Schloss daran, also gilt es für alles.
 * Gibt die Herkunft zurück, unter der die Seite im Browser wirklich steht
 * (dort gilt auch ein Passkey), oder `null`.
 *
 * Hinter Ingress ist das die Adresse von Home Assistant, auch wenn `ORIGIN`
 * eine andere für den direkten Weg nennt. Sagt der Browser selbst, dass es
 * dieselbe Seite ist (`Sec-Fetch-Site`, nur über https und auf localhost), genügt
 * das: Manche Proxys nennen Home Assistant nur einen inneren Namen. Sonst zählt der
 * Host, den Home Assistant weitergibt. Lässt ein Proxy den Port weg, wie nginx mit
 * `$host`, genügt der Name.
 */
export function herkunft_pruefen(request: Request, url: URL, basis: string): string | null {
	const herkunft = request.headers.get('origin');
	if (!herkunft) return null;
	if (!basis) return herkunft === url.origin ? herkunft : null;
	let h: URL;
	try {
		h = new URL(herkunft);
	} catch {
		return null;
	}
	if (h.origin !== herkunft || (h.protocol !== 'http:' && h.protocol !== 'https:')) return null;
	const sagt_der_browser = request.headers.get('sec-fetch-site');
	if (sagt_der_browser === 'same-origin') return herkunft;
	const erstes = (name: string) => request.headers.get(name)?.split(',', 1)[0].trim().toLowerCase() || undefined;
	const host = erstes('x-forwarded-host') ?? erstes('host');
	if (h.host !== host && !(sagt_der_browser === null && h.hostname === host)) return null;
	// Nur http → https ist erlaubt: Steht TLS vor Home Assistant, weiß es davon oft nichts.
	return erstes('x-forwarded-proto') === 'https' && h.protocol !== 'https:' ? null : herkunft;
}

/** Was schon im Log steht. Sonst schriebe jeder Tipp eine Zeile, und wer will, das Log voll. */
const gemeldet = new Set<string>();

/**
 * Die Antwort auf eine schreibende Anfrage, die `herkunft_pruefen()` nicht durchlässt. Fremd ist die Seite dahinter selten: Meist öffnet
 * jemand Hus unter der Adresse des Servers und `ORIGIN` nennt eine andere, oder er kommt nach einem Umzug über das alte Lesezeichen, sieht
 * dort alles und kann nichts schalten. Dann steht dabei, wo es weitergeht. Das sagt der Server und nicht die Seite: Lag sie beim Umzug
 * schon offen, kennt nur er die neue Adresse. Als Ergebnis einer Formular-Aktion steht der Satz da, wo auch andere Fehler stehen.
 */
export function anfrage_ablehnen(request: Request, weg: string, basis: string): Response {
	const hier = request.headers.get('origin');
	const eigene = direkte_origin_lesen();
	const von = einzeilig(hier ?? 'einer Seite, die sich nicht nennt (Origin fehlt)', 100);
	if (gemeldet.size < 20 && !gemeldet.has(von)) {
		gemeldet.add(von);
		console.warn(`Hus: Anfrage von ${von} abgelehnt. ${basis ? `Home Assistant nennt ${einzeilig(request.headers.get('x-forwarded-host') ?? 'keinen Namen', 100)}.` : `Eingestellt ist ${eigene ?? 'keine Adresse'} (ORIGIN).`}`);
	}
	const fremd = !hier || hier === 'null' || ['cross-site', 'same-site'].includes(request.headers.get('sec-fetch-site') ?? '');
	let fehler: string | null = null;
	// In der Seitenleiste gehört die Adresse zu Home Assistant.
	if (!fremd && !basis && hier !== eigene) {
		// localhost aus der Vorlage führt nur am Server selbst ans Ziel.
		const erreichbar = eigene && (!nur_hier(eigene) || nur_hier(hier)) ? eigene : null;
		// Vor der Anmeldung steht auf der Seite schon, was zu tun ist (AdressHinweis.svelte).
		const weiter = /^\/(einrichten|anmelden|einladung|passwort)(\/|$)/.test(weg) ? '' : erreichbar ? ` Öffne ${erreichbar}.` : ` ${HA_APP_SLUG ? ADRESSE_EINTRAGEN : 'Trag sie auf dem Server als ORIGIN ein.'}`;
		fehler = `Unter dieser Adresse nimmt Hus nichts an.${weiter}`;
	}
	const text = fehler ?? 'Diese Anfrage kommt von einer fremden Seite.';
	// Der Browser hat selbst abgeschickt, bevor das Skript da war.
	if (request.headers.get('accept')?.includes('text/html')) return new Response(text, { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' } });
	// `data` so verpackt, wie SvelteKit das Ergebnis einer Aktion verschickt.
	return json(fehler ? { type: 'failure', status: 403, data: JSON.stringify([{ fehler: 1 }, fehler]), fehler } : { fehler: text }, { status: 403 });
}

/** Womit die Seite im Browser gerade läuft, für Links und Passkeys. Bei lesenden Anfragen gibt es keinen `Origin`. */
export function seite_im_browser(request: Request, url: URL, basis: string): string {
	if (!basis) return url.origin;
	const erstes = (name: string) => request.headers.get(name)?.split(',', 1)[0].trim();
	const host = erstes('x-forwarded-host') || erstes('host');
	return host ? `${erstes('x-forwarded-proto') === 'https' ? 'https' : 'http'}://${host}` : url.origin;
}

/* ------------------------------------------------------------------ */
/* Anmelden                                                            */
/* ------------------------------------------------------------------ */

/**
 * Wer in Home Assistant angemeldet ist, ist es auch hier. Das erste Konto
 * entsteht immer, weitere mit `HA_INGRESS_ANMELDUNG=alle`. Sonst merkt sich Hus,
 * wer gern hineinmöchte, und jemand lässt ihn unter Einstellungen › Personen
 * zu: Die Zeile steht so lange als entfernt da, ohne dass er je hier war.
 *
 * Wer in Home Assistant nur lesen darf, kommt nicht herein: Hus schaltet mit
 * eigenem Zugang, und damit dürfte er plötzlich mehr als dort.
 */
export async function ha_benutzer_zulassen(ha: HaBenutzer, k = ingress_konfig()): Promise<Benutzer | null> {
	if (ha.nur_lesen) return null;
	const suchen = async (v: Pick<typeof db, 'select'>) => (await v.select().from(benutzer).where(eq(benutzer.haBenutzerId, ha.id)).limit(1))[0] as Benutzer | undefined;
	const da = await suchen(db);
	if (da?.entferntAm) return null;
	if (da) {
		// Jeder Abruf einer Seite kommt hier vorbei: nur schreiben, wenn es etwas zu schreiben gibt.
		if ((da.rolle === 'anzeige' || da.anzeigename === ha.anzeigename) && Date.now() - (da.zuletztGesehenAm?.getTime() ?? 0) < 3_600_000) return da;
		// Lässt sich das nicht vermerken, etwa auf voller Platte, gehört die Person trotzdem dazu.
		const [b] = await db.update(benutzer).set({ ...(da.rolle !== 'anzeige' && { anzeigename: ha.anzeigename }), zuletztGesehenAm: new Date() }).where(eq(benutzer.id, da.id)).returning().catch(() => [da]);
		return b ?? null;
	}
	return db.transaction(async (tx) => {
		await tx.execute(sql`select pg_advisory_xact_lock(${ERSTES_KONTO})`);
		const inzwischen = await suchen(tx);
		if (inzwischen) return inzwischen.entferntAm ? null : inzwischen;
		const [{ n }] = await tx.select({ n: count() }).from(benutzer);
		const darf = n === 0 || k.anmeldung === 'alle';
		const [b] = await tx
			.insert(benutzer)
			.values({
				haBenutzerId: ha.id,
				benutzername: ha.benutzername,
				anzeigename: ha.anzeigename,
				// Das erste Konto richtet Hus ein, das kann kein Kind sein.
				rolle: n === 0 ? 'alles' : k.rolle,
				...(darf ? { zuletztGesehenAm: new Date() } : { entferntAm: new Date() })
			})
			.returning();
		if (b.rolle === 'anzeige') await anzeige_zuruecksetzen(tx, b.id);
		console.log(`[ingress] ${ha.benutzername} ${darf ? 'hat jetzt ein Konto' : 'möchte herein und wartet unter Einstellungen › Personen'}.`);
		return darf ? b : null;
	});
}

/* ------------------------------------------------------------------ */
/* Antworten                                                           */
/* ------------------------------------------------------------------ */

/** Setzt `basis` vor einen Pfad der App (`/jetzt` → `/api/hassio_ingress/…/jetzt`). */
export function pfad_mit_basis(basis: string, ziel: string): string {
	if (!basis || !ziel.startsWith('/') || ziel.startsWith('//')) return ziel;
	return ziel === basis || ziel.startsWith(`${basis}/`) || ziel.startsWith(`${basis}?`) ? ziel : `${basis}${ziel}`;
}

/** `Path=/` gälte in Home Assistant für alles. */
export function set_cookie_mit_basis(kopf: string, basis: string): string {
	if (!/;\s*path=/i.test(kopf)) return `${kopf}; Path=${basis}/`;
	return kopf.replace(/(;\s*path=)([^;]*)/i, (_, vorn: string, wert: string) => {
		const p = wert.trim() || '/';
		return `${vorn}${p === basis || p.startsWith(`${basis}/`) ? p : `${basis}${p.startsWith('/') ? p : `/${p}`}`}`;
	});
}

/**
 * Weiterleitungen, Cookies und das JSON, mit dem SvelteKit seinem Browserteil
 * eine Weiterleitung nennt, bekommen den Pfad davor. Alles andere, auch die
 * Ereignisströme, bleibt, wie es ist.
 */
export async function antwort_fuer_ingress(antwort: Response, basis: string, aktion_oder_daten: boolean): Promise<Response> {
	const wohin = antwort.headers.get('location');
	const cookies = antwort.headers.getSetCookie();
	const json = aktion_oder_daten && (antwort.headers.get('content-type') ?? '').includes('application/json');
	if (!wohin && !cookies.length && !json) return antwort;

	const headers = new Headers(antwort.headers);
	if (wohin) headers.set('location', pfad_mit_basis(basis, wohin));
	if (cookies.length) {
		headers.delete('set-cookie');
		for (const c of cookies) headers.append('set-cookie', set_cookie_mit_basis(c, basis));
	}
	let body: BodyInit | null = antwort.body;
	if (json) {
		const text = await antwort.text();
		body = text;
		try {
			const d = JSON.parse(text) as { location?: unknown };
			if (d && typeof d.location === 'string') {
				body = JSON.stringify({ ...d, location: pfad_mit_basis(basis, d.location) });
				headers.delete('content-length');
			}
		} catch {
			// kein JSON zum Umschreiben
		}
	}
	return new Response(body, { status: antwort.status, statusText: antwort.statusText, headers });
}

/** Adresse eines Links für eine andere Person. Die von Ingress gilt nur für die eigene Sitzung; ohne `ORIGIN` gibt es dann keine. */
export const link_fuer_andere = (weg: string, url: URL, basis: string): string | null => {
	const o = basis ? direkte_origin_lesen() : url.origin;
	return o && `${o}${weg}`;
};
