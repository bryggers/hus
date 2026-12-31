/**
 * Was bei der Anmeldung über OIDC schiefgehen kann, als Grund mit einer
 * Anleitung. Die Fehlerseite (/anmelden/fehler?grund=…) zeigt Titel und
 * Text, das Log bekommt die Einzelheiten.
 */
import { fuers_log } from './log';
import { woran } from './woran';

/** Alle Gründe. Einen, der hier fehlt, gibt es auch für die Fehlerseite nicht. */
export const FEHLERGRUENDE = [
	'issuer',
	'zertifikat',
	'redirect',
	'client',
	'scope',
	'uhr',
	'verboten',
	'abgelehnt',
	'abgelaufen',
	'einladung',
	'entfernt',
	'vergeben',
	'andere',
	'durchgewinkt',
	'ohne_zeit',
	'erwachsene_zuerst',
	'zuerst_in_ha',
	'gruppen',
	'unbekannt'
] as const;
export type FehlerGrund = (typeof FEHLERGRUENDE)[number];

export class AnmeldeFehler extends Error {
	constructor(
		readonly grund: FehlerGrund,
		message: string,
		options?: { cause?: unknown }
	) {
		super(message, options);
		this.name = 'AnmeldeFehler';
	}
}

/** Was die Fehlerseite braucht, um konkret zu werden. */
export type FehlerUmfeld = {
	issuer: string | null;
	name: string;
	rueckruf: string;
};

export function fehler_text(grund: FehlerGrund, u: FehlerUmfeld): { titel: string; text: string; hilfe?: string } {
	switch (grund) {
		case 'issuer':
			return {
				titel: `${u.name} ist nicht erreichbar`,
				text: `Hus erreicht den Anbieter unter ${u.issuer ?? '(keine Adresse)'} nicht.`,
				hilfe: 'Unter dieser Adresse plus /.well-known/openid-configuration muss der Server von Hus eine Antwort bekommen (DNS, Netz, Zertifikat).'
			};
		case 'zertifikat':
			return {
				titel: 'Zertifikat nicht anerkannt',
				text: `Hus kennt die Stelle nicht, die das Zertifikat von ${u.issuer ?? u.name} ausgestellt hat.`,
				hilfe: 'Eine eigene Zertifizierungsstelle braucht Hus als Datei, siehe NODE_EXTRA_CA_CERTS in der Anleitung.'
			};
		case 'redirect':
			return {
				titel: 'Rücksprungadresse abgelehnt',
				text: `${u.name} kennt die Rücksprungadresse von Hus nicht.`,
				hilfe: `Beim Anbieter als Redirect-URI eintragen: ${u.rueckruf}`
			};
		case 'client':
			return {
				titel: `${u.name} kennt Hus nicht`,
				text: 'Der Anbieter hat die Zugangsdaten von Hus abgelehnt (invalid_client).',
				hilfe: 'Client-ID und Client-Secret mit dem Client beim Anbieter vergleichen. Ein öffentlicher Client braucht kein Secret, ein vertraulicher eins.'
			};
		case 'scope':
			return {
				titel: `${u.name} lehnt die Anfrage ab`,
				text: 'Hus darf dort nicht nach allem fragen, was es braucht (invalid_scope).',
				hilfe: 'Dem Client beim Anbieter die Scopes openid, profile und email erlauben, und groups, wenn Hus nach Gruppen entscheidet. Oder in Hus unter Einstellungen › Technik andere Scopes eintragen.'
			};
		case 'uhr':
			return {
				titel: 'Die Uhr geht falsch',
				text: 'Die Zeitangaben im Anmeldetoken passen nicht zur Uhr des Servers.',
				hilfe: 'Die Uhrzeit auf dem Server von Hus und beim Anbieter prüfen (NTP).'
			};
		case 'verboten':
			// Diese Seite öffnet jeder. Wer hineindarf, steht deshalb nicht hier.
			return {
				titel: 'Kein Zugang',
				text: 'Für dieses Konto gibt es in Hus noch keinen Zugang.',
				hilfe: 'Wer schon in Hus ist, kann dich unter Einstellungen › Personen einladen oder unter Einstellungen › Technik ändern, wer ohne Einladung hereinkommt.'
			};
		case 'abgelehnt':
			return {
				titel: 'Anmeldung abgebrochen',
				text: `${u.name} hat die Anmeldung nicht bestätigt.`
			};
		case 'abgelaufen':
			return {
				titel: 'Anmeldung abgelaufen',
				text: 'Der Anmeldeversuch ist älter als zehn Minuten oder wurde in einem anderen Fenster begonnen.'
			};
		case 'einladung':
			return {
				titel: 'Einladung gilt nicht mehr',
				text: 'Die Einladung ist abgelaufen, schon benutzt oder zurückgezogen.',
				hilfe: 'Um eine neue Einladung bitten.'
			};
		case 'entfernt':
			return {
				titel: 'Nicht mehr im Haushalt',
				text: 'Dieses Konto wurde aus Hus entfernt.',
				hilfe: 'Wer noch dabei ist, kann dich unter Einstellungen › Personen zurückholen oder dir eine Einladung schicken.'
			};
		case 'vergeben':
			return {
				titel: 'Schon vergeben',
				text: `Dieses Konto bei ${u.name} gehört in Hus schon einer anderen Person.`,
				hilfe: 'Vielleicht hast du dich darüber schon einmal angemeldet und so ein zweites Konto angelegt. Entferne es unter Einstellungen › Personen und verbinde dann noch einmal.'
			};
		case 'andere':
			return {
				titel: 'Ein anderes Konto',
				text: `Bei ${u.name} hat sich jemand anderes angemeldet als hier in Hus.`,
				hilfe: 'Versuch es noch einmal mit dem Konto, mit dem du in Hus bist.'
			};
		case 'durchgewinkt':
			return {
				titel: 'Nicht neu angemeldet',
				text: `${u.name} hat nicht noch einmal gefragt, wer du bist.`,
				hilfe: `Melde dich bei ${u.name} ab und versuch es dann noch einmal.`
			};
		case 'ohne_zeit':
			return {
				titel: 'Nicht bestätigt',
				text: `${u.name} sagt Hus nicht, wann du dich angemeldet hast. Damit bleibt offen, ob du es gerade bist.`,
				hilfe: 'Der Anbieter müsste es im ID-Token mitschicken (auth_time). Kann er das nicht, hilft, wer an den Server darf: in der Anleitung unter „Ausgesperrt?“.'
			};
		case 'erwachsene_zuerst':
			return {
				titel: 'Noch zu früh',
				text: 'Das erste Konto in Hus gehört jemand Erwachsenem.',
				hilfe: 'Danach kommst du mit derselben Anmeldung herein.'
			};
		case 'zuerst_in_ha':
			return {
				titel: 'Erst in Home Assistant öffnen',
				text: 'Hus läuft als App in Home Assistant. Wer es dort zuerst öffnet, bekommt das erste Konto.',
				hilfe: 'Danach geht es auch von hier.'
			};
		case 'gruppen':
			return {
				titel: 'Gleich noch einmal',
				text: `${u.name} hat gerade nicht gesagt, zu welchen Gruppen du gehörst. Ohne das weiß Hus nicht, was du darfst.`,
				hilfe: 'Versuch es in ein paar Minuten noch einmal. Bleibt es dabei, hilft, wer den Server betreut.'
			};
		default:
			return {
				titel: 'Anmeldung gescheitert',
				text: `${u.name} hat die Anmeldung nicht abgeschlossen.`,
				hilfe: 'Bleibt es dabei, hilft, wer den Server betreut.'
			};
	}
}

