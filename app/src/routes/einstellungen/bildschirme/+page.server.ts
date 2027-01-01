import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { anzeigen_lesen, anzeige_sichern } from '#lib/server/anzeigen';
import { bestaetigen } from '#lib/server/bestaetigen';
import { bildschirme_lesen, bildschirme_sichern } from '#lib/server/bildschirme';
import { als_aktion } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';

export const load: PageServerLoad = async ({ locals, depends }) => {
	if (locals.benutzer!.rolle !== 'alles') redirect(303, '/einstellungen');
	depends('app:einstellungen');
	return { ...await bildschirme_lesen(), ...await anzeigen_lesen() };
};

export const actions: Actions = {
	anzeige: als_aktion(async (e) => {
		const ich = erwachsen(e);
		const form = await e.request.formData();
		await bestaetigen(e, form, 'anzeige', { kuerzlich: true });
		return anzeige_sichern(form, ich.id);
	}),
	sichern: als_aktion(async (e) => {
		const ich = erwachsen(e);
		const form = await e.request.formData();
		// Ohne eigenen Ortsnamen wird wieder die volle Zone sichtbar.
		const nimmt_weg = form.get('entfernen') === 'ja' && ['auto', 'muell', 'unterwegs'].includes(String(form.get('art'))) && !form.has('zurueck');
		if (!nimmt_weg) await bestaetigen(e, form, 'bildschirme', { kuerzlich: true });
		return bildschirme_sichern(form, ich.id);
	})
};
