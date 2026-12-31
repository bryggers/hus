/**
 * Was am ganzen Haus schiefgehen kann, ohne dass es jemand merkt: Meldungen, die mitten
 * ins Einlesen fallen, Entities, die verschwinden oder anders heißen, ein zweiter Zugang
 * und Unlesbares in der Datenbank. Danach stimmt, was Hus zeigt, oder es sagt, dass es
 * das nicht weiß.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import einrichtung from '../werkzeuge/spielhaus.json';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { ablauf, einstellung, geraet, raum, zugang } from '#lib/server/db/schema';
import { TAKT } from '#lib/server/ha/leitung';
import { bald_neu_einlesen, gibt_einlass, haus, haus_beenden, kalender_holen, neu_bauen, neu_einlesen, stromquellen, verbinden, vorhersage_holen } from '#lib/server/haus';
import { geraet_anpassen } from '#lib/server/anpassen';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { gestellte_zeit, um } from './gestellte_zeit';
import { bis, leeren, mithoeren, person, rufen } from './hilfe';

const sonst = { ...TAKT };
let s: Spielhaus;
let sitzung: string;
let key: string;
const g = (id: string) => haus().geraete[id];
const warten = (ms: number) => new Promise((f) => setTimeout(f, ms));
const post = (body: unknown) => rufen('POST', '/schalten', { cookies: { hus_sitzung: sitzung }, body });
const api = async (weg: string) => (await rufen('GET', `/api/v1${weg}`, { kopf: { authorization: `Bearer ${key}` }, herkunft: null })).daten;
const seite = async () => mithoeren((await rufen('GET', '/live', { cookies: { hus_sitzung: sitzung } })).antwort);
/** Solange `tun` läuft, scheitert jede Abfrage dieser Tabelle, als wäre die Datenbank gerade weg. */
const ohne_tabelle = async (name: string, tun: () => Promise<unknown>) => {
	await db.execute(sql.raw(`alter table ${name} rename to ${name}_weg`));
	try {
		await tun();
	} finally {
		await db.execute(sql.raw(`alter table ${name}_weg rename to ${name}`));
	}
};
/** Ohne Zeiten und den Strom, der ständig läuft: das Haus, wie es dasteht. */
const stand = () => JSON.stringify(Object.values(haus().geraete).map(({ seit: _, ...x }) => x).sort((a, b) => a.id.localeCompare(b.id)));

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	// Ein harter Abriss fällt am Mac erst beim nächsten Senden auf.
	Object.assign(TAKT, { puls: 300 });
	await leeren();
	const anna = await person('Anna');
	sitzung = (await sitzung_anlegen(anna.id)).id;
	key = (await schluessel_anlegen({ name: 'Skript', bereich: 'haushalt', von: anna.id })).klartext;
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	Object.assign(TAKT, sonst);
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
/** Jeder Test fängt mit demselben Haus an, auch wenn der davor es kaputt gemacht hat. */
beforeEach(async () => {
	haus_beenden();
	await s?.schliessen();
	s = await spielhaus({ tempo: 0.02, zeit: 'weg' });
	for (const t of [zugang, einstellung, raum, geraet, ablauf]) await db.delete(t);
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	for (const [id, w] of Object.entries(einrichtung.raeume)) await db.insert(raum).values({ id, ...w });
	for (const [id, w] of Object.entries(einrichtung.geraete)) await db.insert(geraet).values({ id, ...w } as typeof geraet.$inferInsert);
	for (const w of einrichtung.ablaeufe) await db.insert(ablauf).values(w as typeof ablauf.$inferInsert);
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	// Den Kalender holt Hus erst danach. Käme der Aufruf in einen Test hinein, zählte der ihn mit.
	await bis(() => s.aufrufe.some((a) => a.domain === 'calendar'));
	s.aufrufe.length = 0;
});

