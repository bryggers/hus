/**
 * Spülmaschine, Waschmaschine und Trockner, die selbst sagen, was sie tun (lib/selbst.ts), wo Hus keinen Strom dazu kennt (durchgaenge.ts). Es liest die
 * letzten Stunden im Verlauf nach und hört dann mit. So weiß es auch nach einem Neustart noch, welcher Durchgang es war, und meldet ihn einmal.
 */
import { hat_regel } from '#lib/durchgang';
import type { Geraet } from '#lib/haus';
import { selbst, type Meldung } from '#lib/selbst';
import type { Fertig } from './fertig';
import type { Leitung } from './ha/leitung';
import type { Def, HaZustand } from './ha/modell';

/** Länger als jedes Programm mit dem davor. */
const RUECKBLICK_S = 10 * 3600;
type Maschine = { meldungen: Meldung[]; /** Kennt Hus die letzten Stunden? Vorher sähe eine, die gerade fertig ist, aus wie eine, die nie lief. */ gelesen: boolean };
const maschinen = new Map<string, Maschine>();

export const selbst_von = (d: Def): boolean => d.art === 'maschine' && hat_regel(d.symbol) && !d.begleiter?.leistung;

/** Nach jedem Aufbau. Was in der Zwischenzeit war, liest Hus danach neu. */
export function selbst_einrichten(defs: Def[]): void {
	const gibt = new Set(defs.filter(selbst_von).map((d) => d.id));
	for (const id of maschinen.keys()) if (!gibt.has(id)) maschinen.delete(id);
	for (const id of gibt) maschinen.set(id, { meldungen: maschinen.get(id)?.meldungen ?? [], gelesen: false });
}

export async function selbst_lesen(l: Leitung, jetzt: number, zustand: (id: string) => HaZustand | undefined): Promise<void> {
	const alle = [...maschinen].filter(([, m]) => !m.gelesen);
	if (!alle.length) return;
	const r = await l.frage<Record<string, Meldung[]>>(
		{ type: 'history/history_during_period', start_time: new Date((jetzt - RUECKBLICK_S) * 1000).toISOString(), entity_ids: alle.map(([id]) => id), minimal_response: true, no_attributes: true },
		40_000
	);
	for (const [id, m] of alle) {
		// Auf ganze Sekunden, wie alles, was danach hereinkommt.
		const da = (r[id] ?? []).map(({ s, lu }) => ({ s, lu: Math.floor(lu) }));
		const ende = da.at(-1)?.lu ?? 0;
		m.meldungen = [...da, ...m.meldungen.filter((x) => x.lu > ende)];
		m.gelesen = true;
		// Was sie eben erst gemeldet hat, steht vielleicht noch nicht im Verlauf.
		selbst_gemeldet(id, zustand(id));
	}
}

export function selbst_gemeldet(id: string, z: HaZustand | undefined): void {
	const m = maschinen.get(id);
	const letzte = m?.meldungen.at(-1);
	if (m && z && z.state !== letzte?.s && z.seit >= (letzte?.lu ?? 0)) m.meldungen.push({ s: z.state, lu: z.seit });
}

const stand = (id: string, jetzt: number) => ((m) => (m?.gelesen ? selbst(id, m.meldungen, jetzt) : null))(maschinen.get(id));

/** Jede Minute: Dass sie lange genug still ist, meldet niemand. Zurück kommt, wer dafür nachzusehen ist. */
export function selbst_rechnen(jetzt: number): string[] {
	for (const m of maschinen.values()) {
		const alt = m.meldungen.findLastIndex(({ lu }) => lu <= jetzt - RUECKBLICK_S);
		if (alt > 0) m.meldungen.splice(0, alt);
	}
	return [...maschinen.keys()];
}

/** Seit wann sie läuft, auch über eine Pause hinweg, und für die Wand, wann sie fertig war. */
export function mit_eigener_angabe(g: Geraet, jetzt: number): Geraet {
	const s = stand(g.id, jetzt);
	if (!s || g.weg) return g;
	if (g.an) return s.von ? { ...g, seit: s.von } : g;
	return s.ende ? { ...g, fertig: { von: s.ende.von, erkannt: s.ende.erkannt } } : g;
}

export const selbst_zu_ende = (jetzt: number): Fertig[] => [...maschinen.keys()].flatMap((id) => ((ende) => (ende ? [{ id, ende }] : []))(stand(id, jetzt)?.ende));
export const selbst_laeuft = (id: string, jetzt: number): boolean => !!stand(id, jetzt)?.von;
