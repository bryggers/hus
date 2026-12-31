import type { PageServerLoad } from './$types';
import { wanddaten } from '#lib/server/wand';

export const load: PageServerLoad = async () => ({ wand: await wanddaten() });
