/**
 * Was Kraftstoff kostet, und ob das günstig ist. An der Wand steht es beim Auto (lib/wand.ts › leiste). Den Preis nennt ein
 * Sensor in Home Assistant, etwa eine Tankstelle bei Tankerkönig ([eintragen](docs/einrichtung.md#auto)). Günstig ist er im
 * Vergleich mit den letzten zwei Wochen, und die kommen aus der Langzeitstatistik: Den Verlauf hebt Home Assistant
 * üblicherweise nur zehn Tage auf.
 */
import type { Preis } from '#lib/wand';
import { tag_schluessel } from '#lib/zeit';
import { euro_je_liter } from './auto';
import { gemerkt } from './abruf';
import type { HaZustand } from './ha/modell';
import { haus, kraftstoff, noetig } from './haus';
import { grund } from './log';

const TAG_MS = 86_400_000;
const VERGLICHEN_MIT_TAGEN = 14;
/** An so vielen Tagen muss es Preise geben. Vorher weiß Hus nicht, was günstig ist, und ob der Sensor steht. */
const TAGE_MINDESTENS = 7;
/** Der billigste und der teuerste Preis liegen in Tausendsteln so weit auseinander. Schwankt er weniger, ist nichts davon günstig. */
const SPANNE_MINDESTENS = 30;

/** Tausendstel Euro. Mit ganzen Zahlen liegt ein Preis genau auf der Grenze und nicht knapp daneben. */
const t = (euro: number) => Math.round(euro * 1000);

/** Eine Stunde aus der Langzeitstatistik, `start` in Millisekunden. */
export type Stunde = { start: number; min?: number | null; max?: number | null };
/** Eine Null meldet, wer die Sorte gerade nicht hat. Als billigster Preis der zwei Wochen machte sie jeden anderen teuer. */
const mit_preis = (l: Stunde[]) => l.flatMap((s) => (typeof s.min === 'number' && typeof s.max === 'number' && s.min > 0 && s.max < 10 ? [{ start: s.start, min: t(s.min), max: t(s.max) }] : []));
const werte = (l: Stunde[]) => mit_preis(l).flatMap((s) => [s.min, s.max]);
const tage = (l: Stunde[]) => new Set(mit_preis(l).map((s) => tag_schluessel(new Date(s.start)))).size;

/** Euro je Liter, sonst `null`: Der Sensor schweigt oder meint etwas anderes. Eine falsche Zahl wäre schlimmer als keine. */
export function preis_von(z: HaZustand | undefined): number | null {
	if (!z || !/^\d(\.\d+)?$/.test(z.state) || !euro_je_liter(z.attributes.unit_of_measurement ?? '€')) return null;
	return Number(z.state) || null;
}

/** Im untersten Fünftel zwischen dem billigsten und dem teuersten Preis der letzten zwei Wochen. Die laufende Stunde kommt erst dazu, wenn sie um ist, bis auf den Preis von jetzt. */
export function guenstig(preis: number, stunden: Stunde[]): boolean {
	if (tage(stunden) < TAGE_MINDESTENS) return false;
	const l = [...werte(stunden), t(preis)];
	const [tief, hoch] = [Math.min(...l), Math.max(...l)];
	return hoch - tief >= SPANNE_MINDESTENS && (t(preis) - tief) * 5 <= hoch - tief;
}

/**
 * Seit einer Woche derselbe Preis: Dann steht nicht der Preis, sondern der Sensor. Bekommt eine Tankstelle eine neue Kennung,
 * kommt unter der alten nichts mehr, und Home Assistant zeigt weiter den letzten.
 */
export function steht_still(preis: number, stunden: Stunde[], jetzt: Date): boolean {
	const woche = stunden.filter((s) => s.start >= jetzt.getTime() - 7 * TAG_MS);
	return tage(woche) >= TAGE_MINDESTENS && werte(woche).every((w) => w === t(preis));
}

/** So lange wartet die Wand auf den Vergleich. Dauert er länger, gilt so lange der vorige: Müll und Wetter sollen nicht auf Preise warten. */
const GEDULD_MS = 1000;
/** Der letzte gelungene Verlauf je Sensor. Fragt Hus gerade vergeblich, ist er besser als keiner: Sonst käme ein Preis wieder zum Vorschein, der seit einer Woche steht. */
const zuletzt = new Map<string, Stunde[]>();

async function verlauf(entity: string, jetzt: Date): Promise<Stunde[]> {
	if (haus().leitung === 'ja') {
		// Zehn Minuten lang dieselbe Antwort: Eine neue Stunde kommt ohnehin nur jede Stunde dazu.
		const frage = gemerkt(
			`kraftstoff:${entity}`,
			async () => {
				const r = await noetig().frage<Record<string, Stunde[]>>({ type: 'recorder/statistics_during_period', start_time: new Date(jetzt.getTime() - VERGLICHEN_MIT_TAGEN * TAG_MS).toISOString(), period: 'hour', statistic_ids: [entity], types: ['min', 'max'] }, 30_000);
				zuletzt.set(entity, r[entity] ?? []);
			},
			600_000
		).catch((e) => console.warn('Hus: Preise der letzten zwei Wochen nicht gelesen:', grund(e)));
		await Promise.race([frage, new Promise((f) => setTimeout(f, GEDULD_MS))]);
	}
	return zuletzt.get(entity) ?? [];
}

/** `null`: nicht eingetragen, oder es weiß gerade niemand. Fehlt nur der Vergleich, steht der Preis trotzdem da. */
export async function kraftstoffpreis(jetzt = new Date()): Promise<Preis | null> {
	const k = kraftstoff();
	const wert = k && preis_von(k.zustand);
	if (!k || wert === null) return null;
	const stunden = await verlauf(k.entity, jetzt);
	return steht_still(wert, stunden, jetzt) ? null : { wert, guenstig: guenstig(wert, stunden) };
}
