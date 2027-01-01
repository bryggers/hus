/**
 * Adresse und Token von Home Assistant: aus den Einstellungen (Tabelle
 * `zugang`), sonst aus HA_URL und HA_TOKEN. Als App in Home Assistant kommt
 * beides vom Supervisor, dann ist nichts einzutragen. „Verbinden“ prüft und
 * sichert nur bei Erfolg, der Token kommt nie zurück in den Browser.
 */
import { lookup } from 'node:dns/promises';
import { and, eq } from 'drizzle-orm';
import { Agent } from 'undici';
import { HA_APP_SLUG, HA_SOCKET, HA_TOKEN, HA_URL } from '$app/env/private';
import { adresse_glatt, adressen, ha_deuten, nur_hier, type Stand } from '#lib/zugang';
import { darf, schluessel_gilt } from '../api_schluessel';
import { db } from '../db';
import { zugang as tabelle } from '../db/schema';
import { geaendert } from '../ereignisse';
import { EingabeFehler } from '../fehler';
import { grund } from '../log';
import { als_erwachsene } from '../personen';
import { fremde_stelle, woran } from '../woran';
import { ha_holen, type Zugang } from './leitung';

const DIENST = 'home_assistant';
// Nur der Zugang der App darf über den Socket, nie eine eingetragene Adresse.
const socket = HA_APP_SLUG && HA_SOCKET ? new Agent({ socketPath: HA_SOCKET }) : undefined;

const zeile = async () => (await db.select().from(tabelle).where(eq(tabelle.dienst, DIENST)))[0] as typeof tabelle.$inferSelect | undefined;

/** Woher der Zugang kommt: `app` vom Supervisor, `umgebung` aus HA_URL, `integration` über die Schnittstelle, `hand` aus den Einstellungen. */
export async function zugang_herkunft(): Promise<'app' | 'umgebung' | 'integration' | 'hand' | null> {
	const z = await zeile();
	if (z) return !z.url ? null : z.ueberSchluessel ? 'integration' : 'hand';
	return !HA_URL || (!HA_TOKEN && !socket) ? null : HA_APP_SLUG ? 'app' : 'umgebung';
}

export const eigener_zugang = async (id: string) => (await zeile())?.ueberSchluessel === id;

export const zugang_lesen = async () => zugang_aus(await zeile());

function zugang_aus(z: typeof tabelle.$inferSelect | undefined): Zugang | null {
	if (!z && socket && HA_URL) return { url: HA_URL, schluessel: '', socket };
	const url = z ? z.url : HA_URL;
	const schluessel = z ? z.schluessel : HA_TOKEN;
	return url && schluessel ? { url, schluessel, ...(z?.nurLesen && { nurLesen: true }) } : null;
}

/** Ein Kopfzeilenwert: ohne Umbrüche und Sonderzeichen. Sonst stünde er in der Fehlermeldung von `fetch` und damit im Log. */
const TOKEN = /^[\x21-\x7e]{1,1000}$/;

/** Mehr braucht es nicht, den Rest findet Hus. */
const BEISPIEL = '192.168.1.10';
/** Warum unter dieser Adresse nichts kam. Im Browser geht sie vielleicht, gefragt hat aber der Server von Hus. */
function nichts_kam(url: string, f: unknown): string {
	const { host, hostname } = new URL(url);
	const code = woran(f);
	if (fremde_stelle(f)) return `Das Zertifikat unter ${host} kommt von einer Stelle, die Hus nicht kennt. Bei einer eigenen hilft NODE_EXTRA_CA_CERTS, siehe Anleitung.`;
	if (/ALTNAME_INVALID/.test(code)) return `Das Zertifikat unter ${host} gilt für einen anderen Namen. Nimm die Adresse, auf die es ausgestellt ist.`;
	if (/CERT_HAS_EXPIRED/.test(code)) return `Das Zertifikat unter ${host} ist abgelaufen.`;
	if (/WRONG_VERSION_NUMBER|PACKET_LENGTH_TOO_LONG/.test(code)) return `Unter ${host} geht es nur ohne https, also mit http://${host}.`;
	if (/ENOTFOUND|EAI_AGAIN/.test(code)) return `Den Namen ${hostname} findet der Server von Hus nicht. ${hostname.endsWith('.local') ? 'Solche Namen gelten in einem Container nicht. ' : ''}Nimm die IP-Adresse, etwa ${BEISPIEL}.`;
	if (nur_hier(url)) return `Mit ${hostname} meint Hus sich selbst. Nimm die Adresse des Rechners, auf dem Home Assistant läuft, etwa ${BEISPIEL}.`;
	return `Unter ${url} antwortet niemand.`;
}

