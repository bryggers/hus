import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { bestaetigen } from '#lib/server/bestaetigen';
import { bildschirm_verbinden } from '#lib/server/bildschirmcode';
import { als_aktion, EingabeFehler } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';
import { link_fuer_andere } from '#lib/server/ingress';
import { einzeilig } from '#lib/server/log';

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.benutzer!.rolle !== 'alles') redirect(303, '/einstellungen');
	return { adresse: link_fuer_andere('/anmelden/bildschirm', url, locals.ingressPfad) };
};

export const actions: Actions = {
	verbinden: als_aktion(async (e) => {
		const ich = erwachsen(e);
		const ursprung = link_fuer_andere('', e.url, e.locals.ingressPfad);
		if (!ursprung) throw new EingabeFehler('Trage zuerst in den Optionen der App unter „origin“ die eigene Adresse von Hus ein.');
		const form = await e.request.formData();
		const name = einzeilig(String(form.get('name') ?? '')).trim();
		if (!name || name.length > 60) throw new EingabeFehler('Gib dem Bildschirm einen Namen mit höchstens 60 Zeichen.');
		const code = String(form.get('code') ?? '').replaceAll(/\s/g, '');
		if (!/^\d{8}$/.test(code)) throw new EingabeFehler('Gib die acht Ziffern vom Bildschirm ein.');
		await bestaetigen(e, form, 'bildschirm:' + code);
		return bildschirm_verbinden(ich.id, ursprung, code, name);
	})
};
