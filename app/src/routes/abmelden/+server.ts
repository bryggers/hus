import type { RequestHandler } from './$types';
import { redirect } from '@sveltejs/kit';
import { SITZUNGS_COOKIE, sitzung_beenden, sitzungs_hash } from '#lib/server/auth';
import { stroeme_schliessen } from '#lib/server/live';

/**
 * Abmelden: Sitzung weg, offene Seiten dieses Geräts verstummen, das
 * Refresh-Token wird beim Anbieter widerrufen. Danach eine Seite
 * „Abgemeldet“ mit einem Knopf, statt gleich wieder zur Anmeldung: Die
 * meldete sofort neu an, solange der Anbieter die Person noch kennt.
 */
export const POST: RequestHandler = async ({ cookies }) => {
	const id = cookies.get(SITZUNGS_COOKIE);
	if (id) {
		stroeme_schliessen(sitzungs_hash(id));
		await sitzung_beenden(id);
	}
	cookies.delete(SITZUNGS_COOKIE, { path: '/' });
	redirect(303, '/abgemeldet');
};
