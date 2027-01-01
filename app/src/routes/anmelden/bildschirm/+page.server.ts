import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { WAND } from '#lib/server/auth';
import { ist_leer } from '#lib/server/konten';

export const load: PageServerLoad = async ({ locals }) => {
	if (locals.ingressPfad || locals.benutzer) redirect(303, locals.benutzer?.rolle === 'anzeige' ? WAND : '/');
	if (await ist_leer()) redirect(303, '/einrichten');
};
