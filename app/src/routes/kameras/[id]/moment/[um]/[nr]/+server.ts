import type { RequestHandler } from './$types';
import { als_datei, EingabeFehler } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';
import { haus } from '#lib/server/haus';
import { moment } from '#lib/server/momente';

/** Eins der Bilder von dem Moment, in dem diese Kamera eine Person sah (lib/server/momente.ts), auch wenn sie inzwischen aus ist. Im Browser bleibt es nicht liegen. */
export const GET: RequestHandler = als_datei(async (e) => {
	erwachsen(e);
	const da = haus().geraete[e.params.id]?.art === 'kamera' ? moment(e.params.id, Number(e.params.um))[Number(e.params.nr)] : undefined;
	if (!da) throw new EingabeFehler('Dieses Bild gibt es nicht mehr.', 404);
	return new Response(da.daten, { headers: { 'content-type': da.typ, 'cache-control': 'no-store' } });
});
