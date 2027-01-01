import { defineEnvVars } from '@sveltejs/kit/env';

/**
 * Alle Umgebungsvariablen von Hus an einer Stelle, mit Prüfung beim
 * Start (Muster aus Styr). Fährt der Server hoch, ohne dass etwas fehlt,
 * stimmt die Konfiguration. Pflicht ist nur DATABASE_URL.
 *
 * Was von mehreren Variablen zusammen abhängt (OIDC halb eingerichtet, gar
 * keine Anmeldung möglich), prüft `anmeldung_konfig()` in
 * lib/server/anmeldung_konfig.ts beim Start.
 */

/** Pflichtwert: muss gesetzt und nicht leer sein. */
const pflicht = (name: string) => (wert: string | undefined) => {
	if (!wert) throw new Error(`${name} fehlt. Siehe app/.env.example`);
	return wert;
};

/** Darf fehlen – dann ist die zugehörige Funktion schlicht aus. */
const freiwillig = (wert: string | undefined) => wert?.trim() || undefined;

/** Adresse ohne Schrägstrich am Ende. */
const adresse = (wert: string | undefined) => freiwillig(wert)?.replace(/\/+$/, '') || undefined;

/** Ein Schlüssel, der in eine Kopfzeile geht. Ein Zeilenumbruch darin fiele sonst erst beim Verbinden auf, mit dem Schlüssel in der Meldung. */
const kopfwert = (name: string) => (wert: string | undefined) => {
	const w = freiwillig(wert);
	if (w && !/^[\x21-\x7e]+$/.test(w)) throw new Error(`${name} enthält ein Leerzeichen, einen Umbruch oder ein Sonderzeichen. Bitte neu kopieren.`);
	return w;
};

/**
 * Eine Adresse, in der auch ein Name und ein Passwort stehen dürfen. Deshalb nennt der Fehler sie nicht. Mit einem / im Passwort endet der Server
 * schon dort. Dann ist sie ungültig oder führt zu einem anderen, und dessen Name im Log wäre ein Stück vom Passwort.
 */
