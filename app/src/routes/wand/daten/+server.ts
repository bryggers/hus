import type { RequestHandler } from './$types';
import { als_antwort } from '#lib/server/fehler';
import { wanddaten_fuer } from '#lib/server/wand';

const antwort: RequestHandler = als_antwort(async ({ locals }) => wanddaten_fuer(locals.benutzer!));

export const GET: RequestHandler = async (e) => {
	const r = await antwort(e);
	r.headers.set('cache-control', 'no-store');
	return r;
};
