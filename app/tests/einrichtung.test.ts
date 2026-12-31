/** Einrichtung sichern, laden und Abläufe bearbeiten. Was nicht passt, wird ganz abgelehnt, nie halb. */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import vorlage from '../werkzeuge/spielhaus.json';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { ablauf, anmeldung, einstellung, geraet, raum, sitzung, zugang } from '#lib/server/db/schema';
import { geraet_anpassen } from '#lib/server/anpassen';
import { ablauf_hoch, ablauf_loeschen, ablauf_sichern, ablaeufe_lesen, einrichtung_ansehen, einrichtung_ausgeben, einrichtung_laden, einrichtung_zuruecknehmen } from '#lib/server/einrichtung';
import { haus, haus_beenden, neu_bauen, verbinden, wetter } from '#lib/server/haus';
import { vorschau } from '#lib/server/vorschau';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';

vi.mock('#lib/server/vorschau', { spy: true });

let s: Spielhaus;
const laden = (d: unknown) => einrichtung_laden(JSON.stringify(d));
const titel = (l: { titel: string }[]) => l.map((p) => p.titel.replaceAll('\u00a0', ' '));
const zeilen = (l: { titel: string; neben: string }[]) => l.map((p) => `${p.titel}: ${p.neben}`.replaceAll('\u00a0', ' '));

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ tempo: 0.02 });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
beforeEach(async () => {
	for (const t of [raum, geraet, ablauf, einstellung]) await db.delete(t);
});

