/**
 * Das Modul für Face ID (lib/passkey.ts) kommt erst nach dem Start, damit Hus schnell dasteht. Der Rahmen holt es, sobald
 * Ruhe ist (routes/+layout.svelte): Wer dann das Tor öffnet, wartet nicht noch darauf.
 */

/** Kann dieser Browser das? Ohne https gibt es das hier nicht. */
export const kann_face_id = () => typeof globalThis.PublicKeyCredential === 'function';

/** Kommt es nicht, ist das Netz weg. Oder Hus ist inzwischen neuer als diese Seite und hat es unter diesem Namen nicht mehr. */
export const passkey_holen = () =>
	import('./passkey').catch(() => {
		throw new Error('Die Nachfrage ließ sich nicht laden, es ist nichts geschehen. Bitte Hus neu laden.');
	});
