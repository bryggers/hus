import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { and, asc, eq, like } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { geraet } from '#lib/server/db/schema';
import { haus, name_von } from '#lib/server/haus';
import { regner_setzen } from '#lib/server/anpassen';
import { als_aktion, EingabeFehler } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';

export const load: PageServerLoad = async ({ locals }) => {
	if (locals.benutzer!.rolle !== 'alles') redirect(303, '/einstellungen');
	// Auch die, die gerade ruhen oder in Home Assistant fehlen: Im Winter sind die Ventile oft abgebaut, und genau dann hat man Zeit, die Regner zu setzen.
	const l = await db.select({ id: geraet.id, name: geraet.name }).from(geraet).where(and(like(geraet.id, 'valve.%'), eq(geraet.sichtbar, true))).orderBy(asc(geraet.rang), asc(geraet.id));
	return { ventile: l.map((v) => ({ id: v.id, name: haus().geraete[v.id]?.lang ?? v.name ?? name_von(v.id) })) };
};

export const actions: Actions = {
	/** `regner`: was sich an einem ändert, als JSON, `null` nimmt ihn weg. */
	setzen: als_aktion(async (e) => {
		erwachsen(e);
		const d = await e.request.formData();
		let w: unknown;
		try {
			w = JSON.parse(String(d.get('regner') ?? ''));
		} catch {
			throw new EingabeFehler('Das versteht Hus nicht.');
		}
		return { ok: true, stand: await regner_setzen(String(d.get('id') ?? ''), w, { von: String(d.get('von') ?? '').slice(0, 80), nr: Number(d.get('nr') ?? NaN) }) };
	})
};
