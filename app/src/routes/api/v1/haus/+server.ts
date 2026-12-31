import type { RequestHandler } from './$types';
import { antworten } from '#lib/server/api_v1';
import { haus } from '#lib/server/haus';
import { haus_json } from '#lib/server/uebersicht';

export const GET: RequestHandler = antworten(async () => haus_json(haus()));
