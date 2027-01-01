/** Die Schnittstelle für Programme (docs/api.md): Schlüssel, Übersicht, Abläufe, Ereignisse, Verbund und Zahlen. */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import einrichtung from '../werkzeuge/spielhaus.json';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { schluessel_anlegen, schluessel_widerrufen, HOECHSTENS } from '#lib/server/api_schluessel';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { ablauf, apiSchluessel, geraet, protokoll, raum, zugang, type Benutzer } from '#lib/server/db/schema';
import { ereignis } from '#lib/server/ereignisse';
import { protokollieren } from '#lib/server/protokoll';
import { einstellung_setzen } from '#lib/server/einstellung';
import { abfuhren, haus, haus_beenden, kalender_holen, neu_bauen, neu_einlesen, noetig, verbinden, wetter, wetter_holen } from '#lib/server/haus';
import { person_entfernen, rolle_setzen } from '#lib/server/personen';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, mithoeren, person, rufen } from './hilfe';

let s: Spielhaus;
let anna: Benutzer;
let sitzung: string;
let voll: string;
let lesen: string;

const mit = (k: string) => ({ kopf: { authorization: `Bearer ${k}` }, herkunft: null });
const hole = async (weg: string, k = voll) => rufen('GET', `/api/v1${weg}`, mit(k));
const sende = async (weg: string, body: unknown = {}, k = voll, method = 'POST') => rufen(method, `/api/v1${weg}`, { ...mit(k), body });
const neuer_schluessel = async (bereich: 'haushalt' | 'lesen' = 'haushalt', von = anna.id, name = 'Home Assistant') => schluessel_anlegen({ name, bereich, von });

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ tempo: 0.02, zeit: 'abend', wetter: true });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	for (const [id, w] of Object.entries(einrichtung.raeume)) await db.insert(raum).values({ id, ...w });
	for (const [id, w] of Object.entries(einrichtung.geraete)) await db.insert(geraet).values({ id, ...w } as typeof geraet.$inferInsert);
	for (const w of einrichtung.ablaeufe) await db.insert(ablauf).values(w as typeof ablauf.$inferInsert);
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	// Den Müllkalender holt Hus erst danach. Käme der Aufruf in einen Test hinein, zählte der ihn mit.
	await bis(() => s.aufrufe.some((a) => a.domain === 'calendar'));
	anna = await person('Anna');
	sitzung = (await sitzung_anlegen(anna.id, null, null)).id;
	await einstellung_setzen('ha_namen', 'an');
	voll = (await neuer_schluessel()).klartext;
	lesen = (await neuer_schluessel('lesen')).klartext;
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
beforeEach(() => void (s.aufrufe.length = 0));

describe('Schlüssel', () => {
	it('öffnet nur die Schnittstelle, keine Seite und nichts von der Oberfläche', async () => {
		expect((await hole('/info')).status).toBe(200);
		expect((await rufen('GET', '/jetzt', mit(voll))).status).toBe(303);
		expect((await rufen('POST', '/schalten', { ...mit(voll), body: { id: 'haus', was: 'licht_aus' } })).status).toBe(403);
		expect((await rufen('GET', '/einstellungen/einrichtung', mit(voll))).status).toBe(303);
	});
	it('gespeichert ist nur der Hash', async () => {
		const [z] = await db.select().from(apiSchluessel).where(eq(apiSchluessel.name, 'Home Assistant'));
		expect(JSON.stringify(z)).not.toContain(voll.slice(8));
		expect(voll).toMatch(/^hus_[\w-]{32}$/);
	});
	it('falsch, leer oder widerrufen: 401', async () => {
		const k = await neuer_schluessel();
		expect((await hole('/info', k.klartext)).status).toBe(200);
		expect(await schluessel_widerrufen(k.id)).toBe(true);
		for (const x of [k.klartext, `hus_${'x'.repeat(32)}`, 'hus_', "hus_' or 1=1 --"]) expect((await hole('/info', x)).status, x).toBe(401);
		expect((await rufen('GET', '/api/v1/info', { herkunft: null })).status).toBe(401);
	});
	it('„nur lesen“ ändert nichts', async () => {
		expect((await hole('/haus', lesen)).status).toBe(200);
		for (const [weg, m] of [['/schalten', 'POST'], ['/ablaeufe/gute-nacht/starten', 'POST'], ['/verbund', 'POST'], ['/verbund/home_assistant', 'DELETE']]) expect((await sende(weg, {}, lesen, m)).status, weg).toBe(403);
		expect(s.aufrufe).toEqual([]);
	});
	it('eine Sitzung gilt hier nicht, auch nicht unter einem verkleideten Pfad', async () => {
		const kind = (await sitzung_anlegen((await person('Ida', { rolle: 'kind' })).id)).id;
		for (const hus_sitzung of [sitzung, kind]) {
			for (const weg of ['/api/v1/haus', '/api/v1/ereignisse', '/%61pi/v1/ereignisse', '/%6detrics']) expect((await rufen('GET', weg, { cookies: { hus_sitzung } })).status, weg).toBe(401);
			for (const weg of ['/api/v1/schalten', '/%61pi/v1/schalten', '/api/%761/schalten']) expect((await rufen('POST', weg, { cookies: { hus_sitzung }, body: { id: 'cover.garagentor', was: 'zu' } })).status, weg).toBe(401);
		}
		expect(s.aufrufe).toEqual([]);
		// Mit Schlüssel ist es derselbe Weg.
		expect((await rufen('GET', '/%61pi/v1/haus', mit(lesen))).status).toBe(200);
	});
	it('endet mit der Person, die ihn angelegt hat, und wenn sie zum Kind wird', async () => {
		const ben = await person('Ben');
		const k = await neuer_schluessel('haushalt', ben.id);
		await rolle_setzen(ben.id, 'kind', anna.id);
		expect((await hole('/info', k.klartext)).status).toBe(401);
		await rolle_setzen(ben.id, 'alles', anna.id);
		const k2 = await neuer_schluessel('haushalt', ben.id);
		await person_entfernen(ben.id, anna.id);
		expect((await hole('/info', k2.klartext)).status).toBe(401);
	});
	it('höchstens zwanzig', async () => {
		const angelegt: string[] = [];
		await expect(
			(async () => {
				for (;;) angelegt.push((await neuer_schluessel()).id);
			})()
		).rejects.toThrow(`Mehr als ${HOECHSTENS}`);
		for (const id of angelegt) await schluessel_widerrufen(id);
	});
});

