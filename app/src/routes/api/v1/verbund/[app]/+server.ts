import type { RequestHandler } from './$types';
import { antworten } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { trennen_ueber_api } from '#lib/server/ha/zugang';
import { verbinden } from '#lib/server/haus';

export const DELETE: RequestHandler = antworten(async ({ params, locals }) => {
	if (params.app !== 'home_assistant') throw new EingabeFehler('„app“ kennt nur home_assistant.', 404);
	await trennen_ueber_api(locals.schluessel!.id);
	console.log(`Hus: „${locals.schluessel?.name}“ hat Home Assistant getrennt.`);
	await verbinden();
	return { app: 'home_assistant', getrennt: true };
});