describe('Während Hus nachliest, seit wann etwas gilt,', () => {
	it('fällt ein Kontakt aus: Er steht danach nicht wieder als „zu“ da', async () => {
		// So sieht es aus, wenn alles zusammen hochfährt: Dort gilt jeder Zustand erst seit eben, und Hus weiß es nicht besser.
		s.dazu('binary_sensor.kellertuer', 'off', { friendly_name: 'Kellertür', device_class: 'door' }, 'keller');
		s.stoerung.bei = { frage: 'history/history_during_period', tun: () => s.setzen('binary_sensor.kellertuer', 'unavailable') };
		s.neustart();
		await bis(() => haus().leitung === 'getrennt');
		await bis(() => haus().leitung === 'ja' && s.stoerung.bei === null, 6000);
		await warten(200);
		expect(g('binary_sensor.kellertuer')).toMatchObject({ weg: true, stand: null });
		expect((await api('/haus')).stumm.map((x: { id: string }) => x.id)).toContain('binary_sensor.kellertuer');
		s.setzen('binary_sensor.kellertuer', 'off');
		await bis(() => g('binary_sensor.kellertuer').stand === 'zu');
	});
	it('geht eine Tür auf, in derselben Sekunde, in der alles losging: Sie steht danach offen, und nicht seit gestern', async () => {
		s.dazu('binary_sensor.kellerluke', 'off', { friendly_name: 'Kellerluke', device_class: 'door' }, 'keller');
		s.neustart();
		const seit = s.zustand('binary_sensor.kellerluke')!.seit;
		s.stoerung.bei = { frage: 'history/history_during_period', tun: () => s.setzen('binary_sensor.kellerluke', 'on', {}, seit) };
		await bis(() => haus().leitung === 'getrennt');
		await bis(() => haus().leitung === 'ja' && s.stoerung.bei === null, 6000);
		await bis(() => g('binary_sensor.kellerluke')?.stand === 'offen');
		expect(g('binary_sensor.kellerluke')).toMatchObject({ stand: 'offen', seit: Math.floor(seit) });
	});
});

describe('Offene Seiten', () => {
	it('erfahren auch dann, dass Hus nichts mehr weiß, wenn jemand einen anderen Zugang einträgt, der nicht zustande kommt', async () => {
		const l = await seite();
		const p = mithoeren((await rufen('GET', '/api/v1/ereignisse', { kopf: { authorization: `Bearer ${key}` }, herkunft: null })).antwort);
		await bis(() => l.von('haus').length > 0);
		expect(l.von('haus')[0].leitung).toBe('ja');
		// Dort ist niemand.
		await db.update(zugang).set({ url: 'http://127.0.0.1:9' });
		await verbinden();
		await warten(300);
		expect(l.von('aenderung').map((x) => x.leitung)).toContain('getrennt');
		expect(p.von('haus').length).toBeGreaterThan(0);
		await Promise.all([l.schliessen(), p.schliessen()]);
	});
	it('bekommen Name und Angaben, wie sie jetzt sind, nicht wie vor einer Änderung in den Einstellungen', async () => {
		const l = await seite();
		await bis(() => l.von('haus').length > 0);
		s.setzen('light.stehlampe', 'on', { brightness: 77 });
		await bis(() => g('light.stehlampe').hell === 30);
		await db.insert(geraet).values({ id: 'light.stehlampe', name: 'Leselampe' });
		await neu_bauen();
		await warten(200);
		const zuletzt = l.ereignisse.flatMap((e) => (e.art === 'haus' ? [e.daten.geraete['light.stehlampe']] : e.art === 'aenderung' ? (e.daten.geraete ?? []).filter((x: { id: string }) => x.id === 'light.stehlampe') : [])).at(-1);
		expect(zuletzt.name).toBe('Leselampe');
		await l.schliessen();
	});
	it('zeigen den letzten Stand des Stroms, auch wenn danach lange nichts mehr kommt', async () => {
		const l = await seite();
		await bis(() => l.von('haus').length > 0);
		// Der Zähler im Spielhaus läuft weiter; hier zählt nur, dass die zweite Meldung nicht liegen bleibt.
		const da = () => l.von('aenderung').filter((x) => x.leistung).map((x) => x.leistung.sonne);
		await bis(() => da().length > 0, 5000);
		await warten(300);
		s.setzen('sensor.pv_leistung', '4321');
		await bis(() => haus().leistung!.sonne === 4321);
		s.zaehler_anhalten();
		await bis(() => da().at(-1) === 4321, 3000);
		await l.schliessen();
	});
});

