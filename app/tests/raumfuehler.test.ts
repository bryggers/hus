/** Welcher Sensor sagt, wie warm und feucht es in einem Raum ist: der aus dem Bereich in Home Assistant, ein geratener oder der, den jemand wählt. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { raum, zugang } from '#lib/server/db/schema';
import { haus, haus_beenden, neu_einlesen, verbinden } from '#lib/server/haus';
import { im_browser } from './browser';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';

let s: Spielhaus;
let cookies: Record<string, string>;
const bad = () => haus().raeume.find((r) => r.id === 'bad')!;
type Wahl = { was: string; gewaehlt: string; von_selbst: string | null; hier: { id: string; name: string }[]; sonst: { id: string; name: string }[] };
const seite = async (id = 'bad') => (await rufen('GET', `/einstellungen/raeume/${id}`, { cookies })).daten.fuehler as Wahl[];
const waehlen = (felder: Record<string, string>) => rufen('POST', '/einstellungen/geraete', { aktion: 'raum', felder: { id: 'bad', ...felder }, cookies });
const kuehlschrank = () => s.dazu('sensor.bad_t', '4.5', { device_class: 'temperature', friendly_name: 'Kühlschrank', unit_of_measurement: '°C' }, 'bad');

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus();
	kuehlschrank();
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	cookies = { hus_sitzung: (await sitzung_anlegen((await person('Anna')).id)).id };
});
afterAll(async () => {
	konfig_setzen(undefined);
	haus_beenden();
	await s.schliessen();
	vi.restoreAllMocks();
});

describe('Die Zeile dafür', () => {
	const browser = im_browser();
	it('nennt zuerst, was von selbst gilt, dann, was es gibt, und zeigt, was gewählt ist', async () => {
		const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
		const { default: Wahlzeile } = await browser.laden<{ default: never }>('/src/lib/components/Wahlzeile.svelte');
		const zeile = (wert: string, von_selbst: string | null) => {
			const { body } = render(Wahlzeile, { props: { text: 'Temperatur', wert, von_selbst, gruppen: [{ name: 'In diesem Raum', l: [{ id: 'sensor.a', name: 'Bad' }] }, { name: 'Anderswo', l: [] }, { l: [{ id: 'sensor.b', name: 'Flur' }] }], onwaehlen: async () => {} } } as never);
			return { name: /<select[^>]* aria-label="([^"]+)"/.exec(body)?.[1], alle: [...body.matchAll(/<option value="([^"]*)"( selected="")?[^>]*>([^<]*)/g)].map((m) => `${m[1]}${m[2] ? '*' : ''}: ${m[3]}`), gruppen: [...body.matchAll(/<optgroup label="([^"]+)"/g)].map((m) => m[1]) };
		};
		expect(zeile('', 'Klimasensor')).toEqual({ name: 'Temperatur', alle: ['*: von selbst (Klimasensor)', 'sensor.a: Bad', 'sensor.b: Flur'], gruppen: ['In diesem Raum'] });
		expect(zeile('sensor.a', null).alle).toEqual([': keine', 'sensor.a*: Bad', 'sensor.b: Flur']);
		// Heißt er nur wie der Raum, sagt sein Name nichts Neues.
		expect(zeile('', '').alle[0]).toBe('*: von selbst');
	});
});

describe('Der Raumfühler', () => {
	it('ohne Zutun ist es nicht der Kühlschrank, obwohl seine Kennung die kürzeste ist', () => {
		expect(bad()).toMatchObject({ temperatur: 21.4, feuchte: 58 });
	});
	it('der Außenfühler einer Wärmepumpe sagt nichts über den Raum, in dem sie steht. Draußen gilt er', async () => {
		const aussen = (raum: string) => s.dazu(`sensor.${raum}_aussen`, '3.9', { device_class: 'temperature', friendly_name: 'Wärmepumpe Außentemperatur', unit_of_measurement: '°C' }, raum);
		aussen('hwr');
		aussen('garten');
		await neu_einlesen();
		expect(['hwr', 'garten'].map((id) => haus().raeume.find((r) => r.id === id)?.temperatur)).toEqual([null, 3.9]);
	});
	it('heißt in der Auswahl ohne den Raum, um den es geht', async () => {
		s.dazu('sensor.bad_klima_t', '21', { device_class: 'temperature', friendly_name: 'Klima Bad Temperatur', unit_of_measurement: '°C' }, 'bad');
		s.dazu('sensor.badesee_t', '4', { device_class: 'temperature', friendly_name: 'Badesee Temperatur', unit_of_measurement: '°C' }, 'garten');
		await neu_einlesen();
		const [t] = await seite();
		expect([t.hier.find((x) => x.id === 'sensor.bad_klima_t')?.name, t.sonst.find((x) => x.id === 'sensor.badesee_t')?.name]).toEqual(['Klima', 'Badesee']);
		s.entfernen('sensor.bad_klima_t');
		s.entfernen('sensor.badesee_t');
		await neu_einlesen();
	});
	it('trägt ihn jemand am Bereich in Home Assistant ein, gilt der', async () => {
		s.raumfuehler.bad = { temperature_entity_id: 'sensor.wohnzimmer_temperatur' };
		await neu_einlesen();
		expect(bad()).toMatchObject({ temperatur: 22.3, feuchte: 58 });
		delete s.raumfuehler.bad;
		await neu_einlesen();
		expect(bad().temperatur).toBe(21.4);
	});
	it('in den Einstellungen des Raums steht zur Wahl, was misst, die aus dem Raum zuerst', async () => {
		const [t, f] = await seite();
		expect(t).toMatchObject({ was: 'temperatur', gewaehlt: '', von_selbst: '' });
		expect(t.hier.map((x) => x.id)).toEqual(['sensor.bad_temperatur', 'sensor.bad_t']);
		expect(t.sonst.map((x) => x.id)).toContain('sensor.garten_temperatur');
		expect([f.was, f.hier.map((x) => x.id)]).toEqual(['feuchte', ['sensor.bad_feuchte']]);
		// Was er misst, steht schon davor. Bliebe nur der Raum übrig, steht es doch da.
		expect([t.hier, t.sonst.find((x) => x.id === 'sensor.garten_temperatur')]).toMatchObject([[{ name: 'bad Temperatur' }, { name: 'Kühlschrank' }], { name: 'Garten' }]);
		// Wo nichts misst, ist auch nichts von selbst da, wählen lässt sich trotzdem.
		expect((await seite('flur'))[0]).toMatchObject({ von_selbst: null, hier: [] });
		expect(await seite('ohne')).toEqual([]);
	});
	it('was dort gewählt ist, gilt sofort und lässt sich zurücknehmen, ohne den Rest des Raums anzufassen', async () => {
		await db.insert(raum).values({ id: 'bad', name: 'Badezimmer', etage: 'og', rang: 3 }).onConflictDoNothing();
		expect((await waehlen({ temperatur: 'sensor.wohnzimmer_temperatur' })).status).toBe(200);
		expect(bad()).toMatchObject({ temperatur: 22.3, feuchte: 58 });
		expect((await seite())[0]).toMatchObject({ gewaehlt: 'sensor.wohnzimmer_temperatur', von_selbst: '' });
		s.setzen('sensor.wohnzimmer_temperatur', '23.1');
		await bis(() => bad().temperatur === 23.1);
		await waehlen({ feuchte: 'sensor.wohnzimmer_feuchte' });
		expect((await db.select().from(raum).where(eq(raum.id, 'bad')))[0]).toMatchObject({ name: 'Badezimmer', etage: 'og', rang: 3, temperatur: 'sensor.wohnzimmer_temperatur', feuchte: 'sensor.wohnzimmer_feuchte' });
		await waehlen({ name: 'Bad oben' });
		expect(bad(), 'ein neuer Name ändert den Fühler nicht').toMatchObject({ name: 'Bad oben', temperatur: 23.1, feuchte: 41 });
		await waehlen({ temperatur: '', feuchte: '' });
		expect(bad()).toMatchObject({ temperatur: 21.4, feuchte: 58 });
	});
	it('nur, was es gibt und was es misst', async () => {
		for (const [was, id] of [['temperatur', 'sensor.gibt_es_nicht'], ['temperatur', 'sensor.bad_feuchte'], ['feuchte', 'light.esstisch']]) expect((await waehlen({ [was]: id })).daten.fehler, id).toBe('Diesen Sensor gibt es in Home Assistant nicht mehr.');
		expect(bad().temperatur).toBe(21.4);
	});
	it('kam aus der Datei einer, der in Home Assistant nicht als Temperatur gilt, steht er trotzdem da und lässt sich behalten', async () => {
		s.dazu('sensor.selbst_gebaut', '19', { friendly_name: 'Selbst gebaut' });
		await db.update(raum).set({ temperatur: 'sensor.selbst_gebaut' }).where(eq(raum.id, 'bad'));
		await neu_einlesen();
		expect(bad().temperatur).toBe(19);
		const [t] = await seite();
		expect([t.gewaehlt, t.hier.some((x) => x.id === 'sensor.selbst_gebaut')]).toEqual(['sensor.selbst_gebaut', true]);
		expect((await waehlen({ temperatur: 'sensor.selbst_gebaut', name: 'Bad' })).status).toBe(200);
	});
});
