/** Leuchten vom Speichern bis zur offenen Seite: Plätze, Gruppen, was sich live meldet, wer es ändern darf. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import einrichtung from '../werkzeuge/spielhaus.json';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { einstellung, zugang } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { einstellung_lesen, einstellung_setzen } from '#lib/server/einstellung';
import { haus, haus_beenden, leuchtmittel_stand, neu_bauen, neu_einlesen, verbinden } from '#lib/server/haus';
import { darin, leuchten_bauen, leuchten_fehler } from '#lib/server/leuchten';
import type { Geraet } from '#lib/haus';
import { blaetter } from '#lib/grundriss';
import { helligkeiten, lumen_vorschlag, quellen, type Leuchtenplan } from '#lib/leuchten';
import { einzelne, type Def, type HaZustand } from '#lib/server/ha/modell';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, mithoeren, person, rufen } from './hilfe';
import { GEDULD, gewuerfelt } from './zufall';

const env = vi.hoisted(() => ({ schalten: true }));
vi.mock('./umgebung', async (echt) => Object.defineProperty({ ...((await echt()) as object) }, 'SCHALTEN', { get: () => env.schalten, enumerable: true }));

let s: Spielhaus;
let anna: Record<string, string>;
let ida: Record<string, string>;
const WEG = '/einstellungen/leuchten';
const setzen = (w: unknown, cookies = anna) => rufen('POST', WEG, { aktion: 'setzen', felder: { leuchten: typeof w === 'string' ? w : JSON.stringify(w) }, cookies });
const blinken = (id: string, cookies = anna) => rufen('POST', WEG, { aktion: 'blinken', felder: { id }, cookies });
const von = (lampe: string) => haus().leuchten.filter((l) => l.lampe === lampe);
const gesichert = async () => JSON.parse((await einstellung_lesen('leuchten')) ?? '{}');
const DIMMBAR = { supported_color_modes: ['brightness'] };

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ tempo: 0.02 });
	/* Eine Lampe aus zwei Deckenleuchten mit je zwei Strahlern. Home Assistant nennt an ihr nur die Strahler. */
	for (const [n, an] of [[1, true], [2, true], [3, false], [4, true]] as const) s.dazu(`light.strahler_${n}`, an ? 'on' : 'off', { friendly_name: `Strahler ${n}`, ...DIMMBAR, ...(an ? { brightness: 128 } : {}) }, 'flur');
	s.dazu('light.strahler_vorn', 'on', { friendly_name: 'Vorn', ...DIMMBAR, brightness: 128, entity_id: ['light.strahler_1', 'light.strahler_2'] }, 'flur');
	s.dazu('light.strahler_hinten', 'on', { friendly_name: 'Hinten', ...DIMMBAR, brightness: 128, entity_id: ['light.strahler_3', 'light.strahler_4'] }, 'flur');
	s.dazu('light.strahler', 'on', { friendly_name: 'Flur Strahler', ...DIMMBAR, brightness: 128, entity_id: [1, 2, 3, 4].map((n) => `light.strahler_${n}`) }, 'flur');
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	await einrichtung_laden(JSON.stringify({ ...einrichtung, geraete: { ...einrichtung.geraete, 'light.strahler_vorn': { sichtbar: false }, 'light.strahler_hinten': { sichtbar: false } } }));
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
	env.schalten = true;
	s.aufrufe.length = 0;
	await einstellung_setzen('leuchten', null);
	await neu_bauen();
});

describe('Ohne Einstellung', () => {
	it('leuchtet jede Lampe als eine, mit einem Vorschlag für ihre Kraft', () => {
		const lampen = Object.values(haus().geraete).filter((g) => g.art === 'licht');
		expect(haus().leuchten.map((l) => l.id).sort()).toEqual(lampen.map((g) => g.id).sort());
		expect(haus().leuchten.every((l) => l.lumen > 0 && l.weite > 0 && !l.ort)).toBe(true);
		// Vier Leuchtmittel, vierfache Kraft.
		expect(von('light.strahler')[0].lumen).toBe(4 * von('light.kueche_decke')[0].lumen / (von('light.kueche_decke')[0].lumen / 400));
	});
});

describe('Im Spielhaus', () => {
	it('steht keine Lampe direkt am Fenster und keine in der Tür', async () => {
		await einstellung_setzen('leuchten', JSON.stringify(einrichtung.einstellungen.leuchten));
		await neu_bauen();
		const lampen = blaetter(haus()).flatMap((b) => quellen(haus(), b).filter((q) => q.leuchte.ort && !q.leuchte.bis).flatMap((q) => q.stellen.map(({ ort }) => ({ id: q.leuchte.id, ort, oeffnungen: b.zimmer.flatMap((z) => z.oeffnungen) }))));
		expect(lampen.length).toBeGreaterThan(10);
		for (const { id, ort: [x, y], oeffnungen } of lampen) for (const { art, feld: [l, o, b, t] } of oeffnungen) {
			const weg = [Math.max(l - x, 0, x - l - b), Math.max(o - y, 0, y - o - t)];
			if (art === 'fenster') expect(Math.hypot(...weg), `${id} am Fenster bei ${l} | ${o}`).toBeGreaterThan(0.8);
			if (art === 'tuer') expect(Math.min(...weg) > 0 || Math.max(...weg) > 0.6, `${id} in der Tür bei ${l} | ${o}`).toBe(true);
		}
	});
});

