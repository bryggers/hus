/**
 * Was Hus von selbst meldet: dass es klingelt, dass eine Kamera eine Person sieht, und, solange niemand da ist, dass eine Tür
 * aufgeht oder ein Bote ein Paket ablegt. Rein und getestet, wer es bekommt, steht in server/abwesend.ts.
 *
 * Tore melden sich nicht: Wer mit dem Auto kommt, öffnet eins, bevor Home Assistant weiß, dass er da ist. Fenster mit Antrieb auch nicht:
 * Die öffnet oft eine Automation, gerade wenn niemand da ist.
 */
import type { Da, Geraet, Stellung } from './haus';
import { stunde_jetzt, uhrzeit, zwischen } from './zeit';

/** `stoerung` und `dauerlauf` kommen aus lib/aufsicht.ts, `heizung` und `heizung_aus` aus lib/heizung.ts. */
export type Anlassart = 'tueren' | 'paket' | 'klingel' | 'person' | 'stoerung' | 'dauerlauf' | 'heizung' | 'heizung_aus';
export type Anlass = {
	art: Anlassart;
	/** Die Tür, die Klingel, die Kamera oder der Schalter, an dem eine Maschine hängt. */
	id: string;
	titel: string;
	text?: string;
	/** Was stattdessen dasteht, wenn es erst später ankommt. */
	spaet?: string;
	/** Wann es war, Sekunden. */
	um: number;
	/** Jemand ist da. Dann bekommt es nur, wer es auch dann wissen will. */
	da?: true;
	/** klingel, wenn jemand da ist: sofort, oder weil nach zwanzig Sekunden noch niemand aufgemacht hat. */
	wann?: 'sofort' | 'gewartet';
};

/**
 * Was jede Person für sich ausschaltet (Einstellungen › Konto). Ohne Eintrag ist es an. `klingel_da` und `person_nachts`: auch, wenn jemand
 * da ist. Ist `klingel_sofort` aus, kommt die Klingel dann erst, wenn niemand aufmacht.
 */
export const SCHALTER = ['tueren', 'paket', 'klingel', 'klingel_da', 'klingel_sofort', 'person', 'person_nachts'] as const;
export type Schaltername = (typeof SCHALTER)[number];
/** Eine Maschine stellt man einzeln ab, mit ihrer Kennung. */
export function will(aus: ReadonlySet<string>, a: Pick<Anlass, 'art' | 'da' | 'wann'> & { id?: string }): boolean {
	if (a.art === 'stoerung' || a.art === 'dauerlauf' || a.art === 'heizung' || a.art === 'heizung_aus') return !aus.has(a.id!);
	if (aus.has(a.art)) return false;
	if (!a.da) return true;
	return a.art === 'person' ? !aus.has('person_nachts') : !aus.has('klingel_da') && aus.has('klingel_sofort') === (a.wann === 'gewartet');
}
/** Dieselbe Wahl in einem Wort, für die Einstellungen. */
export type Klingel_da = 'sofort' | 'warten' | 'nie';
export const klingel_da = (aus: ReadonlySet<string>): Klingel_da => (aus.has('klingel_da') ? 'nie' : aus.has('klingel_sofort') ? 'warten' : 'sofort');

/** `paket`: Hier legen Boten etwas ab, als Ort in einem Satz, „im Schuppen“, und was dabei aufgeht, „der Schuppen“. `stumm`: ein Tor, es zählt nur mit. */
export type Oeffnung = Pick<Geraet, 'id' | 'lang' | 'stand' | 'weg'> & { paket?: string; paket_tuer?: string; stumm?: true };
/** `ort`: „im Garten“. */
export type Kamera = Pick<Geraet, 'id' | 'lang'> & { ort?: string };

/** So lange gehört es noch zum selben Besuch, wenn dieselbe Tür wieder aufgeht oder wieder jemand vor einer Kamera steht, Sekunden. */
const BESUCH_S = 600;
/** Klingelt es so kurz danach noch einmal und niemand hat aufgemacht, ist es derselbe Finger. */
const UNGEDULD_S = 120;
/** So lange hat jemand Zeit aufzumachen, bevor sich die Klingel bei denen meldet, die darauf warten. */
export const WARTEN_S = 20;
/** So lange nach dem Klingeln kommt noch der Bote, und so lange braucht er höchstens an der Tür. */
const GEKLINGELT_S = 300;
const KURZ_S = 120;
/** Kurz nach dem Klingeln ist die Person vor der Kamera meist der Bote. So lange bekommt er Zeit, dann meldet sie sich doch. */
const BOTE_S = 90;
/** Ab wann eine Person auch gemeldet wird, wenn jemand da ist. */
const NACHT = { von: 21, bis: 6 };

