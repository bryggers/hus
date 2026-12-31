import type { RequestHandler } from './$types';
import { als_datei } from '#lib/server/fehler';
import { unterwegs_bild } from '#lib/server/unterwegs';

/** Das Bild von jemandem, der unterwegs ist. Die Adresse trägt eine Kennung (`?v=`), die sich mit dem Bild ändert. */
export const GET: RequestHandler = als_datei(async ({ params }) => {
	const { daten, typ } = await unterwegs_bild(params.nr);
	return new Response(daten, { headers: { 'content-type': typ, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } });
});