const mit_passwort = (name: string) => (wert: string | undefined) => {
	const w = freiwillig(wert);
	if (w && !/^https?:\/\//i.test(w)) throw new Error(`${name} ist keine http(s)-Adresse. Sie fängt mit http:// oder https:// an.`);
	if (w && (!URL.canParse(w) || /^\w+:\/\/[^/\\?#]*[/\\?#].*@/.test(w)))
		throw new Error(`${name} lässt sich nicht lesen. Hat das Passwort Sonderzeichen, gehören sie kodiert: % als %25, / als %2F, # als %23, ? als %3F, @ als %40.`);
	return w;
};

/** Kommaliste, leer = keine Einträge. */
const liste = (wert: string | undefined) =>
	(wert ?? '')
		.split(',')
		.map((t) => t.trim())
		.filter(Boolean);

/** Einer aus einer festen Auswahl, sonst Fehler mit den erlaubten Werten. */
const auswahl =
	<T extends string>(name: string, werte: readonly T[], standard?: T) =>
	(wert: string | undefined): T | undefined => {
		const w = wert?.trim().toLowerCase();
		if (!w) return standard;
		if (!(werte as readonly string[]).includes(w)) {
			throw new Error(`${name} kennt nur ${werte.map((x) => `"${x}"`).join(' oder ')}, nicht "${wert}".`);
		}
		return w as T;
	};

export const variables = defineEnvVars({
	DATABASE_URL: {
		description: 'Postgres-Verbindung, z. B. postgres://hus:passwort@db:5432/hus',
		schema: pflicht('DATABASE_URL')
	},
	DB_VERBINDUNGEN: {
		description: 'Höchstzahl gleichzeitiger Datenbankverbindungen. Standard 10; mit PGlite in der Entwicklung 1.',
		schema: (wert) => Number(wert) || 10
	},
	SCHEIN_BENUTZER: {
		description: 'Nur in `npm run dev`: ohne Anmeldung als dieser Benutzername angemeldet. Im gebauten Server ohne Wirkung.',
		schema: freiwillig
	},
	HAUSHALT_NAME: {
		description: 'Name des Haushalts, etwa für die Anzeige in Home Assistant. Leer = keiner.',
		schema: freiwillig
	},
	TZ: {
		description: 'Zeitzone für Uhrzeiten, Tage und die Nachtruhe, z. B. Europe/Zurich. Leer = die aus Home Assistant, ohne Verbindung Europe/Berlin.',
		schema: (wert) => {
			const zone = freiwillig(wert);
			try {
				if (zone) new Intl.DateTimeFormat('de-DE', { timeZone: zone });
			} catch {
				throw new Error(`TZ kennt die Zeitzone "${zone}" nicht. Beispiel: Europe/Berlin.`);
			}
			return zone;
		}
	},

	/* --- Anmeldung über OpenID Connect (freiwillig) ------------------- */
	/* Nur Startwerte: Was unter Einstellungen › Technik steht, geht vor. */
	OIDC_ISSUER: {
		description:
			'Adresse des OpenID-Connect-Anbieters (Issuer), z. B. https://sso.example.net/realms/haushalt. Leer = keine Anmeldung über OIDC. Braucht OIDC_CLIENT_ID.',
		schema: (wert) => {
			const w = freiwillig(wert);
			if (!w) return undefined;
			try {
				const url = new URL(w);
				if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error();
			} catch {
				throw new Error(`OIDC_ISSUER ist keine http(s)-Adresse: "${w}".`);
			}
			return w;
		}
	},
	OIDC_CLIENT_ID: { description: 'Client-ID von Hus beim Anbieter. Braucht OIDC_ISSUER.', schema: freiwillig },
	OIDC_CLIENT_SECRET: {
		description: 'Client-Secret. Leer = öffentlicher Client: Hus meldet sich dann nur mit PKCE an.',
		schema: freiwillig
	},
	OIDC_NAME: { description: 'Beschriftung des Knopfs „Mit … anmelden“. Standard: SSO.', schema: (wert) => wert?.trim() || 'SSO' },
	OIDC_SCOPES: {
		description: 'Scopes, durch Leerzeichen getrennt. Leer = "openid profile email", dazu offline_access und, sobald es auf Gruppen ankommt, groups, wenn der Anbieter es anbietet.',
		schema: (wert) => {
			const teile = (wert ?? '').split(/[\s,]+/).filter(Boolean);
			if (teile.length === 0) return undefined;
			if (!teile.includes('openid')) throw new Error('OIDC_SCOPES muss "openid" enthalten.');
			return teile;
		}
	},
	OIDC_ANMELDUNG: {
		description:
			'Wer sich über OIDC ein neues Konto anlegen darf. "eingeladen" (Standard): nur mit Einladung oder wer zu OIDC_GRUPPEN oder OIDC_EMAILS passt. "alle": jede Person, die der Anbieter durchlässt. Die erste Anmeldung in einem leeren Hus legt das erste Konto an, außer sie gehört einem Kind oder einem Bildschirm an der Wand.',
		schema: auswahl('OIDC_ANMELDUNG', ['eingeladen', 'alle'] as const, 'eingeladen')
	},
	OIDC_GRUPPEN: { description: 'Kommaliste von Gruppen aus dem Anspruch `groups`, die ein Konto anlegen dürfen.', schema: liste },
	OIDC_EMAILS: {
		description: 'Kommaliste von E-Mail-Adressen oder Domains ("@example.net"), die ein Konto anlegen dürfen.',
		schema: (wert) => liste(wert).map((e) => e.toLowerCase())
	},
	OIDC_GRUPPEN_KIND: {
		description: 'Kommaliste von Gruppen aus dem Anspruch `groups`. Wer dazugehört, bekommt beim ersten Anmelden die Rolle „Kind“: Licht, Rollläden und Szenen.',
		schema: liste
	},
	OIDC_GRUPPEN_ANZEIGE: {
		description:
			'Kommaliste von Gruppen aus dem Anspruch `groups`. Wer dazugehört, ist keine Person, sondern ein Bildschirm an der Wand: Er bekommt beim ersten Anmelden die Rolle „Anzeige“, sieht nur /wand und kann nur ausdrücklich freigegebene Lampen und Rollläden bedienen. Gilt auch, wenn der Anbieter in den Einstellungen steht.',
		schema: liste
	},
	OIDC_GRUPPEN_PFLEGE: {
		description:
			'Kommaliste von Gruppen aus dem Anspruch `groups`. Nur wer dazugehört, sieht auf der Seite eines Geräts, was Pleje dazu weiß, und kann es abhaken. Leer = alle Erwachsenen. Hus sieht bei jeder Anmeldung nach und danach einmal am Tag. Gilt auch, wenn der Anbieter in den Einstellungen steht.',
		schema: liste
	},
	OIDC_GRUPPEN_GAST: {
		description:
			'Kommaliste von Gruppen aus dem Anspruch `groups`. Wer dazugehört, ist zu Besuch: Er fängt als „Kind“ an und kommt nur herein, solange ein Schalter mit dem Zweck „gaeste“ an ist. Sonst sieht er nur, dass Hus gerade zu ist. Gilt auch, wenn der Anbieter in den Einstellungen steht.',
		schema: liste
	},
	OIDC_ANZEIGE_FLOW: {
		description:
			'Adresse beim Anbieter, die einen Bildschirm ohne Tastatur zuerst anmeldet, z. B. https://sso.example.net/if/flow/bildschirm/ bei Authentik. Hus schickt nur Anmeldungen für /wand darüber und hängt als `next` an, wohin es danach geht. Leer = wie alle anderen.',
		schema: (wert) => {
			const w = freiwillig(wert);
			if (w && !/^https?:\/\//.test(w)) throw new Error(`OIDC_ANZEIGE_FLOW ist keine http(s)-Adresse: "${w}".`);
			return w;
		}
	},
	LOKALE_KONTEN: {
		description:
			'"an" oder "aus": Anmeldung mit Benutzername und Passwort. Standard: an, wenn OIDC nicht eingerichtet ist, sonst aus. Ein ausdrückliches "an" gilt auch, wenn sie in den Einstellungen ausgeschaltet ist: So kommt wieder hinein, wer sich ausgesperrt hat.',
		schema: (wert) => {
			const w = auswahl('LOKALE_KONTEN', ['an', 'aus'] as const)(wert);
			return w === undefined ? undefined : w === 'an';
		}
	},

	/* --- Home Assistant ------------------------------------------------ */
	HA_URL: {
		description: 'Adresse von Home Assistant, z. B. http://192.168.1.10:8123. Nur Startwert: Was in den Einstellungen steht, geht vor.',
		schema: adresse
	},
	HA_SOCKET: { description: 'Unix-Socket des Supervisors für die App in Home Assistant. Setzt die App selbst.', schema: freiwillig },
	HA_TOKEN: { description: 'Langlebiges Zugriffstoken für Home Assistant, am besten von einem eigenen Benutzer ohne Adminrechte. Nur Startwert, wie HA_URL.', schema: kopfwert('HA_TOKEN') },
	HA_INGRESS: {
		description: '"an" oder "aus": Hus läuft als App in Home Assistant und wird über dessen Seitenleiste geöffnet. Wertet `X-Ingress-Path` und `X-Remote-User-*` nur von HA_INGRESS_VERTRAUT aus. Standard: aus.',
		schema: auswahl('HA_INGRESS', ['an', 'aus'] as const, 'aus')
	},
	HA_INGRESS_VERTRAUT: {
		description: 'Kommaliste vertrauenswürdiger Adressen für Ingress. Standard: 172.30.32.2 (Supervisor).',
		schema: (wert) => {
			const l = liste(wert);
			return l.length ? l : ['172.30.32.2'];
		}
	},
	HA_INGRESS_ANMELDUNG: {
		description: 'Wer über Ingress ohne bestehendes Konto hineindarf. "eingeladen" (Standard): nur das erste Konto oder mit Einladung. "alle": jede in Home Assistant angemeldete Person, die dort auch schalten darf.',
		schema: auswahl('HA_INGRESS_ANMELDUNG', ['eingeladen', 'alle'] as const, 'eingeladen')
	},
	HA_INGRESS_ROLLE: {
		description: 'Womit neue Personen über Ingress anfangen: "alles" (Standard) oder "kind". Ändern lässt es sich danach je Person in Hus.',
		schema: auswahl('HA_INGRESS_ROLLE', ['alles', 'kind'] as const, 'alles')
	},
	HA_APP_SLUG: { description: 'Kennung der App in Home Assistant. Setzt die App selbst.', schema: freiwillig },
	SCHALTEN: {
		description: '`aus` = Hus zeigt nur an und schaltet nichts, etwa zum Entwickeln gegen ein echtes Haus. Standard: an.',
		schema: (wert) => auswahl('SCHALTEN', ['an', 'aus'] as const, 'an')(wert) !== 'aus'
	},

	/* --- Bilder der Apps in der Fernbedienung --------------------------- */
	APP_BILDER: {
		description: '`an` = Hus holt die Bilder der Apps auf dem Apple TV bei Apple, jedes etwa einmal im Monat, und fragt jeden Tag nach Apps ohne Bild. Mit geht nur deren Kennung und das Land aus Home Assistant. Die Bilder gehören den Anbietern der Apps. Standard: aus, dann stehen dort die Namen. Was schon da ist, bleibt.',
		schema: (wert) => auswahl('APP_BILDER', ['an', 'aus'] as const, 'aus')(wert) === 'an'
	},

	/* --- Mitteilungen aufs Handy (Web Push, freiwillig) ----------------- */
	/* Mit docker/docker-compose.yml entstehen die Werte beim ersten Start von selbst (start.sh). */
	VAPID_PUBLIC_KEY: { description: 'Öffentlicher Schlüssel für Mitteilungen. Beide erzeugt `npx web-push generate-vapid-keys`. Fehlt einer der drei Werte, gibt es keine Mitteilungen.', schema: freiwillig },
	VAPID_PRIVATE_KEY: { description: 'Privater Schlüssel dazu.', schema: freiwillig },
	VAPID_SUBJECT: { description: 'Kontakt für den Push-Dienst, z. B. mailto:anna@example.net oder eine https-Adresse.', schema: freiwillig },

	/* --- Für Haushalte mit eigenem Monitoring (freiwillig) -------------- */
	VM_URL: {
		description:
			'VictoriaMetrics zum Lesen der Stromkurven, wenn Home Assistant über seine InfluxDB-Integration dorthin schreibt. Leer = Verlauf aus Home Assistant. Verlangt es ein Passwort: http://name:passwort@victoriametrics:8428, Sonderzeichen darin kodiert, / etwa als %2F.',
		schema: (wert) => adresse(mit_passwort('VM_URL')(wert))
	},
	METRIK_URL: {
		description:
			'Zahlen jede Minute im Prometheus-Textformat dorthin schicken, z. B. http://victoriametrics:8428/api/v1/import/prometheus. Leer = aus. Name und Passwort dürfen davor stehen, wie bei VM_URL. Dieselben Zahlen holt sich Prometheus unter /metrics.',
		schema: mit_passwort('METRIK_URL')
	}
});
