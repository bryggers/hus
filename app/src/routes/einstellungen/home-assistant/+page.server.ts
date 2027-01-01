import { redirect, type RequestEvent } from '@sveltejs/kit';
import { NUR_LESEN } from '#lib/ha_freigaben';
import { SCHALTEN } from '$app/env/private';
import type { Actions, PageServerLoad } from './$types';
import { von_art } from '#lib/haus';
import { nach_versuch } from '#lib/leitungssatz';
import { GRUPPEN, ist_gruppe, type Gruppe } from '#lib/rollen';
import { gruppe_erlauben, wetter_waehlen } from '#lib/server/anpassen';
import { ist_schluessel_bereich, schluessel_anlegen, schluessel_liste, schluessel_widerrufen } from '#lib/server/api_schluessel';
import { bestaetigen } from '#lib/server/bestaetigen';
import { einstellung_setzen } from '#lib/server/einstellung';
import { offene_programme } from '#lib/server/ereignisse';
import { EingabeFehler, als_aktion } from '#lib/server/fehler';
import { erwachsen, kennung, text_feld } from '#lib/server/formular';
import { nachsehen, trennen, verbinden, zugang_herkunft, zugang_lesen } from '#lib/server/ha/zugang';
import { erneut_versuchen, haus, neu_einlesen, verbinden as haus_verbinden, verbindung_info, was_im_weg_ist, was_schiefging, wetter_zur_wahl } from '#lib/server/haus';
import { direkte_origin_lesen } from '#lib/server/ingress';
import { namen_mitgeben } from '#lib/server/protokoll';

/** Steht seit 2026-12-25 mit auf der Seite „Technik“. Die Aktionen sind hier geblieben, und wer die alte Adresse gespeichert hat, kommt an. */
export const load: PageServerLoad = ({ locals, url }) => redirect(303, locals.benutzer!.rolle === 'alles' ? `/einstellungen/technik${url.search}` : '/einstellungen');

export async function _daten({ locals, url }: Pick<RequestEvent, 'locals' | 'url'>) {
	const h = haus();
	const [z, herkunft, info, schluessel, namen] = await Promise.all([zugang_lesen(), zugang_herkunft(), verbindung_info(), schluessel_liste(), namen_mitgeben()]);
	// Steht die Leitung nicht und weiß Hus nicht, warum, sagt ein gewöhnlicher Aufruf, woran es liegt.
	const p = z && h.leitung === 'getrennt' && !h.woran && !was_im_weg_ist() ? await nachsehen(z) : null;
	const gibt_es: Record<Gruppe, boolean> = { oeffnen: von_art(h, 'tor', 'schloss').length > 0, heizung: von_art(h, 'klima').length > 0, schalter: von_art(h, 'schalter', 'sauger', 'ventil').length > 0, fernseher: von_art(h, 'tv').length > 0, musik: von_art(h, 'homepod').length > 0 };
	const gruppe_heisst = (g: Gruppe) => (g === 'heizung' && von_art(h, 'klima').some((x) => x.kann_kuehlen) ? 'Klima verstellen' : g === 'schalter' ? new Intl.ListFormat('de').format(['Kameras', 'Schalter', ...(von_art(h, 'sauger').length ? ['Saugroboter'] : []), ...(von_art(h, 'ventil').length ? ['Beregnung'] : [])]) : GRUPPEN[g].name);
	return {
		leitung: h.leitung,
		url: herkunft === 'app' ? null : (z?.url ?? null),
		herkunft,
		info,
		fehler: was_im_weg_ist() ?? (p?.stand === 'fehler' ? p.fehler : null),
		/** SCHALTEN=aus gilt für alles, dann helfen die Schalter hier nichts. */
		schaltet: SCHALTEN && !z?.nurLesen,
		nurLesen: z?.nurLesen === true,
		darf: (Object.keys(GRUPPEN) as Gruppe[]).filter((g) => gibt_es[g]).map((g) => ({ id: g, name: gruppe_heisst(g), an: !h.nur_zeigen.includes(g) })),
		namen,
		wetter: wetter_zur_wahl(),
		schluessel,
		/** Hört gerade ein Programm mit, etwa die Integration? */
		hoert_mit: offene_programme() > 0,
		/** Unter welcher Adresse Home Assistant Hus erreicht. */
		adresse: direkte_origin_lesen() ?? (locals.ingressPfad ? null : url.origin)
	};
}

