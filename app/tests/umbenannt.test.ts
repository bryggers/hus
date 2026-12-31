/**
 * In Home Assistant heißt eine Entity plötzlich anders. Alles, was Hus zu ihr gespeichert hat, zieht mit um, auch wenn es dabei
 * nicht lief, und nichts verliert seinen Schutz: weder „Nur mit Face ID“ noch das Tor, das Home Assistant für einen Rollladen hält.
 */
import { eq, getTableName, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import vorlage from '../werkzeuge/spielhaus.json';
import { standsatz } from '#lib/jetzt';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { geraet_anpassen, leuchten_anpassen } from '#lib/server/anpassen';
import { sitzung_anlegen } from '#lib/server/auth';
import { db, schema } from '#lib/server/db';
import { ablauf, einstellung, fertigMeldung, geraet, raum, zugang, type Benutzer } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { einstellung_lesen } from '#lib/server/einstellung';
import { gibt_einlass, haus, haus_beenden, neu_einlesen, verbinden } from '#lib/server/haus';
import { umgezogen } from '#lib/server/umbenannt';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';

let s: Spielhaus;
let anna: Benutzer;
let erwachsen: string;
let kind: string;
const g = (id: string) => haus().geraete[id];
const post = (body: unknown, id = erwachsen) => rufen('POST', '/schalten', { cookies: { hus_sitzung: id }, body });
const nie = async () => expect.unreachable('Das fragt nicht nach.');
const ja = async () => undefined;
const zeile = async (id: string) => (await db.select().from(geraet).where(eq(geraet.id, id)))[0];
const laden = (d: unknown) => einrichtung_laden(JSON.stringify(d));

/** Alles, was eine Entity nennen kann, dazu, was es davon in der Vorlage schon gibt. */
const [LADEN, OEFFNER] = ['cover.rollladen_4', 'switch.stoerer'];
const HAUS = {
	...vorlage,
	raeume: { ...vorlage.raeume, bad: { rang: 3, temperatur: 'sensor.bad_temperatur', feuchte: 'sensor.bad_feuchte' } },
	geraete: {
		...vorlage.geraete,
		// Beides weiß nur Hus: ein Tor, das dort ein Rollladen ist, und der Türöffner.
		[LADEN]: { name: 'Nebentor', art: 'tor' },
		[OEFFNER]: { sichtbar: true, name: 'Türöffner', angaben: { freigabe: true } },
		'binary_sensor.waschmaschine': { sichtbar: true, art: 'maschine', symbol: 'waschmaschine', angaben: { leistung: 'sensor.waschmaschine_leistung' } },
		'switch.kaffeemaschine': { sichtbar: true, symbol: 'kaffee', angaben: { nur_wenn: 'input_boolean.gaeste', leistung: 'sensor.kaffee_leistung', laeuft: 'binary_sensor.apple_tv_tastatur' } },
		'media_player.apple_tv': { angaben: { oben: { von: 20, bis: 5 } } }
	},
	einstellungen: {
		...vorlage.einstellungen,
		grundriss: { ...vorlage.einstellungen.grundriss, himmel: { norden: 10, wetter: 'weather.forecast_home' } },
		strom: { netz: 'sensor.netz_leistung', sonne: 'sensor.pv_leistung' },
		klingel: { entity: 'binary_sensor.haustuer', bei: 'on', tuer: 'binary_sensor.garagentuer' },
		muell: { entity: 'input_boolean.gaeste', bei: 'off' },
		wetter: 'weather.forecast_home',
		licht: { wohnzimmer: { ecken: [{ name: 'Sofa', regler: [{ lampen: ['light.sofa'] }, { name: 'Lampen', lampen: ['light.stehlampe', 'light.regal'] }] }], ohne: ['light.tv_licht'] } }
	}
};

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	anna = await person('Anna');
	erwachsen = (await sitzung_anlegen(anna.id)).id;
	kind = (await sitzung_anlegen((await person('Ida', { rolle: 'kind' })).id)).id;
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
/** Jeder Test fängt mit demselben Haus an. */
beforeEach(async () => {
	haus_beenden();
	await s?.schliessen();
	s = await spielhaus({ tempo: 0.02, zeit: 'weg', maeher: 'station', wetter: true });
	for (const t of [zugang, einstellung, raum, geraet, ablauf, fertigMeldung]) await db.delete(t);
	await db.execute(sql.raw('truncate table kennung'));
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	await laden(HAUS);
	s.aufrufe.length = 0;
});
/** `tun` geschieht, während Hus aus ist. */
async function waehrend_hus_aus_ist(tun: () => void) {
	haus_beenden();
	await bis(() => s.zaehlen().verbindungen === 0);
	tun();
	await verbinden();
	await bis(() => haus().leitung === 'ja');
}

describe('Heißt eine Entity in Home Assistant anders,', () => {
	const NEU = ['cover.nebentor', 'switch.tueroeffner'] as const;
	async function geschuetzt() {
		expect([g(LADEN), g(OEFFNER)]).toEqual([undefined, undefined]);
		expect([g(NEU[0]), g(NEU[1])]).toMatchObject([{ art: 'tor', name: 'Nebentor' }, { art: 'schalter', name: 'Türöffner', freigabe: true }]);
		// Das Kind öffnete den Rollladen sonst mit einem Tipp.
		for (const auftrag of [{ id: NEU[0], was: 'auf' }, { id: NEU[1], was: 'an' }]) expect(await post(auftrag, kind), auftrag.id).toMatchObject({ status: 400, daten: { fehler: 'Das dürfen nur die Erwachsenen.' } });
		expect((await post({ id: 'raum:wohnzimmer', was: 'pos', wert: 100 }, kind)).status).toBe(200);
		expect(s.aufrufe.flatMap((x) => x.ziel)).not.toContain(NEU[0]);
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: [NEU[1]] });
		await bis(() => gibt_einlass('scene.kino'));
	}
	it('bleibt sie geschützt, während Hus läuft', { timeout: 20_000 }, async () => {
		s.umbenennen(LADEN, NEU[0]);
		s.umbenennen(OEFFNER, NEU[1]);
		await bis(() => !!g(NEU[0]) && !!g(NEU[1]), 6000);
		await geschuetzt();
	});
	it('und auch, wenn Hus dabei nicht lief', async () => {
		await waehrend_hus_aus_ist(() => {
			s.umbenennen(LADEN, NEU[0]);
			s.umbenennen(OEFFNER, NEU[1]);
		});
		await geschuetzt();
	});
	it.each(['switch', 'outlet', undefined])('bleibt ein Türöffner, den Hus nur am Namen erkannt hat, geschützt, auch wenn er danach ganz anders heißt (Klasse %s)', async (device_class) => {
		s.dazu('switch.oeffner', 'off', { friendly_name: 'Türöffner', device_class }, 'flur');
		await neu_einlesen();
		await geraet_anpassen('switch.oeffner', { sichtbar: true }, async () => undefined);
		expect(gibt_einlass('switch.oeffner')).toBe(true);
		s.setzen('switch.oeffner', 'off', { friendly_name: 'Relais 3' });
		await neu_einlesen();
		expect(gibt_einlass('switch.oeffner'), 'nur der Name').toBe(true);
		s.umbenennen('switch.oeffner', 'switch.relais_3');
		await neu_einlesen();
		expect(gibt_einlass('switch.relais_3'), 'auch die Kennung').toBe(true);
		expect((await einstellung_lesen('erkannt')) ?? '', 'und vom alten Namen bleibt nichts').not.toContain('switch.oeffner');
	});
	it('und wer „Nur mit Face ID“ ausschaltet, bei dem bleibt es aus', async () => {
		s.dazu('switch.pumpe', 'off', { friendly_name: 'Pumpe' }, 'garten');
		await neu_einlesen();
		for (const freigabe of [true, false]) await geraet_anpassen('switch.pumpe', { sichtbar: true, freigabe }, async () => undefined);
		expect(gibt_einlass('switch.pumpe')).toBe(false);
	});
	it('zieht alles mit um, was sie nennt: Angaben, Grundriss, Leuchten, Abläufe, Einstellungen', async () => {
		const vorher = JSON.stringify(await einrichtung_ausgeben());
		const genannt = [...new Set(vorher.match(/"(?:binary_sensor|calendar|camera|cover|input_boolean|lawn_mower|light|lock|media_player|scene|script|sensor|switch|weather)\.[a-z0-9_]+"/g))].map((x) => x.slice(1, -1)).filter((id) => s.zustand(id));
		expect(genannt.length).toBeGreaterThan(50);
		const davor = haus();
		const arten = Object.fromEntries(Object.values(davor.geraete).map((x) => [x.id, x.art]));
		await waehrend_hus_aus_ist(() => {
			genannt.forEach((id) => s.umbenennen(id, `${id}_neu`));
			// Die Lampengruppe zieht im Spielhaus nicht von selbst nach.
			s.setzen('light.wohnzimmer_alle', 'on', { entity_id: ['light.esstisch_neu', 'light.stehlampe_neu', 'light.sofa_neu'] });
		});
		const erwartet = genannt.reduce((t, id) => t.replaceAll(`"${id}"`, `"${id}_neu"`), vorher);
		const sortiert = ({ geraete, einstellungen, ...rest }: Awaited<ReturnType<typeof einrichtung_ausgeben>>) => ({ ...rest, einstellungen, geraete: Object.fromEntries(Object.entries(geraete).sort(([a], [b]) => a.localeCompare(b))) });
		expect(sortiert(await einrichtung_ausgeben())).toEqual(sortiert(JSON.parse(erwartet)));
		// Und das Haus ist dasselbe, nur mit anderen Kennungen.
		expect(Object.fromEntries(Object.values(haus().geraete).map((x) => [x.id.replace(/_neu$/, ''), x.art]))).toEqual(arten);
		expect(haus().leuchten.map((l) => l.id.replace(/_neu$/, '')).sort()).toEqual(davor.leuchten.map((l) => l.id).sort());
	});
	it('auch, wer sich welche Maschine meldet', async () => {
		await db.insert(fertigMeldung).values({ benutzerId: anna.id, geraetId: 'binary_sensor.waschmaschine', an: false });
		await waehrend_hus_aus_ist(() => s.umbenennen('binary_sensor.waschmaschine', 'binary_sensor.wama'));
		expect(await db.select().from(fertigMeldung)).toMatchObject([{ geraetId: 'binary_sensor.wama', an: false }]);
	});
	it('auch, was jemand einstellt, während Home Assistant weg ist, und das war bisher nirgends genannt', { timeout: 20_000 }, async () => {
		s.stoerung.startet = true;
		s.abreissen();
		await bis(() => haus().leitung !== 'ja');
		await geraet_anpassen('light.bad', { name: 'Spots' }, nie);
		s.umbenennen('light.bad', 'light.bad_spots');
		s.stoerung.startet = false;
		s.abreissen();
		await bis(() => haus().leitung === 'ja', 15_000);
		expect([g('light.bad_spots')?.name, await zeile('light.bad')]).toEqual(['Spots', undefined]);
	});
	it('auch was eben erst eingestellt wurde', { timeout: 20_000 }, async () => {
		await geraet_anpassen('light.bad', { name: 'Spots' }, nie);
		await leuchten_anpassen({ 'light.bad': { ort: [0.5, 0.5] } }, { von: 'seite', nr: 1 });
		await leuchten_anpassen({ 'light.hwr': { ort: [0.2, 0.2] } }, { von: 'seite', nr: 2 });
		await waehrend_hus_aus_ist(() => {
			s.umbenennen('light.bad', 'light.bad_spots');
			s.umbenennen('light.hwr', 'light.technik');
		});
		expect(g('light.bad_spots').name).toBe('Spots');
		const { leuchten } = (await einrichtung_ausgeben()).einstellungen as { leuchten: Record<string, unknown> };
		expect([leuchten['light.bad_spots'], leuchten['light.technik'], leuchten['light.bad'], leuchten['light.hwr']]).toEqual([{ ort: [0.5, 0.5] }, { ort: [0.2, 0.2] }, undefined, undefined]);
	});
	it('tauschen zwei ihre Namen, tauscht auch alles, was dazu gespeichert ist', async () => {
		await waehrend_hus_aus_ist(() => {
			s.umbenennen('cover.rollladen_3', 'cover.zwischendurch');
			s.umbenennen(LADEN, 'cover.rollladen_3');
			s.umbenennen('cover.zwischendurch', LADEN);
		});
		expect([await zeile('cover.rollladen_3'), await zeile(LADEN)]).toMatchObject([{ art: 'tor', name: 'Nebentor' }, { art: null, name: null, angaben: { tuer: 'sensor.terrassentuer_3' } }]);
		expect([g('cover.rollladen_3').art, g(LADEN).art]).toEqual(['tor', 'rollladen']);
	});
	it('steht dabei, seit wann es so ist, und nicht „seit eben“', { timeout: 20_000 }, async () => {
		const { seit } = g('lock.garagentuer');
		s.umbenennen('lock.garagentuer', 'lock.garage');
		s.setzen('lock.garage', 'locked', {}, Date.now() / 1000);
		await bis(() => !!g('lock.garage'), 6000);
		expect(g('lock.garage')).toMatchObject({ zu: true, seit });
	});
	it('bleibt ein Antrieb ein Tor, auch wenn das nur seine Gruppe wusste und die ihn noch beim alten Namen nennt', async () => {
		const [GRUPPE, LINKS, RECHTS] = ['cover.rollladen_1', 'cover.rollladen_2', 'cover.rollladen_3'];
		s.setzen(GRUPPE, 'closed', { entity_id: [LINKS, RECHTS], device_class: 'garage' });
		await neu_einlesen();
		expect([g(GRUPPE).art, g(LINKS), gibt_einlass(LINKS)]).toEqual(['tor', undefined, true]);
		// So macht es Home Assistant: Der Helfer behält die alte Kennung.
		await waehrend_hus_aus_ist(() => s.umbenennen(LINKS, 'cover.links'));
		expect([g('cover.links').art, g(GRUPPE).art, gibt_einlass(RECHTS)]).toEqual(['tor', 'tor', true]);
		expect(await post({ id: 'cover.links', was: 'auf' }, kind)).toMatchObject({ status: 400 });
	});
	it('und hieß dort schon etwas so, das es nicht mehr gibt, bleibt der Schutz von beiden', async () => {
		// Der neue Antrieb bekommt den Namen des alten, damit in Home Assistant alles weiterläuft.
		s.dazu('cover.antrieb_7', 'closed', { friendly_name: 'Antrieb 7', current_position: 0 }, 'flur');
		await neu_einlesen();
		await geraet_anpassen('cover.antrieb_7', { name: 'Neuer Antrieb' }, nie);
		await waehrend_hus_aus_ist(() => {
			s.entfernen(LADEN);
			s.umbenennen('cover.antrieb_7', LADEN);
		});
		expect(await zeile(LADEN)).toMatchObject({ art: 'tor', name: 'Neuer Antrieb' });
		expect([g(LADEN).art, await zeile('cover.antrieb_7')]).toEqual(['tor', undefined]);
	});
});

