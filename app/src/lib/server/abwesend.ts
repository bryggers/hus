/**
 * Schickt hinaus, was lib/abwesend.ts und lib/aufsicht.ts bemerken: an alle Erwachsenen, die es nicht abgestellt haben (Einstellungen › Konto),
 * sofort, auch in der Nachtruhe. Nur ein Not-Aus wartet bis zum Morgen. Ein Tipp führt zu den Türen, zur Kamera oder nach „Jetzt“.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { SCHALTER, will, type Anlass } from '#lib/abwesend';
import { not_aus_text } from '#lib/aufsicht';
import { in_ruhe } from '#lib/zeit';
import { db } from './db';
import { benutzer, fertigMeldung, pushAnmeldung } from './db/schema';
import { ruhe_von } from './fertig';
import { grund } from './log';
import { an_person, push_bereit, zuruecknehmen } from './push';
import { erledigt } from './zuletzt';

/** So lange gilt es noch als Nachricht, wenn ein Gerät oder das ganze Haus kein Netz hat, Stunden. Klingelt es und jemand ist da, sind es sechs Minuten. */
const stunden = (a: Anlass) => (a.art === 'klingel' && a.da ? 0.1 : 12);
/** So lange versucht es Hus. Ein Not-Aus wartet vielleicht eine ganze Nachtruhe. */
const gilt_stunden = (a: Anlass) => (a.art === 'stoerung' ? 36 : stunden(a));
/** Kommt es später an als so viele Sekunden danach, steht die Uhrzeit dabei. */
const spaet_s = (a: Anlass) => (a.art === 'klingel' ? 60 : 600);

const KLINGEL = 'klingel';
/** Der Not-Aus ist weg oder die Maschine steht wieder. */
const maschine_zurueck = (a: Pick<Anlass, 'art' | 'id'>) => zuruecknehmen(marke(a), { titel: 'Erledigt', text: a.art === 'stoerung' ? 'Der Not-Aus ist weg.' : 'Sie läuft nicht mehr.' });
const klingel_zurueck = () => zuruecknehmen(KLINGEL, { titel: 'Es hat geklingelt', text: 'Jemand hat aufgemacht.' });
const marke = (a: Pick<Anlass, 'art' | 'id'>) => ({ tueren: `offen-${a.id}`, paket: `paket-${a.id}`, klingel: KLINGEL, person: `person-${a.id}`, stoerung: `stoerung-${a.id}`, dauerlauf: `dauerlauf-${a.id}`, heizung: `heizung-${a.id}`, heizung_aus: `heizung-${a.id}` })[a.art];
const wohin = (a: Anlass) => ({ tueren: '/tueren', paket: '/tueren', klingel: '/jetzt', person: `/kameras/${encodeURIComponent(a.id)}?um=${a.um}`, stoerung: '/jetzt', dauerlauf: '/jetzt', heizung: '/jetzt', heizung_aus: '/jetzt' })[a.art];

type Eintrag = { a: Anlass; /** Wer sie hat oder nicht haben kann. */ fertig: Set<string>; unterwegs: boolean; /** Es hat sich erledigt, während sie unterwegs war. */ vorbei?: true; /** Gilt nicht mehr, und zurückzunehmen ist nichts. */ verworfen?: true };
const von_maschine = (a: Pick<Anlass, 'art'>) => a.art === 'stoerung' || a.art === 'dauerlauf' || a.art === 'heizung' || a.art === 'heizung_aus';
/** Von haus.ts: Vielleicht ist dieser Not-Aus schon vorbei. */
let unsicher = (_id: string): boolean => false;
export const not_aus_unsicher = (f: typeof unsicher) => void (unsicher = f);
/** Was noch nicht bei allen ist. Nur im Speicher: Es geht um Minuten, nicht wie bei den Maschinen um eine ganze Nacht. */
let offen: Eintrag[] = [];
/** Welche Türen sich gemeldet haben, seit niemand mehr da ist. */
const gemeldet = new Set<string>();

/** `spaeter`: hat gerade Nachtruhe, oder es ist nicht sicher, ob es noch gilt. */
async function wer_will(a: Anlass): Promise<{ id: string; spaeter: boolean }[]> {
	const [alle, aus] = await Promise.all([
		db.selectDistinct({ id: benutzer.id, ruheVon: benutzer.ruheVon, ruheBis: benutzer.ruheBis }).from(benutzer).innerJoin(pushAnmeldung, eq(pushAnmeldung.benutzerId, benutzer.id)).where(and(isNull(benutzer.entferntAm), eq(benutzer.rolle, 'alles'))),
		db.select({ id: fertigMeldung.benutzerId, was: fertigMeldung.geraetId }).from(fertigMeldung).where(and(inArray(fertigMeldung.geraetId, [...SCHALTER, a.id]), eq(fertigMeldung.an, false)))
	]);
	return alle.filter(({ id }) => will(new Set(aus.filter((x) => x.id === id).map((x) => x.was)), a)).map((b) => ({ id: b.id, spaeter: a.art === 'stoerung' && (unsicher(a.id) || in_ruhe(ruhe_von(b))) }));
}

