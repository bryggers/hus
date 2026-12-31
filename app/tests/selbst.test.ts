/** Maschinen, die selbst sagen, was sie tun: jede Integration mit ihren eigenen Wörtern, und daraus dieselbe Mitteilung wie am Strom. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { maschine_text } from '#lib/jetzt';
import { deuten } from '#lib/server/ha/modell';
import { lage, selbst, type Meldung } from '#lib/selbst';
import { db } from '#lib/server/db';
import { benutzer, fertigMeldung, pushAnmeldung, zugang } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { fuer_die_wand } from '#lib/server/fuer_die_wand';
import type { Leitung } from '#lib/server/ha/leitung';
import type { Def, HaZustand } from '#lib/server/ha/modell';
import { haus, haus_beenden, maschinen_pruefen, meldende_maschinen, neu_einlesen, verbinden } from '#lib/server/haus';
import { selbst_einrichten, selbst_gemeldet, selbst_lesen, selbst_zu_ende } from '#lib/server/selbst';
import { leiste } from '#lib/wand';
import { stunde_jetzt } from '#lib/zeit';
import { ANFANG, gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person } from './hilfe';

const schicken = vi.hoisted(() => vi.fn(async (_g: { endpoint: string }, _inhalt: string) => ({ statusCode: 201 })));
vi.mock('web-push', async (echt) => ({ ...((await echt()) as object), sendNotification: schicken }));
vi.mock('./umgebung', async (echt) => {
	const { publicKey, privateKey } = (await vi.importActual<typeof import('web-push')>('web-push')).generateVAPIDKeys();
	return { ...((await echt()) as object), VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: 'mailto:anna@example.net' };
});

describe('Die Wörter', () => {
	it.each([
		['Home Connect', 'run pause actionrequired', 'finished', 'aborting error', 'inactive ready delayedstart'],
		['Miele', 'in_use pause rinse_hold', 'program_ended', 'program_interrupted failure', 'off on idle programmed waiting_to_start not_connected'],
		['SmartThings', 'run pause wash ai_rinse spin drying', 'finish finished wrinkle_prevent', '', 'stop none delay_wash'],
		['SmartThings, Ofen und Trockner', 'cooking fast_preheat searing warming defrosting stone_heating internal_care', 'finished', '', 'ready scheduled_start'],
		['LG', 'running rinsing spinning drying soaking', 'end done complete wrinkle_care', 'error cancel', 'power_off initial standby reserved'],
		['LG, Ofen und Pflege', 'cook cooking_in_progress preheat_complete proofing sterilize detergent_amount display_loadsize frozen_prevent_running', 'cook_complete', '', 'power_on reservation'],
		['Whirlpool', 'running_maincycle cycle_washing pause', 'complete', 'exception power_failure', 'standby setting delay_countdown'],
		['Electrolux', 'running paused', 'end_of_cycle', 'alarm', 'off idle ready_to_start delayed_start'],
		['ein eigener Sensor', 'läuft Trocknet', 'fertig Beendet', 'Abgebrochen', 'aus bereit']
	])('%s', (_, laeuft, fertig, abgebrochen, ruht) => {
		for (const [soll, l] of [['laeuft', laeuft], ['fertig', fertig], ['abgebrochen', abgebrochen], ['ruht', ruht]] as const) for (const s of l.split(' ').filter(Boolean)) expect([s, lage('sensor.x', s)]).toEqual([s, soll]);
	});
	it('„on“ heißt bei einem Schalter oder Kontakt, dass sie läuft, an einem Sensor nur, dass sie an ist', () => {
		expect([lage('binary_sensor.x', 'on'), lage('switch.x', 'on'), lage('sensor.x', 'on'), lage('binary_sensor.x', 'off')]).toEqual(['laeuft', 'laeuft', 'ruht', 'ruht']);
		expect(['unavailable', 'unknown', ''].map((s) => lage('sensor.x', s))).toEqual([null, null, null]);
	});
});

it('Ein Wort, das Hus nicht kennt, steht da, statt „aus“: Ob sie läuft, weiß dann niemand', () => {
	const text = (id: string, state: string, mehr = {}) => maschine_text(deuten({ id, art: 'maschine', name: 'A', lang: 'A', raum: null, symbol: 'waschmaschine', rang: 1, ...mehr }, { state, attributes: {}, seit: 0 }), new Date());
	expect([text('sensor.a', 'Kurzprogramm 3'), text('sensor.a', 'standby'), text('sensor.a', 'on'), text('sensor.a', 'run'), text('binary_sensor.a', 'off')]).toEqual(['meldet „Kurzprogramm 3“', 'aus', 'aus', 'läuft', 'aus']);
	// Eine Zahl ist kein Wort: Dort sagt der Strom, ob sie läuft.
	expect(text('sensor.a', '2.4')).toBe('aus');
});

describe('Wann sie fertig war', () => {
	/** Minuten und Zustände. */
	const nach = (id: string, jetzt: number, ...l: [min: number, s: string][]) => {
		const { von, ende } = selbst(id, l.map(([min, s]): Meldung => ({ s, lu: min * 60 })), jetzt * 60);
		return { laeuft: von === null ? null : von / 60, ende: ende && [ende.von / 60, ende.um / 60, ende.gesehen] };
	};
	const HC = 'sensor.betriebszustand';
	it('sagt sie es selbst, gilt es sofort und bleibt, auch wenn sie danach ausgeht', () => {
		expect(nach(HC, 50, [0, 'ready'], [5, 'run'])).toEqual({ laeuft: 5, ende: null });
		expect(nach(HC, 95, [0, 'ready'], [5, 'run'], [40, 'pause'], [42, 'run'], [95, 'finished'])).toEqual({ laeuft: null, ende: [5, 95, true] });
		expect(nach(HC, 200, [5, 'run'], [95, 'finished'], [110, 'inactive'])).toEqual({ laeuft: null, ende: [5, 95, true] });
		expect(nach(HC, 121, [5, 'run'], [95, 'finished'], [120, 'run'])).toEqual({ laeuft: 120, ende: null });
	});
	it('bricht jemand ab, ist sie nicht fertig', () => {
		expect(nach(HC, 60, [5, 'run'], [40, 'aborting'], [41, 'ready'])).toEqual({ laeuft: null, ende: null });
	});
	it('kennt sie kein Wort dafür, zählt, dass sie drei Minuten still ist. Kürzer war es eine Pause', () => {
		const EIGEN = 'binary_sensor.waschmaschine_laeuft';
		expect(nach(EIGEN, 92, [5, 'on'], [90, 'off'])).toEqual({ laeuft: 5, ende: null });
		expect(nach(EIGEN, 93, [5, 'on'], [90, 'off'])).toEqual({ laeuft: null, ende: [5, 90, true] });
		expect(nach(EIGEN, 100, [5, 'on'], [40, 'off'], [42, 'on'], [90, 'off'])).toEqual({ laeuft: null, ende: [5, 90, true] });
		expect(nach(EIGEN, 100, [5, 'on'], [12, 'off']), 'nur eingeschaltet und nachgesehen').toEqual({ laeuft: null, ende: null });
		expect(nach('sensor.wm', 100, [5, 'run'], [90, 'stop']), 'SmartThings').toEqual({ laeuft: null, ende: [5, 90, true] });
	});
	it('schwieg sie um das Ende herum, hat es Hus nicht gesehen', () => {
		expect(nach(HC, 100, [5, 'run'], [60, 'unavailable'], [95, 'finished']).ende).toEqual([5, 95, false]);
		expect(nach(HC, 100, [5, 'run'], [30, 'unavailable'], [32, 'run'], [95, 'finished']).ende).toEqual([5, 95, true]);
	});
	it('startet Home Assistant danach neu, war es kein zweites Mal', () => {
		expect(nach(HC, 130, [5, 'run'], [95, 'finished'], [120, 'unavailable'], [121, 'finished']).ende).toEqual([5, 95, true]);
		expect(nach(HC, 130, [120, 'unavailable'], [121, 'finished']).ende, 'was davor war, weiß niemand').toBeNull();
	});
});

