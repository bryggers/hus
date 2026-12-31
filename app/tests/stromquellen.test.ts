/** Was im Energie-Dashboard von Home Assistant steht, wird zu den Quellen von „Energie“ (lib/server/stromquellen.ts). */
import { describe, expect, it } from 'vitest';
import { in_watt, ist_energie } from '#lib/einheit';
import { quellen_aus, type Prefs } from '#lib/server/stromquellen';

const quellen = (energy_sources: Prefs['energy_sources'], eigene = {}) => quellen_aus({ energy_sources }, eigene, null, (id) => id);

describe('Quellen', () => {
	it('zwei Tarife, zwei Dächer: Alle zählen, jede einmal', () => {
		expect(
			quellen([
				{ type: 'grid', stat_rate: 'sensor.netz', stat_energy_from: 'sensor.hochtarif', stat_energy_to: 'sensor.einspeisung' },
				{ type: 'grid', stat_energy_from: 'sensor.niedertarif', stat_energy_to: null },
				{ type: 'solar', stat_rate: 'sensor.dach', stat_energy_from: 'sensor.dach_energie' },
				{ type: 'solar', stat_rate: 'sensor.balkon', stat_energy_from: 'sensor.balkon_energie' },
				{ type: 'gas', stat_rate: 'sensor.gas', stat_energy_from: 'sensor.gas_energie' }
			])
		).toMatchObject({ netz: ['sensor.netz'], sonne: ['sensor.dach', 'sensor.balkon'], speicher: [], haus: null, zaehler: { bezug: ['sensor.hochtarif', 'sensor.niedertarif'], einspeisung: ['sensor.einspeisung'], sonne: ['sensor.dach_energie', 'sensor.balkon_energie'], entladen: [], geladen: [] } });
	});
	it('ein Home Assistant bis 2026.2 nennt am Netz Bezug, Einspeisung und Leistung in drei Listen: Heraus kommt dasselbe', () => {
		const netz = { type: 'grid', cost_adjustment_day: 0, flow_from: [{ stat_energy_from: 'sensor.hochtarif', stat_cost: null }, { stat_energy_from: 'sensor.niedertarif', stat_cost: null }], flow_to: [{ stat_energy_to: 'sensor.einspeisung', stat_compensation: null }], power: [{ stat_rate: 'sensor.netz' }] };
		expect(quellen([netz, { type: 'solar', stat_rate: 'sensor.dach', stat_energy_from: 'sensor.dach_energie' }])).toMatchObject({ netz: ['sensor.netz'], sonne: ['sensor.dach'], zaehler: { bezug: ['sensor.hochtarif', 'sensor.niedertarif'], einspeisung: ['sensor.einspeisung'], sonne: ['sensor.dach_energie'] } });
		// Leistung gibt es dort erst seit 2025.12, und wer nichts einspeist, hat eine leere Liste.
		const { power: _, ...ohne } = netz;
		expect(quellen([{ ...ohne, flow_to: [] }])).toMatchObject({ netz: [], zaehler: { bezug: ['sensor.hochtarif', 'sensor.niedertarif'], einspeisung: [] } });
	});
	it('ein Speicher zählt, was er abgibt und was er aufnimmt, im Ganzen oder nach Richtung', () => {
		expect(quellen([{ type: 'battery', stat_rate: 'sensor.akku', stat_energy_from: 'sensor.akku_heraus', stat_energy_to: 'sensor.akku_hinein' }])).toMatchObject({ speicher: ['sensor.akku'], zaehler: { entladen: ['sensor.akku_heraus'], geladen: ['sensor.akku_hinein'] } });
		expect(quellen([{ type: 'battery', stat_energy_from_solar: 'sensor.aus_sonne', stat_energy_from_grid: 'sensor.aus_netz', stat_energy_to_home: 'sensor.ins_haus' }]).zaehler).toMatchObject({ entladen: ['sensor.ins_haus'], geladen: ['sensor.aus_netz', 'sensor.aus_sonne'] });
	});
	it('die Statistik eines Anbieters ist keine Entity: für die Woche ja, für jetzt nicht', () => {
		expect(quellen([{ type: 'grid', stat_rate: 'anbieter:leistung', stat_energy_from: 'anbieter:verbrauch' }])).toMatchObject({ netz: [], zaehler: { bezug: ['anbieter:verbrauch'] } });
	});
	it('was in der Einrichtung steht, geht vor, eine oder mehrere', () => {
		const da = [{ type: 'grid', stat_rate: 'sensor.netz' }, { type: 'solar', stat_rate: 'sensor.dach' }, { type: 'home', stat_rate: 'sensor.alles', stat_energy_to: 'sensor.alles_energie' }];
		expect(quellen(da)).toMatchObject({ netz: ['sensor.netz'], sonne: ['sensor.dach'], haus: 'sensor.alles' });
		expect(quellen(da, { netz: 'sensor.eigenes', sonne: ['sensor.a', 'sensor.b'], speicher: 'sensor.akku', haus: 'sensor.haus' })).toMatchObject({ netz: ['sensor.eigenes'], sonne: ['sensor.a', 'sensor.b'], speicher: ['sensor.akku'], haus: 'sensor.haus' });
	});
	it('den alten Zähler, den es nicht mehr gibt, zählt nur noch die Woche. Was jemand selbst eingetragen hat, bleibt stehen', () => {
		const da = [{ type: 'grid', stat_rate: 'sensor.alt', stat_energy_from: 'sensor.alt_energie' }, { type: 'grid', stat_rate: 'sensor.netz', stat_energy_from: 'sensor.netz_energie' }, { type: 'home', stat_rate: 'sensor.altes_haus' }];
		const ohne = (eigene = {}) => quellen_aus({ energy_sources: da }, eigene, null, (id) => id, (id) => !/alt/.test(id));
		expect(ohne()).toMatchObject({ netz: ['sensor.netz'], haus: null, zaehler: { bezug: ['sensor.alt_energie', 'sensor.netz_energie'] }, fehlt: ['sensor.alt', 'sensor.altes_haus'] });
		expect(ohne({ netz: 'sensor.alt' })).toMatchObject({ netz: ['sensor.alt'] });
	});
	it('ohne Dashboard gibt es keine', () => expect(quellen_aus({}, {}, null, (id) => id)).toMatchObject({ netz: [], sonne: [], verbraucher: [] }));
});

