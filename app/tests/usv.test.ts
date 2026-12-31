/** Eine USV: Am Netz steht sie nur da. Ist der Strom weg, sagt Hus das zuerst, und wann es selbst ausgeht. */
import { describe, expect, it } from 'vitest';
import { waehlbar } from '#lib/ablauf_form';
import { raum_stand, raum_zeile } from '#lib/hausbild';
import { maschine_text, meldungen, standsatz, strom_weg } from '#lib/jetzt';
import { MASCHINEN, zeichnen } from '#lib/moebel';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { ablesen, bauplan, zuhoeren, type HaZustand, type Register } from '#lib/server/ha/modell';
import { SYMBOLE } from '#lib/symbole';
import { g, h, r } from './hilfe';

const USV = 'binary_sensor.usv';
const ANGABEN = { ladung: 'sensor.usv_ladung', rest: 'sensor.usv_minuten', aus_um: 'sensor.usv_aus_um' };
const JETZT = new Date('2027-02-09T06:50:00+01:00');
const usv = (mehr: object = {}) => g(USV, 'maschine', { raum: 'hwr', symbol: 'usv', name: 'USV', lang: 'USV', an: true, seit: JETZT.getTime() / 1000 - 360, ladung: 88, rest: 40, aus_um: JETZT.getTime() / 1000 + 1200, ...mehr });
const satz = (...l: Parameters<typeof h>[0]) => standsatz(h(l));

describe('Im Modell', () => {
	const z = (state: string, seit = 0): HaZustand => ({ state, attributes: {}, seit });
	const register: Register = { bereiche: [{ area_id: 'hwr', name: 'HWR' }], etagen: [], geraete: [], entities: [{ entity_id: USV, area_id: 'hwr' }] };
	const mit = (l: Record<string, HaZustand>, angaben: object = ANGABEN) => {
		const zustaende = new Map(Object.entries({ [USV]: z('off', 100), [ANGABEN.ladung]: z('100'), [ANGABEN.rest]: z('45'), [ANGABEN.aus_um]: z('unknown'), ...l }));
		const p = bauplan(register, zustaende, { raeume: new Map(), geraete: new Map([[USV, { id: USV, sichtbar: true, name: 'USV', symbol: 'usv', raum: null, art: 'maschine', rang: null, angaben }]]) });
		return { p, g: ablesen(p.geraete.get(USV)!, zustaende) };
	};
	it('kennt Ladung, Restzeit und wann danach alles ausgeht', () => {
		expect(mit({}).g).toMatchObject({ an: false, ladung: 100, rest: 45 });
		expect(mit({ [USV]: z('on', 500), [ANGABEN.aus_um]: z('2027-02-09T06:10:00+00:00') }).g).toMatchObject({ an: true, seit: 500, aus_um: Date.parse('2027-02-09T07:10:00+01:00') / 1000 });
		expect(zuhoeren(mit({}).p)).toEqual(expect.arrayContaining(Object.values(ANGABEN)));
	});
	it('behauptet nichts, was niemand weiß', () => {
		expect(mit({ [USV]: z('unavailable') }).g).toMatchObject({ weg: true });
		expect(mit({ [USV]: z('unavailable') }).g).not.toHaveProperty('ladung');
		const g = mit({ [ANGABEN.ladung]: z('unknown'), [ANGABEN.rest]: z('unavailable') }).g;
		expect([g.weg, 'ladung' in g, 'rest' in g]).toEqual([false, false, false]);
	});
	it('nennt keine Uhrzeit, wenn der Strom da ist oder niemand sie weiß', () => {
		expect(mit({ [ANGABEN.aus_um]: z('2027-02-09T06:10:00+00:00') }).g).not.toHaveProperty('aus_um');
		for (const s of ['unknown', 'unavailable', '']) expect(mit({ [USV]: z('on', 500), [ANGABEN.aus_um]: z(s) }).g, s).not.toHaveProperty('aus_um');
	});
	it('nimmt nur Entities an', async () => {
		await expect(einrichtung_laden(JSON.stringify({ geraete: { [USV]: { angaben: { aus_um: 15 } } } }))).rejects.toThrow();
	});
});

