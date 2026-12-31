/** Leuchtkraft laut Hersteller: was Hus aus Modell und Artikelnummer weiß, und wo es lieber nichts sagt. */
import { describe, expect, it } from 'vitest';
import { belegt, eigene_lumen, gestellt, vorgabe, zerlegen, type Lampenteil } from '#lib/leuchten';
import { laut_hersteller } from '#lib/server/ha/leuchtmittel';
import { bauplan, type HaZustand, type Register } from '#lib/server/ha/modell';

const lm = (model?: string | null, model_id?: string | null, manufacturer?: string) => laut_hersteller({ id: 'x', manufacturer, model, model_id });

describe('laut Hersteller', () => {
	it('kennt Hue an der Kennung und an der Artikelnummer von Zigbee2MQTT', () => {
		// ZHA und deCONZ nennen die Kennung als Modell, die Hue Bridge daneben.
		expect([lm('LCT012'), lm('Hue color candle', 'LCT012'), lm('LCT015'), lm('LCG002')]).toEqual([470, 470, 806, 350]);
		expect([lm('Hue White and Color Ambiance GU10', '929001953101'), lm('Hue white GU10 bluetooth', '929003666901')]).toEqual([350, 400]);
	});
	it('hat für jedes nachgeschlagene Modell genau diese Zahl', () => {
		const soll = { 350: ['LCG002', '929001953101', 'LTG002', '929001953301'], 400: ['LWG005', '929003666901'], 470: ['LCT012'], 550: ['LWA004', '8718699688820', 'LWO001', '8718699688882', 'LWV001', '929002241201'], 806: ['LCA004', '9290024896', 'LCT015', 'LTW010', '8718696548738', 'LTA004', '8719514328242', 'LWB010', 'LWA001', '8718699673147'], 1600: ['LST002', '915005106701'] };
		for (const [lumen, modelle] of Object.entries(soll)) for (const m of modelle) expect([lm(m), lm('Hue', m)], m).toEqual([Number(lumen), Number(lumen)]);
	});
	it('glaubt bei Hue nicht dem Namen: Dort steht die Klasse, nicht die Zahl von der Packung', () => {
		expect(lm('Hue white and color ambiance E27 800lm', '9290024896', 'Philips')).toBe(806);
		for (const wer of ['Philips', 'Signify Netherlands B.V.']) expect(lm('Hue white E27 1100lm with Bluetooth', '0', wer), wer).toBeUndefined();
	});
	it('sagt nichts, wenn eine Nummer für verschieden helle Lampen steht', () => {
		expect(lm('Hue white and color ambiance E26/E27/E14', '9290012573A')).toBeUndefined();
		expect(lm('Hue white A60 bulb', '9290011370')).toBeUndefined();
		expect(lm('Tint LED white+color', '404036/45327/45317/45328')).toBeUndefined();
	});
	it('liest die Zahl aus dem Namen, wie auch immer er geschrieben ist', () => {
		for (const [name, soll] of [['TRADFRI bulb E14 WS candle 470lm', 470], ['TRADFRIbulbE27WSglobeopal1055lm', 1055], ['TRADFRI bulb E27, white, globe, opal, 1000 lm', 1000], ['KAJPLATS E27 WS globe 1521lm', 1521], ['Filament 806 Lumen', 806], ['\u001aTRADFRI bulb GU10 WW 345lm8', 345], ['bulb 90 lumens', 90]] as const) expect(lm(name), name).toBe(soll);
	});
	it('nimmt bei Ausführungen für mehrere Länder die europäische', () => {
		expect(lm('TRADFRI bulb E12/E14, white spectrum, globe, opal, 450/470 lm', 'LED2101G4')).toBe(470);
		expect(lm('TRADFRI bulb E26/E27, color/white spectrum, globe, opal, 800/806/810 lm')).toBe(806);
		expect(lm('TRADFRI bulb E26/27, white spectrum, globe, opal, 1055/1100/1160 lm')).toBe(1055);
		// Strahler gibt es in zwei Stärken, das liegt nicht am Land.
		for (const name of ['TRADFRI bulb GU10, white spectrum, 345/380 lm', 'KAJPLATS GU10 bulb, color/white spectrum, 470/575 lm (Matter)']) expect(lm(name), name).toBeUndefined();
	});
	it('erfindet nichts aus Treibern, Steckdosen, Bändern je Meter und Unsinn', () => {
		for (const name of ['TRADFRI LED driver, 30 w', 'Smart+ plug', '1 gang switch module', 'Strip 450 lm/m', 'Strip 450 lm / m', 'Panel 1,600 lm', 'Panel 1.600 lm', 'ELM327', '5 lm', 'constructor', '__proto__', '', '  ', null, undefined]) expect(lm(name, name), String(name)).toBeUndefined();
		expect(laut_hersteller({ id: 'x', model: 5, model_id: {} } as never)).toBeUndefined();
	});
});