describe('Zwei auf einmal', () => {
	it('verbinden Hus nur einmal: Sonst redeten zwei Häuser durcheinander', async () => {
		await Promise.all([verbinden(), verbinden(), verbinden()]);
		await bis(() => haus().leitung === 'ja');
		await warten(300);
		expect(s.zaehlen()).toEqual({ verbindungen: 1, abos: 1 });
	});
	it('bauen das Haus nacheinander und lassen keine alten Zuhörer zurück', async () => {
		await Promise.all([neu_bauen(), neu_bauen(), neu_einlesen(), neu_bauen()]);
		await warten(100);
		expect(s.zaehlen().abos).toBe(1);
	});
});

describe('Neu einlesen', () => {
	it('gelingt es einmal nicht, versucht Hus es noch einmal: Sonst bliebe ein neues Tor ein Rollladen', { timeout: 20_000 }, async () => {
		s.stoerung.bei = {
			frage: 'config/entity_registry/list',
			tun: () => {
				throw new Error('gerade nicht');
			}
		};
		s.setzen('cover.rollladen_4', 'closed', { device_class: 'garage' });
		await bis(() => s.stoerung.bei === null, 5000);
		await bis(() => g('cover.rollladen_4').art === 'tor', 8000);
	});
	it('was sich ändert, während Hus sich gerade verbindet, geht nicht verloren', { timeout: 20_000 }, async () => {
		// Home Assistant fährt hoch, und noch eine Lampe meldet sich an, wenn Hus das Register schon hat.
		s.stoerung.bei = { frage: 'energy/get_prefs', tun: () => s.dazu('light.nachzuegler', 'on', { friendly_name: 'Nachzügler' }, 'kueche') };
		s.abreissen();
		await bis(() => haus().leitung === 'getrennt');
		await bis(() => haus().leitung === 'ja', 6000);
		await bis(() => !!g('light.nachzuegler'), 6000);
		s.entfernen('light.nachzuegler');
		await bis(() => !g('light.nachzuegler'), 6000);
	});
	it('was in Home Assistant nur in der YAML steht, verschwindet dort beim Neuladen kurz, und Hus findet es wieder', { timeout: 20_000 }, async () => {
		const tuer = ['binary_sensor.gartentuer', { friendly_name: 'Gartentür', device_class: 'door' }] as const;
		const lampe = ['light.laube', { friendly_name: 'Laube' }] as const;
		s.dazu(tuer[0], 'off', tuer[1]);
		s.dazu(lampe[0], 'off', lampe[1]);
		await db.insert(geraet).values({ id: lampe[0], raum: 'garten' });
		await neu_einlesen();
		expect([g(tuer[0])?.stand, g(lampe[0])?.an]).toEqual(['zu', false]);
		s.entfernen(tuer[0]);
		s.entfernen(lampe[0]);
		await bis(() => g(tuer[0]).weg);
		// Genau jetzt liest Hus neu ein, aus einem anderen Grund.
		await neu_einlesen();
		expect(g(tuer[0])).toBeUndefined();
		// Und noch einmal: Hus vergisst sie auch dann nicht.
		await neu_einlesen();
		s.dazu(tuer[0], 'on', tuer[1]);
		await bis(() => g(tuer[0])?.stand === 'offen', 6000);
		// Für sich: Kämen beide zugleich, holte das eine das andere mit zurück.
		s.dazu(lampe[0], 'on', lampe[1]);
		await bis(() => g(lampe[0])?.an === true, 6000);
		expect((await api('/haus')).alles_zu).toBe(false);
	});
	it('was jemand eingerichtet hat und dort beim Verbinden noch fehlt, ist da, sobald es kommt', { timeout: 20_000 }, async () => {
		await db.insert(geraet).values({ id: 'switch.spaeter', sichtbar: true });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		expect(g('switch.spaeter')).toBeUndefined();
		s.dazu('switch.spaeter', 'on', { friendly_name: 'Später' });
		await bis(() => g('switch.spaeter')?.an === true, 6000);
	});
	it('was verschwindet, meldet sich nicht; was anders heißt, ist gleich wieder da', { timeout: 20_000 }, async () => {
		// Sonst wüsste es der Kontakt am selben Griff.
		s.setzen('binary_sensor.fenster_emil', 'unavailable');
		s.umbenennen('sensor.fenster_emil', 'sensor.fenster_emil_neu');
		s.setzen('sensor.fenster_emil_neu', 'open');
		await bis(() => g('sensor.fenster_emil')?.weg);
		expect((await api('/haus')).alles_zu).not.toBe(true);
		await bis(() => g('sensor.fenster_emil_neu')?.stand === 'offen', 6000);
		expect(g('sensor.fenster_emil')).toBeUndefined();
	});
});