describe('Umgezogen wird', () => {
	const wie = (id: string) => ({ 'light.a': 'light.b', 'cover.x': 'cover.y', 'cover.y': 'cover.x' })[id] ?? id;
	it('jede Entity, in welchem Feld sie auch steht, als Wert und als Schlüssel, und sonst nichts', () => {
		const alt = { 'light.a': { ort: [0.1, 0.2] }, neu: { irgendwo: ['cover.x', { id: 'cover.y' }] }, worte: ['a', 'a'], zeilen: ['flur bad', 'flur bad'], text: 'light.a brennt', name: null, zahl: 3, ja: true };
		expect(umgezogen(alt, wie)).toEqual({ ...alt, 'light.a': undefined, 'light.b': { ort: [0.1, 0.2] }, neu: { irgendwo: ['cover.y', { id: 'cover.x' }] } });
	});
	it('auf einen Platz, an dem noch etwas stand, das es nicht mehr gibt: Es gilt, was umzieht, und nichts steht zweimal da', () => {
		expect(umgezogen({ 'light.b': 'davor', 'light.a': 'zieht um' }, wie)).toEqual({ 'light.b': 'zieht um' });
		expect(umgezogen(['light.b', 'light.c', 'light.a'], wie)).toEqual(['light.b', 'light.c']);
	});
	it('in jeder Tabelle, in der eine Entity steht. Kommt eine dazu, fällt es hier auf, bis jemand gesagt hat, ob das für sie gilt', () => {
		const mit = ['ablauf', 'einstellung', 'fertig_meldung', 'geraet', 'kennung', 'raum'];
		// Im Protokoll steht, was damals war.
		const ohne = ['anmeldung', 'api_schluessel', 'benutzer', 'benutzer_bild', 'einladung', 'fernsehapp', 'haushalt', 'passkey', 'passwort_link', 'protokoll', 'push_anmeldung', 'sitzung', 'zugang'];
		expect(Object.values(schema).flatMap((x) => (is(x, PgTable) ? [getTableName(x)] : [])).sort()).toEqual([...mit, ...ohne].sort());
	});
});

