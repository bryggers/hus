/**
 * Das Haus im Browser. Es fängt mit dem an, was die Seite mitbringt, und
 * bleibt über `/live` aktuell. Was gerade geschaltet wurde, zeigt es sofort
 * (lib/vorab.ts) und nimmt es zurück, wenn Home Assistant es nicht bestätigt.
 *
 * Ein Exemplar je Seite über den Kontext, nicht im Modul: Auf dem Server
 * teilten sich sonst alle Anfragen ein Haus.
 */
import { createContext } from 'svelte';
import { refreshAll } from '$app/navigation';
import type { Apps } from './apps';
import { einarbeiten, ergaenzt, sagt_nichts, von_art, type Aenderung, type Art, type Geraet, type Haus } from './haus';
import { hinweis_abnehmbar, hinweis_zeigen } from './hinweis.svelte';
import { pfad } from './pfad';
import { FRIST_MS, KEINE_ANTWORT } from './netz';
import { passkey_holen } from './passkey_holen';
import { AUFTRAG_KOPF, betrifft, GILT_MS, ist_fahrt, TASTE_GILT_MS, verfallen_text, zettel_schreiben, type Grund } from './reihenfolge';
import type { Frage } from './server/bestaetigen';
import { GENAU_MS, Serveruhr, ZEIT_KOPF } from './serveruhr';
import { zugang_satz } from './tueren';
import { fragt_nach, fuer_lampen, fuer_viele, gilt_noch, licht_dazu, licht_zurueck, losgefahren, neigende, richtung, rolllaeden, sorte, steht_wieder, stumm_text, vorab, type Auftrag, type Sorte, type Unterwegs, type Vorab, type Zurueck } from './vorab';
import { zone_setzen } from './zeit';

/**
 * Alle Zeiten nach der Uhr, die seit dem Laden der Seite läuft: Die des Geräts springt vielleicht. `auftrag`: wofür es getippt
 * wurde, ein Gerät, `raum:<id>` oder `haus`, und `nr`, mit welchem Tipp. `fuhr`: wohin der Antrieb beim Tippen gerade fuhr.
 * `vorher`: welche Fahrten die Seite da kannte (`Geraet.fahrten`). `haengt`: Der Server hat noch nicht geantwortet. `selbst`: Solange
 * tut sich schon etwas, wohl wegen jemand anderem. `bewegt`: Er hat gemeldet, dass er losfuhr. `unterwegs`: Es ging hinaus, und daran
 * zeigt sich, dass er wieder steht. `leise`: Dass etwas nicht ging, steht schon da, oder es sagt ohnehin niemand.
 */
type Wartend = Omit<Vorab, 'nachlauf'> & { um: number; bis: number; /** Bis dahin fährt er vielleicht noch. */ nachlauf?: number; auftrag: string; nr: number; fuhr: Geraet['faehrt']; vorher: Geraet['fahrten']; haengt?: boolean; selbst?: boolean; bewegt?: true; unterwegs?: Unterwegs; leise?: true; teile?: Teil[] };
/** Woraus sich zusammensetzt, was an einer Lampe dasteht: erst gefärbt, gleich danach gedimmt. Nimmt Hus eins davon nicht an, bleibt das andere stehen. */
type Teil = { nr: number; v: Vorab };
const zusammen = (l: Teil[]): Vorab => l.map((t) => t.v).reduce(licht_dazu);
const BEANTWORTET = { haengt: false, selbst: false } satisfies Partial<Wartend>;
/** Etwas ist anders als beim Tippen: Kehrt er um oder fährt er nach „Stopp“ gleich weiter, meldet er erst noch die alte Fahrt. */
const faehrt_anders = (g: Geraet, v: Wartend) => !!g.faehrt && g.faehrt !== v.fuhr;
/** Kam die Antwort nicht an, zählt die nächste Fahrt nach denen, die die Seite kannte. So wartet sie in einer Gruppe trotzdem auf jeden. */
const ohne_antwort = ({ vorher }: Wartend): Unterwegs | undefined => vorher && { meldet: true, nach: Object.fromEntries(Object.entries(vorher).map(([id, nr]) => [id, Math.ceil(nr)])) };
/** Fährt er wegen dieses Tipps? Welche Fahrt es ist, sagt die Antwort. */
const faehrt_los = (g: Geraet, v: Wartend) => (v.unterwegs ? !!g.faehrt && losgefahren(g, v.unterwegs) : faehrt_anders(g, v));
/** Jemand tippte „Stopp“. `um`: wann. `zu`: Es ging dabei zu. `eben`: Es läuft vielleicht noch aus. */
type Halt = { um: number; zu: boolean; eben: boolean };
const steht_offen = (g?: Geraet): g is Geraet => g?.art === 'tor' && g.stand === 'offen' && !g.vermutet && !g.weg && !g.faehrt;
/** Was man schiebt und deshalb schnell hintereinander schickt. */
const REGLER: Art[] = ['licht', 'klima'];
/** Länger wartet ein Regler nicht auf den Wert davor. Überholt er ihn, lässt der Server den alten liegen (lib/reihenfolge.ts). */
const VORGAENGER_MS = 2000;
/** So lange steht nach „Alle aus“ „Rückgängig“ da. */
const RUECKGAENGIG_MS = 10_000;
/** Was gerade zurückkann, und bis wann es dasteht. */
type Angebot = { id: string; text: string; lampen: Zurueck['lampen']; holen: () => Promise<boolean>; bis: number; schliessen: () => void };
/** Ein Regler, der gerade unterwegs ist. `fertig`: Das Gerät zeigt den Wert. `warten`: Das kommt danach. */
type Platz = { fertig?: Vorab['fertig']; uhr: ReturnType<typeof setTimeout>; warten: { sorte: Sorte; dran: (ja: boolean) => void }[] };
/** `nr`: der wievielte Tipp auf dieser Seite. `um`: wann, nach der Uhr der Seite. */
export type Tipp = { nr: number; um: number };
/** `ms`: So lange gilt der Auftrag. `los`: Er geht jetzt mit Face ID hinaus. */
type Wie = { ms?: number; fahrt?: boolean; stopp?: boolean; los?: () => void };
/** `fahrten`: welche Tore, Schlösser und Rollläden jetzt losfahren oder anhalten (server/schalten.ts). */
type Antwort = { hinweis?: string; zurueck?: Zurueck; an?: string[]; fahrten?: Record<string, Unterwegs> };
/** Kein Erfolg. `nichts`: Es ist sicher nichts geschehen. `offen`: Das weiß niemand. Von einem „Stopp“, das nicht durchkam, heißt es auch so: Es ändert nichts an dem, was fährt. */
type Ohne = 'nichts' | 'offen';

/** Wann der Finger losließ. Hielt iOS die App mitten im Klick an, läuft er erst viel später weiter, und dann ist der Tipp alt. */
function eben_getippt(): number {
	const [jetzt, e] = [performance.now(), window.event];
	return e && e.timeStamp > 0 && e.timeStamp <= jetzt ? e.timeStamp : jetzt;
}

/** Nur zum Auseinanderhalten. `randomUUID` gibt es ohne https nicht. */
const kennung = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, '0')).join('');