describe('Übersicht', () => {
	it('nennt Offenes, Gekipptes und Lichter mit Namen, Innentüren nicht', async () => {
		const { daten } = await hole('/haus');
		expect(daten).toMatchObject({ stand: 'verbunden', alles_zu: false, abgeschlossen: false });
		expect(daten.offen).toEqual([expect.objectContaining({ id: 'sensor.fenster_ida', name: 'Fenster Ida', art: 'fenster', stand: 'gekippt', raum: 'Ida' })]);
		expect(daten.offen[0].seit).toMatch(/^\d{4}-.*Z$/);
		expect(daten.schloesser).toEqual([expect.objectContaining({ name: 'Garagentür', stand: 'offen' })]);
		expect(daten.zahlen).toMatchObject({ offen: 1, gekippt: 1, lichter_an: daten.lichter.length });
	});
	it('was sich nicht meldet, steht mit derselben Art da wie Offenes, und ob es eine Innentür ist', async () => {
		// Griff und Kontakt hängen am selben Gerät. Fiele nur einer aus, wüsste es der andere.
		for (const id of ['sensor.fenster_emil', 'binary_sensor.fenster_emil']) if (s.zustand(id)) s.setzen(id, 'unavailable');
		await bis(() => haus().geraete['sensor.fenster_emil'].weg);
		const { stumm } = (await hole('/haus')).daten;
		expect(stumm.find((x: { id: string }) => x.id === 'sensor.fenster_emil')).toMatchObject({ art: 'fenster', innen: false });
		s.setzen('sensor.fenster_emil', 'closed');
		if (s.zustand('binary_sensor.fenster_emil')) s.setzen('binary_sensor.fenster_emil', 'off');
	});
	it('info nennt Instanz und Bereich, die Instanz bleibt gleich', async () => {
		const a = (await hole('/info')).daten;
		expect(a).toMatchObject({ app: 'hus', bereich: 'haushalt', ha_pfad: null, funktionen: { home_assistant: true, schalten: true, oidc: false } });
		expect((await hole('/info', lesen)).daten).toMatchObject({ instanz_id: a.instanz_id, bereich: 'lesen' });
	});
});