describe('Lässt es sich nicht speichern,', () => {
	const NEU = 'cover.nebentor';
	/** Solange `tun` läuft, nimmt die Datenbank zu Geräten nichts an. */
	async function ohne_platz(tun: () => Promise<unknown>) {
		await db.execute(sql.raw(`create or replace function voll() returns trigger language plpgsql as $$ begin raise exception 'No space left on device' using errcode = 'disk_full'; end $$`));
		await db.execute(sql.raw('create trigger voll before insert or update or delete on geraet for each statement execute function voll()'));
		try {
			await tun();
		} finally {
			await db.execute(sql.raw('drop trigger voll on geraet'));
		}
	}
	const umbenannt = () => waehrend_hus_aus_ist(() => s.umbenennen(LADEN, NEU));
	it('bleibt das Tor trotzdem ein Tor, und beim nächsten Mal zieht alles um', async () => {
		await ohne_platz(async () => {
			await umbenannt();
			expect(g(NEU)).toMatchObject({ art: 'tor', name: 'Nebentor' });
			expect(await zeile(NEU)).toBeUndefined();
		});
		await neu_einlesen();
		expect(g(NEU)).toMatchObject({ art: 'tor', name: 'Nebentor' });
		expect([await zeile(NEU), await zeile(LADEN)]).toMatchObject([{ art: 'tor' }, undefined]);
	});
	it.each([
		['während es noch klemmt', (tun: () => Promise<unknown>) => ohne_platz(async () => (await umbenannt(), await tun()))],
		['sobald wieder Platz ist', async (tun: () => Promise<unknown>) => (await ohne_platz(umbenannt), await tun())]
	])('bleibt es das auch, wenn jemand eine Leuchte verschiebt, %s', async (_, dabei) => {
		await dabei(() => leuchten_anpassen({ 'light.bad': { ort: [0.5, 0.5] } }, { von: 'seite', nr: 7 }));
		await neu_einlesen();
		expect(g(NEU)).toMatchObject({ art: 'tor', name: 'Nebentor' });
		expect(await post({ id: NEU, was: 'pos', wert: 100 }, kind)).toMatchObject({ status: 400 });
		expect(s.aufrufe.filter((x) => x.domain === 'cover')).toEqual([]);
	});
	it('versucht Hus es jede Minute wieder, auch wenn sich in Home Assistant nichts mehr tut', async () => {
		await ohne_platz(umbenannt);
		expect(await zeile(NEU)).toBeUndefined();
		await new Promise((f) => setTimeout(f, 60_000));
		await bis(async () => !!(await zeile(NEU)));
	});
	it('und ändert jemand gleich danach etwas daran, gilt das und nicht, was noch unter dem alten Namen steht', async () => {
		await ohne_platz(umbenannt);
		await geraet_anpassen(NEU, { name: 'Hoftor' }, nie);
		expect([g(NEU), await zeile(NEU), await zeile(LADEN)]).toMatchObject([{ art: 'tor', name: 'Hoftor' }, { art: 'tor', name: 'Hoftor' }, undefined]);
	});
});

