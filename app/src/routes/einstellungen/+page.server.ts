import type { Actions } from './$types';
import { verbinden_beginnen } from '#lib/server/anmeldung';
import { anmeldung_konfig } from '#lib/server/anmeldung_konfig';
import { SITZUNGS_COOKIE, cookie_optionen } from '#lib/server/auth';
import { bestaetigen } from '#lib/server/bestaetigen';
import { einladung_anlegen, einladung_widerrufen } from '#lib/server/einladung';
import { EingabeFehler, als_aktion } from '#lib/server/fehler';
import { maschine_waehlen, ruhe_setzen } from '#lib/server/fertig';
import { erwachsen, kennung } from '#lib/server/formular';
import { meldende_anlaesse, meldende_heizungen, meldende_maschinen, meldende_schalter, meldet_klingel, meldet_person } from '#lib/server/haus';
import { link_fuer_andere } from '#lib/server/ingress';
import { ist_rolle } from '#lib/rollen';
import { passkeys_zuruecksetzen } from '#lib/server/passkey';
import { ist_erwachsen as andere_erwachsen, passwort_link_anlegen, person_entfernen, person_zurueckholen, rolle_setzen } from '#lib/server/personen';
import { passwort_aendern, passwort_festlegen } from '#lib/server/profil';

const KEIN_LINK = 'In Home Assistant hat Hus keine Adresse, die sich weitergeben ließe. Dafür in den Optionen der App unter „origin“ eine eintragen.';

