import type { RequestHandler } from './$types';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { serverzeit } from '#lib/server/live';
import { ZEIT_KOPF } from '#lib/serveruhr';

/** Ziel für die Überwachung. Eine offene Seite fragt hier auch, wie spät es beim Server ist, wenn ihre Leitung stockt. */
export const GET: RequestHandler = async () => {
	try {
		await db.execute(sql`select 1`);
		return new Response('ok\n', { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store', [ZEIT_KOPF]: String(serverzeit()) } });
	} catch {
		return new Response('datenbank nicht erreichbar\n', {
			status: 503,
			headers: { 'content-type': 'text/plain' }
		});
	}
};