describe('Ändert jemand etwas, während Hus gerade umzieht,', () => {
	it('gilt es danach auch, oder er erfährt, dass es das unter diesem Namen nicht mehr gibt', { timeout: 20_000 }, async () => {
		const [ALT, NEU] = [OEFFNER, 'switch.relais_3'];
		await geraet_anpassen(ALT, { freigabe: false }, ja);
		s.umbenennen(ALT, NEU);
		/** Genau zwischen dem Umzug und dem neuen Haus: Dazwischen fragt Hus nach dem Strom. */
		const antwort = new Promise<string>((f) => (s.stoerung.bei = { frage: 'energy/get_prefs', tun: () => void geraet_anpassen(ALT, { freigabe: true }, nie).then(() => f('gesichert'), (e: Error) => f(e.message)) }));
		await neu_einlesen();
		expect([await antwort, gibt_einlass(NEU), await zeile(ALT)]).toEqual(['Dieses Gerät gibt es in Home Assistant nicht mehr.', false, undefined]);
		// Mit dem neuen Namen geht es.
		await geraet_anpassen(NEU, { freigabe: true }, nie);
		expect(gibt_einlass(NEU)).toBe(true);
	});
	it('auch an etwas, das bisher nirgends stand, und Home Assistant nennt es schon anders', { timeout: 20_000 }, async () => {
		s.dazu('switch.summer', 'off', { friendly_name: 'Relais 5' }, 'flur');
		await neu_einlesen();
		s.umbenennen('switch.summer', 'switch.relais_5');
		// Hus liest neu ein, während es das noch speichert.
		const gesichert = geraet_anpassen('switch.summer', { freigabe: true }, nie);
		await new Promise((f) => setImmediate(f));
		await neu_einlesen();
		await gesichert;
		expect([gibt_einlass('switch.relais_5'), await zeile('switch.summer')]).toEqual([true, undefined]);
	});
	it('und eine verschobene Leuchte bleibt, wo sie ist', async () => {
		await leuchten_anpassen({ 'light.bad': { ort: [0.5, 0.5] } }, { von: 'seite', nr: 11 });
		s.umbenennen('light.bad', 'light.bad_neu');
		const antwort = new Promise<void>((f) => (s.stoerung.bei = { frage: 'energy/get_prefs', tun: () => void leuchten_anpassen({ 'light.flur': { ort: [0.1, 0.1] } }, { von: 'seite', nr: 12 }).then(() => f(), () => f()) }));
		await neu_einlesen();
		await antwort;
		const { leuchten } = (await einrichtung_ausgeben()).einstellungen as { leuchten: Record<string, unknown> };
		expect([leuchten['light.bad_neu'], leuchten['light.flur'], leuchten['light.bad']]).toEqual([{ ort: [0.5, 0.5] }, { ort: [0.1, 0.1] }, undefined]);
	});
});

