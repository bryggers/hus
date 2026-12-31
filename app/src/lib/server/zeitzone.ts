/**
 * Welche Zeitzone gilt: `TZ`, sonst die aus Home Assistant, sonst Berlin. Hus gehört zu einem Haus, also gilt sie für alles, was der Server rechnet:
 * Tage, die Nachtruhe, „seit 14:32“. Die Seiten bekommen sie mit dem Haus (`Haus.zeitzone`).
 */
import { TZ } from '$app/env/private';
import { zone_setzen } from '#lib/zeit';

zone_setzen(TZ);

export function zone_aus_home_assistant(name: unknown) {
	if (!TZ && typeof name === 'string') zone_setzen(name);
}
