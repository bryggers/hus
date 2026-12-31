/**
 * Mitteilungen aufs Handy (Web Push), aus Vink. Sie gehen an jedes Gerät, auf dem
 * eine Person sie unter Einstellungen › Konto eingeschaltet hat. Ein- und
 * ausgeschaltet wird in push_geraet.ts, was sie sagen, steht in fertig.ts und abwesend.ts.
 *
 * Nichts hier wirft nach außen: Nur weil ein Push-Dienst gerade nicht antwortet,
 * darf nichts anderes scheitern.
 */
import { Agent } from 'node:https';
import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import { sendNotification, setVapidDetails, WebPushError } from 'web-push';
import { VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, VAPID_SUBJECT } from '$app/env/private';
import { zu_hause } from '#lib/zugang';
import { db } from './db';
import { benutzer, pushAnmeldung, type PushAnmeldung } from './db/schema';
import { ausgesperrt } from './gaeste';
import { einzeilig, grund } from './log';
import { erledigt, fertig, gemeldet, geraet_weg, wo_sie_steht, type Fertig } from './zuletzt';

const PROJEKT = 'https://github.com/bryggers/hus';
/** Als Kontakt gilt eine E-Mail-Adresse mit `mailto:` oder eine Adresse mit https (RFC 8292). Namen, die es nur zu Hause gibt, lehnt Apple ab, und mit ihnen jede Mitteilung. */
function taugt(k: string): boolean {
	const host = /^mailto:[^\s<>@]+@([^\s<>@]+\.[^\s<>@.]+)$/i.exec(k)?.[1] ?? (/^https:\/\/\S+$/i.test(k) && URL.canParse(k) ? new URL(k).hostname : null);
	return host !== null && !zu_hause(host);
}

/**
 * Der Kontakt für den Push-Dienst. Mit einem, den er nicht nimmt, scheiterte jede Mitteilung: Eine reine
 * E-Mail-Adresse bekommt `mailto:` davor, statt allem anderen gilt die Projektseite.
 */
function kontakt(angabe: string): string {
	const k = /^[^\s:<>@]+@[^\s:<>@]+$/.test(angabe) ? `mailto:${angabe}` : angabe;
	if (taugt(k)) return k;
	console.warn(`[push] VAPID_SUBJECT taugt nicht als Kontakt für den Push-Dienst, es gilt ${PROJEKT}. Gebraucht wird eine E-Mail-Adresse oder eine Adresse mit https, die es nicht nur zu Hause gibt.`);
	return PROJEKT;
}

let brauchbar: boolean | undefined;
/** Kann Hus Mitteilungen schicken? Ohne alle drei Werte nicht, und mit unbrauchbaren Schlüsseln auch nicht. Warum, steht dann einmal im Log. */
export function push_bereit(): boolean {
	if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) return false;
	if (brauchbar === undefined) {
		try {
			setVapidDetails(kontakt(VAPID_SUBJECT), VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
			brauchbar = true;
		} catch (f) {
			console.error('[push] Die VAPID-Werte sind unbrauchbar, es gibt keine Mitteilungen:', grund(f));
			brauchbar = false;
		}
	}
	return brauchbar;
}

export type Mitteilung = {
	titel: string;
	text?: string;
	/** Was stattdessen dasteht, wenn sie erst nach `ab` (Sekunden) ankommt, etwa nach einem Flug: Das Handy schreibt nur dazu, wann sie ankam. */
	spaet?: { ab: number; text: string };
	/** Wohin ein Tipp führt, eine Seite von Hus. Sonst „Jetzt“. */
	pfad?: string;
	/** Gleiche Marke ersetzt die vorige: Von einer Waschmaschine steht nur die letzte Ladung da. */
	marke?: string;
	/** So lange versucht es der Push-Dienst, wenn das Gerät kein Netz hat. Sonst zwölf. */
	stunden?: number;
	/** Der Push-Dienst soll nicht warten, auch wenn das Gerät Strom spart. */
	eilig?: true;
};

