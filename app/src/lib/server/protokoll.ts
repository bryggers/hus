/**
 * Wer hat wann was geöffnet, abgeschlossen oder ausgeschaltet. Steht 90 Tage
 * unter „Türen › Zuletzt“ und geht als Ereignis an Home Assistant (docs/api.md).
 */
import { desc, eq, lt } from 'drizzle-orm';
import { db } from './db';
import { benutzer, protokoll, type Benutzer } from './db/schema';
import { einstellung_lesen } from './einstellung';
import { ereignis, type ProtokollArt } from './ereignisse';

const TAGE = 90;

/** Eine Person, oder ein Programm mit seinem Schlüssel. */
export type Wer = { benutzer_id: string | null; name: string };
export const person = (b: Pick<Benutzer, 'id' | 'anzeigename'>): Wer => ({ benutzer_id: b.id, name: b.anzeigename });
export const programm = (schluessel: { name: string }): Wer => ({ benutzer_id: null, name: schluessel.name });

/** Erfahren Programme, wer etwas getan hat? Einstellungen › Technik. */
export const namen_mitgeben = async () => (await einstellung_lesen('ha_namen')) !== 'aus';
export const name_fuer_programme = async (wer: Wer | null): Promise<string | null> => (wer && (await namen_mitgeben()) ? wer.name : null);

/** `bis_dahin`: was dasteht, bis das Gerät es selbst meldet. „Garagentor geschlossen“ heißt es erst, wenn es zu ist. */
export type Was = { art: ProtokollArt; geraet: { id: string; name: string } | null; text: string; bis_dahin?: string };

/**
 * Zuerst aufschreiben, dann tun: Reißt die Leitung dazwischen ab oder endet Hus
 * gerade, ging das Schloss vielleicht trotzdem auf, und dann steht es hier, mit
 * „nicht bestätigt“. Hat Home Assistant abgelehnt, war nichts, und die Zeile
 * verschwindet wieder.
 */
export async function protokoll_beginnen(wer: Wer, was: Was) {
	const offen = `${was.bis_dahin ?? was.text}, nicht bestätigt`;
	const [z] = await db
		.insert(protokoll)
		.values({ benutzerId: wer.benutzer_id, ueber: wer.benutzer_id ? null : wer.name, geraet: was.geraet?.id ?? was.art, text: offen })
		.returning({ id: protokoll.id, am: protokoll.am });
	const sagen = async (text: string) => ereignis({ art: 'protokoll', daten: { id: z.id, art: was.art, geraet: was.geraet, text, wer: await name_fuer_programme(wer), am: z.am.toISOString() } });
	const schreiben = (text: string) => db.update(protokoll).set({ text }).where(eq(protokoll.id, z.id));
	const fertig = async () => {
		await schreiben(was.text);
		await sagen(was.text);
	};
	return {
		/** Es ist geschehen. */
		fertig,
		/** Home Assistant hat es angenommen. Muss das Gerät es noch melden, erfahren es Programme erst dann. */
		angenommen: async () => void (was.bis_dahin ? await schreiben(was.bis_dahin) : await fertig()),
		ungewiss: async () => void (was.bis_dahin || (await sagen(offen))),
		/** Es kam anders. Das steht nur hier, für Programme ist nichts geschehen. */
		nachtrag: async (text: string) => void (await schreiben(text)),
		abgelehnt: async () => void (await db.delete(protokoll).where(eq(protokoll.id, z.id)))
	};
}

export const protokollieren = async (wer: Wer, was: Was) => (await protokoll_beginnen(wer, was)).fertig();

export async function protokoll_lesen(anzahl = 12) {
	const l = await db
		.select({ id: protokoll.id, am: protokoll.am, text: protokoll.text, person: benutzer.anzeigename, ueber: protokoll.ueber })
		.from(protokoll)
		.leftJoin(benutzer, eq(protokoll.benutzerId, benutzer.id))
		.orderBy(desc(protokoll.am), desc(protokoll.id))
		.limit(anzahl);
	return l.map(({ person, ueber, ...z }) => ({ ...z, wer: person ?? (ueber && `über ${ueber}`), am: z.am.toISOString() }));
}

export async function protokoll_aufraeumen() {
	await db.delete(protokoll).where(lt(protokoll.am, new Date(Date.now() - TAGE * 86_400_000)));
}
