import type { Freigaben } from '#lib/ha_freigaben';
/**
 * Datenmodell von Hus.
 *
 * Der Zustand des Hauses steht in Home Assistant, nicht hier. Diese
 * Datenbank kennt nur, was Home Assistant nicht weiß: wer Hus benutzt, wie
 * Räume und Geräte hier heißen und wo sie stehen, welche Abläufe geprüft
 * werden, und wer wann ein Schloss oder Tor geöffnet hat.
 *
 * - `benutzer`, `benutzer_bild`, `sitzung`, `einladung`, `passwort_link`:
 *   wie in Styr und Pleje.
 * - `passkey`: Face ID, Touch ID oder ein Schlüssel für Schloss und Tor.
 * - `push_anmeldung`: Geräte, die Mitteilungen bekommen.
 * - `fertig_meldung`: welche Maschine sich bei wem meldet, wenn sie fertig ist, und was davon noch aussteht. Dazu, wer was von Klingel, Kamera, Türen und Paketen nicht wissen will.
 * - `api_schluessel`: Schlüssel für `/api/v1/` und `/metrics`.
 * - `zugang`, `anmeldung`: Home Assistant und OpenID Connect aus den
 *   Einstellungen; ohne Zeile gelten die Umgebungsvariablen.
 * - `raum`, `geraet`: Abweichungen vom Vorschlag aus Home Assistant. Ohne
 *   Zeile gilt, was lib/server/ha/modell.ts von selbst findet.
 * - `ablauf`: ein Skript aus Home Assistant samt dem, was danach stimmen soll.
 * - `kennung`: unter welcher Nummer Home Assistant eine Entity führt, damit alles davor mit umzieht, wenn sie dort umbenannt wird.
 * - `protokoll`: was am Haus geöffnet wurde.
 * - `fernsehapp`: Apps auf den Apple TVs mit ihrem Bild.
 */
import type { Behang } from '#lib/behang';
import { boolean, customType, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { Pruefung } from '#lib/ablauf';
import type { Oben } from '#lib/haus';

/** `bytea`; postgres-js liefert und nimmt Bytes. */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => 'bytea' });
const zeit = (name: string) => timestamp(name, { withTimezone: true });

/** Diese Instanz, genau eine Zeile (lib/server/instanz.ts). */
export const haushalt = pgTable('haushalt', {
	id: integer('id').primaryKey(),
	/** Bleibt über Neustarts und Umzüge gleich, daran erkennt Home Assistant Hus wieder. */
	instanzId: uuid('instanz_id').notNull().defaultRandom()
});

/**
 * Personen, über OpenID Connect (`oidc_issuer` und `oidc_sub`), mit Passwort
 * (`passwort_hash`, Argon2id) oder über Home Assistant (`ha_benutzer_id`,
 * lib/server/ingress.ts), auch mehreres zugleich.
 */
export const benutzer = pgTable(
	'benutzer',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		/** Eine `sub` gilt nur bei ihrem Anbieter: Unter einem anderen wäre dieselbe jemand Fremdes. */
		oidcIssuer: text('oidc_issuer'),
		oidcSub: text('oidc_sub'),
		haBenutzerId: text('ha_benutzer_id'),
		passwortHash: text('passwort_hash'),
		benutzername: text('benutzername').notNull(),
		anzeigename: text('anzeigename').notNull(),
		email: text('email'),
		/** `picture` vom Anbieter (nur http/https), Quelle für `benutzer_bild`. */
		bildUrl: text('bild_url'),
		/** `alles`, `kind` oder `anzeige` (lib/rollen.ts): Kinder schalten Licht, Rollläden und Szenen, Bildschirme haben eigene Freigaben. */
		rolle: text('rolle').$type<'alles' | 'kind' | 'anzeige'>().notNull().default('alles'),
		/** Zu welchen Gruppen die Person beim Anbieter gehört, so wie er es zuletzt sagte (lib/server/formular.ts › darf_pflege). `null`: Er hat keine genannt. */
		gruppen: text('gruppen').array(),
		/** Letzter gelungener Abgleich mit der Userinfo (lib/server/abgleich.ts). */
		abgeglichenAm: zeit('abgeglichen_am'),
		/** Nachtruhe, in vollen Stunden: Was dann fertig wird, sagt Hus danach (lib/server/fertig.ts). Beide `null`: keine. */
		ruheVon: integer('ruhe_von').default(22),
		ruheBis: integer('ruhe_bis').default(7),
		angelegtAm: zeit('angelegt_am').notNull().defaultNow(),
		zuletztGesehenAm: zeit('zuletzt_gesehen_am'),
		/** Aus dem Haushalt entfernt: Die Zeile bleibt fürs Protokoll, anmelden geht nicht mehr. */
		entferntAm: zeit('entfernt_am')
	},
	(t) => [
		uniqueIndex('benutzer_oidc_idx').on(t.oidcIssuer, t.oidcSub),
		uniqueIndex('benutzer_ha_idx').on(t.haBenutzerId),
		// Lokale Konten melden sich mit dem Namen an, groß/klein egal.
		uniqueIndex('benutzer_lokal_name_idx')
			.on(sql`lower(${t.benutzername})`)
			.where(sql`${t.passwortHash} is not null`)
	]
);
export type Benutzer = typeof benutzer.$inferSelect;

