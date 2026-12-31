import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { als_datei, EingabeFehler } from '#lib/server/fehler';
import { def_von, maeherfahrt } from '#lib/server/haus';

/** Eine Runde aus dem Fahrtenbuch: wo er fuhr und was ihn aufhielt. Sie ist vorbei und ändert sich nicht mehr. */
export const GET: RequestHandler = als_datei(async ({ params }) => {
	if (def_von(params.id)?.art !== 'maeher') throw new EingabeFehler('Diesen Mähroboter gibt es nicht.', 404);
	return json(await maeherfahrt(params.id, Number(params.am)), { headers: { 'cache-control': 'private, max-age=86400' } });
});
