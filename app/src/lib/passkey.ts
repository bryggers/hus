/**
 * Face ID im Browser. Eigenes Modul, das erst beim ersten Öffnen eines
 * Schlosses geladen wird. Gegenstück: lib/server/passkey.ts.
 */
import {
	platformAuthenticatorIsAvailable,
	startAuthentication,
	startRegistration,
	WebAuthnError,
	type AuthenticationResponseJSON,
	type PublicKeyCredentialCreationOptionsJSON,
	type PublicKeyCredentialRequestOptionsJSON
} from '@simplewebauthn/browser';
import { nachfragen, type Ergebnis } from './aktion';
import { AnfrageFehler, anfragen } from './live.svelte';
import { kann_face_id } from './passkey_holen';

export { geraetename } from './geraet';

/** Was schiefging, in einem Satz, sonst `sonst`. Abbrechen ist keine Meldung wert. */
function uebersetzen(e: unknown, sonst: string): Error {
	const name = e instanceof Error ? e.name : '';
	if (name === 'NotAllowedError' || name === 'AbortError') return new Error('');
	if (e instanceof WebAuthnError && e.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') return new Error('Dieses Gerät ist schon eingerichtet.');
	if (name === 'SecurityError' || !kann_face_id()) return new Error('Das geht nur über die eigene https-Adresse von Hus.');
	// Alles andere sagt der Browser auf Englisch, und vor der Tür hilft es niemandem.
	console.warn('[passkey]', e);
	return new Error(sonst);
}

export async function bestaetigen(optionsJSON: PublicKeyCredentialRequestOptionsJSON): Promise<AuthenticationResponseJSON> {
	try {
		return await startAuthentication({ optionsJSON });
	} catch (e) {
		throw uebersetzen(e, 'Das ließ sich nicht bestätigen, es ist nichts geschehen. Bitte noch einmal.');
	}
}

type Beginn = { zustimmen?: PublicKeyCredentialRequestOptionsJSON; anlegen?: PublicKeyCredentialCreationOptionsJSON };

const versuchen = async (dazu: Record<string, string>): Promise<Ergebnis<Beginn>> => {
	try {
		return { ok: true, daten: await anfragen<Beginn>('/passkey', { was: 'beginnen', ...dazu }) };
	} catch (e) {
		return { ok: false, fehler: (e as Error).message, frage: e instanceof AnfrageFehler ? e.frage : undefined };
	}
};

/** Einen Passkey anlegen. Vor dem ersten fragt Hus, ob du es bist; gibt es schon einen, muss er zuerst zustimmen. */
export async function einrichten(name: string) {
	const r = await nachfragen(versuchen);
	if (!r.ok) throw new Error(r.fehler);
	let b = r.daten;
	if (b.zustimmen) b = await anfragen<Beginn>('/passkey', { was: 'beginnen', beweis: await bestaetigen(b.zustimmen) });
	let antwort;
	try {
		antwort = await startRegistration({ optionsJSON: b.anlegen! });
	} catch (e) {
		// Der erste entsteht auf dem Gerät selbst (lib/server/passkey.ts). Kann es das nicht, bricht der Browser ab wie jemand, der es sich anders überlegt.
		const nur_hier = b.anlegen!.authenticatorSelection?.authenticatorAttachment === 'platform';
		if (nur_hier && kann_face_id() && !(await platformAuthenticatorIsAvailable())) throw new Error('Auf diesem Gerät selbst lässt sich kein Passkey einrichten, und auf einem Sicherheitsschlüssel erst der zweite. Nimm für den ersten ein Telefon mit Bildschirmsperre.');
		throw uebersetzen(e, 'Das hat nicht geklappt. Bitte noch einmal.');
	}
	await anfragen('/passkey', { was: 'abschliessen', antwort, name });
}

export async function entfernen(id: string) {
	const b = await anfragen<Beginn>('/passkey', { was: 'entfernen', id });
	if (b.zustimmen) await anfragen('/passkey', { was: 'entfernen', id, beweis: await bestaetigen(b.zustimmen) });
}
