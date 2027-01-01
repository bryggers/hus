import type { RequestHandler } from './$types';
import { ablaeufe_json, antworten } from '#lib/server/api_v1';

export const GET: RequestHandler = antworten(async (e) => ({ ablaeufe: await ablaeufe_json(e) }));