describe('Leuchtkraft laut Hersteller', () => {
	const lampe = async (id: string) => (await rufen('GET', WEG, { cookies: anna })).daten.lampen.find((l: { id: string }) => l.id === id);
	it('gilt von selbst, und wer etwas anderes eingestellt hat, kommt genau darauf zurück', async () => {
		expect(['light.esstisch', 'light.stehlampe', 'light.nachttisch'].map((id) => von(id)[0].lumen)).toEqual([806, 806, 400]);
		expect((await lampe('light.stehlampe')).nenn).toBe(806);
		await setzen({ 'light.stehlampe': { ort: [0.5, 0.5], lumen: 6000 } });
		expect(von('light.stehlampe')[0].lumen).toBe(6000);
		await setzen({ 'light.stehlampe': { lumen: null } });
		expect(von('light.stehlampe')[0]).toMatchObject({ ort: [0.5, 0.5], lumen: 806 });
	});
	it('steht eine Artikelnummer für verschieden helle, sagt Hus nichts, bis die Einrichtung es sagt', async () => {
		expect((await lampe('light.sofa')).nenn).toBeUndefined();
		await einrichtung_laden(JSON.stringify({ geraete: { 'light.sofa': { angaben: { lumen: 470 } } } }));
		expect([(await lampe('light.sofa')).nenn, von('light.sofa')[0].lumen]).toEqual([470, 470]);
		expect((await einrichtung_ausgeben()).geraete['light.sofa']).toEqual({ angaben: { lumen: 470 } });
	});
	it('steckt am selben Platz ein neues Leuchtmittel, gilt dessen Angabe, ohne dass jemand etwas tut', { timeout: 20_000 }, async () => {
		await einrichtung_laden(JSON.stringify({ geraete: { 'light.sofa': { angaben: { lumen: 470 } } } }));
		s.tauschen('light.sofa', 'IKEA', 'KAJPLATS E27 WS globe 1521lm');
		await bis(() => von('light.sofa')[0].lumen === 1521, 10_000);
		s.tauschen('light.sofa', 'Philips', 'Hue white and color ambiance E26/E27/E14', '9290012573A');
		await bis(() => von('light.sofa')[0].lumen === 470, 10_000);
	});
	it('zählt bei einer Deckenleuchte aus mehreren Strahlern zusammen, auch aufgeteilt', async () => {
		await einrichtung_laden(JSON.stringify({ geraete: Object.fromEntries([1, 2, 3, 4].map((n) => [`light.strahler_${n}`, { angaben: { lumen: 350 } }])) }));
		expect(von('light.strahler').map((l) => l.lumen)).toEqual([1400]);
		await setzen({ 'light.strahler_vorn': { ort: [0.2, 0.1] }, 'light.strahler_3': { ort: [0.8, 0.8] } });
		expect(Object.fromEntries(von('light.strahler').map((l) => [l.id, l.lumen]))).toEqual({ 'light.strahler_vorn': 700, 'light.strahler_3': 350, 'light.strahler_4': 350 });
	});
});