describe('Lehnt Home Assistant das neue Zuhören ab,', () => {
	const ablehnen = () => {
		s.stoerung.bei = {
			frage: 'subscribe_entities',
			tun: () => {
				throw new Error('gerade nicht');
			}
		};
	};
	it('hört Hus weiter auf das alte: Sonst stünde da für immer „zu“, was längst offen ist', async () => {
		expect(g('sensor.fenster_emil').stand).toBe('zu');
		ablehnen();
		await expect(neu_bauen()).rejects.toThrow('gerade nicht');
		s.setzen('sensor.fenster_emil', 'open');
		await bis(() => g('sensor.fenster_emil').stand === 'offen');
	});
	it('versucht Hus es gleich noch einmal: Auf das, was neu dazukam, hörte sonst niemand', { timeout: 20_000 }, async () => {
		s.dazu('binary_sensor.kellertuer', 'off', { friendly_name: 'Kellertür', device_class: 'door' });
		ablehnen();
		await expect(neu_einlesen()).rejects.toThrow('gerade nicht');
		expect(g('binary_sensor.kellertuer').stand).toBe('zu');
		s.setzen('binary_sensor.kellertuer', 'on');
		await bis(() => g('binary_sensor.kellertuer').stand === 'offen', 6000);
		await bis(() => s.zaehlen().abos === 1);
	});
});

describe('Fährt Home Assistant noch hoch,', () => {
	it('macht eine Änderung in den Einstellungen aus dem halben Haus kein ganzes: Was dort noch fehlt, stünde sonst da wie vorher, als „zu“', { timeout: 20_000 }, async () => {
		expect(g('sensor.fenster_emil').stand).toBe('zu');
		s.stoerung.startet = true;
		s.neustart();
		await bis(() => haus().leitung === 'startet', 6000);
		// Die Integration dieses Fensters ist noch nicht so weit, und inzwischen steht es offen.
		const da = s.zustand('sensor.fenster_emil')!;
		s.entfernen('sensor.fenster_emil');
		await geraet_anpassen('scene.hell', { name: 'Ganz hell' }, async () => {});
		expect(haus().leitung).toBe('startet');
		expect((await api('/haus')).alles_zu).not.toBe(true);
		s.dazu('sensor.fenster_emil', 'open', da.attributes, 'emil');
		s.stoerung.startet = false;
		await bis(() => haus().leitung === 'ja', 8000);
		expect(g('sensor.fenster_emil').stand).toBe('offen');
		// Und was eben gespeichert wurde, gilt.
		expect(g('scene.hell').name).toBe('Ganz hell');
	});
});

describe('Geht die Datenbank weg,', () => {
	it('gerade, wenn jemand einen anderen Zugang einträgt, sagt Hus, dass es nichts mehr weiß', async () => {
		await ohne_tabelle('ablauf', () => expect(verbinden()).rejects.toThrow());
		expect(haus().leitung).toBe('getrennt');
		expect((await api('/haus')).alles_zu).not.toBe(true);
		// Beim nächsten Mal geht es.
		await verbinden();
		await bis(() => haus().leitung === 'ja', 3000);
	});
	it('gleich nachdem „Nur mit Face ID“ gespeichert ist, gilt es trotzdem bald', { timeout: 20_000 }, async () => {
		expect(gibt_einlass('scene.hell')).toBe(false);
		await ohne_tabelle('ablauf', () => expect(geraet_anpassen('scene.hell', { freigabe: true }, async () => {})).rejects.toThrow());
		expect(await db.select().from(geraet).then((l) => l.find((x) => x.id === 'scene.hell')?.angaben?.freigabe)).toBe(true);
		await bis(() => gibt_einlass('scene.hell'), 6000);
	});
});

