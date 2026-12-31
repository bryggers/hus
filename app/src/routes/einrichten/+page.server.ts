import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { anmeldung_konfig } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen, sitzungs_cookie_setzen } from '#lib/server/auth';
import { erstes_konto_merken } from '#lib/server/bestaetigen';
import { erstes_konto_anlegen, erstes_nur_in_ha, ist_leer, KontoFehler } from '#lib/server/konten';

/**
 * Erster Start: Solange niemand angelegt ist, legt diese Seite das erste
 * Konto an. Mit lokalen Konten über das Formular, sonst legt die erste
 * Anmeldung über OIDC es an (lib/server/konten.ts › oidc_zulassen).
 * Als App in Home Assistant entsteht es dort, beim ersten Öffnen in der
 * Seitenleiste. Danach leitet sie zur Anmeldung weiter.
 */
export const load: PageServerLoad = async ({ locals }) => {
	if (locals.benutzer || !(await ist_leer())) redirect(303, '/anmelden');
	const k = anmeldung_konfig();
	return { in_ha: erstes_nur_in_ha(), lokal: k.lokal, oidc: k.oidc ? { name: k.oidc.name } : null };
};

export const actions: Actions = {
	default: async ({ request, cookies, url, locals }) => {
		const d = await request.formData();
		const eingabe = {
			anzeigename: String(d.get('anzeigename') ?? ''),
			benutzername: String(d.get('benutzername') ?? ''),
			passwort: String(d.get('passwort') ?? '')
		};
		let person;
		try {
			person = await erstes_konto_anlegen(eingabe);
		} catch (f) {
			if (f instanceof KontoFehler) {
				return fail(400, {
					anzeigename: eingabe.anzeigename,
					benutzername: eingabe.benutzername,
					fehler: f.message,
					feld: f.feld ?? null
				});
			}
			throw f;
		}
		const { id } = await sitzung_anlegen(person.id);
		sitzungs_cookie_setzen(cookies, url, id);
		if (locals.herkunft && !locals.ingressPfad) erstes_konto_merken(id, locals.herkunft);
		console.log(`[einrichten] Erstes Konto ${person.benutzername} angelegt.`);
		redirect(303, '/');
	}
};
