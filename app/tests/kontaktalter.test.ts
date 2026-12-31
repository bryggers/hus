/** Eine geschlossene Tür ist etwas anderes als eine Tür, von der seit Tagen nichts mehr kommt. */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { handgriffe } from '#lib/handgriffe';
import { meldezeit } from '#lib/server/ha/meldepause';
import { meldungen, standsatz } from '#lib/jetzt';
import { db } from '#lib/server/db';
import { zugang } from '#lib/server/db/schema';
import { geraet_anpassen } from '#lib/server/anpassen';
import { haus, haus_beenden, jetzt_s, kontakte_pruefen, neu_einlesen, verbinden } from '#lib/server/haus';
import { planen } from '#lib/server/plan';
import { haus_json } from '#lib/server/uebersicht';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren } from './hilfe';

const TAG = 86_400;
const TUER = 'binary_sensor.garagentuer';
const LADEN = 'cover.rollladen_1';
const SCHLOSS = 'lock.garagentuer';
const g = (id: string) => haus().geraete[id];
const warnungen = () => meldungen(haus(), new Date(), 14).filter((m) => m.symbol === 'warnung');
const iso = (sekunden: number) => new Date(sekunden * 1000).toISOString();
let s: Spielhaus;
gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	await leeren();
	s = await spielhaus({ tempo: 0.02 });
	s.setzen('sensor.terrassentuer_2', 'closed');
	s.setzen('binary_sensor.terrassentuer_2', 'off');
	s.setzen('binary_sensor.badtuer', 'off');
	s.setzen('cover.garagentor', 'closed', { current_position: 0 });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	for (const id of [LADEN, SCHLOSS]) await geraet_anpassen(id, { tuer: TUER }, async () => {});
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	vi.restoreAllMocks();
});

it('fragt nach, bevor die Türzuordnung entfällt oder Hus einem älteren Stand vertraut', async () => {
	const nein = async () => { throw new Error('nicht bestätigt'); };
	await expect(geraet_anpassen(LADEN, { tuer: null }, nein)).rejects.toThrow('nicht bestätigt');
	await expect(geraet_anpassen(TUER, { meldetage: 7 }, nein)).rejects.toThrow('nicht bestätigt');
	await expect(geraet_anpassen(TUER, { meldetage: 0 }, nein)).rejects.toThrow('nicht bestätigt');
	expect(g(LADEN).tuer).toBe(TUER);
});

it('verwirft Zeitstempel ohne Zeitzone, fehlerhafte Werte und Zeiten aus der Zukunft', () => {
	const jetzt = jetzt_s();
	for (const wert of [iso(jetzt - TAG).slice(0, -1), 'unavailable', 0, 'NaN', iso(jetzt + TAG)]) expect(meldezeit(wert, jetzt), String(wert)).toBeUndefined();
});

it('ein altes „zu“ ohne Meldezeit oder mit einer frischen Meldung genügt für keine Warnung', async () => {
	s.setzen(TUER, 'off', {}, jetzt_s() - 10 * TAG);
	await neu_einlesen();
	expect(g(TUER).stand).toBe('zu');
	s.zustand(TUER)!.last_reported = iso(jetzt_s() - 3 * TAG + 60);
	await neu_einlesen();
	expect(g(TUER).stand).toBe('zu');
	expect(warnungen()).toEqual([]);
});

it('fragt auch ohne Zustandswechsel nach, bevor die Frist eine Warnung auslöst', async () => {
	const um = jetzt_s();
	s.zustand(TUER)!.last_reported = iso(um);
	await neu_einlesen();
	vi.setSystemTime(Date.now() + 3 * TAG * 1000);
	expect(g(TUER).weg).toBe(false);
	await kontakte_pruefen();
	expect(g(TUER).ueberfaellig).toBe(um);
	s.zustand(TUER)!.last_reported = iso(jetzt_s());
	await kontakte_pruefen();
	expect(g(TUER).stand).toBe('zu');
});

it('warnt auch dann rechtzeitig, wenn nur das Gerät seine Meldezeit nennt', async () => {
	const um = jetzt_s();
	s.setzen(TUER, 'off', { last_seen: um });
	await neu_einlesen();
	vi.setSystemTime(Date.now() + 3 * TAG * 1000);
	await kontakte_pruefen();
	expect(g(TUER).ueberfaellig).toBe(um);
	s.setzen(TUER, 'off', { last_seen: undefined });
	await bis(() => !g(TUER).weg);
});

it('eine überfällige Meldung fällt an Tür, Riegel und Rollladen auf. Eine erneute Meldung von „zu“ genügt', async () => {
	vi.setSystemTime(Date.now() + 4 * TAG * 1000);
	const um = jetzt_s() - 3 * TAG;
	s.zustand(TUER)!.seit = um - TAG;
	s.zustand(TUER)!.last_reported = iso(um);
	await neu_einlesen();
	expect(g(TUER)).toMatchObject({ weg: true, stand: null, ueberfaellig: um });
	expect(warnungen().filter((m) => m.titel === g(TUER).lang)).toHaveLength(1);
	expect(standsatz(haus()).some((t) => t.art === 'gut')).toBe(false);
	expect(haus_json(haus()).alles_zu).toBeNull();
	expect(haus_json(haus()).stumm.map((x) => x.id)).toContain(TUER);
	expect(handgriffe({ ...g(SCHLOSS), zu: false }, { darf: true, darf_auf: true })).toEqual([]);
	expect(() => planen(haus(), 'alles', { id: SCHLOSS, was: 'ab' })).toThrow(/meldet sich nicht/);
	const alle = planen(haus(), 'alles', { id: 'raum:wohnzimmer', was: 'pos', wert: 0 });
	expect(alle.ausgelassen).toContainEqual(expect.objectContaining({ id: LADEN, grund: 'tuer_stumm' }));
	expect(alle.rufe.flatMap((r) => r.ziel)).not.toContain(LADEN);
	s.zustand(TUER)!.last_reported = iso(jetzt_s());
	await kontakte_pruefen();
	expect(g(TUER)).toMatchObject({ weg: false, stand: 'zu' });
	expect(g(SCHLOSS).kontakt?.stand).toBe('zu');
	expect(warnungen()).toEqual([]);
	expect(haus_json(haus()).alles_zu).toBe(true);
});

