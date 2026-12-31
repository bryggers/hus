import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { _daten as zu_home_assistant } from '../home-assistant/+page.server';
import { _daten as zur_anmeldung } from '../anmeldung/+page.server';

export const load: PageServerLoad = async (e) => {
	if (e.locals.benutzer!.rolle !== 'alles') redirect(303, '/einstellungen');
	const [verbindung, zugang] = await Promise.all([zu_home_assistant(e), zur_anmeldung(e)]);
	return { verbindung, zugang };
};
