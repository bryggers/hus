import { redirect, type RequestEvent } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { anmeldung_stand, anmeldung_zuruecksetzen, bei_anbieter, lokal_schalten, nur_mit_passwort, oidc_entfernen, oidc_sichern } from '#lib/server/anmeldung';
import { anmeldung_konfig } from '#lib/server/anmeldung_konfig';
import { bestaetigen } from '#lib/server/bestaetigen';
import { als_aktion } from '#lib/server/fehler';
import { erwachsen, liste_feld, text_feld } from '#lib/server/formular';
import { direkte_origin_lesen } from '#lib/server/ingress';

/** Steht seit 2026-12-25 mit auf der Seite „Technik“. Die Aktionen sind hier geblieben, und wer die alte Adresse gespeichert hat, kommt an. */
export const load: PageServerLoad = ({ locals, url }) => redirect(303, locals.benutzer!.rolle === 'alles' ? `/einstellungen/technik${url.search}` : '/einstellungen');

export async function _daten({ locals, url }: Pick<RequestEvent, 'locals' | 'url'>) {
	const ich = locals.benutzer!;
	const adresse = locals.ingressPfad ? direkte_origin_lesen() : url.origin;
	return {
		...(await anmeldung_stand()),
		im_ingress: !!locals.ingressPfad,
		verbunden: bei_anbieter(ich, anmeldung_konfig().oidc),
		mit_passwort: !!ich.passwortHash,
		nur_passwort: await nur_mit_passwort(),
		/** Trägt man beim Anbieter ein. `null`: nur über Home Assistant erreichbar, dann geht OpenID Connect nicht. */
		rueckruf: adresse && `${adresse}/anmelden/rueckruf`,
		eben_verbunden: url.searchParams.has('verbunden')
	};
}

export const actions: Actions = {
	oidc: als_aktion(async (e) => {
		const von = erwachsen(e);
		const form = await e.request.formData();
		await bestaetigen(e, form, 'anmeldung');
		return oidc_sichern(
			{
				issuer: text_feld(form, 'issuer', 300) ?? '',
				client_id: text_feld(form, 'client_id', 200) ?? '',
				// Fehlt das Feld, bleibt das bisherige; leer heißt: keins.
				client_secret: form.has('client_secret') ? (text_feld(form, 'client_secret', 500) ?? '') : null,
				name: text_feld(form, 'name', 40) ?? '',
				scopes: text_feld(form, 'scopes', 300) ?? '',
				anmeldung: form.get('anmeldung') === 'alle' ? 'alle' : 'eingeladen',
				gruppen: liste_feld(form, 'gruppen'),
				emails: liste_feld(form, 'emails'),
				gruppen_kind: liste_feld(form, 'gruppen_kind')
			},
			von
		);
	}),
	oidc_weg: als_aktion(async (e) => {
		const von = erwachsen(e);
		await bestaetigen(e, await e.request.formData(), 'anmeldung');
		await oidc_entfernen(von);
		return { ok: true };
	}),
	lokal: als_aktion(async (e) => {
		const von = erwachsen(e);
		const form = await e.request.formData();
		await bestaetigen(e, form, 'anmeldung');
		await lokal_schalten(form.get('an') === 'an', von);
		return { ok: true };
	}),
	zuruecksetzen: als_aktion(async (e) => {
		const von = erwachsen(e);
		await bestaetigen(e, await e.request.formData(), 'anmeldung');
		await anmeldung_zuruecksetzen(von);
		return { ok: true };
	})
};
