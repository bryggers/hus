import type { RequestHandler } from './$types';
import { antworten, koerper, wer } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { auftrag_lesen, schalten_fuer_programm } from '#lib/server/schalten';

export const POST: RequestHandler = antworten(async (e) => {
	const daten = await koerper(e.request);
	const a = auftrag_lesen(daten);
	if (e.locals.schluessel!.freigaben && (a.was !== 'pos' || (a.id !== 'haus' && !a.id.startsWith('raum:')) ||
		Object.keys(daten).some((k) => !['id', 'was', 'wert'].includes(k)))) {
		throw new EingabeFehler('Hier dürfen nur Rollläden im Haus oder in einem Raum bewegt werden.', 403);
	}
	return schalten_fuer_programm(a, wer(e));
});
