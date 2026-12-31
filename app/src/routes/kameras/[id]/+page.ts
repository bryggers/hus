import { error, redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';
import { haus_jetzt } from '#lib/haus_jetzt';
import { darf_kameras } from '#lib/rollen';
import { pfad } from '#lib/pfad';

/** `?um=…`: der Moment, von dem eine Mitteilung erzählt, Sekunden (lib/server/momente.ts). */
export const load: PageLoad = async ({ params, url, parent }) => {
	const { haus, benutzer } = await parent();
	if (!benutzer || !darf_kameras(benutzer.rolle)) redirect(303, pfad('/jetzt'));
	if (haus_jetzt(haus).geraete[params.id]?.art !== 'kamera') error(404, 'Diese Kamera gibt es nicht mehr.');
	return { id: params.id, um: Number(url.searchParams.get('um')) || null };
};
