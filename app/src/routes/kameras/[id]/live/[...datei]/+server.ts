import type { RequestHandler } from './$types';
import { als_datei } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';
import { film } from '#lib/server/kamera';

/** Das Livebild einer Kamera, Stück für Stück (HLS). Jedes Stück fragt neu, ob es noch jemand sehen darf. */
export const GET: RequestHandler = als_datei(async (e) => {
	erwachsen(e);
	return film(e.params.id, e.params.datei, e.url.searchParams, e.request.signal);
});