describe('Liest Hus den Verlauf nach', () => {
	const ID = 'sensor.waschmaschine';
	/** Im Verlauf steht nur, dass sie anfing. `waehrend` geschieht, bis die Antwort da ist, `jetzt` meldet sie danach. */
	const lesen = async (waehrend: () => void, jetzt?: HaZustand) => {
		selbst_einrichten([]);
		selbst_einrichten([{ id: ID, art: 'maschine', symbol: 'waschmaschine' } as Def]);
		await selbst_lesen({ frage: async () => (waehrend(), { [ID]: [{ s: 'run', lu: 600.4 }] }) } as unknown as Leitung, 6100, () => jetzt);
		return selbst_zu_ende(6100).map(({ ende }) => ende);
	};
	const fertig: HaZustand = { state: 'finished', attributes: {}, seit: 6000 };
	afterAll(() => selbst_einrichten([]));
	it('geht nicht verloren, was sie währenddessen meldet, oder was dort noch nicht steht', async () => {
		const soll = [{ von: 600, um: 6000, gesehen: true }];
		expect(await lesen(() => selbst_gemeldet(ID, fertig))).toMatchObject(soll);
		expect(await lesen(() => {}, fertig)).toMatchObject(soll);
		expect(await lesen(() => {}, { ...fertig, state: 'run', seit: 600 })).toEqual([]);
	});
});

