/**
 * Ein kleiner OpenID-Connect-Anbieter für die Tests, aus Vink: Discovery,
 * Schlüssel, Token (prüft Client, Code und PKCE, signiert mit RS256, wechselt
 * Refresh-Tokens), Userinfo und Widerruf.
 */
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

const b64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url');

/** Wo das Secret mitkam. */
export type Ausweis = 'formular' | 'kopfzeile';
type Optionen = {
	/** Leer: ein öffentlicher Client. */
	secret?: string;
	/** Unter welchem Issuer, mit oder ohne Schrägstrich am Ende. Anbieter sind da eigen. */
	pfad?: string;
	pkce?: string[];
	/** Kündigt an, dass er `auth_time` kennt. */
	zeit?: boolean;
	/** Antwortet erst danach auf die Frage, wer er ist. */
	erst?: Promise<void>;
	/** Nimmt das Secret nur auf diesem Weg, wie Authelia ab Werk. */
	nimmt?: Ausweis;
	/** Was er zu einer App sagt, die er nicht kennt: Status, Fehler und ob er sie bittet, sich auszuweisen. */
	absage?: { status?: number; error?: string; aufforderung?: boolean };
	/** Diese Scopes darf Hus dort, obwohl er mehr anbietet. */
	erlaubt?: string[];
	/** Diese App bekommt keine Refresh-Tokens. So sagt es Authelia. */
	ohne_refresh?: boolean;
};