describe('Eine Gruppe, zu der eben ein Tor kam,', () => {
	it('schickt „herunter“ nicht an das geschlossene Tor: Manche Antriebe führen damit auf', { timeout: 20_000 }, async () => {
		s.setzen('cover.rollladen_1', 'open', { entity_id: ['cover.rollladen_2', 'cover.garagentor'], device_class: undefined, current_position: 100 });
		s.setzen('cover.rollladen_2', 'open', { current_position: 100 });
		// Noch kein neues Einlesen: Hus hält sie für einen Rollladen.
		await bis(() => gibt_einlass('cover.rollladen_1'), 2000);
		expect(g('cover.rollladen_1').art).toBe('rollladen');
		expect(g('cover.garagentor').stand).toBe('zu');
		expect((await post({ id: 'cover.rollladen_1', was: 'pos', wert: 0 })).status).toBe(200);
		expect((await post({ id: 'cover.rollladen_1', was: 'stopp' })).status).toBe(200);
		expect(s.aufrufe.map((x) => [x.service, x.ziel])).toEqual([['close_cover', ['cover.rollladen_2']], ['stop_cover', ['cover.rollladen_2']]]);
	});
	it('und auch nicht an eins, das sich nicht meldet: Vielleicht ist es zu', { timeout: 20_000 }, async () => {
		s.setzen('cover.garagentor', 'unavailable');
		s.setzen('cover.rollladen_1', 'open', { entity_id: ['cover.rollladen_2', 'cover.garagentor'], device_class: undefined, current_position: 100 });
		s.setzen('cover.rollladen_2', 'open', { current_position: 100 });
		await bis(() => gibt_einlass('cover.rollladen_1') && g('cover.garagentor').weg, 2000);
		expect(g('cover.rollladen_1').art).toBe('rollladen');
		expect((await post({ id: 'cover.rollladen_1', was: 'pos', wert: 0 })).status).toBe(200);
		expect(s.aufrufe.map((x) => [x.service, x.ziel])).toEqual([['close_cover', ['cover.rollladen_2']]]);
	});
});

describe('Eine Gruppe aus Schaltern in einer Szene', () => {
	it('fällt auf, sobald der Türöffner dazukommt, auch wenn Hus die Gruppe nicht zeigt', { timeout: 20_000 }, async () => {
		await db.insert(geraet).values({ id: 'switch.stoerer', angaben: { freigabe: true } });
		s.dazu('switch.gruppe', 'off', { friendly_name: 'Gruppe', entity_id: ['switch.kaffeemaschine'] }, 'kueche');
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['switch.gruppe'] });
		await bis(() => s.zustand('scene.kino') !== undefined);
		await warten(3500);
		expect([g('switch.gruppe'), gibt_einlass('scene.kino')]).toEqual([undefined, false]);
		s.setzen('switch.gruppe', 'off', { entity_id: ['switch.kaffeemaschine', 'switch.stoerer'] });
		await bis(() => gibt_einlass('scene.kino'), 1500);
	});
	it('fällt auch in einer Untergruppe auf: Bis Hus neu eingelesen hat, geht weder „an“ noch „aus“ hinaus', { timeout: 20_000 }, async () => {
		await db.insert(geraet).values([{ id: 'switch.stoerer', angaben: { freigabe: true } }, { id: 'switch.aussen', sichtbar: true }]);
		s.dazu('switch.innen', 'off', { entity_id: ['switch.kaffeemaschine'] });
		s.dazu('switch.aussen', 'off', { friendly_name: 'Außen', entity_id: ['switch.innen'] });
		await neu_einlesen();
		s.setzen('switch.innen', 'off', { entity_id: ['switch.kaffeemaschine', 'switch.stoerer'] });
		await bis(() => gibt_einlass('switch.aussen'), 1500);
		for (const was of ['an', 'aus']) expect((await post({ id: 'switch.aussen', was })).status, was).toBe(409);
		expect(s.aufrufe.filter((x) => x.domain === 'homeassistant')).toEqual([]);
	});
});

describe('Kalender', () => {
	it('einer, den Home Assistant nicht lesen kann, hält die anderen nicht auf', { timeout: 20_000 }, async () => {
		s.dazu('calendar.kaputt', 'off', { friendly_name: 'Kaputt' }, null);
		await db.insert(geraet).values({ id: 'calendar.kaputt', sichtbar: true });
		await neu_einlesen();
		expect(g('calendar.kaputt')).toBeTruthy();
		s.kaputt.add('calendar.kaputt');
		s.termine['calendar.muell'] = [{ start: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10), summary: 'Papier' }];
		await kalender_holen();
		expect(g('calendar.muell').text).toBe('Papier');
	});
});