/** An wie viele Geräte es gehen sollte und wie viele es bekamen. `ungewiss`: Der Push-Dienst antwortete nicht zu Ende, vielleicht hat er sie. Noch einmal geschickt käme sie dann zweimal. `abgelehnt`: Er will sie nicht, auch in einer Minute nicht. */
export type Versand = { geraete: number; angekommen: number; ungewiss: number; abgelehnt?: number };
type Ausgang = 'angekommen' | 'unerreichbar' | 'abgelehnt' | 'ungewiss';

/**
 * Danach gilt der Push-Dienst als verstummt. Reißt die Verbindung mitten in seiner
 * Antwort ab, meldet `web-push` nie wieder etwas, auch sein eigenes `timeout` greift
 * dann nicht, und wer darauf wartet, wartet für immer.
 */
const GEDULD_MS = 8000;
/** So lange bis zum zweiten Versuch, wenn der Push-Dienst nur kurz nicht konnte. */
const PAUSE_MS = 500;

/** Merkt sich, ob die Verbindung stand. Ohne ging sicher nichts hinaus, danach hat der Push-Dienst sie vielleicht, auch wenn er nicht antwortet. Eine Leitung je Versuch, keine alte. */
class Leitung extends Agent {
	stand = false;
	override createConnection(...a: Parameters<Agent['createConnection']>) {
		const s = super.createConnection(...a);
		s?.once('secureConnect', () => (this.stand = true));
		return s;
	}
}

/** Bricht es ab, ist der Fehler ein `Ungewiss`, wenn sie vielleicht trotzdem ankam. */
class Ungewiss extends Error {}
type Wie = { stunden: number; eilig?: true };
async function senden(g: PushAnmeldung, inhalt: string, { stunden, eilig }: Wie): Promise<void> {
	let uhr: ReturnType<typeof setTimeout> | undefined;
	const zu_lange = new Promise<never>((_, nein) => (uhr = setTimeout(() => nein(new Error('Der Push-Dienst antwortet nicht.')), GEDULD_MS)));
	const agent = new Leitung({ keepAlive: false });
	const antwort = sendNotification(
		{ endpoint: g.endpunkt, keys: { p256dh: g.p256dh, auth: g.auth } },
		inhalt,
		{ timeout: GEDULD_MS, TTL: Math.round(stunden * 3600), urgency: eilig ? 'high' : 'normal', agent }
	);
	try {
		await Promise.race([antwort, zu_lange]);
	} catch (f) {
		if (f instanceof WebPushError || !agent.stand) throw f;
		throw new Ungewiss(grund(f), { cause: f });
	} finally {
		clearTimeout(uhr);
		agent.destroy();
	}
}

/** Überlastet, gestört oder keine Verbindung: Gleich noch einmal, dann geht es meist. Wer lange gar nicht antwortet, hat schon genug aufgehalten. */
const nur_kurz = (f: unknown) => (f instanceof WebPushError ? f.statusCode === 429 || f.statusCode >= 500 : typeof (f as { code?: unknown } | null)?.code === 'string');

async function an_geraet(g: PushAnmeldung, m: Fertig, wie: Wie): Promise<Ausgang> {
	const aendern = (werte: Partial<PushAnmeldung>) => db.update(pushAnmeldung).set(werte).where(eq(pushAnmeldung.id, g.id)).catch(() => undefined);
	try {
		await senden(g, m.inhalt, wie).catch(async (f) => {
			if (!nur_kurz(f)) throw f;
			await new Promise((weiter) => setTimeout(weiter, PAUSE_MS));
			await senden(g, m.inhalt, wie);
		});
	} catch (f) {
		const code = f instanceof WebPushError ? f.statusCode : 0;
		const wer = g.geraetename ?? g.id;
		if (code === 404 || code === 410) {
			// Vom Home-Bildschirm geworfen oder vom Browser aufgeräumt.
			await db.delete(pushAnmeldung).where(eq(pushAnmeldung.id, g.id)).catch(() => undefined);
			geraet_weg(g.endpunkt);
			console.warn(`[push] ${wer} ist beim Push-Dienst abgemeldet und bekommt nichts mehr.`);
			return 'abgelehnt';
		}
		const warum = einzeilig(f instanceof WebPushError ? `HTTP ${code} ${f.body ?? ''}`.trim() : grund(f), 200);
		// Dieselbe Störung einmal, nicht bei jedem Versuch.
		if (g.letzterFehler !== warum) console.error(`[push] An ${wer} nicht zugestellt: ${warum}`);
		await aendern({ letzterFehler: warum });
		return f instanceof Ungewiss ? 'ungewiss' : f instanceof WebPushError && !nur_kurz(f) ? 'abgelehnt' : 'unerreichbar';
	}
	gemeldet(g.endpunkt, m);
	// Angekommen ist angekommen, auch wenn sich das gerade nicht aufschreiben lässt.
	await aendern({ zuletztBenutztAm: new Date(), letzterFehler: null });
	return 'angekommen';
}