describe('Setzen', () => {
	it('gilt sofort, steht in der Datenbank und lässt sich wieder nehmen', async () => {
		const w = { 'light.sofa': { raum: 'flur', ort: [0.2, 0.7], lumen: 650, weite: 1.8 }, 'light.regal': { ort: [0.1, 0.02], bis: [0.4, 0.02] }, 'light.terrasse': { ort: [0.4, 0.8], weitere: [[0.5, 0.8], [0.6, 0.8]] } };
		expect((await setzen(w)).status).toBe(200);
		expect(von('light.terrasse')[0]).toMatchObject({ weitere: [[0.5, 0.8], [0.6, 0.8]] });
		expect(von('light.sofa')).toEqual([{ id: 'light.sofa', lampe: 'light.sofa', raum: 'flur', ort: [0.2, 0.7], lumen: 650, weite: 1.8 }]);
		expect(von('light.regal')[0]).toMatchObject({ ort: [0.1, 0.02], bis: [0.4, 0.02] });
		expect(await gesichert()).toEqual(w);
		expect((await setzen({ 'light.sofa': null, 'light.regal': null, 'light.terrasse': null })).status).toBe(200);
		expect(von('light.sofa')[0].ort).toBeUndefined();
		expect(await einstellung_lesen('leuchten')).toBeNull();
	});
	it('zwei auf einmal: keine Änderung geht verloren', async () => {
		await Promise.all(['sofa', 'regal', 'stehlampe', 'esstisch'].map((n, i) => setzen({ [`light.${n}`]: { ort: [i / 10, 0.5] } })));
		expect(Object.keys(await gesichert()).sort()).toEqual(['light.esstisch', 'light.regal', 'light.sofa', 'light.stehlampe']);
	});
	it('was nicht genannt ist, bleibt: Einer verschiebt, der andere stellt am Handy die Helligkeit', async () => {
		await setzen({ 'light.sofa': { raum: 'wohnzimmer', ort: [0.2, 0.2], bis: [0.4, 0.2] } });
		await Promise.all([setzen({ 'light.sofa': { ort: [0.3, 0.3] } }), setzen({ 'light.sofa': { lumen: 900 } })]);
		expect(await gesichert()).toEqual({ 'light.sofa': { raum: 'wohnzimmer', ort: [0.3, 0.3], bis: [0.4, 0.2], lumen: 900 } });
		// `null` nimmt ein Feld weg, und bleibt nichts übrig, die ganze Zeile.
		await setzen({ 'light.sofa': { bis: null, lumen: null } });
		expect(await gesichert()).toEqual({ 'light.sofa': { raum: 'wohnzimmer', ort: [0.3, 0.3] } });
		await setzen({ 'light.sofa': { raum: null, ort: null } });
		expect(await einstellung_lesen('leuchten')).toBeNull();
	});
	it('überholt die letzte Änderung einer Seite eine ältere, macht die nichts rückgängig, und was nur sie nennt, gilt trotzdem', async () => {
		const von = (seite: string, nr: number | string, w: unknown) => rufen('POST', WEG, { aktion: 'setzen', felder: { leuchten: JSON.stringify(w), von: seite, nr: String(nr) }, cookies: anna });
		await von('a', 2, { 'light.sofa': { lumen: 2000 } });
		expect((await von('a', 1, { 'light.sofa': { lumen: 700, raum: 'flur', ort: [0.2, 0.2] }, 'light.regal': { lumen: 90 } })).status).toBe(200);
		expect(await gesichert()).toEqual({ 'light.sofa': { raum: 'flur', ort: [0.2, 0.2], lumen: 2000 }, 'light.regal': { lumen: 90 } });
		// Eine andere Seite und eine neuere Änderung gelten wie immer, auch ohne brauchbare Nummer.
		await von('b', 1, { 'light.sofa': { lumen: 300 } });
		expect((await gesichert())['light.sofa'].lumen).toBe(300);
		await von('a', 'x', { 'light.sofa': { lumen: 400 } });
		expect((await gesichert())['light.sofa'].lumen).toBe(400);
		// Ganz weggenommen: Von der jüngeren bleibt, was sie gestellt hat, und umgekehrt kommt nichts zurück.
		await von('a', 4, { 'light.sofa': { lumen: 500 } });
		await von('a', 3, { 'light.sofa': null });
		expect((await gesichert())['light.sofa']).toEqual({ lumen: 500 });
		await von('a', 6, { 'light.sofa': null });
		await von('a', 5, { 'light.sofa': { lumen: 800 } });
		expect(await gesichert()).toEqual({ 'light.regal': { lumen: 90 } });
		// Auch zu dritt: Die jüngste nennt ein anderes Feld, und die älteste kommt als letzte.
		await von('d', 2, { 'light.sofa': { lumen: 2000 } });
		await von('d', 3, { 'light.sofa': { weite: 2 } });
		await von('d', 1, { 'light.sofa': { lumen: 500, weite: 5 } });
		expect((await gesichert())['light.sofa']).toEqual({ lumen: 2000, weite: 2 });
	});
	it('scheitert die jüngere, gilt die ältere ganz', async () => {
		const von = (nr: number, w: unknown) => rufen('POST', WEG, { aktion: 'setzen', felder: { leuchten: JSON.stringify(w), von: 'c', nr: String(nr) }, cookies: anna });
		expect((await von(2, { 'light.sofa': { lumen: 1e9 } })).status).toBe(400);
		await von(1, { 'light.sofa': { lumen: 700 } });
		expect(await gesichert()).toEqual({ 'light.sofa': { lumen: 700 } });
	});
	it('jede Änderung hat eine höhere Nummer, und wer sichert, erfährt seine', async () => {
		const [erst, dann] = [await setzen({ 'light.sofa': { ort: [0.1, 0.1] } }), await setzen({ 'light.sofa': { ort: [0.2, 0.1] } })].map((r) => r.daten.stand);
		expect(dann).toBe(erst + 1);
		expect(haus().leuchten_stand).toBe(dann);
		expect((await rufen('GET', WEG, { cookies: anna })).daten.stand).toBe(dann);
		await neu_bauen();
		expect(haus().leuchten_stand).toBeGreaterThan(dann);
	});
	it('gilt auch, solange Home Assistant weg ist', { timeout: 40_000 }, async () => {
		await setzen({ 'light.sofa': { ort: [0.1, 0.1] } });
		s.stoerung.startet = true;
		s.abreissen();
		await bis(() => haus().leitung !== 'ja', 10_000);
		const strom = mithoeren((await rufen('GET', '/live', { cookies: anna })).antwort);
		await bis(() => strom.von('haus').length === 1);
		expect((await setzen({ 'light.sofa': { ort: [0.9, 0.9] } })).status).toBe(200);
		await bis(() => strom.von('haus').length === 2);
		expect(strom.von('haus')[1].leuchten.find((l: { id: string }) => l.id === 'light.sofa').ort).toEqual([0.9, 0.9]);
		await strom.schliessen();
		s.stoerung.startet = false;
		await bis(() => haus().leitung === 'ja', 20_000);
		expect(von('light.sofa')[0].ort).toEqual([0.9, 0.9]);
	});
	it('Unsinn, Fremdes und Halbes kommt nicht an, und dann ändert sich gar nichts', async () => {
		await setzen({ 'light.sofa': { raum: 'wohnzimmer', ort: [0.5, 0.5] } });
		const vorher = await gesichert();
		const schlecht: unknown[] = ['{kaputt', '[]', 'null', '5', { 'light.gibt_es_nicht': { ort: [0, 0] } }, { 'cover.garagentor': { ort: [0, 0] } }, { __proto__x: {} }, '{"__proto__":{"ort":[0,0]}}'];
		// Ohne Platz gibt es weder einen Raum dazu noch ein anderes Ende.
		for (const e of [{ bis: [0, 0] }, { raum: 'flur' }, { weitere: [[0, 0]] }]) schlecht.push({ 'light.regal': e });
		for (const e of [{ ort: [1] }, { ort: ['0', 0] }, { ort: [0, 99] }, { ort: [0, null] }, { ort: null }, { lumen: 0 }, { lumen: 1e9 }, { lumen: '800' }, { weite: -1 }, { farbe: 'rot' }, { raum: 5, ort: [0, 0] }, { ort: [0, 0], weitere: [0, 0] }, { ort: [0, 0], weitere: [[0]] }, { ort: [0, 0], bis: [1, 1], weitere: [[0, 0]] }, { ort: [0, 0], weitere: Array.from({ length: 31 }, () => [0, 0]) }, { raum: '', ort: [0, 0] }, { raum: 'x'.repeat(200), ort: [0, 0] }, 5, 'x', []]) schlecht.push({ 'light.regal': { ort: [0.1, 0.1] }, 'light.sofa': e });
		for (const w of schlecht) {
			const r = await setzen(w);
			expect([400, 404], JSON.stringify(w)).toContain(r.status);
			expect(r.daten.fehler, JSON.stringify(w)).toBeTruthy();
		}
		expect(await gesichert()).toEqual(vorher);
	});
	it('dürfen nur Erwachsene, und die Seite sehen auch nur sie', async () => {
		for (const r of [await setzen({ 'light.sofa': { ort: [0, 0] } }, ida), await blinken('light.sofa', ida)]) expect(r).toMatchObject({ status: 400, daten: { fehler: expect.stringContaining('Erwachsenen') } });
		for (const r of [await setzen({ 'light.sofa': { ort: [0, 0] } }, {}), await blinken('light.sofa', {})]) expect(r.status).not.toBe(200);
		expect((await rufen('GET', WEG, { cookies: ida })).kopf.get('location')).toBe('/einstellungen');
		expect(await gesichert()).toEqual({});
		expect(s.aufrufe.filter((a) => a.domain === 'light')).toEqual([]);
	});
});