const RANG: Record<Stellung, number> = { zu: 0, gekippt: 1, offen: 2 };
const um_wieviel = (s: number) => uhrzeit(new Date(s * 1000));
const niemand = (da: Da, um: number) => (da === 'niemand' ? { text: 'Niemand ist zu Hause.', spaet: `Um ${um_wieviel(um)} Uhr, als niemand zu Hause war.` } : { text: 'Vermutlich ist niemand zu Hause.', spaet: `Um ${um_wieviel(um)} Uhr, als vermutlich niemand zu Hause war.` });

/** Bekommt jede Meldung und merkt sich, was davor war. */
export class Wache {
	/** Schweigt eine Tür, gilt weiter, was sie zuletzt sagte: Meldet sie sich offen zurück, ging sie inzwischen auf. */
	private stand = new Map<string, Stellung>();
	/** Wann jede zuletzt aufging, seit niemand mehr da ist. */
	private auf = new Map<string, number>();
	/** Wann zuletzt irgendeine aufging, auch ein Tor, und auch, wenn jemand da ist. */
	private tuer_um = 0;
	/** Wo gerade vielleicht ein Paket abgelegt wird. Ob es eins ist, zeigt sich, wenn die Tür wieder zugeht. */
	private bote = new Map<string, { um: number; geklingelt: number; abgelaufen?: true }>();
	private geklingelt = 0;
	/** Seit dem letzten Klingeln hat jemand aufgemacht. */
	private aufgemacht = true;
	private klingel_wartet: Anlass | null = null;
	/** Wann zuletzt eine Kamera jemanden sah. */
	private gesehen = 0;
	private person_wartet: Anlass | null = null;

	/** Eine andere Klingel oder keine mehr: Was am alten Klingeln hing, gilt nicht. Die Tür, an der gerade ein Bote vermutet wurde, meldet sich als Tür. */
	klingel_vergessen(): void {
		this.geklingelt = 0;
		this.aufgemacht = true;
		this.klingel_wartet = null;
		for (const b of this.bote.values()) b.geklingelt = 0;
	}

	/** Diese Kameras sind abgewählt oder sehen jetzt mit einem anderen Sensor. */
	kameras_vergessen(ids: ReadonlySet<string>): void {
		if (this.person_wartet && ids.has(this.person_wartet.id)) this.person_wartet = null;
	}

	/** Wann es ohne neue Meldung etwas zu entscheiden gibt, Sekunden. */
	naechste(): number | null {
		const l = [...[...this.bote.values()].flatMap((b) => b.abgelaufen ? [] : [b.um + KURZ_S]), ...(this.klingel_wartet ? [this.klingel_wartet.um + WARTEN_S] : []), ...(this.person_wartet ? [this.person_wartet.um + BOTE_S] : [])];
		return l.length ? Math.min(...l) : null;
	}

	klingel(id: string, da: Da, jetzt: number): Anlass[] {
		const noch_einmal = jetzt - this.geklingelt < UNGEDULD_S && !this.aufgemacht;
		this.geklingelt = jetzt;
		this.aufgemacht = false;
		if (noch_einmal) return [];
		const a: Anlass = { art: 'klingel', id, titel: 'Es hat geklingelt', um: jetzt };
		if (da === 'niemand' || da === 'wohl_niemand') return [{ ...a, ...niemand(da, jetzt) }];
		const hier: Anlass = { ...a, spaet: `Um ${um_wieviel(jetzt)} Uhr.`, da: true };
		this.klingel_wartet = { ...hier, wann: 'gewartet' };
		return [{ ...hier, wann: 'sofort' }];
	}

	/** Die Haustür ging auf. `true`: Das war die Antwort auf das Klingeln. */
	oeffnet(): boolean {
		const antwort = !this.aufgemacht;
		this.aufgemacht = true;
		this.klingel_wartet = null;
		return antwort;
	}