describe('Was dasteht', () => {
	it('am Netz nur im Raum, mit Ladung und Restzeit', () => {
		expect(maschine_text(usv({ an: false, ladung: 100, rest: 45 }), JETZT)).toBe('am Netz, Akku 100\u00a0%, reicht etwa 45\u00a0Min.');
		expect(maschine_text(usv({ an: false, ladung: undefined, rest: undefined }), JETZT)).toBe('am Netz');
		expect([meldungen(h([usv({ an: false })]), JETZT, 6), strom_weg(h([usv({ an: false })]))]).toEqual([[], undefined]);
	});
	it('ohne Strom ganz oben, mit der Uhrzeit, zu der Hus ausgeht', () => {
		const ofen = g('binary_sensor.ofen', 'maschine', { raum: 'kueche', symbol: 'backofen', name: 'Backofen', an: true, seit: 0 });
		const weg = g('person.anna', 'person', { da: false });
		const l = meldungen(h([ofen, weg, usv()]), JETZT, 6);
		expect(l[0]).toMatchObject({ titel: 'Strom ist weg', art: 'warnung', neben: 'seit 06:44, um 07:10 geht Hus aus', href: '/raeume/hwr' });
		expect(l.filter((x) => x.id === USV)).toHaveLength(1);
		expect(meldungen(h([usv({ aus_um: JETZT.getTime() / 1000 - 5 })]), JETZT, 6)[0].neben).toContain('Hus geht gleich aus');
		expect(meldungen(h([usv({ aus_um: undefined })]), JETZT, 6)[0].neben).toBe('seit 06:44, Akku 88\u00a0%, reicht noch etwa 40\u00a0Min.');
		expect(maschine_text(usv(), JETZT)).toBe('auf Akku seit 06:44, Akku 88\u00a0%, reicht noch etwa 40\u00a0Min.');
	});
	it('im Satz gleich nach den Personen, und nur, wenn sie es selbst meldet', () => {
		expect(satz(usv()).map((t) => t.text).join('')).toBe('Strom ist weg. Alles aus.');
		expect(satz(usv()).find((t) => t.text === 'Strom ist weg.')?.art).toBe('offen');
		expect(satz(usv({ weg: true })).map((t) => t.text).join('')).not.toContain('Strom');
		expect(maschine_text(usv({ weg: true }), JETZT)).toBe('meldet sich nicht');
	});
	it('beim Raum, auch vorgelesen', () => {
		const x = h([usv()], [r('hwr')]);
		const leise = h([usv({ leise: true })], [r('hwr')]);
		expect(raum_stand(leise, leise.raeume[0]).vorlesen, 'ein Stromausfall ist nie leise').toContain('auf Akku');
		expect([raum_stand(x, x.raeume[0]).vorlesen, raum_zeile(x, x.raeume[0]).map((t) => t.text)]).toEqual([expect.stringContaining('USV läuft auf Akku'), ['USV läuft auf Akku']]);
	});
});

describe('In Abläufen', () => {
	it('steht sie nicht zur Auswahl: Ob sie auf Akku läuft, schaltet niemand', () => {
		const wasche = g('binary_sensor.w', 'maschine', { raum: 'hwr', symbol: 'waschmaschine', name: 'Waschmaschine', lang: 'Waschmaschine' });
		expect(JSON.stringify(waehlbar(h([usv(), wasche]), 'aus'))).toContain('Waschmaschine');
		expect(JSON.stringify(waehlbar(h([usv(), wasche]), 'aus'))).not.toContain('USV');
	});
});

describe('Im Plan', () => {
	it('ist sie ein Akku mit Blitz, der auch in eine schmale Stelle im Schrank passt', () => {
		expect(MASCHINEN.usv).toBe('usv');
		expect(Object.keys(SYMBOLE)).toContain('usv');
		for (const [b, t] of [[0.5, 0.15], [0.4, 0.6]]) {
			const l = zeichnen('usv', b, t);
			expect(l.map((x) => x.wie)).toEqual([undefined, 'akku', 'voll', 'blitz']);
			expect(l.every((x) => !/NaN|-\d/.test(x.d.split(/[hvaHL]/)[0]))).toBe(true);
		}
	});
});

describe('„Zu Hause nicht zeigen“', () => {
	const z = (state: string): HaZustand => ({ state, attributes: { friendly_name: 'Anna' }, seit: 0 });
	const mit = (id: string, state: string) => {
		const zustaende = new Map([[id, z(state)]]);
		const p = bauplan({ bereiche: [], etagen: [], geraete: [], entities: [] }, zustaende, { raeume: new Map(), geraete: new Map([[id, { id, sichtbar: null, name: null, symbol: null, raum: null, art: null, rang: null, angaben: { nur_weg: true } }]]) });
		return ablesen(p.geraete.get(id)!, zustaende);
	};
	it('kommt bei der Person an, und gezählt wird sie trotzdem', () => {
		expect(mit('person.anna', 'home')).toMatchObject({ nur_weg: true, da: true });
		expect(satz(mit('person.anna', 'home')).map((t) => t.text).join('')).toContain('Einer zu Hause.');
	});
});