/** Profilbild, vom Anbieter geholt und selbst ausgeliefert (lib/server/abgleich.ts). */
export const benutzerBild = pgTable('benutzer_bild', {
	benutzerId: uuid('benutzer_id')
		.primaryKey()
		.references(() => benutzer.id, { onDelete: 'cascade' }),
	mime: text('mime').notNull(),
	daten: bytea('daten').notNull(),
	etag: text('etag'),
	/** Selbst hochgeladen: bleibt, auch wenn der Anbieter ein anderes hat. */
	eigen: boolean('eigen').notNull().default(false),
	geholtAm: zeit('geholt_am').notNull().defaultNow()
});

/** Angemeldete Geräte. `id` ist der SHA-256 des Cookies. */
export const sitzung = pgTable(
	'sitzung',
	{
		id: text('id').primaryKey(),
		benutzerId: uuid('benutzer_id')
			.notNull()
			.references(() => benutzer.id, { onDelete: 'cascade' }),
		erstelltAm: zeit('erstellt_am').notNull().defaultNow(),
		laeuftAbAm: zeit('laeuft_ab_am').notNull(),
		refreshToken: text('refresh_token'),
		/** Wann sich hier zuletzt gezeigt hat, dass es wirklich die Person ist: Passwort, Face ID oder neu beim Anbieter angemeldet (bestaetigen.ts). */
		bestaetigtAm: zeit('bestaetigt_am')
	},
	(t) => [index('sitzung_benutzer_idx').on(t.benutzerId)]
);

/** Einladungslink /einladung/<token>: sieben Tage, einmal; gespeichert ist nur der SHA-256. */
export const einladung = pgTable('einladung', {
	id: uuid('id').primaryKey().defaultRandom(),
	tokenHash: text('token_hash').notNull().unique(),
	angelegtVon: uuid('angelegt_von')
		.notNull()
		.references(() => benutzer.id, { onDelete: 'cascade' }),
	/** Womit die eingeladene Person anfängt. */
	rolle: text('rolle').$type<'alles' | 'kind' | 'anzeige'>().notNull().default('alles'),
	angelegtAm: zeit('angelegt_am').notNull().defaultNow(),
	laeuftAbAm: zeit('laeuft_ab_am').notNull(),
	eingeloestVon: uuid('eingeloest_von').references(() => benutzer.id, { onDelete: 'set null' }),
	eingeloestAm: zeit('eingeloest_am')
});
export type Einladung = typeof einladung.$inferSelect;

/** Link zum Neusetzen des Passworts eines lokalen Kontos: einmal, 24 Stunden. */
export const passwortLink = pgTable('passwort_link', {
	id: uuid('id').primaryKey().defaultRandom(),
	tokenHash: text('token_hash').notNull().unique(),
	benutzerId: uuid('benutzer_id')
		.notNull()
		.references(() => benutzer.id, { onDelete: 'cascade' }),
	angelegtVon: uuid('angelegt_von').references(() => benutzer.id, { onDelete: 'set null' }),
	angelegtAm: zeit('angelegt_am').notNull().defaultNow(),
	laeuftAbAm: zeit('laeuft_ab_am').notNull(),
	eingeloestAm: zeit('eingeloest_am')
});

