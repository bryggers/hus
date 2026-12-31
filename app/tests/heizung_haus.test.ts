/** Thermostate, bei denen Hus sagt, wann sie heizen: was es aus Sensor oder Leistung liest, die Zeile unter „Jetzt“ und die Wahl im Konto. */
import { describe, expect, it } from 'vitest';
import { LEER, type Haus } from '#lib/haus';
import { meldungen } from '#lib/jetzt';
import { meldet_sich_etwas } from '#lib/einstellungen';
import { ablesen, bauplan, zuhoeren, type HaZustand, type Register } from '#lib/server/ha/modell';

const BUERO = 'climate.heizkreis_a';
const BAD = 'climate.heizkreis_b';
const CH9 = 'binary_sensor.hmip_ch9';
const WATT = 'sensor.heizstecker_watt';
const JETZT = new Date('2026-12-31T08:00:00+01:00');

const z = (state: string, attributes: Record<string, unknown> = {}, seit = 0): HaZustand => ({ state, attributes, seit });
const klima = (hvac_action: string | null = null) => z('heat', { current_temperature: 21, temperature: 20, supported_features: 385, hvac_action, friendly_name: 'Thermostat' });
const register: Register = { bereiche: [{ area_id: 'haus', name: 'Haus' }], etagen: [], geraete: [], entities: [BUERO, BAD, CH9, WATT].map((entity_id) => ({ entity_id, area_id: 'haus' })) };
const w = { sichtbar: true, name: null, symbol: null, raum: null, art: null, rang: null, angaben: null };
const plan = (zustaende: Map<string, HaZustand>, ...l: object[]) => bauplan(register, zustaende, { raeume: new Map(), geraete: new Map((l as { id: string }[]).map((x) => [x.id, { ...w, ...x }])) });
const buero = { id: BUERO, angaben: { lang: 'Heizung Büro', ort: 'im Büro', heizt: CH9 } };
const bad = { id: BAD, angaben: { lang: 'Heizung Bad', ort: 'im Bad', heizt: WATT, heizt_ab: 20 } };
const stand = (ch9: string, watt: string, ch9_seit = 100) => new Map([[BUERO, klima('idle')], [BAD, klima()], [CH9, z(ch9, {}, ch9_seit)], [WATT, z(watt)]]);

describe('Ob ein Thermostat heizt', () => {
	it('sagt der Sensor, auch wenn das Thermostat selbst „idle“ meldet, und mit seit wann', () => {
		const l = stand('on', '0', 4242);
		const p = plan(l, buero);
		expect(ablesen(p.geraete.get(BUERO)!, l)).toMatchObject({ heizt: true, heizt_seit: 4242 });
		const aus = stand('off', '0');
		expect(ablesen(plan(aus, buero).geraete.get(BUERO)!, aus)).toMatchObject({ heizt: false });
		expect(ablesen(plan(aus, buero).geraete.get(BUERO)!, aus).heizt_seit).toBeUndefined();
	});
	it('sagt es bei einem Stecker die Leistung ab der Grenze, auf zehn Watt genau', () => {
		const lauf = (watt: string) => {
			const l = stand('off', watt);
			return ablesen(plan(l, bad).geraete.get(BAD)!, l);
		};
		expect(lauf('19.9')).toMatchObject({ heizt: false });
		expect(lauf('20')).toMatchObject({ heizt: true, heizt_watt: 20 });
		expect(lauf('1104.4')).toMatchObject({ heizt: true, heizt_watt: 1100 });
		expect(lauf('0').heizt_watt).toBeUndefined();
	});
	it('rechnet Kilowatt vor dem Vergleich mit der Wattgrenze um', () => {
		const l = stand('off', '0').set(WATT, z('0.76', { unit_of_measurement: 'kW' }));
		expect(ablesen(plan(l, bad).geraete.get(BAD)!, l)).toMatchObject({ heizt: true, heizt_watt: 760 });
	});
	it('verwechselt Energie nicht mit Leistung', () => {
		const l = stand('off', '0').set(WATT, z('780', { unit_of_measurement: 'Wh' }));
		expect(ablesen(plan(l, bad).geraete.get(BAD)!, l).heizt).toBe(false);
	});
	it('gilt, was das Thermostat sagt, wenn der Sensor sich nicht meldet', () => {
		for (const s of ['unavailable', 'unknown']) {
			const l = stand('off', s);
			expect(ablesen(plan(l, bad).geraete.get(BAD)!, l).heizt, s).toBe(false);
		}
		const heizt = stand('off', 'unavailable').set(BAD, klima('heating'));
		expect(ablesen(plan(heizt, bad).geraete.get(BAD)!, heizt).heizt).toBe(true);
	});
	it('hört auf den Sensor, und ohne Angabe bleibt alles wie vorher', () => {
		const l = stand('on', '0');
		expect(zuhoeren(plan(l, buero))).toContain(CH9);
		const ohne = plan(l, { id: BUERO });
		expect(ohne.geraete.get(BUERO)!.heizsensor).toBeUndefined();
		expect(ablesen(ohne.geraete.get(BUERO)!, l).heizt).toBe(false);
	});
	it('gibt es nur bei Thermostaten', () => {
		const l = stand('on', '0');
		expect(plan(l, { id: CH9, angaben: { heizt: WATT } }).geraete.get(CH9)?.heizsensor).toBeUndefined();
	});
});