describe('Datei', () => {
	it('nennt vor dem Laden jeden Regner, den die neue Liste ersetzt', async () => {
		const regner = { id: 'beet', modell: 't380', raum: 'garten', ort: [0.2, 0.3], richtung: 90, form: 'kreis', weit: 7, winkel: 180 };
		await laden({ einstellungen: { regner: [regner] } });
		const v = await einrichtung_ansehen(JSON.stringify({ einstellungen: { regner: [{ ...regner, id: 'rasen' }] } }));
		expect(titel(v.weg)).toEqual(['Regner beet']);
		expect(haus().regner).toEqual([regner]);
	});
	it('laden und wieder sichern ergibt dasselbe, und das Haus kennt es sofort', async () => {
		// Der Mäher ist in diesem Spielhaus nicht dabei.
		const r = await laden(vorlage);
		expect([titel(r.anders), r.weg, r.fremd]).toEqual([['8 Räume', '22 Geräte', '1 Ablauf', 'Grundriss Unten', 'Grundriss Oben', 'Grundriss Draußen', '18 Leuchten', '2 Einstellungen'], [], [{ was: 'Entity', id: 'lawn_mower.rasmus' }]]);
		const aus = await einrichtung_ausgeben();
		expect(aus.raeume).toEqual(vorlage.raeume);
		expect(aus.geraete).toEqual(vorlage.geraete);
		expect(aus.ablaeufe[0]).toMatchObject(vorlage.ablaeufe[0]);
		expect(aus.einstellungen).toEqual(vorlage.einstellungen);
		expect(haus().geraete['cover.garagentor'].lang).toBe('Garagentor');
		expect(haus().ablaeufe.map((a) => a.id)).toEqual(['gute-nacht']);
		expect(await laden(aus)).toMatchObject({ anders: [], weg: [], nr: null });
		expect(await einrichtung_ausgeben()).toEqual(aus);
	});
	it('setzt den HomePod nur in sein Zimmer und findet wieder selbst einen Platz', async () => {
		await laden(vorlage);
		const id = 'media_player.kueche';
		const setzen = (platz: unknown, wer = id) => geraet_anpassen(wer, { platz }, async () => {});
		await setzen([9, 5]);
		expect(haus().geraete[id].platz).toEqual([9, 5]);
		await expect(setzen([1, 2])).rejects.toThrow('außerhalb');
		await expect(setzen([9, 5], 'light.kueche_decke')).rejects.toThrow('Nur ein HomePod');
		expect((await einrichtung_ausgeben()).geraete[id].angaben).toMatchObject({ platz: [9, 5] });
		await setzen(null);
		expect(haus().geraete[id].platz).toBeUndefined();
	});
	it('sichert den Radius unabhängig vom Platz, prüft die Grenzen und nimmt den Standardwert zurück', async () => {
		await laden(vorlage);
		const id = 'media_player.kueche';
		const stellen = (radius: number, wer = id) => geraet_anpassen(wer, { radius }, async () => {});
		for (const r of [0.5, 3.7, 6]) {
			await stellen(r);
			expect(haus().geraete[id].radius).toBe(r);
		}
		for (const r of [NaN, 0.4, 2.15, 6.1]) await expect(stellen(r)).rejects.toThrow('Radius');
		await expect(stellen(3, 'light.kueche_decke')).rejects.toThrow('Radius');
		await laden(await einrichtung_ausgeben());
		expect(haus().geraete[id].radius).toBe(6);
		await stellen(2.5);
		expect(haus().geraete[id].radius).toBeUndefined();
		expect(haus().geraete[id].platz).toEqual(vorlage.geraete[id].angaben.platz);
	});
	it('behält beim Umzug des HomePods den Radius und die Zuordnung zu Music Assistant', async () => {
		await laden(vorlage);
		const id = 'media_player.bad';
		await geraet_anpassen(id, { raum: 'kueche' }, async () => {});
		expect((await einrichtung_ausgeben()).geraete[id].angaben).toEqual({ musik_assistant: 'media_player.radio_bad', radius: 1.8 });
		expect(haus().geraete[id].raum).toBe('kueche');
	});
	it('nicht Genanntes bleibt stehen: Ein Name am Schloss nimmt ihm nicht die Tür, die Himmelsrichtung nicht den Plan', async () => {
		await laden(vorlage);
		await laden({ raeume: { bad: { name: 'Badezimmer' } }, geraete: { 'lock.garagentuer': { name: 'Garagenschloss', symbol: 'schloss' } }, einstellungen: { grundriss: { himmel: { norden: 12 } }, leuchten: { 'light.esstisch': { ort: [0.2, 0.2] } } } });
		const { raeume, geraete, einstellungen } = await einrichtung_ausgeben();
		expect(raeume).toEqual({ ...vorlage.raeume, bad: { rang: 3, name: 'Badezimmer' } });
		expect(geraete['lock.garagentuer']).toEqual({ name: 'Garagenschloss', symbol: 'schloss', angaben: { lang: 'Garagentür', tuer: 'binary_sensor.garagentuer' } });
		expect(einstellungen).toEqual({ ...vorlage.einstellungen, grundriss: { ...vorlage.einstellungen.grundriss, himmel: { norden: 12 } }, leuchten: { ...vorlage.einstellungen.leuchten, 'light.esstisch': { ort: [0.2, 0.2] } } });
		expect(haus().geraete['lock.garagentuer'].tuer).toBe('binary_sensor.garagentuer');
	});
	it.each<[string, string, object, string[], string[]]>([
		['nur Möbel', 'eg', { moebel: [['sofa', 3, 6.5, 2.2, 0.9, 's']] }, ['Grundriss Unten: Möbel'], ['Grundriss Unten: 20 Möbel']],
		['keine Türen mehr', 'eg', { tueren: null }, [], ['Grundriss Unten: 4 Türen (darunter Haustür)']],
		['nur, wo der Mäher fährt', 'draussen', { maeher: [{ id: 'lawn_mower.rasmus', ort: [1, 1], drehung: 90 }] }, ['Grundriss Draußen: Mähroboter'], []]
	])('eine Etage ohne ihre Räume: %s. Alles andere darauf bleibt', async (_, id, etage, anders, weg) => {
		await laden(vorlage);
		const datei = { einstellungen: { grundriss: { etagen: { [id]: etage } } } };
		const v = await einrichtung_ansehen(JSON.stringify(datei));
		expect([zeilen(v.anders), zeilen(v.weg)]).toEqual([anders, weg]);
		const { nr } = await laden(datei);
		const vorher = vorlage.einstellungen.grundriss.etagen as Record<string, object>;
		expect(haus().grundriss!.etagen).toEqual({ ...vorher, [id]: JSON.parse(JSON.stringify({ ...vorher[id], ...etage }, (_, w) => w ?? undefined)) });
		expect(await einrichtung_zuruecknehmen(nr!)).toEqual({ blieb: 0 });
		expect(haus().grundriss!.etagen).toEqual(vorher);
	});
	it('scheitert die Vorschau, ist auch nichts geschrieben: Sonst gälte etwas, das niemand zurücknehmen kann', async () => {
		vi.mocked(vorschau).mockImplementationOnce(() => { throw new Error('kaputt'); });
		await expect(laden({ raeume: { bad: { name: 'Neu' } } })).rejects.toThrow('kaputt');
		expect(await db.select().from(raum)).toEqual([]);
	});
	it('null nimmt etwas wieder heraus, und es gilt sofort', async () => {
		await laden({
			raeume: { bad: { name: 'Badezimmer' }, ida: { gross: true } },
			geraete: { 'cover.rollladen_1': { art: 'tor' }, 'light.flur': { name: 'Diele' } },
			einstellungen: { auto: { entity: 'sensor.kombi_tank', name: 'Kombi' }, klingel: { entity: 'input_boolean.gaeste' }, muell: { entity: 'input_boolean.gaeste' }, grundriss: { etagen: { og: { zeilen: ['ida flur_oben bad'] } } }, rollladen_mitte: '40' }
		});
		expect([haus().auto?.name, haus().grundriss === null, haus().geraete['cover.rollladen_1'].art]).toEqual(['Kombi', false, 'tor']);
		const r = await laden({ raeume: { bad: null, garage: null }, geraete: { 'cover.rollladen_1': null }, einstellungen: { auto: null, klingel: null, muell: null, grundriss: null } });
		// Den Eintrag für die Garage gab es nicht.
		expect([r.anders, titel(r.weg), r.fremd]).toEqual([[], ['Raum Badezimmer', 'Rollladen 1 Wohnzimmer', 'Grundriss', 'Auto', 'Klingel', 'Müll'], []]);
		expect(await einrichtung_ausgeben()).toEqual({ raeume: { ida: { gross: true } }, geraete: { 'light.flur': { name: 'Diele' } }, ablaeufe: [], einstellungen: { rollladen_mitte: '40' } });
		expect([haus().auto, haus().grundriss, haus().muell_draussen, haus().geraete['cover.rollladen_1'].art, haus().raeume.find((x) => x.id === 'bad')!.name]).toEqual([null, null, false, 'rollladen', 'Bad']);
	});
	it('ein Kalender zeigt gleich seinen nächsten Termin, und nach dem neuen Wetter fragt Hus auch gleich: Sonst täte es beides nur ab und zu', async () => {
		s.dazu('weather.anderes', 'sunny', { supported_features: 3, temperature: 7 }, null);
		await bis(() => !!wetter());
		s.aufrufe.length = 0;
		await laden({ geraete: { 'calendar.muell': { sichtbar: true, symbol: 'muell' } }, einstellungen: { wetter: 'weather.anderes' } });
		await bis(() => !!haus().geraete['calendar.muell'].text && s.aufrufe.some((a) => a.service === 'get_forecasts' && a.ziel.includes('weather.anderes')));
	});
	it('was die Datei nicht kennt, lässt sich damit auch nicht löschen', async () => {
		await db.insert(einstellung).values({ schluessel: 'instanz_id', wert: 'x' });
		await expect(laden({ einstellungen: { instanz_id: null } })).rejects.toThrow('instanz_id');
		await expect(laden({ geraete: { '<script>': null } })).rejects.toThrow('keine Entity');
		expect((await db.select().from(einstellung)).map((z) => z.schluessel)).toEqual(['instanz_id']);
	});
	it('was es in diesem Haus nicht gibt, nimmt Hus an und sagt es dazu', async () => {
		const plan = { etagen: { erdgeschoss: { raeume: { wohnzimer: { feld: [[0.3, 0.3, 5, 4]] }, flur: { feld: [[5.4, 0.3, 2, 4]] } } } } };
		expect(await laden({ raeume: { bad: { etage: 'draussen' } }, geraete: { 'light.flurr': { name: 'Diele' }, 'switch.pumpe_im_garten': { sichtbar: true } }, einstellungen: { grundriss: plan } })).toMatchObject({
			fremd: [{ was: 'Etage', id: 'erdgeschoss' }, { was: 'Raum', id: 'wohnzimer', nahe: 'wohnzimmer' }, { was: 'Entity', id: 'light.flurr', nahe: 'light.flur' }, { was: 'Entity', id: 'switch.pumpe_im_garten' }],
			gibt: { etagen: expect.arrayContaining(['eg', 'og']), raeume: expect.arrayContaining(['wohnzimmer', 'flur']) }
		});
		expect(haus().grundriss).toEqual(plan);
	});
	it('was weg soll und vertippt ist, nennt Hus genauso, statt zu sagen, das gelte schon', async () => {
		await laden({ raeume: { bad: { rang: 1 } }, geraete: { 'switch.pumpe': { sichtbar: true }, 'switch.gibt_es_nicht_mehr': { rang: 1 } }, einstellungen: { grundriss: { arten: { ida: 'kind' }, etagen: { og: { raeume: { emil: { feld: [[0.3, 0.3, 4, 4]] }, bad: { feld: [[5, 0.3, 4, 4]] } } } } }, leuchten: { 'light.esstisch': { ort: [0.2, 0.2] } }, licht: { bad: { ohne: ['light.bad'] } } } });
		const ansehen = (d: unknown) => einrichtung_ansehen(JSON.stringify(d));
		const vertippt = await ansehen({ raeume: { badd: null }, geraete: { 'switch.pumpee': null, 'switch.gibt_es_nicht_mehrr': null }, einstellungen: { auto: null, grundriss: { arten: { idaa: null }, etagen: { ogg: null, og: { raeume: { emill: null } } } }, leuchten: { 'light.esstich': null, 'light.esstisch': { raum: null } }, licht: { flurr: null } } });
		expect([vertippt.anders, vertippt.weg]).toEqual([[], []]);
		expect(vertippt.fremd!.map((x) => [x.was, x.id, x.nahe])).toEqual([
			['Etage', 'ogg', undefined],
			['Raum', 'badd', 'bad'], ['Raum', 'emill', 'emil'], ['Raum', 'idaa', 'ida'], ['Raum', 'flurr', 'flur'],
			// Was es nur noch in Hus gibt, räumt man damit auf: Auch das liegt nahe.
			['Entity', 'switch.pumpee', 'switch.pumpe'], ['Entity', 'switch.gibt_es_nicht_mehrr', 'switch.gibt_es_nicht_mehr'], ['Entity', 'light.esstich', 'light.esstisch']
		]);
		// Richtig geschrieben steht es unter „Fällt weg“, und dass es das in Home Assistant nicht mehr gibt, ist ja der Grund.
		for (const weg of [null, { rang: null }]) {
			const richtig = await ansehen({ geraete: { 'switch.gibt_es_nicht_mehr': weg } });
			expect([titel(richtig.weg), richtig.fremd]).toEqual([['switch.gibt_es_nicht_mehr'], []]);
		}
		// Kommt daran etwas dazu, gehört es gesagt.
		expect((await ansehen({ geraete: { 'switch.gibt_es_nicht_mehr': { rang: null, name: 'Alt' } } })).fremd).toEqual([{ was: 'Entity', id: 'switch.gibt_es_nicht_mehr' }]);
		// Das gibt es, eingestellt war daran nichts.
		expect(await ansehen({ geraete: { 'light.flur': null }, raeume: { kueche: null } })).toMatchObject({ anders: [], weg: [], fremd: [] });
	});
	it('der Grundriss kommt lesbar wieder heraus und gilt sofort', async () => {
		const grundriss = { wand: 0.3, etagen: { og: { zeilen: ['ida flur_oben bad', 'emil flur_oben ankleide'] }, eg: { raeume: { flur: { feld: [[0.3, 0.3, 2, 4]] } } } }, arten: { ida: 'kind' } };
		await laden({ einstellungen: { grundriss } });
		expect(haus().grundriss).toEqual(grundriss);
		expect((await einrichtung_ausgeben()).einstellungen).toEqual({ grundriss });
		await expect(laden({ einstellungen: { grundriss: { etagen: { og: { zeilen: ['ida bad ida'] } } } } })).rejects.toThrow('hängen nicht zusammen');
		expect(haus().grundriss).toEqual(grundriss);
	});
	it('was im Raum zusammen gedimmt wird, gilt sofort und kommt wieder heraus, und ein Fehler sagt, wo', async () => {
		const licht = { wohnzimmer: { ecken: [{ name: 'Sofa', regler: ['light.sofa', { name: 'Lampen', lampen: ['light.stehlampe', 'light.regal'] }] }], nebenan: ['ida'] } };
		await laden({ einstellungen: { licht } });
		const steht = { wohnzimmer: { ecken: [{ name: 'Sofa', regler: [{ lampen: ['light.sofa'] }, { name: 'Lampen', lampen: ['light.stehlampe', 'light.regal'] }] }], nebenan: [{ raum: 'ida' }] } };
		expect([haus().licht, (await einrichtung_ausgeben()).einstellungen]).toEqual([steht, { licht: steht }]);
		await expect(laden({ einstellungen: { licht: { wohnzimmer: { ecken: [{ name: 'Sofa', regler: ['sofa'] }] } } } })).rejects.toThrow('Licht, wohnzimmer, Sofa: „sofa“ ist keine Lampe');
		expect(haus().licht).toEqual(steht);
		await db.delete(einstellung);
		await db.insert(einstellung).values({ schluessel: 'licht', wert: '{kaputt' });
		await neu_bauen();
		expect(haus().licht).toEqual({});
	});
	it('ein kaputter Grundriss aus der Datenbank lässt das Haus stehen', async () => {
		for (const wert of ['{kaputt', '{"moebel":{"ida":"bett"}}']) {
			await db.insert(einstellung).values({ schluessel: 'grundriss', wert }).onConflictDoUpdate({ target: einstellung.schluessel, set: { wert } });
			await neu_bauen();
			expect(haus().grundriss).toBeNull();
			expect(haus().raeume.length).toBeGreaterThan(5);
		}
	});
	it('Zugangsdaten stehen nicht darin', async () => {
		await db.insert(anmeldung).values({ id: 1, issuer: 'https://sso.test/', clientId: 'hus', clientSecret: 'streng-geheim' });
		const sitzung = (await sitzung_anlegen((await person('Anna')).id)).id;
		const r = await rufen('GET', '/einstellungen/einrichtung', { cookies: { hus_sitzung: sitzung } });
		expect(r.kopf.get('content-disposition')).toMatch(/hus-einrichtung-\d{4}-\d\d-\d\d\.json/);
		expect(JSON.stringify(r.daten)).not.toMatch(/streng-geheim|spielhaus/);
	});
	it.each([
		['kein JSON', '{', 'kein lesbares JSON'],
		['etwas ganz anderes', '{"name":"hus","version":"1"}', 'keine Einrichtung'],
		['ein leeres Objekt', '{}', 'keine Einrichtung'],
		['ein unbekanntes Feld', '{"raeume":{"bad":{"farbe":"blau"}}}', 'farbe'],
		['ein falscher Typ', '{"raeume":{"bad":{"gross":"ja"}}}', '„gross“ passt so nicht'],
		['Angaben als Text', '{"geraete":{"light.a":{"angaben":"x"}}}', 'Objekt'],
		['keine Entity', '{"geraete":{"<script>":{}}}', 'keine Entity'],
		['eine Leuchtkraft als Text', '{"geraete":{"light.a":{"angaben":{"lumen":"806"}}}}', '„lumen“ passt so nicht'],
		['eine unmögliche Leuchtkraft', '{"geraete":{"light.a":{"angaben":{"lumen":0}}}}', '„lumen“ passt so nicht'],
		['eine Leuchtkraft am Schalter', '{"geraete":{"switch.a":{"angaben":{"lumen":806}}}}', 'nur bei Lampen'],
		['eine Paketablage am Licht', '{"geraete":{"light.a":{"angaben":{"paket":"im Schuppen"}}}}', 'nur bei Türen und Fenstern'],
		['ein Licht am Schalter: Der Knopf täte nichts', '{"geraete":{"switch.a":{"art":"licht"}}}', 'stell ihn dort unter „Anzeigen als“ auf Licht'],
		['ein Thermostat am Boiler', '{"geraete":{"water_heater.a":{"art":"klima"}}}', 'nur, wo es auch in Home Assistant ein Thermostat ist'],
		['eine Szene am Taster', '{"geraete":{"button.a":{"art":"szene"}}}', 'eine Szene oder ein Skript'],
		['ein Fernseher am Schalter', '{"geraete":{"switch.a":{"art":"tv"}}}', 'ein Fernseher'],
		['eine zweite Kennung für dasselbe Gerät', '{"geraete":{"media_player.a":{"angaben":{"musik_assistant":"media_player.a"}}}}', 'zweite Kennung'],
		['eine ungültige zweite Kennung', '{"geraete":{"media_player.a":{"angaben":{"musik_assistant":"media_player.a__b"}}}}', 'musik_assistant'],
		['ein Schalter als Musikquelle', '{"geraete":{"media_player.a":{"angaben":{"musik_assistant":"switch.a"}}}}', 'musik_assistant'],
		['ein zu großer Radius', '{"geraete":{"media_player.a":{"angaben":{"radius":7}}}}', 'radius'],
		['eine unvollständige Position', '{"geraete":{"media_player.a":{"angaben":{"platz":[1]}}}}', 'platz'],
		['ein Platz für Musik am Licht', '{"geraete":{"light.a":{"angaben":{"platz":[1,2]}}}}', 'HomePod'],
		['ein unbekanntes Symbol', '{"geraete":{"light.a":{"symbol":"constructor"}}}', 'symbol'],
		['ein Ablauf ohne Skript', '{"ablaeufe":[{"id":"x","name":"X","entity":"light.a"}]}', 'entity'],
		['ein Punkt ohne Geräte', '{"ablaeufe":[{"id":"x","name":"X","entity":"script.x","pruefungen":[{"soll":"zu","text":"T"}]}]}', 'auswählen'],
		['eine fremde Einstellung', '{"einstellungen":{"instanz_id":"1"}}', 'instanz_id'],
		['ein kaputter Strom', '{"einstellungen":{"strom":"{kaputt"}}', 'strom'],
		['__proto__', '{"raeume":{"bad":{"__proto__":{"x":1}}}}', '__proto__']
	])('%s wird abgelehnt', async (_, datei, text) => {
		await expect(einrichtung_laden(datei)).rejects.toThrow(text);
	});
	it('ein Fehler am Ende ändert auch vorn nichts', async () => {
		await expect(laden({ raeume: { bad: { name: 'Neu' } }, ablaeufe: [{ id: 'x' }] })).rejects.toThrow();
		await expect(laden({ raeume: { bad: { name: 'Neu' } }, einstellungen: { grundriss: { etagen: { eg: { moebel: [] } } } } })).rejects.toThrow('raeume');
		expect(await db.select().from(raum)).toEqual([]);
	});
});

