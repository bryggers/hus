import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { besuch_lesen, besuch_sichern } from '#lib/server/besuch';
import { bestaetigen } from '#lib/server/bestaetigen';
import { als_aktion } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';

export const load: PageServerLoad = ({ locals, depends }) => {
	if (locals.benutzer!.rolle !== 'alles') redirect(303, '/einstellungen');
	depends('app:einstellungen');
	return besuch_lesen();
};

export const actions: Actions = {
	sichern: als_aktion(async (e) => {
		const ich = erwachsen(e);
		const form = await e.request.formData();
		// Eine andere Zuordnung kann Türmeldungen ändern oder Kamerabilder festhalten.
		await bestaetigen(e, form, 'besuch', { kuerzlich: true });
		return besuch_sichern(form, ich.id);
	})
};
