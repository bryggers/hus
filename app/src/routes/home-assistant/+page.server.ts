import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { bestaetigen } from '#lib/server/bestaetigen';
import { EingabeFehler, als_aktion } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';
import { serveradresse } from '#lib/server/ha_kopplung';
import { integration } from '#lib/server/ha_integration';

export const load: PageServerLoad = ({ url, locals, setHeaders }) => {
	if (locals.benutzer?.rolle !== 'alles') error(403, 'Nur Erwachsene können Home Assistant verbinden.');
	setHeaders({ 'cache-control': 'private, no-store' });
	const code = url.searchParams.get('code');
	return { adresse: serveradresse(url), anfrage: code ? integration.ansehen(code) : null, mitCode: code !== null };
};

export const actions: Actions = {
	default: als_aktion(async (e) => {
		const von = erwachsen(e);
		const form = await e.request.formData();
		const wahl = form.get('wahl');
		const id = String(form.get('id'));
		const zahl = String(form.get('zahl'));
		if (wahl !== 'ja' && wahl !== 'nein') throw new EingabeFehler('Bitte wähle Erlauben oder Ablehnen.');
		if (wahl === 'ja') await bestaetigen(e, form, `home-assistant:${id}`);
		if (!integration.entscheiden(id, zahl, wahl === 'ja' ? von.id : null)) {
			throw new EingabeFehler('Diese Anfrage gilt nicht mehr. Beginne in Home Assistant noch einmal.');
		}
		return { erlaubt: wahl === 'ja' };
	})
};
