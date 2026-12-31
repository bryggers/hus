/**
 * Was dasteht, wenn der Browser einen Passkey nicht hergibt (lib/passkey.ts). Seine eigenen Sätze sind englisch, und kann ein Gerät
 * gar keinen anlegen, bricht er genauso ab wie jemand, der es sich anders überlegt.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sitzung_anlegen } from '#lib/server/auth';
import { im_browser } from './browser';
import { leeren, person, rufen } from './hilfe';

const browser = im_browser();
let passkey: typeof import('#lib/passkey');
beforeAll(async () => void (passkey = await browser.laden('/src/lib/passkey.ts')));
beforeEach(() => {
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.stubGlobal('location', { hostname: 'hus.test' });
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

/** `selbst`: Hat das Gerät einen Finger, ein Gesicht oder einen Code, nach dem es fragen kann? */
function geraet(fehler: unknown, selbst = true) {
	vi.stubGlobal('PublicKeyCredential', class {
		static isUserVerifyingPlatformAuthenticatorAvailable = async () => selbst;
	});
	const scheitert = () => Promise.reject(fehler);
	vi.stubGlobal('navigator', { userAgent: '', credentials: { get: scheitert, create: scheitert } });
}
const sagt = (name: string, text = 'The operation failed.') => new DOMException(text, name);
/** Was danach dasteht. */
const satz = (p: Promise<unknown>) => p.then(() => 'geklappt', (e: Error) => e.message);
const bestaetigen = () => satz(passkey.bestaetigen({ challenge: 'AQ', rpId: 'hus.test' }));

describe('Vor Schloss und Tor', () => {
	it.each([
		sagt('UnknownError', 'An unknown error occurred while talking to the credential manager.'),
		sagt('OperationError', 'A request is already pending.'),
		sagt('NotReadableError', 'An unknown error occurred while talking to the credential manager.'),
		new TypeError('undefined is not an object'),
		'nur ein Text'
	])('scheitert der Browser, steht da auf Deutsch, dass nichts geschah: %s', async (fehler) => {
		geraet(fehler);
		expect(await bestaetigen()).toBe('Das ließ sich nicht bestätigen, es ist nichts geschehen. Bitte noch einmal.');
		// Wer nachsieht, findet in der Konsole, was der Browser dazu sagte.
		expect(console.warn).toHaveBeenCalledOnce();
	});
	it.each(['NotAllowedError', 'AbortError'])('abbrechen ist keine Meldung wert: %s', async (name) => {
		geraet(sagt(name));
		expect(await bestaetigen()).toBe('');
		expect(console.warn).not.toHaveBeenCalled();
	});
	it('kennt er hier keine Passkeys, etwa in der App von Home Assistant oder ohne https, sagt Hus, wo es geht', async () => {
		vi.stubGlobal('navigator', { userAgent: '' });
		expect(await bestaetigen()).toBe('Das geht nur über die eigene https-Adresse von Hus.');
		geraet(sagt('SecurityError'));
		expect(await bestaetigen()).toBe('Das geht nur über die eigene https-Adresse von Hus.');
	});
});

describe('Beim Einrichten', () => {
	const KEINER = 'Auf diesem Gerät selbst lässt sich kein Passkey einrichten, und auf einem Sicherheitsschlüssel erst der zweite. Nimm für den ersten ein Telefon mit Bildschirmsperre.';
	const einrichten = () => satz(passkey.einrichten('Rechner'));
	/** Der Server antwortet selbst: Ob es der erste ist, sagt nur, was er vom Browser verlangt. */
	async function der_erste() {
		await leeren();
		const cookies = { hus_sitzung: (await sitzung_anlegen((await person('Anna')).id)).id };
		vi.stubGlobal('fetch', async (weg: string, o: { body: string }) => {
			const r = await rufen('POST', weg, { cookies, body: JSON.parse(o.body) });
			return Response.json(r.daten, { status: r.status });
		});
	}
	const ein_weiterer = () => vi.stubGlobal('fetch', async () => Response.json({ anlegen: { challenge: 'AQ', rp: { id: 'hus.test', name: 'Hus' }, user: { id: 'AQ', name: 'anna', displayName: 'Anna' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }], authenticatorSelection: { userVerification: 'required' } } }));

	it.each(['NotAllowedError', 'NotSupportedError'])('hat das Gerät selbst nichts dafür, etwa ein Rechner mit Sicherheitsschlüssel oder ein Telefon ohne Sperre, steht da, womit es geht: %s', async (name) => {
		await der_erste();
		geraet(sagt(name), false);
		expect(await einrichten()).toBe(KEINER);
	});
	it('könnte es, hat jemand nur abgebrochen', async () => {
		await der_erste();
		geraet(sagt('NotAllowedError'));
		expect(await einrichten()).toBe('');
	});
	it('ein weiterer darf auf einem Sicherheitsschlüssel liegen: Dann fehlt nichts', async () => {
		ein_weiterer();
		geraet(sagt('NotAllowedError'), false);
		expect(await einrichten()).toBe('');
	});
	it('was er sonst sagt, ist auch hier englisch, außer das Gerät hat schon einen', async () => {
		ein_weiterer();
		geraet(sagt('UnknownError'));
		expect(await einrichten()).toBe('Das hat nicht geklappt. Bitte noch einmal.');
		geraet(sagt('InvalidStateError'));
		expect(await einrichten()).toBe('Dieses Gerät ist schon eingerichtet.');
	});
});
