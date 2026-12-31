import type { RequestHandler } from './$types';
import { als_antwort } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';
import { maschinenquellen_frisch } from '#lib/server/haus';

/** Woran sich eine Maschine erkennen ließe. Das Blatt fragt erst, wenn es jemand öffnet: In manchem Haushalt sind es Hunderte. */
export const GET: RequestHandler = als_antwort(async (e) => {
	erwachsen(e);
	return { quellen: await maschinenquellen_frisch() };
});
