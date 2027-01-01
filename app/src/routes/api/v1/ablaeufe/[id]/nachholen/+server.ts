import type { RequestHandler } from './$types';
import { ablauf_json, antworten, wer } from '#lib/server/api_v1';
import { ablauf_von } from '#lib/server/haus';
import { ablauf_nachholen } from '#lib/server/schalten';

export const POST: RequestHandler = antworten(async (e) => {
	const versucht = await ablauf_nachholen(e.params.id, wer(e));
	return { versucht, ablauf: await ablauf_json(ablauf_von(e.params.id)!, e) };
});
