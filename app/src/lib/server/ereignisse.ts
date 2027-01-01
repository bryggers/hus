/**
 * Ereigniskanal für Home Assistant und andere Programme
 * (`GET /api/v1/ereignisse`, docs/api.md). Offene Seiten hören woanders
 * (`/live`, live.ts): Die brauchen jedes Gerät, Programme nur, was allein Hus
 * weiß. Alles im Speicher dieses einen Prozesses; nach einem Neustart
 * verbinden sich die Gegenseiten neu und laden einmal alles.
 */
import type { Freigaben } from '#lib/ha_freigaben';

export type ProtokollArt = 'aufgeschlossen' | 'abgeschlossen' | 'geoeffnet' | 'geschlossen' | 'angehalten' | 'eingeschaltet' | 'ausgeschaltet' | 'ablauf' | 'face_id';
export type Haengt = { text: string; geraete: string[]; stumm: boolean };

export type Ereignis =
	| { art: 'haus' | 'ablaeufe' | 'verbund'; daten: Record<string, never> }
	| { art: 'protokoll'; namen?: boolean; daten: { id: number; art: ProtokollArt; geraet: { id: string; name: string } | null; text: string; wer: string | null; am: string } }
	| { art: 'ablauf'; namen?: boolean; daten: { id: string; name: string; stand: 'gestartet' | 'haengt' | 'fertig'; haengt: Haengt[]; wer: string | null; gestartet_am: string } };

const hoerer = new Set<(e: Ereignis) => void>();
/** Offene Ströme und der Schlüssel, mit dem sie geöffnet wurden. */
const stroeme = new Map<() => void, string>();

/** Meldet einen Kanal an und gibt die Abmeldung zurück. */
export function zuhoeren(fn: (e: Ereignis) => void): () => void {
	hoerer.add(fn);
	return () => hoerer.delete(fn);
}

export function ereignis(e: Ereignis) {
	for (const fn of [...hoerer]) {
		try {
			fn(e);
		} catch {
			// Ein abgerissener Kanal darf die anderen nicht aufhalten.
			hoerer.delete(fn);
		}
	}
}

/** Etwas ist anders, bitte neu laden. */
export const geaendert = (art: 'haus' | 'ablaeufe' | 'verbund') => ereignis({ art, daten: {} });

export const offene_programme = () => stroeme.size;

/** Der Schlüssel gilt nicht mehr: Was damit offen ist, endet sofort. */
export function stroeme_schliessen(schluessel: string) {
	for (const [schliessen, s] of [...stroeme]) if (s === schluessel) schliessen();
}

/** Beim Beenden: Sonst wartet der Server auf offene Ströme. */
export function alle_programme_trennen() {
	for (const schliessen of [...stroeme.keys()]) schliessen();
	stroeme.clear();
}

const HERZSCHLAG_MS = 25_000;

/** Server-Sent Events. Der Strom endet mit dem Schlüssel, mit dem er geöffnet wurde. */
export function programmstrom(signal: AbortSignal, schluessel: string, f: Freigaben | null, gilt: () => Promise<boolean>): Response {
	let aufraeumen = () => {};
	const strom = new ReadableStream<string>({
		start(steuerung) {
			const schreiben = (text: string) => {
				try {
					steuerung.enqueue(text);
				} catch {
					aufraeumen();
				}
			};
			schreiben('retry: 3000\n: verbunden\n\n');
			const abmelden = zuhoeren((e) => {
				if (f && !f.lesen && !(e.art === 'verbund' && f.verbinden)) return;
				if (e.art === 'protokoll' && !(e.daten.art === 'face_id' ? f?.passkeys : (f?.sicherheit ?? true))) return;
				const daten = (e.art === 'ablauf' || e.art === 'protokoll') && !(f?.namen ?? e.namen) ? { ...e.daten, wer: null } : e.daten;
				schreiben(`event: ${e.art}\ndata: ${JSON.stringify(daten)}\n\n`);
			});
			const herz = setInterval(() => schreiben(': herzschlag\n\n'), HERZSCHLAG_MS);
			herz.unref?.();
			const schliessen = () => {
				aufraeumen();
				try {
					steuerung.close();
				} catch {
					// schon zu
				}
			};
			stroeme.set(schliessen, schluessel);
			aufraeumen = () => {
				aufraeumen = () => {};
				clearInterval(herz);
				abmelden();
				stroeme.delete(schliessen);
			};
			signal.addEventListener('abort', schliessen);
			// Zwischen Einlass und Eintragen könnte der Schlüssel widerrufen worden sein.
			void gilt().then((ja) => ja || schliessen(), schliessen);
		},
		cancel: () => aufraeumen()
	});
	return new Response(strom.pipeThrough(new TextEncoderStream()), {
		headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' }
	});
}
