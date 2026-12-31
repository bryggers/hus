import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { ablauf_von } from '#lib/server/haus';

export const load: PageServerLoad = ({ params, locals }) => {
	if (locals.benutzer!.rolle !== 'alles') redirect(303, '/jetzt');
	const a = ablauf_von(params.id);
	if (!a) error(404, 'Diesen Ablauf gibt es nicht mehr.');
	// `pruefungen` nur für Seiten, die vor dem 2026-12-25 geladen wurden und noch offen sind. Danach kann es weg.
	return { id: a.id, name: a.name, titel: a.titel, pruefungen: a.pruefungen };
};