const text_von = (x: unknown) => {
	const o = x as { error?: unknown; error_description?: unknown; message?: unknown } | null;
	return [o?.error, o?.error_description, o?.message].filter((t) => typeof t === 'string').join(' ');
};

/**
 * Ordnet einen Fehler von openid-client einem Grund zu. Die Bibliothek
 * wirft `ResponseBodyError` (mit `error`) für Antworten des Anbieters und
 * `OperationProcessingError` (mit `code`) für eigene Prüfungen.
 */
export function grund_von(ursache: unknown): FehlerGrund {
	if (ursache instanceof AnmeldeFehler) return ursache.grund;
	const o = ursache as { error?: unknown; code?: unknown; cause?: unknown } | null;
	const fehler = typeof o?.error === 'string' ? o.error : '';
	const alles = `${text_von(ursache)} ${text_von(o?.cause)}`.toLowerCase();
	if (fehler === 'invalid_client' || fehler === 'unauthorized_client' || o?.code === 'OAUTH_WWW_AUTHENTICATE_CHALLENGE') return 'client';
	if (fehler === 'invalid_scope') return 'scope';
	if (/redirect[_ ]?ur[il]/.test(alles)) return 'redirect';
	if (o?.code === 'OAUTH_JWT_TIMESTAMP_CHECK_FAILED') return 'uhr';
	if (fehler === 'access_denied' || fehler === 'login_required' || fehler === 'consent_required') return 'abgelehnt';
	if (o?.code === 'OAUTH_JSON_ATTRIBUTE_COMPARISON_FAILED' || o?.code === 'OAUTH_INVALID_RESPONSE') {
		return /state/.test(alles) ? 'abgelaufen' : 'unbekannt';
	}
	return 'unbekannt';
}

/**
 * Für das Log: Was openid-client wirft, ausgepackt. Die Bibliothek hängt
 * die Antwort des Anbieters als `cause` an, und ein `Response` landet
 * sonst als nichtssagendes "[object Response]" im Log.
 */
export async function fehler_ins_log(wo: string, ursache: unknown) {
	// Die erste Zeile sagt schon alles: Wer das Log nach „[anmeldung]“ durchsucht, sieht nur sie.
	console.error(`[anmeldung] ${wo}: ${woran(ursache)}\n`, ursache instanceof Error && 'params' in ursache ? fuers_log(ursache) : ursache);
	const inneres = (ursache as { cause?: unknown })?.cause;
	for (const kandidat of [ursache, inneres]) {
		if (kandidat instanceof Response) {
			const text = await kandidat.text().catch(() => '(nicht lesbar)');
			console.error(
				`[anmeldung] Antwort des Anbieters: HTTP ${kandidat.status} ${kandidat.statusText} – ${text.slice(0, 600)}`
			);
		}
	}
}