/** Den kennt Home Assistant nicht (mehr). Jede weitere Frage damit zählte dort als falsche Anmeldung, und nach ein paar davon sperrt es auf Wunsch den ganzen Rechner aus. */
let abgelehnter: Zugang | null = null;
export const abgelehnt_merken = (z: Zugang | null) => void (abgelehnter = z);
export const ist_abgelehnt = (z: Zugang): boolean => abgelehnter?.url === z.url && abgelehnter.schluessel === z.schluessel;
/**
 * Wie `pruefen`, wo niemand ausdrücklich darum bittet: beim Öffnen einer Seite oder wenn ein Programm fragt. Einen Token, von dem Hus schon
 * weiß, dass er nicht gilt, versucht es dafür nicht noch einmal. Ob dort überhaupt noch jemand antwortet, zeigt sich auch ohne.
 */
export async function nachsehen(z: Zugang): Promise<Stand> {
	if (!z.socket && ist_abgelehnt(z)) {
		const { grund: keine_antwort } = await klingeln(z.url);
		return { stand: 'fehler', fehler: keine_antwort ? nichts_kam(z.url, keine_antwort) : 'Home Assistant kennt diesen Token nicht.', abgelehnt: true };
	}
	const s = await pruefen(z);
	if (s.stand === 'fehler' && s.abgelehnt) abgelehnt_merken(z);
	return s;
}