/** Passkeys (WebAuthn) für Schloss und Tor, lib/server/passkey.ts. */
export const passkey = pgTable(
	'passkey',
	{
		/** Kennung des Passkeys, base64url. */
		id: text('id').primaryKey(),
		benutzerId: uuid('benutzer_id')
			.notNull()
			.references(() => benutzer.id, { onDelete: 'cascade' }),
		oeffentlich: bytea('oeffentlich').notNull(),
		zaehler: integer('zaehler').notNull().default(0),
		transporte: jsonb('transporte').$type<string[]>(),
		name: text('name').notNull(),
		/** Der Name der Seite, unter der er entstand. Nur dort lässt er sich benutzen. `null` bei älteren. */
		seite: text('seite'),
		angelegtAm: zeit('angelegt_am').notNull().defaultNow(),
		zuletztAm: zeit('zuletzt_am')
	},
	(t) => [index('passkey_benutzer_idx').on(t.benutzerId)]
);

/**
 * Geräte, die Mitteilungen bekommen (lib/server/push.ts), eine Zeile je Gerät. Sie endet
 * mit der Person und mit jeder Abmeldung.
 */
export const pushAnmeldung = pgTable(
	'push_anmeldung',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		benutzerId: uuid('benutzer_id')
			.notNull()
			.references(() => benutzer.id, { onDelete: 'cascade' }),
		/** Die Sitzung auf dem Gerät: Beendet sie jemand, bekommt es nichts mehr. Kein Fremdschlüssel, denn läuft sie nur ab, geht es weiter. */
		sitzung: text('sitzung'),
		/** Adresse des Geräts beim Push-Dienst. */
		endpunkt: text('endpunkt').notNull(),
		p256dh: text('p256dh').notNull(),
		auth: text('auth').notNull(),
		/** „iPhone“, fürs Log. */
		geraetename: text('geraetename'),
		angelegtAm: zeit('angelegt_am').notNull().defaultNow(),
		zuletztBenutztAm: zeit('zuletzt_benutzt_am'),
		/** Warum die letzte nicht ankam. `null`, sobald wieder eine ankommt. */
		letzterFehler: text('letzter_fehler')
	},
	(t) => [uniqueIndex('push_endpunkt_idx').on(t.endpunkt)]
);
export type PushAnmeldung = typeof pushAnmeldung.$inferSelect;

/**
 * „Spülmaschine ist fertig“ (lib/server/fertig.ts), eine Zeile je Person und Maschine. Ohne Zeile will sie es wissen und bekam es noch nie.
 */
export const fertigMeldung = pgTable(
	'fertig_meldung',
	{
		benutzerId: uuid('benutzer_id')
			.notNull()
			.references(() => benutzer.id, { onDelete: 'cascade' }),
		/** Wie in `geraet.id`, oder ein Schalter aus lib/abwesend.ts, etwa `tueren` oder `klingel_da`. Dann zählt nur `an`. */
		geraetId: text('geraet_id').notNull(),
		/** Will diese Person es wissen? */
		an: boolean('an').notNull().default(true),
		/** Wann die Maschine zuletzt fertig war. Ein Durchgang, der vorher anfing, ist derselbe und meldet sich nicht noch einmal. */
		fertigUm: zeit('fertig_um'),
		/** Hus sah das Ende. Sonst steht keine Uhrzeit dabei. */
		gesehen: boolean('gesehen').notNull().default(true),
		/** Steht noch aus: Es ist Nachtruhe, oder kein Gerät war zu erreichen. */
		offen: boolean('offen').notNull().default(false)
	},
	(t) => [primaryKey({ columns: [t.benutzerId, t.geraetId] })]
);

/** Schlüssel für die Schnittstelle (docs/api.md), gespeichert ist nur der SHA-256. */
export const apiSchluessel = pgTable('api_schluessel', {
	id: uuid('id').primaryKey().defaultRandom(),
	name: text('name').notNull(),
	hash: text('hash').notNull().unique(),
	/** Zum Wiedererkennen in der Liste: „hus_Ab3d“. */
	anfang: text('anfang').notNull(),
	bereich: text('bereich').notNull().default('haushalt'),
	/** Nur bei einem Zugang für die Integration. Andere Programme behalten ihren Bereich. */
	freigaben: jsonb('ha_freigaben').$type<Freigaben>(),
	/** Wer ihn angelegt hat, kennt ihn. Er endet mit der Person. `null`: die App für Home Assistant beim Start. */
	angelegtVon: uuid('angelegt_von').references(() => benutzer.id, { onDelete: 'cascade' }),
	angelegtAm: zeit('angelegt_am').notNull().defaultNow(),
	zuletztBenutztAm: zeit('zuletzt_benutzt_am')
});

