import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { darf_was_war } from '#lib/rollen';
import { als_aktion, EingabeFehler } from '#lib/server/fehler';
import { darf_pflege, pfleger } from '#lib/server/formular';
import { def_von, kandidaten } from '#lib/server/haus';
import { grund } from '#lib/server/log';
import { nummer_in_pleje, pflege_erledigt, pflege_zu, pflege_zuordnen, pflege_zurueck } from '#lib/server/pflege';
import { was_war, zu_lesen } from '#lib/server/was_war';

/** Kinder kommen hier nicht her, auch nicht über die Adresse. Antwortet Home Assistant nicht, bleibt die Seite und sagt es. */
export const load: PageServerLoad = async ({ params, locals, depends }) => {
	if (!darf_was_war(locals.benutzer!.rolle)) redirect(303, '/jetzt');
	depends('app:was_war');
	depends('app:pflege');
	const d = zu_lesen(params.id);
	if (!d) error(404, 'Dieses Gerät gibt es nicht mehr.');
	const lesen = was_war(d).catch((e) => {
		console.warn('Hus: Verlauf eines Geräts nicht gelesen:', grund(e));
		return null;
	});
	const [war, pflege] = await Promise.all([lesen, darf_pflege(locals.benutzer!) ? pflege_zu(d) : null]);
	return { id: d.id, name: d.lang, art: d.art, raum: d.raum, war, pflege, wohl_innen: !!kandidaten().find((k) => k.id === d.id)?.wohl_innen };
};

/** Auch der Mähroboter hat hier seine Aktionen. Seine Seite ist eine andere, die Pflege dieselbe (components/Pflege.svelte). */
async function pflege_formular(e: RequestEvent) {
	const b = pfleger(e);
	const d = def_von(e.params.id ?? '');
	if (!d) throw new EingabeFehler('Dieses Gerät gibt es nicht mehr.', 404);
	const form = await e.request.formData();
	return { b, d, zahl: (n: string) => Number(form.get(n)), antwort: String(form.get('antwort') ?? '') };
}

export const actions: Actions = {
	pflege_erledigt: als_aktion(async (e) => {
		const { b, d, zahl } = await pflege_formular(e);
		return pflege_erledigt(d, zahl('aufgabe'), b);
	}),
	/** Ohne das Gerät: Vielleicht hat es inzwischen jemand ausgeblendet, zurücknehmen geht trotzdem. */
	pflege_zurueck: als_aktion(async (e) => {
		const b = pfleger(e);
		return pflege_zurueck(Number((await e.request.formData()).get('nr')), b);
	}),
	/** `antwort`: die Nummer in Pleje, `nein` oder `offen`, wenn jemand sein „Nein“ zurücknimmt. */
	pflege_zuordnen: als_aktion(async (e) => {
		const { d, antwort } = await pflege_formular(e);
		await pflege_zuordnen(d.id, antwort === 'nein' ? false : antwort === 'offen' ? null : nummer_in_pleje(antwort));
		return { ok: true };
	})
};
