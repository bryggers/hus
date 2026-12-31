/** Ein nachgebautes iPhone für die Tests: legt Passkeys an und unterschreibt Aufgaben wie ein echtes (WebAuthn, ES256). */
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';

const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest();
const b64 = (b: Uint8Array | string) => Buffer.from(b).toString('base64url');

/** Gerade genug CBOR für einen Schlüssel und eine Bescheinigung. */
function cbor(w: unknown): Buffer {
	const kopf = (art: number, n: number) => (n < 24 ? Buffer.from([(art << 5) | n]) : n < 256 ? Buffer.from([(art << 5) | 24, n]) : Buffer.from([(art << 5) | 25, n >> 8, n & 255]));
	if (typeof w === 'number') return w >= 0 ? kopf(0, w) : kopf(1, -1 - w);
	if (typeof w === 'string') return Buffer.concat([kopf(3, Buffer.byteLength(w)), Buffer.from(w)]);
	if (w instanceof Uint8Array) return Buffer.concat([kopf(2, w.length), w]);
	const l = [...(w as Map<unknown, unknown>)];
	return Buffer.concat([kopf(5, l.length), ...l.flatMap(([k, v]) => [cbor(k), cbor(v)])]);
}

export function nachgebautes_geraet(herkunft: string) {
	const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
	const roh_id = randomBytes(20);
	const id = b64(roh_id);
	let zaehler = 0;
	const kopf = (ursprung: string, flaggen: number) => {
		const n = Buffer.alloc(4);
		n.writeUInt32BE(++zaehler);
		return Buffer.concat([sha(new URL(ursprung).hostname), Buffer.from([flaggen]), n]);
	};
	const klient = (type: string, challenge: string, origin: string) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));

	return {
		id,
		anlegen({ challenge }: { challenge: string }, o: { geprueft?: boolean } = {}): RegistrationResponseJSON {
			const { x, y } = publicKey.export({ format: 'jwk' });
			const cose = cbor(new Map<unknown, unknown>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(x!, 'base64url')], [-3, Buffer.from(y!, 'base64url')]]));
			const laenge = Buffer.from([0, roh_id.length]);
			// 0x45: anwesend, geprüft, Schlüssel dabei.
			const auth = Buffer.concat([kopf(herkunft, o.geprueft === false ? 0x41 : 0x45), Buffer.alloc(16), laenge, roh_id, cose]);
			return {
				id,
				rawId: id,
				type: 'public-key',
				clientExtensionResults: {},
				response: { clientDataJSON: b64(klient('webauthn.create', challenge, herkunft)), attestationObject: b64(cbor(new Map<unknown, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', auth]]))), transports: ['internal'] }
			};
		},
		zustimmen({ challenge }: { challenge: string }, o: { geprueft?: boolean; herkunft?: string } = {}): AuthenticationResponseJSON {
			const ursprung = o.herkunft ?? herkunft;
			const auth = kopf(ursprung, o.geprueft === false ? 0x01 : 0x05);
			const daten = klient('webauthn.get', challenge, ursprung);
			return {
				id,
				rawId: id,
				type: 'public-key',
				clientExtensionResults: {},
				response: { clientDataJSON: b64(daten), authenticatorData: b64(auth), signature: b64(sign('sha256', Buffer.concat([auth, sha(daten)]), privateKey)) }
			};
		}
	};
}