describe('Eine Lampe aus mehreren Leuchtmitteln', () => {
	it('zeigt den Einstellungen ihre Deckenleuchten, auch wenn Home Assistant an ihr nur die Strahler nennt', async () => {
		const { lampen } = (await rufen('GET', WEG, { cookies: anna })).daten;
		const strahler = lampen.find((l: { id: string }) => l.id === 'light.strahler');
		expect(strahler.mittel.map((m: { id: string; mittel: unknown[] }) => [m.id, m.mittel.length])).toEqual([['light.strahler_hinten', 2], ['light.strahler_vorn', 2]]);
		expect(lampen.map((l: { id: string }) => l.id)).not.toContain('light.strahler_1');
	});
	it('hängt etwas in ihr für sich, leuchtet jedes mit dem, was es selbst meldet, und Hus hört auf jedes', async () => {
		await setzen({ 'light.strahler_vorn': { ort: [0.2, 0.1] }, 'light.strahler_3': { ort: [0.8, 0.8] }, 'light.strahler_4': { ort: [0.9, 0.8] } });
		expect(von('light.strahler').map(({ id, an, hell, weg }) => [id, an, hell, weg])).toEqual([['light.strahler_3', false, null, false], ['light.strahler_4', true, 50, false], ['light.strahler_vorn', true, 50, false]].sort((a, b) => von('light.strahler').findIndex((l) => l.id === a[0]) - von('light.strahler').findIndex((l) => l.id === b[0])));
		const strom = mithoeren((await rufen('GET', '/live', { cookies: anna })).antwort);
		await bis(() => strom.von('haus').length === 1);
		s.setzen('light.strahler_3', 'on', { brightness: 255 });
		await bis(() => von('light.strahler').find((l) => l.id === 'light.strahler_3')!.an === true);
		await bis(() => strom.von('aenderung').some((a) => a.leuchten));
		expect(strom.von('aenderung').find((a) => a.leuchten).leuchten).toEqual([{ id: 'light.strahler_3', an: true, hell: 100, weg: false }]);
		s.setzen('light.strahler_4', 'unavailable');
		await bis(() => von('light.strahler').find((l) => l.id === 'light.strahler_4')!.weg === true);
		s.setzen('light.strahler_4', 'on', { brightness: 128 });
		s.setzen('light.strahler_3', 'off', { brightness: undefined });
		await strom.schliessen();
	});
	it('in der Liste der Lampen und beim Zählen ändert sich dadurch nichts', async () => {
		const vorher = Object.keys(haus().geraete).sort();
		await setzen({ 'light.strahler_1': { ort: [0, 0] }, 'light.strahler_2': { ort: [1, 1] } });
		expect(Object.keys(haus().geraete).sort()).toEqual(vorher);
	});
	it('was es in Home Assistant nicht mehr gibt, fehlt im Bild, nicht in der Einstellung', async () => {
		s.dazu('light.kurz', 'on', { friendly_name: 'Kurz', ...DIMMBAR }, 'flur');
		await neu_einlesen();
		await setzen({ 'light.kurz': { ort: [0.5, 0.5] } });
		expect(von('light.kurz')).toHaveLength(1);
		s.entfernen('light.kurz');
		await neu_einlesen();
		expect(von('light.kurz')).toEqual([]);
		expect(await gesichert()).toEqual({ 'light.kurz': { ort: [0.5, 0.5] } });
		// Und lässt sich trotzdem noch herausnehmen.
		expect((await setzen({ 'light.kurz': null })).status).toBe(200);
	});
});

