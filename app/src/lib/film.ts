/**
 * Das Livebild einer Kamera im Browser. Home Assistant liefert es als HLS: eine Liste, die
 * wächst, und Stücke von einer Sekunde. Hus setzt sie selbst zusammen (Media Source), statt
 * die Liste dem Player zu geben: Chrome und Firefox kennen HLS oft nicht, und Apples Player
 * hinkt ohne HTTP/2 weit hinterher oder bleibt am ersten Bild hängen, etwa in Home Assistant.
 * So läuft es überall gleich und ist etwa zwei Sekunden alt. Hus rechnet mit, wie alt: „live“
 * steht nur darüber, solange Neues ankommt. Die Liste zu lesen ist rein und getestet.
 */
import { alter_text, FRISCH_S } from './kamera';

export type Stueck = {
	segment: number;
	/** `null`: das ganze Segment, wenn Home Assistant keine Teile nennt. */
	teil: number | null;
	adresse: string;
	/** Sekunden. */
	dauer: number;
	/** Hier fängt ein ganzes Bild an, vorher sähe man nichts. */
	einstieg: boolean;
	/** Hier hat die Kamera neu angefangen. An das Stück davor passt es nicht. */
	bruch: boolean;
};

const NAME = /segment\/(\d+)(?:\.(\d+))?\.m4s/;