/** Ohne Lebenszeichen so lange, gilt die Leitung als tot. Der Server meldet sich alle 20 Sekunden. */
const STILLE_MS = 50_000;
/** So lange braucht das nächste Lebenszeichen höchstens. Fehlt es nach einem kurzen Blick woandershin, wird gleich neu verbunden. */
const PULS_MS = 25_000;
/** So lange bleibt sie im Hintergrund noch stehen. Wer nur kurz in die Mitteilungen sieht, braucht keine neue. */
const SCHONZEIT_MS = 3000;
/** So lange darf sie weg sein, bevor es dasteht. Ein Wackler zählt nicht. */
const WACKLER_MS = 4000;
/** Hat der Browser sie aufgegeben, fragt Hus so oft selbst nach. */
const NOCHMAL_MS = 3000;
/** Kam etwas zu spät an, oder weiß die Seite nicht, wie spät es beim Server ist, sieht sie selbst nach: erst bald, dann immer seltener. */
const NACHSEHEN_MS = { zuerst: 1000, hoechstens: 10_000 };
/** Was länger unterwegs war, ist womöglich schon überholt: Eine stockende Leitung liefert alles nach, nur zu spät. */
const FRISCH_MS = 3000;
/** So lange wartet eine Fahrt darauf, dass die Seite weiß, wie spät es beim Server ist. Danach geht sie nicht mehr hinaus. */
const ZEIT_MS = 2000;
/** So lange bleibt „Stopp“ noch da, wenn niemand sagt, ob etwas fährt: nach „Schließen“, auf das nur ein Fehler zurückkam oder für das nichts mehr hinausging, und nach „Stopp“ bei einem Antrieb, der seine Fahrten nicht meldet. */
const ZWEIFEL_MS = 10_000;
/** So lange pulsiert „Stopp“ höchstens. Bis dahin steht jeder, und sagt einer immer noch, dass er fährt, kommt da nichts mehr. */
const PULSIERT_MS = 75_000;
/** So lange läuft einer nach „Stopp“ noch aus. Sagt er danach, dass er fährt, fährt er. */
const LAEUFT_AUS_MS = 3000;
const OHNE_ZEIT = 'Hus ist gerade nicht erreichbar. Es ist nichts geschehen, bitte gleich noch einmal.';
/** Beim Zeichnen auf dem Server nicht: Der weiß es selbst (server/zeitzone.ts), und dort gilt sie für alle. */
const zone_der_seite = (h: Haus) => typeof window !== 'undefined' && zone_setzen(h.zeitzone);

export class Live {
	#echt = $state.raw<Haus>() as Haus;
	#vorab = $state.raw<Record<string, Wartend>>({});
	/** Steht die Leitung zum Server? Erst nach ein paar Sekunden Ausfall falsch, ein Wackler zählt nicht. */
	steht = $state(true);
	/** Lag die App im Hintergrund oder riss die Leitung ab, ist erst mit dem nächsten ganzen Haus wieder sicher, wie es steht. Bis dahin heißt es nicht „hat nicht reagiert“. */
	sicher = $state(true);
	/** Soll bis dahin an Türen, Tor und Schloss „wird geprüft …“ stehen statt des letzten Standes? */
	zweifel_zeigen = true;
	/** Kennt Hus hier etwas, das offen stehen könnte? */
	#zugaenge = $derived(von_art(this.#echt, 'tor', 'schloss', 'oeffnung').length > 0);
	/** Darf dastehen, was offen, zu oder abgeschlossen ist? Wo es nur Licht gibt, ist nichts zu prüfen. */
	get geprueft(): boolean {
		return this.sicher || !this.zweifel_zeigen || !this.#zugaenge;
	}
	/** Uhr für „seit 14:32“ und die Tageszeit. */
	jetzt = $state.raw(new Date());
	/** Wartet auf Antwort: Aufträge an Räume, Szenen und Abläufe. */
	unterwegs = $state.raw<ReadonlySet<string>>(new Set());
	/** Hier hat jemand „Stopp“ getippt, und es fährt noch. Der Knopf pulsiert, bis eine Meldung sagt, dass es steht, höchstens aber `PULSIERT_MS`, und lässt sich noch einmal tippen. */
	haelt = $state.raw<ReadonlyMap<string, Halt>>(new Map());
	/** Davon, was man am Haus schon sieht: alles bestätigt, oder „hat nicht reagiert“ steht da. */
	#geklaert = $state.raw<ReadonlySet<string>>(new Set());
	/** Für den Knopf: Er pulsiert, solange noch etwas zu erwarten ist. */
	wartet(id: string): boolean {
		return this.unterwegs.has(id) && !this.#geklaert.has(id);
	}