/** Einzelne Einstellungen des Haushalts (lib/server/einstellung.ts), fehlt eine, gilt der Standard. */
export const einstellung = pgTable('einstellung', {
	schluessel: text('schluessel').primaryKey(),
	wert: text('wert').notNull()
});

/** Zugang zu Home Assistant aus den Einstellungen; ohne Zeile gelten HA_URL und HA_TOKEN. */
export const zugang = pgTable('zugang', {
	dienst: text('dienst').primaryKey(),
	url: text('url'),
	schluessel: text('schluessel'),
	/** Der API-Schlüssel, mit dem die Integration ihn eingerichtet hat (`POST /api/v1/verbund`). Leer: von Hand. Nur derselbe trennt ihn wieder. */
	ueberSchluessel: uuid('ueber_schluessel'),
	nurLesen: boolean('nur_lesen').notNull().default(false),
	angelegtVon: uuid('angelegt_von').references(() => benutzer.id, { onDelete: 'set null' }),
	geaendertAm: zeit('geaendert_am').notNull().defaultNow()
});

/**
 * Anmeldung aus den Einstellungen (lib/server/anmeldung_konfig.ts), höchstens
 * eine Zeile. Nicht in `einstellung`: Die gibt werkzeuge/einrichtung.ts aus,
 * und hier steht ein Geheimnis.
 */
export const anmeldung = pgTable('anmeldung', {
	id: integer('id').primaryKey(),
	/** `null`: OpenID Connect ist aus. */
	issuer: text('issuer'),
	clientId: text('client_id'),
	clientSecret: text('client_secret'),
	name: text('name'),
	scopes: text('scopes'),
	/** Wer ohne Einladung ein Konto bekommt. */
	neue: text('neue').$type<'eingeladen' | 'alle'>().notNull().default('eingeladen'),
	gruppen: jsonb('gruppen').$type<string[]>().notNull().default([]),
	emails: jsonb('emails').$type<string[]>().notNull().default([]),
	gruppenKind: jsonb('gruppen_kind').$type<string[]>().notNull().default([]),
	/** Anmelden mit Benutzername und Passwort. */
	lokal: boolean('lokal').notNull().default(true),
	geaendertVon: uuid('geaendert_von').references(() => benutzer.id, { onDelete: 'set null' }),
	geaendertAm: zeit('geaendert_am').notNull().defaultNow()
});
export type AnmeldungZeile = typeof anmeldung.$inferSelect;

/** Abweichungen je Bereich (area_id). `null` heißt: wie in Home Assistant oder wie von selbst gefunden. */
export const raum = pgTable('raum', {
	id: text('id').primaryKey(),
	sichtbar: boolean('sichtbar'),
	name: text('name'),
	/** Kennung einer Etage in Home Assistant, oder `dach`, `draussen`. */
	etage: text('etage'),
	rang: integer('rang'),
	/** Im Grundriss über die ganze Breite, solange die Einrichtung keinen Grundriss nennt. */
	gross: boolean('gross'),
	temperatur: text('temperatur'),
	feuchte: text('feuchte')
});
export type RaumAbweichung = typeof raum.$inferSelect;

