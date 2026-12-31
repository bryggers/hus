import type { RequestHandler } from './$types';
import { als_datei, EingabeFehler } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';
import { ENTITY } from '#lib/server/ha/modell';
import { person_bild } from '#lib/server/unterwegs';

/** Vorschau vor der Freigabe. Die Wand hat einen eigenen Weg, nur für eingetragene Personen. */
export const GET: RequestHandler = als_datei(async (e) => {
	erwachsen(e);
	const { id } = e.params;
	if (!id.startsWith('person.') || !ENTITY.test(id)) throw new EingabeFehler('Kein Bild.', 404);
	const { daten, typ } = await person_bild(id);
	return new Response(daten, { headers: { 'content-type': typ, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
});
