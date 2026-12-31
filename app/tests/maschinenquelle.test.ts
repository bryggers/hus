/** „Maschine hinzufügen“: was Hus zur Auswahl anbietet, und was danach in der Datenbank steht. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { fuer_sorte, quellen_suchen, sorte_von } from '#lib/maschinenquelle';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { ablauf, fertigMeldung, geraet, zugang } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { haus, haus_beenden, meldende_maschinen, neu_bauen, neu_einlesen, verbinden } from '#lib/server/haus';
import { schritte_offen } from '#lib/server/schritte';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';

describe('Woran man sie erkennt', () => {
	it('am Namen, auf Deutsch und Englisch, und nicht am Waschbecken', () => {
		expect(['Waschmaschine Leistung', 'Washing Machine Power', 'Laundry washer', 'Waschtrockner', 'Trockner', 'Tumble Dryer', 'Geschirrspüler', 'Spuelmaschine', 'Dishwasher operation state'].map(sorte_von)).toEqual(['waschmaschine', 'waschmaschine', 'waschmaschine', 'waschmaschine', 'trockner', 'trockner', 'spuelmaschine', 'spuelmaschine', 'spuelmaschine']);
		expect(['Waschbecken Licht', 'Waschraum Steckdose', 'Kühlschrank', 'Fernseher', 'Haartrockner', 'Handtuchtrockner Leistung', 'Händetrockner', 'Hair Dryer Power', 'Waschbär'].map(sorte_von)).toEqual(Array(9).fill(null));
	});
	it('und nicht daran, wo etwas steht: Im Waschkeller hängt auch die Gefriertruhe', () => {
		expect(['Waschkeller Gefriertruhe Leistung', 'Laundry Room Freezer Power', 'Laundry Room Light Power', 'Waschküche Dose 2'].map(sorte_von)).toEqual([null, null, null, null]);
		expect(['Waschkeller Trockner', 'Laundry Room Dryer Power', 'Washer Dryer Power', 'Wäschetrockner', 'Laundry Power', 'Wama', 'Waschkeller Waschmaschine Leistung', 'Laundry Room Washer', 'Waschkeller Geschirrspüler Leistung', 'Dish Washer Power']
			.map(sorte_von)).toEqual(['trockner', 'trockner', 'waschmaschine', 'trockner', 'waschmaschine', 'waschmaschine', 'waschmaschine', 'waschmaschine', 'spuelmaschine', 'spuelmaschine']);
	});
	const z = (attributes: Record<string, unknown>, state = '0') => ({ state, attributes });
	const W = { unit_of_measurement: 'W', device_class: 'power' };
	const zustaende = new Map(Object.entries({
		'sensor.waschmaschine_leistung': z({ friendly_name: 'Waschmaschine Leistung', ...W }),
		'sensor.dose_3': z({ friendly_name: 'Dose 3', unit_of_measurement: 'kW' }),
		'sensor.keller_dose': z({ friendly_name: 'Kellerdose', ...W }),
		'sensor.netz': z({ friendly_name: 'Netz', ...W }),
		'sensor.verborgen': z({ friendly_name: 'Trockner alt', ...W }),
		'sensor.temperatur': z({ friendly_name: 'Waschküche', unit_of_measurement: '°C' }),
		'sensor.geschirrspueler_status': z({ friendly_name: 'Geschirrspüler Status', options: ['inactive', 'ready', 'run', 'finished'] }, 'ready'),
		'sensor.geschirrspueler_programmende': z({ friendly_name: 'Geschirrspüler Ende', device_class: 'timestamp' }, '2027-01-03T10:00:00+00:00'),
		'sensor.washer_status': z({ friendly_name: 'Washer Status' }, 'running'),
		'sensor.washer_programm': z({ friendly_name: 'Washer Programm' }, 'Cotton 40'),
		'sensor.sauger': z({ friendly_name: 'Sauger Status', options: ['idle', 'running'] }, 'idle'),
		'binary_sensor.trockner_laeuft': z({ friendly_name: 'Trockner läuft', device_class: 'running' }, 'off')
	}));
	const entities = [
		{ entity_id: 'sensor.waschmaschine_leistung', device_id: 'd1' },
		{ entity_id: 'sensor.dose_3', device_id: 'd2' },
		{ entity_id: 'sensor.verborgen', hidden_by: 'user' },
		{ entity_id: 'sensor.geschirrspueler_status', device_id: 'd4' },
		{ entity_id: 'sensor.geschirrspueler_programmende', device_id: 'd4' }
	];
	const geraete = [{ id: 'd1', area_id: 'bad' }, { id: 'd2', name: 'Plug S', name_by_user: 'Tumble dryer' }, { id: 'd4', area_id: 'kueche' }];
	const l = quellen_suchen(zustaende, entities, geraete, new Set(['sensor.netz']));
	it('heißen in der Auswahl, wie man sie nennt, ohne „Leistung“', () => {
		const mit = (friendly_name: string) => quellen_suchen(new Map([['sensor.x', z({ friendly_name, ...W })]]), [], [], new Set())[0].name;
		expect(['Waschmaschine Leistung', 'Dose 3 aktuelle Leistung', 'Washer Power', 'Dryer - Active power', 'Leistung', 'Powerwall'].map(mit)).toEqual(['Waschmaschine', 'Dose 3', 'Washer', 'Dryer', 'Leistung', 'Powerwall']);
	});
	it('Steckdosen, die messen, und Maschinen, die es selbst sagen, mit ihrem Raum', () => {
		expect(l.map((q) => [q.id, q.wie, q.passt, q.raum])).toEqual([
			['sensor.dose_3', 'strom', 'trockner', null],
			['sensor.geschirrspueler_status', 'selbst', 'spuelmaschine', 'kueche'],
			['sensor.keller_dose', 'strom', null, null],
			['binary_sensor.trockner_laeuft', 'selbst', 'trockner', null],
			['sensor.waschmaschine_leistung', 'strom', 'waschmaschine', 'bad'],
			['sensor.washer_status', 'selbst', 'waschmaschine', null]
		]);
		expect(l.find((q) => q.passt === 'spuelmaschine')!.fertig_um).toBe('sensor.geschirrspueler_programmende');
	});
	it('zuerst, was es selbst sagt, danach die Steckdose, und zuletzt, was gar nichts verrät', () => {
		const { passend, andere } = fuer_sorte(l, 'trockner');
		expect([passend.map((q) => q.id), andere.map((q) => q.id)], 'auch eine, die nach einer anderen Maschine klingt: Der Name sagt nicht immer die Wahrheit').toEqual([['binary_sensor.trockner_laeuft', 'sensor.dose_3'], ['sensor.keller_dose', 'sensor.waschmaschine_leistung']]);
	});
});

describe('In der App', () => {
	let s: Spielhaus;
	let anna: Record<string, string>;
	let ida: Record<string, string>;
	let ben: Record<string, string>;
	let alt: Record<string, string>;
	let anna_id: string;
	let zweite_person: Awaited<ReturnType<typeof person>>;
	const tausch = 'sensor.neue_dose';
	const ende = 'sensor.endzeit';
	const laeuft = 'binary_sensor.motor';
	const pumpe = 'switch.gartenpumpe';
	const kaffee = 'switch.kaffeemaschine';
	const bisher = async (id: string) => {
		const m = (await quellen()).daten.maschinen.find((m: { id: string }) => m.id === id);
		return { ursprung: id, vorher: m.vorher, sorte: m.sorte, name: m.name, raum: m.raum ?? '' };
	};
	const DOSE = 'sensor.dose_waschkeller';
	const sichern = (felder: Record<string, string>, cookies = anna) => rufen('POST', '/einstellungen/maschinen', { aktion: 'sichern', felder, cookies });
	const hinzufuegen = (felder: Record<string, string>, cookies = anna) => sichern({ ...felder, leistung: felder.id === DOSE || felder.id.startsWith('sensor.leiste_') ? felder.id : '' }, cookies);
	const quellen = async (cookies = anna) => rufen('GET', '/einstellungen/maschinen', { cookies, daten: 'seite' });
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		konfig_setzen(konfig_bilden({}));
		await leeren();
		s = await spielhaus({ tempo: 0.02 });
		s.dazu(DOSE, '3.1', { friendly_name: 'Washer plug power', unit_of_measurement: 'W', device_class: 'power' }, 'bad');
		s.dazu(tausch, '0', { friendly_name: 'Neue Dose', unit_of_measurement: 'kW' }, 'hwr');
		s.dazu(ende, 'unknown', { device_class: 'timestamp' });
		s.dazu(laeuft, 'on', { device_class: 'running' }, 'garten');
		s.dazu(pumpe, 'on', { friendly_name: 'Pumpe' }, 'garten');
		s.dazu('binary_sensor.hitze', 'on', { device_class: 'heat' }, 'kueche');
		s.dazu('binary_sensor.not_aus', 'off', { device_class: 'problem' });
		s.dazu('input_boolean.sommer', 'on', {});
		s.dazu('binary_sensor.akku', 'on', {});
		s.dazu('sensor.ladung', '86', { unit_of_measurement: '%' });
		s.dazu('sensor.rest', '43', { unit_of_measurement: 'min' });
		s.dazu('sensor.programm', 'entkalkt', {});
		s.dazu('sensor.wartet', 'Wassertank füllen', {});
		s.dazu('binary_sensor.tuer', 'on', { device_class: 'door' }, 'bad');
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		anna_id = (await person('Anna', { passwortHash: 'hier nicht gebraucht' })).id;
		anna = { hus_sitzung: (await sitzung_anlegen(anna_id)).id };
		alt = { hus_sitzung: (await sitzung_anlegen(anna_id, null, null)).id };
		zweite_person = await person('Ben');
		ben = { hus_sitzung: (await sitzung_anlegen(zweite_person.id)).id };
		ida = { hus_sitzung: (await sitzung_anlegen((await person('Ida', { rolle: 'kind' })).id)).id };
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		konfig_setzen(undefined);
		vi.restoreAllMocks();
	});
	beforeEach(async () => {
		await db.delete(geraet);
		await db.delete(ablauf);
		await db.delete(fertigMeldung);
		await neu_bauen();
	});
	const angeboten = async () => {
		const { status, leistung } = (await quellen()).daten.wahl;
		return [...status, ...leistung].filter((q) => !q.fuer).map((q) => q.id);
	};
	it('steht zur Auswahl, und danach meldet sie sich', async () => {
		expect(await angeboten()).toContain(DOSE);
		expect(meldende_maschinen()).toEqual([]);
		expect((await hinzufuegen({ id: DOSE, sorte: 'waschmaschine', name: '', raum: 'bad' })).status).toBe(200);
		expect(haus().geraete[DOSE]).toMatchObject({ art: 'maschine', name: 'Waschmaschine', symbol: 'waschmaschine', raum: 'bad' });
		expect(meldende_maschinen().map((m) => m.id)).toEqual([DOSE]);
		// Eine zweite Maschine hängt nicht an derselben Dose.
		expect(await angeboten()).not.toContain(DOSE);
	});
	it('was die Maschine sonst noch meldet, ist keine zweite. An einer Steckdosenleiste hängen zwei', async () => {
		s.dazu('sensor.washer_machine_state', 'stop', { friendly_name: 'Washer Machine state', options: ['stop', 'run', 'pause'] }, 'hwr', 'smartthings', 'd_washer');
		s.dazu('sensor.washer_job_state', 'none', { friendly_name: 'Washer Job state', options: ['none', 'wash', 'rinse', 'finish'] }, 'hwr', 'smartthings', 'd_washer');
		for (const [n, was] of [[1, 'Waschmaschine'], [2, 'Trockner']] as const) s.dazu(`sensor.leiste_${n}`, '2', { friendly_name: `${was} Leistung`, unit_of_measurement: 'W', device_class: 'power' }, 'hwr', 'shelly', 'd_leiste');
		await neu_einlesen();
		await hinzufuegen({ id: 'sensor.washer_job_state', sorte: 'waschmaschine', name: '', raum: 'hwr' });
		await hinzufuegen({ id: 'sensor.leiste_1', sorte: 'waschmaschine', name: '', raum: 'hwr' });
		const da = await angeboten();
		expect(da.filter((id) => id.startsWith('sensor.washer_') || id.startsWith('sensor.leiste_'))).toEqual(['sensor.leiste_2']);
	});
	it('nennt eine nicht, welche Wörter sie kennt, steht sie da, sobald sie läuft', async () => {
		s.dazu('sensor.trockner_zustand', 'idle', { friendly_name: 'Trockner Zustand' }, 'hwr');
		await neu_einlesen();
		expect(await angeboten()).not.toContain('sensor.trockner_zustand');
		s.setzen('sensor.trockner_zustand', 'running');
		expect(await angeboten()).toContain('sensor.trockner_zustand');
		expect((await hinzufuegen({ id: 'sensor.trockner_zustand', sorte: 'trockner', name: '', raum: '' })).status).toBe(200);
	});
	it('erkennt einen eingetragenen Status auch in Ruhe', async () => {
		const id = 'sensor.trockner_betrieb';
		s.dazu(id, 'running', { friendly_name: 'Trockner Betrieb' }, 'hwr');
		await neu_einlesen();
		expect((await sichern({ id, sorte: 'trockner' })).status).toBe(200);
		s.setzen(id, 'idle');
		const w = (await quellen()).daten.wahl;
		expect(w.status).toContainEqual(expect.objectContaining({ id, fuer: id }));
	});
	it('bietet die Endzeit aus der Hus-Integration nicht wieder als Quelle an', async () => {
		s.dazu('sensor.hus_fertig', 'unknown', { device_class: 'timestamp' }, 'hwr', 'hus');
		await neu_einlesen();
		const w = (await quellen()).daten.wahl;
		expect(w.zeit).not.toContainEqual(expect.objectContaining({ id: 'sensor.hus_fertig' }));
		expect((await sichern({ id: laeuft, sorte: 'trockner', fertig_um: 'sensor.hus_fertig' })).status).toBe(400);
	});
	it('behält nach dem Import fehlende Sensoren bis zum Austausch und zeigt dabei keine privaten Angaben', async () => {
		const id = 'binary_sensor.alte_maschine';
		const a = { leistung: 'sensor.dose_alt', fertig_um: 'sensor.alte_zeit', pflege: 71 };
		await einrichtung_laden(JSON.stringify({ geraete: { [id]: { sichtbar: true, art: 'maschine', symbol: 'trockner', angaben: a } } }));
		const w = await bisher(id);
		expect((await quellen()).daten.maschinen[0]).not.toHaveProperty('angaben');
		expect((await sichern({ ...w, id, name: 'Unten', leistung: a.leistung, fertig_um: a.fertig_um })).status).toBe(200);
		expect((await einrichtung_ausgeben()).geraete[id].angaben).toEqual(a);
		expect((await sichern({ ...await bisher(id), id: DOSE, leistung: DOSE, fertig_um: ende })).status).toBe(200);
		expect((await einrichtung_ausgeben()).geraete[DOSE].angaben).toEqual({ leistung: DOSE, fertig_um: ende, pflege: 71 });
	});
	it('die gesicherte Datei nimmt sie wieder an', async () => {
		await hinzufuegen({ id: DOSE, sorte: 'trockner', name: 'Trockner unten', raum: '' });
		const datei = await einrichtung_ausgeben();
		expect(datei.geraete[DOSE]).toMatchObject({ art: 'maschine', symbol: 'trockner', name: 'Trockner unten', angaben: { leistung: DOSE } });
		await db.delete(geraet);
		await einrichtung_laden(JSON.stringify(datei));
		expect(meldende_maschinen().map((m) => m.name)).toEqual(['Trockner unten']);
	});
	it('„Erste Schritte“ bietet es an, solange es keine gibt', async () => {
		const ich = zweite_person;
		const offen = async () => (await schritte_offen(ich, {}))?.find((x) => x.art === 'maschinen');
		expect(await offen()).toMatchObject({ sorten: expect.arrayContaining(['waschmaschine']) });
		await hinzufuegen({ id: DOSE, sorte: 'waschmaschine', name: '', raum: '' });
		expect(await offen()).toBeUndefined();
	});
	it('was es nicht gibt, geht nicht, und Kinder dürfen es nicht', async () => {
		for (const [felder, text] of [
			[{ id: DOSE, sorte: 'toaster', name: '', raum: '' }, 'Diese Maschine kennt Hus nicht'],
			[{ id: 'sensor.gibt_es_nicht', sorte: 'trockner', name: '', raum: '' }, 'gibt es in Home Assistant nicht mehr'],
			[{ id: DOSE, sorte: 'trockner', name: '', raum: 'mond' }, 'Diesen Bereich']
		] as const) expect((await hinzufuegen(felder)).daten.fehler).toContain(text);
		expect((await hinzufuegen({ id: DOSE, sorte: 'trockner', name: '', raum: '' }, ida)).daten.fehler).toBe('Das dürfen nur die Erwachsenen.');
		expect((await quellen(ida)).status).toBe(303);
		expect(meldende_maschinen()).toEqual([]);
	});
	it('wechselt die Steckdose samt Ablauf und persönlichen Mitteilungen, ohne andere Angaben zu verlieren', async () => {
		const a = { leistung: DOSE, pflege: 17, lang: 'Wäsche im Bad', leise: true };
		await db.insert(geraet).values({ id: DOSE, name: 'Wäsche', symbol: 'waschmaschine', art: 'maschine', sichtbar: true, rang: 32, raum: 'bad', angaben: a });
		await db.insert(fertigMeldung).values({ benutzerId: anna_id, geraetId: DOSE, an: false });
		await db.insert(ablauf).values({ id: 'abend', name: 'Abends', titel: 'Abends', entity: 'script.abend', pruefungen: [{ soll: 'aus', text: 'Wäsche', ids: [DOSE] }] });
		await neu_bauen();
		const w = await bisher(DOSE);
		expect((await sichern({ ...w, entfernen: 'ja' })).daten.fehler).toContain('Abends');
		expect((await sichern({ ...w, id: tausch, leistung: tausch, fertig_um: ende })).status).toBe(200);
		expect(await db.select().from(geraet)).toMatchObject([{ id: tausch, name: 'Wäsche', rang: 32, raum: 'bad', angaben: { ...a, leistung: tausch, fertig_um: ende } }]);
		expect(await db.select().from(fertigMeldung)).toMatchObject([{ benutzerId: anna_id, geraetId: tausch, an: false }]);
		expect((await db.select().from(ablauf))[0].pruefungen[0].ids).toEqual([tausch]);
		expect((await sichern({ ...w, id: DOSE, leistung: DOSE })).status).toBe(400);
	});
	it('nutzt Status, Messsteckdose und Endzeit zusammen und lässt Angaben wieder weg', async () => {
		const id = 'binary_sensor.waschmaschine';
		expect((await sichern({ id, sorte: 'waschmaschine', leistung: DOSE, fertig_um: ende })).status).toBe(200);
		expect((await einrichtung_ausgeben()).geraete[id].angaben).toEqual({ leistung: DOSE, fertig_um: ende });
		expect((await sichern({ id: DOSE, sorte: 'trockner', leistung: DOSE })).status).toBe(400);
		const stand = await bisher(id);
		expect((await sichern({ ...stand, id, name: 'Wäsche' })).status).toBe(200);
		expect((await sichern({ ...stand, id, name: 'Veraltet' })).status).toBe(400);
		expect((await db.select().from(geraet))[0]).toMatchObject({ name: 'Wäsche', angaben: null });
		expect(await angeboten()).toContain(DOSE);
	});
	it('nur wer entfernt hat, kann die Maschine samt Mitteilungen zurückholen, solange der Sensor frei ist', async () => {
		await hinzufuegen({ id: DOSE, sorte: 'trockner' });
		await db.insert(fertigMeldung).values({ benutzerId: anna_id, geraetId: DOSE, an: false });
		const weg = async () => (await sichern({ ...await bisher(DOSE), entfernen: 'ja' })).daten.nr;
		const nr = await weg();
		expect(meldende_maschinen()).toHaveLength(0);
		expect((await sichern({ zurueck: nr }, ben)).status).toBe(400);
		expect((await sichern({ zurueck: nr })).status).toBe(200);
		expect(await db.select().from(fertigMeldung)).toMatchObject([{ geraetId: DOSE, an: false }]);
		const zweites = await weg();
		await sichern({ id: laeuft, sorte: 'waschmaschine', leistung: DOSE });
		expect((await sichern({ zurueck: zweites })).status).toBe(400);
	});
	it('zeigt Backofen und Dampfgarer beim Heizen und die USV im Akkubetrieb', async () => {
		for (const [sorte, id, name] of [['backofen', laeuft, 'Backofen'], ['dampfgarer', 'binary_sensor.hitze', 'Dampfgarer']]) {
			expect((await sichern({ sorte, id })).status).toBe(200);
			expect(haus().geraete[id]).toMatchObject({ name, symbol: 'backofen', an: true });
		}
		const id = 'binary_sensor.akku';
		expect((await sichern({ sorte: 'usv', id, ladung: 'sensor.ladung', rest: 'sensor.rest', aus_um: ende })).status).toBe(200);
		expect(haus().geraete[id]).toMatchObject({ name: 'USV', an: true, ladung: 86, rest: 43 });
		expect(meldende_maschinen()).toHaveLength(0);
	});
	it('fragt vor dem Einblenden der Pumpe und lässt beim Entfernen den Schalter mit seinem Schutz stehen', async () => {
		await db.insert(geraet).values({ id: pumpe, sichtbar: false, angaben: { freigabe: true } });
		await neu_bauen();
		const daten = { sorte: 'pumpe', id: pumpe, laeuft, leistung: DOSE, stoerung: 'binary_sensor.not_aus', dauerlauf: '3', nur_wenn: 'input_boolean.sommer' };
		expect((await sichern(daten, alt)).daten.frage).toEqual({ art: 'passwort' });
		expect((await sichern(daten)).status).toBe(200);
		expect(haus().geraete[pumpe]).toMatchObject({ art: 'schalter', symbol: 'pumpe', laeuft: true, freigabe: true, dauerlauf: expect.any(Number) });
		const weg = await sichern({ ...await bisher(pumpe), entfernen: 'ja' });
		expect((await db.select().from(geraet))[0]).toMatchObject({ sichtbar: true, symbol: null, angaben: { freigabe: true } });
		expect(haus().geraete[pumpe].laeuft).toBeUndefined();
		expect((await sichern({ zurueck: weg.daten.nr })).status).toBe(200);
		expect(haus().geraete[pumpe]).toMatchObject({ laeuft: true, freigabe: true });
	});
	it('kann eine Kaffeemaschine auch ohne Schalter anzeigen', async () => {
		expect((await sichern({ id: laeuft, sorte: 'kaffee' })).status).toBe(200);
		expect(haus().geraete[laeuft]).toMatchObject({ art: 'maschine', symbol: 'kaffee', an: true });
		expect((await sichern({ ...await bisher(laeuft), id: kaffee })).status).toBe(400);
	});
	it('zeigt das Pflegeprogramm der Kaffeemaschine mit dem nächsten Handgriff, auch nach erneutem Einlesen', async () => {
		const feld = { id: kaffee, sorte: 'kaffee', programm: 'sensor.programm', wartet: 'sensor.wartet', fertig_um: ende };
		expect((await sichern(feld)).status).toBe(200);
		const datei = await einrichtung_ausgeben();
		await einrichtung_laden(JSON.stringify(datei));
		expect(haus().geraete[kaffee]).toMatchObject({ symbol: 'kaffee', programm: { text: 'entkalkt' }, wartet: { text: 'Wassertank füllen' } });
	});
	it('lehnt unpassende Sensoren, Türkontakte, halbe Angaben und unbrauchbare Warnzeiten ab', async () => {
		for (const w of [
			{ id: 'binary_sensor.tuer', sorte: 'backofen' }, { id: pumpe, sorte: 'waschmaschine' }, { id: DOSE, sorte: 'usv' },
			{ id: laeuft, sorte: 'trockner', leistung: 'sensor.ladung' }, { id: laeuft, sorte: 'trockner', fertig_um: DOSE },
			{ id: laeuft, sorte: 'usv', rest: 'sensor.ladung' }, { id: kaffee, sorte: 'kaffee', wartet: 'sensor.wartet' },
			{ id: pumpe, sorte: 'pumpe', dauerlauf: '3' }, ...['0', '49', '1.5'].map((dauerlauf) => ({ id: pumpe, sorte: 'pumpe', laeuft, dauerlauf }))
		]) expect((await sichern(w as Record<string, string>)).status, JSON.stringify(w)).toBe(400);
		expect(await db.select().from(geraet)).toHaveLength(0);
	});
});
