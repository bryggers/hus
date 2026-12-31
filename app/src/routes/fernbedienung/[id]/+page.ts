import { error, redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';
import { haus_jetzt } from '#lib/haus_jetzt';
import { darf_schalten } from '#lib/rollen';
import { pfad } from '#lib/pfad';

export const load: PageLoad = async ({ params, parent }) => {
	const { haus, benutzer } = await parent();
	if (!benutzer || !darf_schalten(benutzer.rolle, 'tv', haus.nur_zeigen)) redirect(303, pfad('/jetzt'));
	const g = haus_jetzt(haus).geraete[params.id];
	if (g?.art !== 'tv') error(404, 'Diesen Fernseher gibt es nicht mehr.');
	if (g.ohne_fernbedienung) error(404, 'Für diesen Fernseher hat Hus keine Fernbedienung.');
	return { id: params.id };
};
