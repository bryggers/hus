import type { RequestHandler } from './$types';
import { als_antwort } from '#lib/server/fehler';
import { pfleger } from '#lib/server/formular';
import { pflege_auswahl } from '#lib/server/pflege';

/** Welche Geräte es in Pleje gibt, für das Blatt eines Geräts. Es fragt erst, wenn es jemand öffnet: Hängt Pleje, warten sonst alle Einstellungen mit. */
export const GET: RequestHandler = als_antwort(async (e) => {
	pfleger(e);
	return { auswahl: await pflege_auswahl() };
});