export async function anbieter(person: Record<string, unknown>, o: Optionen = {}) {
	const secret = o.secret ?? 'geheim';
	const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
	const codes = new Map<string, string>();
	const refresh = new Set<string>();
	/** `angemeldet`: Wann sich die Person hier zuletzt wirklich angemeldet hat (`auth_time`), in Sekunden. Fehlt es, sagt der Anbieter nichts dazu. */
	const stand = {
		person,
		gesehen: [] as string[],
		angemeldet: undefined as number | undefined,
		/** Was nur in der Userinfo steht, nicht im ID-Token. `gestört`: Sie antwortet mit 500. */
		nur_userinfo: {} as Record<string, unknown> | 'gestört',
		/** Womit sich Hus am Token-Endpunkt auswies. */
		ausgewiesen: [] as Ausweis[],
		/** Lehnt jeden Code ab, als wäre er abgelaufen. */
		abgelaufen: false
	};
	const jetzt_s = () => Math.floor(Date.now() / 1000);
	let wurzel = '';
	const server = createServer((q, a) => {
		let text = '';
		q.on('data', (d) => (text += d));
		q.on('end', () => {
			const j = (daten: unknown, status = 200, kopf = {}) => a.writeHead(status, { 'content-type': 'application/json', ...kopf }).end(JSON.stringify(daten));
			const issuer = wurzel + (o.pfad ?? '');
			const pfad = q.url!.split('?')[0];
			stand.gesehen.push(`${pfad} ${text} ${q.headers.authorization ?? ''}`);
			if (pfad === `${(o.pfad ?? '').replace(/\/$/, '')}/.well-known/openid-configuration`) {
				return void (o.erst ?? Promise.resolve()).then(() => j({
					issuer,
					authorization_endpoint: `${wurzel}/auth`,
					token_endpoint: `${wurzel}/token`,
					userinfo_endpoint: `${wurzel}/userinfo`,
					revocation_endpoint: `${wurzel}/widerruf`,
					jwks_uri: `${wurzel}/jwks`,
					claims_supported: ['sub', 'name', ...(o.zeit === false ? [] : ['auth_time'])],
					scopes_supported: ['openid', 'profile', 'email', 'offline_access', 'groups'],
					response_types_supported: ['code'],
					code_challenge_methods_supported: o.pkce ?? ['S256'],
					id_token_signing_alg_values_supported: ['RS256']
				}));
			}
			if (pfad === '/jwks') return j({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] });
			if (pfad === '/userinfo') return stand.nur_userinfo === 'gestört' ? j({ error: 'server_error' }, 500) : j({ ...stand.person, ...stand.nur_userinfo });
			// Für den Browser: sagt sofort ja und schickt zurück.
			if (pfad === '/auth') {
				const w = new URL(q.url!, wurzel).searchParams;
				const code = randomUUID();
				codes.set(code, w.get('code_challenge') ?? '');
				if (w.get('prompt') === 'login' || stand.angemeldet === undefined) stand.angemeldet = jetzt_s();
				return a.writeHead(302, { location: `${w.get('redirect_uri')}?${new URLSearchParams({ code, state: w.get('state') ?? '' })}` }).end();
			}
			if (pfad !== '/token' && pfad !== '/widerruf') return j({}, 404);
			const f = new URLSearchParams(text);
			const wie: Ausweis = q.headers.authorization?.startsWith('Basic ') ? 'kopfzeile' : 'formular';
			stand.ausgewiesen.push(wie);
			const [id, geheim] = wie === 'kopfzeile' ? Buffer.from(q.headers.authorization!.slice(6), 'base64').toString().split(':').map(decodeURIComponent) : [f.get('client_id'), f.get('client_secret')];
			if (id !== 'hus' || (secret && geheim !== secret) || (o.nimmt && wie !== o.nimmt)) {
				const { status = 401, error = 'invalid_client', aufforderung = false } = o.absage ?? {};
				return j({ error, error_description: 'Client authentication failed.' }, status, aufforderung ? { 'www-authenticate': 'Basic realm="x"' } : {});
			}
			if (pfad === '/widerruf') return (refresh.delete(f.get('token') ?? ''), j({}));
			const probe = codes.get(f.get('code') ?? '');
			codes.delete(f.get('code') ?? '');
			// Erneuern: Jedes Token gilt einmal, das nächste liegt bei.
			const erneuern = f.get('grant_type') === 'refresh_token';
			if (erneuern && o.ohne_refresh) return j({ error: 'unauthorized_client' }, 400);
			if (stand.abgelaufen) return j({ error: 'invalid_grant' }, 400);
			if (erneuern ? !refresh.delete(f.get('refresh_token') ?? '') : createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url') !== probe) return j({ error: 'invalid_grant' }, 400);
			const jetzt = jetzt_s();
			const teil = `${b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' })}.${b64({ iss: issuer, aud: 'hus', iat: jetzt, exp: jetzt + 300, ...(stand.angemeldet ? { auth_time: stand.angemeldet } : {}), ...stand.person })}`;
			const neu = randomUUID();
			refresh.add(neu);
			return j({ token_type: 'Bearer', access_token: 'zugriff', expires_in: 300, refresh_token: neu, id_token: `${teil}.${sign('RSA-SHA256', Buffer.from(teil), privateKey).toString('base64url')}` });
		});
	});
	await new Promise<void>((f) => server.listen(0, '127.0.0.1', f));
	wurzel = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	return {
		issuer: wurzel + (o.pfad ?? ''),
		wurzel,
		stand,
		refresh,
		/** Die Person sagt beim Anbieter ja: Code zu dieser Anfrage, als Weg für den Rückruf. Fragt Hus nach etwas, das es dort nicht darf, kommt stattdessen die Absage. */
		zustimmen(ziel: string) {
			const q = new URL(ziel).searchParams;
			if (o.erlaubt && !q.get('scope')!.split(' ').every((s) => o.erlaubt!.includes(s))) return `/anmelden/rueckruf?${new URLSearchParams({ error: 'invalid_scope', error_description: 'The requested scope is invalid.', state: q.get('state') ?? '' })}`;
			const code = randomUUID();
			codes.set(code, q.get('code_challenge') ?? '');
			return `/anmelden/rueckruf?${new URLSearchParams({ code, state: q.get('state') ?? '' })}`;
		},
		zu: () => new Promise((f) => server.close(f))
	};
}