/** Umleitungen folgt es nicht, der Token bleibt beim Ziel. */
export async function pruefen(z: Zugang): Promise<Stand> {
	if (!z.socket && !TOKEN.test(z.schluessel)) return { stand: 'fehler', fehler: 'Im Token stehen Zeichen, die nicht hineingehören. Bitte noch einmal kopieren.' };
	// Aus HA_URL kommt sie, wie sie dort steht.
	if (!/^https?:\/\//i.test(z.url) || !URL.canParse(z.url)) return { stand: 'fehler', fehler: `„${z.url}“ ist keine Adresse. Sie beginnt mit http:// oder https://.` };
	try {
		const r = await ha_holen(z, '/api/config', AbortSignal.timeout(6000));
		return ha_deuten(r.status, await r.json().catch(() => null), z.url);
	} catch (e) {
		console.warn('Hus: Home Assistant nicht erreichbar:', grund(e));
		// Als App in Home Assistant hat niemand eine Adresse eingetragen.
		return { stand: 'fehler', fehler: HA_APP_SLUG && z.url === HA_URL ? 'Home Assistant antwortet gerade nicht.' : nichts_kam(z.url, e) };
	}
}

const absage = (s: Stand) => new EingabeFehler(s.stand === 'fehler' ? s.fehler : 'Das ging nicht.', 422);

/**
 * Findet der Server den Namen? Gefragt wird einmal vorweg: Mancher DNS-Server antwortet auf `.local` nie, und jede solche Frage hält einen
 * der vier Threads fest, in denen Node auch Dateien liest.
 */
async function name_finden(url: string): Promise<void> {
	let uhr: ReturnType<typeof setTimeout> | undefined;
	const zu_lange = new Promise<never>((_, nein) => (uhr = setTimeout(() => nein(new Error('EAI_AGAIN')), 5000)));
	try {
		await Promise.race([lookup(new URL(url).hostname.replace(/^\[|\]$/g, '')), zu_lange]);
	} catch (f) {
		console.warn('Hus: Home Assistant nicht gefunden:', grund(f));
		throw new EingabeFehler(nichts_kam(url, f), 422);
	} finally {
		clearTimeout(uhr);
	}
}

/** Ist es dort? Gefragt wird ohne Token: Den bekommt nur Home Assistant und nicht, wer unter einer vertippten Adresse antwortet. */
async function klingeln(url: string): Promise<{ ha: boolean; status?: number; grund?: unknown }> {
	try {
		const r = await fetch(`${url}/manifest.json`, { redirect: 'manual', signal: AbortSignal.timeout(4000) });
		const m = (await r.json().catch(() => null)) as { name?: unknown; related_applications?: unknown } | null;
		// Wer Home Assistant umbenannt hat, den verrät die App fürs Telefon.
		return { ha: m?.name === 'Home Assistant' || !!JSON.stringify(m?.related_applications)?.includes('"io.homeassistant.'), status: r.status };
	} catch (grund) {
		return { ha: false, grund };
	}
}

/**
 * Lässt Home Assistant Hus nicht einmal bis zur Anmeldung, und warum? 403 kommt, wenn es den Rechner ausgesperrt hat, 400, wenn es dem Proxy
 * davor nicht traut. Mit 400 antwortet dieser Weg aber jedem, der dort ohne WebSocket fragt, deshalb heißt es erst etwas, wenn es auf alles
 * kommt. Gefragt wird ohne Token, das zählt drüben nicht als Anmeldung.
 */
export async function abgewiesen(url: string): Promise<string | null> {
	const status = await fetch(`${url}/api/websocket`, { redirect: 'manual', signal: AbortSignal.timeout(4000) }).then(async (r) => (await r.body?.cancel(), r.status), () => 0);
	if (status !== 403 && (status !== 400 || (await klingeln(url)).status !== 400)) return null;
	const s = ha_deuten(status, null, url);
	return s.stand === 'fehler' ? s.fehler : null;
}

const https = (x: { url: string }) => x.url.startsWith('https:');
/** Fehlt „http://“ davor, sieht Hus nach, wie es dort antwortet. Gilt die bisherige Adresse noch, bleibt es dabei, sonst geht https vor. */
async function finden(moeglich: string[], bisher: string | undefined): Promise<string> {
	if (moeglich.length === 1) return moeglich[0];
	const l = (await Promise.all(moeglich.map(klingeln))).map((x, i) => ({ url: moeglich[i], ...x }));
	const ha = l.filter((x) => x.ha);
	const treffer = ha.find((x) => x.url === bisher) ?? ha.find(https) ?? ha[0];
	if (treffer) return treffer.url;
	console.warn('Hus: Home Assistant nicht gefunden:', l.map((x) => `${x.url} (${x.status ? `HTTP ${x.status}` : grund(x.grund)})`).join(', '));
	// Woran es liegt, zeigt sich am ehesten bei https: ein Zertifikat, das nicht passt, oder ein Proxy, der nicht durchkommt.
	for (const { url, status = 0, grund } of [...l.filter(https), ...l.filter((x) => !https(x))]) {
		if (status === 400 || status === 403 || status >= 500) throw absage(ha_deuten(status, null, url));
		if (fremde_stelle(grund) || /CERT/.test(woran(grund))) throw new EingabeFehler(nichts_kam(url, grund), 422);
	}
	const jemand = l.some((x) => x.status);
	if (!jemand && nur_hier(l[0].url)) throw new EingabeFehler(nichts_kam(l[0].url, l[0].grund), 422);
	const { host, hostname } = new URL(l[0].url);
	const [wo, auch] = l.length > 2 ? [hostname, 'auch nicht unter Port 8123'] : [host, 'weder mit http noch mit https'];
	throw new EingabeFehler(`Unter ${wo} antwortet ${jemand ? 'kein Home Assistant' : 'niemand'}, ${auch}.`, 422);
}

/**
 * Ohne neuen Token gilt der alte weiter, aber nur für dieselbe Adresse.
 * Sonst bekäme ein vertippter oder fremder Server ihn zu sehen.
 */
export async function verbinden(eingabe: { url: string | null; schluessel: string | null }, von: string) {
	const moeglich = adressen(eingabe.url ?? '');
	if (!moeglich.length) throw new EingabeFehler(`Bitte die Adresse von Home Assistant angeben, etwa ${BEISPIEL}.`);
	const bisher = await zeile();
	const alt = zugang_aus(bisher);
	const schluessel = eingabe.schluessel ?? (alt && moeglich.includes(alt.url) ? alt.schluessel : null);
	if (!schluessel) throw new EingabeFehler(alt ? 'Für eine neue Adresse bitte auch den Token eingeben.' : 'Bitte den Token aus Home Assistant eingeben.');
	if (!eingabe.schluessel && ist_abgelehnt(alt!)) throw new EingabeFehler('Den alten Token kennt Home Assistant nicht mehr. Bitte einen neuen eingeben.');
	await name_finden(moeglich[0]);
	// Mit einem neuen sucht Hus auch dann, wenn die alte Adresse dabei ist: Vielleicht spricht Home Assistant dort inzwischen https.
	const url = eingabe.schluessel ? await finden(moeglich, alt?.url) : alt!.url;
	const r = await pruefen({ url, schluessel });
	if (r.stand !== 'verbunden') throw absage(r);
	await als_erwachsene(von, (tx) => sichern({ url, schluessel, angelegtVon: von, ...(!eingabe.schluessel && bisher && { nurLesen: bisher.nurLesen, ueberSchluessel: bisher.ueberSchluessel }) }, tx));
	// Auch nach „Trennen“ bleibt eine Zeile. Wer neu verbindet, bleibt unter „Technik“.
	return { ...r, erstmals: !bisher && !alt };
}

/** Eine leere Zeile, sonst gälten wieder HA_URL und HA_TOKEN. */
export const trennen = (von: string | null) => sichern({ url: null, schluessel: null, angelegtVon: von });

async function sichern(w: { url: string | null; schluessel: string | null; angelegtVon: string | null; ueberSchluessel?: string | null; nurLesen?: boolean }, in_: Pick<typeof db, 'insert'> = db) {
	const werte = { nurLesen: false, ueberSchluessel: null, ...w, geaendertAm: new Date() };
	await in_.insert(tabelle).values({ dienst: DIENST, ...werte }).onConflictDoUpdate({ target: tabelle.dienst, set: werte });
	geaendert('verbund');
}

/* ---------- Über die Schnittstelle (docs/api.md, „Verbindung zu Home Assistant“) ---------- */

/**
 * Die Integration gibt Hus einen Zugang. Einen, der geht, löst sie nie ab, und
 * einen, der nur gerade nicht antwortet, auch nicht: Sonst genügte ein Neustart
 * von Home Assistant, um Hus auf ein falsches Haus zeigen zu lassen.
 */
export async function annehmen(e: { url: string | null; schluessel: string | null; ersetzen: boolean; nurLesen?: boolean }, mit: string) {
	const url = adresse_glatt(e.url ?? '');
	if (!url || !e.schluessel) throw new EingabeFehler('„url“ und „schluessel“ werden gebraucht.');
	const r = await pruefen({ url, schluessel: e.schluessel });
	if (r.stand !== 'verbunden') throw absage(r);
	const alt = await zugang_lesen();
	if (alt) {
		const s = await nachsehen(alt);
		if (!e.ersetzen || s.stand !== 'fehler' || !s.abgelehnt) throw new EingabeFehler(`Hus hat schon einen Zugang zu Home Assistant (${alt.url}). Trennen lässt er sich in Hus unter Einstellungen › Technik.`, 409);
	}
	// Drüben zu fragen dauert. Wurde der Schlüssel inzwischen widerrufen, gilt auch seine Anfrage nicht mehr.
	if (!(await schluessel_gilt(mit, (s) => darf(s, '/api/v1/verbund', 'POST')))) throw new EingabeFehler('Dieser Schlüssel gilt nicht mehr.', 403);
	await sichern({ url, schluessel: e.schluessel, angelegtVon: null, ueberSchluessel: mit, nurLesen: e.nurLesen === true });
}

/** Nur der einrichtende Schlüssel darf den Modus seines eigenen Systemkontos melden. */
export async function modus_melden(mit: string, nurLesen: boolean) {
	const [z] = await db.update(tabelle).set({ nurLesen, geaendertAm: new Date() })
		.where(and(eq(tabelle.dienst, DIENST), eq(tabelle.ueberSchluessel, mit))).returning({ dienst: tabelle.dienst });
	if (!z) throw new EingabeFehler('Diese Verbindung gehört zu einem anderen Zugang. Bitte prüfe die Verbindung unter Technik.', 409);
	geaendert('verbund');
}

/**
 * Die Integration wird entfernt. Was jemand in Hus eingetragen hat, bleibt, und
 * was ein anderer Schlüssel verbunden hat auch, solange es ihn gibt: Sonst
 * trennte ein Skript das echte Haus und zeigte Hus danach ein falsches.
 */
export async function trennen_ueber_api(mit: string) {
	const h = await zugang_herkunft();
	if (h && h !== 'integration') throw new EingabeFehler('Diesen Zugang hat jemand in Hus eingerichtet. Trennen lässt er sich nur dort.', 409);
	if (!h) return;
	const { ueberSchluessel } = (await zeile())!;
	if (ueberSchluessel !== mit && (await schluessel_gilt(ueberSchluessel!))) throw new EingabeFehler('Diesen Zugang hat ein anderer Schlüssel eingerichtet. Trennen lässt er sich nur damit oder in Hus.', 409);
	await trennen(null);
}