describe('Vorher ansehen, danach zurücknehmen', () => {
	const NEU = { raeume: { bad: { name: 'Badezimmer' }, ida: { gross: true } }, geraete: { 'lock.garagentuer': { angaben: { tuer: null } }, 'light.flur': { name: 'Diele' } }, ablaeufe: [{ id: 'losgehen', name: 'Los', entity: 'script.gute_nacht' }], einstellungen: { grundriss: { etagen: { og: null } }, wetter: 'weather.zuhause' } };
	const mit = async (name: string, rolle: 'alles' | 'kind' = 'alles') => ({ hus_sitzung: (await sitzung_anlegen((await person(name, { rolle, oidcSub: randomUUID() })).id)).id });
	const tun = (aktion: string, felder: Record<string, string | Blob>, cookies: Record<string, string>) => rufen('POST', '/einstellungen/geraete', { aktion, felder, cookies });
	const als_datei = (d: unknown) => new File([JSON.stringify(d)], 'einrichtung.json');

	it('ansehen sagt, was sich ändert und was wegfällt, und ändert nichts', async () => {
		await laden(vorlage);
		const davor = await einrichtung_ausgeben();
		const v = await einrichtung_ansehen(JSON.stringify(NEU));
		expect([titel(v.anders), titel(v.weg)]).toEqual([['2 Räume', '1 Gerät', '1 Ablauf', '1 Einstellung'], ['Garagentür', 'Grundriss Oben']]);
		expect(await einrichtung_ausgeben()).toEqual(davor);
	});
	it('zurückgenommen steht alles wieder da wie davor, auch der Ablauf ist weg, und das Haus weiß es sofort', async () => {
		await laden(vorlage);
		const davor = await einrichtung_ausgeben();
		const { nr } = await laden(NEU);
		expect(haus().geraete['lock.garagentuer'].tuer).toBeUndefined();
		expect(await einrichtung_zuruecknehmen(nr!)).toEqual({ blieb: 0 });
		expect(await einrichtung_ausgeben()).toEqual(davor);
		expect([haus().geraete['lock.garagentuer'].tuer, haus().ablaeufe.map((a) => a.id)]).toEqual(['binary_sensor.garagentuer', ['gute-nacht']]);
		// Kam die Antwort nicht an, fragt die Seite noch einmal. Es gilt trotzdem nur einmal.
		await geraet_anpassen('light.sofa', { name: 'Couch' }, async () => {});
		expect(await einrichtung_zuruecknehmen(nr!)).toEqual({ blieb: 0 });
		expect((await einrichtung_ausgeben()).geraete['light.sofa']).toEqual({ name: 'Couch' });
		await laden({ raeume: { bad: { name: 'Bad oben' } } });
		await expect(einrichtung_zuruecknehmen(nr!)).rejects.toThrow('nicht mehr zurücknehmen');
	});
	it('kam die Antwort nicht an und jemand lädt dieselbe Datei noch einmal, gibt es „Rückgängig“ trotzdem', async () => {
		const mal = (d: unknown, wer = 'anna') => einrichtung_laden(JSON.stringify(d), wer);
		await mal({ raeume: { bad: { name: 'Bad' } } });
		const davor = await einrichtung_ausgeben();
		const erst = await mal(NEU);
		expect(await mal(NEU)).toEqual(erst);
		// Eine andere Datei, die schon gilt, und dieselbe von jemand anderem: Da gibt es nichts zurückzunehmen.
		expect([(await mal({ raeume: { bad: { name: 'Badezimmer' } } })).nr, (await mal(NEU, 'ben')).nr]).toEqual([null, null]);
		expect(await einrichtung_zuruecknehmen(erst.nr!, 'anna')).toEqual({ blieb: 0 });
		expect(await einrichtung_ausgeben()).toEqual(davor);
		// Danach ändert sie wieder etwas.
		const neu = await mal(NEU);
		expect([neu.nr === erst.nr, neu.anders]).toEqual([false, erst.anders]);
	});
	it('„Rückgängig“ gilt zehn Minuten', async () => {
		const { nr } = await laden(NEU);
		const danach = await einrichtung_ausgeben();
		const um = Date.now();
		vi.setSystemTime(um + 10 * 60_000 + 1);
		await expect(einrichtung_zuruecknehmen(nr!)).rejects.toThrow('Das lässt sich nicht mehr zurücknehmen.');
		expect(await einrichtung_ausgeben()).toEqual(danach);
		vi.setSystemTime(um + 9 * 60_000);
		expect(await einrichtung_zuruecknehmen(nr!)).toEqual({ blieb: 0 });
	});
	it('woran inzwischen jemand anders war, bleibt', async () => {
		await laden({ geraete: { 'light.flur': { name: 'Flurlicht' }, 'light.sofa': { rang: 1 } } });
		const { nr } = await laden({ geraete: { 'light.flur': { name: 'Diele' }, 'light.sofa': { rang: 2 } } });
		await geraet_anpassen('light.flur', { name: 'Eingang' }, async () => {});
		expect(await einrichtung_zuruecknehmen(nr!)).toEqual({ blieb: 1 });
		expect((await einrichtung_ausgeben()).geraete).toEqual({ 'light.flur': { name: 'Eingang' }, 'light.sofa': { rang: 1 } });
	});
	it('zu einer App, die nur mit Namen in der Datei steht, trägt Hus selbst die Kennung ein. Zurücknehmen lässt sie sich trotzdem', async () => {
		const { nr } = await laden({ einstellungen: { apps: { gross: ['ZDF'] } } });
		await bis(async () => JSON.stringify((await einrichtung_ausgeben()).einstellungen.apps).includes('de.zdf'));
		expect(await einrichtung_zuruecknehmen(nr!)).toEqual({ blieb: 0 });
		expect((await einrichtung_ausgeben()).einstellungen).toEqual({});
	});
	it('über die Seite: nur Erwachsene, nur die eigene Datei, und eine Vorschau fragt nicht nach', async () => {
		await leeren();
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		const [anna, ben, ida] = [await mit('Anna'), await mit('Ben'), await mit('Ida', 'kind')];
		const felder = { datei: als_datei(NEU) };
		for (const aktion of ['ansehen', 'laden', 'zuruecknehmen']) expect((await tun(aktion, felder, ida)).daten, aktion).toEqual({ fehler: 'Das dürfen nur die Erwachsenen.' });
		await db.update(sitzung).set({ bestaetigtAm: null });
		expect((await tun('ansehen', felder, anna)).status).toBe(200);
		expect([(await tun('laden', felder, anna)).status, (await tun('zuruecknehmen', { nr: 'x' }, anna)).status]).toEqual([400, 400]);
		expect((await einrichtung_ausgeben()).raeume).toEqual({});
		await db.update(sitzung).set({ bestaetigtAm: new Date() });
		const { nr } = (await tun('laden', felder, anna)).daten;
		expect((await tun('zuruecknehmen', { nr }, ben)).daten.fehler).toContain('nicht mehr zurücknehmen');
		expect((await tun('zuruecknehmen', { nr }, anna)).daten).toEqual({ blieb: 0 });
		expect((await einrichtung_ausgeben()).raeume).toEqual({});
	});
	it('eine zu große Datei: der Satz nennt die Grenze', async () => {
		const anna = await mit('Anna');
		await db.update(sitzung).set({ bestaetigtAm: new Date() });
		const datei = new File([' '.repeat(1_100_000)], 'x.json');
		for (const aktion of ['ansehen', 'laden']) expect((await tun(aktion, { datei }, anna)).daten).toEqual({ fehler: 'Die Datei hat 1,1\u00a0MB. Eine Einrichtung darf höchstens 1\u00a0MB groß sein.' });
	});
});