describe('Bekommt ein neuer Kontakt den Namen eines alten,', () => {
	const [HAUSTUER, NEU] = ['binary_sensor.haustuer', 'binary_sensor.kontakt_7'];
	const satz = () => standsatz(haus()).map((x) => x.text).join('');
	const neuer = (id: string) => s.dazu(id, 'on', { friendly_name: 'Haustür', device_class: 'door' }, 'flur');
	const ALT: [string, Record<string, unknown>, Record<string, unknown>?][] = [
		['ausgeblendet', { sichtbar: false }],
		['eine Innentür', { name: 'Haustür', angaben: { innen: true } }],
		['in einem Raum, den Hus nicht zeigt', { raum: 'dachboden' }, { dachboden: { sichtbar: false } }]
	];
	beforeEach(async () => {
		// In der Vorlage ist sie die Tür zur Klingel, das bleibt.
		await laden({ geraete: { [HAUSTUER]: null, 'binary_sensor.badtuer': { angaben: { innen: true } } } });
		s.setzen(LADEN, 'closed', { current_position: 0 });
		await bis(() => satz().includes('Alles zu'));
	});
	it.each(ALT)('zählt er für „Alles zu“, auch wenn der alte es nicht tat: %s', async (_, alt, raeume = {}) => {
		await laden({ raeume, geraete: { [HAUSTUER]: alt } });
		await waehrend_hus_aus_ist(() => {
			s.entfernen(HAUSTUER);
			neuer(HAUSTUER);
		});
		expect(satz()).toContain('Haustür offen');
		// Sagt danach jemand, dass es eine Innentür ist, bleibt sie das.
		await geraet_anpassen(HAUSTUER, { innen: true }, ja);
		await neu_einlesen();
		expect(satz()).toContain('Alles zu');
	});
	it.each(ALT)('und auch, wenn er vorher schon da war und in Hus einen Namen hat: %s', async (_, alt, raeume = {}) => {
		await laden({ raeume, geraete: { [HAUSTUER]: alt } });
		neuer(NEU);
		await neu_einlesen();
		await geraet_anpassen(NEU, { name: 'Vordertür' }, nie);
		expect(satz()).toContain('Vordertür Flur offen');
		await waehrend_hus_aus_ist(() => {
			s.entfernen(HAUSTUER);
			s.umbenennen(NEU, HAUSTUER);
		});
		expect(satz()).toContain('Vordertür Flur offen');
		expect(await zeile(HAUSTUER)).toMatchObject({ name: 'Vordertür', sichtbar: null, raum: null, angaben: null });
	});
	it('ein neues Schloss oder Tor ist zu sehen, ein Rollladen bleibt ausgeblendet, und was sonst dazu gespeichert ist, gilt weiter', async () => {
		const [SCHLOSS, TOR, ROLLO] = ['lock.garagentuer', 'cover.garagentor', 'cover.rollladen_3'];
		await laden({ geraete: { [SCHLOSS]: { sichtbar: false, name: 'Seitentür', angaben: { tuer: 'binary_sensor.garagentuer', nur_weg: true } }, [TOR]: { sichtbar: false, name: 'Einfahrt' }, [ROLLO]: { sichtbar: false, name: 'Rollo Süd' } } });
		expect([g(SCHLOSS), g(TOR), g(ROLLO)]).toEqual([undefined, undefined, undefined]);
		await waehrend_hus_aus_ist(() => {
			for (const id of [SCHLOSS, TOR, ROLLO]) s.entfernen(id);
			s.dazu(SCHLOSS, 'unlocked', { friendly_name: 'Nuki' }, 'garage');
			s.dazu(TOR, 'open', { friendly_name: 'Motor 2', current_position: 100 }, 'garage');
			s.dazu(ROLLO, 'open', { friendly_name: 'Motor', device_class: 'shutter', current_position: 100 }, 'wohnzimmer');
		});
		expect([g(SCHLOSS), g(TOR)]).toMatchObject([{ name: 'Seitentür', kontakt: { stand: 'zu' } }, { art: 'tor', name: 'Einfahrt', stand: 'offen' }]);
		expect((await zeile(SCHLOSS)).angaben).toMatchObject({ tuer: 'binary_sensor.garagentuer', nur_weg: true });
		expect([g(ROLLO), await zeile(ROLLO)]).toMatchObject([undefined, { sichtbar: false, name: 'Rollo Süd' }]);
	});
	it('ist es derselbe und hieß nur zwischendurch anders, bleibt er, was er war', async () => {
		await laden({ geraete: { [HAUSTUER]: { sichtbar: false } } });
		await waehrend_hus_aus_ist(() => s.umbenennen(HAUSTUER, NEU));
		await waehrend_hus_aus_ist(() => s.umbenennen(NEU, HAUSTUER));
		expect(await zeile(HAUSTUER)).toMatchObject({ sichtbar: false });
	});
});

