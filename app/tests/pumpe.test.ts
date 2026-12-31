/** Eine Pumpe an einem Schalter: ob sie läuft, was sie zieht, ihr Not-Aus, und dass Hus sie nur in der Saison zeigt. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { raum_stand, raum_zeile } from '#lib/hausbild';
import { arbeitet, meldungen } from '#lib/jetzt';
import { auswahl } from '#lib/server/anpassen';
import { db } from '#lib/server/db';
import { geraet, zugang } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { haus, haus_beenden, neu_bauen, verbinden } from '#lib/server/haus';
import { ablesen, bauplan, zuhoeren, type HaZustand, type Register } from '#lib/server/ha/modell';
import { vorab } from '#lib/vorab';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, g, h, leeren, r } from './hilfe';

const PUMPE = 'switch.pumpe';
const SAISON = 'input_boolean.pumpe_saison';
const ANGABEN = { laeuft: 'binary_sensor.pumpe_laeuft', leistung: 'sensor.pumpe_leistung', stoerung: 'binary_sensor.pumpe_not_aus', nur_wenn: SAISON };
const JETZT = new Date('2027-06-12T14:30:00+02:00');

describe('Im Modell', () => {
	const z = (state: string, seit = 0, einheit?: string): HaZustand => ({ state, attributes: einheit ? { unit_of_measurement: einheit } : {}, seit });
	const register: Register = { bereiche: [{ area_id: 'garten', name: 'Garten' }], etagen: [], geraete: [], entities: [{ entity_id: PUMPE, area_id: 'garten' }] };
	const mit = (l: Record<string, HaZustand>) => {
		const zustaende = new Map(Object.entries({ [PUMPE]: z('on', 100), [ANGABEN.laeuft]: z('off', 200), [ANGABEN.leistung]: z('2.8', 0, 'W'), [ANGABEN.stoerung]: z('off', 50), [SAISON]: z('on'), ...l }));
		const p = bauplan(register, zustaende, { raeume: new Map(), geraete: new Map([[PUMPE, { id: PUMPE, sichtbar: true, name: null, symbol: 'pumpe', raum: null, art: null, rang: null, angaben: ANGABEN }]]) });
		return { p, g: p.geraete.has(PUMPE) ? ablesen(p.geraete.get(PUMPE)!, zustaende) : null };
	};
	it('steht sie bereit, arbeitet sie nicht. Fördert sie, zählt, seit wann, und die Leistung auf zehn Watt genau', () => {
		expect(mit({}).g).toMatchObject({ an: true, laeuft: false, seit: 100 });
		for (const k of ['watt', 'dauerlauf', 'nur_wenn']) expect(mit({}).g).not.toHaveProperty(k);
		expect(mit({ [ANGABEN.laeuft]: z('on', 300), [ANGABEN.leistung]: z('644.7', 0, 'W') }).g).toMatchObject({ an: true, laeuft: true, seit: 300, watt: 640 });
	});
	it('misst der Sensor in Kilowatt, steht es trotzdem in Watt da. In einer Einheit, die Hus nicht kennt, gar nicht', () => {
		const watt = (state: string, einheit?: string) => mit({ [ANGABEN.laeuft]: z('on', 300), [ANGABEN.leistung]: z(state, 0, einheit) }).g!.watt;
		expect([watt('0.644', 'kW'), watt('4.3', 'A'), watt('644')]).toEqual([640, undefined, undefined]);
	});
	it('hat sie sich abgeschaltet, gilt das vor allem anderen', () => {
		expect(mit({ [PUMPE]: z('off', 100), [ANGABEN.stoerung]: z('on', 400), [ANGABEN.laeuft]: z('on', 300) }).g).toMatchObject({ stoerung: true, laeuft: false, seit: 400 });
	});
	it('behauptet nichts, was niemand weiß', () => {
		expect(mit({ [PUMPE]: z('unavailable') }).g).toMatchObject({ weg: true });
		expect(mit({ [ANGABEN.laeuft]: z('unavailable') }).g).not.toHaveProperty('laeuft');
		expect(mit({ [ANGABEN.laeuft]: z('on', 300), [ANGABEN.leistung]: z('unknown', 0, 'W') }).g).not.toHaveProperty('watt');
	});
	it('ab wann es zu lange ist, zählt am Laufsensor. Unmögliche Stunden zählen nicht', async () => {
		const p = (dauerlauf: number) => {
			const zustaende = new Map(Object.entries({ [PUMPE]: z('on', 100), [ANGABEN.laeuft]: z('on', 300) }));
			return ablesen(bauplan(register, zustaende, { raeume: new Map(), geraete: new Map([[PUMPE, { id: PUMPE, sichtbar: true, name: null, symbol: 'pumpe', raum: null, art: null, rang: null, angaben: { laeuft: ANGABEN.laeuft, dauerlauf } }]]) }).geraete.get(PUMPE)!, zustaende);
		};
		expect(p(3)).toMatchObject({ laeuft: true, dauerlauf: 300 + 3 * 3600 });
		expect(p(720)).not.toHaveProperty('dauerlauf');
		await expect(einrichtung_laden(JSON.stringify({ geraete: { [PUMPE]: { angaben: { dauerlauf: 3 } } } }))).rejects.toThrow('braucht „laeuft“');
	});
	it('ruht sie, ist sie nicht zu sehen, in den Einstellungen aber schon. Weiß es niemand, ist sie da', () => {
		const ruht = mit({ [SAISON]: z('off') });
		expect([ruht.g, ruht.p.kandidaten.find((k) => k.id === PUMPE)]).toEqual([null, expect.objectContaining({ sichtbar: true, ruht: true })]);
		expect(zuhoeren(ruht.p), 'sonst käme sie im Frühjahr nicht wieder').toContain(SAISON);
		expect(mit({ [SAISON]: z('unavailable') }).g).not.toBeNull();
		expect(zuhoeren(mit({}).p)).toEqual(expect.arrayContaining(Object.values(ANGABEN)));
	});
	it('gibt es das nur an Schaltern: Eine Tür verschwände sonst aus „Alles zu“', async () => {
		for (const [k, w] of Object.entries(ANGABEN)) await expect(einrichtung_laden(JSON.stringify({ geraete: { 'binary_sensor.tuer': { angaben: { [k]: w } } } })), k).rejects.toThrow('gibt es nur bei Schaltern');
	});
});

describe('Was dasteht', () => {
	const pumpe = (mehr: object) => g(PUMPE, 'schalter', { raum: 'garten', symbol: 'pumpe', name: 'Gartenpumpe', lang: 'Gartenpumpe', an: true, laeuft: false, seit: JETZT.getTime() / 1000 - 2100, ...mehr });
	const auf_jetzt = (mehr: object) => meldungen(h([pumpe(mehr)], [r('garten')]), JETZT, 14);
	it('auf „Jetzt“ nur, wenn sie arbeitet oder sich abgeschaltet hat', () => {
		expect(auf_jetzt({})).toEqual([]);
		expect(auf_jetzt({ laeuft: true, watt: 640 })).toEqual([expect.objectContaining({ titel: 'Gartenpumpe', neben: 'läuft seit 13:55, 640\u00a0W', href: '/raeume/garten' })]);
		expect(auf_jetzt({ an: false, stoerung: true })).toEqual([expect.objectContaining({ art: 'warnung', neben: 'Not-Aus seit 13:55', tun: { text: 'Einschalten', id: PUMPE, was: 'an' } })]);
		expect(auf_jetzt({ laeuft: true, weg: true })).toEqual([]);
	});
	it('läuft sie zu lange, steht dort gleich „Ausschalten“', () => {
		const seit = (h: number) => auf_jetzt({ laeuft: true, seit: 0, dauerlauf: JETZT.getTime() / 1000 + (3 - h) * 3600 })[0];
		expect(seit(2.9)).not.toHaveProperty('tun');
		expect(seit(3)).toMatchObject({ art: 'warnung', tun: { text: 'Ausschalten', id: PUMPE, was: 'aus' } });
	});
	it('neben ihrem Schalter immer', () => {
		expect([{}, { an: false }, { laeuft: true }, { stoerung: true, an: false }].map((x) => arbeitet(pumpe(x), JETZT))).toEqual(['bereit', 'aus', 'läuft seit 13:55', 'Not-Aus']);
	});
	it('beim Raum, auch vorgelesen', () => {
		const x = h([pumpe({ laeuft: true })], [r('garten')]);
		expect(raum_stand(x, x.raeume[0]).vorlesen).toContain('Gartenpumpe läuft');
		expect(raum_zeile(x, x.raeume[0]).map((t) => t.text)).toEqual(['Gartenpumpe läuft']);
	});
	it('gleich nach dem Tipp: Ausgeschaltet läuft sie nicht mehr, eingeschaltet ist der Not-Aus weg', () => {
		const nach = (mehr: object, was: string) => ({ ...pumpe(mehr), ...vorab(h([pumpe(mehr)]), { id: PUMPE, was })[PUMPE].werte });
		expect(arbeitet(nach({ laeuft: true }, 'aus'), JETZT)).toBe('aus');
		expect(arbeitet(nach({ an: false, stoerung: true }, 'an'), JETZT)).toBe('bereit');
	});
});

describe('Am Haus', () => {
	let s: Spielhaus;
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		await leeren();
		s = await spielhaus({ zeit: 'weg' });
		s.zaehler_anhalten();
		s.dazu(PUMPE, 'on', { friendly_name: 'Gartenpumpe' }, 'garten');
		for (const [id, zustand] of [[ANGABEN.laeuft, 'off'], [ANGABEN.leistung, '2.8'], [ANGABEN.stoerung, 'off'], [SAISON, 'off']]) s.dazu(id, zustand, id === ANGABEN.leistung ? { unit_of_measurement: 'W' } : {});
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await db.insert(geraet).values({ id: PUMPE, sichtbar: true, name: 'Gartenpumpe', symbol: 'pumpe', angaben: ANGABEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		vi.restoreAllMocks();
	});
	const da = () => haus().geraete[PUMPE];
	it('kommt sie mit der Saison von selbst, läuft mit und geht wieder', async () => {
		expect(da()).toBeUndefined();
		s.setzen(SAISON, 'on');
		await bis(() => !!da(), 8000);
		expect(da()).toMatchObject({ an: true, laeuft: false });
		s.setzen(ANGABEN.laeuft, 'on');
		s.setzen(ANGABEN.leistung, '638');
		await bis(() => da().watt === 640);
		expect(da().laeuft).toBe(true);
		s.setzen(ANGABEN.stoerung, 'on');
		await bis(() => !!da().stoerung);
		s.setzen(ANGABEN.stoerung, 'off');
		await bis(() => !da().stoerung);
		s.setzen(SAISON, 'off');
		await bis(() => !da(), 8000);
		expect(s.aufrufe, 'geschaltet hat dabei niemand etwas').toEqual([]);
	});
	it('steht sie in den Einstellungen auch im Winter', async () => {
		await neu_bauen();
		expect((await auswahl(true)).geraete.find((x) => x.id === PUMPE)).toMatchObject({ sichtbar: true, ruht: true });
	});
});
