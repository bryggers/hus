/**
 * Ein verspäteter Auftrag darf nichts mehr bewegen. Hält das Netz „Schließen“ auf und „Stopp“ kommt vorher an, führe das Tor
 * sonst Sekunden später doch noch los, und niemand steht mehr davor.
 *
 * Jeder Auftrag aus der App trägt deshalb einen Zettel: welche offene Seite ihn gab, der wievielte es dort ist und bis wann er
 * gilt, nach der Uhr des Servers. Er geht nicht mehr hinaus, wenn
 *
 * - seine Zeit um ist,
 * - er etwas bewegt und seine Zeit nicht stimmen kann oder fehlt: Dann weiß niemand, wie alt er ist,
 * - dieselbe Seite für dasselbe Gerät schon etwas Jüngeres wollte,
 * - oder jemand das Gerät danach angehalten hat, egal von wo.
 *
 * „Stopp“ für den ganzen Raum gilt jedem Rollladen darin. Eine Fahrt für den Raum zählt nur für die, die mitfahren: Sonst nähme
 * „Alle zu“ einem, der wegen der offenen Tür oben bleiben soll, sein „Stopp“, das noch unterwegs ist.
 *
 * Rein und getestet (tests/reihenfolge.test.ts), im Dienst in server/schalten.ts.
 */
import { im_raum, von_art, type Haus } from './haus';
import { fuer_lampen, fuer_viele, lampen_von, mitfahrende, neigende, type Auftrag } from './vorab';

export const AUFTRAG_KOPF = 'x-hus-auftrag';
/** So lange gilt ein Tipp. */
export const GILT_MS = 5000;
/** Und eine Taste für den Fernseher: Da bewegt sich nichts, und die nächste wartet ohnehin auf sie. */
export const TASTE_GILT_MS = 10_000;
/** So viel länger darf ein Zettel gelten, ohne dass etwas nicht stimmt. Mehr hat keine Seite je vergeben. */
const SPIEL_MS = 1000;
/** So lange merkt sich der Server, was ankam. Danach ist jeder Nachzügler auch so zu alt. */
const MERKEN_MS = 120_000;

/** `bis`: `null`, solange die Seite nicht weiß, wie spät es beim Server ist. `geschaetzt`: Sie ist von vor einem Update und riet die Uhrzeit nur. */
export type Zettel = { seite: string; nr: number; bis: number | null; geschaetzt?: true };

/** Vorn steht, wie die Seite zu ihrer Uhrzeit kommt: `2`, nur aus Ansagen des Servers (lib/serveruhr.ts). */
export const zettel_schreiben = ({ seite, nr, bis }: Zettel) => `2 ${seite} ${nr}${bis === null ? '' : ` ${Math.round(bis)}`}`;
export function zettel_lesen(kopf: string | null): Zettel | null {
	const [, fassung, seite, nr, bis] = /^(2 )?([\w-]{8,64}) (\d{1,15})(?: (\d{13}))?$/.exec(kopf ?? '') ?? [];
	return seite ? { seite, nr: Number(nr), bis: bis ? Number(bis) : null, ...(fassung ? {} : { geschaetzt: true as const }) } : null;
}

/** Bewegt etwas oder gibt Einlass. Bei einer Szene weiß das hier niemand, also zählt sie dazu. Licht und Heizung gehen auch, wenn die Seite gerade nicht weiß, wie spät es ist. */
export function ist_fahrt(h: Haus, a: Auftrag): boolean {
	if (a.was === 'stopp') return false;
	if (fuer_viele(a)) return a.was === 'pos' || a.was === 'neigung';
	const g = h.geraete[a.id];
	// Wasser läuft nicht los, wenn der Tipp erst nach Minuten ankommt.
	if (g?.art === 'ventil') return a.was === 'giessen';
	return !!g && (['rollladen', 'markise', 'tor', 'schloss', 'szene'].includes(g.art) || !!g.freigabe);
}

