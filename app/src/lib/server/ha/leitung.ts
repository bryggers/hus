/**
 * Die eine Verbindung zu Home Assistant, über dessen WebSocket. Alles, was
 * Hus weiß und tut, geht hier hindurch; der Token verlässt den Server nie.
 *
 * Reißt sie ab (Neustart von Home Assistant, Netz weg), versucht sie es
 * von selbst wieder: erst schnell, dann alle 30 Sekunden. Alle 25 Sekunden
 * fragt sie nach einem Lebenszeichen, sonst fiele eine tote Leitung erst
 * beim nächsten Schalten auf.
 *
 * Nur einen Token, den Home Assistant ablehnt, versucht Hus genau zweimal. Jede
 * falsche Anmeldung zählt dort, und nach ein paar davon sperrt es auf Wunsch den
 * ganzen Rechner aus, samt allem, was sonst noch darauf läuft.
 */
import type { Agent } from 'undici';
import type { Woran } from '#lib/haus';
import { einzeilig, grund, ist_abfragefehler } from '../log';

export type Zugang = { url: string; schluessel: string; nurLesen?: boolean; socket?: Agent };

/** Umleitungen folgt Hus nie. Über den Socket erkennt der Supervisor die App ohne Token. */
export function ha_holen(z: Zugang, weg: string, signal: AbortSignal) {
	const verbindung = z.socket ? { dispatcher: z.socket } : { headers: { authorization: `Bearer ${z.schluessel}` } };
	return fetch(`${z.url}${weg}`, { ...verbindung, redirect: 'manual', signal });
}

/** So lehnt Home Assistant ab, bevor es etwas tut. Alles andere kann auch danach kommen, etwa wenn das Schloss den Empfang nicht bestätigt. */
const NICHT_GETAN = new Set(['getrennt', 'not_found', 'invalid_format', 'service_validation_error', 'unauthorized']);

export class HaFehler extends Error {
	constructor(
		message: string,
		readonly code?: string,
		/** Womit die Integration selbst sagt, woran es lag, unabhängig von der Sprache (`translation_key`). */
		readonly anlass?: string,
		/** Worauf Home Assistant so antwortete oder gar nicht, etwa `config/entity_registry/list`. */
		readonly frage?: string
	) {
		super(message);
		this.name = 'HaFehler';
	}

	/** Der Auftrag war unterwegs. Ob es geklappt hat, weiß niemand. */
	get ungewiss() {
		return !NICHT_GETAN.has(this.code ?? '');
	}
	/** Es kam gar keine Antwort. */
	get ohne_antwort() {
		return this.code === 'zeit' || this.code === 'abgerissen';
	}
}

type Offen = { frage: string; ok: (w: never) => void; nein: (f: Error) => void; uhr: ReturnType<typeof setTimeout> };
type Rueckrufe = {
	/** Angemeldet, und Home Assistant ist ganz hochgefahren. */
	bereit: () => Promise<void>;
	/** `woran`: Home Assistant antwortet durchaus. `fehler`: woran der Anfang scheiterte, wenn er scheiterte. */
	getrennt: (woran?: Woran, fehler?: unknown) => void;
	/** Antwortet schon, startet aber noch: Dann fehlt die Hälfte der Entities. */
	startet: () => void;
	/** Es kam gar keine Leitung zustande. Weist Home Assistant Hus ab, sagt es das nur über HTTP: hier in einem Satz, sonst `null`. */
	abgewiesen?: () => Promise<string | null>;
};

/** Wie oft Hus nach einem Lebenszeichen fragt, wie lange es darauf wartet, bis es angemeldet ist und bis es einen abgelehnten Token noch einmal versucht, in Millisekunden. Kürzer nur in den Tests. */
export const TAKT = { puls: 25_000, antwort: 10_000, begruessung: 15_000, zweiter: 30_000 };
const WARTEN_MS = [1000, 2000, 5000, 10_000, 30_000];
/** Lässt sich Home Assistant nicht lesen, wird das selten von selbst anders, und jeder Versuch holt dort wieder alles. */
const UNLESBAR_MS = 300_000;
/** Wie lange Hus bis zum nächsten Versuch wartet, nachdem schon `n` hintereinander scheiterten. `angemeldet`: Dieser kam bis zum Lesen. */
export const pause_ms = (n: number, woran: Woran | undefined, angemeldet: boolean): number =>
	woran === 'token' ? TAKT.zweiter : (WARTEN_MS[n] ?? (woran === 'unlesbar' && angemeldet ? UNLESBAR_MS : WARTEN_MS.at(-1)!));

