/**
 * Welcher Ablauf nur mit Face ID startet. Was jemand an ihm eingestellt hat, gilt, sonst das, woran sein Skript kommt (`reichweite()` in
 * haus.ts). Kam es einmal an ein Schloss oder Tor, bleibt „Nur mit Face ID“ an ihm stehen, bis es jemand ausschaltet und bestätigt: Sonst
 * genügte es, das Öffnen in ein zweites Skript auszulagern, und niemand erführe, dass jetzt ein Tipp reicht.
 *
 * Steht dasselbe Skript als Knopf in einem Raum, gilt dort dasselbe.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { von_selbst, type Reichweite } from '#lib/ablauf_form';
import { db } from './db';
import { ablauf, type Ablauf } from './db/schema';
import { skript_merken } from './erkannt';
import { alle_ablaeufe, gibt_einlass, neu_bauen, reichweite } from './haus';
import { grund } from './log';

/** Liegt es an dem, was das Skript gerade tut? Dass Home Assistant nur nicht antwortet, zählt nicht, und was von sich aus nach Face ID fragt, lässt sich dort umstellen. */
export const liegt_am_skript = (r: Reichweite): boolean => !r.immer && !r.stumm && von_selbst(r);

/** Woran das Skript dieses Ablaufs kommt, und wenn es feststeht, steht es danach auch an ihm. */
export async function reichweite_von(a: Ablauf): Promise<Reichweite> {
	const r = await reichweite(a.entity);
	if (a.freigabe === null && liegt_am_skript(r)) {
		for (const x of alle_ablaeufe()) if (x.id === a.id && x.entity === a.entity) x.freigabe ??= true;
		// Lässt es sich nicht speichern, fragt er trotzdem, solange das Skript daran kommt.
		await db.update(ablauf).set({ freigabe: true }).where(and(eq(ablauf.id, a.id), eq(ablauf.entity, a.entity), isNull(ablauf.freigabe))).catch(() => undefined);
	}
	return r;
}

/** Startet dieser Ablauf nur mit Face ID? */
export const fragt_nach_face_id = async (a: Ablauf): Promise<boolean> => gibt_einlass(a.entity) || (a.freigabe ?? von_selbst(await reichweite_von(a)));

/** Fragt ein Skript als Knopf in einem Raum, an dem niemand etwas eingestellt hat? */
export async function knopf_fragt(id: string): Promise<boolean> {
	const r = await reichweite(id);
	if (liegt_am_skript(r)) void neu_bauen(() => skript_merken(id)).catch((e: unknown) => console.warn('Hus: Dass ein Skript an ein Schloss oder Tor kommt, ließ sich nicht merken:', grund(e)));
	return von_selbst(r);
}
