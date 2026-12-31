/** Face ID auf diesem Gerät einrichten, aus der Übersicht und unter „Konto“. Gibt zurück, was schiefging. Abgebrochen ist keine Meldung wert. */
import { neu_laden } from './netz';
import { passkey_holen } from './passkey_holen';

export async function face_id_einrichten(): Promise<string | null> {
	try {
		const m = await passkey_holen();
		await m.einrichten(m.geraetename());
		await neu_laden();
		return null;
	} catch (e) {
		return (e as Error).message || null;
	}
}
