import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { freigaben, rechte } from '#lib/ha_freigaben';
import { freigaben_speichern, schluessel_liste } from '#lib/server/api_schluessel';
import { bestaetigen } from '#lib/server/bestaetigen';
import { EingabeFehler, als_aktion } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';
import { serveradresse } from '#lib/server/ha_kopplung';
import { integration } from '#lib/server/ha_integration';

export const load: PageServerLoad = async ({ url, locals, setHeaders }) => {
	if (locals.benutzer?.rolle !== 'alles') error(403, 'Nur Erwachsene können Home Assistant verbinden.');
	setHeaders({ 'cache-control': 'private, no-store' });
	const code = url.searchParams.get('code');
	const id = url.searchParams.get('zugang');
	const s = id && (await schluessel_liste()).find((x) => x.id === id);
	if (id !== null && (!s || !s.freigaben)) error(404, 'Diesen Zugang gibt es nicht mehr.');
	const zugang = s && s.freigaben ? { id: s.id, name: s.name, anfang: s.anfang, freigaben: s.freigaben } : null;
	return { zugang, adresse: serveradresse(url), anfrage: !zugang && code ? integration.ansehen(code) : null, mitCode: code !== null };
};

export const actions: Actions = {
	default: als_aktion(async (e) => {
		const von = erwachsen(e);
		const form = await e.request.formData();
		const wahl = form.get('wahl');
		const id = String(form.get('id'));
		const zahl = String(form.get('zahl'));
		const f = freigaben(Object.fromEntries(rechte.map((k) => [k, form.get(k) === 'an'])));
		const zweck = `home-assistant:${id}:${rechte.map((k) => Number(f[k])).join('')}`;
		if (wahl === 'speichern') {
			const vorher = (await schluessel_liste()).find((s) => s.id === id)?.freigaben;
			if (!vorher) throw new EingabeFehler('Diesen Zugang gibt es nicht mehr.', 404);
			if (rechte.some((k) => f[k] && !vorher[k])) await bestaetigen(e, form, zweck);
			await freigaben_speichern(id, f, vorher, von.id);
			return { gespeichert: true };
		}
		if (wahl !== 'ja' && wahl !== 'nein') throw new EingabeFehler('Bitte wähle Erlauben oder Ablehnen.');
		if (wahl === 'ja') {
			if (!f.lesen && !f.verbinden) throw new EingabeFehler('Erlaube den Hauszustand oder die Rückverbindung.');
			await bestaetigen(e, form, zweck);
		}
		if (!integration.entscheiden(id, zahl, wahl === 'ja' ? von.id : null, f)) {
			throw new EingabeFehler('Diese Anfrage gilt nicht mehr. Beginne in Home Assistant noch einmal.');
		}
		return { erlaubt: wahl === 'ja' };
	})
};
