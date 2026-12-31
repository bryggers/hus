import type { RequestHandler } from './$types';
import { als_datei } from '#lib/server/fehler';
import { unterwegs_bild } from '#lib/server/unterwegs';

const antwort: RequestHandler = als_datei(async ({ params, url }) => {
	const { daten, typ } = await unterwegs_bild(params.nr, url.searchParams.get('v'));
	return new Response(daten, { headers: { 'content-type': typ, 'x-content-type-options': 'nosniff' } });
});

/** Jeder Abruf prüft die Freigabe und die Bildkennung im Link. */
export const GET: RequestHandler = async (e) => {
	const r = await antwort(e);
	r.headers.set('cache-control', 'no-store');
	return r;
};
