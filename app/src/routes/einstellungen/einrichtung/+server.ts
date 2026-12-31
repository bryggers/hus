import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { einrichtung_ausgeben } from '#lib/server/einrichtung';
import { tag_schluessel } from '#lib/zeit';

/** Räume, Namen, Abläufe und Einstellungen als Datei (docs/einrichtung.md). Zugangsdaten stehen nicht darin. */
export const GET: RequestHandler = async ({ locals }) => {
	if (locals.benutzer!.rolle !== 'alles') error(403, 'Das dürfen nur die Erwachsenen.');
	return new Response(`${JSON.stringify(await einrichtung_ausgeben(), null, '\t')}\n`, {
		headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="hus-einrichtung-${tag_schluessel(new Date())}.json"`, 'cache-control': 'no-store' }
	});
};
