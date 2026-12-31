import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { darf_pflege } from '#lib/server/formular';
import { def_von } from '#lib/server/haus';
import { pflege_zu } from '#lib/server/pflege';

/** Ihn sehen dürfen auch Kinder, losschicken nicht (server/plan.ts), und nach der Pflege wird für sie gar nicht erst gefragt. */
export const load: PageServerLoad = async ({ params, locals, depends }) => {
	const d = def_von(params.id);
	if (d?.art !== 'sauger') error(404, 'Diesen Saugroboter gibt es nicht mehr.');
	depends('app:pflege');
	return { id: d.id, name: d.name, raum: d.raum, pflege: darf_pflege(locals.benutzer!) ? await pflege_zu(d) : null };
};