describe('In der Nacht vor der Zeitumstellung', () => {
	// Der Sonntag hat nur 23 Stunden: 24 Stunden nach halb zwölf ist es schon Montag.
	um('2027-03-27T23:30:00+01:00');
	it('steht für morgen, was morgen ist, im Kalender und bei der Sonne', async () => {
		s.termine['calendar.muell'] = [{ start: '2027-03-28', summary: 'Osterfeuer' }, { start: '2027-03-29', summary: 'Papier' }];
		await kalender_holen();
		expect(g('calendar.muell')).toMatchObject({ text: 'Osterfeuer', tag: '2027-03-28' });
		await vorhersage_holen();
		expect(haus().vorhersage).toEqual({ '2027-03-27': 2.3, '2027-03-28': 3.8 });
	});
	it('zählt bis mittags noch, was heute ist, danach nicht mehr; Uhrzeiten stören nicht', async () => {
		s.termine['calendar.muell'] = [{ start: '2027-03-28T07:00:00+02:00', summary: 'Biotonne' }, { start: '2027-03-28', summary: 'Papier' }, { start: '2027-04-02', summary: 'Restmüll' }];
		for (const [zeit, text] of [['2027-03-28T11:59:00+02:00', 'Papier und Biotonne'], ['2027-03-28T12:00:00+02:00', 'Restmüll'], ['2027-04-02T00:05:00+02:00', 'Restmüll'], ['2027-04-02T18:00:00+02:00', undefined]] as const) {
			vi.setSystemTime(new Date(zeit));
			await kalender_holen();
			expect(g('calendar.muell').text, zeit).toBe(text);
		}
	});
});

describe('Eine Kennung, die es in Home Assistant so nicht geben kann,', () => {
	// Dort steht in einer Liste, auf die Hus hören will, nur eine davon, und Home Assistant lehnt die ganze ab.
	it('steht im Energie-Dashboard, etwa die Statistik eines Stromanbieters: Der Rest des Hauses ist trotzdem da', async () => {
		s.energie.prefs = {
			energy_sources: [{ type: 'grid', stat_rate: 'anbieter:leistung', stat_energy_from: 'anbieter:bezug' }, { type: 'solar', stat_rate: 'sensor.pv_leistung', stat_energy_from: 'sensor.pv_energie' }],
			device_consumption: [{ stat_rate: 'anbieter:auto', name: 'Auto' }, { stat_rate: 'sensor.kaffee_leistung', name: 'Kaffee' }]
		};
		await verbinden();
		await bis(() => haus().leitung === 'ja', 3000);
		expect(Object.keys(haus().geraete).length).toBeGreaterThan(50);
		expect(stromquellen()).toMatchObject({ netz: [], sonne: ['sensor.pv_leistung'], verbraucher: [{ name: 'Kaffee' }] });
	});
	it('steht als Raumfühler oder hinter einem Ablauf in der Datenbank', async () => {
		await db.insert(raum).values({ id: 'ida', temperatur: 'sensor.ida__temperatur', feuchte: 'sensor.feuchte_' });
		await db.insert(ablauf).values({ id: 'x', name: 'X', titel: 'X', symbol: 'mond', entity: 'script.Nacht', pruefungen: [] });
		await verbinden();
		await bis(() => haus().leitung === 'ja', 3000);
		s.setzen('light.esstisch', 'on', { brightness: 255 });
		await bis(() => g('light.esstisch').hell === 100);
	});
	it('kommt über die Datei gar nicht erst hinein', async () => {
		for (const temperatur of ['sensor.ida__temperatur', 'sensor.ida_', 'sensor._ida', 'sensor_.ida', 'Sensor.ida', 'sensor.ida.temperatur', 'sensor.', '.ida']) {
			await expect(einrichtung_laden(JSON.stringify({ raeume: { ida: { temperatur } } })), temperatur).rejects.toThrow('passt so nicht');
		}
		await einrichtung_laden(JSON.stringify({ raeume: { ida: { temperatur: 'sensor.1_ida_2' } } }));
	});
});

