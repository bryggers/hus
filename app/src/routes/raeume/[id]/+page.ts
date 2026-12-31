import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';
import { haus_jetzt } from '#lib/haus_jetzt';

/** Der Raum kommt aus dem Haus im Rahmen; hier fällt nur auf, wenn es ihn nicht gibt. */
export const load: PageLoad = async ({ params, parent }) => {
	const haus = haus_jetzt((await parent()).haus);
	if (!haus.raeume.some((r) => r.id === params.id)) error(404, 'Diesen Raum gibt es nicht mehr.');
	return { id: params.id };
};
