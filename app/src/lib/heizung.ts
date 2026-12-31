/**
 * Eine Heizung, die nur läuft, wenn etwas nicht stimmt oder jemand sie braucht: Hus sagt, wenn sie angeht und wenn sie wieder aus ist. Rein und getestet,
 * wer es bekommt, steht in server/abwesend.ts.
 *
 * Ob sie läuft, weiß je nach Thermostat ein Sensor (`angaben.heizt`) oder die Leistung am Stecker (`angaben.heizt_ab`). Kurzes Takten meldet Hus nicht.
 */
import type { Anlass } from './abwesend';
import { uhrzeit } from './zeit';

/** `laeuft`: `null`, wenn der Sensor sich gerade nicht meldet, dann gilt, was er zuletzt sagte. `seit`: seit wann der Sensor es sagt, wenn er es weiß. */
export type Heizung = { id: string; lang: string; laeuft: boolean | null; seit?: number; watt?: number | null };

/** So lange muss sie laufen, bis Hus es sagt: Ein Thermostat, das kurz anspringt, ist keine Meldung. */
export const ANLAUF_S = 180;
/** So lange muss sie aus sein, bis Hus „aus“ sagt: Ein Regler, der nur kurz pausiert, ist es nicht. */
export const PAUSE_S = 300;

/** `still`: Sie lief schon, als Hus anfing zuzuhören, dann gibt es auch kein „aus“ mit einer Dauer, die nicht stimmt. */
type Stand = { seit: number | null; angesagt: boolean; still: boolean; pause: number | null; watt: number | null };

export const dauer_text = (s: number): string => {
	const min = Math.max(1, Math.round(s / 60));
	const [h, m] = [Math.floor(min / 60), min % 60];
	const stunden = h ? `${h}\u00a0${h === 1 ? 'Stunde' : 'Stunden'}` : '';
	const minuten = m || !h ? `${m}\u00a0${m === 1 ? 'Minute' : 'Minuten'}` : '';
	return [stunden, minuten].filter(Boolean).join(' ');
};

/** Auf zehn Watt genau, wie überall in Hus. */
const watt_text = (w: number | null | undefined): string => (typeof w === 'number' && w > 0 ? `, ${(Math.round(w / 10) * 10).toLocaleString('de-DE')}\u00a0W` : '');

/** Bekommt jede Meldung und merkt sich, was davor war. */
export class Heizwache {
	private stand = new Map<string, Stand>();
	private wann: number | null = null;

	/** Wann es ohne neue Meldung etwas zu entscheiden gibt, Sekunden. */
	naechste(): number | null {
		return this.wann;
	}

	sehen(l: Heizung[], jetzt: number): Anlass[] {
		const [neu, spaeter]: [Anlass[], number[]] = [[], []];
		// Fehlt eine Heizung in der Einrichtung, ist sie vergessen. Was sie gerade tat, wusste ohnehin niemand mehr.
		for (const id of this.stand.keys()) if (!l.some((h) => h.id === id)) this.stand.delete(id);
		for (const h of l) {
			const zuerst = !this.stand.has(h.id);
			const s = this.stand.get(h.id) ?? { seit: null, angesagt: false, still: false, pause: null, watt: null };
			this.stand.set(h.id, s);
			if (h.laeuft === null) {
				// Ohne Auskunft läuft die Uhr weiter, damit nach einem Aussetzer nichts hängen bleibt.
				if (s.seit !== null && !s.angesagt && s.seit + ANLAUF_S > jetzt) spaeter.push(s.seit + ANLAUF_S);
				continue;
			}
			if (h.laeuft) {
				s.pause = null;
				if (typeof h.watt === 'number') s.watt = h.watt;
				// Lief sie schon, als Hus anfing zuzuhören, sagt es nichts: Sonst käme nach jedem Neustart dasselbe noch einmal.
				if (s.seit === null) [s.seit, s.angesagt, s.still] = [h.seit ?? jetzt, zuerst, zuerst];
				if (!s.angesagt && jetzt - s.seit >= ANLAUF_S) {
					s.angesagt = true;
					neu.push({ art: 'heizung', id: h.id, titel: `${h.lang} ist an`, text: `Seit ${uhrzeit(new Date(s.seit * 1000))} Uhr${watt_text(s.watt)}.`, um: s.seit });
				} else if (!s.angesagt) spaeter.push(s.seit + ANLAUF_S);
			} else if (s.seit !== null) {
				s.pause ??= jetzt;
				if (jetzt - s.pause < PAUSE_S) spaeter.push(s.pause + PAUSE_S);
				else {
					if (s.angesagt && !s.still) neu.push({ art: 'heizung_aus', id: h.id, titel: `${h.lang} ist aus`, text: `Lief ${dauer_text(s.pause - s.seit)}.`, um: jetzt });
					[s.seit, s.angesagt, s.still, s.pause, s.watt] = [null, false, false, null, null];
				}
			}
		}
		this.wann = spaeter.length ? Math.min(...spaeter) : null;
		return neu;
	}
}
