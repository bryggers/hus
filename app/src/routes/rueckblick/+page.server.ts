import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { tage_bis } from '#lib/rueckblick';
import { tag_plus, tag_schluessel } from '#lib/zeit';

/** Der Film selbst kommt danach (`/rueckblick/film`): So steht die Seite sofort da, auch wenn Home Assistant noch sucht. */
export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.benutzer!.rolle !== 'alles') redirect(303, '/jetzt');
	const heute = tag_schluessel(new Date());
	const gewuenscht = url.searchParams.get('tag') ?? '';
	return { tag: tage_bis(heute).includes(gewuenscht) ? gewuenscht : tag_plus(heute, -1) };
};
