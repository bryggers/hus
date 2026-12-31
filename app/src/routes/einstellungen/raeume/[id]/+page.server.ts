import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { etage_wahl } from '#lib/server/grundriss_anpassen';
import { alle_bereiche } from '#lib/server/haus';
import { fuehler_wahl } from '#lib/server/raumfuehler';

/** Hier steht nur, wer hereindarf, ob es den Raum gibt, was dort misst und auf welcher Etage er liegt. Seine Geräte kennt schon der Rahmen (../../+layout.server.ts). */
export const load: PageServerLoad = async ({ params, locals }) => {
	if (locals.benutzer!.rolle !== 'alles') redirect(303, '/einstellungen');
	const bereiche = alle_bereiche();
	// Noch nie mit Home Assistant verbunden: Dann gibt es gar keine Räume, und das sagt die Übersicht.
	if (params.id !== 'ohne' && !bereiche.length) redirect(303, '/einstellungen');
	if (params.id !== 'ohne' && !bereiche.some((b) => b.id === params.id)) error(404, 'Diesen Raum gibt es in Home Assistant nicht mehr.');
	return { id: params.id, fuehler: params.id === 'ohne' ? [] : await fuehler_wahl(params.id), etage: etage_wahl(params.id) };
};
