import type { RequestHandler } from './$types';
import { antworten, koerper, wer } from '#lib/server/api_v1';
import { auftrag_lesen, schalten_fuer_programm } from '#lib/server/schalten';

export const POST: RequestHandler = antworten(async (e) => schalten_fuer_programm(auftrag_lesen(await koerper(e.request)), wer(e)));