/** Fürs Log: woran es lag, und an welcher Frage. */
export const mit_frage = (e: unknown): string => einzeilig(`${e instanceof HaFehler && e.frage ? `${e.frage}: ` : ''}${grund(e)}`);

export class Leitung {
	#ws: WebSocket | null = null;
	#nummer = 1;
	#offen = new Map<number, Offen>();
	#abos = new Map<number, (e: never) => void>();
	#versuch = 0;
	#beendet = false;
	#puls: ReturnType<typeof setInterval> | undefined;
	#wieder: ReturnType<typeof setTimeout> | undefined;
	#angemeldet = false;
	/** Home Assistant ist eingelesen. */
	#bereit = false;
	/** Wie oft Home Assistant den Token hintereinander abgelehnt hat. */
	#abgelehnt = 0;
	/** Was schon im Log steht. Dasselbe jedes Mal füllte es nur. */
	#gesagt = '';
	/** Wer darauf wartet, wie dieser Versuch ausgeht. */
	#gespannt: (() => void)[] = [];
	/** Welches Home Assistant dort antwortet. Das sagt es schon vor der Anmeldung. */
	version: string | null = null;

	constructor(
		readonly zugang: Zugang,
		readonly ruf: Rueckrufe
	) {}

	/** Auch nicht mehr, wenn sie gerade zugeht. */
	get steht() {
		return this.#angemeldet && this.#ws?.readyState === WebSocket.OPEN;
	}

