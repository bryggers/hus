import type { RequestHandler } from './$types';
import { bildschirmcode } from '#lib/server/bildschirmcode';
import { als_antwort, EingabeFehler } from '#lib/server/fehler';

const antwort: RequestHandler = als_antwort(async (e) => {
	// Hat schon ein anderer Tab die Sitzung abgeholt, kann auch dieser zur Wand wechseln.
	if (!e.locals.ingressPfad && e.locals.benutzer?.rolle === 'anzeige') return { verbunden: true };
	if (e.locals.ingressPfad || e.locals.benutzer) throw new EingabeFehler('Öffne Hus direkt in einem Browser, in dem niemand angemeldet ist.', 403);
	const aktion = (await e.request.json().catch(() => null))?.aktion;
	if (aktion !== 'beginnen' && aktion !== 'nachsehen') throw new EingabeFehler('Öffne „Bildschirm verbinden“ erneut.');
	return bildschirmcode(e, aktion === 'beginnen');
});

export const POST: RequestHandler = async (e) => {
	const r = await antwort(e);
	r.headers.set('cache-control', 'no-store');
	return r;
};