/** Was ein Auftrag betrifft, auch was daran gerade nichts zu tun hat: Geht „Alle aus“ vor, darf ein älteres „An“ für die dunkle Lampe daneben nicht mehr gelten. */
export function betrifft(h: Haus, a: Auftrag): string[] {
	if (fuer_lampen(a)) return lampen_von(a);
	if (!fuer_viele(a)) return [a.id];
	const art = a.was === 'stopp' ? 'rollladen' : 'licht';
	const alle = (a.was === 'pos' ? mitfahrende(h, a) : a.was === 'neigung' ? neigende(h, a) : a.id === 'haus' ? von_art(h, art) : im_raum(h, a.id.slice(5), art)).map((g) => g.id);
	return a.was === 'licht_aus' && a.ziele ? alle.filter((id) => a.ziele!.includes(id)) : alle;
}

/** `doppelt`: Derselbe kam zweimal an, und der andere ging hinaus. Bei allen anderen ist nichts geschehen. */
export type Grund = 'zu_alt' | 'zeitlos' | 'ueberholt' | 'gestoppt' | 'doppelt';
const GRUENDE: Record<Grund, string> = {
	zu_alt: 'Der Tipp kam zu spät an und gilt nicht mehr. Bitte noch einmal.',
	zeitlos: 'Wann der Tipp war, ist unklar. Es ist nichts geschehen, bitte noch einmal.',
	ueberholt: 'Inzwischen gilt etwas Neueres.',
	gestoppt: 'Inzwischen hat jemand angehalten.',
	doppelt: 'Das ging schon hinaus.'
};
export const verfallen_text = (grund: Grund, name = '') => `${name ? `${name}: ` : ''}${GRUENDE[grund]}`;

type Was = {
	stopp?: boolean;
	/** Bewegt etwas (`ist_fahrt`). */
	fahrt?: boolean;
	/** Eine Szene oder ein Ablauf: was sie bewegen. `'alles'`: Was ein Skript tut, sieht Hus nicht, dann zählt jedes „Stopp“. */
	bewegt?: string[] | 'alles';
	/** Hier dreht er nur die Lamellen an einem Behang. Ein „Zu“ oder „Stopp“ davor gilt weiter, auch wenn es erst danach ankommt. */
	daneben?: (id: string) => boolean;
};
/** Darunter steht, wann jemand zuletzt irgendetwas angehalten hat. */
const IRGENDETWAS = '*';
/** `ausser`: Für deren Tipps ist er keine Grenze. Sie hielten es selbst an und tippten danach. */
type Halt = { um: number; id: string; ausser?: ReadonlySet<string> };

export class Reihenfolge {
	/** Je Seite und Gerät das Jüngste, was sie wollte. */
	#juengstes = new Map<string, { nr: number; um: number }>();
	/** Je Gerät und Seite das letzte „Stopp“. Bei einem Programm steht der Name seines Schlüssels, beim Taster in der Garage nichts. */
	#gestoppt = new Map<string, Map<string, Halt>>();
	#hinaus = new Map<string, { um: number }>();
	#geraeumt = 0;

	/** `seit`: Was davor gegeben wurde, gilt nicht. Ob danach jemand etwas anderes wollte, weiß nach einem Neustart niemand mehr. */
	constructor(readonly seit: number) {}

	/** Jemand hielt etwas an, ohne dass ein Auftrag kam, etwa am Taster in der Garage. `ausser`: wer es kurz davor mit „Stopp“ anhielt. */
	angehalten(geraete: string[], jetzt: number, von = '', ausser?: ReadonlySet<string>) {
		// Einer mit Ausnahme verdrängt den davor nicht: Für den gab es vielleicht keine.
		const schluessel = ausser?.size ? `nach ${[...ausser].join()}` : von;
		for (const id of [...geraete, IRGENDETWAS]) this.#gestoppt.set(id, (this.#gestoppt.get(id) ?? new Map()).set(schluessel, { um: jetzt, id: geraete[0] ?? '', ausser }));
	}