describe('Ist ein Tor in Home Assistant weg und am selben Gerät etwas Neues,', () => {
	const [ALT, NEU, DANEBEN] = ['cover.antrieb', 'cover.antrieb_2', 'cover.antrieb_kanal_2'];
	const dazu = (id: string, geraet = 'd_antrieb', platform = 'mqtt') => {
		s.dazu(id, 'closed', { friendly_name: id.slice(6), current_position: 0 }, 'flur', platform);
		s.an_geraet(id, geraet);
	};
	beforeEach(async () => {
		dazu(ALT);
		dazu(DANEBEN);
		await laden({ geraete: { [ALT]: { art: 'tor' } } });
		await neu_einlesen();
		expect([g(ALT).art, g(DANEBEN).art]).toEqual(['tor', 'rollladen']);
	});
	it('ist das Neue ein Tor, bis jemand etwas anderes sagt. Was daneben schon da war, bleibt, was es ist', async () => {
		await waehrend_hus_aus_ist(() => {
			s.entfernen(ALT);
			dazu(NEU);
		});
		expect([g(NEU).art, g(DANEBEN).art, await zeile(NEU)]).toMatchObject(['tor', 'rollladen', { art: 'tor' }]);
		expect(console.warn).toHaveBeenCalledWith('Hus: cover.antrieb_2 ist an die Stelle von cover.antrieb getreten, und das ging nur mit Passkey. Das gilt weiter.');
		await laden({ geraete: { [NEU]: { art: 'rollladen' } } });
		await neu_einlesen();
		expect(g(NEU).art).toBe('rollladen');
	});
	it('auch wenn das alte dort noch als Karteileiche steht', async () => {
		await waehrend_hus_aus_ist(() => {
			s.setzen(ALT, 'unavailable', { restored: true });
			dazu(NEU);
		});
		expect(g(NEU).art).toBe('tor');
	});
	it('und auch, wenn nur Home Assistant wusste, dass es ein Tor ist', async () => {
		s.setzen('cover.garagentor', 'closed', { device_class: 'garage' });
		dazu('cover.halle', 'd_halle');
		s.setzen('cover.halle', 'closed', { device_class: 'gate' });
		await neu_einlesen();
		expect(g('cover.halle').art).toBe('tor');
		await waehrend_hus_aus_ist(() => {
			s.entfernen('cover.halle');
			// Dieselbe Kennung, aber neu angelegt, und die Klasse ist dabei verloren gegangen.
			dazu('cover.halle', 'd_halle_neu');
		});
		expect(g('cover.halle').art).toBe('tor');
	});
	it('sagt Home Assistant beim Neuen selbst, dass es ein Tor ist, trägt Hus dazu nichts ein', async () => {
		await waehrend_hus_aus_ist(() => {
			s.entfernen(ALT);
			dazu(NEU);
			s.setzen(NEU, 'closed', { device_class: 'garage' });
		});
		expect([g(NEU).art, await zeile(NEU)]).toEqual(['tor', undefined]);
	});
	it('macht jemand in Home Assistant aus einer Garage einen Rollladen und benennt ihn dabei um, gilt das', async () => {
		s.setzen(DANEBEN, 'closed', { device_class: 'garage' });
		await neu_einlesen();
		expect(g(DANEBEN).art).toBe('tor');
		await waehrend_hus_aus_ist(() => {
			s.umbenennen(DANEBEN, 'cover.rollo');
			s.setzen('cover.rollo', 'closed', { device_class: 'shutter' });
		});
		expect(g('cover.rollo').art).toBe('rollladen');
	});
	it('fehlt dabei nur die Klasse, hat niemand gesagt, dass es kein Tor mehr ist', async () => {
		s.setzen(DANEBEN, 'closed', { device_class: 'garage' });
		await neu_einlesen();
		await waehrend_hus_aus_ist(() => {
			s.umbenennen(DANEBEN, 'cover.halle');
			s.setzen('cover.halle', 'closed', { device_class: undefined });
		});
		expect([g('cover.halle').art, await zeile('cover.halle')]).toMatchObject(['tor', { art: 'tor' }]);
	});
	it('an einem anderen Gerät oder aus einer anderen Integration ist ein Rollladen einer', async () => {
		await waehrend_hus_aus_ist(() => {
			s.entfernen(ALT);
			dazu('cover.anderswo', 'd_anderswo');
			dazu('cover.fremd', 'd_antrieb', 'demo');
		});
		expect([g('cover.anderswo').art, g('cover.fremd').art]).toEqual(['rollladen', 'rollladen']);
	});
	it('solange das alte noch da ist, auch', async () => {
		dazu(NEU);
		await neu_einlesen();
		expect(g(NEU).art).toBe('rollladen');
	});
	it('und auch, wenn nach einem Neustart von Home Assistant erst der Rollladen und dann das Tor wiederkommt', async () => {
		await waehrend_hus_aus_ist(() => {
			for (const id of [ALT, DANEBEN]) s.setzen(id, 'unavailable', { restored: true });
		});
		await waehrend_hus_aus_ist(() => s.setzen(DANEBEN, 'closed', { restored: undefined }));
		expect(g(DANEBEN).art).toBe('rollladen');
		s.setzen(ALT, 'closed', { restored: undefined });
		await neu_einlesen();
		expect([g(ALT).art, g(DANEBEN).art]).toEqual(['tor', 'rollladen']);
	});
	it('ein Schalter, der nur mit Face ID ging, vererbt das genauso', async () => {
		const dazu = (id: string, name: string) => {
			s.dazu(id, 'off', { friendly_name: name }, 'flur', 'mqtt');
			s.an_geraet(id, 'd_relais');
		};
		dazu('switch.relais', 'Relais');
		dazu('switch.relais_licht', 'Relais Licht');
		await laden({ geraete: { 'switch.relais': { angaben: { freigabe: true } } } });
		await neu_einlesen();
		await waehrend_hus_aus_ist(() => {
			s.entfernen('switch.relais');
			dazu('switch.relais_2', 'Relais');
		});
		expect([gibt_einlass('switch.relais_2'), gibt_einlass('switch.relais_licht')]).toEqual([true, false]);
	});
	it('was neben so einem Schalter hing, bleibt auch dann, was es war, wenn der weg ist und Hus noch oft nachliest', async () => {
		const dazu = (id: string, name: string) => {
			s.dazu(id, 'off', { friendly_name: name }, 'flur', 'mqtt');
			s.an_geraet(id, 'd_relais');
		};
		dazu('switch.relais', 'Relais');
		dazu('switch.relais_licht', 'Relais Licht');
		await laden({ geraete: { 'switch.relais': { angaben: { freigabe: true } } } });
		await neu_einlesen();
		s.entfernen('switch.relais');
		for (let i = 0; i < 3; i++) {
			await neu_einlesen();
			expect([gibt_einlass('switch.relais_licht'), await zeile('switch.relais_licht')], `nach ${i + 1}-mal`).toEqual([false, undefined]);
		}
		// Kommt der Nachfolger erst jetzt, erbt nur er.
		dazu('switch.relais_2', 'Relais');
		await neu_einlesen();
		expect([gibt_einlass('switch.relais_2'), gibt_einlass('switch.relais_licht')]).toEqual([true, false]);
	});
});