/** Was ein Gerät hier außerdem ist. */
export type GeraetAngaben = {
	/** HomePod auf der Etage, in Metern von links und von oben. */
	platz?: [number, number];
	radius?: number;
	/** Derselbe HomePod in Music Assistant. */
	musik_assistant?: string;
	/** Voller Name für Sätze („Garagentür“), sonst Name und Raum. */
	lang?: string;
	/** Öffnung vor einem Rollladen oder an einem Schloss. `false`: Keine Tür, auch nicht der Kontakt am selben Gerät. */
	tuer?: string | false;
	/** Separat von der Tür vor einem Rollladen. Eine neue Geräteklasse ordnet nie von selbst einen Torkontakt zu. */
	torkontakt?: string;
	behang?: Behang;
	/** Nach so vielen Tagen ohne neue Meldung den Kontakt prüfen. Null Tage schalten die Warnung aus. */
	meldetage?: number;
	form?: 'fenster' | 'terrasse' | 'tuer';
	/** Innentür: zählt nicht zu „Alles zu“. `false`: Sie führt nach draußen, auch wenn sie nicht so klingt, und Hus fragt nicht mehr. */
	innen?: boolean;
	/** Tür oder Fenster: fällt nur auf, wenn alle weg sind. Programmen meldet Hus es immer. Person: steht auf „Jetzt“ nur da, wenn sie unterwegs ist. */
	nur_weg?: boolean;
	/** Tür, hinter der Boten Pakete ablegen, als Ort in einem Satz: „im Schuppen“ (lib/abwesend.ts). */
	paket?: string;
	/** Was dann aufgeht, „der Schuppen“, sonst „die Tür“. */
	paket_tuer?: string;
	zweck?: 'kameras' | 'gaeste' | 'abwesend';
	/** Gerät, das oft kurz läuft (Zuheizer): steht nur im Raum, nicht auf „Jetzt“. */
	leise?: boolean;
	/** Kamera: der Schalter, mit dem sie an- und ausgeht. Ist er aus, zeigt Hus kein Bild. */
	schalter?: string;
	/** Kamera: der Sensor, der „an“ meldet, wenn sie eine Person sieht, und wo das ist, als Ort in einem Satz: „im Garten“ (lib/abwesend.ts). */
	person?: string;
	ort?: string;
	/** Schalter, an dem eine Maschine hängt, etwa eine Pumpe: woran man sieht, ob sie arbeitet, was sie zieht und ob sie sich selbst abgeschaltet hat. `leistung` auch bei Spülmaschine, Waschmaschine und Trockner: Daran sieht Hus, ob sie laufen und bis wann. */
	laeuft?: string;
	leistung?: string;
	stoerung?: string;
	/** Dazu: Nach so vielen Stunden ohne Pause läuft sie zu lange. Dann meldet sich Hus (lib/aufsicht.ts). */
	dauerlauf?: number;
	/** Thermostat (`climate.`): Woran Hus merkt, dass die Heizung läuft, wenn das Thermostat es nicht sagt: ein Sensor, der `on` ist, oder bei `heizt_ab` die Leistung am Stecker in Watt. Dann meldet es sich (lib/heizung.ts). */
	heizt?: string;
	heizt_ab?: number;
	/** Schalter, an dem eine Maschine hängt, die sich selbst pflegt: das Programm als Tätigkeit („entkalkt“), wann es fertig ist, und auf welchen Handgriff sie wartet. Läuft keins, melden sie nichts. `fertig_um` auch bei Spülmaschine, Waschmaschine und Trockner, die es selbst wissen. */
	programm?: string;
	fertig_um?: string;
	wartet?: string;
	/** Ventil: wann es zuletzt lief, und wie viele Liter dabei flossen. `fertig_um` sagt, wann es wieder zugeht, `stoerung`, ob etwas nicht stimmt. */
	zuletzt?: string;
	liter?: string;
	/** Schalter und Ventil: Ist das hier aus, zeigt Hus es nicht, etwa die Gartenpumpe im Winter. */
	nur_wenn?: string;
	/** USV (Maschine, die an ist, solange sie auf Akku läuft): ihre Ladung in Prozent und wie viele Minuten sie noch reicht. */
	ladung?: string;
	rest?: string;
	/** USV: Wann herunterfährt, was an ihr hängt, auch Hus. Die Entity nennt die Uhrzeit, solange der Strom weg ist. */
	aus_um?: string;
	/** Schalter, Skript oder Szene, die etwas öffnen: nur mit Face ID. Was sie tun, weiß Hus nicht. `false`: Jemand hat bestätigt, dass sie keine Tür öffnen, auch wenn Hus es vermutet. */
	freigabe?: boolean;
	/** Fernseher: wann er am iPhone ganz oben auf „Jetzt“ steht (lib/jetzt.ts › fernseher_oben). */
	oben?: Oben;
	/** Lampe: was auf der Packung steht, wenn Home Assistant das Leuchtmittel nicht genau nennt. */
	lumen?: number;
	/** Welches Gerät in Pleje dasselbe ist (lib/server/pflege.ts). `false`: keins, und Hus fragt nicht mehr. */
	pflege?: number | false;
};

