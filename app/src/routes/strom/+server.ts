import type { RequestHandler } from './$types';
import { als_antwort, EingabeFehler } from '#lib/server/fehler';
import { ist_bereich, kurve, woche } from '#lib/server/strom';

/** Kurven für „Energie“, ohne die Seite neu zu laden. */
export const GET: RequestHandler = als_antwort(async ({ url }) => {
	const b = url.searchParams.get('bereich');
	if (!ist_bereich(b)) throw new EingabeFehler('Diesen Bereich gibt es nicht.');
	return b === 'woche' ? { tage: await woche() } : { kurve: await kurve(b) };
});
