import type { PageServerLoad } from './$types';
import { wanddaten_fuer } from '#lib/server/wand';

export const load: PageServerLoad = async ({ locals }) => ({ wand: await wanddaten_fuer(locals.benutzer!) });