describe('im Bauplan', () => {
	const z = (state: string, attributes: Record<string, unknown> = {}): HaZustand => ({ state, attributes, seit: 0 });
	const register = (geraete: Register['geraete'], entities: Partial<Register['entities'][number]>[]): Register => ({ bereiche: [{ area_id: 'bad', name: 'Bad' }], etagen: [], geraete, entities: entities.map((e) => ({ entity_id: '', area_id: 'bad', ...e })) });
	const einrichtung = (l: Record<string, unknown>) => ({ raeume: new Map(), geraete: new Map(Object.entries(l).map(([id, lumen]) => [id, { id, sichtbar: null, name: null, symbol: null, raum: null, art: null, rang: null, angaben: { lumen } as never }])) });
	const kerze = { id: 'd1', model: 'TRADFRI bulb E14 WS candle 470lm' };
	it('gehört die Angabe zur Lampe am Gerät, und die Einrichtung füllt nur, was fehlt', () => {
		const r = register([kerze, { id: 'd2', model_id: '9290012573A' }], [{ entity_id: 'light.a', device_id: 'd1' }, { entity_id: 'light.b', device_id: 'd2' }, { entity_id: 'light.c' }, { entity_id: 'sensor.a', device_id: 'd1' }]);
		const lampen = new Map([['light.a', z('on')], ['light.b', z('unavailable')], ['light.c', z('off')], ['sensor.a', z('5')]]);
		expect([...bauplan(r, lampen, einrichtung({})).lumen]).toEqual([['light.a', 470]]);
		// Nach einem Tausch gegen ein bekanntes Leuchtmittel gilt nicht mehr, was jemand einmal von der alten Packung abgeschrieben hat.
		expect([...bauplan(r, lampen, einrichtung({ 'light.a': 806, 'light.b': 806, 'light.c': 1200, 'sensor.a': 100 })).lumen]).toEqual([['light.a', 470], ['light.b', 806], ['light.c', 1200]]);
	});
	it('Unsinn aus der Datenbank zählt nicht', () => {
		const r = register([], [{ entity_id: 'light.a' }]);
		for (const w of ['806', 0, -1, 1e9, 806.5, NaN, null, {}]) expect([...bauplan(r, new Map([['light.a', z('on')]]), einrichtung({ 'light.a': w })).lumen], String(w)).toEqual([]);
	});
	it('eine unmögliche Zahl im Modell verdrängt nicht, was in der Einrichtung steht', () => {
		const r = register([{ id: 'd1', model: 'Panel 15000 lm' }], [{ entity_id: 'light.a', device_id: 'd1' }]);
		expect([...bauplan(r, new Map([['light.a', z('on')]]), einrichtung({ 'light.a': 900 })).lumen]).toEqual([['light.a', 900]]);
	});
	it('zwei Lampen an einem Gerät: Welche gemeint ist, weiß niemand. Eine abgeschaltete zählt nicht', () => {
		const lampen = new Map([['light.a', z('on')], ['light.b', z('on')]]);
		const zwei = (disabled_by: string | null) => bauplan(register([kerze], [{ entity_id: 'light.a', device_id: 'd1' }, { entity_id: 'light.b', device_id: 'd1', disabled_by }]), disabled_by ? new Map([['light.a', z('on')]]) : lampen, einrichtung({})).lumen;
		expect([...zwei(null)]).toEqual([]);
		expect([...zwei('user')]).toEqual([['light.a', 470]]);
	});
});

