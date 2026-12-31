import type { RequestHandler } from './$types';
import { ablauf_json, antworten } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { ablauf_von } from '#lib/server/haus';

export const GET: RequestHandler = antworten(async ({ params }) => {
	const a = ablauf_von(params.id);
	if (!a) throw new EingabeFehler('Diesen Ablauf gibt es nicht.', 404);
	return { ablauf: await ablauf_json(a) };
});