export const actions: Actions = {
	verbinden: als_aktion(async (e) => {
		const von = erwachsen(e);
		const form = await e.request.formData();
		// Ein anderes Home Assistant wäre ein anderes Haus.
		await bestaetigen(e, form, 'home-assistant', { kuerzlich: true });
		const { erstmals } = await verbinden({ url: text_feld(form, 'url', 300), schluessel: text_feld(form, 'schluessel', 1000) }, von.id);
		await haus_verbinden();
		return { ok: true, erstmals };
	}),
	trennen: als_aktion(async (e) => {
		const von = erwachsen(e);
		await bestaetigen(e, await e.request.formData(), 'home-assistant', { kuerzlich: true });
		await trennen(von.id);
		await haus_verbinden();
		return { ok: true };
	}),
	/** „Erneut versuchen“, jetzt gleich. Mit einem Token, den Home Assistant abgelehnt hat, geschieht es nur noch so. */
	erneut: als_aktion(async (e) => {
		erwachsen(e);
		await erneut_versuchen();
		return { text: nach_versuch(haus()) };
	}),
	einlesen: als_aktion(async (e) => {
		erwachsen(e);
		await neu_einlesen().catch((f) => {
			throw new EingabeFehler(was_schiefging(f) ?? 'Home Assistant antwortet gerade nicht.', 502);
		});
		const h = haus();
		return { raeume: h.raeume.length, geraete: Object.keys(h.geraete).length };
	}),
	darf: als_aktion(async (e) => {
		erwachsen(e);
		const form = await e.request.formData();
		const g = form.get('gruppe');
		if (!ist_gruppe(g)) throw new EingabeFehler('Das kennt Hus nicht.');
		const an = form.get('an') === 'an';
		// Ausschalten geht gleich, einschalten gibt etwas frei. Bei Schloss und Tor zählt nur eine Bestätigung genau dafür.
		if (an) await bestaetigen(e, form, `darf:${g}`, { kuerzlich: g !== 'oeffnen' });
		await gruppe_erlauben(g, an);
		return { ok: true };
	}),
	namen: als_aktion(async (e) => {
		erwachsen(e);
		await einstellung_setzen('ha_namen', (await e.request.formData()).get('an') === 'an' ? 'an' : 'aus');
		return { ok: true };
	}),
	wetter: als_aktion(async (e) => {
		erwachsen(e);
		await wetter_waehlen(text_feld(await e.request.formData(), 'entity', 255));
		return { ok: true };
	}),
	/** Der Klartext kommt genau einmal zurück und steht danach nirgends mehr. */
	schluessel_neu: als_aktion(async (e) => {
		const von = erwachsen(e);
		const form = await e.request.formData();
		const bereich = form.get('bereich');
		if (bereich !== 'integration' && !ist_schluessel_bereich(bereich)) throw new EingabeFehler('Bitte wählen, was der Schlüssel darf.');
		const name = text_feld(form, 'name', 80) ?? '';
		if (!name) throw new EingabeFehler('Bitte einen Namen angeben.');
		await bestaetigen(e, form, 'schluessel');
		return { klartext: (await schluessel_anlegen({ name, von: von.id, ...(bereich === 'integration' ? { bereich: 'lesen', freigaben: NUR_LESEN } : { bereich }) })).klartext, name };
	}),
	schluessel_weg: als_aktion(async (e) => {
		erwachsen(e);
		if (!(await schluessel_widerrufen(kennung(await e.request.formData())))) throw new EingabeFehler('Diesen Schlüssel gibt es nicht mehr.', 404);
		return { ok: true };
	})
};
