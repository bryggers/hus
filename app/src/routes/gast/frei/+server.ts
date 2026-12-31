import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ausgesperrt } from '#lib/server/gaeste';

/** Danach fragt die Seite „Hus ist gerade zu“, bis es aufgeht. */
export const GET: RequestHandler = ({ locals }) => json({ frei: !ausgesperrt(locals.benutzer!) }, { headers: { 'cache-control': 'no-store' } });