describe('Der Schalter zu einem Verbraucher', () => {
	/** Ein Gerät mit diesem Sensor und diesen Schaltern. Welcher gilt? */
	const schalter = (sensor: string, schalter: string[], namen: Record<string, string> = {}, mehr: object = {}) =>
		quellen_aus({ device_consumption: [{ stat_rate: sensor }] }, {}, { entities: [sensor, ...schalter].map((entity_id) => ({ entity_id, device_id: 'd', ...(entity_id === sensor ? {} : mehr) })) }, (id) => namen[id] ?? id).verbraucher[0].schalter;
	it.each([
		['der einzige am Gerät', 'sensor.ofen_leistung', ['switch.kueche'], 'switch.kueche'],
		['an einer Leiste die Dose, die so heißt', 'sensor.leiste_dose_2_leistung', ['switch.leiste_dose_1', 'switch.leiste_dose_2'], 'switch.leiste_dose_2'],
		['auch, wenn die Nummer hinten steht', 'sensor.leiste_power_l2', ['switch.leiste_l1', 'switch.leiste_l2'], 'switch.leiste_l2'],
		['neben einer Zusatzfunktion der Hauptschalter', 'sensor.waschmaschine_leistung', ['switch.waschmaschine_kindersicherung', 'switch.waschmaschine'], 'switch.waschmaschine'],
		['was die ganze Leiste zieht, hängt an keiner Dose', 'sensor.leiste_leistung', ['switch.leiste_dose_1', 'switch.leiste_dose_2'], null],
		['zwei Zusatzfunktionen schalten es beide nicht', 'sensor.waermepumpe_leistung', ['switch.waermepumpe_boost', 'switch.waermepumpe_leise'], null],
		['ohne Schalter keiner', 'sensor.ofen_leistung', [], null]
	])('%s', (_, sensor, l, soll) => expect(schalter(sensor, l)).toBe(soll));
	it('heißen die Kennungen anders, zählen die Namen', () => {
		const namen = { 'sensor.a': 'Leiste Backofen Leistung', 'switch.b': 'Leiste Radio', 'switch.c': 'Leiste Backofen' };
		expect(schalter('sensor.a', ['switch.b', 'switch.c'], namen)).toBe('switch.c');
	});
	it('Einstellungen am Gerät und was in Home Assistant abgeschaltet ist, zählen nicht', () => {
		expect(schalter('sensor.a', ['switch.b'], {}, { entity_category: 'config' })).toBeNull();
		expect(schalter('sensor.a', ['switch.b'], {}, { disabled_by: 'user' })).toBeNull();
	});
	it('jeder Verbraucher steht einmal da, der erste Name gilt', () => {
		expect(quellen_aus({ device_consumption: [{ stat_rate: 'sensor.a', name: 'Ofen' }, { stat_rate: 'sensor.b' }, { stat_rate: 'sensor.a', name: 'Herd' }, { name: 'nur Energie' }, { stat_rate: 'anbieter:x' }] }, {}, null, (id) => `Name von ${id}`).verbraucher).toEqual([{ entity: 'sensor.a', name: 'Ofen', schalter: null }, { entity: 'sensor.b', name: 'Name von sensor.b', schalter: null }]);
	});
});

it('Einheiten: Watt, Kilowatt und Megawatt, sonst nichts. „mW“ sind keine Megawatt', () => {
	expect(['W', 'kW', 'MW', 'mW', 'kw', 'A', '%', 'kWh', '', undefined, null, 'constructor'].map(in_watt)).toEqual([1, 1000, 1_000_000, ...Array(9).fill(null)]);
	expect(['Wh', 'kWh', 'MWh', 'GJ', 'W', 'm³', undefined].map(ist_energie)).toEqual([true, true, true, false, false, false, false]);
});
