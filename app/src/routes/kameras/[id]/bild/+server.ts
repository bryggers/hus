import type { RequestHandler } from './$types';
import { als_datei, EingabeFehler } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';
import { ist_groesse, standbild } from '#lib/server/kamera';

/** Das Standbild einer Kamera von jetzt. Es bleibt nirgends liegen, auch nicht im Browser. */
export const GET: RequestHandler = als_datei(async (e) => {
	erwachsen(e);
	const g = e.url.searchParams.get('g') ?? 'mittel';
	if (!ist_groesse(g)) throw new EingabeFehler('Diese Größe gibt es nicht.');
	const { daten, typ } = await standbild(e.params.id, g);
	return new Response(daten, { headers: { 'content-type': typ, 'cache-control': 'no-store' } });
});