describe('Was beim Einlesen gerade fehlt', () => {
	it('bekommt seinen Platz zurück, sobald es wieder da ist, auch ohne Eintrag im Register', { timeout: 40_000 }, async () => {
		for (const n of [1, 2]) s.dazu(`light.yaml_${n}`, 'on', { friendly_name: `Y${n}`, ...DIMMBAR, brightness: 128 });
		s.dazu('light.yaml', 'on', { friendly_name: 'Yaml', ...DIMMBAR, brightness: 128, entity_id: ['light.yaml_1', 'light.yaml_2'] }, 'flur');
		await neu_einlesen();
		await setzen({ 'light.yaml_1': { ort: [0.1, 0.1] }, 'light.yaml_2': { ort: [0.9, 0.9] } });
		expect(von('light.yaml').map((l) => l.id)).toEqual(['light.yaml_1', 'light.yaml_2']);
		for (const n of [1, 2]) s.entfernen(`light.yaml_${n}`);
		await neu_bauen();
		expect(von('light.yaml').map((l) => l.id)).toEqual(['light.yaml']);
		for (const n of [1, 2]) s.dazu(`light.yaml_${n}`, 'on', { friendly_name: `Y${n}`, ...DIMMBAR, brightness: 128 });
		await bis(() => von('light.yaml').length === 2, 10_000);
	});
	it('eine Deckenleuchte, die stromlos war, auch: Home Assistant nennt ihre Strahler erst wieder, wenn sie sich meldet', { timeout: 40_000 }, async () => {
		for (const n of [1, 2, 3, 4]) s.dazu(`light.neu_${n}`, n < 3 ? 'unavailable' : 'on', { friendly_name: `N${n}`, ...(n < 3 ? {} : { ...DIMMBAR, brightness: 128 }) });
		s.dazu('light.neu_vorn', 'unavailable', { friendly_name: 'N vorn' });
		s.dazu('light.neu', 'on', { friendly_name: 'Neu', ...DIMMBAR, brightness: 128, entity_id: [1, 2, 3, 4].map((n) => `light.neu_${n}`) }, 'flur');
		const wert = JSON.stringify({ 'light.neu_vorn': { ort: [0.1, 0.1] } });
		await db.insert(einstellung).values({ schluessel: 'leuchten', wert }).onConflictDoUpdate({ target: einstellung.schluessel, set: { wert } });
		await neu_einlesen();
		expect(von('light.neu').map((l) => l.id)).toEqual(['light.neu']);
		for (const n of [1, 2]) s.setzen(`light.neu_${n}`, 'on', { ...DIMMBAR, brightness: 128 });
		s.setzen('light.neu_vorn', 'on', { ...DIMMBAR, brightness: 128, entity_id: ['light.neu_1', 'light.neu_2'] });
		await bis(() => von('light.neu').some((l) => l.id === 'light.neu_vorn'), 10_000);
	});
});

