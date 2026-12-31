/** Ein Tag zum Abspielen: was daraus wird, was war, und wer ihn sehen darf. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { offene } from '#lib/haus';
import { anfang, ereignisse, haus_um, leiste, stand_um, stelle_von, tage_bis, tagestitel, type Tagesfilm } from '#lib/rueckblick';
import { tag_ausgeschrieben, tag_beginn, tag_schluessel } from '#lib/zeit';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { zugang } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { haus, haus_beenden, neu_einlesen, noetig, verbinden } from '#lib/server/haus';
import { rueckblick } from '#lib/server/rueckblick';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, g, h, leeren, person, r, rufen } from './hilfe';

const VON = 1_000_000;
const um = (stunde: number, minute = 0) => VON + stunde * 3600 + minute * 60;
const film = (mehr: Partial<Tagesfilm> = {}): Tagesfilm => ({ tag: '2027-05-01', von: VON, ende: VON + 86_400, bis: VON + 86_400, geraete: {}, leuchten: {}, takt: 43_200, himmel: [[90, 20, 1], null], sonne: [1500, null], da: [[VON, true]], ...mehr });
const am_haus = h([
	g('cover.tor', 'tor', { lang: 'Garagentor', stand: 'zu' }),
	g('light.a', 'licht', { an: true, hell: 40 }),
	g('light.b', 'licht', {}),
	g('cover.r1', 'rollladen', { pos: 0 }),
	g('cover.r2', 'rollladen', { pos: 0 }),
	g('sensor.wm', 'maschine', { lang: 'Waschmaschine', symbol: 'waschmaschine' }),
	g('sensor.ww', 'maschine', { lang: 'Warmwasser', symbol: 'warmwasser' }),
	g('binary_sensor.garten', 'oeffnung', { form: 'terrasse', stand: 'zu', nur_weg: true }),
	g('person.anna', 'person', { lang: 'Anna', da: true })
], [r('kueche', { temperatur: 21 })], { leistung: { netz: 200, sonne: 0, haus: 200 } });

describe('Das Haus von damals', () => {
	it('zeigt je Gerät den letzten Stand bis dahin', () => {
		const l: [number, string][] = [[10, 'a'], [20, 'b'], [30, 'c']];
		expect([5, 10, 19, 20, 99].map((t) => stand_um(l, t))).toEqual([undefined, 'a', 'a', 'b', 'c']);
		expect(stand_um([], 5)).toBeUndefined();
	});
	it('Lampen, Rollläden und Tor von damals, Temperaturen und Personen gar nicht', () => {
		const f = film({ geraete: { 'light.a': [[VON, { an: false, hell: null, weg: false }], [um(7), { an: true, hell: 80, weg: false }]], 'cover.tor': [[um(8), { stand: 'offen', faehrt: null, weg: false }]] } });
		const x = haus_um(am_haus, f, um(7, 30));
		expect(x.geraete['light.a']).toMatchObject({ an: true, hell: 80 });
		// Vom Tor weiß der Verlauf erst ab acht etwas.
		expect(x.geraete['cover.tor'].weg).toBe(true);
		expect([x.geraete['person.anna'], x.raeume[0].temperatur, x.leistung]).toEqual([undefined, null, { netz: null, haus: null, sonne: 1500 }]);
		expect([x.himmel, haus_um(am_haus, f, um(13)).himmel]).toEqual([{ azimut: 90, hoehe: 20, scheint: 1 }, null]);
	});
	it('was der Verlauf nicht kennt, ist unbekannt und nicht so wie heute', () => {
		const x = haus_um(h([g('light.a', 'licht', { an: true, hell: 40 }), g('cover.tor', 'tor', { stand: 'offen' }), g('switch.k', 'schalter', { an: true })], [], { leuchten: [{ id: 'light.a1', lampe: 'light.a', lumen: 800, weite: 3, an: true, hell: 40, weg: false }] }), film({ da: [[VON, null]] }), um(9));
		expect(x.geraete['light.a']).toMatchObject({ an: false, weg: true });
		expect(x.geraete['cover.tor']).toMatchObject({ stand: null, weg: true });
		expect([x.geraete['switch.k'], x.leuchten[0].an, x.leuchten[0].weg, x.geraete.jemand.weg]).toEqual([undefined, false, true, true]);
	});
	it('die Gartentür fällt nur auf, wenn keiner da war', () => {
		const f = film({ geraete: { 'binary_sensor.garten': [[VON, { stand: 'offen', weg: false }]] }, da: [[VON, true], [um(12), false]] });
		const auf = (t: number) => { const x = haus_um(am_haus, f, t); return [offene(x).length, Object.values(x.geraete).filter((y) => y.art === 'person').map((y) => [y.lang, y.da])]; };
		expect([auf(um(10)), auf(um(13))]).toEqual([[1, [['', true]]], [1, [['', false]]]]);
	});
});

describe('Was war', () => {
	const f = film({
		geraete: {
			'cover.tor': [[VON, { stand: 'zu' }], [um(7, 50), { stand: 'offen', faehrt: 'auf' }], [um(7, 51), { stand: 'offen', faehrt: null }], [um(7, 52), { stand: 'zu' }], [um(9), { weg: true, stand: null }], [um(9, 1), { stand: 'zu' }]],
			'cover.r1': [[VON, { pos: 0 }], [um(8), { pos: 50 }], [um(8, 1), { pos: 100 }], [um(20), { pos: 0 }]],
			'cover.r2': [[VON, { pos: 0 }], [um(8, 1), { pos: 100 }]],
			'sensor.wm': [[VON, { an: false }], [um(10), { an: true }], [um(10, 2), { an: false }], [um(11), { an: true }], [um(13), { an: false }]],
			'sensor.ww': [[VON, { an: false }], [um(5), { an: true }], [um(6), { an: false }]],
			'light.a': [[VON, { an: false }], [um(1), { an: true }], [um(1, 5), { an: false }], [um(6, 30), { an: true }], [um(22), { an: false }]]
		},
		da: [[VON, true], [um(14), false], [um(18), true]]
	});
	it('nennt das Tor, die Rollläden zusammen, was jemand angestellt hat und wann keiner da war', () => {
		expect(ereignisse(am_haus, f).map((e) => [(e.t - VON) / 60, e.bis ? (e.bis - VON) / 60 : null, e.text])).toEqual([
			[470, 472, 'Garagentor offen'],
			[480, null, 'Rollläden hoch'],
			[660, 780, 'Waschmaschine'],
			[840, 1080, 'Keiner da']
		]);
	});
	it('ein Aussetzer ist kein Ereignis', () => expect(ereignisse(am_haus, f).filter((e) => e.t >= um(9) && e.t < um(10))).toEqual([]));
	it('eine lange Lücke beendet, was davor war: Was darin geschah, weiß niemand', () => {
		const tor = (l: [number, object][]) => ereignisse(am_haus, film({ geraete: { 'cover.tor': [[VON, { stand: 'zu' }], ...l] as never } })).map((e) => [(e.t - VON) / 60, e.bis && (e.bis - VON) / 60]);
		expect(tor([[um(8), { stand: 'offen' }], [um(9), { weg: true, stand: null }], [um(9, 5), { stand: 'offen' }], [um(10), { stand: 'zu' }]]), 'ein Neustart').toEqual([[480, 600]]);
		expect(tor([[um(8), { stand: 'offen' }], [um(9), { weg: true, stand: null }], [um(12), { stand: 'offen' }], [um(13), { stand: 'zu' }]])).toEqual([[480, 540], [720, 780]]);
		expect(tor([[um(8), { stand: 'offen' }]]), 'dauert noch').toEqual([[480, undefined]]);
	});
	it('„Keiner da“ nur, wenn es sicher ist', () => {
		const da = (l: [number, boolean | null][]) => ereignisse(am_haus, film({ da: l })).map((e) => [e.text, (e.t - VON) / 3600]);
		expect(da([[VON, true], [um(9), null], [um(12), true]])).toEqual([]);
		expect(da([[VON, null], [um(9), false], [um(12), true]])).toEqual([['Keiner da', 9]]);
	});
	it('fängt kurz vor dem ersten Licht am Morgen an, nicht bei dem in der Nacht', () => expect((anfang(am_haus, f) - VON) / 60).toBe(6 * 60 + 15));
	it('früh am Morgen fängt er um Mitternacht an, sonst wäre er gleich vorbei', () => expect(anfang(am_haus, { ...f, bis: um(6, 40) })).toBe(VON));
	it('die Stunden stehen auch bei der Zeitumstellung richtig', () => {
		const kurz = { ...f, ende: VON + 23 * 3600 };
		expect([0, 12, 24].map((x) => stelle_von(f, x))).toEqual([0, 0.5, 1]);
		// Um zwölf sind an einem Tag mit 23 Stunden erst elf vergangen.
		expect(stelle_von(kurz, 12)).toBeCloseTo(11 / 23, 5);
	});
	it('die Leiste zeigt Licht, Sonne und was offen war, und hört heute dort auf, wo jetzt ist', () => {
		const l = leiste(am_haus, f, 24);
		expect([l.licht[5] > 0, l.licht[7] > 0, l.licht[23] > 0]).toEqual([false, true, false]);
		expect([l.sonne, l.offen]).toEqual([[[0, 12]], []]);
		expect(leiste(am_haus, { ...f, bis: um(6) }, 24).licht).toHaveLength(6);
	});
});

describe('Tage', () => {
	it('beginnen um Mitternacht in Berlin, auch bei der Zeitumstellung', () => {
		expect(new Date(tag_beginn('2027-03-28') * 1000).toISOString()).toBe('2027-03-27T23:00:00.000Z');
		expect(new Date(tag_beginn('2027-03-29') * 1000).toISOString()).toBe('2027-03-28T22:00:00.000Z');
		expect((tag_beginn('2027-11-01') - tag_beginn('2027-10-31')) / 3600).toBe(25);
		expect(tag_ausgeschrieben('2026-12-23')).toBe('Mittwoch, 23.\u00a0Dezember');
	});
	it('über Silvester wird aus „Heute“ „Gestern“, und der neue Tag lässt sich anwählen', () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const sicht = (zeit: string) => {
			vi.setSystemTime(zeit);
			const heute = tag_schluessel(new Date());
			return ['2026-12-21', '2026-12-30', '2026-12-31', '2027-01-01'].map((t) => (tage_bis(heute).includes(t) ? tagestitel(t, heute) : '–'));
		};
		expect(sicht('2026-12-31T23:59:30+01:00')).toEqual(['Montag', 'Gestern', 'Heute', '–']);
		// In UTC ist da noch das alte Jahr.
		expect(sicht('2027-01-01T00:00:30+01:00')).toEqual(['–', 'Mittwoch', 'Gestern', 'Heute']);
		vi.useRealTimers();
	});
	it('jeder Tag kommt einmal, auch wenn einer 23 oder 25 Stunden hat', () => {
		for (const heute of ['2027-01-03', '2027-03-30', '2027-11-02', '2028-03-01']) expect(tage_bis(heute).map(tag_beginn).every((s, i, l) => !i || Math.abs(s - l[i - 1] - 86_400) <= 3600), heute).toBe(true);
		expect(tage_bis('2028-03-01').slice(-3)).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
	});
});

describe('Am Haus', () => {
	let s: Spielhaus;
	const TAG = '2027-05-04', AB = Date.parse('2027-05-04T00:00:00+02:00') / 1000;
	const JETZT = Date.parse('2027-05-05T10:00:00+02:00') / 1000;
	const cookies: Record<string, { hus_sitzung: string }> = {};
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		await leeren();
		s = await spielhaus({ zeit: 'tag' });
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		for (const [name, rolle] of [['Anna', 'alles'], ['Ida', 'kind']] as const) cookies[name] = { hus_sitzung: (await sitzung_anlegen((await person(name, { rolle })).id, 'Test')).id };
		const lampe = Object.values(haus().geraete).find((x) => x.art === 'licht')!.id;
		s.verlauf.set(lampe, [{ s: 'on', a: { brightness: 128, supported_color_modes: ['brightness'] }, lu: AB }, { s: 'on', a: { brightness: 255 }, lu: AB + 100 }, { s: 'on', lu: AB + 200 }, { s: 'off', a: {}, lu: AB + 300 }]);
		const [a, b] = Object.values(haus().geraete).filter((x) => x.art === 'person').map((x) => x.id);
		s.verlauf.set(a, [{ s: 'home', lu: AB }, { s: 'not_home', lu: AB + 3600 }, { s: 'home', lu: AB + 9000 }]);
		s.verlauf.set(b, [{ s: 'home', lu: AB }, { s: 'not_home', lu: AB + 7200 }, { s: 'unavailable', lu: AB + 7300 }, { s: 'not_home', lu: AB + 8000 }]);
		for (const x of Object.values(haus().geraete).filter((y) => y.art === 'person').slice(2)) s.verlauf.set(x.id, [{ s: 'not_home', lu: AB }]);
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		vi.restoreAllMocks();
	});
	it('liest den Tag in der Sprache von Hus, Gleiches nur einmal', async () => {
		const f = await rueckblick(TAG, JETZT);
		const [id, l] = Object.entries(f.geraete).find(([, l]) => l.length === 3)!;
		expect([haus().geraete[id].art, l]).toEqual(['licht', [[AB, { an: true, hell: 50, weg: false }], [AB + 100, { an: true, hell: 100, weg: false }], [AB + 300, { an: false, hell: null, weg: false }]]]);
		expect([f.von, f.bis, f.himmel.length]).toEqual([AB, AB + 86_400, 288]);
	});
	it('zwei Dächer zählen zusammen, auch wenn eins in Kilowatt misst. Schweigt eins, zählt das andere', async () => {
		const dach = (id: string, einheit: string) => (s.dazu(`sensor.${id}`, '0', { friendly_name: id, unit_of_measurement: einheit, device_class: 'power' }), { type: 'solar', stat_rate: `sensor.${id}` });
		const prefs = s.energie.prefs;
		s.energie.prefs = { energy_sources: [dach('sued', 'W'), dach('ost', 'kW'), dach('fremd', 'A')] };
		await neu_einlesen();
		const [um6, um7] = [6, 7].map((h) => AB + h * 3600);
		s.verlauf.set('sensor.sued', [{ s: '800', a: {}, lu: um6 }, { s: '900', lu: um7 }]);
		s.verlauf.set('sensor.ost', [{ s: '0.35', a: {}, lu: um6 }, { s: 'unavailable', lu: um7 }]);
		s.verlauf.set('sensor.fremd', [{ s: '6', a: {}, lu: um6 }]);
		const { sonne } = await rueckblick(TAG, JETZT);
		expect([5, 6, 7].map((h) => sonne[h * 12 + 1])).toEqual([null, 1150, 900]);
		s.energie.prefs = prefs;
		await neu_einlesen();
	});
	it('sagt, ob jemand da war, und nie, wer', async () => {
		const f = await rueckblick(TAG, JETZT);
		// Von 7300 bis 8000 meldet sich eine Person nicht: Dann heißt es nicht „keiner“.
		expect(f.da).toEqual([[AB, true], [AB + 7200, false], [AB + 7300, null], [AB + 8000, false], [AB + 9000, true]]);
		expect(JSON.stringify(f)).not.toMatch(/person\.|home/);
	});
	/** Wie oft Hus den Verlauf eines Tages geholt hat. */
	const gefragt = async (tun: () => Promise<unknown>) => {
		const f = vi.spyOn(s.verlauf, 'get');
		await tun();
		const n = f.mock.calls.length / Math.max(1, new Set(f.mock.calls.map(([x]) => x)).size);
		f.mockRestore();
		return n;
	};
	it('fragt einen vergangenen Tag nur einmal, auch wenn zwei zugleich fragen', async () => {
		expect(await gefragt(() => Promise.all([rueckblick('2027-05-03', JETZT), rueckblick('2027-05-03', JETZT)]))).toBe(1);
		expect(await gefragt(() => rueckblick('2027-05-03', JETZT + 9000))).toBe(0);
	});
	it('den heutigen wieder, und was gestern „heute“ war, ist kein fertiger Tag', async () => {
		expect((await rueckblick('2027-05-05', JETZT)).bis).toBe(JETZT);
		expect((await rueckblick('2027-05-05', JETZT + 90)).bis).toBe(JETZT + 90);
		expect((await rueckblick('2027-05-05', JETZT + 86_400)).bis).toBe(tag_beginn('2027-05-06'));
	});
	it('nach einem Umbau gilt nichts Gemerktes mehr', async () => {
		await rueckblick(TAG, JETZT);
		await neu_einlesen();
		expect(await gefragt(() => rueckblick(TAG, JETZT))).toBe(1);
	});
	it('wird umgebaut, während er liest, liest er noch einmal: Der Film gehört zu den Räumen auf der Seite', async () => {
		const l = noetig();
		const echt = l.frage.bind(l);
		let gebaut = 0;
		const frage = vi.spyOn(l, 'frage').mockImplementation(async (m, ms) => {
			const r = await echt(m, ms);
			if (m.type === 'history/history_during_period' && !gebaut++) await neu_einlesen();
			return r as never;
		});
		expect(await gefragt(() => rueckblick('2027-05-01', JETZT))).toBe(2);
		frage.mockRestore();
		expect(await gefragt(() => rueckblick('2027-05-01', JETZT))).toBe(0);
	});
	it('kurz nach Mitternacht ist der Anfang von gestern nicht der ganze Tag', async () => {
		const mitternacht = tag_beginn('2027-05-06');
		expect((await rueckblick('2027-05-05', mitternacht - 20)).bis).toBe(mitternacht - 20);
		expect((await rueckblick('2027-05-05', mitternacht + 20)).bis).toBe(mitternacht);
	});
	it('was Home Assistant zu einem Fehler sagt, bleibt im Log', async () => {
		s.stoerung.bei = { frage: 'history/history_during_period', tun: () => { throw new Error('person.anna ist kaputt'); } };
		await expect(rueckblick('2027-05-02', JETZT)).rejects.toThrow('Home Assistant hat diesen Tag nicht geliefert.');
		expect((await rueckblick('2027-05-02', JETZT)).tag).toBe('2027-05-02');
	});
	it('andere Tage gibt es nicht', async () => {
		for (const t of ['2027-05-06', '2027-04-24', '2027-02-30', 'gestern', '', '2027-5-4']) await expect(rueckblick(t, JETZT), t).rejects.toThrow('Diesen Tag kennt Hus nicht.');
	});
	it('ohne Wunsch kommt gestern, an Neujahr also Silvester, und was nicht im Angebot ist, auch', async () => {
		const davor = Date.now();
		vi.setSystemTime('2027-01-01T00:05:00+01:00');
		const tag = async (wunsch = '') => (await rufen('GET', `/rueckblick${wunsch && `?tag=${wunsch}`}`, { cookies: cookies.Anna })).daten.tag;
		expect([await tag(), await tag('2027-01-01'), await tag('2026-12-22'), await tag('2026-12-21'), await tag('2027-01-02')]).toEqual(['2026-12-31', '2027-01-01', '2026-12-22', '2026-12-31', '2026-12-31']);
		vi.setSystemTime(davor);
	});
	it('von den Schaltern kennt er nur den eines Bildschirms, dessen Schein im Plan liegt', async () => {
		s.dazu('switch.monitor', 'on', { friendly_name: 'Infotafel' }, 'kueche');
		for (const id of ['switch.monitor', 'switch.kaffeemaschine']) s.verlauf.set(id, [{ s: 'on', a: {}, lu: AB }, { s: 'off', lu: AB + 600 }]);
		const plan = (bildschirme: object[]) => ({ geraete: { 'switch.monitor': { sichtbar: true }, 'switch.kaffeemaschine': { sichtbar: true } }, einstellungen: { grundriss: { etagen: { eg: { raeume: { kueche: { feld: [[0, 0, 4, 4]] } }, bildschirme } } } } });
		const schalter = async (bildschirme: object[]) => {
			await einrichtung_laden(JSON.stringify(plan(bildschirme)));
			await neu_einlesen();
			return Object.fromEntries(Object.entries((await rueckblick(TAG, JETZT)).geraete).filter(([id]) => id.startsWith('switch.')));
		};
		expect(await schalter([])).toEqual({});
		expect(await schalter([{ id: 'switch.monitor', ort: [2, 0], breite: 0.6, nach: 's' }])).toEqual({ 'switch.monitor': [[AB, { an: true, weg: false }], [AB + 600, { an: false, weg: false }]] });
	});
	it('zeigt im Rückblick die Fahrt mit dem Handsender und lässt den ausgeblendeten Torkontakt selbst weg', async () => {
		const tor = 'cover.garagentor', kontakt = 'binary_sensor.torkontakt';
		s.dazu(kontakt, 'off', { friendly_name: 'Torkontakt', device_class: 'garage_door' }, 'garage');
		s.setzen(tor, 'closed', { assumed_state: true });
		s.verlauf.set(tor, [{ s: 'closed', a: { assumed_state: true }, lu: AB }]);
		s.verlauf.set(kontakt, [{ s: 'off', a: { device_class: 'garage_door', last_seen: AB }, lu: AB }, { s: 'on', lu: AB + 600 }, { s: 'off', lu: AB + 1200 }]);
		await einrichtung_laden(JSON.stringify({ geraete: { [tor]: { angaben: { torkontakt: kontakt } }, [kontakt]: { sichtbar: false } } }));
		await neu_einlesen();
		const f = await rueckblick(TAG, JETZT);
		expect(f.geraete[kontakt]).toBeUndefined();
		expect(f.geraete[tor]?.map(([um, g]) => [um, g.stand])).toEqual([[AB, 'zu'], [AB + 600, 'offen'], [AB + 1200, 'zu']]);
	});
	it('Kinder und Fremde sehen ihn nicht', async () => {
		const weg = '/rueckblick/film?tag=2027-05-04';
		expect((await rufen('GET', weg, { cookies: cookies.Ida })).status).toBe(403);
		expect((await rufen('GET', '/rueckblick', { cookies: cookies.Ida })).kopf.get('location')).toBe('/jetzt');
		expect((await rufen('GET', weg)).status).not.toBe(200);
		const anna = await rufen('GET', '/rueckblick', { cookies: cookies.Anna });
		expect(JSON.stringify(anna.daten)).toEqual(expect.not.stringMatching(/geraete|person/));
		expect((await rufen('GET', '/rueckblick/film?tag=2020-01-01', { cookies: cookies.Anna })).status).toBe(404);
	});
});