describe('Sagt in Home Assistant nichts mehr, dass etwas ein Tor ist,', () => {
	const [GRUPPE, LINKS, RECHTS] = ['cover.rollladen_1', 'cover.rollladen_2', 'cover.rollladen_3'];
	const arten = (...ids: string[]) => ids.map((id) => g(id)?.art);
	const WANN: [string, (tun: () => void) => Promise<void>][] = [['während Hus läuft', async (tun) => (tun(), await neu_einlesen())], ['während es aus ist', waehrend_hus_aus_ist]];
	/** Eine Halle, die Home Assistant selbst Garage nennt. */
	const HALLE = 'cover.halle';
	beforeEach(async () => {
		s.setzen(GRUPPE, 'closed', { entity_id: [LINKS, RECHTS], device_class: 'garage' });
		s.dazu(HALLE, 'closed', { friendly_name: 'Halle', device_class: 'garage', current_position: 0 }, 'flur');
		await neu_einlesen();
		expect(arten(GRUPPE, LINKS, RECHTS, HALLE)).toEqual(['tor', undefined, undefined, 'tor']);
		await db.delete(geraet).where(eq(geraet.id, RECHTS));
	});
	it.each(WANN)('bleibt es hier eins: Die Gruppe, die es als Einzige wusste, ist gelöscht, %s', async (_, dabei) => {
		await dabei(() => s.entfernen(GRUPPE));
		expect(arten(LINKS, RECHTS)).toEqual(['tor', 'tor']);
		expect(await post({ id: LINKS, was: 'auf' }, kind)).toMatchObject({ status: 400, daten: { fehler: 'Das dürfen nur die Erwachsenen.' } });
		expect(console.warn).toHaveBeenCalledWith('Hus: Dass cover.rollladen_2 ein Tor ist, sagt in Home Assistant nichts mehr. Hier bleibt es eins, bis jemand etwas anderes einstellt.');
		// Und das sagt es nur einmal.
		vi.mocked(console.warn).mockClear();
		await neu_einlesen();
		expect(console.warn).not.toHaveBeenCalled();
	});
	it('Die Gruppe ist neu angelegt und hat keine Klasse mehr', async () => {
		await waehrend_hus_aus_ist(() => {
			s.entfernen(GRUPPE);
			s.dazu('cover.beide', 'closed', { friendly_name: 'Beide', entity_id: [LINKS, RECHTS] }, 'flur');
		});
		expect(['cover.beide', LINKS, RECHTS].map((id) => gibt_einlass(id))).toEqual([true, true, true]);
	});
	it.each(WANN)('Seine Klasse fehlt plötzlich, %s', async (_, dabei) => {
		await dabei(() => s.setzen(HALLE, 'closed', { device_class: undefined }));
		expect([g(HALLE).art, await zeile(HALLE)]).toMatchObject(['tor', { art: 'tor' }]);
	});
	it('Nennt es ihn jetzt anders, gilt das', async () => {
		s.setzen(HALLE, 'closed', { device_class: 'shutter' });
		await neu_einlesen();
		expect([g(HALLE).art, await zeile(HALLE)]).toEqual(['rollladen', undefined]);
	});
	it('Hat hier jemand gesagt, dass es ein Rollladen ist, gilt das auch', async () => {
		await laden({ geraete: { [LINKS]: { art: 'rollladen' } } });
		s.entfernen(GRUPPE);
		await neu_einlesen();
		await neu_einlesen();
		expect(arten(LINKS, RECHTS)).toEqual(['rollladen', 'tor']);
	});
	it('Eine Gruppe, in der nur ein Tor steckte, ist ohne es wieder eine aus Rollläden', async () => {
		s.dazu('cover.alle', 'closed', { friendly_name: 'Alle', entity_id: ['cover.motor_a', 'cover.motor_b', HALLE] }, 'flur');
		for (const id of ['cover.motor_a', 'cover.motor_b']) s.dazu(id, 'closed', { friendly_name: id.slice(6) }, 'flur');
		await neu_einlesen();
		expect(gibt_einlass('cover.alle')).toBe(true);
		s.setzen('cover.alle', 'closed', { entity_id: ['cover.motor_a', 'cover.motor_b'] });
		await neu_einlesen();
		expect([gibt_einlass('cover.alle'), ...arten('cover.motor_a', 'cover.motor_b')]).toEqual([false, 'rollladen', 'rollladen']);
	});
	it('Fällt mit allen Antrieben auch die Gruppe aus, wartet Hus, bis sie wieder da sind', async () => {
		const stumm = { entity_id: undefined, device_class: undefined };
		await waehrend_hus_aus_ist(() => [GRUPPE, LINKS, RECHTS].forEach((id) => s.setzen(id, 'unavailable', stumm)));
		await neu_einlesen();
		expect((await zeile(LINKS)).art).toBeNull();
		for (const id of [LINKS, RECHTS]) s.setzen(id, 'closed');
		s.setzen(GRUPPE, 'closed', { entity_id: [LINKS, RECHTS], device_class: 'garage' });
		await neu_einlesen();
		expect(arten(GRUPPE, LINKS, RECHTS)).toEqual(['tor', undefined, undefined]);
		// Kommen die Antriebe zurück und die Gruppe nicht, sind sie Tore.
		await waehrend_hus_aus_ist(() => [GRUPPE, LINKS, RECHTS].forEach((id) => s.setzen(id, 'unavailable', stumm)));
		await waehrend_hus_aus_ist(() => (s.entfernen(GRUPPE), [LINKS, RECHTS].forEach((id) => s.setzen(id, 'closed'))));
		expect(arten(LINKS, RECHTS)).toEqual(['tor', 'tor']);
	});
	it('Nimmt es jemand hier wieder heraus, ist es keins mehr, und auch beim nächsten Einlesen nicht', async () => {
		s.setzen(HALLE, 'closed', { device_class: undefined });
		await neu_einlesen();
		expect(g(HALLE).art).toBe('tor');
		await laden({ geraete: { [HALLE]: null } });
		for (let i = 0; i < 2; i++) {
			expect(g(HALLE).art).toBe('rollladen');
			await neu_einlesen();
		}
		// Genauso, was nur hier ein Tor war.
		expect(g(LADEN).art).toBe('tor');
		await laden({ geraete: { [LADEN]: null } });
		await neu_einlesen();
		expect(g(LADEN).art).toBe('rollladen');
	});
});