describe('Abläufe', () => {
	const neu = (mehr = {}) => ({ name: 'Ins Bett gehen', entity: 'script.gute_nacht', symbol: 'mond', von: 21, bis: 1, pruefungen: [{ soll: 'zu', text: 'Garagentor zu', ids: ['cover.garagentor'] }], ...mehr });

	const sichern = (d: Record<string, unknown>) => ablauf_sichern(d, async () => undefined);

	it('anlegen, ändern, löschen; die Kennung bleibt beim Umbenennen', async () => {
		const { id } = await sichern(neu());
		expect(id).toBe('ins-bett-gehen');
		expect(haus().ablaeufe[0]).toMatchObject({ id, titel: 'Ins Bett gehen', stand: 'ruht' });
		await sichern(neu({ id, name: 'Gute Nacht', titel: 'Schlaf gut' }));
		expect((await ablaeufe_lesen())[0]).toMatchObject({ id, name: 'Gute Nacht', titel: 'Schlaf gut', rang: 1 });
		await ablauf_loeschen(id);
		expect(haus().ablaeufe).toEqual([]);
		await expect(ablauf_loeschen(id)).rejects.toThrow('nicht mehr');
	});
	it('gleiche Namen bekommen eigene Kennungen, Umlaute und Sonderzeichen auch', async () => {
		const ids = [];
		for (const name of ['Tür zu!', 'Tür zu!', '夜']) ids.push((await sichern(neu({ name }))).id);
		expect(ids).toEqual(['tuer-zu', 'tuer-zu-2', 'ablauf']);
	});
	it('ordnen', async () => {
		for (const name of ['A', 'B', 'C']) await sichern(neu({ name }));
		await ablauf_hoch('c');
		await ablauf_hoch('a');
		expect((await ablaeufe_lesen()).map((a) => a.id)).toEqual(['a', 'c', 'b']);
	});
	it('nur mit einem Skript, das es gibt, und ganzem Zeitraum', async () => {
		await expect(sichern(neu({ entity: 'script.gibt_es_nicht' }))).rejects.toThrow('gibt es in Home Assistant nicht');
		await expect(sichern(neu({ entity: 'light.esstisch' }))).rejects.toThrow();
		await expect(sichern(neu({ bis: null }))).rejects.toThrow('Anfang und Ende');
		await expect(sichern(neu({ name: '  ' }))).rejects.toThrow();
		await expect(sichern(neu({ id: 'fremd' }))).rejects.toThrow('nicht mehr');
	});
});
