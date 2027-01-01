import type { RequestHandler } from './$types';
import { ablauf_json, antworten, wer } from '#lib/server/api_v1';
import { ablauf_starten } from '#lib/server/schalten';

export const POST: RequestHandler = antworten(async (e) => ({ ablauf: await ablauf_json((await ablauf_starten(e.params.id, wer(e))).ablauf, e) }));