	/** Ein Auftrag kam an, für diese Geräte und jeden Antrieb darin. Ob er gilt, fragt man beim Planen und noch einmal, kurz bevor er hinausgeht. */
	annehmen(wer: string, zettel: Zettel | null, geraete: string[], jetzt: number, { stopp = false, fahrt = false, bewegt, daneben }: Was = {}) {
		this.#raeumen(jetzt);
		const von = zettel ? `${wer} ${zettel.seite}` : wer;
		const juengstes = (id: string) => (zettel ? (this.#juengstes.get(`${von} ${id}`)?.nr ?? 0) : 0);
		const gegeben = zettel?.bis ? Math.min(zettel.bis - GILT_MS, jetzt) : jetzt;
		const zeitlos = fahrt && !!zettel && (zettel.bis === null || zettel.bis - jetzt > GILT_MS + SPIEL_MS);
		if (stopp) {
			// Kommt eins zweimal an oder wollte die Seite danach schon etwas anderes, ist es kein neues Anhalten. Es verdrängte sonst ein jüngeres.
			const neu = geraete.filter((id) => !zettel || juengstes(id) < zettel.nr);
			if (neu.length) this.angehalten(neu, jetzt, von);
		}
		const worum = (id: string) => (daneben?.(id) ? `${id} lamellen` : id);
		for (const id of (stopp ? [...geraete, IRGENDETWAS] : geraete).map(worum)) if (zettel && juengstes(id) < zettel.nr) this.#juengstes.set(`${von} ${id}`, { nr: zettel.nr, um: jetzt });

		const ueberholt = (id: string) => !!zettel && Math.max(juengstes(id), juengstes(worum(id))) > zettel.nr;
		// Das eigene zählt nach seiner Nummer (`ueberholt`): Wer anhält und gleich weiterfahren lässt, meint es so.
		// Ein Programm hat keine Nummern, da zählt auch sein eigenes, wenn es nach dem Auftrag kam.
		const seitdem = (id: string): Halt | undefined => (stopp ? undefined : [...(this.#gestoppt.get(id) ?? [])].find(([v, s]) => s.um >= gegeben && !s.ausser?.has(von) && (!zettel || v !== von))?.[1]);
		/** Bei einer Szene oder einem Ablauf: was davon jemand angehalten hat. */
		const angehalten = () => (bewegt === 'alles' ? seitdem(IRGENDETWAS) : bewegt?.map(seitdem).find(Boolean))?.id ?? null;
		const schluessel = zettel && `${von} ${zettel.nr}`;
		return {
			/** Wer ihn gab: eine Person an einer Seite oder ein Programm. */
			von,
			/** Für dieses Gerät wollte dieselbe Seite schon etwas Jüngeres. */
			ueberholt,
			/** Dieses Gerät hat jemand angehalten, nachdem der Auftrag gegeben war. */
			gestoppt: (id: string) => !!seitdem(id),
			angehalten,
			/** Warum er gar nicht mehr gilt. */
			grund: (jetzt: number): Grund | null => {
				if ((geraete.length && geraete.every(ueberholt)) || (bewegt && ueberholt(IRGENDETWAS))) return 'ueberholt';
				if (schluessel && this.#hinaus.has(schluessel)) return 'doppelt';
				if (stopp) return null;
				if (zeitlos) return 'zeitlos';
				if (zettel?.bis && (jetzt > zettel.bis || gegeben < this.seit)) return 'zu_alt';
				return angehalten() !== null ? 'gestoppt' : null;
			},
			/** Er geht jetzt hinaus. Kommt derselbe noch einmal an, gilt er nicht. */
			hinaus: (jetzt: number) => void (schluessel && this.#hinaus.set(schluessel, { um: jetzt }))
		};
	}

	#raeumen(jetzt: number) {
		if (jetzt - this.#geraeumt < MERKEN_MS / 2) return;
		this.#geraeumt = jetzt;
		const alt = <T extends { um: number }>(m: Map<string, T>) => {
			for (const [k, { um }] of m) if (jetzt - um > MERKEN_MS) m.delete(k);
			return !m.size;
		};
		alt(this.#juengstes);
		alt(this.#hinaus);
		for (const [id, m] of this.#gestoppt) if (alt(m)) this.#gestoppt.delete(id);
	}
}