export const actions: Actions = {
	person_einladen: als_aktion(async (e) => {
		const von = erwachsen(e);
		if (!link_fuer_andere('/', e.url, e.locals.ingressPfad)) throw new EingabeFehler(KEIN_LINK);
		const form = await e.request.formData();
		const rolle = form.get('rolle') ?? 'alles';
		if (!ist_rolle(rolle)) throw new EingabeFehler('Diese Rolle gibt es nicht.');
		if (rolle === 'anzeige' && !anmeldung_konfig().lokal) throw new EingabeFehler('Für eine Anzeige muss die Anmeldung mit Passwort eingeschaltet sein.');
		await bestaetigen(e, form, `einladen:${rolle}`);
		const { token, bis } = await einladung_anlegen(von.id, rolle);
		return { adresse: link_fuer_andere(`/einladung/${token}`, e.url, e.locals.ingressPfad), bis: bis.toISOString() };
	}),
	einladung_weg: als_aktion(async (e) => {
		erwachsen(e);
		if (!(await einladung_widerrufen(kennung(await e.request.formData())))) throw new EingabeFehler('Diese Einladung gibt es nicht mehr.', 404);
		return { ok: true };
	}),
	person_entfernen: als_aktion(async (e) => {
		const von = erwachsen(e).id;
		const form = await e.request.formData();
		const id = kennung(form);
		// Sonst würfe jemand mit einem entsperrten iPhone alle anderen hinaus.
		if (await andere_erwachsen(id)) await bestaetigen(e, form, `entfernen:${id}`);
		return { name: (await person_entfernen(id, von)).anzeigename };
	}),
	person_zurueck: als_aktion(async (e) => {
		const von = erwachsen(e).id;
		const form = await e.request.formData();
		const id = kennung(form);
		await bestaetigen(e, form, `zurueck:${id}`);
		return { name: (await person_zurueckholen(id, von)).anzeigename };
	}),
	person_rolle: als_aktion(async (e) => {
		const von = erwachsen(e).id;
		const form = await e.request.formData();
		const id = kennung(form);
		const rolle = form.get('rolle');
		if (!ist_rolle(rolle)) throw new EingabeFehler('Diese Rolle gibt es nicht.');
		if (rolle === 'anzeige') throw new EingabeFehler('Lege für den Bildschirm ein eigenes Konto an.');
		if (rolle === 'alles' || (await andere_erwachsen(id))) await bestaetigen(e, form, `rolle:${id}`);
		await rolle_setzen(id, rolle, von);
		return { ok: true };
	}),
	/** Gerät verloren: Die Person richtet Face ID danach neu ein. */
	person_passkeys: als_aktion(async (e) => {
		const von = erwachsen(e);
		const form = await e.request.formData();
		const id = kennung(form);
		await bestaetigen(e, form, `passkeys:${id}`);
		return { anzahl: await passkeys_zuruecksetzen(id, von) };
	}),
	/** Link zum neuen Passwort für ein lokales Konto: einmal, 24 Stunden. */
	person_passwort: als_aktion(async (e) => {
		const von = erwachsen(e).id;
		const form = await e.request.formData();
		const id = kennung(form);
		if (!link_fuer_andere('/', e.url, e.locals.ingressPfad)) throw new EingabeFehler(KEIN_LINK);
		await bestaetigen(e, form, `passwort:${id}`);
		const { token, bis, anzeigename } = await passwort_link_anlegen(id, von);
		return { adresse: link_fuer_andere(`/passwort/${token}`, e.url, e.locals.ingressPfad), bis: bis.toISOString(), name: anzeigename };
	}),

	/** Jede Person für sich: was sich bei ihr meldet, und wann Ruhe ist. */
	melden: als_aktion(async (e) => {
		const form = await e.request.formData();
		const ich = e.locals.benutzer!;
		const erwachsene = ich.rolle === 'alles' ? [...[...meldende_anlaesse(), ...meldende_schalter(), ...meldende_heizungen()].map((a) => a.id), ...(meldet_klingel() ? ['klingel'] : []), ...(meldet_person() ? ['person', 'person_nachts'] : [])] : [];
		const id = [...meldende_maschinen().map((m) => m.id), ...erwachsene].find((x) => x === form.get('id'));
		if (!id) throw new EingabeFehler('Diese Mitteilung gibt es nicht mehr.', 404);
		await maschine_waehlen(ich, id, form.get('an') === 'an');
		return { ok: true };
	}),
	/** Die Klingel, wenn jemand da ist: sofort, erst wenn niemand aufmacht, oder nie. */
	klingel_da: als_aktion(async (e) => {
		const ich = erwachsen(e);
		const wann = (await e.request.formData()).get('wann');
		const klingel = meldet_klingel();
		if (!klingel || !(wann === 'sofort' || wann === 'nie' || (wann === 'warten' && klingel.warten))) throw new EingabeFehler('Das geht bei dieser Klingel nicht.');
		await maschine_waehlen(ich, 'klingel_da', wann !== 'nie');
		await maschine_waehlen(ich, 'klingel_sofort', wann !== 'warten');
		return { ok: true };
	}),
	nachtruhe: als_aktion(async (e) => {
		const form = await e.request.formData();
		const stunde = (name: string) => Number(form.get(name) || NaN);
		await ruhe_setzen(e.locals.benutzer!, form.get('an') === 'an' ? { von: stunde('von'), bis: stunde('bis') } : null);
		return { ok: true };
	}),

	passwort: als_aktion(async (e) => {
		const form = await e.request.formData();
		const beendet = await passwort_aendern(e.locals.benutzer!, String(form.get('alt') ?? ''), String(form.get('neu') ?? ''), e.cookies.get(SITZUNGS_COOKIE));
		return { beendet };
	}),
	passwort_neu: als_aktion(async (e) => {
		const form = await e.request.formData();
		await bestaetigen(e, form, 'passwort-neu');
		await passwort_festlegen(e.locals.benutzer!, String(form.get('benutzername') ?? ''), String(form.get('neu') ?? ''));
		return { ok: true };
	}),
	/** Danach schickt die Seite den Browser nach /anmelden/oidc?verbinden. */
	konto_verbinden: als_aktion(async (e) => {
		await bestaetigen(e, await e.request.formData(), 'verbinden');
		e.cookies.set('hus_verbinden', verbinden_beginnen(e.locals.benutzer!), cookie_optionen(e.url, 600));
		return { ok: true };
	})
};
