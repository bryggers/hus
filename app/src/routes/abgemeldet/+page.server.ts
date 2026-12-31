import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** Wer (wieder) angemeldet ist, hat hier nichts verloren. `?ha=`: Home Assistant kennt die Person, Hus lässt sie nicht herein (lib/server/ingress.ts). */
export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.benutzer) redirect(303, '/jetzt');
	const ha = url.searchParams.get('ha');
	return { ha: ha === 'lesen' || ha === 'wartet' ? (ha as 'lesen' | 'wartet') : null };
};