	/** Eine Kamera sieht eine Person. `tueren`: wie es um die Türen steht, für den Satz, wenn jemand da ist. `bild`: Es lohnt sich, das Bild festzuhalten. */
	person(k: Kamera, da: Da, tueren: string, jetzt: number): { bild: boolean; anlaesse: Anlass[] } {
		const noch_da = jetzt - this.gesehen <= BESUCH_S;
		this.gesehen = jetzt;
		const nichts = { bild: false, anlaesse: [] };
		if (noch_da || da === null) return nichts;
		const a: Anlass = { art: 'person', id: k.id, titel: `Person ${k.ort ?? `vor der ${k.lang}`}`, um: jetzt };
		if (da === 'jemand') {
			// Ging eben eine Tür auf, ist es jemand von hier, etwa auf dem Weg zur Garage.
			if (!zwischen(NACHT.von, NACHT.bis, stunde_jetzt(new Date(jetzt * 1000))) || jetzt - this.tuer_um <= BESUCH_S) return nichts;
			return { bild: true, anlaesse: [{ ...a, text: tueren, spaet: `Um ${um_wieviel(jetzt)} Uhr.`, da: true }] };
		}
		if ([...this.auf.values()].some((um) => jetzt - um <= BESUCH_S)) return nichts;
		const weg = { ...a, ...niemand(da, jetzt) };
		if (jetzt - this.geklingelt >= GEKLINGELT_S) return { bild: true, anlaesse: [weg] };
		this.person_wartet = weg;
		return { bild: true, anlaesse: [] };
	}

	/** Nach jeder Meldung und nach jedem Einlesen: Was ist inzwischen aufgegangen, und worauf wurde lange genug gewartet? */
	sehen(l: Oeffnung[], da: Da, jetzt: number): Anlass[] {
		if (da === 'jemand') {
			this.auf.clear();
			this.bote.clear();
			this.person_wartet = null;
		}
		const tueren = l.flatMap((o) => this.tuer(o, da, jetzt));
		// Bei unklarer Anwesenheit die Öffnung behalten, aber nicht immer wieder für eine abgelaufene Frist aufwachen.
		for (const [id, b] of this.bote) {
			if (jetzt - b.um < KURZ_S) continue;
			if (da === null && l.some((o) => o.id === id && !o.stumm)) b.abgelaufen = true;
			else this.bote.delete(id);
		}
		const faellig: Anlass[] = [];
		if (this.klingel_wartet && jetzt - this.klingel_wartet.um >= WARTEN_S) {
			faellig.push(this.klingel_wartet);
			this.klingel_wartet = null;
		}
		if (this.person_wartet && jetzt - this.person_wartet.um >= BOTE_S) {
			faellig.push(this.person_wartet);
			this.person_wartet = null;
		}
		return [...tueren, ...faellig];
	}

	private tuer(o: Oeffnung, da: Da, jetzt: number): Anlass[] {
		const davor = this.stand.get(o.id);
		const stand = (!o.weg && o.stand) || null;
		if (stand) this.stand.set(o.id, stand);
		// Auch ein gekipptes Fenster, das ganz aufgeht.
		const ging_auf = !!stand && !!davor && RANG[stand] > RANG[davor];
		if (ging_auf) this.tuer_um = jetzt;
		if (o.stumm || da === 'jemand' || da === null) return [];
		const auf = (um: number): Anlass => ({ art: 'tueren', id: o.id, titel: `${o.lang} ${stand === 'gekippt' ? 'gekippt' : 'geöffnet'}`, ...niemand(da, um), um });

		if (ging_auf) {
			const zuletzt = this.auf.get(o.id) ?? 0;
			this.auf.set(o.id, jetzt);
			// Dann sagt die Tür, was geschieht, oder das Paket.
			this.person_wartet = null;
			if (o.paket && jetzt - this.geklingelt < GEKLINGELT_S && this.geklingelt > zuletzt) this.bote.set(o.id, { um: jetzt, geklingelt: this.geklingelt });
			else if (!this.bote.has(o.id) && jetzt - zuletzt > BESUCH_S) return [auf(jetzt)];
		}

		const b = this.bote.get(o.id);
		if (!b) return [];
		// Ohne Paketort oder ohne das Klingeln von damals ist es kein Paket mehr, aber die Tür ging auf.
		const paket = !!o.paket && b.geklingelt > 0;
		const kurz = paket && jetzt - b.um < KURZ_S;
		if (kurz && stand !== 'zu') return [];
		this.bote.delete(o.id);
		return kurz ? [{ art: 'paket', id: o.id, titel: `Paket ${o.paket}`, text: `Um ${um_wieviel(b.geklingelt)} Uhr geklingelt, danach ging ${o.paket_tuer ?? 'die Tür'} kurz auf.`, um: jetzt }] : [auf(b.um)];
	}
}