describe('Vorgabe', () => {
	const t = (id: string, nenn?: number, ...mittel: Lampenteil[]): Lampenteil => ({ id, name: id, mittel, ...(nenn ? { nenn } : {}) });
	it('zählt bei einer Gruppe jedes Leuchtmittel, und was fehlt, ist geschätzt', () => {
		const decke = t('light.decke', undefined, t('light.vorn', undefined, t('light.1', 350), t('light.2', 350)), t('light.3', 350));
		expect(vorgabe(decke, 'licht-strahler')).toEqual({ lumen: 1050, nenn: [350, 350, 350] });
		expect(belegt(vorgabe(decke, 'licht-strahler'))).toBe(true);
		const teils = vorgabe(t('light.x', undefined, t('light.1', 350), t('light.2')), 'licht-strahler');
		expect([teils.lumen, belegt(teils)]).toEqual([750, false]);
		expect(vorgabe(t('light.y'), 'licht-tisch')).toEqual({ lumen: 470, nenn: [undefined] });
	});
	it('steht die Angabe an der Gruppe, gilt sie für alle zusammen, außer Hus zeigt einen Teil davon auch für sich', () => {
		const g = t('light.g', 900, t('light.1'), t('light.2', 350));
		expect(vorgabe(g, 'licht-strahler')).toEqual({ lumen: 900, nenn: [900] });
		expect(vorgabe({ ...g, lose: true }, 'licht-strahler').lumen).toBe(750);
	});
	it('genau die Angabe des Herstellers wird nicht gespeichert, eine Schätzung schon', () => {
		const g = t('light.g', undefined, t('light.1', 350), t('light.2', 350));
		expect([eigene_lumen(g, 'licht-strahler', 700), eigene_lumen(g, 'licht-strahler', 710)]).toEqual([null, 710]);
		expect(eigene_lumen(t('light.x'), 'licht-tisch', 470)).toBe(470);
	});
	it('gilt im Grundriss, bis jemand etwas anderes einstellt, und die Reichweite richtet sich danach', () => {
		const l = t('light.g', undefined, t('light.1', 400), t('light.2', 1600));
		const [eins, zwei] = zerlegen(l, 'licht-decke', { 'light.1': { ort: [0, 0] }, 'light.2': { ort: [1, 1] } });
		expect([eins.lumen, zwei.lumen]).toEqual([400, 1600]);
		expect(zwei.weite).toBeGreaterThan(eins.weite);
		expect(zerlegen(l, 'licht-decke', { 'light.g': { ort: [0, 0], lumen: 90 } })[0].lumen).toBe(90);
	});
});

describe('Der Regler', () => {
	const v = (...nenn: (number | undefined)[]) => ({ lumen: nenn.reduce<number>((n, x) => n + (x ?? 800), 0), nenn });
	it('rastet bei der Angabe des Herstellers ein, eine Schätzung hält ihn nicht fest', () => {
		expect([780, 800, 806, 820].map((x) => gestellt(Math.log(x), v(806)))).toEqual([null, null, null, null]);
		expect(gestellt(Math.log(1060), v(350, 350, 350))).toBeNull();
		expect([700, 900, 6000].map((x) => gestellt(Math.log(x), v(806)))).toEqual([700, 900, 6000]);
		// Wer eine unbekannte auf 800 stellt, hat es von der Packung.
		expect(gestellt(Math.log(800), v(undefined))).toBe(800);
	});
	it('mit den Pfeiltasten kommt man über jede Angabe hinweg, in beide Richtungen', () => {
		for (const nenn of [90, 250, 345, 350, 400, 470, 550, 600, 806, 980, 1050, 1055, 1521, 1600, 3500]) {
			for (const [von, nach] of [[Math.log(10), Math.log(6000)], [Math.log(6000), Math.log(10)]]) {
				const schritt = 0.01 * Math.sign(nach - von);
				let gerastet = false;
				// Der Browser rückt sein Feld weiter, bis Hus ihm einen anderen Wert gibt. Dann geht es von dort aus weiter.
				let [feld, wert] = [von, NaN];
				for (let n = 0; n < 1500 && Math.abs(nach - feld) > 0.03; n++) {
					feld += schritt;
					const neu = gestellt(feld, v(nenn)) ?? nenn;
					gerastet ||= neu === nenn;
					if (neu !== wert) feld = Math.log((wert = neu));
				}
				expect(Math.abs(nach - feld), `${nenn} lm, ${schritt}`).toBeLessThan(0.06);
				expect(gerastet, `${nenn} lm, ${schritt}`).toBe(true);
			}
		}
	});
});