export function liste_lesen(text: string): Stueck[] {
	const l: Stueck[] = [];
	let [bruch, ganz] = [false, 0];
	for (const zeile of text.split('\n')) {
		// Die Marke bleibt an ihrem Segment, bis es aus der Liste fällt.
		if (/^#EXT-X-DISCONTINUITY\s*$/.test(zeile)) bruch = true;
		if (zeile.startsWith('#EXTINF:')) ganz = Number.parseFloat(zeile.slice(8)) || 0;
		const teil = zeile.startsWith('#EXT-X-PART:');
		const m = teil || (zeile && !zeile.startsWith('#')) ? NAME.exec(zeile) : null;
		if (!m) continue;
		const segment = Number(m[1]);
		// Das ganze Segment steht hinter seinen Teilen noch einmal da.
		if (!teil && l.at(-1)?.segment === segment) continue;
		l.push({
			segment,
			teil: m[2] === undefined ? null : Number(m[2]),
			adresse: m[0],
			dauer: teil ? Number(/DURATION=([\d.]+)/.exec(zeile)?.[1] ?? 0) : ganz,
			einstieg: !teil || zeile.includes('INDEPENDENT=YES'),
			bruch
		});
		bruch = false;
	}
	return l;
}

export const sekunden = (l: Stueck[]) => l.reduce((n, s) => n + s.dauer, 0);

/** Womit es anfängt: so weit hinten wie möglich, aber mit einem Stück Vorrat und nie über einen Bruch hinweg. */
export function anfang(l: Stueck[]): Stueck[] {
	const mit_vorrat = l.findLastIndex((s, n) => s.einstieg && n < l.length - 1);
	const i = mit_vorrat < 0 ? l.findLastIndex((s) => s.einstieg) : mit_vorrat;
	return l.slice(Math.max(0, i, l.findLastIndex((s) => s.bruch)));
}

const nach = (a: Stueck, b: Stueck) => a.segment - b.segment || (a.teil ?? 0) - (b.teil ?? 0);

/** Was nach dem letzten Stück dazukam. `null`: Es passt nicht daran, weil etwas fehlt oder die Kamera neu angefangen hat. */
export function danach(l: Stueck[], zuletzt: Stueck): Stueck[] | null {
	const neu = l.filter((s) => nach(s, zuletzt) > 0);
	if (!neu.length) return [];
	const lueckenlos = neu[0].segment === zuletzt.segment ? (neu[0].teil ?? 0) === (zuletzt.teil ?? 0) + 1 : neu[0].segment === zuletzt.segment + 1 && !neu[0].teil;
	return lueckenlos && !neu.some((s) => s.bruch) ? neu : null;
}

/** Kam mehr dazu, als es noch aufholt, fängt es hinten neu an, sofern dort ein ganzes Bild steht. */
export function aufholen(l: Stueck[], zuletzt: Stueck, dazu: Stueck[]): Stueck[] {
	if (sekunden(dazu) <= SPRUNG) return dazu;
	const a = anfang(l);
	return nach(a[0], zuletzt) > 0 ? a : dazu;
}

/** Die Frage nach dem nächsten Stück. Home Assistant antwortet, sobald es da ist. */
export const frage_nach = ({ segment, teil }: Stueck) => (teil === null ? `playlist.m3u8?_HLS_msn=${segment + 1}` : `playlist.m3u8?_HLS_msn=${segment}&_HLS_part=${teil + 1}`);

/** In solchen Schritten kommt Neues, in Sekunden. Ältere Segmente nennt die Liste immer im Ganzen, sie zählen nur, wenn es keine Teile gibt. */
export function schritt(l: Stueck[]): number {
	const teile = l.filter((s) => s.teil !== null);
	return Math.max(...(teile.length ? teile : l).map((s) => s.dauer));
}

const ist_live = (alt_ms: number) => Math.round(alt_ms / 1000) <= FRISCH_S;
/** Was über dem Film steht: „live“ oder „vor 9 s“. */
export const film_text = (alt_ms: number) => (ist_live(alt_ms) ? 'live' : alter_text(0, alt_ms));

/* ------------------------------------------------------------------ */
/* Abspielen                                                            */
/* ------------------------------------------------------------------ */

/** So weit hinter dem Ende spielt es, in Sekunden. Weniger, und jedes Zögern im Netz hielte es an. */
const HINTEN = 1.5;
/** Mehr holt es nicht mehr auf, es springt. */
const SPRUNG = 5;
/** Kommt Neues nur in größeren Schritten (`ll_hls: false`), ruckte der Film und wäre zehn Sekunden alt. Standbilder sind dann besser. */
const GROESSTER_SCHRITT = 2.5;
/** So viel Vergangenes bleibt im Speicher. */
const BEHALTEN = 15;

/** Am iPhone heißt sie anders, und ältere haben keine. Dort bleibt es bei Standbildern. */
const Quelle = (): typeof MediaSource | undefined => (globalThis as { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource ?? globalThis.MediaSource;

const ereignis = (wer: EventTarget, name: string, signal: AbortSignal) =>
	new Promise<void>((ok, nein) => {
		signal.throwIfAborted();
		// Beide wieder abnehmen: Es sind mehrere in der Sekunde, und das Signal lebt so lange wie der Film.
		const da = () => (weg(), ok());
		const ab = () => (weg(), nein(signal.reason));
		const weg = () => {
			wer.removeEventListener(name, da);
			signal.removeEventListener('abort', ab);
		};
		wer.addEventListener(name, da);
		signal.addEventListener('abort', ab);
	});
const pause = (ms: number) => new Promise((w) => setTimeout(w, ms));

/** Was beim Zusammensetzen auffällt und die Wacht wissen muss. */
type Lage = {
	/** Um so viel geht die Uhr hier der im Film vor, in Millisekunden. Daraus folgt, wie alt das gezeigte Bild ist. */
	versatz: number;
	/** Es kam etwas an, das in der ersten Liste noch nicht stand. Fällt eine Kamera aus, hält Home Assistant ihre letzten Stücke weiter bereit. */
	neues: boolean;
	/** Der Browser verlangt erst einen Tipp, etwa das iPhone im Stromsparmodus. */
	verboten: boolean;
};

/** Endet nur mit einem Fehler, oder mit `false`, wenn es hier keinen Film gibt. */
async function zusammensetzen(v: HTMLVideoElement, basis: string, signal: AbortSignal, lage: Lage): Promise<false> {
	const fragen = (datei: string) => fetch(`${basis}/${datei}`, { cache: 'no-store', signal });
	const holen = async (datei: string) => {
		const r = await fragen(datei);
		if (!r.ok) throw new Error(String(r.status));
		return r;
	};
	const MS = Quelle();
	if (!MS) return false;
	const typ = `video/mp4; codecs="${/CODECS="([^"]+)"/.exec(await (await holen('master_playlist.m3u8')).text())?.[1]}"`;
	if (!MS.isTypeSupported(typ)) return false;
	let l = liste_lesen(await (await holen('playlist.m3u8')).text());
	let um = Date.now();
	if (!l.length) throw new Error('Die Liste ist leer.');
	const takt = schritt(l);
	if (takt > GROESSTER_SCHRITT) return false;
	const hinten = Math.max(HINTEN, takt * 1.25);

	const quelle = new MS();
	// Sonst gibt das iPhone die Quelle nicht frei.
	v.disableRemotePlayback = true;
	const adresse = URL.createObjectURL(quelle);
	const offen = ereignis(quelle, 'sourceopen', signal);
	v.src = adresse;
	await offen.finally(() => URL.revokeObjectURL(adresse));
	const puffer = quelle.addSourceBuffer(typ);
	const warten = () => (puffer.updating ? ereignis(puffer, 'updateend', signal) : Promise.resolve());
	const anhaengen = async (datei: string) => {
		const daten = await (await holen(datei)).arrayBuffer();
		await warten();
		puffer.appendBuffer(daten);
		await warten();
		if (v.error) throw v.error;
	};

	await anhaengen('init.mp4');
	let neu = anfang(l);
	let zuletzt = neu[0];
	let laeuft = false;
	for (;;) {
		for (const s of neu) {
			await anhaengen(s.adresse);
			zuletzt = s;
		}
		const b = v.buffered;
		if (b.length) {
			const [von, bis] = [b.start(b.length - 1), b.end(b.length - 1)];
			// Das letzte Stück war spätestens fertig, als die Liste kam. Die knappste Schätzung ist die beste.
			lage.versatz = Math.min(lage.versatz, um - 1000 * bis);
			if (!laeuft || v.currentTime < von || bis - v.currentTime > SPRUNG) v.currentTime = Math.max(von + 0.01, bis - hinten);
			// Unmerklich schneller, bis es wieder aufgeholt hat.
			v.playbackRate = bis - v.currentTime > hinten + 1 ? 1.08 : 1;
			// Nicht darauf warten: Hält das iPhone die Seite an, etwa für einen Anruf, antwortet es vielleicht nie.
			if (v.paused) v.play().catch((x: unknown) => (lage.verboten ||= (x as { name?: string })?.name === 'NotAllowedError'));
			laeuft = true;
			if (v.currentTime - b.start(0) > 2 * BEHALTEN) {
				puffer.remove(0, v.currentTime - BEHALTEN);
				await warten();
			}
		}
		const r = await fragen(frage_nach(zuletzt));
		if (r.status === 404) {
			// Zwei Sekunden lang kam bei Home Assistant nichts an. Setzt nur die Kamera kurz aus, geht es gleich weiter.
			void r.body?.cancel();
			neu = [];
			await pause(1000);
			continue;
		}
		if (!r.ok) throw new Error(String(r.status));
		l = liste_lesen(await r.text());
		um = Date.now();
		const dazu = danach(l, zuletzt);
		if (!dazu) throw new Error('Das Livebild hat neu angefangen.');
		lage.neues ||= dazu.length > 0;
		neu = aufholen(l, zuletzt, dazu);
		// Wartet Home Assistant nicht bis zum nächsten Stück, fragt Hus nicht in einem fort.
		if (!neu.length) await pause(500);
	}
}

/** So lange darf nichts Neues zu sehen sein, dann fängt er von vorn an. Bis dahin steht sein Alter da. */
const VERLOREN_MS = 8000;
/** Zum ersten Stück braucht Home Assistant bis zu zehn Sekunden. */
const FAENGT_AN_MS = 30_000;
/** So oft fängt er vergebens an, dann bleibt es bei Standbildern: Scheitert der Film, meldet Home Assistant manche Kamera ganz ab. */
const ANLAEUFE = 3;
/** Erst wenn er so lange lief, war es nicht vergebens. */
const GELUNGEN_MS = 20_000;

/** Wie oft er schon vergebens anfing. Das hebt die Seite auf, denn dabei kann die Kamera verschwinden und wiederkommen. */
export type Anlaeufe = { zahl: number };

/**
 * Zeigt das Livebild in `v`, solange es geht. `melden` sagt, was darübersteht: „live“ oder „vor 9 s“,
 * und `null`, solange es nichts zu sehen gibt. Gibt das Aufhören zurück.
 */
export function film_zeigen(v: HTMLVideoElement, basis: string, anlaeufe: Anlaeufe, melden: (steht: string | null) => void): () => void {
	let halt = new AbortController();
	let nochmal: ReturnType<typeof setTimeout> | undefined;
	const neue_lage = (): Lage => ({ versatz: Infinity, neues: false, verboten: false });
	let lage = neue_lage();
	/** Zeiten dieses Anlaufs. `seit` 0: Gerade läuft keiner. */
	let [seit, gut_seit, zuletzt_gut] = [0, 0, 0];
	let [stelle, schritte] = [0, 0];
	let gesagt: string | null = null;
	const sagen = (steht: string | null) => {
		if (steht !== gesagt) melden((gesagt = steht));
	};

	function aufraeumen() {
		seit = 0;
		halt.abort();
		sagen(null);
		v.removeAttribute('src');
		v.load();
	}
	function vergebens() {
		aufraeumen();
		if (anlaeufe.zahl < ANLAEUFE) nochmal = setTimeout(anfangen, 1000 * 2 ** anlaeufe.zahl);
	}
	function anfangen() {
		const dieser = (halt = new AbortController());
		lage = neue_lage();
		[seit, gut_seit, zuletzt_gut, stelle, schritte] = [Date.now(), 0, 0, 0, 0];
		anlaeufe.zahl++;
		zusammensetzen(v, basis, dieser.signal, lage).then(
			() => {
				// Hier gibt es keinen, auch beim nächsten Mal nicht.
				anlaeufe.zahl = ANLAEUFE;
				vergebens();
			},
			() => dieser.signal.aborted || vergebens()
		);
	}

	const wacht = setInterval(() => {
		if (!seit) return;
		const jetzt = Date.now();
		const alt = lage.versatz === Infinity ? Infinity : jetzt - lage.versatz - 1000 * v.currentTime;
		if (v.currentTime !== stelle) [stelle, schritte] = [v.currentTime, schritte + 1];
		// Der erste Sprung ans Ende ist noch kein Film.
		const gut = lage.neues && ist_live(alt) && schritte > 2 && !v.paused && v.videoWidth > 0;
		if (gut) {
			zuletzt_gut = jetzt;
			gut_seit ||= jetzt;
			if (jetzt - gut_seit > GELUNGEN_MS) anlaeufe.zahl = 0;
		} else gut_seit = 0;
		if (gut || gesagt) sagen(film_text(alt));
		if (lage.verboten) anlaeufe.zahl = ANLAEUFE;
		if (lage.verboten || jetzt - (zuletzt_gut || seit) > (zuletzt_gut ? VERLOREN_MS : FAENGT_AN_MS)) vergebens();
	}, 400);

	if (anlaeufe.zahl < ANLAEUFE) anfangen();
	return () => {
		clearInterval(wacht);
		clearTimeout(nochmal);
		aufraeumen();
	};
}
