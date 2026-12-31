import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { bestaetigen } from '#lib/server/bestaetigen';
import { als_aktion } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';
import { maschinen_lesen, maschinen_sichern } from '#lib/server/maschinen';

export const load: PageServerLoad = ({ locals, depends }) => {
	if (locals.benutzer!.rolle !== 'alles') redirect(303, '/einstellungen');
	depends('app:einstellungen');
	return maschinen_lesen();
};

export const actions: Actions = {
	sichern: als_aktion(async (e) => {
		const ich = erwachsen(e);
		const form = await e.request.formData();
		return maschinen_sichern(form, ich.id, () => bestaetigen(e, form, 'maschinen', { kuerzlich: true }));
	})
};
