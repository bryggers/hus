import type { RequestHandler } from './$types';
import { als_antwort } from '#lib/server/fehler';
import { eingang, einschalten } from '#lib/server/push_geraet';

/** Dieses Gerät soll Mitteilungen bekommen (lib/push.ts). */
export const POST: RequestHandler = als_antwort(async (e) => einschalten(e, await eingang(e.request)));