/** An alle Geräte einer Person. Wer entfernt wurde, bekommt nichts, auch wenn das genau jetzt passiert und die Zeile noch da ist. Ein Gast auch nicht, solange für ihn zu ist. */
export async function an_person(benutzer_id: string, mitteilung: Mitteilung): Promise<Versand> {
	if (!push_bereit()) return { geraete: 0, angekommen: 0, ungewiss: 0 };
	try {
		const l = await db
			.select({ g: pushAnmeldung, b: benutzer })
			.from(pushAnmeldung)
			.innerJoin(benutzer, eq(pushAnmeldung.benutzerId, benutzer.id))
			.where(and(eq(benutzer.id, benutzer_id), ne(benutzer.rolle, 'anzeige'), isNull(benutzer.entferntAm)));
		if (l.length && ausgesperrt(l[0].b)) return { geraete: 0, angekommen: 0, ungewiss: 0 };
		const m = fertig(mitteilung);
		const kam = await Promise.all(l.map(({ g }) => an_geraet(g, m, { stunden: mitteilung.stunden ?? 12, eilig: mitteilung.eilig })));
		const wie = (a: Ausgang) => kam.filter((k) => k === a).length;
		return { geraete: kam.length, angekommen: wie('angekommen'), ungewiss: wie('ungewiss'), ...(wie('abgelehnt') ? { abgelehnt: wie('abgelehnt') } : {}) };
	} catch (f) {
		console.error('[push] Nichts verschickt:', grund(f));
		// An welche Geräte es gehen sollte, weiß gerade niemand. „Keins“ hieße, dass es niemand wissen will, also zählt es wie eins, das nicht zu erreichen war.
		return { geraete: 1, angekommen: 0, ungewiss: 0 };
	}
}

/**
 * Nimmt eine Mitteilung wieder weg, wo das geht: nur in Firefox. Safari verlangt, dass jeder Push etwas zeigt, und meldet das Gerät nach dem dritten
 * ohne ab, für immer (WebKit, `maxSilentPushCount`). Chrome zeigte statt dessen eine eigene. Dort räumt die nächste Mitteilung auf (zuletzt.ts).
 */
const NIMMT_WEG = /\.push\.services\.mozilla\.com$/;
/** `sonst`: was dasteht, solange der Browser noch einen Service Worker von vor 0.13 hat, der das Wegnehmen nicht kennt. */
export async function zuruecknehmen(marke: string, sonst: { titel: string; text: string }): Promise<void> {
	const wo = wo_sie_steht(marke).filter((x) => NIMMT_WEG.test(new URL(x).hostname));
	erledigt(marke);
	if (!wo.length) return;
	try {
		const l = await db.select().from(pushAnmeldung).where(inArray(pushAnmeldung.endpunkt, wo));
		await Promise.all(l.map((g) => senden(g, JSON.stringify({ ...sonst, marke, nur_weg: true }), { stunden: 1, eilig: true })));
	} catch (f) {
		console.warn('[push] Nicht zurückgenommen:', grund(f));
	}
}

/** Probe aus den Einstellungen: wie viele Geräte dieser Person sie bekamen. */
export async function probe(benutzer_id: string): Promise<number> {
	const { angekommen } = await an_person(benutzer_id, { titel: 'Probe', text: 'So meldet sich Hus.', marke: 'probe', stunden: 1 });
	erledigt('probe');
	return angekommen;
}