	haus = $derived.by<Haus>(() => {
		const l = Object.entries(this.#vorab);
		if (!l.length && !this.haelt.size) return this.#echt;
		const echt = this.#echt.geraete;
		const geraete = { ...echt };
		for (const [id, v] of l) {
			if (!geraete[id]) continue;
			// Sagt er selbst, was er tut, gilt das. Fällt er unterwegs aus, fährt er vielleicht weiter, und „Stopp“ bleibt da.
			const selbst = v.selbst || (v.bewegt && !sagt_nichts(geraete[id]));
			const g: Geraet = { ...geraete[id], ...(selbst ? v.fahrt : v.werte), ...(v.werte.faehrt_wohl ? {} : { vorab: true }) };
			// Beim Tippen war vielleicht noch nicht zu sehen, wohin.
			geraete[id] = g.ziel === undefined || g.faehrt || selbst ? g : { ...g, faehrt: richtung(g.pos, g.ziel) };
		}
		for (const [id, { eben }] of this.haelt) if (geraete[id]?.faehrt && (eben || !echt[id].faehrt)) geraete[id] = { ...geraete[id], haelt: true };
		return { ...this.#echt, geraete };
	});

	/** Nur, was Home Assistant bestätigt hat, ohne das Vorweggenommene. Wer sagt, dass etwas geklappt hat, liest hier. */
	get bestaetigt(): Haus {
		return this.#echt;
	}

	#quelle: EventSource | null = null;
	/** Das ganze Haus kam schon über diese Leitung. */
	#gehoert = false;
	#nochmal: ReturnType<typeof setTimeout> | undefined;
	#zuletzt = 0;
	#ausfall: ReturnType<typeof setTimeout> | undefined;
	#uhr: ReturnType<typeof setTimeout> | undefined;

	readonly #serveruhr = new Serveruhr();
	/** Wann diese Leitung verlangt wurde. Und das Letzte, was auf ihr kam: wann es beim Server losging und wann es hier war. */
	#verlangt = 0;
	#stempel = 0;
	#angekommen = 0;
	/** Wann die App zuletzt aufwachte. Was davor getippt wurde, gilt nicht mehr: Im Schlaf stand ihre Uhr. */
	#erwacht = -Infinity;
	/** Wie spät es da beim Server gewesen wäre, hätte sie nicht geschlafen. */
	#schlaf: { hier: number; dort: number } | null = null;
	/** Wie spät es beim Server ist. Ein kleiner Rechner an der Wand hat keine eigene Uhr und geht nach dem Einschalten erst einmal falsch. */
	uhrzeit = (): Date => new Date(this.#serveruhr.ungefaehr() ?? Date.now());

	/** `jetzt`: wie spät es beim Server war, als er die Seite baute. */
	constructor(anfang: Haus, jetzt: number) {
		zone_der_seite(anfang);
		this.#echt = anfang;
		this.jetzt = new Date(jetzt);
		this.#serveruhr.aus_der_seite(jetzt);
	}

	/**
	 * Neu geladen, etwa nach einer Änderung in den Einstellungen. Die Antwort ist so alt wie
	 * die Frage: Ging inzwischen das Tor auf, weiß es nur die Leitung. Hat sie schon
	 * gesprochen, schickt sie deshalb das Haus noch einmal, statt dass der alte Stand gilt.
	 */
	ersetzen(h: Haus) {
		if (this.#gehoert) return this.#oeffnen();
		this.#ganz(h);
		this.#abgleichen();
	}
	#ganz(h: Haus) {
		// Fing Hus ohne Home Assistant an, weiß es erst jetzt, wo das Haus steht: Jede Uhrzeit rechnet neu.
		if (zone_der_seite(h)) this.jetzt = new Date();
		this.#echt = ergaenzt(this.#ohne_alte_auswahl(h));
	}

	/** Der Stand aus der Antwort auf „Sichern“, bis ihn auch die Leitung nennt. */
	#apps_voraus = 0;
	/** Welche Apps in der Fernbedienung stehen, weiß die Seite schon aus der Antwort, auch wenn die Leitung gerade schweigt. */
	apps_gesichert({ wahl, stand }: Pick<Apps, 'wahl' | 'stand'>) {
		if (stand <= this.#echt.apps.stand) return;
		this.#apps_voraus = stand;
		this.#echt = { ...this.#echt, apps: { ...this.#echt.apps, wahl, stand } };
	}
	/** Die Leitung nennt danach vielleicht noch, was davor galt. */
	#ohne_alte_auswahl<T extends { apps?: Apps }>(h: T): T {
		if (!h.apps) return h;
		const { wahl, stand } = this.#echt.apps;
		if (h.apps.stand < this.#apps_voraus) return { ...h, apps: { ...h.apps, wahl, stand } };
		this.#apps_voraus = 0;
		return h;
	}

	/* ---------------- Leitung ---------------- */

	#takt: ReturnType<typeof setInterval> | undefined;
	/** Im Hintergrund: Niemand sieht zu, keine Leitung, keine Uhr, keine Nachfragen. */
	#ruht = false;

	#anfangen() {
		this.#ruht = false;
		this.jetzt = new Date();
		this.#oeffnen();
		this.#takt = setInterval(() => {
			this.jetzt = new Date();
			if (document.visibilityState !== 'visible' || Date.now() - this.#zuletzt <= STILLE_MS) return;
			this.#aufgewacht();
			this.#oeffnen();
		}, 10_000);
	}

	/** Was inzwischen aufging, sagt erst das ganze Haus, und wie spät es beim Server ist, erst die Leitung. */
	#aufgewacht() {
		const [hier, dort] = [performance.now(), this.#serveruhr.jetzt()];
		if (dort !== null) this.#schlaf ??= { hier, dort };
		this.sicher = false;
		this.#erwacht = hier;
		this.#serveruhr.vergessen();
	}
	/** So lange stand die Uhr der Seite. Um so viel älter ist, was noch fahren soll: Kam ein Tor nicht los, steht nach einer Stunde nicht weiter „schließt gerade“ da. */
	#ausgeschlafen() {
		if (!this.#schlaf) return;
		const { hier, dort } = this.#schlaf;
		this.#schlaf = null;
		const dauer = (this.#serveruhr.jetzt() ?? 0) - dort - (performance.now() - hier);
		if (dauer > 0) this.#vorab = Object.fromEntries(Object.entries(this.#vorab).map(([id, v]) => [id, v.fahrt && v.um <= this.#erwacht ? { ...v, bis: v.bis - dauer, nachlauf: v.nachlauf && v.nachlauf - dauer, leise: true as const } : v]));
	}

	#aufhoeren() {
		clearInterval(this.#takt);
		clearTimeout(this.#uhr);
		clearTimeout(this.#nochmal);
		clearTimeout(this.#ausfall);
		this.#ausfall = undefined;
		this.#nachgesehen();
		this.#quelle?.close();
		this.#quelle = null;
		this.#gehoert = false;
	}

	/** Aus dem Rahmen, sobald jemand angemeldet ist. Gibt das Aufräumen zurück. */
	starten() {
		this.steht = true;
		// Aus dem Verlauf geholt, ist die Seite womöglich von gestern.
		this.sicher = (performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined)?.type !== 'back_forward';
		this.#anfangen();
		let versteckt = 0;
		let schonzeit: ReturnType<typeof setTimeout> | undefined;
		const sicht = () => {
			clearTimeout(schonzeit);
			if (document.visibilityState === 'hidden') {
				versteckt = Date.now();
				schonzeit = setTimeout(() => {
					this.#aufhoeren();
					this.#ruht = true;
				}, SCHONZEIT_MS);
				return;
			}
			// Nur kurz weg, und sie steht noch. Hielt iOS die App an, ehe die Schonzeit um war, sagt das nur die Uhr: Die Leitung ist dann tot, ohne es zu sagen.
			const jetzt = Date.now();
			if (!this.#ruht && jetzt - versteckt < SCHONZEIT_MS && jetzt - this.#zuletzt < PULS_MS && this.#quelle?.readyState === EventSource.OPEN) return this.#abgleichen();
			wieder_da();
		};
		const wieder_da = () => {
			this.#aufhoeren();
			// Die Wartezeit fürs Band beginnt von vorn.
			this.steht = true;
			this.#aufgewacht();
			this.#anfangen();
		};
		/** Zurück aus dem Zwischenspeicher des Browsers, ohne dass die Seite neu geladen wurde. */
		const geholt = (e: Event) => void ((e as PageTransitionEvent).persisted && wieder_da());
		const netz = () => {
			if (!this.#ruht) this.#oeffnen();
		};
		document.addEventListener('visibilitychange', sicht);
		window.addEventListener('online', netz);
		window.addEventListener('pageshow', geholt);
		return () => {
			clearTimeout(schonzeit);
			document.removeEventListener('visibilitychange', sicht);
			window.removeEventListener('online', netz);
			window.removeEventListener('pageshow', geholt);
			this.#aufhoeren();
		};
	}

	#oeffnen() {
		clearTimeout(this.#nochmal);
		clearTimeout(this.#nachschau);
		this.#nachschau = undefined;
		this.#quelle?.close();
		const q = new EventSource(pfad('/live'));
		this.#quelle = q;
		this.#gehoert = false;
		this.#zuletzt = Date.now();
		this.#verlangt = performance.now();
		this.#stempel = 0;
		// Schweigt der Server, kommt auch kein Fehler. Erst das erste Ereignis beweist, dass sie steht.
		this.#wackelt();
		const hoeren = (art: string, tun: (e: MessageEvent) => void) =>
			q.addEventListener(art, (e) => {
				this.#zuletzt = Date.now();
				this.#angekommen = performance.now();
				tun(e);
				// Wann es losging, steht als Kennung daran. Eine ältere Fassung nennt keine, da gilt es als von eben.
				this.#stempel = Number(e.lastEventId) || 0;
				this.#serveruhr.ansage(this.#stempel, this.#verlangt);
				this.#frisch_pruefen();
				this.#abgleichen();
			});
		hoeren('haus', (e) => {
			this.#gehoert = true;
			this.#ganz(JSON.parse(e.data) as Haus);
		});
		hoeren('aenderung', (e) => (this.#echt = einarbeiten(this.#echt, this.#ohne_alte_auswahl(JSON.parse(e.data) as Aenderung))));
		for (const art of ['uhr', 'puls']) hoeren(art, (e) => this.#serveruhr.ansage(Number(e.data), this.#verlangt));
		// Der Gäste-Modus ging aus. Neu geladen bleibt vom Haus nichts stehen.
		q.addEventListener('zu', () => location.replace(pfad('/gast')));
		q.onerror = () => {
			if (q !== this.#quelle) return;
			// Verbindet sich der Browser selbst neu, geht das Nächste erst nach diesem Augenblick los, und was hier steht, ist von davor.
			this.#verlangt = performance.now();
			this.#gehoert = this.sicher = false;
			this.#wackelt();
			if (q.readyState === EventSource.CLOSED) this.#nochmal = setTimeout(() => void this.#nachfragen(q), NOCHMAL_MS);
		};
	}

	#wackelt() {
		this.#ausfall ??= setTimeout(() => (this.steht = false), WACKLER_MS);
	}

	/**
	 * Kam das ganze Haus schon über diese Leitung, und war das Letzte, was ankam, da von eben? Erst dann steht sie, und es stimmt.
	 * Stockt sie, liefert sie alles in der richtigen Reihenfolge nach, nur zu spät: Dann bleibt das Band stehen, und nichts gilt als
	 * sicher. Vielleicht stockte sie aber nur einen Augenblick, und das Nächste kommt erst in zwanzig Sekunden. Eine neue schickt
	 * das Haus sofort.
	 */
	#frisch_pruefen() {
		const da = this.#serveruhr.jetzt(this.#angekommen);
		if (this.#stempel && (da === null || da - this.#stempel > FRISCH_MS)) {
			this.#wackelt();
			// Weiß die Seite nicht einmal, wie spät es ist, sagt es ihr diese Leitung auch nicht.
			if (da !== null) this.#nachsehen(() => this.#oeffnen());
			else if (!this.#nachschau) void this.#zeit_holen();
			return;
		}
		if (!this.#gehoert) return;
		clearTimeout(this.#ausfall);
		this.#ausfall = undefined;
		this.#nachgesehen();
		this.#ausgeschlafen();
		this.steht = this.sicher = true;
	}

	#nachschau: ReturnType<typeof setTimeout> | undefined;
	#pause = NACHSEHEN_MS.zuerst;
	/** Von selbst, solange nichts Frisches kommt. */
	#nachsehen(tun: () => void) {
		if (this.#nachschau) return;
		this.#nachschau = setTimeout(() => {
			this.#nachschau = undefined;
			tun();
		}, this.#pause);
		this.#pause = Math.min(this.#pause * 2, NACHSEHEN_MS.hoechstens);
	}
	#nachgesehen() {
		clearTimeout(this.#nachschau);
		this.#nachschau = undefined;
		this.#pause = NACHSEHEN_MS.zuerst;
	}

	#fragt = false;
	/** An der Leitung vorbei fragen, wie spät es beim Server ist, bis sie es weiß. `gleich`: Jemand will etwas fahren lassen, und die Frage davor hängt vielleicht noch im toten Netz. */
	async #zeit_holen(gleich = false) {
		if (this.#fragt && !gleich) return;
		this.#fragt = true;
		const gefragt = performance.now();
		const antwort = fetch(pfad('/gesundheit'), { cache: 'no-store', signal: AbortSignal.timeout(PULS_MS) }).then(
			(r) => {
				// Schlief das Gerät dazwischen, ist sie von davor.
				if (gefragt >= this.#erwacht) this.#serveruhr.ansage(Number(r.headers.get(ZEIT_KOPF)), gefragt);
			},
			() => undefined
		);
		// Kommt sie später, ist sie zu ungenau. Die nächste Frage wartet nicht darauf.
		await Promise.race([antwort, new Promise((f) => setTimeout(f, GENAU_MS))]);
		this.#fragt = false;
		if (!this.#quelle || !this.#stempel) return;
		if (this.#serveruhr.jetzt() === null) return this.#nachsehen(() => void this.#zeit_holen());
		this.#frisch_pruefen();
		this.#abgleichen();
	}

	/**
	 * Der Browser hat die Leitung aufgegeben und sagt nicht, warum. 401 heißt, die Sitzung ist
	 * vorbei: Neu laden führt zur Anmeldung. Sonst startet Hus meist gerade neu, und solange
	 * lädt hier nichts, sonst stünde statt der Seite das 502 eines Proxys da.
	 */
	async #nachfragen(q: EventSource) {
		const halt = new AbortController();
		const uhr = setTimeout(() => halt.abort(), PULS_MS);
		const status = await fetch(pfad('/live'), { signal: halt.signal, cache: 'no-store' }).then((r) => r.status, () => 0);
		clearTimeout(uhr);
		halt.abort();
		if (q !== this.#quelle) return;
		if (status === 403) return location.replace(pfad('/gast'));
		if (status === 401) void refreshAll().catch(() => undefined);
		this.#oeffnen();
	}

	/* ---------------- Vorwegnehmen ---------------- */

	/** „… hat nicht reagiert“ steht da: für welche Geräte und Räume, wann das nicht mehr stimmt, und wie es weggeht. */
	#stumm: { worum: string[]; doch: () => boolean; schliessen: () => void } | null = null;
	/** „Garagentor steht offen.“ steht da. Fährt es wieder, geht der Satz weg. */
	#blieb_offen: { id: string; schliessen: () => void } | null = null;

	/**
	 * Bestätigtes fällt weg, Überfälliges auch, dann mit einem Satz dazu. Den gibt es nur, wenn jemand
	 * zusieht und Hus das Haus kennt: Aus dem Hintergrund zurück stimmte „hat nicht reagiert“ womöglich nicht.
	 */
	#abgleichen() {
		clearTimeout(this.#uhr);
		const jetzt = performance.now();
		// Wird die Leitung gerade neu geholt, weil etwas unklar ist, erst mit dem ganzen Haus.
		const urteilen = document.visibilityState !== 'hidden' && this.sicher && (this.#gehoert || !this.#quelle);
		const rest: Record<string, Wartend> = {};
		const stumm: { g: Geraet; v: Wartend }[] = [];
		/** Es sollte zugehen, und jetzt steht es offen. Wer es beim Doppeltippen anhielt oder sich auf den Tipp eines anderen verlässt, ginge sonst weg und merkte es nicht. */
		const blieben: string[] = [];
		let naechste = Infinity;
		for (const [id, p] of [...this.#reihe]) {
			const g = this.#echt.geraete[id];
			if (g && p.fertig?.(g)) this.#weiter(id, p);
		}
		// Kam sie doch noch, steht nicht länger da, sie habe nicht reagiert.
		if (this.#stumm?.doch()) this.#stumm.schliessen();
		for (const [id, v] of Object.entries(this.#vorab)) {
			const g = this.#echt.geraete[id];
			if (!g) continue;
			if (v.fahrt && v.haengt && v.bis > jetzt) {
				// Lässt jemand am Taster das Tor an und hält es wieder an, kommt die Fahrt zu diesem Tipp vielleicht erst noch.
				const selbst = faehrt_anders(g, v) || v.fertig(g);
				rest[id] = selbst === !!v.selbst ? v : { ...v, selbst };
			} else if (v.fertig(g)) {
				continue;
			} else if (v.fahrt && (v.bewegt || faehrt_los(g, v))) {
				// Er meldet selbst, was er tut, auch wenn jemand anders ihn anhält oder umkehren lässt. Fährt er länger, als je einer brauchte, weiß auch niemand mehr, wohin.
				const ausgefallen = sagt_nichts(g) && !(v.unterwegs && steht_wieder(g, v.unterwegs));
				if ((!g.faehrt && !ausgefallen) || (g.faehrt && v.werte.faehrt && v.werte.faehrt !== g.faehrt) || v.bis <= jetzt) continue;
				rest[id] = v.bewegt ? v : { ...v, bewegt: true };
			} else if (v.unterwegs && steht_wieder(g, v.unterwegs)) {
				// Er fuhr und steht schon wieder, ohne dass die Seite ihn fahren sah.
				continue;
			} else if (v.bis <= jetzt && urteilen && v.nachlauf && v.nachlauf > jetzt) {
				rest[id] = { ...v, werte: { faehrt_wohl: true }, fahrt: { faehrt_wohl: true }, bis: v.nachlauf, nachlauf: undefined };
				naechste = Math.min(naechste, v.nachlauf);
				continue;
			} else if (v.bis <= jetzt && urteilen) {
				if (v.unterwegs?.schon) blieben.push(id);
				else if (!v.leise && !v.regt_sich(g)) stumm.push({ g, v });
				continue;
			} else rest[id] = v;
			naechste = Math.min(naechste, v.bis);
		}
		if (Object.entries(this.#vorab).some(([id, v]) => rest[id] !== v)) {
			const offen = new Set(Object.values(rest).map((v) => v.auftrag));
			const geklaert = Object.values(this.#vorab).map((v) => v.auftrag).filter((a) => !offen.has(a));
			if (geklaert.length) this.#geklaert = new Set([...this.#geklaert, ...geklaert]);
			this.#vorab = rest;
		}
		const haelt: [string, Halt][] = [];
		for (const [id, x] of this.haelt) {
			const [faehrt, aus, bis] = [this.#faehrt(id), x.um + LAEUFT_AUS_MS, x.um + PULSIERT_MS];
			if (faehrt && bis > jetzt) {
				haelt.push([id, x.eben && aus <= jetzt ? { ...x, eben: false } : x]);
				naechste = Math.min(naechste, aus > jetzt ? aus : bis);
				continue;
			}
			if (!faehrt && x.zu && urteilen) blieben.push(id);
		}
		for (const id of blieben) {
			const g = this.#echt.geraete[id];
			if (steht_offen(g)) this.#blieb_offen = { id, schliessen: hinweis_abnehmbar({ text: zugang_satz(this.#echt, g) }, 5000) };
		}
		if (this.#blieb_offen && !steht_offen(this.haus.geraete[this.#blieb_offen.id])) {
			this.#blieb_offen.schliessen();
			this.#blieb_offen = null;
		}
		if (haelt.length < this.haelt.size || haelt.some(([id, x]) => this.haelt.get(id) !== x)) this.haelt = new Map(haelt);
		this.#angebot_pruefen();
		if (stumm.length) {
			// Hat nach „Alle aus“ eine davon nicht reagiert, bleibt „Rückgängig“ daneben stehen.
			const a = stumm.some(({ g }) => this.#angebot && g.id in this.#angebot.lampen) ? this.#angebot : null;
			const schliessen = hinweis_abnehmbar({ text: stumm_text(stumm.map(({ g }) => g)), rueckgaengig: a?.holen }, 5000);
			if (a) Object.assign(a, { schliessen, bis: Date.now() + 5000 });
			this.#stumm = {
				worum: a ? [] : stumm.flatMap(({ g, v }) => [g.id, v.auftrag]),
				doch: () => stumm.every(({ g, v }) => !this.#echt.geraete[g.id] || v.regt_sich(this.#echt.geraete[g.id])),
				schliessen: () => {
					this.#stumm = null;
					// „Rückgängig“ gilt weiter, dann wieder mit seinem eigenen Satz.
					if (a && a === this.#angebot && a.schliessen === schliessen) this.#angebot_zeigen(a, a.bis - Date.now());
					else schliessen();
				}
			};
		}
		if (naechste < Infinity && urteilen) this.#uhr = setTimeout(() => this.#abgleichen(), naechste - jetzt + 20);
	}

	/** Fährt es, oder einer in diesem Raum? */
	#faehrt = (id: string) => (fuer_viele({ id, was: '' }) ? rolllaeden(this.haus, { id, was: '' }) : [this.haus.geraete[id]]).some((g) => g?.faehrt);

	#zeigen(alle: Record<string, Vorab>, auftrag: string, nr: number) {
		const v = this.#neben_der_fahrt(alle, nr);
		const um = performance.now();
		const teile = (id: string, x: Vorab) => (this.#echt.geraete[id]?.art === 'licht' ? [...(this.#vorab[id]?.teile ?? []), { nr, v: x }] : undefined);
		this.#vorab = { ...this.#vorab, ...Object.fromEntries(Object.entries(v).map(([id, x]) => [id, { ...zusammen(teile(id, x) ?? [{ nr, v: x }]), teile: teile(id, x), um, bis: um + x.frist, nachlauf: x.nachlauf && um + x.nachlauf, auftrag, nr, fuhr: this.#echt.geraete[id]?.faehrt, vorher: this.#echt.geraete[id]?.fahrten, haengt: true }])) };
		this.#abgleichen();
	}

	/** Je Gerät der Tipp, mit dem jemand die Lamellen stellte, während der Behang von hier aus noch fuhr. */
	#gestellt = new Map<string, number>();
	#mit_lamellen(id: string, lamellen: Partial<Geraet>) {
		const v = this.#vorab[id];
		const mit = ({ neigung: _, ...x }: Partial<Geraet>) => ({ ...x, ...lamellen });
		if (v?.fahrt) this.#vorab = { ...this.#vorab, [id]: { ...v, werte: mit(v.werte), fahrt: mit(v.fahrt) } };
	}
	/** Sein Ziel und „Stopp“ gehören dann weiter der Fahrt, und die Lamellen stehen nur dabei. Zurück kommt, was für sich steht. */
	#neben_der_fahrt(v: Record<string, Vorab>, nr: number): Record<string, Vorab> {
		return Object.fromEntries(
			Object.entries(v).filter(([id, { werte, fahrt }]) => {
				if (werte.neigung === undefined || fahrt || !this.#vorab[id]?.fahrt) return true;
				this.#gestellt.set(id, nr);
				this.#mit_lamellen(id, werte);
				return false;
			})
		);
	}

	#zuruecknehmen(weg: (id: string, v: Wartend) => boolean) {
		this.#vorab = Object.fromEntries(Object.entries(this.#vorab).filter(([id, v]) => !weg(id, v)));
	}
	/** Nur, was von diesem Tipp noch dasteht. Ein neuerer hat es womöglich schon ersetzt. */
	#aufgeben(nr: number) {
		for (const [id, x] of this.#gestellt) if (x === nr) this.#mit_lamellen(id, {});
		this.#zuruecknehmen((_, v) => (v.teile ? v.teile.every((t) => t.nr === nr) : v.nr === nr));
		for (const [id, v] of Object.entries(this.#vorab)) {
			const teile = v.teile?.filter((t) => t.nr !== nr);
			if (teile && teile.length < v.teile!.length) this.#vorab = { ...this.#vorab, [id]: { ...v, ...zusammen(teile), nr: teile.at(-1)!.nr, teile } };
		}
	}
	#aendern(wie: (id: string, v: Wartend) => Partial<Wartend> | null) {
		this.#vorab = Object.fromEntries(Object.entries(this.#vorab).map(([id, v]) => [id, { ...v, ...wie(id, v) }]));
		this.#abgleichen();
	}
	/** Vielleicht fährt es, aber niemand sagt es. „Stopp“ bleibt noch einen Augenblick da. */
	#zweifel = (v: Wartend): Partial<Wartend> => ({ ...BEANTWORTET, bis: Math.min(v.bis, performance.now() + ZWEIFEL_MS), nachlauf: undefined, leise: true });

	/* ---------------- Rückgängig ---------------- */

	#angebot: Angebot | null = null;
	/** Für welchen Tipp zuletzt eins dastand. Die Antworten überholen sich, und ein älteres träte sonst an die Stelle des jüngeren. */
	#angeboten = 0;
	/** Je Raum und fürs ganze Haus: was man dort zuletzt getippt hat. */
	#licht = new Map<string, string>();

	#angebot_zeigen(a: Angebot, ms: number) {
		a.schliessen = hinweis_abnehmbar({ text: a.text, rueckgaengig: a.holen }, ms);
	}

	/** „Rückgängig“ nach „Alle aus“. Was zurückkann, weiß der Server, hier steht nur, wonach es aussieht. */
	#anbieten(id: string, { nr, lampen }: Zurueck, tipp: number) {
		if (tipp < this.#angeboten) return;
		this.#angeboten = tipp;
		const raum = this.#echt.raeume.find((r) => id === `raum:${r.id}`);
		const n = Object.keys(lampen).length;
		// Nicht „alle“: Eine meldet sich vielleicht nicht, und bis der Hinweis geht, macht jemand eine andere an.
		const text = raum ? `Licht aus: ${raum.name}` : n > 1 ? `${n}\u00a0Lichter aus` : 'Licht aus';
		const holen = async () => {
			this.#angebot = null;
			this.#licht.set(id, 'licht_zurueck');
			const v = licht_zurueck(this.haus, lampen);
			const dieser = this.tipp();
			if (this.#zu_spaet(id, dieser, GILT_MS)) return false;
			this.#vorne(id, dieser.nr);
			this.#zeigen(v, id, dieser.nr);
			const r = await this.#senden(id, { id, was: 'licht_zurueck', wert: nr }, dieser);
			// Wo inzwischen jemand war, bleibt es, wie es ist.
			if (typeof r === 'string') this.#aufgeben(dieser.nr);
			else this.#zuruecknehmen((x, w) => w.nr === dieser.nr && !r.an?.includes(x));
			return typeof r !== 'string';
		};
		this.#angebot = { id, text, lampen, holen, bis: Date.now() + RUECKGAENGIG_MS, schliessen: () => undefined };
		this.#angebot_zeigen(this.#angebot, RUECKGAENGIG_MS);
	}

	#angebot_weg() {
		this.#angebot?.schliessen();
		this.#angebot = null;
	}

	/** Brennt davon alles wieder, etwa weil jemand anders es angemacht hat, gibt es nichts mehr zurückzuholen. War die App eingefroren, ist die Zeit um, ohne dass der Hinweis es gemerkt hat. */
	#angebot_pruefen() {
		const a = this.#angebot;
		if (a && (Date.now() >= a.bis || Object.keys(a.lampen).every((id) => this.haus.geraete[id]?.an !== false || this.haus.geraete[id].weg))) this.#angebot_weg();
	}

	#reihe = new Map<string, Platz>();

	/**
	 * Lampe und Heizung schicken eins nach dem anderen, dann kommen die Werte auch beim Gerät in der Reihenfolge an, in
	 * der jemand geschoben hat. Es wartet höchstens einer, bei einer Lampe einer für die Helligkeit und einer für die Farbe.
	 * `null` heißt: Inzwischen gibt es einen neueren.
	 */
	#anstellen(id: string, v: Vorab | undefined, art: Sorte): Promise<Platz | null> {
		const davor = this.#reihe.get(id);
		if (!davor) return Promise.resolve(this.#platz(id, v));
		for (const w of davor.warten.filter((w) => !gilt_noch(w.sorte, art))) w.dran(false);
		davor.warten = davor.warten.filter((w) => gilt_noch(w.sorte, art));
		return new Promise((los) => davor.warten.push({ sorte: art, dran: (ja) => los(ja ? this.#platz(id, v) : null) }));
	}
	#platz(id: string, v: Vorab | undefined): Platz {
		const p: Platz = { fertig: v?.fertig, uhr: setTimeout(() => this.#weiter(id, p), VORGAENGER_MS), warten: [] };
		this.#reihe.set(id, p);
		return p;
	}
	/** Beantwortet, am Gerät zu sehen oder schon zu lange unterwegs: Der nächste geht hinaus. */
	#weiter(id: string, p: Platz) {
		clearTimeout(p.uhr);
		if (this.#reihe.get(id) !== p) return;
		this.#reihe.delete(id);
		const [naechster, ...rest] = p.warten;
		naechster?.dran(true);
		this.#reihe.get(id)?.warten.push(...rest);
	}

	/* ---------------- Schalten ---------------- */

	readonly #seite = kennung();
	#nr = 0;
	/** Je Ziel der jüngste Tipp. Was aus denen davor wurde, will niemand mehr wissen. */
	#juengster = new Map<string, number>();

	/**
	 * Im Tipp selbst aufrufen: Die Nummer hält die Reihenfolge fest, und die Zeit läuft ab dem Augenblick, in dem der Finger
	 * losließ. `tun` macht das selbst. Wer erst später schickt, holt sich den Tipp vorher und gibt ihn mit.
	 */
	tipp(): Tipp {
		return { nr: ++this.#nr, um: eben_getippt() };
	}

	/** Gilt der Tipp noch? Sonst steht da, warum nichts geschieht. */
	#zu_spaet(id: string, { um }: Tipp, ms: number): boolean {
		if (um > this.#erwacht && performance.now() - um < ms) return false;
		const h = this.#echt;
		hinweis_zeigen({ text: verfallen_text('zu_alt', h.geraete[id]?.lang ?? (h.raeume.find((r) => id === `raum:${r.id}`) ?? h.ablaeufe.find((x) => x.id === id))?.name) }, 5000);
		return true;
	}

	#vorne(schluessel: string, nr: number) {
		this.#juengster.set(schluessel, Math.max(nr, this.#juengster.get(schluessel) ?? 0));
	}

	#nur_lesen() {
		if (!this.#echt.nur_lesen) return false;
		hinweis_zeigen({ text: 'Hus darf nur anzeigen. Den Zugriff änderst du in Home Assistant bei der Integration „Hus“.' }, 5000);
		return true;
	}

	/** Schaltet und zeigt es sofort. `true`, wenn Home Assistant es angenommen hat. */
	async tun(a: Auftrag, tipp = this.tipp()): Promise<boolean> {
		if (this.#nur_lesen()) return false;
		const stopp = a.was === 'stopp';
		const ms = a.was === 'taste' || a.was === 'text' ? TASTE_GILT_MS : GILT_MS;
		// Lamellen stellt man auch, während der Behang noch fährt. Was mit dem ist, und ob „Stopp“ ankam, will man trotzdem wissen. Haben alle nur Lamellen, ist es dasselbe.
		const eins = this.#echt.geraete[a.id];
		const schluessel = a.was === 'neigung' && !(eins ? [eins] : neigende(this.#echt, a)).every((g) => g.nur_lamellen) ? `${a.id} lamellen` : a.id;
		// „Stopp“ kommt nie zu spät.
		if (!stopp && this.#zu_spaet(a.id, tipp, ms)) return false;
		this.#vorne(schluessel, tipp.nr);
		const fahrt = ist_fahrt(this.#echt, a);
		const v = vorab(this.haus, a);
		let gezeigt = false;
		const zeigen = () => {
			if (!gezeigt && this.#juengster.get(schluessel) === tipp.nr) this.#zeigen(v, schluessel, tipp.nr);
			gezeigt = true;
		};
		// Wer es noch einmal versucht, soll nicht weiter „hat nicht reagiert“ lesen.
		if (this.#stumm?.worum.some((x) => x === a.id || x === schluessel)) this.#stumm.schliessen();
		if (a.was === 'licht_aus' || a.was === 'licht_an') this.#licht.set(a.id, a.was);
		if (a.was === 'licht_an') {
			if (a.id === this.#angebot?.id) this.#angebot_weg();
			// Das „Alle aus“ davor gilt nicht mehr. Kam es noch nicht an, brennt alles weiter.
			this.#zuruecknehmen((id, w) => w.werte.an === false && a.id === `raum:${this.#echt.geraete[id]?.raum}`);
		}
		// Was Face ID braucht, erst zeigen, wenn sie zugestimmt hat.
		if (!fragt_nach(this.haus.geraete[a.id], a.was)) zeigen();
		// Rollläden, Tor und Schloss warten nie: „Stopp“ muss sofort hinaus.
		const regler = fuer_lampen(a) || REGLER.includes(this.haus.geraete[a.id]?.art);
		const platz = regler ? await this.#anstellen(a.id, v[a.id], sorte(a)) : null;
		// Er ging nie hinaus. Nennt der neuere nicht alle seine Lampen, stünde an den übrigen sonst noch, was er wollte.
		if (regler && !platz) {
			this.#aufgeben(tipp.nr);
			return true;
		}
		// Ein Ventil fährt nicht: Was nach „Stopp“ gilt, sagt es selbst (lib/vorab.ts).
		const haelt_an = stopp && this.#echt.geraete[a.id]?.art !== 'ventil';
		if (haelt_an || this.haelt.has(schluessel)) {
			this.haelt = new Map([...this.haelt].filter(([x]) => x !== a.id).concat(haelt_an ? [[a.id, { um: performance.now(), zu: this.haus.geraete[a.id]?.faehrt === 'zu', eben: true }]] : []));
			this.#abgleichen();
		}
		// Fährt ein ganzer Raum, gilt es für die Rollläden, die es beim Tippen betraf.
		const ziele = ['pos', 'neigung'].includes(a.was) && !this.#echt.geraete[a.id] ? { ziele: Object.keys(v) } : {};
		const r = await this.#senden(schluessel, { ...a, ...ziele }, tipp, { ms, fahrt, stopp, los: zeigen });
		if (platz) this.#weiter(a.id, platz);
		if (haelt_an) return this.#nach_stopp(a, tipp.nr, r);
		if (r === 'offen' && fahrt) this.#aendern((_, v) => (v.nr === tipp.nr ? { ...this.#zweifel(v), unterwegs: ohne_antwort(v) } : null));
		else if (typeof r === 'string') this.#aufgeben(tipp.nr);
		if (typeof r === 'string') return false;
		zeigen();
		const { fahrten } = r;
		// Einen lässt der Server vielleicht stehen, weil inzwischen die Tür davor aufging.
		if (fahrten) this.#zuruecknehmen((id, v) => v.nr === tipp.nr && !!v.fahrt && !fahrten[id]);
		// Schickte ihn eben schon jemand anders los, hielt ihn inzwischen vielleicht einer am Taster an. Rührt er sich nicht bald, gilt wieder, was er meldet.
		const bald = (v: Wartend) => ({ bis: Math.min(v.bis, performance.now() + ZWEIFEL_MS) });
		if (fahrt) this.#aendern((id, v) => (v.nr === tipp.nr ? { ...BEANTWORTET, ...(fahrten?.[id]?.schon ? bald(v) : {}), unterwegs: fahrten ? fahrten[id] : ohne_antwort(v) } : null));
		if (r.hinweis) hinweis_zeigen({ text: r.hinweis }, 5000);
		// Wer inzwischen schon wieder „An“ getippt hat, braucht es nicht mehr.
		if (r.zurueck && this.#licht.get(a.id) === 'licht_aus') this.#anbieten(a.id, r.zurueck, tipp.nr);
		return true;
	}

	/**
	 * Dass Home Assistant „Stopp“ annahm, heißt nicht, dass es steht. Was fuhr, bleibt stehen, bis es das selbst sagt, und lässt sich
	 * so lange noch einmal anhalten. Kam „Stopp“ gar nicht an, ändert es nichts.
	 */
	#nach_stopp(a: Auftrag, nr: number, r: Antwort | Ohne): boolean {
		if (typeof r === 'string' && this.#juengster.get(a.id) === nr) this.haelt = new Map([...this.haelt].filter(([x]) => x !== a.id));
		if (r === 'offen') return false;
		const dabei = new Set(betrifft(this.#echt, a).filter((id) => (this.#vorab[id]?.nr ?? Infinity) < nr));
		const fahrten: Record<string, Unterwegs | undefined> = typeof r === 'string' ? {} : (r.fahrten ?? Object.fromEntries([...dabei].map((id) => [id, undefined])));
		this.#zuruecknehmen((id) => dabei.has(id) && !(id in fahrten));
		this.#aendern((id, v) => (dabei.has(id) ? { ...BEANTWORTET, unterwegs: fahrten[id], ...(fahrten[id]?.meldet ? {} : this.#zweifel(v)) } : null));
		if (typeof r === 'string') return false;
		if (r.hinweis) hinweis_zeigen({ text: r.hinweis }, 5000);
		return true;
	}

	async ablauf(id: string): Promise<boolean> {
		if (this.#nur_lesen()) return false;
		const tipp = this.tipp();
		if (this.#zu_spaet(id, tipp, GILT_MS)) return false;
		this.#vorne(`ablauf:${id}`, tipp.nr);
		return typeof (await this.#senden(`ablauf:${id}`, { ablauf: id }, tipp, { fahrt: true })) !== 'string';
	}

	/** Man sieht am Haus, was aus dem Auftrag wurde: Er ist geklärt, oder es bewegt sich schon etwas. */
	#sieht_man(auftrag: string): boolean {
		return this.#geklaert.has(auftrag) || Object.entries(this.#vorab).some(([id, v]) => v.auftrag === auftrag && this.#echt.geraete[id] && v.regt_sich(this.#echt.geraete[id]));
	}

	async #senden(schluessel: string, koerper: object, { nr, um }: Tipp, { ms = GILT_MS, fahrt = false, stopp = false, los }: Wie = {}): Promise<Antwort | Ohne> {
		const juengster = () => this.#juengster.get(schluessel) === nr;
		if (juengster()) this.unterwegs = new Set([...this.unterwegs, schluessel]);
		if (this.#geklaert.has(schluessel)) this.#geklaert = new Set([...this.#geklaert].filter((x) => x !== schluessel));
		type MitFrage = Antwort & { freigabe?: import('@simplewebauthn/browser').PublicKeyCredentialRequestOptionsJSON };
		/** `um`: ab wann die Frist läuft. */
		const schicken = async (dazu: object, um: number) => {
			// Wann eine Fahrt verfällt, muss der Server prüfen können. Gleich nach dem Aufwachen weiß die Seite noch nicht, wie spät es dort ist.
			if (fahrt && this.#serveruhr.jetzt() === null) {
				void this.#zeit_holen(true);
				if (!(await this.#serveruhr.bekannt(ZEIT_MS))) throw new AnfrageFehler(OHNE_ZEIT, 0);
				// Inzwischen wollte jemand etwas anderes, oder das Gerät schlief noch einmal.
				if (!juengster()) throw new AnfrageFehler('', 0);
				if (um <= this.#erwacht) throw new AnfrageFehler(verfallen_text('zu_alt'), 0);
			}
			const dann = this.#serveruhr.jetzt(um);
			return anfragen<MitFrage>(this.#echt.anzeige ? '/wand/schalten' : '/schalten', { ...koerper, ...dazu }, { [AUFTRAG_KOPF]: zettel_schreiben({ seite: this.#seite, nr, bis: dann === null ? null : dann + ms }) });
		};
		try {
			let r = await schicken({}, um);
			if (r.freigabe) {
				const { bestaetigen } = await passkey_holen();
				const beweis = await bestaetigen(r.freigabe);
				// Wie lange jemand für Face ID braucht, ist egal: Es gilt ab der Zustimmung.
				const zweite = schicken({ beweis }, performance.now());
				if (juengster()) los?.();
				r = await zweite;
			}
			return r;
		} catch (e) {
			const f = e instanceof AnfrageFehler ? e : null;
			// Der Browser oder ein Proxy schickte ihn zweimal. Der andere ging hinaus, nur seine Antwort kam nicht hierher.
			if (f?.verfallen === 'doppelt') return {};
			const ohne: Ohne = f && (f.unklar || f.ungewiss || (stopp && f.status !== 400)) ? 'offen' : 'nichts';
			// Inzwischen gilt etwas anderes. Was aus dem davor wurde, ist keine Meldung wert, außer „Stopp“ ging nicht mehr hinaus und das nächste ist nicht schon unterwegs.
			const nicht_gehalten = stopp && !!f?.verfallen && (juengster() || !this.haelt.has(schluessel));
			if (!nicht_gehalten && (!juengster() || f?.verfallen === 'ueberholt')) return ohne;
			const text = e instanceof Error ? e.message : 'Das ging nicht.';
			if (text && !(f?.unklar && this.#sieht_man(schluessel))) hinweis_zeigen({ text }, 5000);
			// Eben erst getippt, und dem Server ist es zu alt oder unmöglich: Die Uhren gehen auseinander, etwa weil er neu startete. Die nächste Ansage gilt wieder.
			const uhr_falsch = f?.verfallen === 'zeitlos' || (f?.verfallen === 'zu_alt' && performance.now() - um < ms / 2);
			if (uhr_falsch) this.#serveruhr.vergessen();
			// Das Haus noch einmal ganz lesen, aber nie von selbst noch einmal schalten.
			if ((f?.unklar || uhr_falsch) && this.#quelle) this.#oeffnen();
			return ohne;
		} finally {
			if (juengster()) this.unterwegs = new Set([...this.unterwegs].filter((x) => x !== schluessel));
		}
	}
}

export class AnfrageFehler extends Error {
	constructor(
		text: string,
		readonly status: number,
		/** Hus will es bestätigt haben (lib/aktion.ts › nachfragen). */
		readonly frage?: Frage,
		/** Es ging hinaus, aber von Hus kam nichts zurück: gar nichts, zu spät, oder nur ein Proxy sagte etwas. */
		readonly unklar = false,
		/** Es galt nicht mehr, als es ankam, und es ist nichts geschehen (lib/reihenfolge.ts). */
		readonly verfallen?: Grund,
		/** Hus hat es weitergegeben, aber Home Assistant hat es nicht bestätigt. */
		readonly ungewiss = false
	) {
		super(text);
	}
}

/**
 * Ein POST mit JSON; der Text im Fehler ist für die Person vor dem Bildschirm. Die Frist gilt für
 * jeden Aufruf einzeln: Wie lange jemand für Face ID braucht oder ein Rollladen fährt, zählt nicht mit.
 */
export async function anfragen<T>(weg: string, koerper?: object, kopf: Record<string, string> = {}): Promise<T> {
	const halt = new AbortController();
	const uhr = setTimeout(() => halt.abort(), FRIST_MS);
	let r: Response;
	let d: (T & { fehler?: string; frage?: Frage; verfallen?: Grund; ungewiss?: boolean }) | null;
	try {
		r = await fetch(pfad(weg), { ...(koerper ? { method: 'POST', headers: { 'content-type': 'application/json', ...kopf }, body: JSON.stringify(koerper) } : {}), signal: halt.signal });
		d = await r.json().catch(() => null);
	} catch {
		throw new AnfrageFehler(halt.signal.aborted ? KEINE_ANTWORT : 'Keine Verbindung zu Hus.', 0, undefined, true);
	} finally {
		clearTimeout(uhr);
	}
	if (!d || (!r.ok && typeof d.fehler !== 'string')) throw new AnfrageFehler(KEINE_ANTWORT, r.status, undefined, true);
	if (!r.ok) throw new AnfrageFehler(d.fehler!, r.status, d.frage, false, d.verfallen, !!d.ungewiss);
	return d;
}

export const [live_holen, live_setzen] = createContext<Live>();
