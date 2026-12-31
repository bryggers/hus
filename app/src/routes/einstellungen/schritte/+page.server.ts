import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { als_aktion } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';
import { schritt_erledigt, schritte_ausblenden } from '#lib/server/schritte';

/** Eine Seite dazu gibt es nicht, die Karte steht auf „Jetzt“. */
export const load: PageServerLoad = () => redirect(303, '/einstellungen');

export const actions: Actions = {
	erledigt: als_aktion(async (e) => {
		erwachsen(e);
		await schritt_erledigt(String((await e.request.formData()).get('art') ?? ''));
		return { ok: true };
	}),
	aus: als_aktion(async (e) => {
		erwachsen(e);
		await schritte_ausblenden();
		return { ok: true };
	})
};
