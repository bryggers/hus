import type { RequestHandler } from './$types';
import { ERSTES_FACE_ID, bestaetigen } from '#lib/server/bestaetigen';
import { als_antwort, EingabeFehler } from '#lib/server/fehler';
import { einrichten_abschliessen, einrichten_beginnen, hat_passkey, passkey_entfernen } from '#lib/server/passkey';

type Anfrage = { was?: string; antwort?: never; beweis?: never; name?: string; id?: string; bestaetigung?: string };

/** Face ID einrichten und entfernen (Einstellungen › Konto). */
export const POST: RequestHandler = als_antwort(async (e) => {
	const { request, locals } = e;
	const b = locals.benutzer!;
	if (b.rolle !== 'alles') throw new EingabeFehler('Das dürfen nur die Erwachsenen.', 403);
	const herkunft = locals.herkunft!;
	const a = ((await request.json().catch(() => null)) ?? {}) as Anfrage;
	switch (a.was) {
		case 'beginnen':
			// Ab da geht die Tür damit auf: Vor dem ersten zeigt sich, wer davorsitzt. Jedem weiteren stimmt ein vorhandener zu.
			if (!(await hat_passkey(b.id, herkunft))) await bestaetigen(e, { get: (n) => (n === 'bestaetigung' ? (a.bestaetigung ?? null) : null) }, ERSTES_FACE_ID);
			return einrichten_beginnen(b, herkunft, a.beweis);
		case 'abschliessen':
			if (!a.antwort) break;
			await einrichten_abschliessen(b, herkunft, a.antwort, String(a.name ?? ''));
			return { ok: true };
		case 'entfernen':
			if (typeof a.id !== 'string') break;
			return passkey_entfernen(b, a.id, herkunft, a.beweis);
	}
	throw new EingabeFehler('Das versteht Hus nicht.');
});