it('meldet eine verstrichene Endzeit auch ohne neue Nachricht der Waschmaschine', async () => {
	const id = 'binary_sensor.waschmaschine';
	const ende = 'sensor.waschende';
	const bis_um = new Date(Math.ceil((Date.now() + 5000) / 300_000) * 300_000).toISOString();
	s.dazu(ende, bis_um, { friendly_name: 'Endzeit', device_class: 'timestamp' }, 'hwr');
	s.setzen(id, 'on');
	const e = mithoeren((await hole('/ereignisse', lesen)).antwort);
	try {
		await db.update(geraet).set({ angaben: { fertig_um: ende } }).where(eq(geraet.id, id));
		await neu_einlesen();
		const aktuell = async () => (await hole('/haus', lesen)).daten.maschinen.find((m: { id: string }) => m.id === id);
		await bis(() => e.von('haus').length > 0);
		expect(await aktuell()).toMatchObject({ art: 'waschmaschine', laeuft: true, fertig_um: bis_um, ungefaehr: false });
		await new Promise((weiter) => setTimeout(weiter, Date.parse(bis_um) - Date.now() - 500));
		e.ereignisse.length = 0;
		await bis(() => e.von('haus').length > 0, 1000);
		expect(await aktuell()).toMatchObject({ laeuft: true, fertig_um: null });
	} finally {
		await e.schliessen();
		s.setzen(id, 'off');
		s.entfernen(ende);
		s.aufrufe.length = 0;
		await db.update(geraet).set({ angaben: null }).where(eq(geraet.id, id));
		await neu_einlesen();
		await bis(() => s.aufrufe.some((a) => a.domain === 'calendar'));
	}
});

describe('Home Assistant', () => {
	const zugriff = async (wahl = {}) => (await schluessel_anlegen({
		name: 'Home Assistant', von: anna.id, bereich: 'haushalt',
		freigaben: { lesen: true, ablaeufe: false, rolllaeden: false, verbinden: false, namen: false, sicherheit: false, passkeys: false, ...wahl }
	})).klartext;

	it('Rollläden geben weder Licht noch einzelne Geräte oder Abläufe frei', async () => {
		const k = await zugriff({ rolllaeden: true });
		expect((await sende('/schalten', { id: 'haus', was: 'licht_aus' }, k)).status).toBe(403);
		expect((await sende('/schalten', { id: 'cover.rollladen_2', was: 'pos', wert: 50 }, k)).status).toBe(403);
		expect((await sende('/schalten', { id: 'haus', was: 'pos', wert: 20, ziele: ['lock.test'] }, k)).status).toBe(403);
		expect((await sende('/ablaeufe/gute-nacht/starten', {}, k)).status).toBe(403);
		expect((await sende('/ablaeufe/gute-nacht/nachholen', {}, k)).status).toBe(403);
		expect((await sende('/verbund', {}, k)).status).toBe(403);
		expect(s.aufrufe).toEqual([]);
		expect((await sende('/schalten', { id: 'raum:wohnzimmer', was: 'pos', wert: 40 }, k)).status).toBe(200);
		await bis(() => haus().geraete['cover.rollladen_2'].pos === 40);
	});
	it('trennt Namen, Passkeys und Sicherheitsereignisse je Empfänger', async () => {
		const schluessel = await Promise.all([zugriff(), zugriff({ sicherheit: true }), zugriff({ passkeys: true, namen: true })]);
		const kanaele = await Promise.all(schluessel.map(async (k) => mithoeren((await hole('/ereignisse', k)).antwort)));
		const wer = { benutzer_id: anna.id, name: 'Anna' };
		await protokollieren(wer, { art: 'face_id', text: 'Passkey entfernt', geraet: null });
		await protokollieren(wer, { art: 'abgeschlossen', text: 'Tür abgeschlossen', geraet: null });
		ereignis({ art: 'ablauf', daten: { id: 'a', name: 'Abends', wer: 'Anna', haengt: [], stand: 'fertig', gestartet_am: new Date().toISOString() } });
		await bis(() => kanaele.every((k) => k.von('ablauf').length === 1));
		expect(kanaele.map((k) => k.von('ablauf')[0].wer)).toEqual([null, null, 'Anna']);
		expect(kanaele.map((k) => k.von('protokoll').map(({ art, wer }) => [art, wer]))).toEqual([[], [['abgeschlossen', null]], [['face_id', 'Anna']]]);
		await Promise.all(kanaele.map((k) => k.schliessen()));
	});
	it('eine Einschränkung beendet nur diesen Strom und gilt sofort', async () => {
		const { id, klartext } = await schluessel_anlegen({ name: 'Home Assistant', von: anna.id, bereich: 'lesen',
			freigaben: { lesen: true, ablaeufe: false, rolllaeden: false, verbinden: false, namen: true, sicherheit: false, passkeys: false } });
		const e = mithoeren((await hole('/ereignisse', klartext)).antwort);
		const fremd = mithoeren((await hole('/ereignisse', voll)).antwort);
		const speichern = (mehr = {}) => rufen('POST', '/home-assistant', { cookies: { hus_sitzung: sitzung }, aktion: 'default', felder: { id, wahl: 'speichern', lesen: 'an', ...mehr } });
		expect((await speichern()).status).toBe(200);
		await bis(() => e.stand.zu);
		expect(fremd.stand.zu).toBe(false);
		expect((await hole('/info', klartext)).daten.freigaben.namen).toBe(false);
		expect((await speichern({ namen: 'an' })).status).not.toBe(200);
		expect((await hole('/info', klartext)).daten.freigaben.namen).toBe(false);
		await fremd.schliessen();
	});
	it('ohne Leserecht bleiben Haus, Abläufe und Messwerte privat', async () => {
		const k = await zugriff({ lesen: false, verbinden: true });
		expect((await hole('/info', k)).daten.freigaben).toMatchObject({ lesen: false, verbinden: true });
		expect((await hole('/haus', k)).status).toBe(403);
		expect((await hole('/ablaeufe', k)).status).toBe(403);
		expect((await rufen('GET', '/metrics', mit(k))).status).toBe(403);
	});
	it('Abläufe dürfen nur mit eigener Freigabe nachgeholt werden', async () => {
		const k = await zugriff({ ablaeufe: true });
		expect((await sende('/schalten', { id: 'haus', was: 'pos', wert: 20 }, k)).status).toBe(403);
		expect((await sende('/ablaeufe/gute-nacht/nachholen', {}, k)).status).toBe(409);
	});
});