describe('Die Zeile unter „Jetzt“', () => {
	const haus = (...l: ReturnType<typeof ablesen>[]): Haus => ({ ...LEER, leitung: 'ja', geraete: Object.fromEntries(l.map((g) => [g.id, g])) });
	const zeilen = (l: Map<string, HaZustand>, ...d: object[]) => {
		const p = plan(l, ...d);
		return meldungen(haus(...[...p.geraete.values()].map((x) => ablesen(x, l))), JETZT, 8).filter((m) => m.symbol === 'heizung');
	};
	it('steht nur da, solange eine heizt, mit Zeit, Watt und einem Knopf, der das Thermostat ausschaltet', () => {
		expect(zeilen(stand('off', '0'), buero, bad)).toEqual([]);
		const seit = JETZT.getTime() / 1000 - 3600;
		const [m, ...rest] = zeilen(stand('on', '750', seit), buero, bad);
		expect(rest.map((x) => x.id)).toEqual([BAD]);
		expect(m).toMatchObject({ id: BUERO, art: 'ruhig', titel: 'Heizung Büro', tun: { text: 'Ausschalten', id: BUERO, was: 'aus' } });
		expect(m.neben).toMatch(/^läuft seit /);
		// Am Stecker weiß Hus nicht, seit wann: Dort steht nur die Leistung.
		expect(rest[0].neben).toMatch(/^läuft, 7[05]0/);
		expect(rest[0].neben).not.toContain('seit');
	});
	it('zeigt bei einem Thermostat ohne Ausschaltfunktion nur den Zustand', () => {
		const l = stand('on', '0').set(BUERO, z('heat', { supported_features: 1 }));
		expect(zeilen(l, buero)[0]).not.toHaveProperty('tun');
	});
	it('zeigt keine, die sich nicht meldet', () => {
		const l = stand('on', '0').set(BUERO, z('unavailable'));
		expect(zeilen(l, buero)).toEqual([]);
	});
});

describe('Im Konto', () => {
	it('meldet sich etwas, sobald eine Heizung da ist, auch sonst nichts', () => {
		const leer = { maschinen: [], klingel: null, person: null, stoerung: [], heizung: [], abwesend: [] };
		expect(meldet_sich_etwas(leer)).toBe(false);
		expect(meldet_sich_etwas({ ...leer, heizung: [{ id: BUERO, name: 'Büro', symbol: 'heizung', an: true }] })).toBe(true);
	});
});
