/** „Maschine hinzufügen“: was Hus zur Auswahl anbietet, und was danach in der Datenbank steht. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { fuer_sorte, quellen_suchen, sorte_von } from '#lib/maschinenquelle';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { geraet, zugang } from '#lib/server/db/schema';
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
	const DOSE = 'sensor.dose_waschkeller';
	const hinzufuegen = (felder: Record<string, string>, cookies = anna) => rufen('POST', '/einstellungen/geraete', { aktion: 'maschine', felder, cookies });
	const quellen = async (cookies = anna) => rufen('GET', '/einstellungen/maschinen', { cookies });
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		konfig_setzen(konfig_bilden({}));
		await leeren();
		s = await spielhaus({ tempo: 0.02 });
		s.dazu(DOSE, '3.1', { friendly_name: 'Washer plug power', unit_of_measurement: 'W', device_class: 'power' }, 'bad');
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		anna = { hus_sitzung: (await sitzung_anlegen((await person('Anna')).id)).id };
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
		await neu_bauen();
	});
	const angeboten = async () => ((await quellen()).daten.quellen as { id: string }[]).map((q) => q.id);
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
	it('die gesicherte Datei nimmt sie wieder an', async () => {
		await hinzufuegen({ id: DOSE, sorte: 'trockner', name: 'Trockner unten', raum: '' });
		const datei = await einrichtung_ausgeben();
		expect(datei.geraete[DOSE]).toMatchObject({ art: 'maschine', symbol: 'trockner', name: 'Trockner unten', angaben: { leistung: DOSE } });
		await db.delete(geraet);
		await einrichtung_laden(JSON.stringify(datei));
		expect(meldende_maschinen().map((m) => m.name)).toEqual(['Trockner unten']);
	});
	it('„Erste Schritte“ bietet es an, solange es keine gibt', async () => {
		const ich = await person('Ben');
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
		expect((await quellen(ida)).status).toBe(403);
		expect(meldende_maschinen()).toEqual([]);
	});
});
