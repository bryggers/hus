import type { RequestHandler } from './$types';
import { AUFTRAG_KOPF, zettel_lesen } from '#lib/reihenfolge';
import { als_antwort, EingabeFehler } from '#lib/server/fehler';
import { auftrag_lesen, wand_schalten } from '#lib/server/schalten';

/** Eigener Zugang nur für die in den Bildschirmeinstellungen freigegebenen Handgriffe. */
export const POST: RequestHandler = als_antwort(async ({ request, locals }) => {
	const b = locals.benutzer!;
	if (b.rolle !== 'anzeige') throw new EingabeFehler('Nur für Bildschirme.', 403);
	const auftrag = auftrag_lesen((await request.json().catch(() => null)) ?? {});
	return { ok: true, ...(await wand_schalten(b, auftrag, zettel_lesen(request.headers.get(AUFTRAG_KOPF)))) };
});
