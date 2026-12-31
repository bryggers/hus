import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { kandidaten, stand_der_raetsel } from '#lib/server/haus';
import { tuer_vorschlag } from '#lib/server/nachfragen';

/**
 * Was hier zu stellen ist, kennt schon der Rahmen (../+layout.server.ts). Dazu kommt, welcher Kontakt wohl an welchem Schloss sitzt, und wie
 * die stehen, die Hus noch nicht zeigt: Über die Leitung kommen sie nicht, danach fragt die Seite alle paar Sekunden.
 */
export const load: PageServerLoad = ({ locals, depends }) => {
	if (locals.benutzer!.rolle !== 'alles') redirect(303, '/einstellungen');
	depends('app:tueren');
	const l = kandidaten();
	const vorschlag: Record<string, string> = {};
	for (const k of l) {
		const t = k.art === 'schloss' && k.sichtbar ? tuer_vorschlag(l, k.id) : null;
		if (t) vorschlag[k.id] = t.id;
	}
	return { vorschlag, stand: stand_der_raetsel() };
};
