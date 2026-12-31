/** Beregnung: Ventile, die nur mit einer Dauer aufgehen, was unter einer Zone steht, und die Regner im Grundriss. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { zone_text } from '#lib/beregnung';
import { blaetter } from '#lib/grundriss';
import { meldungen } from '#lib/jetzt';
import { serverzeit } from '#lib/server/live';
import { auf_blatt, flaeche, gestellt, grad_nach, MODELLE, regner_fehler, type Regner } from '#lib/regner';
import { AUFTRAG_KOPF, GILT_MS, ist_fahrt, zettel_schreiben } from '#lib/reihenfolge';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { geraet, zugang } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { ablesen, bauplan, zuhoeren, type HaZustand, type Register } from '#lib/server/ha/modell';
import { bewegt_von, haus, haus_beenden, verbinden } from '#lib/server/haus';
import { planen } from '#lib/server/plan';
import { vorab } from '#lib/vorab';
import { bis, g, h, leeren, person, r, rufen } from './hilfe';

const BEET = 'valve.beet';
const JETZT = new Date('2027-06-12T14:30:00+02:00');
const s = (iso: string) => Date.parse(iso) / 1000;
const beet = (mehr: object = {}) => g(BEET, 'ventil', { raum: 'garten', symbol: 'pumpe', name: 'Beet', lang: 'Beet', an: false, dosiert: true, ...mehr });
const nur = (mehr: object = {}, dazu: ReturnType<typeof g>[] = []) => h([beet(mehr), ...dazu], [r('garten')]);

describe('Schalten', () => {
	it('geht ein Ventil nur mit einer Dauer auf', () => {
		expect(planen(nur(), 'alles', { id: BEET, was: 'giessen', wert: 10 }).rufe).toEqual([{ domain: 'gardena_smart_system', service: 'valve_open', daten: { duration: 600 }, ziel: [BEET] }]);
		for (const wert of [undefined, 0, -5, 2.5, 61, NaN]) expect(() => planen(nur(), 'alles', { id: BEET, was: 'giessen', wert }), String(wert)).toThrow('1 bis 60 Minuten');
		expect(() => planen(nur({ dosiert: undefined }), 'alles', { id: BEET, was: 'giessen', wert: 10 })).toThrow('nur schließen');
		for (const was of ['an', 'auf', 'pos']) expect(() => planen(nur(), 'alles', { id: BEET, was, wert: 10 }), was).toThrow('geht bei Beet nicht');
	});
	it('geht genau dieses zu', () => {
		expect(planen(nur({ an: true, dosiert: undefined }), 'alles', { id: BEET, was: 'stopp' }).rufe).toEqual([{ domain: 'valve', service: 'close_valve', ziel: [BEET] }]);
	});
	it('dürfen es weder Kinder noch ein Haus, das nur zeigen soll', () => {
		expect(() => planen(nur(), 'kind', { id: BEET, was: 'giessen', wert: 5 })).toThrow();
		expect(() => planen({ ...nur(), nur_zeigen: ['schalter'] }, 'alles', { id: BEET, was: 'giessen', wert: 5 })).toThrow();
	});
	it('verfällt ein alter Tipp auf „Starten“, einer auf „Stopp“ nicht', () => {
		expect([ist_fahrt(nur(), { id: BEET, was: 'giessen', wert: 5 }), ist_fahrt(nur(), { id: BEET, was: 'stopp' })]).toEqual([true, false]);
	});
	it('steht nach dem Tipp da, was gerade geschieht, bis das Ventil es bestätigt', () => {
		const [auf, zu] = [vorab(nur(), { id: BEET, was: 'giessen', wert: 10 })[BEET], vorab(nur({ an: true }), { id: BEET, was: 'stopp' })[BEET]];
		expect(zone_text({ ...beet(), ...auf.werte }, JETZT)).toBe('geht auf …');
		expect([beet({ an: true, faehrt: 'auf' }), beet({ an: true }), beet()].map(auf.fertig)).toEqual([false, true, false]);
		// Bis das Ventil „zu“ sagt, läuft vielleicht noch Wasser.
		expect(zone_text({ ...beet({ an: true }), ...zu.werte }, JETZT)).toBe('geht zu …');
		expect([beet({ an: true }), beet({ weg: true }), beet()].map(zu.fertig)).toEqual([false, false, true]);
	});
});

describe('Was dasteht', () => {
	it('unter der Zone', () => {
		const t = (mehr: object) => zone_text(beet(mehr), JETZT);
		expect(t({ an: true, fertig_um: s('2027-06-12T14:38:00+02:00') })).toBe('läuft bis 14:38');
		expect(t({ an: true, seit: s('2027-06-12T14:20:00+02:00') })).toBe('läuft seit 14:20');
		expect(t({ zuletzt: s('2027-06-12T07:24:58+02:00'), liter: 211 })).toBe('heute um 07:24, 211\u00a0Liter');
		expect(t({ zuletzt: s('2027-06-11T07:24:58+02:00') })).toBe('gestern um 07:24');
		expect(t({ zuletzt: s('2027-06-01T07:24:58+02:00') })).toMatch(/^zuletzt am 1\.\s?Juni$/);
		expect([t({}), t({ weg: true }), t({ stoerung: true })]).toEqual(['aus', 'meldet sich nicht', 'meldet eine Störung']);
	});
	it('auf „Jetzt“ statt der Pumpe, aber nie statt ihres Not-Aus oder Dauerlaufs', () => {
		const pumpe = (mehr: object) => g('switch.pumpe', 'schalter', { symbol: 'pumpe', an: true, laeuft: true, seit: JETZT.getTime() / 1000 - 600, ...mehr });
		const auf = (p: object, an = true) => meldungen(nur({ an, fertig_um: s('2027-06-12T14:38:00+02:00') }, [pumpe(p)]), JETZT, 14).map((m) => m.id);
		expect(auf({}, false)).toEqual(['switch.pumpe']);
		expect(auf({})).toEqual([BEET]);
		expect(auf({ stoerung: true, laeuft: false })).toEqual(['switch.pumpe', BEET]);
		expect(auf({ dauerlauf: JETZT.getTime() / 1000 - 1 })).toEqual(['switch.pumpe', BEET]);
		expect(meldungen(nur({ an: true, fertig_um: s('2027-06-12T14:38:00+02:00') }), JETZT, 14)[0]).toMatchObject({ titel: 'Beet wird bewässert', neben: 'bis 14:38', tun: { text: 'Stopp', was: 'stopp' } });
	});
});

describe('Im Modell', () => {
	const ANGABEN = { fertig_um: 'sensor.ende', zuletzt: 'sensor.zuletzt', liter: 'sensor.liter', stoerung: 'binary_sensor.problem', nur_wenn: 'input_boolean.saison' };
	const z = (state: string, seit = 0): HaZustand => ({ state, attributes: {}, seit });
	const mit = (l: Record<string, HaZustand>, platform = 'gardena_smart_system', art: string | null = null, sichtbar: boolean | null = true) => {
		const register: Register = { bereiche: [{ area_id: 'garten', name: 'Garten' }], etagen: [], geraete: [], entities: [{ entity_id: BEET, area_id: 'garten', platform }] };
		const zustaende = new Map(Object.entries({ [BEET]: z('closed'), 'sensor.ende': z('unknown'), 'sensor.zuletzt': z('2027-06-12T05:24:58+00:00'), 'sensor.liter': z('210.9'), 'binary_sensor.problem': z('off'), 'input_boolean.saison': z('on'), ...l }));
		const p = bauplan(register, zustaende, { raeume: new Map(), geraete: new Map([[BEET, { id: BEET, sichtbar, name: null, symbol: null, raum: null, art, rang: null, angaben: ANGABEN }]]) });
		return { p, g: p.geraete.has(BEET) ? ablesen(p.geraete.get(BEET)!, zustaende) : null };
	};
	it('zeigt es, was offen ist, bis wann, und was zuletzt floss', () => {
		expect(mit({}).g).toMatchObject({ art: 'ventil', an: false, dosiert: true, liter: 211, zuletzt: s('2027-06-12T05:24:58Z') });
		expect(mit({ [BEET]: z('open'), 'sensor.ende': z('2027-06-12T12:38:00+00:00') }).g).toMatchObject({ an: true, fertig_um: s('2027-06-12T12:38:00Z') });
		expect(mit({ 'sensor.ende': z('2027-06-12T12:38:00+00:00') }).g, 'zu gilt kein Ende').not.toHaveProperty('fertig_um');
		expect(mit({ [BEET]: z('closing') }).g).toMatchObject({ an: true, faehrt: 'zu' });
		expect(mit({ [BEET]: z('opening') }).g, 'schon hier muss „Stopp“ gehen').toMatchObject({ an: true, faehrt: 'auf' });
		expect(mit({ [BEET]: z('unavailable') }).g).toMatchObject({ weg: true, an: false });
		expect(mit({ 'binary_sensor.problem': z('on') }).g).toMatchObject({ stoerung: true });
		expect(zuhoeren(mit({}).p)).toEqual(expect.arrayContaining(Object.values(ANGABEN)));
	});
	it('ruht es außerhalb der Saison', () => expect(mit({ 'input_boolean.saison': z('off') }).g).toBeNull());
	it('kann nur das von Gardena eine Dauer', () => expect(mit({}, 'zha').g).not.toHaveProperty('dosiert'));
	it('bleibt es ein Ventil, auch wenn jemand „Schalter“ einträgt, und kommt nicht von selbst', () => {
		expect(mit({}, 'gardena_smart_system', 'schalter').g).toMatchObject({ art: 'ventil' });
		expect(mit({}, 'gardena_smart_system', null, null).g).toBeNull();
	});
});

const kreis = (mehr: object = {}) => ({ id: 'r1', modell: 't380', ventil: BEET, raum: 'garten', ort: [0.5, 0.5], richtung: 90, form: 'kreis', weit: 7, winkel: 180, ...mehr }) as Regner;
const eck = (mehr: object = {}) => ({ id: 'r2', modell: 'os140', raum: 'garten', ort: [0.5, 0.5], richtung: 0, form: 'eck', vor: 7, hinter: 0, breit: 7, ...mehr }) as Regner;
describe('Regner', () => {
	it('nehmen nur, was das Modell hergibt', () => {
		expect([regner_fehler(kreis()), regner_fehler(eck())]).toEqual([null, null]);
		for (const m of Object.keys(MODELLE) as (keyof typeof MODELLE)[]) expect(regner_fehler({ id: 'x', modell: m, raum: 'garten', ort: [0, 0], richtung: 0, ...MODELLE[m].anfang }), m).toBeNull();
		for (const x of [kreis({ weit: 12 }), kreis({ winkel: 10 }), kreis({ form: 'eck' }), kreis({ ventil: 'switch.x' }), kreis({ ort: [0, NaN] }), kreis({ id: '<b>' }), kreis({ vor: 3 }), eck({ vor: 10, hinter: 6 }), eck({ breit: 10 }), eck({ vor: 1, hinter: 0.5 }), null, []]) expect(regner_fehler(x), JSON.stringify(x)).toEqual(expect.any(String));
	});
	it('bleiben beim Stellen gültig, die andere Seite gibt nach', () => {
		for (let n = 0; n <= 15; n += 0.1) expect(regner_fehler(gestellt(eck({ hinter: 7 }), { vor: n })), `vor ${n}`).toBeNull();
		for (const n of [-3, 0, 1, 7, 15, 99]) for (const k of ['vor', 'hinter', 'breit'] as const) expect(regner_fehler(gestellt(eck({ hinter: 5 }), { [k]: n })), `${k} ${n}`).toBeNull();
		expect(gestellt(eck({ hinter: 5 }), { vor: 13 })).toMatchObject({ vor: 13, hinter: 2 });
		expect(gestellt(eck({ hinter: 5 }), { hinter: 10 })).toMatchObject({ vor: 5, hinter: 10 });
		expect(gestellt(kreis(), { weit: 3 })).toMatchObject({ weit: 6 });
	});
	it('zeichnen ihre Fläche in die Richtung, in die sie schauen', () => {
		expect(flaeche(eck({ richtung: 90, breit: 4 }), [0, 0])).toBe('M0 -2L7 -2L7 2L0 2Z');
		expect(flaeche(kreis(), [0, 0])).toBe('M0 0L0 -7A7 7 0 0 1 0 7Z');
		expect(flaeche(kreis({ winkel: 360 }), [0, 0])).toMatch(/^M0 -7a/);
		expect([grad_nach([0, 0], [0, -1]), grad_nach([0, 0], [1, 0]), grad_nach([0, 0], [0, 1]), grad_nach([0, 0], [-1, 0])]).toEqual([0, 90, 180, 270]);
	});
	it('sind nur nass, wenn ihr Ventil offen ist', () => {
		const plan = { etagen: { draussen: { raeume: { garten: { feld: [[0, 0, 20, 10]] as [number, number, number, number][], boden: true as const } } } } };
		const x = (mehr: object) => ({ ...h([beet(mehr)], [r('garten', { etage: 'draussen' })], { etagen: [{ id: 'draussen', name: 'Draußen', art: 'draussen', rang: 0 }], grundriss: plan }), regner: [kreis(), eck(), kreis({ id: 'r3', raum: 'weg' })] });
		const an = (mehr: object) => auf_blatt(x(mehr), blaetter(x(mehr)).find((b) => b.id === 'draussen')!).map((y) => [y.r.id, y.an, ...y.ort]);
		expect(an({ an: true })).toEqual([['r1', true, 10, 5], ['r2', false, 10, 5]]);
		expect(an({ an: false })[0][1]).toBe(false);
		expect(an({ an: true, weg: true })[0][1]).toBe(false);
	});
});

describe('Am Haus', () => {
	let sp: Spielhaus;
	type Keks = { hus_sitzung: string };
	let [anna, kind]: Keks[] = [];
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		await leeren();
		const keks = async (b: { id: string }) => ({ hus_sitzung: (await sitzung_anlegen(b.id)).id });
		[anna, kind] = [await keks(await person('Anna')), await keks(await person('Ida', { rolle: 'kind' }))];
		sp = await spielhaus({ tempo: 0.05 });
		sp.zaehler_anhalten();
		sp.dazu(BEET, 'closed', { friendly_name: 'Beet' }, 'garten');
		sp.dazu('sensor.beet_ende', 'unknown');
		await db.insert(zugang).values({ dienst: 'home_assistant', url: sp.url, schluessel: TOKEN });
		await db.insert(geraet).values({ id: BEET, sichtbar: true, angaben: { fertig_um: 'sensor.beet_ende' } });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
	});
	afterAll(async () => {
		haus_beenden();
		await sp.schliessen();
		vi.restoreAllMocks();
	});
	let nr = 0;
	const sende = (cookies: Keks, id: string, w: unknown, n = ++nr) => rufen('POST', '/einstellungen/regner', { cookies, aktion: 'setzen', felder: { id, regner: JSON.stringify(w), von: 'seite', nr: String(n) } });
	it('setzt, ändert und entfernt einen Regner, ohne die anderen anzufassen', async () => {
		await sende(anna, 'r1', kreis());
		await sende(anna, 'r2', eck());
		await sende(anna, 'r1', kreis({ weit: 9 }));
		expect(haus().regner).toEqual([kreis({ weit: 9 }), eck()]);
		await sende(anna, 'r2', kreis({ weit: 99, id: 'r2' }));
		expect(haus().regner[1], 'Ungültiges ändert nichts').toEqual(eck());
		await sende(kind, 'r1', null);
		expect(haus().regner).toHaveLength(2);
		await sende(anna, 'r1', null);
		expect(haus().regner).toEqual([eck()]);
	});
	it('behält beides, wenn einer verschiebt und der andere die Zone wählt, und lässt Überholtes liegen', async () => {
		await sende(anna, 'r2', { ort: [0.1, 0.2] });
		await sende(anna, 'r2', { ventil: BEET });
		expect(haus().regner).toEqual([{ ...eck(), ort: [0.1, 0.2], ventil: BEET }]);
		await sende(anna, 'r2', { ort: [0.9, 0.9] }, 1);
		expect(haus().regner[0].ort, 'kam nach der jüngeren an').toEqual([0.1, 0.2]);
		await sende(anna, 'weg', { ort: [0, 0] });
		expect(haus().regner).toHaveLength(1);
		await sende(anna, 'r2', { ort: [0.5, 0.5], ventil: null });
		expect(haus().regner).toEqual([eck()]);
	});
	it('geht mit der Einrichtung hinaus und wieder hinein', async () => {
		const datei = await einrichtung_ausgeben();
		expect(datei.einstellungen.regner).toEqual([eck()]);
		await einrichtung_laden(JSON.stringify({ einstellungen: { regner: [kreis()] } }));
		expect(haus().regner).toEqual([kreis()]);
		await expect(einrichtung_laden(JSON.stringify({ einstellungen: { regner: [kreis(), kreis()] } }))).rejects.toThrow('nur einmal');
		await expect(einrichtung_laden(JSON.stringify({ geraete: { 'switch.x': { angaben: { liter: 'sensor.x' } } } }))).rejects.toThrow('nur bei Ventilen');
		await expect(einrichtung_laden(JSON.stringify({ geraete: { [BEET]: { art: 'schalter' } } }))).rejects.toThrow('Ein Ventil bleibt eins');
	});
	it('nennt zur Wahl auch eine Zone, die im Winter fehlt', async () => {
		await db.insert(geraet).values({ id: 'valve.abgebaut', sichtbar: true, name: 'Terrasse', rang: 1 });
		const { daten } = await rufen('GET', '/einstellungen/regner', { cookies: anna, daten: 'seite' });
		expect(daten.ventile).toEqual([{ id: 'valve.abgebaut', name: 'Terrasse' }, { id: BEET, name: 'Beet' }]);
	});
	it('zeigt das Ventil offen, bis wann, und schließt es wieder. Ein Kind darf es nicht', async () => {
		expect(haus().geraete[BEET]).toMatchObject({ art: 'ventil', an: false });
		sp.setzen(BEET, 'open');
		sp.setzen('sensor.beet_ende', '2027-06-12T12:38:00+00:00');
		await bis(() => !!haus().geraete[BEET].an && !!haus().geraete[BEET].fertig_um);
		const vorher = sp.aufrufe.length;
		expect((await rufen('POST', '/schalten', { cookies: kind, body: { id: BEET, was: 'stopp' } })).status).toBeGreaterThanOrEqual(400);
		expect(sp.aufrufe).toHaveLength(vorher);
		expect((await rufen('POST', '/schalten', { cookies: anna, body: { id: BEET, was: 'stopp' } })).status).toBe(200);
		expect(sp.aufrufe.at(-1)).toMatchObject({ domain: 'valve', service: 'close_valve', ziel: [BEET] });
		await bis(() => haus().geraete[BEET].an === false);
	});
	it('dreht nichts mehr auf, was jemand am anderen Gerät inzwischen gestoppt hat', async () => {
		const zettel = (seite: string, alt: number) => ({ [AUFTRAG_KOPF]: zettel_schreiben({ seite, nr: 1, bis: serverzeit() + GILT_MS - alt }) });
		const start = zettel('handy-a', 800);
		expect((await rufen('POST', '/schalten', { cookies: anna, kopf: zettel('handy-b', 0), body: { id: BEET, was: 'stopp' } })).status).toBe(200);
		const vorher = sp.aufrufe.length;
		expect((await rufen('POST', '/schalten', { cookies: anna, kopf: start, body: { id: BEET, was: 'giessen', wert: 5 } })).status).toBe(409);
		expect(sp.aufrufe).toHaveLength(vorher);
		expect((await rufen('POST', '/schalten', { cookies: anna, kopf: zettel('handy-c', 60_000), body: { id: BEET, was: 'giessen', wert: 5 } })).status, 'eine Minute alt').toBe(409);
		expect((await rufen('POST', '/schalten', { cookies: anna, kopf: zettel('handy-d', 60_000), body: { id: BEET, was: 'stopp' } })).status, 'ein alter Stopp gilt').toBe(200);
	});
	it('startet keine Szene, die ein Ventil ohne Dauer öffnen würde', async () => {
		sp.setzen('scene.kino', new Date().toISOString(), { entity_id: ['light.sofa', BEET] });
		await bis(() => bewegt_von('scene.kino').includes(BEET));
		const vorher = sp.aufrufe.length;
		for (const cookies of [anna, kind]) expect((await rufen('POST', '/schalten', { cookies, body: { id: 'scene.kino', was: 'an' } })).status).toBe(409);
		expect(sp.aufrufe).toHaveLength(vorher);
	});
});
