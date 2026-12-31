/**
 * Wege zu Schloss und Tor. Keiner geht ohne Face ID auf, auch nicht über
 * Gruppen, Szenen oder die Einrichtungsdatei, und was hinausging, steht im
 * Protokoll, auch wenn die Antwort ausbleibt.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { offene_haeuser, spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { ablauf, geraet, protokoll, raum, sitzung, zugang, type Benutzer } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { offene } from '#lib/haus';
import { antriebe, bald_neu_einlesen, gibt_einlass, haus, haus_beenden, kandidaten, neu_bauen, neu_einlesen, noetig, verbinden } from '#lib/server/haus';
import { fahrten } from '#lib/server/auftraege';
import { serverzeit } from '#lib/server/live';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';
import { nachgebautes_geraet } from './passkey_geraet';

let s: Spielhaus;
let erwachsen: string;
let kind: string;
let key: string;
const iphone = nachgebautes_geraet('https://hus.test');
const g = (id: string) => haus().geraete[id];
const post = (body: unknown, id = erwachsen) => rufen('POST', '/schalten', { cookies: { hus_sitzung: id }, body });
const api = (body: unknown) => rufen('POST', '/api/v1/schalten', { kopf: { authorization: `Bearer ${key}` }, herkunft: null, body });
const oeffnen = async (id: string) => post({ id, was: 'auf', beweis: iphone.zustimmen((await post({ id, was: 'auf' })).daten.freigabe) });
const eintraege = async () => (await db.select().from(protokoll)).map((p) => p.text);
const TOR = 'cover.garagentor';

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ tempo: 0.02, zeit: 'abend' });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	const anna: Benutzer = await person('Anna');
	erwachsen = (await sitzung_anlegen(anna.id)).id;
	kind = (await sitzung_anlegen((await person('Ida', { rolle: 'kind' })).id)).id;
	key = (await schluessel_anlegen({ name: 'Skript', bereich: 'haushalt', von: anna.id })).klartext;
	const { daten } = await rufen('POST', '/passkey', { cookies: { hus_sitzung: erwachsen }, body: { was: 'beginnen' } });
	await rufen('POST', '/passkey', { cookies: { hus_sitzung: erwachsen }, body: { was: 'abschliessen', name: 'iPhone', antwort: iphone.anlegen(daten.anlegen) } });
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
beforeEach(async () => {
	await db.delete(protokoll);
	s.aufrufe.length = 0;
});

describe('Ein geschlossenes Tor', () => {
	it('bleibt zu: „Stopp“ und „Zu“ gehen nicht hinaus, manche Antriebe führen damit auf', async () => {
		expect(g(TOR)).toMatchObject({ art: 'tor', stand: 'zu', faehrt: null });
		for (const was of ['stopp', 'zu']) for (const r of [await post({ id: TOR, was }), await api({ id: TOR, was })]) expect(r).toMatchObject({ status: 400, daten: { fehler: 'Garagentor ist schon zu.' } });
		expect(s.aufrufe).toEqual([]);
	});
	it('gleich nach dem Öffnen geht „Stopp“, auch bevor Home Assistant sagt, dass es fährt', async () => {
		expect((await oeffnen(TOR)).status).toBe(200);
		expect((await post({ id: TOR, was: 'stopp' })).status).toBe(200);
		expect(s.aufrufe.map((x) => x.service)).toEqual(['open_cover', 'stop_cover']);
	});
	it('war es offen und ist wieder zu, bleibt es auch in dieser Minute in Ruhe', async () => {
		s.setzen(TOR, 'closed', { current_position: 0 });
		await bis(() => g(TOR).stand === 'zu' && !g(TOR).faehrt);
		expect((await oeffnen(TOR)).status).toBe(200);
		await bis(() => g(TOR).stand === 'offen' && !g(TOR).faehrt, 8000);
		expect((await api({ id: TOR, was: 'zu' })).status).toBe(200);
		await bis(() => g(TOR).stand === 'zu' && !g(TOR).faehrt, 8000);
		s.aufrufe.length = 0;
		for (const was of ['zu', 'stopp']) expect((await api({ id: TOR, was })).status, was).toBe(400);
		expect(s.aufrufe).toEqual([]);
	});
	it('auch wenn jemand „Öffnen“ tippt, obwohl es schon offen ist, und es dann zufällt', async () => {
		s.setzen(TOR, 'open', { current_position: 100 });
		await bis(() => g(TOR).stand === 'offen');
		fahrten.losgeschickt(TOR, 'auf', serverzeit());
		s.setzen(TOR, 'closed', { current_position: 0 });
		await bis(() => g(TOR).stand === 'zu');
		expect(antriebe(TOR)).toMatchObject([{ id: TOR, name: 'Garagentor', stand: 'zu' }]);
		// Aus „zu“ heraus gilt es sofort als offen, bis Home Assistant sich dazu äußert.
		const los = fahrten.losgeschickt(TOR, 'auf', serverzeit());
		expect(antriebe(TOR)[0].stand).toBe('offen');
		fahrten.doch_nicht(TOR, los);
		expect(antriebe(TOR)[0].stand).toBe('zu');
	});
	it('und auch, wenn Home Assistant das Öffnen abgelehnt hat', async () => {
		const { freigabe } = (await post({ id: TOR, was: 'auf' })).daten;
		s.stoerung.code = 'service_validation_error';
		expect((await post({ id: TOR, was: 'auf', beweis: iphone.zustimmen(freigabe) })).status).toBe(502);
		expect((await api({ id: TOR, was: 'stopp' })).status).toBe(400);
	});
	it('hat Home Assistant das Öffnen nur nicht bestätigt, geht „Stopp“ trotzdem: Vielleicht fährt es gerade auf', async () => {
		const { freigabe } = (await post({ id: TOR, was: 'auf' })).daten;
		s.kaputt.add(TOR);
		expect((await post({ id: TOR, was: 'auf', beweis: iphone.zustimmen(freigabe) })).status).toBe(502);
		s.kaputt.delete(TOR);
		expect(g(TOR).stand).toBe('zu');
		expect((await api({ id: TOR, was: 'stopp' })).status).toBe(200);
		// Und meldet Home Assistant danach „zu“, ist es zu.
		s.setzen(TOR, 'closed');
		await bis(() => antriebe(TOR)[0].stand === 'zu');
	});
});

describe('Eine Gruppe aus zwei Toren', () => {
	it('„Zu“ und „Stopp“ gehen nur an das offene, nicht an das geschlossene daneben', async () => {
		s.setzen('cover.rollladen_3', 'open', { device_class: 'garage', current_position: 100 });
		s.setzen('cover.rollladen_4', 'closed', { device_class: 'garage' });
		s.setzen('cover.rollladen_2', 'open', { entity_id: ['cover.rollladen_3', 'cover.rollladen_4'], device_class: undefined });
		await einrichtung_laden(JSON.stringify({ geraete: { 'cover.rollladen_2': { sichtbar: true } } }));
		await bis(() => g('cover.rollladen_2')?.art === 'tor', 8000);
		for (const was of ['stopp', 'zu']) expect((await api({ id: 'cover.rollladen_2', was })).status, was).toBe(200);
		expect(s.aufrufe.map((x) => [x.service, x.ziel])).toEqual([['stop_cover', ['cover.rollladen_3']], ['close_cover', ['cover.rollladen_3']]]);
	});
	it('sie nennt jeden Antrieb darin, auch einen, der noch nie fuhr: Geht die Antwort auf „Schließen“ verloren, wartet die Seite sonst nicht auf ihn', () => {
		expect(Object.keys(g('cover.rollladen_2').fahrten ?? {})).toEqual(['cover.rollladen_3', 'cover.rollladen_4']);
		expect(g(TOR).fahrten?.[TOR], 'Allein genügt es, wenn es einmal fuhr').not.toBe(0);
	});
	it('gleich nach dem Öffnen hält „Stopp“ beide an, auch wenn sich erst eins gemeldet hat', async () => {
		for (const n of [2, 3, 4]) s.setzen(`cover.rollladen_${n}`, 'closed', { current_position: 0 });
		await bis(() => g('cover.rollladen_2').stand === 'zu');
		expect((await oeffnen('cover.rollladen_2')).status).toBe(200);
		s.setzen('cover.rollladen_3', 'opening');
		await bis(() => g('cover.rollladen_2').faehrt === 'auf' && g('cover.rollladen_3').faehrt === 'auf');
		s.aufrufe.length = 0;
		expect((await post({ id: 'cover.rollladen_2', was: 'stopp' })).daten).toEqual({ ok: true, fahrten: { 'cover.rollladen_2': { meldet: true, nach: { 'cover.rollladen_3': expect.any(Number), 'cover.rollladen_4': expect.any(Number) } } } });
		expect(s.aufrufe.map((x) => [x.service, x.ziel])).toEqual([['stop_cover', ['cover.rollladen_3']], ['stop_cover', ['cover.rollladen_4']]]);
		// Bis die Gruppe im Spielhaus wieder steht.
		await new Promise((f) => setTimeout(f, 700));
	});
	it('meldet sich eins nicht, könnte es zu sein: Hus lässt es aus und sagt das', async () => {
		s.setzen('cover.rollladen_3', 'open');
		s.setzen('cover.rollladen_4', 'unknown');
		s.setzen('cover.rollladen_2', 'open');
		await bis(() => g('cover.rollladen_4').vermutet === 'unbekannt');
		const stumm = { id: 'cover.rollladen_4', name: g('cover.rollladen_4').lang, grund: 'stumm' };
		expect((await api({ id: 'cover.rollladen_2', was: 'zu' })).daten).toEqual({ ok: true, hinweis: `${stumm.name} meldet sich nicht.`, ausgelassen: [stumm] });
		expect(s.aufrufe.map((x) => x.ziel)).toEqual([['cover.rollladen_3']]);
		for (const n of [3, 4]) s.setzen(`cover.rollladen_${n}`, 'closed', { device_class: 'shutter' });
		await db.delete(geraet);
		await neu_bauen();
	});
});

describe('„Alles zu“ heißt es nur, wenn sich alle melden', () => {
	const stand = async () => {
		const { alles_zu, stumm } = (await rufen('GET', '/api/v1/haus', { kopf: { authorization: `Bearer ${key}` }, herkunft: null })).daten;
		return { alles_zu, stumm: stumm.map((x: { id: string }) => x.id).filter((id: string) => id !== 'light.garage_decke') };
	};
	const einlesen = () => new Promise((f) => setTimeout(f, 3300));
	let vorher: [string, string][] = [];
	beforeAll(async () => {
		// Ein Griff meldet sich doppelt, und zu ist es erst, wenn beide es sagen.
		vorher = offene(haus()).flatMap((x) => [x.id, x.id.replace(/^sensor\./, 'binary_sensor.')]).filter((id, i, l) => l.indexOf(id) === i && s.zustand(id)).map((id) => [id, s.zustand(id)!.state]);
		for (const [id] of vorher) s.setzen(id, id.startsWith('binary_sensor.') ? 'off' : 'closed');
		await bis(() => !offene(haus()).length);
		expect(await stand()).toEqual({ alles_zu: true, stumm: [] });
	});
	afterAll(async () => {
		for (const [id, z] of vorher) s.setzen(id, z);
		for (const n of [3, 4]) s.setzen(`cover.rollladen_${n}`, 'closed', { device_class: 'shutter' });
		s.setzen('cover.rollladen_2', 'closed', { entity_id: undefined, device_class: 'shutter' });
		s.setzen('binary_sensor.haustuer', 'off', { entity_id: undefined });
		await db.delete(geraet);
		await neu_bauen();
	});

	it('eine Torgruppe, die ganz ausfällt, bleibt ein Tor, auch wenn Home Assistant ihre Mitglieder nicht mehr nennt', { timeout: 20_000 }, async () => {
		for (const n of [3, 4]) s.setzen(`cover.rollladen_${n}`, 'closed', { device_class: 'garage' });
		s.setzen('cover.rollladen_2', 'closed', { entity_id: ['cover.rollladen_3', 'cover.rollladen_4'], device_class: undefined });
		await einrichtung_laden(JSON.stringify({ geraete: { 'cover.rollladen_2': { sichtbar: true }, 'cover.rollladen_3': { sichtbar: false }, 'cover.rollladen_4': { sichtbar: false } } }));
		await bis(() => g('cover.rollladen_2')?.art === 'tor', 8000);
		expect(await stand()).toEqual({ alles_zu: true, stumm: [] });
		for (const n of [3, 4]) s.setzen(`cover.rollladen_${n}`, 'unavailable');
		s.setzen('cover.rollladen_2', 'unavailable', { entity_id: undefined });
		await einlesen();
		expect(g('cover.rollladen_2').art).toBe('tor');
		expect(await stand()).toEqual({ alles_zu: null, stumm: ['cover.rollladen_2'] });
		// Auch wer ganz neu einliest, vergisst sie nicht.
		bald_neu_einlesen();
		await einlesen();
		expect(await stand()).toEqual({ alles_zu: null, stumm: ['cover.rollladen_2'] });
	});
	it('meldet sich nur eins der Tore nicht, nennt Home Assistant die Gruppe trotzdem „zu“, Hus nicht', async () => {
		s.setzen('cover.rollladen_3', 'closed');
		s.setzen('cover.rollladen_2', 'closed', { entity_id: ['cover.rollladen_3', 'cover.rollladen_4'] });
		await bis(() => s.zustand('cover.rollladen_2')!.state === 'closed');
		await new Promise((f) => setTimeout(f, 90));
		expect(await stand()).toEqual({ alles_zu: null, stumm: ['cover.rollladen_2'] });
		// Von selbst wieder gut, sobald es sich meldet, obwohl sich an der Gruppe nichts ändert.
		s.setzen('cover.rollladen_4', 'closed');
		await bis(() => !g('cover.rollladen_2').weg);
		expect(await stand()).toEqual({ alles_zu: true, stumm: [] });
	});
	it('nennt sie noch eins, das es gerade nicht gibt, weiß niemand, ob alles zu ist. Wer es wirklich abgebaut hat, nimmt es aus der Gruppe', { timeout: 20_000 }, async () => {
		s.setzen('cover.rollladen_2', 'closed', { entity_id: ['cover.rollladen_3', 'cover.abgebaut', 'cover.rollladen_4'] });
		await einlesen();
		expect(await stand()).toEqual({ alles_zu: null, stumm: ['cover.rollladen_2'] });
		s.setzen('cover.rollladen_3', 'open');
		s.setzen('cover.rollladen_2', 'open');
		await bis(() => g('cover.rollladen_2').stand === 'offen');
		expect((await api({ id: 'cover.rollladen_2', was: 'zu' })).daten).toEqual({ ok: true, hinweis: 'abgebaut meldet sich nicht.', ausgelassen: [{ id: 'cover.abgebaut', name: 'abgebaut', grund: 'stumm' }] });
		expect(s.aufrufe.map((x) => x.ziel)).toEqual([['cover.rollladen_3']]);
		s.setzen('cover.rollladen_3', 'closed');
		s.setzen('cover.rollladen_2', 'closed', { entity_id: ['cover.rollladen_3', 'cover.rollladen_4'] });
		await bis(() => g('cover.rollladen_2').stand === 'zu');
		expect(await stand()).toEqual({ alles_zu: true, stumm: [] });
	});
	it('dasselbe gilt für eine Gruppe aus Fenstern', { timeout: 20_000 }, async () => {
		// Heißen die Flügel wie die Tür, zeigt Hus nur sie.
		s.setzen('binary_sensor.haustuer', 'off', { entity_id: ['binary_sensor.haustuer_1', 'binary_sensor.haustuer_2'] });
		for (const n of [1, 2]) s.dazu(`binary_sensor.haustuer_${n}`, 'off', { device_class: 'door' });
		bald_neu_einlesen();
		await einlesen();
		await bis(() => !g('binary_sensor.haustuer').weg);
		expect(await stand()).toEqual({ alles_zu: true, stumm: [] });
		s.setzen('binary_sensor.haustuer_2', 'unavailable');
		await bis(() => g('binary_sensor.haustuer').weg);
		expect(await stand()).toEqual({ alles_zu: null, stumm: ['binary_sensor.haustuer'] });
	});
});

describe('Gruppen', () => {
	it('was ständig kommt und geht, schiebt das neue Einlesen nicht auf', { timeout: 20_000 }, async () => {
		const flattern = setInterval(bald_neu_einlesen, 400);
		s.setzen('cover.rollladen_4', 'closed', { device_class: 'garage' });
		await bis(() => g('cover.rollladen_4').art === 'tor', 6000).finally(() => clearInterval(flattern));
		s.setzen('cover.rollladen_4', 'closed', { device_class: 'shutter' });
		await bis(() => g('cover.rollladen_4').art === 'rollladen', 8000);
	});
	it('und was sich mitten im Einlesen ändert, geht nicht verloren', { timeout: 20_000 }, async () => {
		// Nach dem Strom fragt Hus, wenn der neue Bauplan schon steht.
		s.stoerung.bei = { frage: 'energy/get_prefs', tun: () => s.setzen('cover.rollladen_4', 'closed', { device_class: 'garage' }) };
		bald_neu_einlesen();
		await bis(() => s.stoerung.bei === null, 6000);
		await bis(() => g('cover.rollladen_4').art === 'tor', 8000);
		s.setzen('cover.rollladen_4', 'closed', { device_class: 'shutter' });
		await bis(() => g('cover.rollladen_4').art === 'rollladen', 8000);
	});
	it('ein Antrieb in einer Szene, den es noch gar nicht gibt, ist vielleicht ein Tor, sobald er auftaucht', { timeout: 20_000 }, async () => {
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['cover.spaeter'] });
		await new Promise((f) => setTimeout(f, 3300));
		expect(gibt_einlass('scene.kino')).toBe(false);
		s.dazu('cover.spaeter', 'closed', { device_class: 'garage' });
		await bis(() => gibt_einlass('scene.kino'), 1000);
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['light.sofa'] });
	});
	it('auch wenn das Tor erst später dazukommt, und zwar in eine Untergruppe, die Hus gar nicht zeigt', async () => {
		s.setzen('cover.rollladen_2', 'closed', { entity_id: ['cover.rollladen_3', 'cover.rollladen_4'], device_class: undefined });
		s.setzen('cover.rollladen_1', 'closed', { entity_id: ['cover.rollladen_2'], device_class: undefined });
		await einrichtung_laden(JSON.stringify({ geraete: { 'cover.rollladen_1': { sichtbar: true }, 'cover.rollladen_2': { sichtbar: false } } }));
		expect([g('cover.rollladen_1').art, g('cover.rollladen_2')]).toEqual(['rollladen', undefined]);
		s.setzen('cover.rollladen_2', 'closed', { entity_id: ['cover.rollladen_3', 'cover.rollladen_4', TOR] });
		// Noch bevor Hus neu eingelesen hat (das dauert drei Sekunden), geht nichts mehr hinaus.
		await bis(() => gibt_einlass('cover.rollladen_1'), 1000);
		expect(g('cover.rollladen_1').art).toBe('rollladen');
		expect(await post({ id: 'cover.rollladen_1', was: 'pos', wert: 100 }, kind)).toMatchObject({ status: 409, daten: { fehler: expect.stringContaining('inzwischen ein Schloss oder Tor') } });
		expect((await post({ id: 'haus', was: 'pos', wert: 100 }, kind)).status).toBe(409);
		expect(s.aufrufe).toEqual([]);
		// Herunter geht weiter.
		expect((await post({ id: 'cover.rollladen_1', was: 'pos', wert: 0 }, kind)).status).toBe(200);
		await bis(() => g('cover.rollladen_1').art === 'tor', 8000);
		await db.delete(geraet);
	});
	it('Steckt ein Antrieb in einer Torgruppe, ist er ein Tor, auch wenn sie erst eben eins wurde: Über die Rollläden im Raum geht es nicht auf', { timeout: 20_000 }, async () => {
		const [L, R, GRUPPE] = ['cover.rollladen_3', 'cover.rollladen_4', 'cover.rollladen_2'];
		for (const id of [L, R]) s.setzen(id, 'closed', { device_class: undefined });
		s.setzen(GRUPPE, 'closed', { entity_id: [L, R], device_class: undefined });
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: [L] });
		await neu_einlesen();
		const alle = { id: 'raum:wohnzimmer', was: 'pos', wert: 100 };
		expect([g(L).art, g('scene.kino').freigabe]).toEqual(['rollladen', undefined]);
		s.setzen(GRUPPE, 'closed', { device_class: 'garage' });
		await bis(() => gibt_einlass(L), 1000);
		// Hus liest erst in drei Sekunden neu ein. Bis dahin sieht es noch nach Rollläden aus, aber hinaus geht nichts.
		expect(g(L).art).toBe('rollladen');
		for (const id of [erwachsen, kind]) expect((await post(alle, id)).status).toBe(409);
		expect((await post({ id: L, was: 'pos', wert: 30 })).status).toBe(409);
		expect(s.aufrufe).toEqual([]);
		await bis(() => g(GRUPPE)?.art === 'tor', 8000);
		expect([g(L), g(R), g('scene.kino').freigabe]).toEqual([undefined, undefined, true]);
		expect((await post(alle, kind)).status).toBe(200);
		expect(s.aufrufe.flatMap((x) => x.ziel)).not.toEqual(expect.arrayContaining([expect.stringMatching(/_[234]$/)]));
		expect((await post({ id: GRUPPE, was: 'auf' })).daten.freigabe).toBeTruthy();
		for (const id of [L, R]) s.setzen(id, 'closed', { device_class: 'shutter' });
		s.setzen(GRUPPE, 'closed', { entity_id: undefined, device_class: 'shutter' });
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['light.sofa'] });
		await neu_einlesen();
		// Hus hält sie weiter für Tore: Dass die Gruppe sie nicht mehr nennt, heißt nicht, dass sie keine sind (tests/umbenannt.test.ts).
		await db.delete(geraet);
		await neu_bauen();
	});
	it('ein Antrieb, dem jemand in Home Assistant die Klasse „Garage“ gibt, wird ein Tor', async () => {
		s.setzen('cover.rollladen_4', 'closed', { device_class: 'garage' });
		await bis(() => g('cover.rollladen_4').art === 'tor', 8000);
		s.setzen('cover.rollladen_4', 'closed', { device_class: 'shutter' });
		await bis(() => g('cover.rollladen_4').art === 'rollladen', 8000);
	});
	it('mit einem Tor darin sind ein Tor, egal wie tief', async () => {
		// So legt Home Assistant sie an: Mitglieder, aber keine device_class.
		s.setzen('cover.rollladen_2', 'closed', { entity_id: [TOR], device_class: undefined });
		s.setzen('cover.rollladen_1', 'closed', { entity_id: ['cover.rollladen_3', 'cover.rollladen_2'], device_class: undefined });
		// Hus merkt von selbst, dass sich die Mitglieder geändert haben.
		await bis(() => g('cover.rollladen_1')?.art !== 'rollladen' && g('cover.rollladen_2')?.art !== 'rollladen', 8000);
		await einrichtung_laden(JSON.stringify({ geraete: { 'cover.rollladen_1': { sichtbar: true } } }));
		expect(g('cover.rollladen_1').art).toBe('tor');
		expect((await post({ id: 'cover.rollladen_1', was: 'auf' })).daten.freigabe).toBeTruthy();
		expect((await post({ id: 'cover.rollladen_1', was: 'pos', wert: 100 }, kind)).status).toBe(400);
		expect((await api({ id: 'cover.rollladen_1', was: 'auf' })).status).toBe(403);
		await post({ id: 'haus', was: 'pos', wert: 100 }, kind);
		expect(s.aufrufe.flatMap((x) => x.ziel)).not.toEqual(expect.arrayContaining(['cover.rollladen_1']));
	});
	it.each([
		['eine Gruppe mit Tor', ['light.sofa', 'cover.rollladen_1']],
		['ein Schloss', ['lock.garagentuer']],
		['die Alarmanlage', ['alarm_control_panel.haus']]
	])('eine Szene, zu der %s gehört, fragt nach Face ID', async (_, entity_id) => {
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['light.sofa'] });
		await bis(() => !g('scene.kino').freigabe);
		s.setzen('scene.kino', new Date().toISOString(), { entity_id });
		await bis(() => g('scene.kino').freigabe === true);
		expect((await post({ id: 'scene.kino', was: 'an' })).daten.freigabe).toBeTruthy();
		expect((await post({ id: 'scene.kino', was: 'an' }, kind)).status).toBe(400);
		expect((await api({ id: 'scene.kino', was: 'an' })).status).toBe(403);
		expect(s.aufrufe).toEqual([]);
	});
});

describe('Die Einrichtungsdatei', () => {
	it('macht aus Schloss, Tor und Szene nichts anderes', async () => {
		s.setzen('scene.hell', new Date().toISOString(), { entity_id: ['lock.garagentuer'] });
		await einrichtung_laden(JSON.stringify({ geraete: Object.fromEntries(['scene.hell', TOR, 'lock.garagentuer', 'cover.rollladen_1'].map((id) => [id, { art: 'schalter', sichtbar: true }])) }));
		expect(['scene.hell', TOR, 'lock.garagentuer', 'cover.rollladen_1'].map((id) => g(id).art)).toEqual(['szene', 'tor', 'schloss', 'tor']);
		expect((await api({ id: 'scene.hell', was: 'an' })).status).toBe(403);
	});
	it('macht aus einem Schalter kein Tor: Der ginge sonst als gewöhnlicher Schalter ohne Face ID', async () => {
		for (const [id, art] of [['switch.stoerer', 'tor'], ['script.gute_nacht', 'tor'], ['input_boolean.gaeste', 'schloss']]) {
			await expect(einrichtung_laden(JSON.stringify({ geraete: { [id]: { art, sichtbar: true } } })), id).rejects.toThrow('nicht, ob es offen ist');
			// Und stünde es doch in der Datenbank, zeigt Hus es gar nicht.
			await db.insert(geraet).values({ id, art, sichtbar: true });
		}
		await neu_bauen();
		expect(['switch.stoerer', 'script.gute_nacht', 'input_boolean.gaeste'].map(g)).toEqual([undefined, undefined, undefined]);
		expect((await api({ id: 'switch.stoerer', was: 'an' })).status).toBe(404);
		await db.delete(geraet);
		await neu_bauen();
	});
	it('„nur mit Face ID“ gibt es nicht an Lampen: Das sperrte „Licht aus“ im ganzen Haus', async () => {
		await expect(einrichtung_laden(JSON.stringify({ geraete: { 'light.sofa': { angaben: { freigabe: true } } } }))).rejects.toThrow('nur bei Schaltern, Skripten und Szenen');
		await db.insert(geraet).values({ id: 'light.sofa', angaben: { freigabe: true } });
		await neu_bauen();
		expect((await post({ id: 'light.sofa', was: 'an' })).status).toBe(200);
		expect((await post({ id: 'haus', was: 'licht_aus' })).status).toBe(200);
		await db.delete(geraet);
		await neu_bauen();
	});
	it('ein Antrieb, den nur sie Tor nennt, ist auch in Szenen eins', async () => {
		await einrichtung_laden(JSON.stringify({ geraete: { 'cover.rollladen_4': { art: 'tor', sichtbar: true } } }));
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['light.sofa'] });
		await bis(() => !g('scene.kino').freigabe);
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['cover.rollladen_4'] });
		await bis(() => g('scene.kino').freigabe === true);
		await db.delete(geraet);
		await neu_bauen();
	});
});

describe('Nur mit Face ID', () => {
	const seite = (felder: Record<string, string>, keks = erwachsen) => rufen('POST', '/einstellungen/geraete', { aktion: 'geraet', felder, cookies: { hus_sitzung: keks } });

	it('lässt sich an Schaltern und Skripten einstellen und gilt überall, auch in Szenen und Abläufen', async () => {
		await db.update(sitzung).set({ bestaetigtAm: new Date() });
		for (const id of ['switch.stoerer', 'script.gute_nacht']) await seite({ id, sichtbar: 'an', freigabe: 'an' });
		await db.insert(ablauf).values({ id: 'x', name: 'X', titel: 'X', symbol: 'mond', entity: 'script.gute_nacht', pruefungen: [] });
		await neu_bauen();
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['switch.stoerer'] });
		await bis(() => g('scene.kino').freigabe === true);
		for (const body of [{ id: 'switch.stoerer', was: 'an' }, { id: 'script.gute_nacht', was: 'an' }, { id: 'scene.kino', was: 'an' }, { ablauf: 'x' }]) {
			expect((await post(body)).daten.freigabe, JSON.stringify(body)).toBeTruthy();
			expect([400, 403]).toContain((await post(body, kind)).status);
			if ('id' in body) expect((await api(body)).status).toBe(403);
		}
		expect(s.aufrufe).toEqual([]);
		expect((await post({ id: 'switch.stoerer', was: 'an', beweis: iphone.zustimmen((await post({ id: 'switch.stoerer', was: 'an' })).daten.freigabe) })).status).toBe(200);
		expect(await eintraege()).toEqual([expect.stringMatching(/ eingeschaltet$/)]);
	});
	it('gilt auch für eine Gruppe aus Schaltern, in der so einer steckt', { timeout: 20_000 }, async () => {
		s.dazu('switch.gruppe', 'off', { friendly_name: 'Gruppe', entity_id: ['switch.stoerer', 'switch.kaffeemaschine'] });
		bald_neu_einlesen();
		await bis(() => kandidaten().some((k) => k.id === 'switch.gruppe'), 8000);
		await db.insert(geraet).values({ id: 'switch.gruppe', sichtbar: true });
		await neu_bauen();
		for (const was of ['an', 'aus']) expect((await post({ id: 'switch.gruppe', was })).daten.freigabe, was).toBeTruthy();
		expect((await api({ id: 'switch.gruppe', was: 'an' })).status).toBe(403);
	});
	it('auch wo man es nicht sieht: hinter einem Ablauf und in einer Szene fragt das Ausschalten nach', async () => {
		await db.delete(geraet);
		await db.update(sitzung).set({ bestaetigtAm: null });
		// So richtet man es ein: Das Skript selbst bleibt verborgen, der Schalter auch.
		for (const id of ['script.gute_nacht', 'switch.stoerer']) expect((await seite({ id, freigabe: 'an' })).status).toBe(200);
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['switch.stoerer'] });
		await bis(() => g('scene.kino').freigabe === true);
		expect([g('script.gute_nacht'), g('switch.stoerer')]).toEqual([undefined, undefined]);
		expect((await post({ ablauf: 'x' })).daten.freigabe).toBeTruthy();
		for (const id of ['script.gute_nacht', 'switch.stoerer']) expect((await seite({ id, freigabe: 'aus' })).daten.frage?.art, id).toBe('passkey');
		// Ein Skript zu zeigen, das schon hinter einem Ablauf steht, fragt auch: Ein Kind könnte es dann benutzen, wenn es nur Licht macht.
		s.beruehrt.set('script.gute_nacht', { entity: ['light.flur'] });
		await db.delete(geraet);
		await neu_bauen();
		expect((await seite({ id: 'script.gute_nacht', sichtbar: 'an' })).daten.frage?.art).toBe('passkey');
		await db.insert(geraet).values({ id: 'switch.stoerer', sichtbar: true, angaben: { freigabe: true } });
		await neu_bauen();
	});
	it('den Haken wegzunehmen fragt nach, ihn zu setzen nicht', async () => {
		await db.update(sitzung).set({ bestaetigtAm: null });
		expect((await seite({ id: 'switch.stoerer', freigabe: 'aus' })).daten.frage.art).toBe('passkey');
		expect((await seite({ id: 'switch.stoerer', freigabe: 'an' })).status).toBe(200);
		await db.delete(ablauf);
		await db.delete(geraet);
		await neu_bauen();
	});
});

describe('„Alles zu“ verliert keine Tür unbemerkt', () => {
	const TUER = 'binary_sensor.haustuer';
	const tun = (aktion: string, felder: Record<string, string>) => rufen('POST', '/einstellungen/geraete', { aktion, felder, cookies: { hus_sitzung: erwachsen } });
	beforeEach(async () => void (await db.update(sitzung).set({ bestaetigtAm: null })));

	it.each([
		['sie verbergen', 'geraet', { id: TUER, sichtbar: 'aus' }],
		['sie zur Innentür machen', 'geraet', { id: TUER, innen: 'an' }],
		['ihren Raum verbergen', 'raum', { id: 'flur', sichtbar: 'aus' }]
	] as const)('%s fragt nach', async (_, aktion, felder) => {
		expect(g(TUER)).toBeTruthy();
		expect((await tun(aktion, felder)).daten.frage.art).toBe('passkey');
		expect(g(TUER)).toBeTruthy();
	});
	it('sie in einen verborgenen Raum stecken auch, in einen gezeigten nicht', async () => {
		await db.insert(raum).values({ id: 'keller', sichtbar: false });
		await neu_bauen();
		expect((await tun('geraet', { id: TUER, raum: 'keller' })).daten.frage.art).toBe('passkey');
		expect((await tun('geraet', { id: TUER, raum: 'kueche' })).status).toBe(200);
		await db.delete(raum);
		await db.delete(geraet);
		await neu_bauen();
	});
	it('eine Lampe oder einen Raum ohne Tür zu verbergen fragt nicht', async () => {
		expect((await tun('geraet', { id: 'light.sofa', sichtbar: 'aus' })).status).toBe(200);
		await db.delete(geraet);
		await neu_bauen();
	});
});

describe('Protokoll', () => {
	const zu = async () => {
		await bis(() => !/ing$/.test(s.zustand('lock.garagentuer')!.state));
		s.setzen('lock.garagentuer', 'locked');
		await bis(() => g('lock.garagentuer').zu === true);
	};
	it('meldet Home Assistant einen Fehler, nachdem der Auftrag heraus war, steht es trotzdem da. Geht das Schloss dann doch auf, auch das', async () => {
		await zu();
		const { freigabe } = (await post({ id: 'lock.garagentuer', was: 'auf' })).daten;
		s.taub.add('lock.garagentuer');
		s.stoerung.code = 'home_assistant_error';
		const r = await post({ id: 'lock.garagentuer', was: 'auf', beweis: iphone.zustimmen(freigabe) });
		expect(r).toMatchObject({ status: 502, daten: { fehler: 'Home Assistant meldet einen Fehler. Sieh nach, ob es trotzdem geklappt hat.' } });
		expect(await eintraege()).toEqual(['Garagentür: Aufschließen angefordert, nicht bestätigt']);
		// Der Fehlertext kommt von drüben: keine eigenen Zeilen im Log.
		expect(vi.mocked(console.error).mock.calls.at(-1)![0]).not.toContain('\n');
		s.taub.delete('lock.garagentuer');
		s.setzen('lock.garagentuer', 'unlocked');
		await bis(async () => (await eintraege())[0] === 'Garagentür aufgeschlossen');
	});
	it('hat Home Assistant den Auftrag gar nicht erst angenommen, war nichts', async () => {
		const { freigabe } = (await post({ id: 'lock.garagentuer', was: 'auf' })).daten;
		s.stoerung.code = 'service_validation_error';
		expect((await post({ id: 'lock.garagentuer', was: 'auf', beweis: iphone.zustimmen(freigabe) })).daten.fehler).toBe('Home Assistant hat das nicht angenommen.');
		expect(await eintraege()).toEqual([]);
	});
	it('reißt die Leitung nach dem Auftrag ab, steht es trotzdem da, als nicht bestätigt', async () => {
		await bis(() => haus().leitung === 'ja');
		await zu();
		const auf = { id: 'lock.garagentuer', was: 'auf' };
		const { freigabe } = (await post(auf)).daten;
		// Das Spielhaus führt den Auftrag aus, kommt aber nicht mehr zum Antworten.
		const echt = s.aufrufe.push.bind(s.aufrufe);
		s.aufrufe.push = (...x) => (s.abreissen(), echt(...x));
		const r = await post({ ...auf, beweis: iphone.zustimmen(freigabe) });
		s.aufrufe.push = echt;
		expect(r).toMatchObject({ status: 502, daten: { fehler: 'Home Assistant hat nicht mehr geantwortet. Sieh nach, ob es trotzdem geklappt hat.' } });
		expect(await eintraege()).toEqual(['Garagentür: Aufschließen angefordert, nicht bestätigt']);
		await bis(() => haus().leitung === 'ja', 8000);
		// Wie es ausging, meldet das Schloss danach.
		await bis(async () => (await eintraege())[0] === 'Garagentür aufgeschlossen');
	});
	it('klappt es, steht es einfach da; ging es gar nicht erst hinaus, steht nichts da', async () => {
		await zu();
		expect((await oeffnen('lock.garagentuer')).status).toBe(200);
		await bis(async () => (await eintraege()).join() === 'Garagentür aufgeschlossen');
		await db.delete(protokoll);
		const { freigabe } = (await post({ id: 'lock.garagentuer', was: 'auf' })).daten;
		// Die Leitung geht gerade erst zu. Schon das zählt als weg.
		haus_beenden();
		expect(noetig).toThrow('gerade nicht erreichbar');
		const r = await post({ id: 'lock.garagentuer', was: 'auf', beweis: iphone.zustimmen(freigabe) });
		expect(r.status).toBe(503);
		expect(await eintraege()).toEqual([]);
		await verbinden();
		await bis(() => haus().leitung === 'ja', 8000);
	});
});

describe('Unmögliche Zeiten', () => {
	it('beenden Hus nicht', async () => {
		const ungefangen: unknown[] = [];
		const merken = (e: unknown) => void ungefangen.push(e);
		process.on('uncaughtException', merken);
		for (const seit of [1e15, -1]) {
			s.setzen('binary_sensor.haustuer', 'on', {}, seit);
			await new Promise((f) => setTimeout(f, 90));
			expect((await rufen('GET', '/api/v1/haus', { kopf: { authorization: `Bearer ${key}` }, herkunft: null })).daten.offen.find((x: { id: string }) => x.id === 'binary_sensor.haustuer')?.seit ?? null, String(seit)).toBeNull();
			s.setzen('binary_sensor.haustuer', 'off');
			await new Promise((f) => setTimeout(f, 90));
		}
		process.off('uncaughtException', merken);
		expect(ungefangen).toEqual([]);
	});
});

describe('Ein falsches Home Assistant', () => {
	it.each(['kein JSON', 'null', '42', '{"type":"event","id":1,"event":null}', '[]'])('schickt %s, und Hus läuft weiter', async (unsinn) => {
		const ungefangen: unknown[] = [];
		const merken = (e: unknown) => void ungefangen.push(e);
		process.on('unhandledRejection', merken);
		process.on('uncaughtException', merken);
		let gesprochen = 0;
		offene_haeuser.set('9', { annehmen: (ws) => (gesprochen++, ws.send(unsinn), ws.send(unsinn)) });
		await db.update(zugang).set({ url: 'http://127.0.0.1:9' }).where(eq(zugang.dienst, 'home_assistant'));
		await verbinden();
		await bis(() => gesprochen > 0);
		await new Promise((f) => setTimeout(f, 50));
		expect(ungefangen).toEqual([]);
		expect((await rufen('GET', '/gesundheit')).status).toBe(200);
		process.off('unhandledRejection', merken);
		process.off('uncaughtException', merken);
		haus_beenden();
		offene_haeuser.delete('9');
	});
});