/** Abweichungen je Entity. */
export const geraet = pgTable('geraet', {
	id: text('id').primaryKey(),
	sichtbar: boolean('sichtbar'),
	name: text('name'),
	symbol: text('symbol'),
	raum: text('raum'),
	/** Nur nötig, wo Hus es nicht selbst erkennt (Schalter, Skripte, Kalender). */
	art: text('art'),
	rang: integer('rang'),
	angaben: jsonb('angaben').$type<GeraetAngaben>()
});
export type GeraetAbweichung = typeof geraet.$inferSelect;

/** Ein Skript oder eine Szene, deren Wirkung Hus danach prüft (lib/ablauf.ts). */
export const ablauf = pgTable('ablauf', {
	/** Kurzform für die Adresse, z. B. `gute-nacht`. */
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	titel: text('titel').notNull(),
	neben: text('neben'),
	symbol: text('symbol').notNull().default('moon'),
	entity: text('entity').notNull(),
	/** Volle Stunden, in denen er oben auf „Jetzt“ steht. */
	von: integer('von'),
	bis: integer('bis'),
	pruefungen: jsonb('pruefungen').$type<Pruefung[]>().notNull().default([]),
	rang: integer('rang').notNull().default(0),
	/** Nur mit Face ID? `null`: Es richtet sich danach, ob das Skript an ein Schloss, ein Tor oder die Alarmanlage kommt (reichweite.ts). */
	freigabe: boolean('freigabe')
});
export type Ablauf = typeof ablauf.$inferSelect;

/**
 * Wie Home Assistant führt, was Hus irgendwo nennt, und jeden Antrieb (lib/server/umbenannt.ts). Die Nummer bleibt dort auch, wenn
 * die Entity umbenannt wird.
 */
export const kennung = pgTable('kennung', {
	/** Wie sie zuletzt hieß: `cover.garagentor`. */
	id: text('id').primaryKey(),
	/** `id` im Register. */
	nummer: text('nummer').notNull(),
	/** An welchem Gerät sie dort hängt und aus welcher Integration sie kommt. */
	geraet: text('geraet'),
	integration: text('integration'),
	/** Ging zuletzt nur mit Face ID. Fehlt sie eines Tages, erbt das, was an ihre Stelle tritt. */
	geschuetzt: boolean('geschuetzt').notNull().default(false),
	/** Woran Home Assistant sagt, dass dieser Antrieb ein Tor ist: an seiner Klasse oder an der einer Gruppe um ihn. `null`: Es sagt das nicht. */
	wegen: text('wegen').$type<'klasse' | 'gruppe'>()
});

/** Eine App auf einem Apple TV und ihr Bild, von Apple geholt und selbst ausgeliefert (lib/server/apps.ts). */
export const fernsehapp = pgTable('fernsehapp', {
	/** Bei Apple: `com.netflix.Netflix`. */
	kennung: text('kennung').primaryKey(),
	/** Wie sie in Home Assistant heißt. */
	name: text('name').notNull(),
	/** Wie auf dem Fernseher, oder quadratisch wie auf dem iPhone. Ohne Bild leer, wie `mime` und `daten`. */
	art: text('art').$type<'breit' | 'quadrat'>(),
	mime: text('mime'),
	daten: bytea('daten'),
	/** Wann Hus zuletzt bei Apple nachsah, auch wenn es dort keins gab. */
	geholtAm: zeit('geholt_am')
});

/** Schloss, Tor, Kameras und Abläufe: wer, wann, was. */
export const protokoll = pgTable(
	'protokoll',
	{
		id: serial('id').primaryKey(),
		am: zeit('am').notNull().defaultNow(),
		benutzerId: uuid('benutzer_id').references(() => benutzer.id, { onDelete: 'set null' }),
		/** Kam es über die Schnittstelle: der Name des Schlüssels. */
		ueber: text('ueber'),
		geraet: text('geraet').notNull(),
		/** Fertig zum Lesen: „Garagentür aufgeschlossen“. */
		text: text('text').notNull()
	},
	(t) => [index('protokoll_am_idx').on(t.am)]
);