const G: Geraet = { id: '', art: 'licht', name: '', lang: '', raum: 'flur', symbol: 'licht-strahler', rang: 1, weg: false, seit: 0 };
describe('Was in was steckt', () => {
	const z = (entity_id?: string[]): HaZustand => ({ state: 'on', attributes: entity_id ? { entity_id } : {}, seit: 0 });
	const d = (id: string): [string, Def] => [id, { id, art: 'licht', name: id, lang: id, raum: 'flur', symbol: 'licht-strahler', rang: 1 }];
	const lampen = new Map([d('light.a'), d('light.b')]);
	const bauen = (l: Map<string, Def>, zustaende: Map<string, HaZustand>, plan: Leuchtenplan) => leuchten_bauen(l, zustaende, plan, new Set(['flur']));
	it('Gruppen, die sich selbst oder einander enthalten, enden trotzdem', () => {
		const zustaende = new Map([['light.a', z(['light.a', 'light.x'])], ['light.x', z(['light.y'])], ['light.y', z(['light.x', 'light.1'])], ['light.1', z()], ['light.b', z(['light.a'])]]);
		// „b“ ist nur eine andere Klammer um „a“, und die zeigt Hus selbst.
		expect(bauen(lampen, zustaende, { 'light.1': { ort: [0, 0] } }).map((l) => l.id)).toEqual(['light.1']);
		expect(bauen(lampen, zustaende, {}).map((l) => l.id)).toEqual(['light.a']);
		// Zwanzig, von denen jede alle anderen enthält.
		const alle = Array.from({ length: 20 }, (_, i) => `light.g${i}`);
		const knaeuel = new Map([['light.a', z(alle)], ...alle.map((x): [string, HaZustand] => [x, z([...alle, 'light.1'])]), ['light.1', z()], ['light.b', z(alle)]]);
		expect(bauen(lampen, knaeuel, {}).map((l) => l.lampe)).toEqual(['light.a']);
	});
	it('eine Gruppe über alles oder quer durch zwei Lampen ist keine Deckenleuchte', () => {
		const zustaende = new Map([['light.a', z(['light.1', 'light.2', 'light.3', 'light.4'])], ...[1, 2, 3, 4, 5].map((n): [string, HaZustand] => [`light.${n}`, z()]), ['light.alle', z(['light.1', 'light.2', 'light.3', 'light.4', 'light.5'])], ['light.quer', z(['light.4', 'light.5'])], ['light.paar', z(['light.1', 'light.2'])], ['light.dreier', z(['light.2', 'light.3', 'light.4'])]]);
		// Die größere zuerst; was sich mit ihr überschneidet, bleibt weg.
		expect(darin('light.a', lampen, zustaende)).toEqual(['light.dreier', 'light.1']);
	});
	it('steckt ein Leuchtmittel in zwei Lampen, leuchtet es nur einmal', () => {
		const zustaende = new Map([['light.a', z(['light.1', 'light.2'])], ['light.b', z(['light.2', 'light.3'])], ...[1, 2, 3].map((n): [string, HaZustand] => [`light.${n}`, z()])]);
		expect(bauen(lampen, zustaende, { 'light.2': { ort: [0, 0] } }).map((l) => [l.id, l.lampe])).toEqual([['light.1', 'light.a'], ['light.2', 'light.a'], ['light.3', 'light.b']]);
	});
	it('was Hus selbst als Lampe zeigt, leuchtet nicht doppelt', () => {
		const zustaende = new Map([['light.a', z(['light.b', 'light.1'])], ['light.b', z()], ['light.1', z()]]);
		expect(bauen(lampen, zustaende, { 'light.1': { ort: [0, 0] } }).map((l) => l.id)).toEqual(['light.1', 'light.b']);
	});
	it('zeigt Hus eine Gruppe und dazu alles, was in ihr steckt, leuchten nur die einzelnen', () => {
		const zeigen = (...ids: string[]) => new Map([d('light.tisch'), ...ids.map(d)]);
		const mittel = [1, 2, 3, 4].map((n) => `light.${n}`);
		const zustaende = new Map([['light.tisch', z(mittel)], ['light.links', z(mittel.slice(0, 2))], ['light.rechts', z(mittel.slice(2))], ...mittel.map((x): [string, HaZustand] => [x, z()])]);
		const was = (...ids: string[]) => bauen(zeigen(...ids), zustaende, { 'light.tisch': { ort: [0.5, 0.5] } }).map((l) => [l.id, l.lumen / lumen_vorschlag('licht-strahler')]);
		expect(was()).toEqual([['light.tisch', 4]]);
		expect(was(...mittel)).toEqual(mittel.map((x) => [x, 1]));
		// Als zwei Hälften, auch wenn Home Assistant an der Gruppe nur die Leuchtmittel nennt.
		expect(was('light.links', 'light.rechts')).toEqual([['light.links', 2], ['light.rechts', 2]]);
		// Fehlt etwas, leuchtet noch der Rest, und zwar an seinem Platz, wenn die Gruppe einen hat.
		expect(was('light.links', 'light.3')).toEqual([['light.tisch', 1], ['light.links', 2], ['light.3', 1]]);
	});
	it('zeigt Hus nur einen Teil auch für sich, zählt vom Rest, was er selbst meldet, nicht, was die Gruppe meldet', () => {
		const an = (id: string): [string, HaZustand] => [id, { state: 'on', attributes: { brightness: 255, supported_color_modes: ['brightness'] }, seit: 0 }];
		const aus = (id: string): [string, HaZustand] => [id, { state: 'off', attributes: {}, seit: 0 }];
		const zustaende = new Map([['light.tisch', { state: 'on', attributes: { brightness: 90, entity_id: ['light.1', 'light.2', 'light.3'] }, seit: 0 } as HaZustand], an('light.1'), aus('light.2'), aus('light.3')]);
		const l = bauen(new Map([d('light.tisch'), d('light.1')]), zustaende, {});
		expect(l.map((x) => [x.id, x.lampe, x.an ?? null])).toEqual([['light.2', 'light.tisch', false], ['light.3', 'light.tisch', false], ['light.1', 'light.1', null]]);
		expect([...helligkeiten({ geraete: { 'light.tisch': { ...G, id: 'light.tisch', an: true, hell: 35 }, 'light.1': { ...G, id: 'light.1', an: true, hell: 100 } }, leuchten: l })]).toEqual([['light.2', 0], ['light.3', 0], ['light.1', 100]]);
	});
	it('auch über Ecken: Steckt alles in einer verborgenen Gruppe, zählt es trotzdem nur einmal', () => {
		const zustaende = new Map([['light.aussen', z(['light.nord', 'light.tor'])], ['light.nord', z(['light.1', 'light.2'])], ...['light.tor', 'light.1', 'light.2'].map((x): [string, HaZustand] => [x, z()])]);
		expect(bauen(new Map([d('light.aussen'), d('light.1'), d('light.2'), d('light.tor')]), zustaende, {}).map((l) => l.id)).toEqual(['light.1', 'light.2', 'light.tor']);
		expect(bauen(new Map([d('light.aussen'), d('light.1'), d('light.2')]), zustaende, {}).map((l) => [l.id, l.lampe, l.lumen])).toEqual([['light.tor', 'light.aussen', 400], ['light.1', 'light.1', 400], ['light.2', 'light.2', 400]]);
	});
	it('zwei Gruppen aus denselben Lampen leuchten zusammen wie eine', () => {
		const zustaende = new Map([['light.a', z(['light.1', 'light.2'])], ['light.b', z(['light.2', 'light.1'])], ['light.1', z()], ['light.2', z()]]);
		expect(bauen(lampen, zustaende, {}).map((l) => l.id)).toEqual(['light.a']);
	});
	it('auch, wenn die eine verborgen in einer dritten steckt', () => {
		const zustaende = new Map([['light.b', z(['light.1', 'light.2'])], ['light.d', z(['light.1', 'light.2'])], ['light.a', z(['light.b', 'light.3'])], ...[1, 2, 3].map((n): [string, HaZustand] => [`light.${n}`, z()])]);
		expect(bauen(new Map([d('light.a'), d('light.d')]), zustaende, {}).map((l) => [l.id, l.lampe])).toEqual([['light.3', 'light.a'], ['light.d', 'light.d']]);
	});
	it('gewürfelt: Wie Gruppen auch ineinander liegen, jedes Leuchtmittel einer gezeigten Lampe leuchtet genau einmal', { timeout: GEDULD }, async () => {
		await gewuerfelt(1500, (w) => {
			const mittel = Array.from({ length: w.ganz(2, 5) }, (_, i) => `light.m${i}`);
			const zustaende = new Map(mittel.map((x): [string, HaZustand] => [x, z()]));
			const gruppen: string[][] = [];
			for (const name of w.einige(['a', 'b', 'c', 'd'], 0.7)) {
				// Eine neue umfasst ganze vorhandene, ist einer gleich oder liegt daneben.
				let neu = w.einige(mittel, 0.5);
				for (const alt of [...gruppen, ...gruppen]) if (alt.some((x) => neu.includes(x)) && !neu.every((x) => alt.includes(x))) neu = [...new Set([...neu, ...alt])];
				if (neu.length < 2) continue;
				const innen = [...zustaende.keys()].filter((x) => { const m = einzelne(x, zustaende); return m.length > 1 && m.length < neu.length && m.every((y) => neu.includes(y)); });
				const eine = innen.length && w.mal(0.5) ? w.eins(innen) : null;
				const darin = eine ? einzelne(eine, zustaende) : [];
				gruppen.push(neu);
				zustaende.set(`light.g_${name}`, z([...(eine ? [eine] : []), ...neu.filter((x) => !darin.includes(x))]));
			}
			const gezeigt = new Map(w.einige([...zustaende.keys()], 0.5).map(d));
			const brennt = bauen(gezeigt, zustaende, {}).flatMap((l) => einzelne(l.id, zustaende)).sort();
			expect(brennt, `${[...zustaende].filter(([, x]) => x.attributes.entity_id).map(([id, x]) => `${id}=${x.attributes.entity_id}`).join(' ')} gezeigt ${[...gezeigt.keys()]}`).toEqual([...new Set([...gezeigt.keys()].flatMap((x) => einzelne(x, zustaende)))].sort());
		});
	});
	it('nennt Home Assistant eine Gruppe und dazu, was in ihr steckt, zählt es einmal', () => {
		const zustaende = new Map([['light.a', z(['light.1', 'light.paar', 'light.2', 'light.3'])], ['light.paar', z(['light.1', 'light.2'])], ...[1, 2, 3].map((n): [string, HaZustand] => [`light.${n}`, z()])]);
		expect(darin('light.a', lampen, zustaende).sort()).toEqual(['light.3', 'light.paar']);
		expect(bauen(lampen, zustaende, {})[0].lumen).toBe(3 * 400);
	});
});

