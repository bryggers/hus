/**
 * Was sich am Haus tut, für alle Seiten, die gerade offen sind (`/live`,
 * aus Vink). Ein Prozess, also reicht eine Menge im Speicher. Verpasstes
 * reicht niemand nach: Wer sich verbindet, bekommt zuerst das ganze Haus.
 */
import type { Aenderung } from '#lib/haus';
import { grund } from './log';

/** `neu`: Räume oder Geräte sind andere, bitte das ganze Haus neu holen. */
export type Ereignis = { art: 'aenderung'; daten: Aenderung } | { art: 'neu' };

/** Die Uhr, nach der Aufträge gelten (lib/reihenfolge.ts). Sie läuft gleichmäßig, auch wenn jemand die des Rechners stellt. */
export const serverzeit = () => performance.timeOrigin + performance.now();

type Hoerer = (e: Ereignis) => void;
const hoerer = new Set<Hoerer>();
/** Zu wem ein Strom gehört. In Home Assistant geöffnet gibt es keine Sitzung, nur die Person. */
type Wem = { sitzung: string | null; person: string };
const stroeme = new Map<() => void, Wem>();

export function melden(e: Ereignis) {
	for (const h of hoerer) h(e);
}

export const offene_stroeme = () => stroeme.size;

/**
 * Server-Sent Events. `anfang` kommt sofort, alle 20 Sekunden ein Puls:
 * Proxys halten die Verbindung sonst für tot, und der Browser merkt an seinem
 * Ausbleiben, dass sie es ist. Jedes Ereignis trägt als Kennung, wann es losging: So
 * merkt der Browser, wenn ihm eine stockende Leitung nur noch Altes liefert, und weiß,
 * wie spät es beim Server ist (lib/serveruhr.ts). Der Strom endet mit der Sitzung, mit
 * der er geöffnet wurde, und mit der Person.
 *
 * Für einen Bildschirm an der Wand: `nur` sagt, was von einer Änderung hinausgeht (`null`: nichts), und alle `ganz_ms` kommt
 * das ganze Haus noch einmal. Er bleibt monatelang offen, und niemand sähe ihm an, wenn ihm eine Änderung fehlte.
 *
 * Für Gäste: Sagt `zu` ja, geht nichts mehr hinaus, auch nicht die Änderung, die es dazu brachte. Die Seite erfährt es und geht.
 */
export function ereignisstrom(signal: AbortSignal, wem: Wem, gilt: () => Promise<boolean>, anfang: () => unknown, { nur = (a) => a, ganz_ms = Infinity, zu = () => false }: { nur?: (a: Aenderung) => Aenderung | null; ganz_ms?: number; zu?: () => boolean } = {}): Response {
	let aufraeumen = () => {};
	const strom = new ReadableStream<string>({
		start(steuerung) {
			const senden = (name: string, daten: unknown, davor = '') => steuerung.enqueue(`${davor}id: ${serverzeit()}\nevent: ${name}\ndata: ${JSON.stringify(daten)}\n\n`);
			senden('uhr', serverzeit(), 'retry: 2000\n');
			let ganz_um = 0;
			const ganz = () => {
				senden('haus', anfang());
				ganz_um = serverzeit();
			};
			ganz();
			/** Scheitert das, endet der Strom. Pulste er weiter, hielte die Seite ein altes Haus für das von jetzt; so holt sie sich das ganze. */
			const oder_zu = (tun: () => void) => {
				try {
					tun();
				} catch (x) {
					console.warn('Hus: Eine offene Seite bekam nicht mehr alles mit und verbindet sich neu:', grund(x));
					schliessen();
				}
			};
			const h: Hoerer = (e) =>
				oder_zu(() => {
					if (zu()) {
						senden('zu', null);
						return schliessen();
					}
					if (e.art === 'neu') return ganz();
					const daten = nur(e.daten);
					if (daten) senden('aenderung', daten);
				});
			hoerer.add(h);
			const puls = setInterval(() => {
				oder_zu(() => {
					senden('puls', serverzeit());
					if (serverzeit() - ganz_um >= ganz_ms) ganz();
				});
				// Endet die Sitzung am Server vorbei (werkzeuge/konto.ts), sagt es sonst niemand. Antwortet nur die Datenbank nicht, bleibt der Strom.
				void gilt().then((ja) => ja || schliessen(), () => undefined);
			}, 20_000);
			const schliessen = () => {
				aufraeumen();
				try {
					steuerung.close();
				} catch {
					/* schon zu */
				}
			};
			stroeme.set(schliessen, wem);
			aufraeumen = () => {
				hoerer.delete(h);
				stroeme.delete(schliessen);
				clearInterval(puls);
			};
			signal.addEventListener('abort', schliessen);
			// Zwischen Einlass und Eintragen könnte die Sitzung geendet haben.
			void gilt().then((ja) => ja || schliessen(), schliessen);
		},
		cancel: () => aufraeumen()
	});
	return new Response(strom.pipeThrough(new TextEncoderStream()), {
		headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' }
	});
}

/** Die Sitzung ist weg: Was damit offen ist, endet sofort. */
export function stroeme_schliessen(sitzung: string) {
	for (const [schliessen, w] of [...stroeme]) if (w.sitzung === sitzung) schliessen();
}

/** Die Person gehört nicht mehr dazu, auch nicht über Home Assistant. */
export function stroeme_der_person_schliessen(person: string) {
	for (const [schliessen, w] of [...stroeme]) if (w.person === person) schliessen();
}

/** Beim Beenden: Sonst wartet der Server auf offene Ströme. */
export function alle_stroeme_schliessen() {
	for (const s of [...stroeme.keys()]) s();
	stroeme.clear();
}
