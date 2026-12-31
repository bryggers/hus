import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { reichweite_von } from '#lib/server/ablaufschutz';
import { bestaetigen } from '#lib/server/bestaetigen';
import { ablauf_hoch, ablauf_loeschen, ablauf_sichern, ablaeufe_lesen } from '#lib/server/einrichtung';
import { EingabeFehler, als_aktion } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';
import { reichweite, skripte } from '#lib/server/haus';

export const load: PageServerLoad = async ({ locals }) => {
	if (locals.benutzer!.rolle !== 'alles') redirect(303, '/einstellungen');
	return { liste: await Promise.all((await ablaeufe_lesen()).map(async (a) => ({ ...a, reichweite: await reichweite_von(a) }))), skripte: skripte() };
};

export const actions: Actions = {
	sichern: als_aktion(async (e) => {
		erwachsen(e);
		const form = await e.request.formData();
		let roh: Record<string, unknown> | null = null;
		try {
			roh = JSON.parse(String(form.get('ablauf') ?? ''));
		} catch {
			// unten
		}
		if (!roh || typeof roh !== 'object' || Array.isArray(roh)) throw new EingabeFehler('Das versteht Hus nicht.');
		return ablauf_sichern(roh, () => bestaetigen(e, form, 'ablauf', { kuerzlich: true }));
	}),
	/** Woran das Skript kommt, das jemand im Blatt gewählt hat. */
	nachsehen: als_aktion(async (e) => {
		erwachsen(e);
		const entity = String((await e.request.formData()).get('entity') ?? '');
		if (!skripte().some((s) => s.id === entity)) throw new EingabeFehler('Das gibt es in Home Assistant nicht mehr.', 404);
		return reichweite(entity);
	}),
	loeschen: als_aktion(async (e) => {
		erwachsen(e);
		await ablauf_loeschen(String((await e.request.formData()).get('id') ?? ''));
		return { ok: true };
	}),
	hoch: als_aktion(async (e) => {
		erwachsen(e);
		await ablauf_hoch(String((await e.request.formData()).get('id') ?? ''));
		return { ok: true };
	})
};