async function schicken(e: Eintrag): Promise<void> {
	if (e.unterwegs) return;
	e.unterwegs = true;
	const { a } = e;
	try {
		const wer = await wer_will(a);
		// Die Klingel geht trotzdem hinaus: Wer sie hört, weiß dann, dass jemand aufgemacht hat.
		if (e.verworfen || (von_maschine(a) && e.vorbei)) return;
		await Promise.all(
			wer.filter(({ id, spaeter }) => !spaeter && !e.fertig.has(id)).map(async ({ id }) => {
				const { geraete, angekommen, ungewiss } = await an_person(id, { titel: a.titel, text: a.art === 'stoerung' ? not_aus_text(a.um, Date.now() / 1000) : a.text, ...(a.spaet ? { spaet: { ab: a.um + spaet_s(a), text: a.spaet } } : {}), pfad: wohin(a), marke: marke(a), stunden: stunden(a), eilig: true });
				if (!geraete || angekommen || ungewiss) e.fertig.add(id);
			})
		);
		if (wer.every(({ id }) => e.fertig.has(id))) offen = offen.filter((x) => x !== e);
		// Jemand war schneller an der Tür als die Mitteilung auf dem Gerät.
		if (e.vorbei) await (a.art === 'klingel' ? klingel_zurueck() : maschine_zurueck(a));
	} catch (f) {
		console.error('[push] Nicht gemeldet, in einer Minute noch einmal:', grund(f));
	} finally {
		e.unterwegs = false;
	}
}

/** Gleich, wenn etwas geschieht. Wartet auf niemanden: Das Haus geht weiter, auch wenn ein Push-Dienst nicht antwortet. */
export function abwesend_melden(l: Anlass[]): void {
	if (!l.length || !push_bereit()) return;
	for (const a of l) {
		// Ein neuer Not-Aus ersetzt den alten, der noch wartet.
		if (von_maschine(a)) offen = offen.filter((x) => marke(x.a) !== marke(a) || !(x.verworfen = true));
		const e: Eintrag = { a, fertig: new Set(), unterwegs: false };
		offen.push(e);
		if (a.art === 'tueren') gemeldet.add(marke(a));
		void schicken(e);
	}
}

/** Jede Minute aus hooks.server.ts: Fällt zu Hause das Internet aus, kommt es danach an. */
export async function abwesend_nachholen(jetzt = Date.now() / 1000): Promise<void> {
	offen = offen.filter((e) => jetzt - e.a.um < gilt_stunden(e.a) * 3600);
	await Promise.all(offen.map(schicken));
}

/** Jemand ist wieder da. Welche Tür aufging, sieht er selbst, ein Paket liegt noch dort, und wer vor der Kamera stand, will er vielleicht noch wissen. */
export function wieder_da(): void {
	offen = offen.filter((e) => e.a.art !== 'tueren');
	for (const m of gemeldet) erledigt(m);
	gemeldet.clear();
}

/** Nach dem Klingeln hat jemand aufgemacht: Wo es geht, verschwindet die Mitteilung wieder. */
export async function klingel_erledigt(): Promise<void> {
	for (const e of offen) if (e.a.art === 'klingel') e.vorbei = true;
	offen = offen.filter((e) => !e.vorbei);
	if (push_bereit()) await klingel_zurueck();
}

/** Was sich an einer Maschine erledigt hat, kommt nicht mehr an, und wo es geht, verschwindet es wieder. */
export async function maschine_erledigt(l: Pick<Anlass, 'art' | 'id'>[]): Promise<void> {
	// Zuerst alle: Solange Hus auf den Push-Dienst wartet, holte es sonst nach, was schon vorbei ist.
	for (const e of offen) if (l.some((v) => e.a.art === v.art && e.a.id === v.id)) e.vorbei = true;
	offen = offen.filter((e) => !e.vorbei);
	if (push_bereit()) await Promise.all(l.map(maschine_zurueck));
}

const verwerfen = (gilt_nicht: (a: Anlass) => boolean): void => {
	for (const e of offen) if (gilt_nicht(e.a)) e.verworfen = true;
	offen = offen.filter((e) => !e.verworfen);
};
/** Ein anderes Haus, oder keins mehr. */
export const maschinen_vergessen = (): void => verwerfen(von_maschine);
/** Die Klingel ist eine andere oder keine mehr. */
export const klingel_verwerfen = (): void => verwerfen((a) => a.art === 'klingel');
export const personen_verwerfen = (kameras: ReadonlySet<string>): void => verwerfen((a) => a.art === 'person' && kameras.has(a.id));
