import type { RequestHandler } from './$types';
import { als_antwort } from '#lib/server/fehler';
import { wanddaten } from '#lib/server/wand';

/** Alle halbe Minute neu, solange die Ansicht für die Wand offen ist. */
export const GET: RequestHandler = als_antwort(async () => wanddaten());
