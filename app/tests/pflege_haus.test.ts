/** Von Pleje über Home Assistant bis auf die Seite eines Geräts und zurück: fragen, zuordnen, abhaken, zurücknehmen (lib/server/pflege.ts). */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { benutzer, geraet, zugang } from '#lib/server/db/schema';
import { einrichtung_laden, einrichtung_ausgeben } from '#lib/server/einrichtung';
import { haus, haus_beenden, neu_bauen, verbinden } from '#lib/server/haus';
import { FRIST, pflege_vergessen } from '#lib/server/pflege';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';

const umgebung = vi.hoisted(() => ({ schalten: true }));
vi.mock('./umgebung', async (echt) => ({
	...((await echt()) as object),
	get SCHALTEN() {
		return umgebung.schalten;
	}
}));

const [WM, KAFFEE, TOR, RASMUS] = ['binary_sensor.waschmaschine', 'switch.kaffeemaschine', 'cover.garagentor', 'lawn_mower.rasmus'];
let s: Spielhaus;
const kekse: Record<string, Record<string, string>> = {};

gestellte_zeit();
beforeAll(async () => {
	for (const m of ['log', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ zeit: 'tag', erlebt: true, pflege: true, maeher: 'station', tempo: 0.01 });
	s.zaehler_anhalten();
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	for (const [name, rolle] of [['Anna', 'alles'], ['Ben', 'alles'], ['Ida', 'kind'], ['Wand', 'anzeige']] as const) kekse[name] = { hus_sitzung: (await sitzung_anlegen((await person(name, { rolle })).id)).id };
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
/** Jeder Test fängt mit demselben Pleje an, und Hus hat noch nichts gelesen. */
let anfang: { aufgaben: string; material: string };
beforeEach(async () => {
	anfang ??= { aufgaben: JSON.stringify(s.pleje!.aufgaben), material: JSON.stringify(s.pleje!.material) };
	Object.assign(s.pleje!, { aufgaben: JSON.parse(anfang.aufgaben), material: JSON.parse(anfang.material), weg: false });
	s.haengt.clear();
	pflege_vergessen();
	umgebung.schalten = true;
	Object.assign(FRIST, { geduld: 3000, frisch: 0, stumm: 0, tun: 10_000, zurueck: 600_000 });
	await db.delete(geraet);
	await db.insert(geraet).values([{ id: WM, art: 'maschine', symbol: 'waschmaschine' }, { id: KAFFEE, sichtbar: true, symbol: 'kaffee' }]);
	if (haus().leitung !== 'ja') await verbinden();
	await bis(() => haus().leitung === 'ja');
	await neu_bauen();
	s.aufrufe.length = 0;
});

const seite = async (id: string, wer = 'Anna') => (await rufen('GET', `/geraet/${id}`, { cookies: kekse[wer] })).daten?.pflege;
const tun = (id: string, aktion: string, felder: Record<string, string>, wer = 'Anna') => rufen('POST', `/geraet/${id}`, { aktion: `pflege_${aktion}`, felder, cookies: kekse[wer] });
const angaben = async (id: string) => (await db.select().from(geraet).where(eq(geraet.id, id)))[0]?.angaben ?? null;
const in_pleje = () => s.aufrufe.filter((a) => a.domain === 'pleje').map((a) => a.service);
const zuordnen = (id: string, antwort: string) => tun(id, 'zuordnen', { antwort });

describe('Welches Gerät ist dasselbe?', () => {
	it('Heißt in Pleje eins genauso, fragt Hus, und nach dem Ja steht alles da', async () => {
		expect(await seite(WM)).toEqual({ art: 'frage', id: 3, name: 'Waschmaschine' });
		expect((await zuordnen(WM, '3')).daten).toEqual({ ok: true });
		expect(await angaben(WM)).toEqual({ pflege: 3 });
		expect(await seite(WM)).toEqual({
			art: 'da',
			aufgaben: [
				{ id: 31, titel: 'Flusensieb reinigen', neben: 'alle 40 Läufe', wann: 'jetzt dran', dran: true, ueberfaellig: true },
				{ id: 32, titel: 'Trommel reinigen', neben: 'vierteljährlich', wann: 'in 7 Wochen', dran: false, ueberfaellig: false }
			],
			material: [{ id: 8, name: 'Waschmittel', neben: null, da: 'noch 14\u00a0Waschladungen', knapp: false }]
		});
	});
	it('Nach dem Nein fragt es nicht mehr, bis es jemand zurücknimmt', async () => {
		await zuordnen(WM, 'nein');
		expect(await angaben(WM)).toEqual({ pflege: false });
		s.aufrufe.length = 0;
		expect(await seite(WM)).toBeNull();
		expect(in_pleje()).toEqual([]);
		await zuordnen(WM, 'offen');
		expect(await angaben(WM)).toBeNull();
		expect(await seite(WM)).toMatchObject({ art: 'frage' });
	});
	it('Was zu einem gehört, schlägt Hus beim nächsten nicht noch einmal vor', async () => {
		await zuordnen(WM, '1');
		expect(await seite(KAFFEE)).toBeNull();
	});
	it('Verschwindet es in Pleje, fragt Hus von vorn, wenn dort eins so heißt', async () => {
		await zuordnen(WM, '1');
		s.pleje!.aufgaben = s.pleje!.aufgaben.filter((a) => (a.geraet as { id: number }).id !== 1);
		s.pleje!.material = [];
		expect(await seite(WM)).toEqual({ art: 'frage', id: 3, name: 'Waschmaschine' });
	});
	it('Der Mähroboter hat seine eigene Seite, und sein Name kommt mit der Art davor', async () => {
		const rasmus = async (wer = 'Anna') => (await rufen('GET', `/maeher/${RASMUS}`, { cookies: kekse[wer] })).daten.pflege;
		expect(await rasmus()).toEqual({ art: 'frage', id: 10, name: 'Mähroboter Rasmus' });
		await zuordnen(RASMUS, '10');
		expect(await rasmus()).toMatchObject({ art: 'da', aufgaben: [{ titel: 'Messer tauschen', neben: null, dran: true, ueberfaellig: false }] });
		s.aufrufe.length = 0;
		expect(await rasmus('Ida')).toBeNull();
		expect(in_pleje()).toEqual([]);
	});
	it('An einem Fenster fragt Hus nicht, auch wenn Pleje „Fenster“ kennt', async () => {
		expect(await seite('sensor.fenster_kueche')).toBeNull();
		expect(in_pleje()).toEqual([]);
	});
	it('Ein Gerät, das es dort nicht gibt, nimmt Hus nicht an', async () => {
		expect(await zuordnen(WM, '99')).toMatchObject({ status: 400, daten: { fehler: 'Dieses Gerät gibt es in Pleje nicht mehr.' } });
		for (const quatsch of ['', '0', '-3', 'x', '1.5', 'NaN']) expect((await zuordnen(WM, quatsch)).status, quatsch).toBe(400);
		expect(await angaben(WM)).toBeNull();
	});
});

describe('Abhaken', () => {
	beforeEach(() => zuordnen(WM, '3').then(() => void (s.aufrufe.length = 0)));
	it('trägt es in Pleje ein, und „Rückgängig“ nimmt genau das zurück', async () => {
		const r = await tun(WM, 'erledigt', { aufgabe: '31' });
		expect(r.daten).toEqual({ text: '„Flusensieb reinigen“ erledigt.', nr: expect.any(Number) });
		expect(s.aufrufe.find((a) => a.service === 'complete_task')?.daten).toEqual({ task_id: 31 });
		expect((await seite(WM)).aufgaben[0]).toMatchObject({ wann: 'erledigt', dran: false });
		expect((await tun(WM, 'zurueck', { nr: String(r.daten.nr) })).daten).toEqual({});
		expect(s.aufrufe.find((a) => a.service === 'undo_completion')?.daten).toEqual({ completion_id: 701 });
		expect((await seite(WM)).aufgaben[0]).toMatchObject({ wann: 'jetzt dran', dran: true });
	});
	it('„Rückgängig“ geschieht einmal, auch wenn der Tipp zweimal ankommt, nur für den, der abgehakt hat, und nie mit einer Nummer aus Pleje', async () => {
		const { nr } = (await tun(WM, 'erledigt', { aufgabe: '31' })).daten;
		s.aufrufe.length = 0;
		for (const [n, wer] of [[nr, 'Ben'], [701, 'Anna'], ['', 'Anna']] as const) expect((await tun(WM, 'zurueck', { nr: String(n) }, wer)).status).toBe(400);
		expect(in_pleje()).toEqual([]);
		const zurueck = () => tun(WM, 'zurueck', { nr: String(nr) });
		for (const r of [...(await Promise.all([zurueck(), zurueck()])), await zurueck()]) expect(r).toMatchObject({ status: 200, daten: {} });
		expect(in_pleje().filter((x) => x === 'undo_completion')).toHaveLength(1);
	});
	it('Ging nur die Antwort verloren, oder hat es schon jemand in Pleje gelöscht, ist es beim zweiten Mal einfach zurückgenommen', async () => {
		FRIST.tun = 150;
		const { nr } = (await tun(WM, 'erledigt', { aufgabe: '31' })).daten;
		s.haengt.add('undo_completion');
		expect((await tun(WM, 'zurueck', { nr: String(nr) })).daten).toEqual({ nochmal: 'Pleje hat das nicht bestätigt. Sieh nach, ob es angekommen ist.' });
		expect((await seite(WM)).aufgaben[0]).toMatchObject({ dran: true });
		s.haengt.clear();
		expect((await tun(WM, 'zurueck', { nr: String(nr) })).daten).toEqual({});
		const zweites = (await tun(WM, 'erledigt', { aufgabe: '31' })).daten;
		s.pleje!.antworten('undo_completion', { completion_id: s.pleje!.zuletzt });
		expect((await tun(WM, 'zurueck', { nr: String(zweites.nr) })).daten).toEqual({});
	});
	it('Ist die Integration gerade nicht geladen, ist nichts geschehen, auch wenn der Fehler dieselbe Art hat', async () => {
		const { nr } = (await tun(WM, 'erledigt', { aufgabe: '31' })).daten;
		const antworten = s.pleje!.antworten;
		s.pleje!.antworten = () => {
			throw Object.assign(new Error('Validation error: Pleje is not loaded'), { code: 'service_validation_error', translation_key: 'entry_not_loaded' });
		};
		expect((await tun(WM, 'zurueck', { nr: String(nr) })).daten).toEqual({ nochmal: 'Pleje ist über Home Assistant gerade nicht zu erreichen. Es ist nichts geschehen.' });
		s.pleje!.antworten = antworten;
		expect((await tun(WM, 'zurueck', { nr: String(nr) })).daten).toEqual({});
		expect((await seite(WM)).aufgaben[0]).toMatchObject({ dran: true });
	});
	it('Darf Home Assistant in Pleje nur lesen, steht genau das da', async () => {
		const antworten = s.pleje!.antworten;
		s.pleje!.antworten = (was, d) => {
			if (was === 'complete_task') throw Object.assign(new Error('The API key for Pleje may only read.'), { code: 'home_assistant_error', translation_key: 'insufficient_scope' });
			return antworten(was, d);
		};
		try {
			expect((await tun(WM, 'erledigt', { aufgabe: '31' })).daten.fehler).toBe('Home Assistant darf in Pleje nichts eintragen. Es braucht dort einen Schlüssel, der alles darf.');
		} finally {
			s.pleje!.antworten = antworten;
		}
	});
	it('Verschwindet die Aufgabe in Pleje genau dazwischen, steht da, dass sie nicht mehr dran ist', async () => {
		const antworten = s.pleje!.antworten;
		s.pleje!.antworten = (was, d) => {
			if (was === 'complete_task') s.pleje!.aufgaben = s.pleje!.aufgaben.filter((a) => a.id !== 31);
			return antworten(was, d);
		};
		try {
			expect((await tun(WM, 'erledigt', { aufgabe: '31' })).daten.fehler).toBe('„Flusensieb reinigen“ ist nicht mehr dran. Vielleicht hat es schon jemand erledigt.');
		} finally {
			s.pleje!.antworten = antworten;
		}
	});
	it('Blendet jemand das Gerät inzwischen aus, geht „Rückgängig“ trotzdem', async () => {
		const { nr } = (await tun(WM, 'erledigt', { aufgabe: '31' })).daten;
		await db.update(geraet).set({ sichtbar: false }).where(eq(geraet.id, WM));
		await neu_bauen();
		expect((await tun(WM, 'erledigt', { aufgabe: '31' })).daten.fehler).toBe('Dieses Gerät gibt es nicht mehr.');
		expect((await tun(WM, 'zurueck', { nr: String(nr) })).daten).toEqual({});
		expect(in_pleje()).toContain('undo_completion');
	});
	it('Geht „Rückgängig“ nicht durch, darf es ein zweites Mal', async () => {
		const { nr } = (await tun(WM, 'erledigt', { aufgabe: '31' })).daten;
		s.pleje!.weg = true;
		expect(await tun(WM, 'zurueck', { nr: String(nr) })).toMatchObject({ status: 200, daten: { nochmal: 'Pleje hat das nicht bestätigt. Sieh nach, ob es angekommen ist.' } });
		s.pleje!.weg = false;
		expect(await tun(WM, 'zurueck', { nr: String(nr) })).toMatchObject({ status: 200, daten: {} });
		expect((await seite(WM)).aufgaben[0]).toMatchObject({ dran: true });
	});
	it('Haken zwei fast zugleich ab, macht Pleje einen Eintrag daraus, und nur einer bekommt „Rückgängig“', async () => {
		const antworten = s.pleje!.antworten;
		// Wie das echte: Beim zweiten Mal kommt der Eintrag vom ersten, und bis dahin sieht jeder die Aufgabe noch offen.
		s.pleje!.antworten = (was, d) => (was === 'complete_task' ? { erledigt_id: 900, titel: 'x', material: null } : antworten(was, d));
		try {
			const [a, b] = [await tun(WM, 'erledigt', { aufgabe: '31' }, 'Anna'), await tun(WM, 'erledigt', { aufgabe: '31' }, 'Ben')];
			expect([a.daten.nr, b.daten.nr]).toEqual([expect.any(Number), null]);
		} finally {
			s.pleje!.antworten = antworten;
		}
	});
	it('Es geht nur, was an diesem Gerät gerade dran ist', async () => {
		for (const [aufgabe, fehler] of [['41', 'Diese Aufgabe gibt es in Pleje nicht mehr.'], ['32', '„Trommel reinigen“ ist nicht mehr dran. Vielleicht hat es schon jemand erledigt.'], ['', 'Diese Aufgabe gibt es in Pleje nicht mehr.']]) expect((await tun(WM, 'erledigt', { aufgabe })).daten.fehler, aufgabe).toBe(fehler);
		expect(in_pleje()).not.toContain('complete_task');
	});
	it('War inzwischen jemand schneller, trägt Hus es nicht noch einmal ein', async () => {
		FRIST.frisch = 60_000;
		expect((await seite(WM)).aufgaben[0].dran).toBe(true);
		s.pleje!.antworten('complete_task', { task_id: 31 });
		expect((await tun(WM, 'erledigt', { aufgabe: '31' })).daten.fehler).toBe('„Flusensieb reinigen“ ist nicht mehr dran. Vielleicht hat es schon jemand erledigt.');
		expect(in_pleje()).not.toContain('complete_task');
	});
	it('Ohne Zuordnung geht nichts, auch wenn Hus eine vorschlägt', async () => {
		await zuordnen(WM, 'offen');
		expect((await tun(WM, 'erledigt', { aufgabe: '31' })).status).toBe(400);
		expect(in_pleje()).not.toContain('complete_task');
	});
	it('Kinder und Bildschirme haken nichts ab und ordnen nichts zu', async () => {
		for (const wer of ['Ida', 'Wand']) for (const [aktion, felder] of [['erledigt', { aufgabe: '31' }], ['zuordnen', { antwort: 'nein' }], ['zurueck', { nr: '1' }]] as const) expect((await tun(WM, aktion, felder, wer)).status, `${wer} ${aktion}`).toBeGreaterThanOrEqual(300);
		expect(in_pleje()).toEqual([]);
		expect(await angaben(WM)).toEqual({ pflege: 3 });
	});
	it('Mit SCHALTEN=aus zeigt Hus nur an', async () => {
		umgebung.schalten = false;
		expect(await seite(WM)).toMatchObject({ art: 'da' });
		expect((await tun(WM, 'erledigt', { aufgabe: '31' })).daten.fehler).toContain('SCHALTEN=aus');
		expect(in_pleje()).not.toContain('complete_task');
	});
});

describe('Pleje ist weg', () => {
	it('Wo etwas zugeordnet ist, sagt Hus es. Wo nicht, steht nichts da', async () => {
		await zuordnen(WM, '3');
		s.pleje!.weg = true;
		expect(await seite(WM)).toEqual({ art: 'stumm' });
		expect(await seite(TOR)).toBeNull();
		expect((await tun(WM, 'erledigt', { aufgabe: '31' })).daten.fehler).toBe('Pleje antwortet gerade nicht. Es ist nichts eingetragen.');
		expect((await zuordnen(TOR, '9')).daten.fehler).toContain('Pleje antwortet gerade nicht');
	});
	it('Hängt es, wartet die Seite nicht länger als ihre Geduld, und die nächste gar nicht mehr', async () => {
		await zuordnen(WM, '3');
		Object.assign(FRIST, { geduld: 150, stumm: 60_000 });
		s.haengt.add('get_tasks');
		s.aufrufe.length = 0;
		const dauer = async () => {
			const ab = performance.now();
			expect(await seite(WM)).toEqual({ art: 'stumm' });
			return performance.now() - ab;
		};
		expect(await dauer()).toBeGreaterThan(140);
		const gefragt = in_pleje().length;
		await dauer();
		expect(in_pleje()).toHaveLength(gefragt);
	});
	it('Hängt nur das Material, stehen die Aufgaben da, und gewartet wird darauf nur einmal', async () => {
		await zuordnen(WM, '3');
		Object.assign(FRIST, { geduld: 150, stumm: 60_000 });
		s.haengt.add('get_material');
		s.aufrufe.length = 0;
		for (const _ of [1, 2, 3]) expect(await seite(WM)).toMatchObject({ art: 'da', aufgaben: [{ id: 31 }, { id: 32 }], material: null });
		expect(in_pleje().filter((x) => x === 'get_material')).toHaveLength(1);
		expect(in_pleje().filter((x) => x === 'get_tasks')).toHaveLength(3);
	});
	it('Hängt das Material, hält Hus kein Gerät für gelöscht, an dem nur welches hängt, und schlägt auch kein anderes vor', async () => {
		s.pleje!.aufgaben = s.pleje!.aufgaben.filter((a) => (a.geraet as { id: number }).id !== 3);
		await zuordnen(WM, '3');
		expect(await seite(WM)).toMatchObject({ art: 'da', aufgaben: [], material: [{ name: 'Waschmittel' }] });
		// Dort gibt es noch eine zweite, und die hat eine Aufgabe.
		s.pleje!.aufgaben.push({ ...s.pleje!.aufgaben[0], id: 99, geraet: { id: 77, name: 'Waschmaschine' } });
		Object.assign(FRIST, { geduld: 150, stumm: 60_000 });
		s.haengt.add('get_material');
		expect(await seite(WM)).toEqual({ art: 'stumm' });
		expect((await rufen('GET', '/einstellungen/pflege', { cookies: kekse.Anna })).daten.auswahl).toMatchObject({ ganz: false });
		expect((await zuordnen(WM, '3')).daten.fehler).toBe('Pleje antwortet gerade nicht. Bitte gleich noch einmal versuchen.');
		expect(await angaben(WM)).toEqual({ pflege: 3 });
		await zuordnen(WM, 'offen');
		expect(await seite(WM)).toBeNull();
	});
	it('Wer zugleich hinsieht, teilt sich eine Antwort, auch wenn sie lange braucht', async () => {
		await zuordnen(WM, '3');
		FRIST.frisch = 60_000;
		s.aufrufe.length = 0;
		await Promise.all([seite(WM), seite(WM), seite(WM)]);
		await seite(WM);
		expect(in_pleje()).toEqual(['get_tasks', 'get_material']);
	});
	it('Ist nicht sicher, ob „erledigt“ ankam, sagt Hus genau das: bei Schweigen und bei einem Fehler', async () => {
		await zuordnen(WM, '3');
		FRIST.tun = 150;
		s.haengt.add('complete_task');
		expect((await tun(WM, 'erledigt', { aufgabe: '31' })).daten.fehler).toBe('Pleje hat das nicht bestätigt. Sieh nach, ob es angekommen ist.');
		expect((await seite(WM)).aufgaben[0]).toMatchObject({ wann: 'erledigt' });
		s.haengt.clear();
		s.pleje!.antworten('undo_completion', { completion_id: s.pleje!.zuletzt });
		// Eingetragen, und danach reißt die Antwort ab: Home Assistant nennt das einen Fehler.
		const antworten = s.pleje!.antworten;
		s.pleje!.antworten = (was, d) => {
			const r = antworten(was, d);
			if (was === 'complete_task') throw Object.assign(new Error('Verbindung abgerissen'), { code: 'home_assistant_error' });
			return r;
		};
		try {
			expect((await tun(WM, 'erledigt', { aufgabe: '31' })).daten.fehler).toBe('Pleje hat das nicht bestätigt. Sieh nach, ob es angekommen ist.');
			expect((await seite(WM)).aufgaben[0]).toMatchObject({ wann: 'erledigt' });
		} finally {
			s.pleje!.antworten = antworten;
		}
	});
});

describe('Einstellungen', () => {
	const blatt = async (id: string) => (await rufen('GET', '/einstellungen', { cookies: kekse.Anna, daten: 'rahmen' })).daten.geraete.find((g: { id: string }) => g.id === id)?.pflege;
	const wahl = async (wer = 'Anna') => rufen('GET', '/einstellungen/pflege', { cookies: kekse[wer] });
	const sichern = (id: string, pflege: string) => rufen('POST', '/einstellungen/geraete', { aktion: 'geraet', felder: { id, pflege }, cookies: kekse.Anna });
	it('Dort lässt sich jedes Gerät aus Pleje wählen, auch eins, das anders heißt', async () => {
		expect((await wahl()).daten.auswahl.ganz).toBe(true);
		expect((await wahl()).daten.auswahl.geraete.map((x: { name: string }) => x.name)).toEqual(['Fenster', 'Garagentor', 'Kaffeemaschine', 'Mähroboter Rasmus', 'Waschmaschine']);
		expect(await blatt(WM)).toBeNull();
		expect((await sichern(TOR, '1')).status).toBe(200);
		expect(await blatt(TOR)).toBe(1);
		expect(await seite(TOR)).toMatchObject({ art: 'da', aufgaben: [{ titel: 'Entkalken', neben: null }], material: [{ name: 'Entkalkungstabs', da: 'noch 3' }] });
		await sichern(TOR, '');
		expect(await angaben(TOR)).toEqual({ pflege: false });
	});
	it('Was keine Nummer ist oder es dort nicht gibt, sichert Hus nicht', async () => {
		for (const quatsch of ['x', '0', '99']) expect((await sichern(WM, quatsch)).status, quatsch).toBe(400);
		expect(await angaben(WM)).toBeNull();
	});
	it('Eine andere Änderung am Gerät lässt die Zuordnung in Ruhe', async () => {
		await sichern(WM, '3');
		await rufen('POST', '/einstellungen/geraete', { aktion: 'geraet', felder: { id: WM, name: 'Wäsche' }, cookies: kekse.Anna });
		expect(await angaben(WM)).toEqual({ pflege: 3 });
	});
	it('An Lampen und Fenstern gibt es das Feld nicht, und eine Zuordnung nimmt Hus dort auch nicht an', async () => {
		expect(await blatt('light.flur')).toBeUndefined();
		for (const w of ['3', '']) expect((await sichern('light.flur', w)).status).toBe(400);
		expect((await zuordnen('light.flur', 'nein')).status).toBe(400);
		expect(await angaben('light.flur')).toBeNull();
	});
	it('Die Einstellungen fragen Pleje nicht. Schweigt es, lässt sich eine Zuordnung trotzdem lösen, nur keine neue wählen', async () => {
		await sichern(WM, '3');
		s.pleje!.weg = true;
		s.aufrufe.length = 0;
		expect(await blatt(WM)).toBe(3);
		expect(in_pleje()).toEqual([]);
		expect((await wahl()).daten).toEqual({ auswahl: null });
		expect((await sichern(WM, '1')).status).toBe(400);
		expect((await sichern(WM, '')).status).toBe(200);
		expect(await angaben(WM)).toEqual({ pflege: false });
	});
	it('Welche Geräte es in Pleje gibt, erfahren Kinder nicht, und ohne Sitzung kommt 401 statt der Anmeldeseite', async () => {
		expect((await wahl('Ida')).status).toBe(403);
		expect((await rufen('GET', '/einstellungen/pflege')).status).toBe(401);
	});
	it('Die gesicherte Einrichtung nimmt es mit und prüft es beim Laden', async () => {
		await sichern(WM, '3');
		await sichern(KAFFEE, '');
		const datei = await einrichtung_ausgeben();
		expect([datei.geraete[WM].angaben, datei.geraete[KAFFEE].angaben]).toEqual([{ pflege: 3 }, { pflege: false }]);
		await expect(einrichtung_laden(JSON.stringify(datei))).resolves.toBeTruthy();
		for (const pflege of [0, -1, 1.5, '3', true]) await expect(einrichtung_laden(JSON.stringify({ geraete: { [WM]: { angaben: { pflege } } } })), String(pflege)).rejects.toThrow('„pflege“ passt so nicht');
	});
	it('Was Hus gesichert hat, lädt es auch wieder, selbst wenn es das Gerät anders zeigt, als es eingetragen ist', async () => {
		await einrichtung_laden(JSON.stringify({ geraete: { [TOR]: { art: 'rollladen' } } }));
		await neu_bauen();
		expect((await sichern(TOR, '9')).status).toBe(200);
		const datei = await einrichtung_ausgeben();
		expect(datei.geraete[TOR]).toMatchObject({ art: 'rollladen', angaben: { pflege: 9 } });
		await expect(einrichtung_laden(JSON.stringify(datei))).resolves.toBeTruthy();
	});
});

describe('Nur für eine Gruppe beim Anbieter (OIDC_GRUPPEN_PFLEGE)', () => {
	const gehoert = (name: string, werte: Partial<typeof benutzer.$inferInsert>) => db.update(benutzer).set(werte).where(eq(benutzer.anzeigename, name));
	const blatt = async (wer: string) => (await rufen('GET', '/einstellungen', { cookies: kekse[wer], daten: 'rahmen' })).daten.geraete.find((g: { id: string }) => g.id === WM);
	beforeEach(async () => {
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test', OIDC_CLIENT_ID: 'hus', LOKALE_KONTEN: true, OIDC_GRUPPEN_PFLEGE: ['pflege', 'technik'] }));
		await gehoert('Anna', { gruppen: ['haushalt', 'technik'] });
		await gehoert('Ben', { gruppen: ['haushalt'] });
		await gehoert('Ida', { gruppen: ['pflege'] });
	});
	afterEach(async () => {
		konfig_setzen(konfig_bilden({}));
		await db.update(benutzer).set({ gruppen: null, oidcIssuer: 'https://sso.test/' });
	});
	it('Wer dazugehört, sieht sie und hakt ab wie bisher', async () => {
		expect(await seite(WM)).toMatchObject({ art: 'frage', id: 3 });
		expect((await zuordnen(WM, '3')).status).toBe(200);
		const r = await tun(WM, 'erledigt', { aufgabe: '31' });
		expect(r.daten.text).toContain('erledigt');
		expect((await tun(WM, 'zurueck', { nr: String(r.daten.nr) })).status).toBe(200);
		expect(await blatt('Anna')).toMatchObject({ pflege: 3 });
	});
	it('Wer nicht, findet nirgends etwas davon, und Hus fragt Pleje für ihn auch nicht', async () => {
		await zuordnen(WM, '3');
		s.aufrufe.length = 0;
		for (const id of [WM, KAFFEE]) expect(await seite(id, 'Ben'), id).toBeNull();
		const maeher = await rufen('GET', `/maeher/${RASMUS}`, { cookies: kekse.Ben });
		expect([maeher.status, maeher.daten.pflege]).toEqual([200, null]);
		expect(await blatt('Ben')).toMatchObject({ id: WM });
		expect((await blatt('Ben')).pflege).toBeUndefined();
		expect(in_pleje()).toEqual([]);
	});
	it('Und er ändert nichts daran, auch nicht über eine Seite, die noch offen war. Alles andere am Gerät schon', async () => {
		await zuordnen(WM, '3');
		s.aufrufe.length = 0;
		for (const [aktion, felder] of [['erledigt', { aufgabe: '31' }], ['zurueck', { nr: '1' }], ['zuordnen', { antwort: 'nein' }]] as const) expect((await tun(WM, aktion, felder, 'Ben')).daten?.fehler, aktion).toBe('Die Pflege ist für dich nicht freigegeben.');
		expect((await rufen('GET', '/einstellungen/pflege', { cookies: kekse.Ben })).status).toBe(403);
		const sichern = (felder: Record<string, string>) => rufen('POST', '/einstellungen/geraete', { aktion: 'geraet', felder: { id: WM, ...felder }, cookies: kekse.Ben });
		for (const pflege of ['', '1']) expect((await sichern({ pflege })).daten?.fehler).toContain('nicht freigegeben');
		expect((await sichern({ name: 'Wäsche' })).status).toBe(200);
		expect(await angaben(WM)).toEqual({ pflege: 3 });
		expect(in_pleje()).toEqual([]);
	});
	it('Ein Kind bleibt draußen, auch wenn es in der Gruppe ist', async () => {
		expect((await rufen('GET', `/maeher/${RASMUS}`, { cookies: kekse.Ida })).daten.pflege).toBeNull();
		expect((await tun(WM, 'zuordnen', { antwort: 'nein' }, 'Ida')).status).toBeGreaterThanOrEqual(300);
		expect(await angaben(WM)).toBeNull();
	});
	it.each([
		['Der Anbieter hat noch keine Gruppen genannt', { gruppen: null }],
		['Er gehört zu keiner', { gruppen: [] }],
		['Die Gruppe nannte ein anderer Anbieter', { gruppen: ['pflege'], oidcIssuer: 'https://früher.test/' }],
		['Das Konto kennt keinen Anbieter', { gruppen: ['pflege'], oidcIssuer: null }]
	])('%s: dann nicht', async (_, werte) => {
		await gehoert('Ben', werte);
		expect(await seite(WM, 'Ben')).toBeNull();
		await gehoert('Ben', { gruppen: ['pflege'], oidcIssuer: 'https://sso.test/' });
		expect(await seite(WM, 'Ben')).toMatchObject({ art: 'frage' });
	});
	it('Ohne die Einstellung sehen sie alle Erwachsenen, auch ohne Gruppe', async () => {
		konfig_setzen(konfig_bilden({ OIDC_ISSUER: 'https://sso.test', OIDC_CLIENT_ID: 'hus', LOKALE_KONTEN: true }));
		expect(await seite(WM, 'Ben')).toMatchObject({ art: 'frage' });
		expect((await blatt('Ben')).pflege).toBeNull();
	});
});

it('Welches Gerät in Pleje dasselbe ist, geht nicht mit dem Haus an alle Seiten hinaus', async () => {
	await zuordnen(WM, '3');
	expect(JSON.stringify(haus())).not.toContain('pflege');
});
