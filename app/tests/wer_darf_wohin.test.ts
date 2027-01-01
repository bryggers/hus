/**
 * Wer darf wohin, und was erfährt man dort? Jeder Weg, jede Seite und jede Aktion aus `src/routes` steht hier in einer Tabelle, und
 * der Test sucht sie selbst zusammen: Kommt etwas dazu, das hier fehlt, ist er rot, bis jemand entschieden hat, wer es benutzen darf.
 * Was wer schalten darf, steht in tests/rechte.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import einrichtung from '../werkzeuge/spielhaus.json';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { benutzerBild, fernsehapp, passkey, protokoll, zugang, type Benutzer } from '#lib/server/db/schema';
import { einladung_anlegen } from '#lib/server/einladung';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { haus, haus_beenden, kalender_holen, verbinden } from '#lib/server/haus';
import { ingress_konfig_setzen } from '#lib/server/ingress';
import { festhalten } from '#lib/server/momente';
import { passwort_link_anlegen } from '#lib/server/personen';
import type { Haus } from '#lib/haus';
import { load as ganz_oben } from '../src/routes/+layout.server';
import { im_browser } from './browser';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, mithoeren, person, rufen } from './hilfe';

/* ------------------------------------------------------------------ */
/* Was es zu erfahren gibt                                              */
/* ------------------------------------------------------------------ */

