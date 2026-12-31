/** Ein Gerät oder einen Raum ändern, aus jeder Liste, in der es steht. `false`: Es blieb, wie es war. */
import { aktion_bestaetigt } from './aktion';
import { hinweis_zeigen } from './hinweis.svelte';
import { neu_laden } from './netz';

async function sichern(ziel: string, felder: Record<string, string>) {
	const r = await aktion_bestaetigt(ziel, felder);
	if (!r.ok && r.fehler) hinweis_zeigen({ text: r.fehler }, 5000);
	await neu_laden();
	return r.ok;
}
export const geraet_sichern = (id: string, felder: Record<string, string>) => sichern('/einstellungen/geraete?/geraet', { id, ...felder });
export const raum_sichern = (id: string, felder: Record<string, string>) => sichern('/einstellungen/geraete?/raum', { id, ...felder });
/** Leer: wie in Home Assistant. */
export const etage_sichern = (raum: string, etage: string) => sichern('/einstellungen/grundriss?/etage', { raum, etage });
