import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { bestaetigen } from '#lib/server/bestaetigen';
import { bildschirme_lesen, bildschirme_sichern } from '#lib/server/bildschirme';
import { als_aktion } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';

export const load: PageServerLoad = ({ locals, depends }) => {
	if (locals.benutzer!.rolle !== 'alles') redirect(303, '/einstellungen');
	depends('app:einstellungen');
	return bildschirme_lesen();
};

export const actions: Actions = {
	sichern: als_aktion(async (e) => {
		const ich = erwachsen(e);
		const form = await e.request.formData();
		// Ohne eigenen Ortsnamen wird wieder die volle Zone sichtbar.
		const nimmt_weg = form.get('entfernen') === 'ja' && ['auto', 'muell', 'unterwegs'].includes(String(form.get('art'))) && !form.has('zurueck');
		if (!nimmt_weg) await bestaetigen(e, form, 'bildschirme', { kuerzlich: true });
		return bildschirme_sichern(form, ich.id);
	})
};