describe('Als Datei', () => {
	it('sichern und laden, lesbar und nicht als ein langer Text', async () => {
		const leuchten = { 'light.sofa': { ort: [0.25, 0.75], lumen: 700 }, 'light.strahler_vorn': { ort: [0.1, 0.1] } };
		await einrichtung_laden(JSON.stringify({ einstellungen: { leuchten } }));
		expect(von('light.sofa')[0]).toMatchObject({ ort: [0.25, 0.75], lumen: 700 });
		const datei = await einrichtung_ausgeben();
		expect(datei.einstellungen.leuchten).toEqual(leuchten);
		// Nur diese Einstellung: Der Grundriss bleibt, wie er ist.
		expect(datei.einstellungen.grundriss).toEqual(einrichtung.einstellungen.grundriss);
	});
	it('stimmt etwas nicht, sagt Hus, was, und nimmt gar nichts davon', async () => {
		await expect(einrichtung_laden(JSON.stringify({ einstellungen: { leuchten: { 'light.sofa': { ort: [0.5] } } } }))).rejects.toThrow('Leuchten, light.sofa: „ort“ sind zwei Zahlen');
		expect(leuchten_fehler(Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`light.x${i}`, {}])))).toMatch('höchstens 1000');
		expect(await gesichert()).toEqual({});
	});
	it('passt in der Datenbank eine Zeile nicht, fehlt nur sie, und das nächste Verschieben nimmt die anderen nicht mit', async () => {
		const wert = JSON.stringify({ 'light.sofa': { ort: [0.1, 0.1] }, 'light.regal': { ort: [0.2, 0.2] }, 'light.stehlampe': { ort: [0.3, 0.3], lumen: 3 } });
		await db.insert(einstellung).values({ schluessel: 'leuchten', wert }).onConflictDoUpdate({ target: einstellung.schluessel, set: { wert } });
		await neu_bauen();
		expect(haus().leuchten.filter((l) => l.ort).map((l) => l.id).sort()).toEqual(['light.regal', 'light.sofa']);
		await setzen({ 'light.esstisch': { ort: [0.5, 0.5] } });
		expect(Object.keys(await gesichert()).sort()).toEqual(['light.esstisch', 'light.regal', 'light.sofa']);
	});
	it('steht Unlesbares in der Datenbank, leuchtet es wie ohne, und das Haus steht', async () => {
		for (const wert of ['{kaputt', '[]', '{"light.sofa":{"ort":"hier"}}', 'null']) {
			await db.insert(einstellung).values({ schluessel: 'leuchten', wert }).onConflictDoUpdate({ target: einstellung.schluessel, set: { wert } });
			await neu_bauen();
			expect(von('light.sofa')[0].ort, wert).toBeUndefined();
			expect(haus().raeume.length).toBeGreaterThan(8);
		}
	});
});

