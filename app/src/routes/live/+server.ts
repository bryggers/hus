import type { RequestHandler } from './$types';
import { SITZUNGS_COOKIE, sitzungs_hash, strom_darf_bleiben } from '#lib/server/auth';
import { anzeige_lesen } from '#lib/server/anzeigen';
import { aenderung_fuer_die_wand, fuer_die_wand } from '#lib/server/fuer_die_wand';
import { ausgesperrt } from '#lib/server/gaeste';
import { haus } from '#lib/server/haus';
import { ereignisstrom } from '#lib/server/live';
import { gehoert_dazu } from '#lib/server/personen';

/** Ereigniskanal für offene Seiten: zuerst das ganze Haus, danach jede Änderung. Ein Bildschirm an der Wand bekommt nur, was er zeigt. */
export const GET: RequestHandler = async ({ request, cookies, locals }) => {
	const { id: person, rolle } = locals.benutzer!;
	// In Home Assistant geöffnet gilt, wen Home Assistant nennt, auch wenn noch ein altes Cookie da ist.
	const id = locals.ingressPfad ? undefined : cookies.get(SITZUNGS_COOKIE);
	const seit = Date.now();
	const gilt = () => (id ? strom_darf_bleiben(id, seit) : gehoert_dazu(person));
	const wem = { sitzung: id ? sitzungs_hash(id) : null, person };
	if (rolle === 'anzeige') {
		const profil = await anzeige_lesen(locals.benutzer!);
		return ereignisstrom(request.signal, wem, gilt, () => fuer_die_wand(haus(), profil), { nur: (a) => aenderung_fuer_die_wand(a, haus(), profil), ganz_ms: 15 * 60_000 });
	}
	const b = locals.benutzer!;
	return ereignisstrom(request.signal, wem, gilt, haus, { zu: () => ausgesperrt(b) });
};
