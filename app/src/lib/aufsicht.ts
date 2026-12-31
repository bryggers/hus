/**
 * Was an einem Schalter hängt, etwa eine Pumpe, und Hilfe braucht: Es hat sich selbst abgeschaltet (`angaben.stoerung`), oder es läuft viel länger
 * als sonst (`angaben.dauerlauf`). Rein und getestet, wer es bekommt, steht in server/abwesend.ts.
 *
 * Gefragt sind die Sensoren selbst, nicht was Hus zeigt: Dort gilt der Not-Aus vor allem anderen, und eine Pumpe kann trotzdem weiterlaufen.
 */
import type { Anlass } from './abwesend';
import { seit_wann } from './zeit';

/** Ein Sensor: an oder aus, und seit wann. `null`: Er meldet sich gerade nicht, dann gilt, was er zuletzt sagte. Fehlt er ganz, gibt es keinen (mehr). */
export type Fuehler = { an: boolean; seit: number } | null;
/** `stunden`: So lange ohne Pause ist zu lange. */
export type Maschine = { id: string; lang: string; stoerung?: Fuehler; laeuft?: Fuehler; stunden?: number };

/** So lange muss der Not-Aus weg sein, bis er vorbei ist. Wer sie gleich wieder einschaltet, und sie geht wieder aus, hat noch denselben. */
const VORBEI_S = 120;
/** Fing es so kurz vor dem Start von Hus an, weiß es vermutlich noch niemand. Sonst käme nach jedem Neustart dasselbe noch einmal. */
const EBEN_S = 600;

type Stand = { not_aus: { seit: number; weg: number | null; gemeldet: boolean } | null; lauf: { seit: number; gemeldet: boolean } | null };

/** „Seit 09:18 Uhr.“, beim Verschicken: Was die Nacht über wartete, ist dann von gestern. */
export const not_aus_text = (seit: number, jetzt: number): string => `${seit_wann(seit, new Date(jetzt * 1000)).replace('seit', 'Seit')} Uhr.`;

/** Bekommt jede Meldung und merkt sich, was davor war. */
export class Aufsicht {
	private stand = new Map<string, Stand>();
	private wann: number | null = null;

	/** Wann es ohne neue Meldung etwas zu entscheiden gibt, Sekunden. */
	naechste(): number | null {
		return this.wann;
	}

	/** Ihr Not-Aus ging eben weg. Ob er vorbei ist, zeigt sich gleich, so lange soll niemand mehr davon hören. */
	schwankt(id: string): boolean {
		return this.stand.get(id)?.not_aus?.weg != null;
	}

	/** `vorbei`: Diese Mitteilungen haben sich erledigt. Fehlt eine Maschine, etwa im Winter, fängt sie danach von vorn an. */
	sehen(l: Maschine[], jetzt: number): { neu: Anlass[]; vorbei: Pick<Anlass, 'art' | 'id'>[] } {
		const [neu, vorbei, spaeter]: [Anlass[], Pick<Anlass, 'art' | 'id'>[], number[]] = [[], [], []];
		for (const [id, s] of this.stand) {
			if (l.some((m) => m.id === id)) continue;
			if (s.not_aus?.gemeldet) vorbei.push({ art: 'stoerung', id });
			if (s.lauf?.gemeldet) vorbei.push({ art: 'dauerlauf', id });
			this.stand.delete(id);
		}
		for (const m of l) {
			const zuerst = !this.stand.has(m.id);
			const s = this.stand.get(m.id) ?? { not_aus: null, lauf: null };
			this.stand.set(m.id, s);

			// Jemand hat den Sensor oder die Grenze aus der Einrichtung genommen.
			if (m.stoerung === undefined && s.not_aus) {
				if (s.not_aus.gemeldet) vorbei.push({ art: 'stoerung', id: m.id });
				s.not_aus = null;
			}
			if ((m.laeuft === undefined || !m.stunden) && s.lauf) {
				if (s.lauf.gemeldet) vorbei.push({ art: 'dauerlauf', id: m.id });
				s.lauf = null;
			}
			// Ging er weg und kam erst später wieder, ist es ein neuer, auch wenn Hus die Pause nicht zu Ende sah, etwa ohne Leitung.
			if (m.stoerung?.an && s.not_aus?.weg != null && m.stoerung.seit - s.not_aus.weg >= VORBEI_S) s.not_aus = null;
			if (m.stoerung?.an) {
				if (s.not_aus) s.not_aus.weg = null;
				else {
					const gemeldet = !zuerst || jetzt - m.stoerung.seit <= EBEN_S;
					s.not_aus = { seit: m.stoerung.seit, weg: null, gemeldet };
					if (gemeldet) neu.push({ art: 'stoerung', id: m.id, titel: `${m.lang}: Not-Aus`, um: m.stoerung.seit });
				}
			} else if (s.not_aus) {
				if (m.stoerung) s.not_aus.weg ??= jetzt;
				if (s.not_aus.weg !== null) {
					if (jetzt - s.not_aus.weg < VORBEI_S) spaeter.push(s.not_aus.weg + VORBEI_S);
					else {
						if (s.not_aus.gemeldet) vorbei.push({ art: 'stoerung', id: m.id });
						s.not_aus = null;
					}
				}
			}

			if (m.laeuft && !m.laeuft.an) {
				if (s.lauf?.gemeldet) vorbei.push({ art: 'dauerlauf', id: m.id });
				s.lauf = null;
			} else if (m.laeuft && m.stunden) {
				// War der Sensor oder Home Assistant dazwischen weg, stand sie vielleicht kurz: Dann zählt es von vorn, „ohne Pause“ soll stimmen.
				if (s.lauf?.gemeldet && m.laeuft.seit > s.lauf.seit) vorbei.push({ art: 'dauerlauf', id: m.id });
				if (!s.lauf || m.laeuft.seit > s.lauf.seit) s.lauf = { seit: m.laeuft.seit, gemeldet: false };
				const ab = s.lauf.seit + m.stunden * 3600;
				if (!s.lauf.gemeldet && jetzt < ab) spaeter.push(ab);
				else if (!s.lauf.gemeldet) {
					s.lauf.gemeldet = true;
					if (!zuerst || jetzt - ab <= EBEN_S) neu.push({ art: 'dauerlauf', id: m.id, titel: `${m.lang} läuft seit ${m.stunden === 1 ? 'einer Stunde' : `${m.stunden}\u00a0Stunden`}`, text: `Ohne Pause ${seit_wann(s.lauf.seit, new Date(jetzt * 1000))} Uhr.`, um: jetzt });
				}
			}
		}
		this.wann = spaeter.length ? Math.min(...spaeter) : null;
		return { neu, vorbei };
	}
}