describe('Kurz blinken lassen', () => {
	const rufe = () => s.aufrufe.filter((a) => a.domain === 'light').map((a) => `${a.service} ${a.ziel} ${a.daten.brightness ?? ''}`.trim());
	it('schaltet um und stellt wieder her, wie es war, auch ein einzelnes Leuchtmittel', { timeout: 20_000 }, async () => {
		s.setzen('light.strahler_2', 'on', { brightness: 77 });
		await neu_einlesen();
		await blinken('light.strahler_2');
		expect(rufe()).toEqual(['turn_off light.strahler_2', 'turn_on light.strahler_2 77']);
		s.aufrufe.length = 0;
		s.setzen('light.sofa', 'off', { brightness: undefined });
		await bis(() => haus().geraete['light.sofa'].an === false);
		// Ein zweiter Tipp mittendrin zählt nicht.
		await Promise.all([blinken('light.sofa'), blinken('light.sofa')]);
		expect(rufe()).toEqual(['turn_on light.sofa', 'turn_off light.sofa']);
	});
	/** Die vier Strahler auf diese Stufen, `0` ist aus. Erst, wenn das Haus vom letzten Mal zur Ruhe gekommen ist: Es antwortet nicht sofort. */
	const stellen = async (...stufen: number[]) => {
		const jetzt = () => leuchtmittel_stand('light.strahler')!.einzeln.map((x) => (x.an ? x.brightness : 0)).join();
		for (let gleich = 0, vorher = ''; gleich < 10; vorher = jetzt()) {
			gleich = vorher === jetzt() ? gleich + 1 : 0;
			await new Promise((f) => setTimeout(f, 30));
		}
		for (const [i, w] of stufen.entries()) s.setzen(`light.strahler_${i + 1}`, w ? 'on' : 'off', { brightness: w || undefined });
		s.setzen('light.strahler', 'on', { brightness: 90 });
		await bis(() => jetzt() === stufen.join() && leuchtmittel_stand('light.strahler')!.an);
		s.aufrufe.length = 0;
	};
	it('bei einer Gruppe bekommt jedes Leuchtmittel seine Helligkeit zurück, und was aus war, bleibt aus', { timeout: 20_000 }, async () => {
		await stellen(128, 77, 0, 128);
		await blinken('light.strahler');
		expect(rufe()).toEqual(['turn_off light.strahler', 'turn_on light.strahler_1,light.strahler_4 128', 'turn_on light.strahler_2 77']);
	});
	it('sind alle gleich hell, geht ein Ruf an die Gruppe: Dann gehen sie zusammen wieder an', { timeout: 20_000 }, async () => {
		await stellen(90, 90, 90, 90);
		await blinken('light.strahler');
		expect(rufe()).toEqual(['turn_off light.strahler', 'turn_on light.strahler 90']);
	});
	const sofa_an = async () => {
		await new Promise((f) => setTimeout(f, 200));
		s.setzen('light.sofa', 'on', { brightness: 200 });
		await bis(() => leuchtmittel_stand('light.sofa')!.brightness === 200);
		s.aufrufe.length = 0;
	};
	it('gilt, was gerade ist, auch bei einem Leuchtmittel, das Hus sonst nirgends zeigt', { timeout: 20_000 }, async () => {
		await stellen(90, 90, 0, 90);
		s.setzen('light.strahler_3', 'on', { brightness: 200 });
		await bis(() => leuchtmittel_stand('light.strahler_3')!.an);
		await blinken('light.strahler_3');
		expect(rufe()).toEqual(['turn_off light.strahler_3', 'turn_on light.strahler_3 200']);
	});
	it('meldet Home Assistant beim Umschalten einen Fehler, geht es trotzdem zurück', { timeout: 20_000 }, async () => {
		await sofa_an();
		s.stoerung.code = 'home_assistant_error';
		expect((await blinken('light.sofa')).daten.fehler).toContain('Sieh nach, ob es trotzdem geklappt hat');
		expect(rufe()).toEqual(['turn_off light.sofa', 'turn_on light.sofa 200']);
	});
	it('meldet eine Gruppe „aus“, obwohl einzelne brennen, brennen danach wieder genau die', { timeout: 20_000 }, async () => {
		await stellen(128, 0, 0, 77);
		s.setzen('light.strahler', 'off', { brightness: undefined });
		await bis(() => !leuchtmittel_stand('light.strahler')!.an);
		s.aufrufe.length = 0;
		await blinken('light.strahler');
		expect(rufe()).toEqual(['turn_off light.strahler', 'turn_on light.strahler_1 128', 'turn_on light.strahler_4 77']);
	});
	it('meldet nur die Gruppe noch „an“, obwohl alle Leuchtmittel aus sind, ist danach wieder alles aus', { timeout: 20_000 }, async () => {
		await stellen(0, 0, 0, 0);
		await blinken('light.strahler');
		expect(rufe()).toEqual(['turn_on light.strahler', 'turn_off light.strahler']);
	});
	it('schweigt eins davon, gilt die Gruppe: Es könnte das sein, das brennt', { timeout: 20_000 }, async () => {
		await stellen(0, 0, 0, 0);
		s.setzen('light.strahler_3', 'unavailable');
		await bis(() => leuchtmittel_stand('light.strahler')!.einzeln.some((x) => x.weg));
		await blinken('light.strahler');
		expect(rufe()).toEqual(['turn_off light.strahler', 'turn_on light.strahler 90']);
	});
	it('lehnt Home Assistant das Zurückstellen ab, bleibt es bei einem Versuch: Sonst schaltete Hus gegen den, der sie ausmacht', { timeout: 20_000 }, async () => {
		await stellen(128, 77, 0, 128);
		s.kaputt.add('light.strahler_2');
		expect((await blinken('light.strahler')).daten.fehler).not.toContain('ist gerade weg');
		const bis_hier = rufe();
		expect(bis_hier).toHaveLength(3);
		await new Promise((f) => setTimeout(f, 4500));
		expect(rufe()).toEqual(bis_hier);
		s.kaputt.clear();
	});
	it('reißt die Leitung dazwischen ab, stellt Hus sie zurück, sobald sie wieder steht', { timeout: 40_000 }, async () => {
		await sofa_an();
		const antwort = blinken('light.sofa');
		await bis(() => rufe().length === 1);
		s.abreissen();
		expect((await antwort).daten.fehler).toContain('stellt die Lampe zurück');
		await bis(() => rufe().length === 2, 20_000);
		expect(rufe()).toEqual(['turn_off light.sofa', 'turn_on light.sofa 200']);
		await bis(() => s.zustand('light.sofa')!.state === 'on');
	});
	it('ohne Home Assistant sagt Hus das in einem Satz und schaltet nichts', { timeout: 30_000 }, async () => {
		s.stoerung.startet = true;
		s.abreissen();
		await bis(() => haus().leitung !== 'ja', 10_000);
		expect((await blinken('light.sofa')).daten.fehler).toMatch(/^Home Assistant /);
		s.stoerung.startet = false;
		await bis(() => haus().leitung === 'ja', 20_000);
		expect(rufe()).toEqual([]);
	});
	it('nur Lampen, die Hus kennt, und nichts, wenn es nur anzeigen soll', async () => {
		for (const id of ['switch.kaffeemaschine', 'light.gibt_es_nicht', 'lock.garagentuer', '']) expect((await blinken(id)).daten.fehler, id).toBe('Diese Lampe kennt Hus nicht.');
		env.schalten = false;
		expect((await blinken('light.sofa')).daten.fehler).toContain('zeigt hier nur an');
		expect(rufe()).toEqual([]);
	});
});