	oeffnen() {
		if (this.#beendet) return;
		let ws: WebSocket;
		try {
			const url = `${this.zugang.url.replace(/^http/, 'ws')}/api/websocket`;
			// Node kennt den dispatcher, die Typen des Browsers nicht.
			const NodeWebSocket = WebSocket as new (url: string, optionen?: { dispatcher: Agent }) => WebSocket;
			ws = new NodeWebSocket(url, this.zugang.socket ? { dispatcher: this.zugang.socket } : undefined);
		} catch {
			// Aus HA_URL kommt auch Unbrauchbares. Das wird beim nächsten Versuch nicht besser.
			console.error('Hus: Die Adresse von Home Assistant ist keine. Sie beginnt mit http:// oder https://.');
			return this.#entschieden();
		}
		this.#ws = ws;
		// Ist Hus bis dahin nicht angemeldet, hängt der Weg dorthin, auch wenn die Begrüßung noch kam: Nach einem Lebenszeichen fragt es erst danach.
		const geduld = setTimeout(() => this.#fallen_lassen(ws), TAKT.begruessung);
		ws.onmessage = (e) => {
			// Was drüben antwortet, ist nicht immer Home Assistant. Ein Fehler hier beendete sonst Hus, und nach jedem Neustart wieder.
			void (async () => this.#nachricht(ws, JSON.parse(String(e.data))))().catch((f) => {
				console.warn('Hus: Damit kann Hus nichts anfangen, was von Home Assistant kam:', einzeilig(grund(f)));
				this.#fallen_lassen(ws);
			});
			if (this.#angemeldet) clearTimeout(geduld);
		};
		let zustande = false;
		ws.onopen = () => (zustande = true);
		ws.onclose = () => {
			clearTimeout(geduld);
			if (zustande) this.#abgerissen(ws);
			else void this.#kam_nicht_zustande(ws);
		};
		// Danach kommt immer auch `close`.
		ws.onerror = () => undefined;
	}

	/** Home Assistant ist weg, oder es ist da und lässt Hus nicht herein. Das sieht hier beides gleich aus. */
	async #kam_nicht_zustande(ws: WebSocket) {
		const satz = ws === this.#ws && (await this.ruf.abgewiesen?.());
		if (ws !== this.#ws) return;
		if (satz) this.#einmal('Hus:', satz);
		this.#abgerissen(ws, satz ? 'unlesbar' : undefined, satz ? new HaFehler(satz, 'abgewiesen') : undefined);
	}

	/** Endgültig zu, etwa weil in den Einstellungen ein anderer Zugang steht. */
	beenden() {
		this.#beendet = true;
		clearTimeout(this.#wieder);
		if (this.#ws) this.#fallen_lassen(this.#ws);
		this.#entschieden();
	}

	/**
	 * „Erneut versuchen“: jetzt gleich, statt zu warten, und auch mit einem Token, den Home Assistant schon abgelehnt hat. Tut es das wieder,
	 * bleibt es bei diesem einen Mal. Kommt zurück, sobald sich entschieden hat, wie es ausging.
	 */
	nochmal(): Promise<void> {
		if (this.#beendet || this.#bereit) return Promise.resolve();
		const fertig = new Promise<void>((f) => this.#gespannt.push(f));
		this.#abgelehnt = Math.min(this.#abgelehnt, 1);
		clearTimeout(this.#wieder);
		if (!this.#ws) this.oeffnen();
		return fertig;
	}
	#entschieden() {
		for (const f of this.#gespannt.splice(0)) f();
	}
	/** Denselben Token hat Home Assistant auch auf einem anderen Weg schon abgelehnt. Dort zählt es zusammen, also auch hier. */
	mitzaehlen() {
		this.#abgelehnt++;
	}
	#einmal(...worte: string[]) {
		const satz = worte.join(' ');
		if (satz !== this.#gesagt) console.warn(...worte);
		this.#gesagt = satz;
	}

	/**
	 * Zu, ohne auf den Abschied der Gegenseite zu warten. Hängt Home Assistant, kommt der
	 * nie, und Hus hielte seinen letzten Stand für den von jetzt: „Alles zu“, während das
	 * Tor aufgeht.
	 */
	#fallen_lassen(ws: WebSocket, woran?: Woran, fehler?: unknown) {
		ws.close();
		this.#abgerissen(ws, woran, fehler);
	}

	async #nachricht(ws: WebSocket, m: { type: string; ha_version?: unknown; id?: number; success?: boolean; result?: unknown; error?: { code: string; message: string; translation_key?: string }; event?: unknown }) {
		if (ws !== this.#ws) return;
		if (m.type === 'auth_required') {
			if (typeof m.ha_version === 'string') this.version = m.ha_version;
			return ws.send(JSON.stringify({ type: 'auth', access_token: this.zugang.schluessel }));
		}
		if (m.type === 'auth_invalid') {
			this.#abgelehnt++;
			return this.#fallen_lassen(ws, 'token');
		}
		if (m.type === 'auth_ok') return this.#begonnen(ws);
		if (m.id === undefined) return;
		if (m.type === 'event') {
			try {
				this.#abos.get(m.id)?.(m.event as never);
			} catch (f) {
				// Eine einzelne Meldung, die nicht passt, ist kein Grund, neu anzufangen.
				console.warn('Hus: Eine Meldung aus Home Assistant passt nicht:', einzeilig(grund(f)));
			}
			return;
		}
		const o = this.#offen.get(m.id);
		if (!o) return;
		clearTimeout(o.uhr);
		this.#offen.delete(m.id);
		if (m.type === 'pong' || m.success) o.ok(m.result as never);
		else o.nein(new HaFehler(m.error?.message ?? 'Home Assistant hat abgelehnt.', m.error?.code, m.error?.translation_key, o.frage));
	}

	async #begonnen(ws: WebSocket) {
		this.#angemeldet = true;
		this.#abgelehnt = 0;
		this.#puls = setInterval(() => {
			this.frage({ type: 'ping' }, TAKT.antwort).catch(() => this.#fallen_lassen(ws));
		}, TAKT.puls);
		try {
			while (ws === this.#ws && this.#angemeldet) {
				const { state } = await this.frage<{ state?: string }>({ type: 'get_config' });
				if (state === undefined || state === 'RUNNING') break;
				this.ruf.startet();
				this.#entschieden();
				await new Promise((w) => setTimeout(w, 5000));
			}
			if (ws !== this.#ws) return;
			await this.ruf.bereit();
			if (ws !== this.#ws) return;
			this.#versuch = 0;
			this.#gesagt = '';
			this.#bereit = true;
			this.#entschieden();
		} catch (e) {
			this.#einmal('Hus: Der Anfang mit Home Assistant ging schief, neuer Versuch:', mit_frage(e));
			// Kam auf eine Frage nichts oder riss die Leitung ab, ist Home Assistant weg, und nimmt die Datenbank nichts an, liegt es nicht an ihm. Alles andere heißt: Es antwortet, und Hus versteht es nicht.
			const weg = e instanceof HaFehler ? e.ohne_antwort || e.code === 'getrennt' : ist_abfragefehler(e);
			this.#fallen_lassen(ws, weg ? undefined : 'unlesbar', e);
		}
	}

	#abgerissen(ws: WebSocket, woran?: Woran, fehler?: unknown) {
		if (ws !== this.#ws) return;
		this.#ws = null;
		clearInterval(this.#puls);
		const stand_vorher = this.#angemeldet;
		this.#angemeldet = this.#bereit = false;
		this.#abos.clear();
		for (const o of this.#offen.values()) {
			clearTimeout(o.uhr);
			o.nein(new HaFehler('Die Verbindung zu Home Assistant ist abgerissen.', 'abgerissen'));
		}
		this.#offen.clear();
		if (this.#beendet) return;
		if (!woran && (stand_vorher || this.#versuch === 0)) console.warn('Hus: Home Assistant ist weg, ich versuche es weiter.');
		this.ruf.getrennt(woran, fehler);
		this.#entschieden();
		// Zweimal abgelehnt: Jetzt ist jemand dran. Solange Home Assistant nur nicht antwortet, zählt dort auch nichts.
		const genug = this.#abgelehnt > 1;
		if (woran === 'token') console.error(`Hus: Home Assistant kennt den Token nicht (mehr).${genug ? ' Hus versucht es nicht weiter, sonst sperrt Home Assistant diesen Rechner aus. Weiter geht es mit einem neuen Token unter Einstellungen › Technik oder nach einem Neustart von Hus.' : ''}`);
		if (genug) return;
		this.#wieder = setTimeout(() => this.oeffnen(), pause_ms(this.#versuch++, woran, stand_vorher));
		this.#wieder.unref?.();
	}

	/** Eine Frage, eine Antwort. */
	frage<T>(m: Record<string, unknown>, ms = 20_000): Promise<T> {
		if (this.zugang.nurLesen && m.type === 'call_service') {
			return Promise.reject(new HaFehler('Hus darf in Home Assistant nur anzeigen.', 'unauthorized'));
		}
		return new Promise<T>((ok, nein) => {
			const ws = this.#ws;
			if (!ws || !this.#angemeldet || ws.readyState !== WebSocket.OPEN) return nein(new HaFehler('Home Assistant ist gerade nicht verbunden.', 'getrennt'));
			const id = this.#nummer++;
			const frage = String(m.type);
			const uhr = setTimeout(() => {
				this.#offen.delete(id);
				nein(new HaFehler('Home Assistant antwortet nicht.', 'zeit', undefined, frage));
			}, ms);
			this.#offen.set(id, { frage, ok: ok as never, nein, uhr });
			ws.send(JSON.stringify({ id, ...m }));
		});
	}

	/** Dauerhaft zuhören. Gibt das Abbestellen zurück. */
	async abonnieren<E>(m: Record<string, unknown>, hoeren: (e: E) => void): Promise<() => void> {
		const id = this.#nummer;
		// Vor der Bestätigung eintragen: Das erste Ereignis kann ihr dicht folgen.
		this.#abos.set(id, hoeren as never);
		try {
			await this.frage(m);
		} catch (e) {
			this.#abos.delete(id);
			throw e;
		}
		return () => {
			if (!this.#abos.delete(id)) return;
			this.frage({ type: 'unsubscribe_events', subscription: id }).catch(() => undefined);
		};
	}

	/** Eine Aktion in Home Assistant, etwa `light.turn_on`. */
	rufen<T = unknown>(domain: string, service: string, daten: Record<string, unknown> = {}, ziel?: string[], antwort = false, ms?: number): Promise<T> {
		return this.frage<T>(
			{
				type: 'call_service',
				domain,
				service,
				service_data: daten,
				...(ziel ? { target: { entity_id: ziel } } : {}),
				...(antwort ? { return_response: true } : {})
			},
			ms
		);
	}
}
