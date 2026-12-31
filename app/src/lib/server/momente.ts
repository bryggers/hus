/**
 * Bilder von dem Moment, in dem eine Kamera eine Person sah: Bis jemand die Mitteilung antippt, ist sie meist wieder weg. Drei kurz
 * nacheinander, denn auf dem ersten kommt sie vielleicht gerade erst ins Bild. Nur im Arbeitsspeicher und nur einen Tag lang.
 */
import { standbild, type Standbild } from './kamera';
import { grund } from './log';

const GILT_S = 24 * 3600;
/** So viele Millisekunden danach. */
const WANN_MS = [0, 1500, 3000];
/** Zeigt eine Kamera ständig auf die Straße, laufen sonst Hunderte auf. */
const HOECHSTENS = 20;

type Moment = { kamera: string; um: number; bilder: (Standbild | undefined)[] };
let momente: Moment[] = [];
const aufraeumen = (jetzt: number) => (momente = momente.filter((m) => jetzt - m.um < GILT_S).slice(-HOECHSTENS));

/** Wirft nicht: Fehlt ein Bild, zeigt die Seite die anderen, und ohne alle drei das von jetzt. */
export async function festhalten(kamera: string, um: number): Promise<void> {
	const m: Moment = { kamera, um, bilder: [] };
	momente.push(m);
	aufraeumen(um);
	await Promise.all(
		WANN_MS.map(async (ms, i) => {
			if (ms) await new Promise((f) => setTimeout(f, ms));
			m.bilder[i] = await standbild(kamera, 'gross').catch((e) => void console.warn(`Hus: Kein Bild von ${kamera} zu diesem Moment:`, grund(e)));
		})
	);
}

/** Die Bilder zu diesem Moment, das älteste zuerst. */
export function moment(kamera: string, um: number, jetzt = Date.now() / 1000): Standbild[] {
	aufraeumen(jetzt);
	return momente.find((m) => m.kamera === kamera && m.um === um)?.bilder.flatMap((b) => b ?? []) ?? [];
}

/** Nach jeder Minute aus hooks.server.ts: Sonst läge das letzte Bild da, bis wieder jemand vor einer Kamera steht. */
export const alte_momente_weg = () => void aufraeumen(Date.now() / 1000);