describe('Unlesbares in der Datenbank, über die Kommandozeile hineingekommen,', () => {
	const setzen = (schluessel: string, wert: string) => db.insert(einstellung).values({ schluessel, wert }).onConflictDoUpdate({ target: einstellung.schluessel, set: { wert } });
	it.each([
		['strom', '{kaputt'], ['strom', 'null'], ['strom', '"netz"'], ['nur_zeigen', 'heizung'], ['nur_zeigen', '{}'], ['nur_zeigen', 'null'], ['rollladen_mitte', 'abc'], ['rollladen_mitte', '900'], ['grundriss', '7']
	])('%s = %s, lässt das Haus nicht verschwinden', async (name, wert) => {
		await setzen(name, wert);
		await verbinden();
		await bis(() => haus().leitung === 'ja', 3000);
		expect(Object.keys(haus().geraete).length).toBeGreaterThan(50);
		expect(haus().mitte).toBeGreaterThanOrEqual(0);
		expect(haus().mitte).toBeLessThanOrEqual(100);
	});
	it('weiß Hus nicht, was der Haushalt verboten hat, verbietet es lieber zu viel', async () => {
		await setzen('nur_zeigen', 'oeffnen');
		await neu_bauen();
		expect(haus().nur_zeigen).toEqual(['oeffnen', 'heizung', 'schalter', 'fernseher', 'musik']);
		expect((await post({ id: 'cover.garagentor', was: 'auf' })).daten.fehler).toContain('zeigt das hier nur an');
		await db.delete(einstellung);
		await neu_bauen();
		expect(haus().nur_zeigen).toEqual([]);
	});
	it.each([
		['Punkte, die keine Liste sind', { soll: 'zu' }], ['Geräte als Text', [{ soll: 'zu', text: 'Tor zu', ids: 'cover.garagentor' }]], ['ein leerer Punkt', [null]], ['Räume als Zahl', [{ soll: 'licht_aus', text: 'x', raeume: 5 }]]
	])('ein Ablauf mit %s fehlt, die anderen gehen weiter', async (_, pruefungen) => {
		const ungefangen: unknown[] = [];
		const merken = (e: unknown) => void ungefangen.push(e);
		process.on('uncaughtException', merken);
		await db.insert(ablauf).values({ id: 'kaputt', rang: 9, name: 'Kaputt', titel: 'Kaputt', symbol: 'mond', entity: 'script.gute_nacht', pruefungen: pruefungen as never });
		await verbinden();
		await bis(() => haus().leitung === 'ja', 3000);
		expect(haus().ablaeufe.map((a) => a.id)).toEqual(['gute-nacht']);
		s.starten('script.gute_nacht');
		await warten(1200);
		expect((await api('/ablaeufe')).ablaeufe).toHaveLength(1);
		process.off('uncaughtException', merken);
		expect(ungefangen).toEqual([]);
	});
});

describe('Ein Ablauf', () => {
	it('hängt nicht gleich nach dem Start, nur weil die Uhr von Home Assistant nachgeht', async () => {
		const e = mithoeren((await rufen('GET', '/api/v1/ereignisse', { kopf: { authorization: `Bearer ${key}` }, herkunft: null })).antwort);
		s.setzen('light.esstisch', 'on');
		await bis(() => g('light.esstisch').an === true);
		// Ein Taster startet ihn. Dort ist es zwei Minuten früher als hier.
		s.setzen('script.gute_nacht', 'on', { last_triggered: new Date(Date.now() - 120_000).toISOString() });
		await bis(() => e.von('ablauf').length > 0);
		await warten(1300);
		expect(e.von('ablauf').map((x) => x.stand)).toEqual(['gestartet']);
		expect(Math.abs(Date.parse(e.von('ablauf')[0].gestartet_am) - Date.now())).toBeLessThan(5000);
		await e.schliessen();
	});
});

describe('Nach allem', () => {
	it('steht dasselbe da, als hätte Hus eben erst eingelesen', { timeout: 20_000 }, async () => {
		bald_neu_einlesen();
		await warten(3300);
		const mitgehoert = stand();
		await neu_einlesen();
		expect(mitgehoert).toBe(stand());
	});
});
