import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { als_datei, EingabeFehler } from '#lib/server/fehler';
import { rueckblick } from '#lib/server/rueckblick';

/** Ein Tag aus dem Verlauf, für `/rueckblick`. Er sagt, wann jemand zu Hause war: nur für Erwachsene, und kein Browser hebt ihn auf. */
export const GET: RequestHandler = als_datei(async ({ url, locals }) => {
	if (locals.benutzer!.rolle !== 'alles') throw new EingabeFehler('Das dürfen nur die Erwachsenen.', 403);
	return json(await rueckblick(url.searchParams.get('tag') ?? ''), { headers: { 'cache-control': 'no-store' } });
});
