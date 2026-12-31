/**
 * Laufende Abläufe, auf dem Server nachgeprüft (lib/ablauf.ts). So fällt auch
 * auf, was hängt, wenn keine Seite offen ist oder jemand den Ablauf über Siri,
 * einen Taster oder eine Automation gestartet hat. Hält nur den Stand; Uhr und
 * Haus kommen von außen (haus.ts).
 */
import { ANLAUF_S, auswerten, lauf_ende_s, type Ergebnis, type LaufStand } from '#lib/ablauf';
import type { AblaufKurz, Haus } from '#lib/haus';
import type { Ablauf } from './db/schema';
import type { Haengt } from './ereignisse';
import type { Wer } from './protokoll';

/** `gesehen`: Wann Hus zuletzt nachgesehen hat. Ohne Home Assistant bleibt die Uhr stehen, sonst hinge von selbst etwas. */
type Lauf = { seit: number; gesehen: number; wer: Wer | null; stand: LaufStand; geschafft: ReadonlySet<number>; /** Punkt → die Geräte, an denen es liegt. */ gemeldet: Map<number, string[]>; /** Schon gemeldet, dass alles geschafft ist. */ fertig: boolean };
type Letzter = NonNullable<AblaufKurz['davor']>;
export type LaufEreignis = { ablauf: Ablauf; stand: 'gestartet' | 'haengt' | 'fertig'; haengt: Haengt[]; wer: Wer | null; seit: number };

const iso = (s: number) => new Date(s * 1000).toISOString();
const haengend = (l: readonly Ergebnis[]) => new Map(l.flatMap((e, i) => (e.stand === 'haengt' ? [[i, e.schuld.map((g) => g.id)] as const] : [])));

export class Laeufe {
	#l = new Map<string, Lauf>();
	#davor = new Map<string, Letzter>();
	/** Zum Zählen (metriken.ts): Kennung → wie oft fertig, wie oft mit etwas Hängendem zu Ende. */
	readonly zaehler = new Map<string, { fertig: number; haengt: number }>();

	get laeuft() {
		return this.#l.size > 0;
	}

	beginnen(a: Ablauf, seit: number, wer: Wer | null): LaufEreignis {
		this.#beenden(a.id, a);
		this.#l.set(a.id, { seit, gesehen: seit, wer, stand: 'laeuft', geschafft: new Set(), gemeldet: new Map(), fertig: false });
		return { ablauf: a, stand: 'gestartet', haengt: [], wer, seit };
	}