/** Was der Haushalt von sich preisgibt, und woran man es am Spielhaus in einer Antwort erkennt. */
const STOFF = {
	/** Räume, Lampen, Rollläden, Heizung. */
	haus: /light\.sofa/,
	/** Was offen steht. */
	tueren: /cover\.garagentor/,
	schloss: /lock\.garagentuer/,
	/** Dass es sie gibt und ob sie laufen, kein Bild. */
	kameras: /camera\.garten/,
	/** Ein Bild einer Kamera, eines Menschen oder einer App. */
	bild: /^$/,
	/** Wer zu Hause ist. */
	leute: /person\.ben/,
	termine: /Zahnarzt/,
	muell: /Biotonne/,
	/** Was gerade im Fernsehen läuft. */
	fernseher: /Tatortreiniger/,
	/** Wo der Mähroboter ist und fuhr. */
	maeher: /lawn_mower\.rasmus|"bahnen":\[\[/,
	strom: /"(leistung|kurve)":\{/,
	/** Abläufe wie „Gute Nacht“. */
	ablaeufe: /gute-nacht/,
	/** Wer wann etwas tat: aufschloss, einen Ablauf startete. */
	wer: /"wer":/,
	/** Was mit einem Gerät war, oder ein ganzer Tag. */
	verlauf: /"vorgaenge":\[\{|"himmel":\[.*"da":\[/,
	/** Was in Pleje steht. */
	pflege: /Entkalken/,
	/** Wer hier ein Konto hat. */
	konten: /"ben"/,
	/** Wo ihre Bilder liegen. */
	gesichter: /\/benutzerbild\//,
	/** Mit welchem Gerät jemand aufschließt. */
	passkeys: /Annas iPhone/,
	/** Welche Programme zugreifen. */
	programme: /Prometheus/,
	/** Unter welcher Adresse Home Assistant steht. */
	adresse: /http:\/\/127\.0\.0\.1/
} satisfies Record<string, RegExp>;
type Stoff = keyof typeof STOFF;
/** Das steht in keiner Antwort, für niemanden. */
const NIE = [`"${TOKEN}"`, 'geheimer-hash', 'geheimer-refresh'];

/* ------------------------------------------------------------------ */
/* Die Tabelle                                                          */
/* ------------------------------------------------------------------ */

/** `offen`: jeder, ohne Anmeldung. `lesen`, `haushalt`: ein Programm mit so einem Schlüssel. */
type Wer = 'offen' | 'anzeige' | 'kind' | 'alles' | 'lesen' | 'haushalt';
/**
 * Wer darin steht, darf es benutzen und erfährt das. Wer fehlt, wird abgewiesen. Die leere Liste heißt: vom Haushalt nichts.
 * `ort`: womit der Test es aufruft, wenn der Weg Platzhalter hat. `weiter`: Es führt nur woandershin. `nur_direkt`: In der
 * Seitenleiste von Home Assistant geht es für niemanden.
 */
type Zeile = Partial<Record<Wer, readonly Stoff[]>> & { ort?: string; weiter?: true; nur_direkt?: true };

const HAUS = ['haus', 'tueren', 'schloss', 'kameras', 'leute', 'termine', 'muell', 'fernseher', 'maeher', 'strom', 'ablaeufe'] as const;
/** Er hängt offen im Haus: keine Namen, Kameras, Schlösser, Termine (lib/server/fuer_die_wand.ts). */
const WAND = ['haus', 'tueren', 'strom'] as const;
const JEDER: Zeile = { offen: [] };
/** Wer angemeldet ist, sieht hier nur, was ohnehin im Rahmen steht. */
const FAMILIE: Zeile = { kind: [], alles: [] };
const ERWACHSENE: Zeile = { alles: [] };
const TIPP = { kind: [], alles: [] } satisfies Zeile;

const TABELLE: Record<string, Zeile> = {
	/* Der Rahmen um jede Seite. Er reist mit jeder davon mit. */
	'Rahmen /': { offen: [], anzeige: WAND, kind: [...HAUS, 'gesichter'], alles: [...HAUS, 'gesichter'] },
	'Rahmen /einstellungen': { kind: [], alles: ['haus', 'tueren', 'schloss', 'kameras', 'leute', 'maeher', 'ablaeufe', 'konten', 'passkeys', 'programme'] },

	/* Das Haus */
	'Seite /': { ...FAMILIE, weiter: true },
	'Seite /jetzt': FAMILIE,
	'Seite /gast': { ...FAMILIE, weiter: true },
	'GET /gast/frei': FAMILIE,
	'Seite /raeume': FAMILIE,
	'Seite /raeume/[id]': { ...FAMILIE, ort: '/raeume/wohnzimmer' },
	'Seite /energie': { kind: ['strom'], alles: ['strom'] },
	'Seite /tueren': { kind: [], alles: ['wer'] },
	'Seite /ablauf/[id]': { alles: ['schloss', 'tueren', 'ablaeufe'], ort: '/ablauf/gute-nacht' },
	'Seite /geraet/[id]': { alles: ['verlauf', 'pflege'], ort: '/geraet/switch.kaffeemaschine' },
	'Seite /maeher/[id]': { kind: ['maeher'], alles: ['maeher', 'pflege'], ort: '/maeher/lawn_mower.rasmus' },
	'Seite /sauger/[id]': { kind: [], alles: ['pflege'], ort: '/sauger/vacuum.robi' },
	'Seite /kameras/[id]': { alles: ['kameras'], ort: '/kameras/camera.garten' },
	'Seite /fernbedienung/[id]': { alles: [], ort: '/fernbedienung/media_player.apple_tv' },
	'Seite /rueckblick': ERWACHSENE,
	'GET /live': { anzeige: WAND, kind: HAUS, alles: HAUS },
	'GET /strom': { kind: ['strom'], alles: ['strom'], ort: '/strom?bereich=12h' },
	'GET /rueckblick/film': { alles: ['haus', 'tueren', 'schloss', 'verlauf'] },
	'GET /kameras/[id]/bild': { alles: ['bild'], ort: '/kameras/camera.garten/bild' },
	'GET /kameras/[id]/live/[...datei]': { alles: ['bild'], ort: '/kameras/camera.garten/live/master_playlist.m3u8' },
	'GET /kameras/[id]/moment/[um]/[nr]': { alles: ['bild'] },
	'GET /maeher/[id]/runde/[am]': { kind: ['maeher'], alles: ['maeher'] },
	'GET /fernbedienung/bilder/[kennung]': { kind: ['bild'], alles: ['bild'], ort: '/fernbedienung/bilder/com.example.app' },
	'GET /benutzerbild/[id]': { kind: ['bild'], alles: ['bild'] },
	// Was wer davon wirklich schaltet: tests/rechte.test.ts.
	'POST /schalten': TIPP,
	'Aktion /geraet/[id]?/pflege_erledigt': { ...ERWACHSENE, ort: '/geraet/switch.kaffeemaschine' },
	'Aktion /geraet/[id]?/pflege_zurueck': { ...ERWACHSENE, ort: '/geraet/switch.kaffeemaschine' },
	'Aktion /geraet/[id]?/pflege_zuordnen': { ...ERWACHSENE, ort: '/geraet/switch.kaffeemaschine' },

	/* An der Wand */
	'Seite /wand': { anzeige: ['muell', 'strom'], kind: ['muell', 'strom'], alles: ['muell', 'strom'] },
	'GET /wand/daten': { anzeige: ['muell', 'strom'], kind: ['muell', 'strom'], alles: ['muell', 'strom'] },
	/** Nur von Personen, die der Haushalt dafür einträgt. */
	'GET /wand/bild/[nr]': { anzeige: ['bild'], kind: ['bild'], alles: ['bild'], ort: '/wand/bild/0' },

	/* Mitteilungen und Face ID, jede Person für ihr eigenes Gerät */
	'POST /push/anmelden': { ...TIPP, nur_direkt: true },
	'POST /push/abmelden': TIPP,
	'POST /push/stand': { ...TIPP, nur_direkt: true },
	'POST /push/probe': { ...TIPP, nur_direkt: true },
	'POST /push/zuletzt': TIPP,
	'POST /passkey': ERWACHSENE,

	/* Das eigene Konto */
	'Seite /einstellungen': FAMILIE,
	'Seite /einstellungen/konto': FAMILIE,
	'Aktion /einstellungen?/melden': TIPP,
	'Aktion /einstellungen?/nachtruhe': TIPP,
	'Aktion /einstellungen?/passwort': TIPP,
	'Aktion /einstellungen?/passwort_neu': TIPP,
	'Aktion /einstellungen?/konto_verbinden': TIPP,
	'Aktion /einstellungen?/klingel_da': ERWACHSENE,

	/* Wer dazugehört */
	'Seite /einstellungen/personen': ERWACHSENE,
	'Aktion /einstellungen?/person_einladen': ERWACHSENE,
	'Aktion /einstellungen?/einladung_weg': ERWACHSENE,
	'Aktion /einstellungen?/person_entfernen': ERWACHSENE,
	'Aktion /einstellungen?/person_zurueck': ERWACHSENE,
	'Aktion /einstellungen?/person_rolle': ERWACHSENE,
	'Aktion /einstellungen?/person_passkeys': ERWACHSENE,
	'Aktion /einstellungen?/person_passwort': ERWACHSENE,

	/* Wie das Haus aussieht */
	'Seite /einstellungen/raeume/[id]': { alles: [], ort: '/einstellungen/raeume/wohnzimmer' },
	'Seite /einstellungen/grundriss': ERWACHSENE,
	'Seite /einstellungen/regner': ERWACHSENE,
	'Aktion /einstellungen/regner?/setzen': ERWACHSENE,
	'Seite /einstellungen/leuchten': { alles: ['haus'] },
	'Seite /einstellungen/ablaeufe': { alles: ['tueren', 'schloss', 'ablaeufe'] },
	'Seite /einstellungen/tueren': ERWACHSENE,
	'Seite /einstellungen/bildschirme': { alles: ['haus', 'leute'] },
	'Aktion /einstellungen/bildschirme?/sichern': ERWACHSENE,
	'Aktion /einstellungen/bildschirme?/anzeige': ERWACHSENE,
	'Seite /einstellungen/bildschirme/verbinden': ERWACHSENE,
	'Aktion /einstellungen/bildschirme/verbinden?/verbinden': ERWACHSENE,
	'POST /wand/schalten': { anzeige: [] },
	'GET /einstellungen/bildschirme/bild/[id]': { alles: ['bild'], ort: '/einstellungen/bildschirme/bild/person.anna' },
	'Seite /einstellungen/klingel': { alles: ['kameras'] },
	'Aktion /einstellungen/klingel?/sichern': ERWACHSENE,
	'Seite /einstellungen/geraete': { ...FAMILIE, weiter: true },
	'Seite /einstellungen/schritte': { ...FAMILIE, weiter: true },
	'GET /einstellungen/einrichtung': { alles: ['haus', 'tueren', 'schloss', 'kameras', 'maeher', 'ablaeufe'] },
	'Seite /einstellungen/maschinen': ERWACHSENE,
	'GET /einstellungen/pflege': ERWACHSENE,
	'Aktion /einstellungen/geraete?/ansehen': ERWACHSENE,
	'Aktion /einstellungen/geraete?/laden': ERWACHSENE,
	'Aktion /einstellungen/geraete?/zuruecknehmen': ERWACHSENE,
	'Aktion /einstellungen/geraete?/geraet': ERWACHSENE,
	'Aktion /einstellungen/maschinen?/sichern': ERWACHSENE,
	'Aktion /einstellungen/geraete?/apps': ERWACHSENE,
	'Aktion /einstellungen/geraete?/raum': ERWACHSENE,
	'Aktion /einstellungen/geraete?/ordnen': ERWACHSENE,
	'Aktion /einstellungen/geraete?/licht': ERWACHSENE,
	'Aktion /einstellungen/grundriss?/setzen': ERWACHSENE,
	'Aktion /einstellungen/grundriss?/art': ERWACHSENE,
	'Aktion /einstellungen/grundriss?/etage': ERWACHSENE,
	'Aktion /einstellungen/leuchten?/setzen': ERWACHSENE,
	'Aktion /einstellungen/leuchten?/blinken': ERWACHSENE,
	'Aktion /einstellungen/ablaeufe?/sichern': ERWACHSENE,
	'Aktion /einstellungen/ablaeufe?/nachsehen': ERWACHSENE,
	'Aktion /einstellungen/ablaeufe?/loeschen': ERWACHSENE,
	'Aktion /einstellungen/ablaeufe?/hoch': ERWACHSENE,
	'Aktion /einstellungen/schritte?/erledigt': ERWACHSENE,
	'Aktion /einstellungen/schritte?/aus': ERWACHSENE,

	/* Technik */
	'Seite /einstellungen/technik': { alles: ['programme', 'adresse'] },
	'Seite /home-assistant': ERWACHSENE,
	'Aktion /home-assistant?/default': ERWACHSENE,
	'POST /api/v1/home-assistant': JEDER,
	'Seite /einstellungen/home-assistant': { ...FAMILIE, weiter: true },
	'Seite /einstellungen/anmeldung': { ...FAMILIE, weiter: true },
	'Aktion /einstellungen/home-assistant?/verbinden': ERWACHSENE,
	'Aktion /einstellungen/home-assistant?/trennen': ERWACHSENE,
	'Aktion /einstellungen/home-assistant?/einlesen': ERWACHSENE,
	'Aktion /einstellungen/home-assistant?/erneut': ERWACHSENE,
	'Aktion /einstellungen/home-assistant?/darf': ERWACHSENE,
	'Aktion /einstellungen/home-assistant?/namen': ERWACHSENE,
	'Aktion /einstellungen/home-assistant?/wetter': ERWACHSENE,
	'Aktion /einstellungen/home-assistant?/schluessel_neu': ERWACHSENE,
	'Aktion /einstellungen/home-assistant?/schluessel_weg': ERWACHSENE,
	'Aktion /einstellungen/anmeldung?/oidc': ERWACHSENE,
	'Aktion /einstellungen/anmeldung?/oidc_weg': ERWACHSENE,
	'Aktion /einstellungen/anmeldung?/lokal': ERWACHSENE,
	'Aktion /einstellungen/anmeldung?/zuruecksetzen': ERWACHSENE,

	/* Hinein und hinaus */
	'Seite /anmelden': JEDER,
	'Seite /anmelden/bildschirm': { ...JEDER, nur_direkt: true },
	'POST /anmelden/bildschirm/code': { ...JEDER, nur_direkt: true },
	'Seite /anmelden/fehler': JEDER,
	'Seite /abgemeldet': JEDER,
	'Seite /einrichten': { ...JEDER, weiter: true },
	'Seite /einladung/[token]': JEDER,
	// Für wen der Link ist, steht darauf.
	'Seite /passwort/[token]': { offen: ['konten'] },
	'GET /anmelden/oidc': { ...JEDER, weiter: true },
	'GET /anmelden/rueckruf': { ...JEDER, weiter: true },
	'POST /abmelden': { ...JEDER, weiter: true },
	'Aktion /anmelden?/default': JEDER,
	'Aktion /einrichten?/default': JEDER,
	'Aktion /einladung/[token]?/default': JEDER,
	'Aktion /passwort/[token]?/default': JEDER,

	/* Für den Browser und die Überwachung */
	'GET /gesundheit': JEDER,
	'GET /manifest.webmanifest': JEDER,

	/* Programme: nur mit Schlüssel, und der öffnet sonst nichts */
	'GET /metrics': { lesen: ['ablaeufe'], haushalt: ['ablaeufe'] },
	'GET /api/v1/info': { lesen: [], haushalt: [] },
	'GET /api/v1/haus': { lesen: ['haus', 'schloss'], haushalt: ['haus', 'schloss'] },
	'GET /api/v1/ereignisse': { lesen: ['schloss', 'wer'], haushalt: ['schloss', 'wer'] },
	'GET /api/v1/ablaeufe': { lesen: ['ablaeufe', 'wer'], haushalt: ['ablaeufe', 'wer'] },
	'GET /api/v1/ablaeufe/[id]': { lesen: ['ablaeufe', 'wer'], haushalt: ['ablaeufe', 'wer'], ort: '/api/v1/ablaeufe/gute-nacht' },
	'GET /api/v1/verbund': { lesen: ['adresse'], haushalt: ['adresse'] },
	'POST /api/v1/schalten': { haushalt: [] },
	'POST /api/v1/ablaeufe/[id]/starten': { haushalt: [], ort: '/api/v1/ablaeufe/gibt-es-nicht/starten' },
	'POST /api/v1/ablaeufe/[id]/nachholen': { haushalt: [], ort: '/api/v1/ablaeufe/gibt-es-nicht/nachholen' },
	'POST /api/v1/verbund': { haushalt: [] },
	'DELETE /api/v1/verbund/[app]': { haushalt: [], ort: '/api/v1/verbund/andere' }
};

/* ------------------------------------------------------------------ */
/* Was es gibt                                                          */
/* ------------------------------------------------------------------ */

const weg_von = (datei: string) => datei.replace('../src/routes', '').replace(/\/\+[^/]*$/, '') || '/';
const weg_aus = (name: string) => name.replace(/^\S+ /, '').replace(/\?\/\w+$/, '');
async function alles_was_es_gibt(): Promise<string[]> {
	const laden = (l: Record<string, () => Promise<unknown>>) => Promise.all(Object.entries(l).map(async ([datei, holen]) => [weg_von(datei), (await holen()) as { actions?: object }] as const));
	const [wege, seiten] = await Promise.all([laden(import.meta.glob('../src/routes/**/+server.ts')), laden(import.meta.glob('../src/routes/**/+page.server.ts'))]);
	return [
		...Object.keys(import.meta.glob('../src/routes/**/+layout.server.ts')).map((d) => `Rahmen ${weg_von(d)}`),
		...new Set([...Object.keys(import.meta.glob('../src/routes/**/+page.svelte')).map(weg_von), ...seiten.map(([w]) => w)].map((w) => `Seite ${w}`)),
		...wege.flatMap(([w, m]) => Object.keys(m).filter((k) => /^[A-Z]+$|^fallback$/.test(k)).map((k) => `${k} ${w}`)),
		...seiten.flatMap(([w, m]) => Object.keys(m.actions ?? {}).map((a) => `Aktion ${w}?/${a}`))
	];
}
const im_browser_geladen = Object.keys(import.meta.glob('../src/routes/**/+page.ts')).map(weg_von);

/* ------------------------------------------------------------------ */

const browser = im_browser();
let s: Spielhaus;
const leute: Record<string, Benutzer> = {};
const schluessel: Record<string, string> = {};
/** Orte, die erst im Test entstehen. */
const orte: Record<string, string> = {};
const WER_IST: Partial<Record<Wer, string>> = { anzeige: 'wand', kind: 'ida', alles: 'anna' };

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({ LOKALE_KONTEN: true }));
	ingress_konfig_setzen({ anmeldung: 'eingeladen' });
	await leeren();
	s = await spielhaus({ tempo: 0.02, zeit: 'abend', maeher: 'maeht', geraete: [], pflege: true, erlebt: true });
	s.zaehler_anhalten();
	s.film.set('camera.garten', 'schluessel');
	const morgen = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
	s.termine['calendar.muell'] = [{ start: morgen, summary: 'Biotonne' }];
	s.termine['calendar.familie'] = [{ start: morgen, summary: 'Zahnarzt' }];
	s.dazu('calendar.familie', 'off', { friendly_name: 'Familie' }, null);
	s.dazu('person.anna', 'home', { friendly_name: 'Anna', entity_picture: '/api/image/serve/abc/512x512' }, null);
	s.erlebt('switch.kaffeemaschine', [[7200, 'off'], [3600, 'on'], [1800, 'off']]);
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	for (const [name, werte] of Object.entries({ anna: {}, ben: { passwortHash: 'geheimer-hash' }, ida: { rolle: 'kind' }, wand: { rolle: 'anzeige' } } as Record<string, Partial<Benutzer>>)) leute[name] = await person(name.charAt(0).toUpperCase() + name.slice(1), { haBenutzerId: `ha-${name}`, zuletztGesehenAm: new Date(), ...werte });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	const g = einrichtung.geraete as Record<string, object>;
	await einrichtung_laden(JSON.stringify({ ...einrichtung, geraete: { ...g, 'calendar.familie': { sichtbar: true }, 'switch.kaffeemaschine': { ...g['switch.kaffeemaschine'], angaben: { pflege: 1 } }, 'lawn_mower.rasmus': { angaben: { pflege: 1 } }, 'vacuum.robi': { angaben: { pflege: 1 } } } }));
	await einrichtung_laden(JSON.stringify({ einstellungen: { unterwegs: { personen: [{ entity: 'person.anna' }] } } }));
	await kalender_holen();
	await bis(() => !!haus().rasen['lawn_mower.rasmus']?.bahnen.length);

	for (const bereich of ['lesen', 'haushalt'] as const) schluessel[bereich] = (await schluessel_anlegen({ name: 'Prometheus', bereich, von: leute.anna.id })).klartext;
	const bild = { mime: 'image/png', daten: new Uint8Array([1]) };
	await db.insert(benutzerBild).values({ benutzerId: leute.ben.id, ...bild });
	await db.insert(fernsehapp).values({ kennung: 'com.example.app', name: 'App', art: 'breit', ...bild });
	await db.insert(passkey).values({ id: 'x', benutzerId: leute.anna.id, oeffentlich: new Uint8Array([1]), name: 'Annas iPhone' });
	await db.insert(protokoll).values({ benutzerId: leute.ben.id, geraet: 'lock.garagentuer', text: 'Garagentür aufgeschlossen' });
	s.setzen('input_boolean.kameras', 'on');
	await bis(() => haus().geraete['camera.garten'].an === true);
	const um = Math.floor(Date.now() / 1000);
	await festhalten('camera.garten', um);
	const { daten } = await rufen('GET', '/maeher/lawn_mower.rasmus', { ...als('alles', await keks('anna')), daten: 'seite' });
	Object.assign(orte, {
		'/kameras/[id]/moment/[um]/[nr]': `/kameras/camera.garten/moment/${um}/0`,
		'/maeher/[id]/runde/[am]': `/maeher/lawn_mower.rasmus/runde/${daten.runden[0].am}`,
		'/benutzerbild/[id]': `/benutzerbild/${leute.ben.id}`,
		'/rueckblick/film': `/rueckblick/film?tag=${new Date().toISOString().slice(0, 10)}`,
		'/einladung/[token]': `/einladung/${(await einladung_anlegen(leute.anna.id)).token}`,
		'/passwort/[token]': `/passwort/${(await passwort_link_anlegen(leute.ben.id, leute.anna.id)).token}`
	});
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	ingress_konfig_setzen(undefined);
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

/** Jedes Mal frisch angemeldet: Eine der Zeilen meldet ab. Ohne Bestätigung, dann ändert kein leeres Formular etwas an Zugängen. */
const keks = async (name: string) => (await sitzung_anlegen(leute[name].id, 'geheimer-refresh', null)).id;
type Optionen = NonNullable<Parameters<typeof rufen>[2]>;
const als = (wer: Wer, sitzung?: string): Optionen => (sitzung ? { cookies: { hus_sitzung: sitzung } } : wer === 'offen' ? {} : { kopf: { authorization: `Bearer ${schluessel[wer]}` } });
/** Dieselbe Person in der Seitenleiste von Home Assistant. */
const in_ha = (name: string): Optionen => ({
	von: '172.30.32.2',
	herkunft: 'http://ha.test:8123',
	kopf: { 'x-ingress-path': '/api/hassio_ingress/abc', 'x-remote-user-id': `ha-${name}`, 'x-remote-user-name': name, 'x-remote-user-display-name': leute[name].anzeigename, 'x-remote-user-groups': 'system-users', 'x-forwarded-host': 'ha.test:8123', 'x-forwarded-proto': 'http' }
});

type Ergebnis = { status: number; text: string; typ: string };
/** So klingt eine Absage. Formulare melden sie als 400 zurück (lib/server/fehler.ts › als_aktion). */
const ABSAGE = /Nicht angemeldet|Das dürfen nur die Erwachsenen|Ein Bildschirm sieht nur|Die Pflege ist für dich nicht freigegeben/;
const abgewiesen = (r: Ergebnis) => [401, 403].includes(r.status) || (r.status >= 300 && r.status < 400) || ABSAGE.test(r.text);
const erfaehrt = (r: Ergebnis) => (Object.keys(STOFF) as Stoff[]).filter((k) => (k === 'bild' ? /^image\/|mpegurl/.test(r.typ) : STOFF[k].test(r.text)));

/** Der Rahmen ganz oben ist kein eigener Weg. Er läuft mit jeder Seite mit. */
async function rahmen(name: string | null, basis = ''): Promise<{ haus: Haus; benutzer: Benutzer | null }> {
	return (await ganz_oben({ locals: { benutzer: name ? leute[name] : undefined, ingressPfad: basis, herkunft: 'https://hus.test' }, depends: () => {}, cookies: { get: () => undefined }, request: new Request('https://hus.test') } as never)) as never;
}

async function aufrufen(name: string, wer: Wer, o: Optionen): Promise<Ergebnis> {
	const [art, weg] = [name.split(' ')[0], weg_aus(name)];
	const ort = TABELLE[name].ort ?? orte[weg] ?? weg;
	const person = WER_IST[wer] ?? null;
	if (name === 'Rahmen /') return { status: 200, text: JSON.stringify(await rahmen(person)), typ: '' };
	try {
		const r =
			art === 'Aktion' ? await rufen('POST', ort, { aktion: name.split('?/')[1], ...o })
			: art === 'Seite' || art === 'Rahmen' ? await rufen('GET', ort, { daten: art === 'Seite' ? 'seite' : 'rahmen', ...o })
			: await rufen(art, ort, { ...(art === 'GET' ? {} : { body: {} }), ...o });
		const typ = r.kopf.get('content-type') ?? '';
		if (typ.includes('event-stream')) {
			const strom = mithoeren(r.antwort);
			const programm = weg.startsWith('/api/');
			if (programm) {
				s.setzen('lock.garagentuer', 'unlocked');
				await bis(() => haus().geraete['lock.garagentuer'].zu === false);
				await rufen('POST', '/api/v1/schalten', { ...als('haushalt'), body: { id: 'lock.garagentuer', was: 'ab' } });
			}
			await bis(() => strom.ereignisse.some((e) => e.art === (programm ? 'protokoll' : 'haus')));
			await strom.schliessen();
			return { status: r.status, text: JSON.stringify(strom.ereignisse), typ };
		}
		// Manche Seite entscheidet erst im Browser, wer sie sieht (+page.ts). Beim ersten Öffnen läuft das am Server.
		if (art === 'Seite' && r.status === 200 && im_browser_geladen.includes(weg)) {
			const { load } = await browser.laden<{ load: (e: object) => Promise<object> }>(`/src/routes${weg}/+page.ts`);
			const id = ort.split('/').at(-1)!;
			return { status: 200, text: JSON.stringify(await load({ params: { id }, url: new URL(`https://hus.test${ort}`), parent: () => rahmen(person) })), typ };
		}
		return { status: r.status, text: r.daten ? JSON.stringify(r.daten) : /^text|json/.test(typ) ? await r.antwort.text().catch(() => '') : '', typ };
	} catch (e) {
		// `redirect()` und `error()` werfen. Alles andere ist ein Fehler.
		const { status, body } = e as { status?: number; body?: { message?: string } };
		if (!status) throw e;
		return { status, text: body?.message ?? '', typ: '' };
	}
}

async function pruefen(name: string, wer: Wer, o: Optionen, wo: string) {
	const z = TABELLE[name];
	const r = await aufrufen(name, wer, o);
	const erlaubt = z.nur_direkt && o.von ? undefined : (z[wer] ?? z.offen);
	const da = erfaehrt(r);
	const zeig = `${name}, ${wo}: ${r.status} ${r.text.slice(0, 160)}`;
	for (const geheim of NIE) expect(r.text.includes(geheim), `${wo} bekommt „${geheim}“ zu sehen: ${name}`).toBe(false);
	if (erlaubt === undefined) return expect([abgewiesen(r), da], `${zeig}\nsollte abgewiesen werden`).toEqual([true, []]);
	// Wer schon angemeldet ist, landet von der Anmeldung aus gleich in Hus.
	if (z.weiter || !z[wer]) expect(r.status, zeig).toBeLessThan(500);
	else expect([abgewiesen(r), r.status < 500], `${zeig}\nsollte gehen`).toEqual([false, true]);
	expect(da.sort(), `${zeig}\nerfährt etwas anderes, als die Tabelle sagt`).toEqual([...erlaubt].sort());
}

describe('Die Tabelle', () => {
	it('kennt jeden Weg, jede Seite und jede Aktion, und keine, die es nicht mehr gibt', async () => {
		const da = await alles_was_es_gibt();
		expect(da.filter((x) => !(x in TABELLE)), 'fehlt in der Tabelle: Wer darf das, und was erfährt man dort?').toEqual([]);
		expect(Object.keys(TABELLE).filter((x) => !da.includes(x)), 'steht noch in der Tabelle, gibt es aber nicht mehr').toEqual([]);
	});
	it('Gegenprobe: Jeder Stoff kommt irgendwo vor, sonst suchte der Test nach etwas, das es am Spielhaus nicht gibt', () => {
		const vor = new Set(Object.values(TABELLE).flatMap((z) => Object.values(z).flat()));
		expect(Object.keys(STOFF).filter((k) => !vor.has(k as Stoff))).toEqual([]);
	});
});

describe('Wer darf wohin, und was erfährt er dort', () => {
	it.each(Object.keys(TABELLE))('%s', async (name) => {
		for (const wer of ['offen', 'anzeige', 'kind', 'alles', 'lesen', 'haushalt'] as const) {
			const ich = WER_IST[wer];
			await pruefen(name, wer, als(wer, ich && (await keks(ich))), wer);
			if (ich && name !== 'Rahmen /') await pruefen(name, wer, in_ha(ich), `${wer} in Home Assistant`);
		}
	});
});
