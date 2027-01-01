import type { RequestHandler } from './$types';
import { als_datei, EingabeFehler } from '#lib/server/fehler';
import { anzeige_lesen, gilt_noch } from '#lib/server/anzeigen';
import { mit_personen } from '#lib/anzeige';
import { unterwegs_bild } from '#lib/server/unterwegs';

const antwort: RequestHandler = als_datei(async ({ params, url, locals }) => {
	const profil = await anzeige_lesen(locals.benutzer!);
	const { daten, typ } = await unterwegs_bild(params.nr, url.searchParams.get('v'), !profil ? null : mit_personen(profil.ansicht) ? profil.personen : []);
	if (!(await gilt_noch(locals.benutzer!, profil))) throw new EingabeFehler('Kein Bild.', 404);
	return new Response(daten, { headers: { 'content-type': typ, 'x-content-type-options': 'nosniff' } });
});

/** Jeder Abruf prüft die Freigabe und die Bildkennung im Link. */
export const GET: RequestHandler = async (e) => {
	const r = await antwort(e);
	r.headers.set('cache-control', 'no-store');
	return r;
};