describe('Am Haus', () => {
	const [WM, ENDE] = ['sensor.waschmaschine_betriebszustand', 'sensor.waschmaschine_endzeit'];
	let s: Spielhaus;
	const jetzt = ANFANG / 1000;
	const da = () => haus().geraete[WM];
	const gesagt = () => schicken.mock.calls.map(([, inhalt]) => JSON.parse(inhalt).titel);
	const pruefen = async () => {
		await maschinen_pruefen();
		await new Promise((f) => setTimeout(f, 60));
	};
	gestellte_zeit();
	beforeAll(async () => {
		for (const m of ['log', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {});
		await leeren();
		s = await spielhaus({ zeit: 'tag', erlebt: true });
		s.dazu(WM, 'run', { friendly_name: 'Waschmaschine Betriebszustand' }, 'hwr');
		s.dazu(ENDE, new Date((jetzt + 1510) * 1000).toISOString(), { friendly_name: 'Endzeit', device_class: 'timestamp' }, 'hwr');
		// Vor einer Stunde angefangen, vor zehn Minuten kurz angehalten.
		s.erlebt(WM, [[9 * 3600, 'ready'], [3600, 'run'], [600, 'pause'], [560, 'run']]);
		s.setzen(WM, 'run', undefined, jetzt - 560);
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		const anna = await person('Anna', { ruheVon: null, ruheBis: null });
		await db.insert(pushAnmeldung).values({ benutzerId: anna.id, endpunkt: 'https://push.example.net/anna', p256dh: 'p', auth: 'a' });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		await einrichtung_laden(JSON.stringify({ geraete: { [WM]: { art: 'maschine', sichtbar: true, name: 'Waschmaschine', symbol: 'waschmaschine', angaben: { fertig_um: ENDE } } } }));
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		vi.restoreAllMocks();
	});
	it('steht da, seit wann sie läuft, auch über die Pause hinweg, und an der Wand, bis wann', async () => {
		await bis(() => Math.abs((da()?.seit ?? 0) - jetzt + 3600) <= 2);
		const um = Math.round((jetzt + 1510) / 300) * 300;
		expect(da()).toMatchObject({ an: true, art: 'maschine', symbol: 'waschmaschine', fertig_um: um });
		const platz = leiste(fuer_die_wand(haus()), [], new Date(jetzt * 1000)).find((p) => p.id === WM);
		expect(platz).toMatchObject({ name: 'Waschmaschine', wert: expect.stringMatching(/^bis \d\d:\d\d$/) });
	});
	it('sie steht unter „Mitteilungen“, obwohl Hus keinen Strom von ihr kennt', () => {
		expect(meldende_maschinen()).toContainEqual({ id: WM, name: 'Waschmaschine', symbol: 'waschmaschine' });
	});
	it('wird sie fertig, kommt eine Mitteilung, und nach einem Neueinlesen nicht noch eine', async () => {
		await pruefen();
		expect(gesagt()).toEqual([]);
		s.setzen(WM, 'finished');
		await bis(() => da().an === false);
		await bis(async () => (await pruefen(), gesagt().length > 0));
		expect(gesagt()).toEqual(['Waschmaschine ist fertig']);
		expect(Math.abs(da().fertig!.von - jetzt + 3600)).toBeLessThanOrEqual(2);
		expect(da()).not.toHaveProperty('fertig_um');
		// An der Wand steht es noch fünf Minuten. Was sie danach meldet, ändert daran nichts.
		const an_der_wand = (nach_s: number) => leiste(fuer_die_wand(haus()), [], new Date((da().fertig!.erkannt + nach_s) * 1000)).find((p) => p.id === WM)?.wert;
		expect([an_der_wand(10), an_der_wand(310)]).toEqual(['fertig', undefined]);
		s.setzen(WM, 'inactive');
		await neu_einlesen();
		await pruefen();
		expect(gesagt()).toHaveLength(1);
	});
	it('was in der Nachtruhe fertig wurde, meldet sich danach nicht mehr, wenn sie schon wieder läuft', async () => {
		const davor = gesagt().length;
		/** Was sie dann sagt, und danach: wie viele Mitteilungen seitdem hinausgingen, und ob noch eine aussteht. */
		const um = async (nach_s: number, zustand: string) => {
			vi.setSystemTime((jetzt + nach_s) * 1000);
			s.setzen(WM, zustand, undefined, jetzt + nach_s);
			await bis(() => da().an === (zustand === 'run'));
			await pruefen();
			return [gesagt().length - davor, ...(await db.select().from(fertigMeldung)).map((x) => x.offen)];
		};
		const heute = Date.now();
		expect(await um(3 * 3600, 'run')).toEqual([0, false]);
		const stunde = stunde_jetzt();
		await db.update(benutzer).set({ ruheVon: stunde, ruheBis: (stunde + 4) % 24 });
		expect(await um(4 * 3600, 'finished'), 'vorgemerkt').toEqual([0, true]);
		expect(await um(5 * 3600, 'run')).toEqual([0, false]);
		await db.update(benutzer).set({ ruheVon: null, ruheBis: null });
		expect(await um(6 * 3600, 'run')).toEqual([0, false]);
		vi.setSystemTime(heute);
	});
	it('eine alte Endzeit vom letzten Mal sagt nichts', async () => {
		s.setzen(ENDE, new Date((jetzt - 7200) * 1000).toISOString());
		s.setzen(WM, 'run');
		await bis(() => da().an === true);
		expect(da()).not.toHaveProperty('fertig_um');
	});
	it('die Endzeit gibt es nur an Maschinen und an Schaltern mit einem Programm', async () => {
		const laden = (id: string, z: object) => einrichtung_laden(JSON.stringify({ geraete: { [id]: { angaben: { fertig_um: ENDE }, ...z } } }));
		await expect(laden('binary_sensor.badtuer', {})).rejects.toThrow('„fertig_um“ gibt es nur bei Schaltern und bei „art“ maschine.');
		await expect(laden('switch.kaffee', {})).rejects.toThrow('gehört zu einem „programm“');
	});
});
