import type { RequestHandler } from './$types';
import { als_antwort, EingabeFehler } from '#lib/server/fehler';
import { probe, push_bereit } from '#lib/server/push';
import { empfaenger } from '#lib/server/push_geraet';

/** Wer auf „Probe senden“ tippt, will wissen, ob sie ankam. Deshalb wartet die Antwort darauf. */
export const POST: RequestHandler = als_antwort(async (e) => {
	const b = empfaenger(e);
	if (!push_bereit()) throw new EingabeFehler('Dem Server fehlen die Schlüssel für Mitteilungen.', 409);
	return { angekommen: await probe(b.id) };
});