	/** Nach einem Neustart von Hus: weiterprüfen, aber was jetzt schon hängt, nicht noch einmal melden. */
	fortsetzen(a: Ablauf, h: Haus, seit: number, jetzt: number) {
		if (this.#l.has(a.id) || jetzt - seit > lauf_ende_s(a.pruefungen)) return;
		const r = auswerten(a.pruefungen, h, jetzt - seit, new Set());
		this.#l.set(a.id, { seit, gesehen: jetzt, wer: null, stand: r.stand, geschafft: r.geschafft, gemeldet: haengend(r.ergebnisse), fertig: r.geschafft.size === a.pruefungen.length });
	}

	/** Nach jeder Änderung am Haus und jede Sekunde. `anders`: Es gibt etwas neu zu zeigen. */
	pruefen(ablaeufe: readonly Ablauf[], h: Haus, jetzt: number): { anders: boolean; ereignisse: LaufEreignis[] } {
		let anders = false;
		const ereignisse: LaufEreignis[] = [];
		for (const [id, l] of [...this.#l]) {
			const a = ablaeufe.find((x) => x.id === id);
			if (!a || jetzt - l.seit > lauf_ende_s(a.pruefungen)) {
				this.#beenden(id, a);
				anders = true;
				continue;
			}
			if (h.leitung !== 'ja') continue;
			l.gesehen = jetzt;
			const r = auswerten(a.pruefungen, h, jetzt - l.seit, l.geschafft);
			anders ||= r.stand !== l.stand || r.geschafft.size !== l.geschafft.size || r.ergebnisse.some((e, i) => (e.stand === 'haengt') !== l.gemeldet.has(i));
			const gemeldet = haengend(r.ergebnisse);
			const haengt = [...gemeldet.keys()];
			const neu = haengt.some((i) => !l.gemeldet.has(i));
			l.stand = r.stand;
			l.geschafft = r.geschafft;
			l.gemeldet = gemeldet;
			const e = (stand: LaufEreignis['stand']): LaufEreignis => ({
				ablauf: a,
				stand,
				haengt: haengt.map((i) => ({ text: a.pruefungen[i].text, geraete: r.ergebnisse[i].schuld.map((g) => g.lang), stumm: r.ergebnisse[i].schuld.some((g) => g.weg) })),
				wer: l.wer,
				seit: l.seit
			});
			if (neu) ereignisse.push(e('haengt'));
			// Ein Punkt, der erst später dran ist, stimmt vielleicht nur zufällig schon. Zurück geht es von hier nicht mehr, also kommt es nur einmal.
			const fertig = r.stand === 'fertig' && r.geschafft.size === a.pruefungen.length;
			if (fertig && !l.fertig) ereignisse.push(e('fertig'));
			l.fertig ||= fertig;
		}
		return { anders, ereignisse };
	}

	/** Seine Punkte sind andere geworden: Was als geschafft galt, sagt nichts mehr. */
	vergessen(id: string) {
		this.#davor.delete(id);
		this.#l.delete(id);
	}

	/** Das Ergebnis bleibt als `zuletzt` stehen. Was noch lief oder ohne Home Assistant zu Ende ging, hat keins. */
	#beenden(id: string, a?: Ablauf) {
		const l = this.#l.get(id);
		this.#l.delete(id);
		if (!l || !a || l.stand === 'laeuft') return;
		const { stand } = l;
		this.#davor.set(id, { stand, seit: l.seit, haengt: [...l.gemeldet].map(([punkt, ids]) => ({ punkt, ids })) });
		const z = this.zaehler.get(id) ?? { fertig: 0, haengt: 0 };
		z[stand]++;
		this.zaehler.set(id, z);
	}

	/** Für die Seiten. */
	kurz(a: Ablauf): Pick<AblaufKurz, 'punkte' | 'seit' | 'stand' | 'haengt' | 'geschafft' | 'davor'> {
		const l = this.#l.get(a.id);
		return { punkte: a.pruefungen, seit: l?.seit ?? null, stand: l?.stand ?? 'ruht', haengt: l ? [...l.gemeldet.keys()] : [], geschafft: l ? [...l.geschafft] : [], davor: this.#davor.get(a.id) ?? null };
	}

	/** Für Programme (docs/api.md). */
	json(a: Ablauf, h: Haus, jetzt: number, name: (w: Wer | null) => string | null) {
		const l = this.#l.get(a.id);
		const vergangen = l ? (h.leitung === 'ja' ? jetzt : l.gesehen) - l.seit : 0;
		const r = l && auswerten(a.pruefungen, h, vergangen, l.geschafft);
		const davor = this.#davor.get(a.id);
		return {
			id: a.id,
			name: a.name,
			titel: a.titel,
			neben: a.neben,
			entity: a.entity,
			pfad: `/ablauf/${a.id}`,
			stand: r?.stand ?? ('ruht' as const),
			gestartet_am: l ? iso(l.seit) : null,
			wer: l ? name(l.wer) : null,
			// Solange ein Punkt noch nicht dran war, ist nichts endgültig, auch wenn er zufällig schon stimmt. In den ersten Sekunden gilt das für alle.
			wartet: !r ? 0 : vergangen < ANLAUF_S ? a.pruefungen.length : r.ergebnisse.filter((e, i) => e.stand !== 'haengt' && !r.geschafft.has(i)).length,
			punkte: a.pruefungen.map((p, i) => {
				const e = r?.ergebnisse[i];
				return { text: p.text, stand: e?.stand ?? ('offen' as const), geraete: (e?.schuld ?? []).map((g) => g.lang), stumm: (e?.schuld ?? []).some((g) => g.weg) };
			}),
			zuletzt: davor ? { stand: davor.stand, gestartet_am: iso(davor.seit), haengt: davor.haengt.flatMap(({ punkt }) => a.pruefungen[punkt]?.text ?? []) } : null
		};
	}

	/** Was gerade nicht stimmt, zum Nachholen. */
	haengendes(a: Ablauf, h: Haus, jetzt: number) {
		const l = this.#l.get(a.id);
		if (!l) return [];
		return auswerten(a.pruefungen, h, jetzt - l.seit, l.geschafft).ergebnisse.flatMap((e, i) => (e.stand === 'haengt' ? [{ pruefung: a.pruefungen[i], schuld: e.schuld }] : []));
	}
}
