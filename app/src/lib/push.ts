/**
 * Mitteilungen auf diesem Gerät ein- und ausschalten (components/Mitteilungen.svelte),
 * aus Vink. Es geht nur um das Gerät, vor dem gerade jemand sitzt: Erlaubnis holen, beim
 * Push-Dienst des Browsers anmelden, die Anmeldung an Hus schicken. Verschickt wird in
 * lib/server/push.ts.
 */
import { geraetename } from './geraet';
import { anfragen } from './live.svelte';

export type Lage =
	/** Hus schickt Mitteilungen hierher. */
	| 'an'
	| 'aus'
	/** Abgelehnt. Zurücknehmen lässt sich das nur in den Einstellungen des Geräts, nicht von hier. */
	| 'verweigert'
	/** Der Server hat keine Schlüssel dafür. */
	| 'nicht_eingerichtet'
	/** Kein https. */
	| 'unsicher'
	/** iPhone oder iPad im Browser: Dort geht es nur in der App vom Home-Bildschirm. */
	| 'nur_app'
	| 'unmoeglich';

export type Stand = {
	lage: Lage;
	/** Der öffentliche Schlüssel des Servers. */
	schluessel: string | null;
	/** Die letzte Mitteilung kam hier nicht an. */
	gescheitert: boolean;
};

export const vom_home_bildschirm = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

function hindernis(): 'unsicher' | 'nur_app' | 'unmoeglich' | null {
	if (!window.isSecureContext) return 'unsicher';
	// Im Tab von Safari auf dem iPhone fehlt `PushManager` ganz.
	if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return null;
	return /^iP/.test(geraetename()) && !vom_home_bildschirm() ? 'nur_app' : 'unmoeglich';
}

/** Als Modul: Sobald er etwas importiert, beginnt auch der gebaute mit `import`, und als gewöhnliches Skript lehnte ihn der Browser ab. */
export const worker_anmelden = () => navigator.serviceWorker.register('/service-worker.js', { type: 'module' });

const DIENST_MS = 10_000;
/** Der Service Worker, der sie zeigt. Ging sein Anmelden beim Start schief, wartete `ready` für immer: deshalb notfalls noch einmal, und nicht ewig. */
async function dienst(): Promise<ServiceWorkerRegistration> {
	const bereit = (async () => {
		if (!(await navigator.serviceWorker.getRegistration())) await worker_anmelden();
		return navigator.serviceWorker.ready;
	})();
	let uhr: ReturnType<typeof setTimeout> | undefined;
	const zu_lange = new Promise<never>((_, nein) => (uhr = setTimeout(() => nein(new Error()), DIENST_MS)));
	try {
		return await Promise.race([bereit, zu_lange]);
	} catch {
		throw new Error('Keine Verbindung – später noch einmal versuchen.');
	} finally {
		clearTimeout(uhr);
	}
}

async function anmeldung_holen(): Promise<PushSubscription | null> {
	// Ohne Erlaubnis gibt es keine. Die Frage danach kann in WebKit hängen, deshalb gar nicht erst stellen.
	if (Notification.permission !== 'granted') return null;
	return (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null;
}

/** Der Schlüssel des Servers kommt als base64url und geht als Bytes an den Browser. */
const als_bytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (z) => z.charCodeAt(0));

/** Hat der Server inzwischen andere Schlüssel, lehnt der Push-Dienst alles ab, was damit kommt. */
function gehoert_dazu(a: PushSubscription, schluessel: string): boolean {
	const womit = a.options?.applicationServerKey;
	const soll = als_bytes(schluessel);
	return !womit || new Uint8Array(womit).every((b, i) => b === soll[i]);
}

/**
 * Was hier gerade gilt, ohne etwas zu verändern. „An“ heißt, dass auch der Server das
 * Gerät kennt: Hat der Push-Dienst es abgemeldet, weiß der Browser davon nichts, und
 * es käme nie etwas an.
 */
export async function stand_lesen(): Promise<Stand> {
	const weg = hindernis();
	const hier = weg ? null : await anmeldung_holen();
	const { schluessel, bekannt, gescheitert } = await anfragen<{ schluessel: string | null; bekannt: boolean; gescheitert: boolean }>('/push/stand', { endpunkt: hier?.endpoint });
	const lage = (): Lage => {
		if (!schluessel) return 'nicht_eingerichtet';
		if (weg) return weg;
		if (Notification.permission === 'denied') return 'verweigert';
		return hier && bekannt && gehoert_dazu(hier, schluessel) ? 'an' : 'aus';
	};
	const gilt = lage();
	merken(gilt === 'an');
	return { lage: gilt, schluessel, gescheitert };
}

const GEMERKT = 'hus_mitteilungen';
function merken(an: boolean) {
	try {
		if (an) localStorage.setItem(GEMERKT, 'an');
		else localStorage.removeItem(GEMERKT);
	} catch {
		// Ohne Speicher rückt die Seite beim Öffnen eben kurz.
	}
}
/** War es hier zuletzt an? Nur, damit die Seite beim Öffnen nicht rückt, bis `stand_lesen()` es weiß. */
export function vermutlich_an(): boolean {
	try {
		return typeof localStorage !== 'undefined' && localStorage.getItem(GEMERKT) === 'an';
	} catch {
		return false;
	}
}

/** Aus einem Tippen heraus, sonst fragt iOS gar nicht erst nach der Erlaubnis. Ob es geklappt hat, sagt danach `stand_lesen()`. */
export async function anmelden(schluessel: string): Promise<void> {
	if ((await Notification.requestPermission()) !== 'granted') return;
	const { pushManager } = await dienst();
	// Gibt es noch eine, kennt Hus sie nicht mehr, oder sie gehört zu anderen Schlüsseln. Noch einmal dieselbe wäre wieder tot.
	await (await pushManager.getSubscription())?.unsubscribe();
	const anmeldung = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: als_bytes(schluessel) }).catch(() => {
		throw new Error('Der Push-Dienst des Browsers antwortet nicht. Später noch einmal versuchen.');
	});
	await anfragen('/push/anmelden', { anmeldung: anmeldung.toJSON(), geraetename: geraetename() });
}

/** Erst bei Hus austragen, dann im Browser: Kommt es dort nicht an, bleibt alles, wie es war. */
export async function abmelden(): Promise<void> {
	const anmeldung = await anmeldung_holen();
	if (!anmeldung) return;
	await anfragen('/push/abmelden', { endpunkt: anmeldung.endpoint });
	await anmeldung.unsubscribe().catch(() => false);
}

/** An alle Geräte dieser Person. Zurück kommt, wie viele sie bekamen. */
export const probe_schicken = async () => (await anfragen<{ angekommen: number }>('/push/probe', {})).angekommen;