describe('Schalten', () => {
	it('nach denselben Regeln wie in der App, und sagt, was es ausgelassen hat', async () => {
		s.setzen('sensor.terrassentuer_2', 'open');
		s.setzen('cover.rollladen_2', 'open', { current_position: 100 });
		await bis(() => haus().geraete['sensor.terrassentuer_2'].stand === 'offen' && haus().geraete['cover.rollladen_2'].pos === 100);
		const r = await sende('/schalten', { id: 'raum:wohnzimmer', was: 'pos', wert: 0 });
		expect(r.daten).toEqual({ ok: true, hinweis: 'Rollladen 2 bleibt oben, die Tür steht offen.', ausgelassen: [{ id: 'cover.rollladen_2', name: 'Rollladen 2 Wohnzimmer', grund: 'tuer_offen' }] });
		expect(s.aufrufe.map((a) => a.ziel[0]).sort()).toEqual(['cover.rollladen_1', 'cover.rollladen_3', 'cover.rollladen_4']);
		s.setzen('sensor.terrassentuer_2', 'closed');
	});
	it('schließt nichts auf, egal wie man fragt', async () => {
		for (const id of ['lock.garagentuer', 'cover.garagentor']) {
			const r = await sende('/schalten', { id, was: 'auf', beweis: { id: 'x' } });
			expect(r).toMatchObject({ status: 403, daten: { fehler: 'Das geht nur in Hus selbst, mit Passkey.' } });
		}
		// Auch einem Programm auf dem iPhone sagt sie nichts von Face ID: Was es damit macht, weiß niemand.
		const iphone = { herkunft: null, kopf: { ...mit(voll).kopf, 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)' } };
		expect((await rufen('POST', '/api/v1/schalten', { ...iphone, body: { id: 'lock.garagentuer', was: 'auf' } })).daten.fehler).toBe('Das geht nur in Hus selbst, mit Passkey.');
		expect(s.aufrufe).toEqual([]);
	});
	it('auch nicht über eine Szene, zu der ein Schloss gehört', async () => {
		s.setzen('scene.kino', '2026-12-20T18:00:00+00:00', { entity_id: ['light.sofa', 'lock.garagentuer'] });
		await bis(() => haus().geraete['scene.kino'].freigabe === true);
		expect((await sende('/schalten', { id: 'scene.kino', was: 'an' })).status).toBe(403);
		expect((await sende('/schalten', { id: 'scene.hell', was: 'an' })).status).toBe(200);
		expect(s.aufrufe).toHaveLength(1);
	});
	it('was der Haushalt auf „nur zeigen“ gestellt hat, bleibt', async () => {
		await einstellung_setzen('nur_zeigen', '["heizung"]');
		await neu_bauen();
		expect((await sende('/schalten', { id: 'climate.bad', was: 'soll', wert: 20 })).daten.fehler).toContain('zeigt das hier nur an');
		await einstellung_setzen('nur_zeigen', null);
		await neu_bauen();
		expect((await sende('/schalten', { id: 'climate.bad', was: 'soll', wert: 20 })).status).toBe(200);
	});
	it('steht mit dem Namen des Schlüssels im Protokoll', async () => {
		await sende('/schalten', { id: 'input_boolean.gaeste', was: 'an' });
		expect((await db.select().from(protokoll)).at(-1)).toMatchObject({ text: 'Gäste-Modus eingeschaltet', benutzerId: null, ueber: 'Home Assistant' });
	});
	it('Leerzeichen sind hier gewöhnliche, auch im Protokoll: Die geschützten gehören auf den Schirm', async () => {
		const antwort = await sende('/schalten', { id: 'input_boolean.gaeste', was: 'aus' });
		const abgelehnt = await sende('/schalten', { id: 'cover.rollladen_1', was: 'pos', wert: 'halb' });
		expect([antwort.status, abgelehnt.status]).toEqual([200, 400]);
		const gelesen = await Promise.all(['/haus', '/info', '/ablaeufe', '/verbund'].map(async (weg) => (await hole(weg)).daten));
		for (const was of [antwort.daten, abgelehnt.daten, ...gelesen, await db.select().from(protokoll)]) {
			expect(JSON.stringify(was)).toContain(':');
			expect(JSON.stringify(was)).not.toContain('\u00a0');
		}
	});
	it('Unbekanntes und Unlesbares', async () => {
		expect((await sende('/schalten', { id: 'light.fremd', was: 'an' })).status).toBe(404);
		expect((await sende('/schalten', { id: 'ecke:wohnzimmer/Sofa', was: 'aus', ziele: ['light.sofa'] })).status, 'Mehrere Lampen zusammen stellt nur die Oberfläche').toBe(400);
		expect((await sende('/schalten', { id: 'raum:nirgends', was: 'licht_aus' })).status).toBe(404);
		expect((await sende('/schalten', [])).status).toBe(400);
		expect((await sende('/schalten', { id: 'light.esstisch', was: 'homeassistant.restart' })).status).toBe(400);
	});
});

describe('Abläufe', () => {
	const stand = async () => (await hole('/ablaeufe/gute-nacht')).daten.ablauf;
	const strom = async (k = voll) => mithoeren((await hole('/ereignisse', k)).antwort);

	it('ruht, bis ihn jemand startet, und nennt, was dazugehört', async () => {
		const a = await stand();
		expect(a).toMatchObject({ stand: 'ruht', gestartet_am: null, wartet: 0, zuletzt: null, pfad: '/ablauf/gute-nacht' });
		expect(a.punkte[0]).toEqual({ text: 'Garagentor zu', stand: 'offen', geraete: [], stumm: false });
		expect((await hole('/ablaeufe/gibt-es-nicht')).status).toBe(404);
		expect((await sende('/ablaeufe/gute-nacht/nachholen')).status).toBe(409);
	});
	it('meldet Start und was hängt, auch wenn keine Seite offen ist', { timeout: 40_000 }, async () => {
		// Der Haken im Spielhaus: Die Lampe in der Garage antwortet nie und brennt.
		await db.update(ablauf).set({ pruefungen: einrichtung.ablaeufe[0].pruefungen.map((p) => ({ ...p, nach: p.nach ? 6 : undefined, frist: 5 })) as never });
		await neu_bauen();
		const e = await strom();
		const start = (await sende('/ablaeufe/gute-nacht/starten')).daten.ablauf;
		expect(start).toMatchObject({ stand: 'laeuft', wer: 'Home Assistant' });
		expect(start.wartet).toBeGreaterThan(0);
		await bis(() => e.von('ablauf').some((x) => x.stand === 'haengt'), 12_000);
		expect(e.von('ablauf').map((x) => x.stand)).toEqual(['gestartet', 'haengt']);
		expect(e.von('ablauf')[1].haengt).toEqual([{ text: 'Lichter aus', geraete: ['Decke Garage'], stumm: false }]);
		expect(await stand()).toMatchObject({ stand: 'haengt' });
		expect(haus().ablaeufe[0]).toMatchObject({ stand: 'haengt', haengt: [einrichtung.ablaeufe[0].pruefungen.findIndex((p) => p.text === 'Lichter aus')] });
		// Nachholen versucht es noch einmal; diesmal geht sie aus.
		expect((await sende('/ablaeufe/gute-nacht/nachholen')).daten.versucht).toEqual(['Decke Garage']);
		s.setzen('light.garage_decke', 'off');
		await bis(() => e.von('ablauf').some((x) => x.stand === 'fertig'), 15_000);
		expect(await stand()).toMatchObject({ stand: 'fertig', wartet: 0 });
		// Wer danach wieder Licht macht, hat den Ablauf nicht kaputt gemacht.
		s.setzen('light.esstisch', 'on', { brightness: 100 });
		await new Promise((f) => setTimeout(f, 1500));
		expect(e.von('ablauf').map((x) => x.stand)).toEqual(['gestartet', 'haengt', 'fertig']);
		await e.schliessen();
	});
	it('ändert jemand die Punkte, gilt nicht mehr, was vorher geschafft war', async () => {
		const [p] = einrichtung.ablaeufe[0].pruefungen;
		expect((await stand()).punkte[0].stand).toBe('gut');
		await db.update(ablauf).set({ pruefungen: [{ ...p, text: 'Fenster Ida zu', ids: ['sensor.fenster_ida'], frist: 5 }] as never });
		await neu_bauen();
		expect((await stand()).punkte).toEqual([{ text: 'Fenster Ida zu', stand: 'haengt', geraete: ['Fenster Ida'], stumm: false }]);
	});
	it('Nachholen nennt nur, wofür etwas hinausging, sonst den Grund', { timeout: 20_000 }, async () => {
		const alt = einrichtung.ablaeufe[0].pruefungen;
		const punkt = (text: string, soll: string, id: string) => ({ text, soll, ids: [id], frist: 5 });
		const pruefen = async (...p: ReturnType<typeof punkt>[]) => {
			await db.update(ablauf).set({ pruefungen: p as never });
			await neu_bauen();
			await sende('/ablaeufe/gute-nacht/starten');
			await bis(() => haus().ablaeufe[0].haengt.length === p.length, 9000);
		};
		await db.update(geraet).set({ angaben: { freigabe: true } }).where(eq(geraet.id, 'switch.kaffeemaschine'));
		s.setzen('light.garage_decke', 'on');
		await pruefen(punkt('Kaffee an', 'an', 'switch.kaffeemaschine'), punkt('Garage dunkel', 'licht_aus', 'light.garage_decke'));
		expect((await sende('/ablaeufe/gute-nacht/nachholen')).daten.versucht).toEqual(['Decke Garage']);
		await pruefen(punkt('Kaffee an', 'an', 'switch.kaffeemaschine'));
		expect(await sende('/ablaeufe/gute-nacht/nachholen')).toMatchObject({ status: 403, daten: { fehler: 'Das geht nur in Hus selbst, mit Passkey.' } });
		await db.update(geraet).set({ angaben: null }).where(eq(geraet.id, 'switch.kaffeemaschine'));
		await db.update(ablauf).set({ pruefungen: alt as never });
		await neu_bauen();
	});
	it('bemerkt auch einen Start an Hus vorbei', async () => {
		const e = await strom();
		const starts = () => e.von('ablauf').filter((x) => x.stand === 'gestartet').map((x) => x.wer);
		// Über Hus ist es genau einer, auch wenn Home Assistant ihn noch einmal meldet.
		await sende('/ablaeufe/gute-nacht/starten');
		await new Promise((f) => setTimeout(f, 1100));
		expect(starts()).toEqual(['Home Assistant']);
		// Gleich danach noch einmal, mit Siri: Das ist ein neuer.
		s.starten('script.gute_nacht');
		await bis(() => starts().length > 1);
		expect(starts()).toEqual(['Home Assistant', null]);
		expect(await stand()).toMatchObject({ stand: 'laeuft', wer: null });
		await e.schliessen();
	});
	it('steht eine Szene mit Schloss dahinter, startet ihn kein Programm', async () => {
		s.setzen('scene.kino', '2026-12-20T18:00:00+00:00', { entity_id: ['light.sofa', 'lock.garagentuer'] });
		await db.insert(ablauf).values({ id: 'kino', name: 'Kino', titel: 'Kino', symbol: 'film', entity: 'scene.kino', rang: 9, pruefungen: [] });
		await neu_bauen();
		expect(await sende('/ablaeufe/kino/starten')).toMatchObject({ status: 403, daten: { fehler: 'Das geht nur in Hus selbst, mit Passkey.' } });
		expect((await sende('/ablaeufe/kino/nachholen')).status).toBe(403);
		expect(s.aufrufe).toEqual([]);
		await db.delete(ablauf).where(eq(ablauf.id, 'kino'));
		await neu_bauen();
	});
	it('auf Wunsch ohne Namen', async () => {
		await einstellung_setzen('ha_namen', 'aus');
		const e = await strom();
		await sende('/schalten', { id: 'input_boolean.gaeste', was: 'aus' });
		await bis(() => e.von('protokoll').length > 0);
		expect(e.von('protokoll')[0]).toMatchObject({ art: 'ausgeschaltet', wer: null, geraet: { id: 'input_boolean.gaeste', name: 'Gäste-Modus' } });
		await einstellung_setzen('ha_namen', 'an');
		await sende('/schalten', { id: 'input_boolean.gaeste', was: 'an' });
		await bis(() => e.von('protokoll').length > 1);
		expect(e.von('protokoll')[1]).toMatchObject({ art: 'eingeschaltet', wer: 'Home Assistant' });
		await e.schliessen();
	});
});

describe('Ereignisse', () => {
	it('sagt Bescheid, wenn sich an der Übersicht etwas ändert, nicht bei jeder Helligkeit', async () => {
		const e = mithoeren((await hole('/ereignisse')).antwort);
		s.setzen('light.stehlampe', 'on', { brightness: 111 });
		await new Promise((f) => setTimeout(f, 200));
		e.ereignisse.length = 0;
		s.setzen('light.stehlampe', 'on', { brightness: 30 });
		await new Promise((f) => setTimeout(f, 200));
		expect(e.von('haus')).toHaveLength(0);
		s.setzen('sensor.fenster_emil', 'open');
		await bis(() => e.von('haus').length > 0);
		s.setzen('sensor.fenster_emil', 'closed');
		await e.schliessen();
	});
	it('endet, wenn der Schlüssel widerrufen wird', async () => {
		const k = await neuer_schluessel();
		const e = mithoeren((await hole('/ereignisse', k.klartext)).antwort);
		await schluessel_widerrufen(k.id);
		await bis(() => e.stand.zu);
	});
});

describe('Zahlen', () => {
	it('nur mit Schlüssel, im Textformat von Prometheus', async () => {
		expect((await rufen('GET', '/metrics', { herkunft: null })).status).toBe(401);
		expect((await rufen('GET', '/metrics', { cookies: { hus_sitzung: sitzung } })).status).toBe(401);
		const r = await rufen('GET', '/metrics', mit(lesen));
		const text = await r.antwort.text();
		expect(r.kopf.get('content-type')).toContain('version=0.0.4');
		for (const z of text.trimEnd().split('\n')) expect(z).toMatch(/^(# (HELP|TYPE) hus_\w+ .+|hus_\w+(\{[^}]*\})? -?[\d.]+)$/);
		expect(text).toContain('hus_home_assistant_verbunden 1\n');
		expect(text).toMatch(/hus_schaltungen_total\{art="rollladen",ergebnis="ok"\} \d/);
		expect(text).toMatch(/hus_schalten_sekunden_bucket\{le="\+Inf"\} (\d+)\n[^]*hus_schalten_sekunden_count \1\n/);
		expect(text).toContain('hus_ablauf_haengt{ablauf="gute-nacht"}');
		// Jede Metrik wird genau einmal beschrieben.
		const typen = [...text.matchAll(/^# TYPE (\S+)/gm)].map((m) => m[1]);
		expect(new Set(typen).size).toBe(typen.length);
	});
});

describe('Verbund', () => {
	const ha = (mehr = {}) => ({ app: 'home_assistant', url: s.url, schluessel: 'token-der-integration', ...mehr });

	it('was jemand in Hus eingetragen hat, löst kein Programm ab und trennt es nicht', async () => {
		s.tokens.add('token-der-integration');
		expect((await hole('/verbund')).daten).toEqual({ home_assistant: { stand: 'verbunden', url: s.url, fest: false } });
		expect((await sende('/verbund', ha())).status).toBe(409);
		expect((await sende('/verbund', ha({ ersetzen: true }))).status).toBe(409);
		expect((await sende('/verbund/home_assistant', undefined, voll, 'DELETE')).status).toBe(409);
	});
	it('löst einen Zugang ab, den Home Assistant nicht mehr kennt, aber keinen, der nur gerade nicht antwortet', async () => {
		s.tokens.delete(TOKEN);
		s.abreissen();
		await bis(() => haus().leitung !== 'ja');
		expect((await hole('/verbund')).daten.home_assistant.stand).toBe('fehler');
		expect((await sende('/verbund', ha())).status).toBe(409);
		expect((await sende('/verbund', ha({ url: 'http://127.0.0.1:9', ersetzen: true }))).status).toBe(422);
		expect((await sende('/verbund', ha({ schluessel: 'falsch', ersetzen: true }))).status).toBe(422);
		await db.update(zugang).set({ url: 'http://127.0.0.1:9' });
		expect((await sende('/verbund', ha({ ersetzen: true }))).status).toBe(409);
		await db.update(zugang).set({ url: s.url });
		expect((await sende('/verbund', ha({ ersetzen: true }))).daten).toMatchObject({ app: 'hus' });
		await bis(() => haus().leitung === 'ja');
	});
	it('wird der Schlüssel widerrufen, während drüben noch gefragt wird, gilt auch seine Anfrage nicht mehr', async () => {
		const [vorher] = await db.select().from(zugang);
		await db.delete(zugang);
		const { id, klartext } = await neuer_schluessel();
		let los!: () => void;
		const langsam = createServer((_, a) => void new Promise<void>((f) => (los = f)).then(() => a.writeHead(200, { 'content-type': 'application/json' }).end('{"version":"1","location_name":"falsch","components":[]}')));
		await new Promise<void>((f) => langsam.listen(0, '127.0.0.1', f));
		const offen = sende('/verbund', ha({ url: `http://127.0.0.1:${(langsam.address() as AddressInfo).port}` }), klartext);
		await bis(() => !!los);
		await schluessel_widerrufen(id);
		los();
		expect((await offen).status).toBe(403);
		expect(await db.select().from(zugang)).toEqual([]);
		langsam.closeAllConnections();
		langsam.close();
		await db.insert(zugang).values(vorher);
	});
	it('trennt nur mit dem Schlüssel, der verbunden hat, solange es den gibt', async () => {
		const anderer = (await neuer_schluessel('haushalt', anna.id, 'Skript')).klartext;
		expect((await sende('/verbund/home_assistant', undefined, anderer, 'DELETE')).daten.fehler).toContain('ein anderer Schlüssel');
		expect(haus().leitung).toBe('ja');
		// Bekam die Integration inzwischen einen neuen, räumt auch der auf.
		const [vorher] = await db.select().from(zugang);
		await db.update(zugang).set({ ueberSchluessel: '00000000-0000-4000-8000-000000000000' });
		expect((await sende('/verbund/home_assistant', undefined, anderer, 'DELETE')).status).toBe(200);
		await db.update(zugang).set(vorher);
		await verbinden();
		await bis(() => haus().leitung === 'ja');
	});
	it('trennt, was die Integration verbunden hat, und verbindet neu', async () => {
		expect((await sende('/verbund/home_assistant', undefined, voll, 'DELETE')).daten).toEqual({ app: 'home_assistant', getrennt: true });
		expect(haus().leitung).toBe('aus');
		// Was in Hus steht, gilt auch ohne Home Assistant, beim Start wie nach einer Änderung: Sonst räumte die Integration die Abläufe ab, und „nur zeigen“ wäre vergessen.
		for (const [werte, neu] of [['["oeffnen"]', verbinden], ['["oeffnen","heizung"]', neu_bauen]] as const) {
			await einstellung_setzen('nur_zeigen', werte);
			await db.delete(ablauf);
			await neu();
			expect([haus().nur_zeigen, (await hole('/ablaeufe')).daten.ablaeufe]).toEqual([JSON.parse(werte), []]);
			await db.insert(ablauf).values(einrichtung.ablaeufe[0] as typeof ablauf.$inferInsert);
			await neu();
			expect((await hole('/ablaeufe')).daten.ablaeufe).toHaveLength(1);
		}
		await einstellung_setzen('nur_zeigen', null);
		await neu_bauen();
		expect((await hole('/haus')).daten).toMatchObject({ stand: 'aus', alles_zu: null, abgeschlossen: null });
		expect((await sende('/schalten', { id: 'haus', was: 'licht_aus' })).status).toBe(503);
		expect((await hole('/verbund')).daten.home_assistant).toEqual({ stand: 'aus', url: null, fest: false });
		expect((await sende('/verbund', ha())).status).toBe(200);
		await bis(() => haus().leitung === 'ja');
	});
	it('Nur anzeigen sperrt auch direkte Schaltversuche und bleibt nach dem Neuverbinden erhalten', async () => {
		await sende('/verbund/home_assistant', undefined, voll, 'DELETE');
		expect((await sende('/verbund', ha({ nur_lesen: true }))).status).toBe(200);
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		// Nur Aufrufe der neuen Verbindung zählen, keine Antworten vom vorherigen Konto.
		s.aufrufe.length = 0;
		s.gefragt.length = 0;
		s.termine['calendar.muell'] = [{ start: '2027-01-13', summary: 'Papier' }];
		await Promise.all([kalender_holen(), wetter_holen()]);
		expect(abfuhren()).toContainEqual({ tag: '2027-01-13', was: 'Papier' });
		expect(wetter()?.tage[0]).toMatchObject({ von: 3.6, bis: 8.2 });
		expect((await hole('/info')).daten.funktionen.schalten).toBe(false);
		expect((await sende('/schalten', { id: 'haus', was: 'licht_aus' })).status).toBe(403);
		expect((await sende('/ablaeufe/gute-nacht/starten')).status).toBe(403);
		await expect(noetig().rufen('script', 'turn_on', {}, ['script.gute_nacht'])).rejects.toMatchObject({ code: 'unauthorized' });
		await expect(noetig().rufen('pleje', 'complete_task')).rejects.toMatchObject({ code: 'unauthorized' });
		expect(s.gefragt).toContain('weather/subscribe_forecast');
		expect(s.gefragt).not.toContain('call_service');
		expect(s.aufrufe).toEqual([]);
		const modus = { app: 'home_assistant', nur_lesen: false };
		expect((await sende('/verbund', modus, (await neuer_schluessel()).klartext)).status).toBe(409);
		expect((await sende('/verbund', modus)).status).toBe(200);
		await bis(() => haus().leitung === 'ja');
		expect((await hole('/info')).daten.funktionen.schalten).toBe(true);
	});
	it('kennt nur Home Assistant', async () => {
		expect((await sende('/verbund', { app: 'pleje' })).status).toBe(400);
		expect((await sende('/verbund/pleje', undefined, voll, 'DELETE')).status).toBe(404);
	});
});
