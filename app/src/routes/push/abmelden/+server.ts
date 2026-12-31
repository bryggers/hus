import type { RequestHandler } from './$types';
import { als_antwort } from '#lib/server/fehler';
import { ausschalten, eingang, endpunkt_lesen } from '#lib/server/push_geraet';

/** Dieses Gerät soll keine mehr bekommen. Wegnehmen darf jeder, auch wer inzwischen Kind ist. */
export const POST: RequestHandler = als_antwort(async (e) => ausschalten(e, endpunkt_lesen((await eingang(e.request)).endpunkt)));
