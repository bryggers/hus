import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { leuchten_anpassen } from '#lib/server/anpassen';
import { EingabeFehler, als_aktion } from '#lib/server/fehler';
import { HaFehler } from '#lib/server/ha/leitung';
import { erwachsen } from '#lib/server/formular';
import { lampen_zum_setzen } from '#lib/server/haus';
import { blinken } from '#lib/server/blinken';

export const load: PageServerLoad = ({ locals }) => {
	if (locals.benutzer!.rolle !== 'alles') redirect(303, '/einstellungen');
	return lampen_zum_setzen();
};

export const actions: Actions = {
	setzen: als_aktion(async (e) => {
		erwachsen(e);
		const d = await e.request.formData();
		const roh = String(d.get('leuchten') ?? '');
		let w: unknown;
		try {
			w = JSON.parse(roh);
		} catch {
			// unten
		}
		if (!w || typeof w !== 'object' || Array.isArray(w)) throw new EingabeFehler('Das versteht Hus nicht.');
		return { ok: true, stand: await leuchten_anpassen(w as Record<string, unknown>, { von: String(d.get('von') ?? ''), nr: Number(d.get('nr') ?? NaN) }) };
	}),
	blinken: als_aktion(async (e) => {
		erwachsen(e);
		const id = String((await e.request.formData()).get('id') ?? '');
		await blinken(id).catch((x: unknown) => {
			throw x instanceof HaFehler ? new EingabeFehler(x.message, 502) : x;
		});
		return { ok: true };
	})
};