describe('Was Hus sich merkt', () => {
	const gemerkt = async () => ((await db.execute(sql.raw('select id from kennung order by id'))) as unknown as { rows: { id: string }[] }).rows.map((x) => x.id);
	it('ist nur, was es irgendwo nennt, und jeder Antrieb', async () => {
		const l = await gemerkt();
		expect(l).toEqual(expect.arrayContaining(['binary_sensor.haustuer', 'cover.garagentor', 'cover.rollladen_1', 'light.sofa', 'script.gute_nacht', 'sensor.kombi_tank', 'lawn_mower.rasmus']));
		expect(l).not.toContain('light.bad');
		expect(l).not.toContain('person.anna');
		await geraet_anpassen('light.bad', { name: 'Spots' }, nie);
		expect(await gemerkt()).toContain('light.bad');
		await db.delete(geraet).where(eq(geraet.id, 'light.bad'));
		await neu_einlesen();
		expect(await gemerkt()).not.toContain('light.bad');
	});
	it('ändert beim ersten Mal nichts: Vorher wusste es keine Nummern', async () => {
		const vorher = await einrichtung_ausgeben();
		await db.execute(sql.raw('truncate table kennung'));
		await waehrend_hus_aus_ist(() => undefined);
		expect(await einrichtung_ausgeben()).toEqual(vorher);
		expect((await gemerkt()).length).toBeGreaterThan(50);
	});
	it('bleibt auch, solange ein Gerät fort ist: Kommt es unter anderem Namen wieder, gehört alles noch ihm', async () => {
		await db.update(geraet).set({ angaben: { lang: 'Hintertor' } }).where(eq(geraet.id, LADEN));
		await waehrend_hus_aus_ist(() => s.entfernen(LADEN));
		expect(g(LADEN)).toBeUndefined();
		await waehrend_hus_aus_ist(() => {
			s.wieder(LADEN);
			s.umbenennen(LADEN, 'cover.hinten');
		});
		expect(g('cover.hinten')).toMatchObject({ art: 'tor', lang: 'Hintertor' });
	});
});