it('eine echte Zustandsänderung kommt sofort an, auch während die Meldung überfällig ist', async () => {
	vi.setSystemTime(Date.now() + 9 * TAG * 1000);
	s.zustand(TUER)!.seit = jetzt_s() - 8 * TAG;
	s.zustand(TUER)!.last_reported = iso(jetzt_s() - 4 * TAG);
	await neu_einlesen();
	expect(g(TUER).weg).toBe(true);
	s.setzen(TUER, 'on');
	await bis(() => g(TUER).stand === 'offen');
	expect(warnungen()).toEqual([]);
	expect(() => planen(haus(), 'alles', { id: LADEN, was: 'pos', wert: 0 })).toThrow(/steht offen/);
	s.setzen(TUER, 'off');
	await bis(() => g(TUER).stand === 'zu');
});

it('ein altes „offen“ hält den Rollladen auch einzeln oben', async () => {
	s.setzen(TUER, 'on', { last_seen: jetzt_s() - 4 * TAG });
	await bis(() => !!g(TUER).ueberfaellig);
	expect(g(TUER).stand).toBe('offen');
	expect(() => planen(haus(), 'alles', { id: LADEN, was: 'pos', wert: 0 })).toThrow(/steht offen/);
	s.setzen(TUER, 'off', { last_seen: jetzt_s() });
	await bis(() => g(TUER).stand === 'zu');
});

it('das letzte Funksignal geht vor der Meldung in Home Assistant. Die Frist lässt sich je Kontakt ändern', async () => {
	const um = jetzt_s() - 5 * TAG;
	s.setzen(TUER, 'off', { last_seen: um * 1000 });
	s.zustand(TUER)!.last_reported = iso(jetzt_s());
	await neu_einlesen();
	expect(g(TUER).ueberfaellig).toBe(um);
	const frist = (meldetage: number) => geraet_anpassen(TUER, { meldetage }, async () => {});
	await frist(7);
	expect(g(TUER).stand).toBe('zu');
	expect(g(LADEN).kontakt?.stand).toBe('zu');
	await frist(1);
	expect(g(SCHLOSS).kontakt?.stand).toBeNull();
	await frist(0);
	expect(g(TUER).stand).toBe('zu');
	await expect(frist(-1)).rejects.toThrow();
	await frist(3);
	s.setzen(TUER, 'off', { last_seen: iso(jetzt_s()) });
	await bis(() => !g(TUER).weg);
});

it('ein eigener Sensor am selben Gerät meldet das letzte Lebenszeichen auch für den doppelten Griff', async () => {
	const id = 'sensor.fenster_ida';
	const zuletzt = 'sensor.griff_last_seen';
	const um = jetzt_s() - 6 * TAG;
	s.dazu(zuletzt, iso(um), { device_class: 'timestamp' }, 'ida', 'mqtt', 'd_fenster_ida');
	await neu_einlesen();
	expect(g(id)).toMatchObject({ weg: true, stand: null, ueberfaellig: um });
	expect(g('sensor.fenster_emil').stand).toBe('zu');
	s.setzen(zuletzt, iso(jetzt_s()));
	await bis(() => g(id).stand === 'zu');
	expect(g(id).ueberfaellig).toBeUndefined();
});

it('ein neuer Bericht eines doppelt gemeldeten Griffs genügt, ein anderer Fensterflügel zählt für sich', async () => {
	const alt = jetzt_s() - 6 * TAG;
	s.zustand('sensor.fenster_emil')!.seit = alt;
	s.zustand('sensor.fenster_emil')!.last_reported = iso(alt);
	s.zustand('binary_sensor.fenster_emil')!.last_reported = iso(jetzt_s());
	const links = 'binary_sensor.fluegel_links';
	const rechts = 'binary_sensor.fluegel_rechts';
	const beide = 'binary_sensor.fluegel';
	for (const id of [links, rechts]) s.dazu(id, 'off', { device_class: 'window', friendly_name: id }, 'flur');
	s.dazu(beide, 'off', { device_class: 'window', entity_id: [links, rechts] }, 'flur');
	s.zustand(links)!.seit = alt;
	s.zustand(links)!.last_reported = iso(alt);
	await neu_einlesen();
	expect(g('sensor.fenster_emil').stand).toBe('zu');
	expect(g(beide)).toMatchObject({ weg: true, stand: null, ueberfaellig: alt });
	s.setzen(rechts, 'tilted');
	await neu_einlesen();
	expect(g(beide).stand).toBe('gekippt');
	s.setzen(rechts, 'on');
	await bis(() => g(beide).stand === 'offen');
	expect(haus_json(haus()).alles_zu).toBe(false);
});
