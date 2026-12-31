import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { darf_pflege } from '#lib/server/formular';
import { def_von } from '#lib/server/haus';
import { rasen_von, runden } from '#lib/server/maeher';
import { pflege_zu } from '#lib/server/pflege';

/** Seine letzten Runden kennt der Server schon. Wo er darin fuhr, holt jedes Bild für sich. */
export const load: PageServerLoad = async ({ params, locals, depends }) => {
	const d = def_von(params.id);
	if (d?.art !== 'maeher') error(404, 'Diesen Mähroboter gibt es nicht mehr.');
	depends('app:pflege');
	// Ihn sehen dürfen auch Kinder, die Pflege nicht. Für sie wird gar nicht erst gefragt.
	const pflege = darf_pflege(locals.benutzer!) ? await pflege_zu(d) : null;
	return { id: d.id, name: d.name, raum: d.raum, runden: runden(d.id), rasen: rasen_von(d.id), pflege };
};
