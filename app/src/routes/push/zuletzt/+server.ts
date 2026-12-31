import type { RequestHandler } from './$types';
import { als_antwort, EingabeFehler } from '#lib/server/fehler';
import { eingang, endpunkt_lesen, wiedererkennen } from '#lib/server/push_geraet';
import { erledigte, zuletzt_gemeldet } from '#lib/server/zuletzt';

/** Was dieses Gerät bekam, solange Hus im Hintergrund lag, und was davon noch gilt, dazu, was sich erledigt hat (lib/angetippt.ts). Nur für das eigene. */
export const POST: RequestHandler = als_antwort(async (e) => {
	const { endpunkt, seit_ms } = await eingang(e.request);
	if (typeof seit_ms !== 'number' || !(seit_ms >= 0)) throw new EingabeFehler('Seit wann?');
	const g = await wiedererkennen(e, endpunkt_lesen(endpunkt));
	if (!g) throw new EingabeFehler('Dieses Gerät bekommt keine Mitteilungen.', 404);
	return { neu: zuletzt_gemeldet(g.endpunkt, seit_ms), weg: erledigte() };
});
