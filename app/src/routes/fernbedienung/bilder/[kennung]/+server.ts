import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { appbild } from '#lib/server/apps';

/**
 * Das Bild einer App aus der eigenen Datenbank (lib/server/apps.ts). Die Adresse
 * ändert sich mit dem Bild (?v=…), deshalb darf der Browser es lange behalten.
 */
export const GET: RequestHandler = async ({ params }) => {
	const b = await appbild(params.kennung);
	if (!b) error(404, 'Kein Bild.');
	return new Response(Buffer.from(b.daten), {
		headers: {
			'content-type': b.mime,
			'cache-control': 'private, max-age=31536000, immutable',
			'x-content-type-options': 'nosniff'
		}
	});
};
