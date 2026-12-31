/**
 * Ein verspäteter Auftrag bewegt nichts mehr (lib/reihenfolge.ts), hier durch den ganzen Server bis ins
 * Spielhaus. Das Netz hält Anfragen auf und lässt sie sich überholen, also kommen sie hier so an.
 */
import { desc } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { ablauf, protokoll, zugang } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { zuhoeren } from '#lib/server/ereignisse';
import { antriebe, bewegt_von, haus, haus_beenden, meldet_sich, neu_bauen, neu_einlesen, verbinden } from '#lib/server/haus';
import { serverzeit } from '#lib/server/live';
import { planen } from '#lib/server/plan';
import { ausfuehren } from '#lib/server/schalten';
import { AUFTRAG_KOPF, GILT_MS, zettel_schreiben } from '#lib/reihenfolge';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, mithoeren, person, rufen } from './hilfe';
import { nachgebautes_geraet } from './passkey_geraet';

/** Eine Datenbank, die gerade viel zu tun hat: beim Eintrag ins Protokoll, und wenn Hus darin nachträgt, dass Home Assistant ja sagte. */
const { aufschreiben, nachtragen } = await vi.hoisted(async () => {
	const { schranke } = await import('./schranke');
	return { aufschreiben: schranke(), nachtragen: schranke() };
});
vi.mock('../src/lib/server/protokoll', async (echt) => {
	const m = (await echt()) as typeof import('../src/lib/server/protokoll');
	return {
		...m,
		protokoll_beginnen: async (...x: Parameters<typeof m.protokoll_beginnen>) => {
			await aufschreiben.durch();
			const p = await m.protokoll_beginnen(...x);
			return { ...p, angenommen: () => nachtragen.durch().then(p.angenommen) };
		}
	};
});

/** Die Uhr des Servers geht um so viel vor, und er läuft schon so lange. Nur vorstellen: Was sich Hus gemerkt hat, läge sonst in der Zukunft. */
const uhr = vi.hoisted(() => ({ vor: 80_000 }));
vi.mock('../src/lib/server/live', async (echt) => {
	const m = (await echt()) as typeof import('../src/lib/server/live');
	return { ...m, serverzeit: () => m.serverzeit() + uhr.vor };
});

const TOR = 'cover.garagentor';
const SCHLOSS = 'lock.garagentuer';
const KONTAKT = 'binary_sensor.garagentuer';
const LADEN = 'cover.rollladen_1';
const iphone = nachgebautes_geraet('https://hus.test');
let s: Spielhaus;
let anna: string;
let ben: string;
let ida: string;
let key: string;
const g = (id: string) => haus().geraete[id];
const warten = (ms: number) => new Promise((f) => setTimeout(f, ms));

/** Eine offene Seite. Jeder Tipp bekommt seine Nummer sofort, ankommen darf er, wann er will. */
function seite(sitzung = anna, kennung = `seite-${Math.random().toString(36).slice(2, 12)}`) {
	let nr = 0;
	return {
		/** `alter`: vor wie vielen Millisekunden getippt wurde. `null`: Die Seite weiß nicht, wie spät es beim Server ist. */
		tipp(body: Record<string, unknown>, alter: number | null = 0) {
			const zettel = { seite: kennung, nr: ++nr, bis: alter === null ? null : serverzeit() - alter + GILT_MS };
			return (o: { beweis?: unknown; spaeter?: number } = {}) => rufen('POST', '/schalten', { cookies: { hus_sitzung: sitzung }, body: { ...body, ...(o.beweis ? { beweis: o.beweis } : {}) }, kopf: { [AUFTRAG_KOPF]: zettel_schreiben({ ...zettel, bis: zettel.bis && zettel.bis + (o.spaeter ?? 0) }) } });
		}
	};
}
/** Wie eine Seite, die schon vor dem Update offen war. */
const alte_seite = (body: unknown) => rufen('POST', '/schalten', { cookies: { hus_sitzung: anna }, body, zettel: null });
const programm = (body: unknown) => rufen('POST', '/api/v1/schalten', { kopf: { authorization: `Bearer ${key}` }, herkunft: null, body });
/** Ganz offen und in Ruhe. Aus dem Test davor fährt es vielleicht noch, und was im Spielhaus fährt, fährt zu Ende. Rührt es sich nicht mehr, hatte es nur jemand so hingestellt. */
async function offen(id: string) {
	const ende = Date.now() + 4000;
	for (let [ruhig, wo, seit] = [0, '', Date.now()]; ruhig < 3; await warten(40)) {
		if (Date.now() > ende) throw new Error(`${id} kommt nicht zur Ruhe: ${JSON.stringify([s.zustand(id), g(id)])}`);
		const da = s.zustand(id)!;
		const jetzt = `${da.state} ${da.attributes.current_position}`;
		if (jetzt !== wo) [wo, seit] = [jetzt, Date.now()];
		const steht = jetzt === 'open 100' && !g(id).faehrt && g(id).stand !== 'zu';
		ruhig = steht ? ruhig + 1 : 0;
		if (!steht && (!/ing$/.test(da.state) || Date.now() - seit > 150)) s.setzen(id, 'open', { current_position: 100 });
	}
}
const texte = async () => (await db.select().from(protokoll).orderBy(desc(protokoll.id))).map((p) => p.text);
const befehle = (id?: string) => s.aufrufe.filter((x) => !id || x.ziel.includes(id)).map((x) => x.service);
const verfallen = (grund: string, fehler: string) => ({ status: 409, daten: { fehler, verfallen: grund } });

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ tempo: 0.02, zeit: 'abend' });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	await einrichtung_laden(JSON.stringify({ geraete: { [SCHLOSS]: { angaben: { tuer: KONTAKT } }, 'cover.rollladen_2': { angaben: { tuer: 'sensor.terrassentuer_2' } } } }));
	const b = await person('Anna');
	anna = (await sitzung_anlegen(b.id)).id;
	ben = (await sitzung_anlegen((await person('Ben')).id)).id;
	ida = (await sitzung_anlegen((await person('Ida', { rolle: 'kind' })).id)).id;
	key = (await schluessel_anlegen({ name: 'Skript', bereich: 'haushalt', von: b.id })).klartext;
	const { daten } = await rufen('POST', '/passkey', { cookies: { hus_sitzung: anna }, body: { was: 'beginnen' } });
	await rufen('POST', '/passkey', { cookies: { hus_sitzung: anna }, body: { was: 'abschliessen', name: 'iPhone', antwort: iphone.anlegen(daten.anlegen) } });
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
beforeEach(async () => {
	// Was im Test davor hinausging und nie ankam, hält hier niemanden mehr auf.
	uhr.vor += 5000;
	for (const x of [aufschreiben, nachtragen]) x.oeffnen();
	for (const x of [s.taub, s.kaputt, s.haengt]) x.clear();
	await db.delete(protokoll);
	s.setzen('climate.bad', 'heat', { temperature: 22 });
	for (const id of ['light.kueche_decke', 'light.kueche_zeile']) s.setzen(id, 'on', { brightness: 200 });
	s.setzen('light.kueche_pendel', 'off');
	s.setzen(KONTAKT, 'off');
	await bis(() => !/ing$/.test(s.zustand(SCHLOSS)!.state));
	s.setzen(SCHLOSS, 'unlocked');
	await Promise.all([offen(TOR), offen(LADEN), bis(() => g(KONTAKT).stand === 'zu' && g(SCHLOSS).zu === false), bis(() => g('climate.bad').soll === 22 && g('light.kueche_zeile').an === true && g('light.kueche_pendel').an === false)]);
	s.aufrufe.length = 0;
});

describe('Das Tor', () => {
	it('fährt nach „Stopp“ nicht mehr los, wenn das „Schließen“ davor erst jetzt ankommt', async () => {
		const x = seite();
		const zu = x.tipp({ id: TOR, was: 'zu' });
		expect((await x.tipp({ id: TOR, was: 'stopp' })()).status).toBe(200);
		expect(await zu()).toMatchObject(verfallen('ueberholt', 'Garagentor: Inzwischen gilt etwas Neueres.'));
		// Es fuhr gar nicht. „Stopp“ nimmt nur das „Schließen“ zurück, und unter „Zuletzt“ steht nichts.
		await warten(40);
		expect([befehle(TOR), await texte()]).toEqual([[], []]);
	});
	it('auch nicht, wenn „Stopp“ kommt, während Hus das „Öffnen“ noch aufschreibt', async () => {
		s.setzen(TOR, 'open', { current_position: 50 });
		const x = seite();
		const auf = x.tipp({ id: TOR, was: 'auf' });
		const { freigabe } = (await auf()).daten;
		aufschreiben.schliessen();
		const oeffnen = auf({ beweis: iphone.zustimmen(freigabe) });
		await aufschreiben.steht();
		expect((await x.tipp({ id: TOR, was: 'stopp' })()).status).toBe(200);
		aufschreiben.oeffnen();
		expect((await oeffnen).status).toBe(409);
		expect(befehle(TOR)).not.toContain('open_cover');
		// Es ist nichts geschehen, also steht vom Öffnen auch nichts da.
		expect((await texte()).filter((t) => t.includes('Öffnen'))).toEqual([]);
	});
	it('auch nicht, wenn jemand anders angehalten hat. Dann erfährt man es', async () => {
		const zu = seite().tipp({ id: TOR, was: 'zu' });
		await warten(5);
		expect((await seite(ben).tipp({ id: TOR, was: 'stopp' })()).status).toBe(200);
		expect(await zu()).toMatchObject(verfallen('gestoppt', 'Garagentor: Inzwischen hat jemand angehalten.'));
		expect(befehle(TOR)).not.toContain('close_cover');
		// Was danach getippt wird, gilt wieder.
		await warten(5);
		expect((await seite().tipp({ id: TOR, was: 'zu' })()).status).toBe(200);
	});
	it.each([['angehalten', 'open'], ['wieder aufgefahren', 'opening']])('auch nicht, wenn es jemand am Taster in der Garage %s hat', async (_, dann) => {
		const zu = seite().tipp({ id: TOR, was: 'zu' });
		await warten(5);
		s.setzen(TOR, 'closing', { current_position: 70 });
		await bis(() => g(TOR).faehrt === 'zu');
		s.setzen(TOR, dann, { current_position: 60 });
		await bis(() => g(TOR).faehrt !== 'zu');
		expect((await zu()).daten.verfallen).toBe('gestoppt');
		await warten(5);
		expect((await seite().tipp({ id: TOR, was: 'zu' })()).status).toBe(200);
		expect(befehle(TOR)).toEqual(['close_cover']);
	});
	it('half Annas „Stopp“ nichts und hält es dann jemand am Taster an, fährt es nicht wegen Bens „Schließen“ von dazwischen wieder los', async () => {
		s.setzen(TOR, 'closing', { current_position: 80 });
		await bis(() => g(TOR).faehrt === 'zu');
		s.taub.add(TOR);
		expect((await seite().tipp({ id: TOR, was: 'stopp' })()).status).toBe(200);
		await warten(5);
		// Bens Handy hinkt hinterher und zeigt noch „Schließen“.
		const zu = seite(ben).tipp({ id: TOR, was: 'zu' });
		s.setzen(TOR, 'closing', { current_position: 60 });
		await warten(5);
		s.setzen(TOR, 'open', { current_position: 50 });
		await bis(() => g(TOR).faehrt === null);
		s.taub.delete(TOR);
		expect((await zu()).daten.verfallen).toBe('gestoppt');
		expect(befehle(TOR)).toEqual(['stop_cover']);
		// Wer es danach tippt, sieht es stehen.
		await warten(5);
		expect((await seite(ben).tipp({ id: TOR, was: 'zu' })()).status).toBe(200);
	});
	it('auch nicht, wenn es beim Auffahren stehen bleibt und nicht sagt, wie weit es ist: Ob es oben ist oder jemand es anhielt, weiß niemand', async () => {
		s.setzen(TOR, 'opening', { current_position: undefined });
		await bis(() => g(TOR).faehrt === 'auf');
		const zu = seite(ben).tipp({ id: TOR, was: 'zu' });
		await warten(5);
		s.setzen(TOR, 'open', { current_position: undefined });
		await bis(() => g(TOR).faehrt === null);
		expect((await zu()).daten.verfallen).toBe('gestoppt');
		expect(befehle(TOR)).toEqual([]);
	});
	it('ein „Stopp“ von einem Kind, das es gar nicht darf, sperrt nichts', async () => {
		const zu = seite().tipp({ id: TOR, was: 'zu' });
		await warten(5);
		expect((await seite(ida).tipp({ id: TOR, was: 'stopp' })()).status).toBe(400);
		expect((await zu()).status).toBe(200);
	});
	it('fährt nach fünf Sekunden auch ohne „Stopp“ nicht mehr, und Hus sagt es', async () => {
		expect(await seite().tipp({ id: TOR, was: 'zu' }, 5100)()).toMatchObject(verfallen('zu_alt', 'Garagentor: Der Tipp kam zu spät an und gilt nicht mehr. Bitte noch einmal.'));
		expect(befehle()).toEqual([]);
		// Vier Sekunden alt geht noch. Am Rollladen, denn das Tor hat eben erst jemand angehalten.
		expect((await seite().tipp({ id: LADEN, was: 'pos', wert: 0 }, 4000)()).status).toBe(200);
		expect(befehle(LADEN)).toEqual(['close_cover']);
	});
	it('läuft die Zeit beim Aufschreiben ab, geht es auch nicht mehr hinaus', async () => {
		s.setzen(TOR, 'open', { current_position: 50 });
		const auf = seite().tipp({ id: TOR, was: 'auf' }, 3000);
		const { freigabe } = (await auf()).daten;
		aufschreiben.schliessen();
		const oeffnen = auf({ beweis: iphone.zustimmen(freigabe) });
		// Angenommen ist es also.
		await aufschreiben.steht();
		uhr.vor += 2500;
		aufschreiben.oeffnen();
		expect((await oeffnen).daten.verfallen).toBe('zu_alt');
		expect(befehle()).toEqual([]);
	});
	it('fragt zu spät auch nicht mehr nach Face ID, und nach „Stopp“ nicht für das „Öffnen“ davor', async () => {
		expect((await seite().tipp({ id: TOR, was: 'auf' }, 6000)()).daten).toMatchObject({ verfallen: 'zu_alt' });
		const x = seite();
		const auf = x.tipp({ id: TOR, was: 'auf' });
		await x.tipp({ id: TOR, was: 'stopp' })();
		const spaet = await auf();
		expect([spaet.daten.verfallen, spaet.daten.freigabe]).toEqual(['ueberholt', undefined]);
	});
	it('„Stopp“ selbst kommt nie zu spät und braucht auch keine Uhrzeit', async () => {
		for (const o of [{ alter: 60_000 }, { alter: null }]) {
			s.setzen(TOR, 'closing', { current_position: 50 });
			await bis(() => g(TOR).faehrt === 'zu');
			expect((await seite().tipp({ id: TOR, was: 'stopp' }, o.alter)()).status).toBe(200);
			await bis(() => g(TOR).faehrt === null);
			expect(befehle(TOR)).toEqual(['stop_cover']);
			s.aufrufe.length = 0;
			await warten(5);
		}
	});
	it('bewegt sich nicht, wenn die Seite nicht weiß, wie spät es ist, oder sich um mehr als eine Sekunde irrt. Licht geht trotzdem', async () => {
		for (const alter of [null, -1500, -60_000]) {
			expect(await seite().tipp({ id: TOR, was: 'zu' }, alter)()).toMatchObject(verfallen('zeitlos', 'Garagentor: Wann der Tipp war, ist unklar. Es ist nichts geschehen, bitte noch einmal.'));
			expect((await seite().tipp({ id: 'light.flur', was: 'an' }, alter)()).status).toBe(200);
		}
		expect(befehle(TOR)).toEqual([]);
	});
	it('nach Bens „Stopp“ auch dann nicht, wenn Annas erstes „Stopp“ noch einmal ankommt', async () => {
		s.setzen(TOR, 'closing', { current_position: 90 });
		await bis(() => g(TOR).faehrt === 'zu');
		const x = seite();
		const stopp = x.tipp({ id: TOR, was: 'stopp' });
		await stopp();
		const zu = x.tipp({ id: TOR, was: 'zu' });
		await warten(5);
		await seite(ben).tipp({ id: TOR, was: 'stopp' })();
		await warten(5);
		expect((await stopp()).daten.verfallen).toBe('doppelt');
		expect((await zu()).daten.verfallen).toBe('gestoppt');
		expect(befehle(TOR)).not.toContain('close_cover');
	});
	it('wer Face ID braucht, darf sich dafür Zeit lassen: Ab da zählt es neu, und dieselbe Zustimmung öffnet einmal', async () => {
		s.setzen(TOR, 'closed', { current_position: 0 });
		await bis(() => g(TOR).stand === 'zu');
		// Vier Sekunden später hat sie zugestimmt.
		const auf = seite().tipp({ id: TOR, was: 'auf' }, 4500);
		const { freigabe } = (await auf()).daten;
		uhr.vor += 4000;
		expect((await auf({ beweis: iphone.zustimmen(freigabe), spaeter: 8500 })).status).toBe(200);
		expect(befehle(TOR)).toEqual(['open_cover']);
	});
	it('kommt „Stopp“ zweimal an, geht es einmal hinaus, auch wenn inzwischen etwas anderes fährt', async () => {
		s.setzen(TOR, 'closing', { current_position: 80 });
		await bis(() => g(TOR).faehrt === 'zu');
		s.taub.add(TOR);
		const stopp = seite().tipp({ id: TOR, was: 'stopp' });
		expect((await stopp()).status).toBe(200);
		uhr.vor += 2000;
		expect((await stopp()).daten.verfallen).toBe('doppelt');
		expect(befehle(TOR)).toEqual(['stop_cover']);
		s.taub.delete(TOR);
	});
	it('hängt „Schließen“ noch im Netz, wenn „Stopp“ ankommt, fährt nichts, und es geht auch kein Impuls hinaus', async () => {
		// Ein Tor, das seine Fahrten nie meldet: Ob es steht, weiß Hus nie sicher.
		s.dazu('cover.hoftor', 'open', { device_class: 'gate', friendly_name: 'Hoftor' }, 'garage');
		await bis(() => !!g('cover.hoftor'), 8000);
		const x = seite();
		const zu = x.tipp({ id: 'cover.hoftor', was: 'zu' });
		expect((await x.tipp({ id: 'cover.hoftor', was: 'stopp' })()).daten).toEqual({ ok: true, fahrten: {} });
		expect((await zu()).daten.verfallen).toBe('ueberholt');
		expect(befehle('cover.hoftor')).toEqual([]);
		// Ein Programm weiß vielleicht mehr, etwa dass jemand am Taster war.
		expect((await programm({ id: 'cover.hoftor', was: 'stopp' })).status).toBe(200);
		expect(befehle('cover.hoftor')).toEqual(['stop_cover']);
		s.entfernen('cover.hoftor');
	});
	it('kommt eine Anfrage zweimal an, fährt es einmal', async () => {
		const zu = seite().tipp({ id: TOR, was: 'zu' });
		expect([(await zu()).status, (await zu()).status]).toEqual([200, 409]);
		expect(befehle(TOR)).toEqual(['close_cover']);
	});
});

describe('Ohne Zettel', () => {
	it('geht von einer Seite von vor dem Update nur noch „Stopp“. Wie alt ihr Auftrag ist, weiß niemand', async () => {
		for (const body of [{ id: TOR, was: 'zu' }, { id: 'light.kueche_pendel', was: 'an' }, { ablauf: 'nacht' }]) expect((await alte_seite(body)).status, JSON.stringify(body)).toBe(body.ablauf ? 404 : 409);
		expect((await alte_seite({ id: TOR, was: 'zu' })).daten).toEqual({ fehler: 'Diese Seite ist älter als Hus. Bitte neu laden, dann geht es wieder.' });
		s.setzen(TOR, 'closing', { current_position: 50 });
		await bis(() => g(TOR).faehrt === 'zu');
		expect((await alte_seite({ id: TOR, was: 'stopp' })).status).toBe(200);
		expect(befehle()).toEqual(['stop_cover']);
	});
	it('und hat eine Seite einen, schätzte die Uhrzeit aber noch, bewegt sich auch nichts. Licht geht', async () => {
		const alt = async (body: object, nr: number) => rufen('POST', '/schalten', { body, cookies: { hus_sitzung: anna }, kopf: { [AUFTRAG_KOPF]: `alte-seite ${nr} ${Math.round(serverzeit() + GILT_MS)}` } });
		for (const body of [{ id: TOR, was: 'zu' }, { id: SCHLOSS, was: 'ab' }, { id: `raum:${g(LADEN).raum}`, was: 'pos', wert: 0 }, { ablauf: 'nacht' }]) expect((await alt(body, 1)).status, JSON.stringify(body)).toBe('ablauf' in body ? 404 : 409);
		s.setzen(TOR, 'closing', { current_position: 80 });
		await bis(() => g(TOR).faehrt === 'zu');
		expect([(await alt({ id: TOR, was: 'stopp' }, 2)).status, (await alt({ id: 'light.kueche_pendel', was: 'an' }, 3)).daten]).toEqual([200, { ok: true }]);
		expect(befehle()).toEqual(['stop_cover', 'turn_on']);
	});
	it('gilt von Programmen alles wie bisher', async () => {
		s.setzen(TOR, 'closing', { current_position: 50 });
		await bis(() => g(TOR).faehrt === 'zu');
		for (const was of ['stopp', 'zu']) expect((await programm({ id: TOR, was })).status).toBe(200);
		expect(befehle(TOR)).toEqual(['stop_cover', 'close_cover']);
		// Für den ganzen Raum anhalten gibt es für sie nicht.
		expect(await programm({ id: 'raum:wohnzimmer', was: 'stopp' })).toMatchObject({ status: 400, daten: { fehler: 'Das geht hier nicht.' } });
	});
});

describe('Rollläden', () => {
	it('hält „Stopp“ für den ganzen Raum an, was fährt, und widerruft das „Zu“, das noch unterwegs ist. Auch für den, der beim Tippen gar nicht mitdurfte', async () => {
		const [zwei, tuer] = ['cover.rollladen_2', 'sensor.terrassentuer_2'];
		s.setzen(zwei, 'open', { current_position: 100 });
		s.setzen(tuer, 'open');
		await bis(() => g(tuer).stand === 'offen');
		const x = seite();
		const raum = `raum:${g(LADEN).raum}`;
		const zu = x.tipp({ id: raum, was: 'pos', wert: 0, ziele: [LADEN] });
		s.setzen(LADEN, 'closing', { current_position: 80 });
		await bis(() => g(LADEN).faehrt === 'zu');
		expect((await x.tipp({ id: raum, was: 'stopp' })()).status).toBe(200);
		expect(s.aufrufe.map((y) => [y.service, y.ziel])).toEqual([['stop_cover', [LADEN]]]);
		s.setzen(tuer, 'closed');
		await bis(() => g(tuer).stand === 'zu');
		expect((await zu()).daten.verfallen).toBe('ueberholt');
		// Und ohne „Stopp“ fährt der auch nicht mit, vor dem die Tür eben noch offen stand.
		await offen(LADEN);
		s.aufrufe.length = 0;
		expect((await seite().tipp({ id: raum, was: 'pos', wert: 0, ziele: [LADEN] })()).status).toBe(200);
		expect(s.aufrufe.flatMap((y) => y.ziel)).toEqual([LADEN]);
	});
	it('„Alle zu“ nimmt einem, der wegen der offenen Tür oben bleiben soll, nicht sein „Stopp“, das noch unterwegs ist', async () => {
		const [zwei, tuer] = ['cover.rollladen_2', 'sensor.terrassentuer_2'];
		s.setzen(zwei, 'closing', { current_position: 60 });
		s.setzen(tuer, 'open');
		await bis(() => g(zwei).faehrt === 'zu' && g(tuer).stand === 'offen');
		const x = seite();
		const stopp = x.tipp({ id: zwei, was: 'stopp' });
		// Die Tür ging erst nach dem Tippen auf: Die Seite nennt ihn mit, der Server lässt ihn aus.
		const r = await x.tipp({ id: `raum:${g(zwei).raum}`, was: 'pos', wert: 0, ziele: [LADEN, zwei] })();
		expect([r.status, r.daten.hinweis]).toEqual([200, 'Rollladen 2 fährt nicht mit, die Tür steht offen.']);
		expect((await stopp()).status).toBe(200);
		expect(befehle(zwei)).toEqual(['stop_cover']);
	});
	it('kommt ein „Stopp“ zu spät, weil dieselbe Seite ihn danach wieder losschickte, erfährt man es', async () => {
		const x = seite();
		const stopp = x.tipp({ id: LADEN, was: 'stopp' });
		expect((await x.tipp({ id: LADEN, was: 'pos', wert: 0 })()).status).toBe(200);
		expect(await stopp()).toMatchObject(verfallen('ueberholt', `${g(LADEN).lang} wurde nicht angehalten, dafür gilt schon etwas Neueres.`));
	});
	it('sagt ein Kontakt an der Tür „offen“, bleibt er oben, auch wenn der eingetragene ausgefallen ist. Meldet sich gar keiner, fährt er nur allein', async () => {
		const [zwei, griff, kontakt] = ['cover.rollladen_2', 'sensor.terrassentuer_2', 'binary_sensor.terrassentuer_2'];
		s.setzen(zwei, 'open', { current_position: 100 });
		s.setzen(griff, 'unavailable', { options: undefined, device_class: undefined });
		s.setzen(kontakt, 'on');
		await neu_bauen();
		await bis(() => g(zwei).kontakt?.stand === 'offen');
		const alle = { id: `raum:${g(zwei).raum}`, was: 'pos', wert: 0, ziele: [zwei] };
		expect((await seite().tipp(alle)()).daten.hinweis).toBe('Rollladen 2 bleibt oben, die Tür steht offen.');
		expect((await seite().tipp({ id: zwei, was: 'pos', wert: 0 })()).status).toBe(400);
		s.setzen(kontakt, 'unavailable');
		await bis(() => g(zwei).kontakt?.stand === null);
		expect((await seite().tipp(alle)()).daten.hinweis).toMatch(/^Rollladen 2 bleibt oben, .+ meldet sich nicht\.$/);
		expect(befehle(zwei)).toEqual([]);
		expect((await seite().tipp({ id: zwei, was: 'pos', wert: 0 })()).status, 'Wer genau diesen schließt, sieht hin').toBe(200);
		s.setzen(griff, 'closed', { options: ['closed', 'tilted', 'open'], device_class: 'enum' });
		s.setzen(kontakt, 'off');
		await neu_bauen();
	});
	it.each([
		['auf', 'noch gar nichts', 100, null],
		['auf', 'nur, dass er losfährt', 100, 'opening'],
		['auf 30 %', 'noch gar nichts', 30, null],
		['auf 30 %', 'nur, dass er losfährt', 30, 'opening']
	])('Fährt er vor der offenen Tür %s und meldet %s, holt ihn ein „Alle zu“ nicht wieder herunter', async (_, _was, wert, meldet) => {
		const [zwei, griff, kontakt] = ['cover.rollladen_2', 'sensor.terrassentuer_2', 'binary_sensor.terrassentuer_2'];
		uhr.vor += 11_000;
		s.setzen(zwei, 'closed', { current_position: 0 });
		s.setzen(griff, 'open');
		s.setzen(kontakt, 'on');
		await bis(() => g(zwei).pos === 0 && g(zwei).kontakt?.stand === 'offen');
		s.taub.add(zwei);
		expect((await seite().tipp({ id: zwei, was: 'pos', wert })()).status).toBe(200);
		if (meldet) {
			s.setzen(zwei, meldet, { current_position: 0 });
			await bis(() => g(zwei).faehrt === 'auf');
		}
		expect((await seite(ben).tipp({ id: `raum:${g(zwei).raum}`, was: 'pos', wert: 0 })()).status).toBe(200);
		expect((await seite(ben).tipp({ id: zwei, was: 'pos', wert: 0 })()).daten.fehler).toMatch(/steht offen, der Rollladen bleibt oben\.$/);
		// Höher darf er.
		expect((await seite(ben).tipp({ id: zwei, was: 'pos', wert: 100 })()).status).toBe(200);
		expect(befehle(zwei)).toEqual([wert === 100 ? 'open_cover' : 'set_cover_position', 'open_cover']);
		s.setzen(griff, 'closed');
		s.setzen(kontakt, 'off');
	});
	it('„Stopp“ für den ganzen Raum erreicht auch den, der losgeschickt ist und seine Fahrt nicht meldet', async () => {
		s.setzen('cover.rollladen_2', 'open', { current_position: 100 });
		s.taub.add(LADEN);
		expect((await seite().tipp({ id: LADEN, was: 'pos', wert: 0 })()).status).toBe(200);
		expect(g(LADEN).faehrt).toBe(null);
		expect((await seite(ben).tipp({ id: `raum:${g(LADEN).raum}`, was: 'stopp' })()).status).toBe(200);
		expect(s.aufrufe.map((y) => [y.service, y.ziel])).toEqual([['close_cover', [LADEN]], ['stop_cover', [LADEN]]]);
		s.taub.delete(LADEN);
	});
	it('ist einer bei „Alle hoch“ schon oben, geht „Stopp“ danach nicht an ihn: Mancher führe damit auf seine Lieblingsstellung', async () => {
		const zwei = 'cover.rollladen_2';
		// Was Hus ihnen im Test davor schickte, ist vorbei.
		uhr.vor += 11_000;
		s.setzen(zwei, 'open', { current_position: 40 });
		await bis(() => g(zwei).pos === 40 && !g(zwei).faehrt);
		s.taub.add(zwei).add(LADEN);
		const raum = `raum:${g(LADEN).raum}`;
		expect((await seite().tipp({ id: raum, was: 'pos', wert: 100 })()).status).toBe(200);
		expect((await seite().tipp({ id: raum, was: 'stopp' })()).status).toBe(200);
		expect(befehle(LADEN)).toEqual(['open_cover']);
		expect(befehle(zwei)).toEqual(['open_cover', 'stop_cover']);
	});
	it('bleibt einer unterwegs stehen, gilt für ihn nicht mehr, was davor getippt wurde. Die anderen fahren', async () => {
		s.setzen('cover.rollladen_2', 'open', { current_position: 100 });
		s.setzen(LADEN, 'closing', { current_position: 60 });
		await bis(() => g(LADEN).faehrt === 'zu' && g('cover.rollladen_2').pos === 100);
		const zu = seite().tipp({ id: `raum:${g(LADEN).raum}`, was: 'pos', wert: 0, ziele: [LADEN, 'cover.rollladen_2'] });
		await warten(5);
		s.setzen(LADEN, 'open', { current_position: 30 });
		await bis(() => g(LADEN).faehrt === null);
		expect(Object.keys((await zu()).daten.fahrten)).toEqual(['cover.rollladen_2']);
		expect([befehle(LADEN), befehle('cover.rollladen_2')]).toEqual([[], ['close_cover']]);
	});
	it('schickte Hus ihn auf eine Stellung, und da ist er, hat ihn niemand angehalten', async () => {
		s.taub.add(LADEN);
		expect((await seite().tipp({ id: LADEN, was: 'pos', wert: 30 })()).status).toBe(200);
		s.setzen(LADEN, 'closing', { current_position: 60 });
		await bis(() => g(LADEN).faehrt === 'zu');
		const zu = seite(ben).tipp({ id: LADEN, was: 'pos', wert: 0 });
		await warten(5);
		s.setzen(LADEN, 'open', { current_position: 31 });
		await bis(() => g(LADEN).faehrt === null);
		expect((await zu()).status).toBe(200);
		expect(befehle(LADEN)).toEqual(['set_cover_position', 'close_cover']);
	});
	it('bekommt er unterwegs ein neues Ziel und hält beim ersten „Stopp“ nicht an, geht das nächste trotzdem hinaus', async () => {
		s.setzen(LADEN, 'closing', { current_position: 80 });
		await bis(() => g(LADEN).faehrt === 'zu');
		s.taub.add(LADEN);
		expect((await seite().tipp({ id: LADEN, was: 'pos', wert: 10 })()).status).toBe(200);
		for (const pos of [70, 60, 50]) {
			s.setzen(LADEN, 'closing', { current_position: pos });
			await bis(() => g(LADEN).pos === pos);
			expect((await seite().tipp({ id: LADEN, was: 'stopp' })()).status).toBe(200);
			uhr.vor += 1500;
		}
		expect(befehle(LADEN)).toEqual(['set_cover_position', 'stop_cover', 'stop_cover', 'stop_cover']);
	});
	it('„Alle zu“ im Raum lässt den aus, den jemand schon angehalten hat, und fährt die anderen', async () => {
		s.setzen('cover.rollladen_2', 'open', { current_position: 100 });
		s.setzen('sensor.terrassentuer_2', 'closed');
		await bis(() => g('sensor.terrassentuer_2')?.stand !== 'offen');
		const x = seite();
		const raum = `raum:${g(LADEN).raum}`;
		const alle = Object.values(haus().geraete).filter((y) => y.art === 'rollladen' && y.raum === g(LADEN).raum).map((y) => y.id);
		const zu = x.tipp({ id: raum, was: 'pos', wert: 0 });
		await x.tipp({ id: LADEN, was: 'stopp' })();
		s.aufrufe.length = 0;
		expect((await zu()).status).toBe(200);
		expect(befehle(LADEN)).toEqual([]);
		expect(s.aufrufe.flatMap((y) => y.ziel).sort()).toEqual(alle.filter((id) => id !== LADEN).sort());
	});
});

describe('Licht', () => {
	const KUECHE = 'raum:kueche';
	it('„An“ überholt das „Alle aus“ davor: Es bleibt hell, und die dunkle Lampe daneben geht nicht mit an', async () => {
		const x = seite();
		const aus = x.tipp({ id: KUECHE, was: 'licht_aus' });
		expect((await x.tipp({ id: KUECHE, was: 'licht_an' })()).status).toBe(200);
		expect((await aus()).daten.verfallen).toBe('ueberholt');
		expect(befehle()).toEqual(['turn_on']);
		expect(s.aufrufe[0].ziel.sort()).toEqual(['light.kueche_decke', 'light.kueche_zeile']);
		await warten(50);
		expect([g('light.kueche_decke').an, g('light.kueche_zeile').an, g('light.kueche_pendel').an]).toEqual([true, true, false]);
	});
	it('kam „Alle aus“ zuerst an, holt „An“ genau die beiden wieder', async () => {
		const x = seite();
		await x.tipp({ id: KUECHE, was: 'licht_aus' })();
		await bis(() => !g('light.kueche_decke').an && !g('light.kueche_zeile').an);
		await x.tipp({ id: KUECHE, was: 'licht_an' })();
		expect(s.aufrufe.at(-1)!.ziel.sort()).toEqual(['light.kueche_decke', 'light.kueche_zeile']);
	});
	it('eine einzelne Lampe, die danach getippt wurde, lässt ein spätes „Alle aus“ in Ruhe', async () => {
		const x = seite();
		const aus = x.tipp({ id: KUECHE, was: 'licht_aus' });
		await x.tipp({ id: 'light.kueche_decke', was: 'hell', wert: 40 })();
		s.aufrufe.length = 0;
		await aus();
		expect(s.aufrufe).toMatchObject([{ service: 'turn_off', ziel: ['light.kueche_zeile'] }]);
	});
	it('zwei Personen zugleich: Jeder schaltet, wie er ankommt', async () => {
		const aus = seite().tipp({ id: KUECHE, was: 'licht_aus' });
		expect((await seite(ben).tipp({ id: 'light.kueche_decke', was: 'an' })()).status).toBe(200);
		expect((await aus()).status).toBe(200);
		expect(befehle()).toEqual(['turn_on', 'turn_off']);
	});
});

it('Die Heizung behält den letzten Wert, auch wenn der davor erst danach ankommt', async () => {
	const x = seite();
	const alt = x.tipp({ id: 'climate.bad', was: 'soll', wert: 23.5 });
	expect((await x.tipp({ id: 'climate.bad', was: 'soll', wert: 24 })()).status).toBe(200);
	expect((await alt()).daten.verfallen).toBe('ueberholt');
	await bis(() => g('climate.bad').soll === 24);
	expect(s.aufrufe.map((y) => y.daten.temperature)).toEqual([24]);
});

describe('Ein Ablauf', () => {
	beforeEach(async () => {
		await db.delete(ablauf);
		s.setzen('script.gute_nacht', 'off');
		await db.insert(ablauf).values({ id: 'nacht', name: 'Gute Nacht', titel: 'Gute Nacht', symbol: 'mond', entity: 'script.gute_nacht', freigabe: false, pruefungen: [] });
		await neu_bauen();
	});
	it('startet nicht mehr, wenn der Tipp zu spät kommt oder dieselbe Seite danach etwas angehalten hat', async () => {
		expect(await seite().tipp({ ablauf: 'nacht' }, 6000)()).toMatchObject(verfallen('zu_alt', 'Gute Nacht: Der Tipp kam zu spät an und gilt nicht mehr. Bitte noch einmal.'));
		const x = seite();
		const nacht = x.tipp({ ablauf: 'nacht' });
		await x.tipp({ id: TOR, was: 'stopp' })();
		expect((await nacht()).daten.verfallen).toBe('ueberholt');
		expect(befehle()).not.toContain('turn_on');
	});
	it('auch nicht, wenn jemand anders danach etwas angehalten hat. Dann sagt er, was', async () => {
		const nacht = seite().tipp({ ablauf: 'nacht' });
		await warten(5);
		await seite(ben).tipp({ id: TOR, was: 'stopp' })();
		expect(await nacht()).toMatchObject(verfallen('gestoppt', 'Gute Nacht startet nicht: Garagentor wurde gerade angehalten.'));
		expect(befehle()).not.toContain('turn_on');
	});
	it('eine Szene nennt, was sie bewegt. Steht das Angehaltene nicht darin, startet sie', async () => {
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['light.sofa', LADEN] });
		// Bis Hus davon weiß, bewegt sie vielleicht alles.
		await bis(() => bewegt_von('scene.kino').includes(LADEN));
		const [x, y] = [seite(), seite()];
		const [mit, ohne] = [x.tipp({ id: 'scene.kino', was: 'an' }), y.tipp({ id: 'scene.kino', was: 'an' })];
		await warten(5);
		await seite(ben).tipp({ id: 'cover.rollladen_4', was: 'stopp' })();
		expect((await ohne()).status).toBe(200);
		await seite(ben).tipp({ id: LADEN, was: 'stopp' })();
		expect((await mit()).daten.fehler).toBe(`${g('scene.kino').lang} startet nicht: ${g(LADEN).lang} wurde gerade angehalten.`);
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['light.sofa'] });
	});
	it('und steht hinter einem Ablauf eine Szene, zählt auch, was er danach prüft', async () => {
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['light.sofa'] });
		await db.insert(ablauf).values({ id: 'kino', name: 'Kino', titel: 'Kino', symbol: 'mond', entity: 'scene.kino', pruefungen: [{ soll: 'zu', text: 'Tor zu', ids: [TOR] }] });
		await neu_bauen();
		const kino = seite().tipp({ ablauf: 'kino' });
		await warten(5);
		await seite(ben).tipp({ id: TOR, was: 'stopp' })();
		expect((await kino()).daten.fehler).toBe('Kino startet nicht: Garagentor wurde gerade angehalten.');
	});
	it('sonst schon', async () => {
		expect((await seite().tipp({ ablauf: 'nacht' })()).status).toBe(200);
		expect(befehle('script.gute_nacht')).toEqual(['turn_on']);
		// Danach macht das Skript im ganzen Haus das Licht aus.
		await bis(() => !g('light.kueche_decke').an && !g('light.kueche_zeile').an);
	});
	it('startet von einer Seite von vor dem Update gar nicht, ob sie keinen Zettel schickt oder die Uhrzeit nur schätzte', async () => {
		const geschaetzt = { cookies: { hus_sitzung: anna }, body: { ablauf: 'nacht' }, kopf: { [AUFTRAG_KOPF]: `alte-seite 1 ${Math.round(serverzeit() + GILT_MS)}` } };
		for (const r of [await alte_seite({ ablauf: 'nacht' }), await rufen('POST', '/schalten', geschaetzt)]) expect(r).toMatchObject({ status: 409, daten: { fehler: 'Diese Seite ist älter als Hus. Bitte neu laden, dann geht es wieder.' } });
		expect(befehle()).toEqual([]);
	});
	it.each([['on', 'unlocked'], ['off', 'locked']])('Hus sieht nicht in ein Skript. Das im Spielhaus sieht selbst nach der Tür, bevor es abschließt (docs/einrichtung.md): %s, %s', async (tuer, riegel) => {
		s.setzen(KONTAKT, tuer);
		await bis(() => g(KONTAKT).stand === (tuer === 'on' ? 'offen' : 'zu'));
		expect((await seite().tipp({ ablauf: 'nacht' })()).status).toBe(200);
		// Erst der Riegel, dann das Licht.
		await bis(() => !g('light.kueche_decke').an && !/ing$/.test(s.zustand(SCHLOSS)!.state));
		expect(s.zustand(SCHLOSS)!.state).toBe(riegel);
	});
});

describe('Eine Gruppe aus zwei Toren', () => {
	const [BEIDE, LINKS, RECHTS] = ['cover.rollladen_2', 'cover.rollladen_3', 'cover.rollladen_4'];
	beforeEach(async () => {
		for (const id of [LINKS, RECHTS]) s.setzen(id, 'open', { device_class: 'garage', current_position: 100 });
		s.setzen(BEIDE, 'open', { entity_id: [LINKS, RECHTS], device_class: undefined });
		await einrichtung_laden(JSON.stringify({ geraete: Object.fromEntries([BEIDE, LINKS, RECHTS].map((id) => [id, { sichtbar: true }])) }));
		await bis(() => [BEIDE, LINKS, RECHTS].every((id) => g(id)?.art === 'tor' && g(id).stand === 'offen'), 8000);
		// Fährt aus dem Test davor noch eins, kommt es erst an.
		await Promise.all([offen(LINKS), offen(RECHTS)]);
		s.aufrufe.length = 0;
	});
	it.each(['dieselbe Seite', 'jemand anders'])('hält %s eins davon an, während das „Schließen“ noch im Netz hängt, fährt nur das andere', async (wer) => {
		const x = seite();
		const zu = x.tipp({ id: BEIDE, was: 'zu' });
		await warten(5);
		expect((await (wer === 'dieselbe Seite' ? x : seite(ben)).tipp({ id: LINKS, was: 'stopp' })()).status).toBe(200);
		expect((await zu()).status).toBe(200);
		expect(s.aufrufe.filter((y) => y.service === 'close_cover').map((y) => y.ziel)).toEqual([[RECHTS]]);
	});
	it('wer beide anhält, hält auch das eine an, das jemand gerade schließt', async () => {
		const zu = seite().tipp({ id: LINKS, was: 'zu' });
		await warten(5);
		expect((await seite(ben).tipp({ id: BEIDE, was: 'stopp' })()).status).toBe(200);
		expect((await zu()).daten.verfallen).toBe('gestoppt');
		expect(befehle()).not.toContain('close_cover');
	});
	it('geht eins auf, sagt das auch die Gruppe, bevor Home Assistant es von ihr weiß, und „Stopp“ geht nur an dieses', async () => {
		for (const id of [LINKS, RECHTS, BEIDE]) s.setzen(id, 'closed', { current_position: 0 });
		await bis(() => g(BEIDE).stand === 'zu');
		s.setzen(LINKS, 'opening', { current_position: 30 });
		await bis(() => g(BEIDE).stand === 'offen');
		expect([g(BEIDE).faehrt, s.zustand(BEIDE)!.state]).toEqual(['auf', 'closed']);
		expect((await seite().tipp({ id: BEIDE, was: 'stopp' })()).status).toBe(200);
		expect(s.aufrufe.map((y) => [y.service, y.ziel])).toEqual([['stop_cover', [LINKS]]]);
	});
	it('steht eins schon, geht „Stopp“ nur an das andere: An manchen ist es derselbe Impuls wie „Fahr los“', async () => {
		s.setzen(RECHTS, 'closing', { current_position: 60 });
		await bis(() => g(RECHTS).faehrt === 'zu');
		s.setzen(RECHTS, 'open', { current_position: 50 });
		s.setzen(LINKS, 'closing', { current_position: 90 });
		await bis(() => g(RECHTS).faehrt === null && g(LINKS).faehrt === 'zu');
		expect((await seite().tipp({ id: BEIDE, was: 'stopp' })()).status).toBe(200);
		await warten(5);
		// „Zu“ geht natürlich an beide.
		expect((await seite().tipp({ id: BEIDE, was: 'zu' })()).status).toBe(200);
		expect(s.aufrufe.map((y) => [y.service, y.ziel])).toEqual([['stop_cover', [LINKS]], ['close_cover', [LINKS, RECHTS]]]);
	});
	it('steht eins schon ganz oben, fährt es bei „Öffnen“ nicht los, und „Stopp“ geht danach nur an das andere', async () => {
		s.setzen(RECHTS, 'closed', { current_position: 0 });
		await bis(() => g(RECHTS).stand === 'zu');
		s.taub.add(BEIDE);
		const x = seite();
		const auf = x.tipp({ id: BEIDE, was: 'auf' });
		const { freigabe } = (await auf()).daten;
		expect((await auf({ beweis: iphone.zustimmen(freigabe) })).status).toBe(200);
		expect((await x.tipp({ id: BEIDE, was: 'stopp' })()).status).toBe(200);
		expect(s.aufrufe.map((y) => [y.service, y.ziel])).toEqual([['open_cover', [RECHTS]], ['stop_cover', [RECHTS]]]);
	});
	it('prüft ein Ablauf die Gruppe, sperrt ihn auch ein „Stopp“ an nur einem davon. Zeigt Hus das nicht einzeln, heißt es wie in Home Assistant', async () => {
		await einrichtung_laden(JSON.stringify({ geraete: { [LINKS]: { sichtbar: false } } }));
		s.setzen('scene.kino', new Date().toISOString(), { entity_id: ['light.sofa'] });
		await db.delete(ablauf);
		await db.insert(ablauf).values({ id: 'kino', name: 'Kino', titel: 'Kino', symbol: 'mond', entity: 'scene.kino', pruefungen: [{ soll: 'zu', text: 'Tore zu', ids: [BEIDE] }] });
		await neu_bauen();
		expect(g(LINKS)).toBeUndefined();
		s.setzen(LINKS, 'closing', { current_position: 80 });
		await bis(() => g(BEIDE).faehrt === 'zu');
		const kino = seite().tipp({ ablauf: 'kino' });
		await warten(5);
		s.setzen(LINKS, 'open', { current_position: 60 });
		await bis(() => g(BEIDE).faehrt === null);
		expect((await kino()).daten.fehler).toBe('Kino startet nicht: Wohnzimmer Rollladen 3 wurde gerade angehalten.');
		expect(befehle()).toEqual([]);
	});
	it('weiß nur die Gruppe, dass es Tore sind, zählt das auch für jedes darin: Fällt eins inzwischen zu, bekommt es nichts mehr', async () => {
		for (const id of [LINKS, RECHTS]) s.setzen(id, 'open', { device_class: undefined });
		s.setzen(BEIDE, 'open', { device_class: 'garage' });
		await neu_bauen();
		const { rufe } = planen(haus(), 'alles', { id: BEIDE, was: 'zu' }, { antriebe });
		expect(rufe[0].ziel).toEqual([LINKS, RECHTS]);
		s.setzen(LINKS, 'closed', { current_position: 0 });
		await bis(() => g(LINKS).stand === 'zu');
		await ausfuehren(rufe, 'tor', false);
		expect(s.aufrufe.map((y) => [y.service, y.ziel])).toEqual([['close_cover', [RECHTS]]]);
		// Und hält jemand eins davon am Taster an, zählt das wie „Stopp“.
		await offen(RECHTS);
		uhr.vor += 11_000;
		const noch_einmal = seite().tipp({ id: BEIDE, was: 'zu' });
		s.setzen(RECHTS, 'closing', { current_position: 80 });
		await bis(() => g(BEIDE).faehrt === 'zu');
		s.setzen(RECHTS, 'open', { current_position: 60 });
		await bis(() => g(BEIDE).faehrt === null);
		expect((await noch_einmal()).daten.verfallen).toBe('gestoppt');
	});
	it('scheitert eins, und das andere fährt trotzdem, geht der nächste Versuch nur noch an das, das steht', async () => {
		await offen(LINKS);
		await offen(RECHTS);
		s.kaputt.add(RECHTS);
		const zu = () => seite().tipp({ id: BEIDE, was: 'zu' })();
		expect(await zu()).toMatchObject({ status: 502, daten: { ungewiss: true } });
		s.kaputt.delete(RECHTS);
		s.setzen(LINKS, 'closing', { current_position: 90 });
		await bis(() => g(BEIDE).faehrt === 'zu');
		s.aufrufe.length = 0;
		expect((await zu()).status).toBe(200);
		expect(s.aufrufe.map((y) => [y.service, y.ziel])).toEqual([['close_cover', [RECHTS]]]);
	});
	it('Links lehnt Home Assistant das „Schließen“ ab, das schon jemand anders gab, rechts geht das eigene durch: Dann heißt es nicht „nicht angenommen“, und unter „Zuletzt“ steht es auch', async () => {
		s.setzen(RECHTS, 'unavailable');
		await bis(() => !meldet_sich(RECHTS));
		s.haengt.add('close_cover');
		s.stoerung.code = 'service_validation_error';
		const eins = seite().tipp({ id: BEIDE, was: 'zu' })();
		await bis(() => s.aufrufe.length === 1);
		s.setzen(RECHTS, 'open', { current_position: 100 });
		await bis(() => meldet_sich(RECHTS));
		const zwei = seite(ben).tipp({ id: BEIDE, was: 'zu' })();
		await bis(() => s.aufrufe.length === 2);
		s.haengt.clear();
		expect((await eins).daten).toEqual({ fehler: 'Home Assistant hat das nicht angenommen.' });
		expect(await zwei).toMatchObject({ status: 502, daten: { ungewiss: true } });
		expect(s.aufrufe.map((y) => [y.service, y.ziel])).toEqual([['close_cover', [LINKS]], ['close_cover', [RECHTS]]]);
		expect(await texte()).toHaveLength(1);
	});
	it('nimmt eins „Stopp“ nicht an, hält das andere trotzdem an, und Hus sagt, welches', async () => {
		for (const id of [LINKS, RECHTS]) s.setzen(id, 'closing', { current_position: 80 });
		await bis(() => g(BEIDE).faehrt === 'zu');
		s.kaputt.add(RECHTS);
		const r = await seite().tipp({ id: BEIDE, was: 'stopp' })();
		s.kaputt.delete(RECHTS);
		expect(r).toMatchObject({ status: 502, daten: { ungewiss: true, fehler: `„Stopp“ kam bei ${g(RECHTS).lang} nicht an. Sieh nach, ob es noch fährt.` } });
		expect(s.aufrufe.map((y) => y.ziel)).toEqual([[LINKS], [RECHTS]]);
		await bis(() => g(LINKS).faehrt === null);
	});
	it.each<[string, string, Record<string, unknown>]>([['fällt aus', 'unavailable', { entity_id: undefined }], ['bleibt bei „schließt gerade“ hängen', 'closing', {}]])('Die Gruppe %s, ihre Tore melden weiter: Dann zählt, was die sagen, und alles geht an jedes für sich', async (_, sagt, mehr) => {
		s.setzen(LINKS, 'closing', { current_position: 80 });
		s.setzen(BEIDE, sagt, mehr);
		await bis(() => g(BEIDE).faehrt === 'zu' && (sagt !== 'unavailable' || !meldet_sich(BEIDE)));
		expect(g(BEIDE)).toMatchObject({ stand: 'offen', weg: false });
		// Links schließt schon.
		expect((await seite().tipp({ id: BEIDE, was: 'zu' })()).status).toBe(200);
		expect(s.aufrufe.map((y) => [y.service, y.ziel])).toEqual([['close_cover', [RECHTS]]]);
		expect((await seite().tipp({ id: BEIDE, was: 'stopp' })()).status).toBe(200);
		expect(befehle(LINKS)).toEqual(['stop_cover']);
		await bis(() => [LINKS, RECHTS].every((id) => !/ing$/.test(s.zustand(id)!.state)) && g(BEIDE).faehrt === null);
		await bis(async () => (await texte()).includes(`${g(BEIDE).lang} angehalten`));
		for (const id of [LINKS, RECHTS]) s.setzen(id, 'closed', { current_position: 0 });
		await bis(() => g(BEIDE).stand === 'zu');
		if (sagt !== 'unavailable') return;
		s.aufrufe.length = 0;
		const auf = seite().tipp({ id: BEIDE, was: 'auf' });
		expect((await auf({ beweis: iphone.zustimmen((await auf()).daten.freigabe) })).status).toBe(200);
		expect(s.aufrufe.map((y) => [y.service, y.ziel])).toEqual([['open_cover', [LINKS, RECHTS]]]);
	});
	it('meldet sich beim Schließen eins einen Augenblick nicht, heißt es „geschlossen“, sobald es wieder da ist. Kommt es nicht wieder, „nicht bestätigt“', async () => {
		const [erst, dann] = [`${g(BEIDE).lang}: Schließen angefordert`, `${g(BEIDE).lang} geschlossen`];
		for (const kommt of [true, false]) {
			await db.delete(protokoll);
			s.setzen(RECHTS, 'closed', { current_position: 0 });
			await offen(LINKS);
			await bis(() => g(BEIDE).stand === 'offen' && !g(BEIDE).faehrt);
			s.taub.add(LINKS);
			expect((await seite().tipp({ id: BEIDE, was: 'zu' })()).status).toBe(200);
			s.setzen(RECHTS, 'unavailable');
			s.setzen(LINKS, 'closed', { current_position: 0 });
			// Home Assistant nennt sie dann „zu“: Wer schweigt, zählt dort nicht.
			s.setzen(BEIDE, 'closed');
			await bis(() => g(BEIDE).weg);
			expect(g(BEIDE).fehlt).toEqual([g(RECHTS).lang]);
			await warten(40);
			expect(await texte()).toEqual([erst]);
			if (kommt) s.setzen(RECHTS, 'closed');
			else uhr.vor += 601_000;
			await bis(async () => (await texte())[0] === (kommt ? dann : `${erst}, nicht bestätigt`));
			s.taub.delete(LINKS);
		}
		s.setzen(RECHTS, 'closed', { current_position: 0 });
	});
	it('fehlt eins, das sie noch nennt, ist sie nicht „zu“, sondern meldet sich nicht', async () => {
		s.setzen(LINKS, 'opening', { current_position: 40 });
		s.setzen(BEIDE, 'closed');
		s.setzen(RECHTS, 'closed', { current_position: 0 });
		await bis(() => g(BEIDE).stand === 'offen');
		s.entfernen(LINKS);
		await bis(() => g(BEIDE).weg);
		expect(g(BEIDE).stand).toBeNull();
		s.dazu(LINKS, 'open', { device_class: 'garage', current_position: 100, friendly_name: 'Wohnzimmer Rollladen 3' }, 'wohnzimmer');
		await bis(() => g(BEIDE).stand === 'offen');
	});
	it('kommt eins unten an und steht die Gruppe damit wieder still, hat sie niemand angehalten. Auch ein Ablauf von davor startet noch', async () => {
		uhr.vor += 11_000;
		await db.delete(ablauf);
		await db.insert(ablauf).values({ id: 'nacht', name: 'Gute Nacht', titel: 'Gute Nacht', symbol: 'mond', entity: 'script.gute_nacht', freigabe: false, pruefungen: [] });
		await neu_bauen();
		s.taub.add('script.gute_nacht');
		s.setzen(RECHTS, 'closing', { current_position: 10 });
		s.setzen(BEIDE, 'closing');
		await bis(() => g(BEIDE).faehrt === 'zu');
		const [zu, nacht] = [seite().tipp({ id: BEIDE, was: 'zu' }), seite().tipp({ ablauf: 'nacht' })];
		await warten(5);
		s.setzen(RECHTS, 'closed', { current_position: 0 });
		s.setzen(BEIDE, 'open');
		await bis(() => g(BEIDE).faehrt === null);
		expect([(await zu()).status, (await nacht()).status]).toEqual([200, 200]);
		expect(s.aufrufe.map((y) => [y.service, y.ziel])).toEqual([['close_cover', [LINKS]], ['turn_on', ['script.gute_nacht']]]);
		s.taub.delete('script.gute_nacht');
	});
});

describe('Unmittelbar bevor es hinausgeht, zählt das Haus von jetzt:', () => {
	it('Geht die Tür auf, während der Tipp noch unterwegs ist, bleibt der Riegel drin, auch wenn der Plan schon stand', async () => {
		const ab = seite().tipp({ id: SCHLOSS, was: 'ab' });
		const { rufe } = planen(haus(), 'alles', { id: SCHLOSS, was: 'ab' });
		s.setzen(KONTAKT, 'on');
		await bis(() => g(KONTAKT).stand === 'offen');
		expect(await ab()).toMatchObject({ status: 400, daten: { fehler: 'Garagentür steht noch offen.' } });
		await expect(ausfuehren(rufe, 'schloss', false)).rejects.toThrow('Garagentür steht noch offen.');
		expect([befehle(), await texte()]).toEqual([[], []]);
	});
	it('Meldet sich der Kontakt nicht, schließt Hus nicht ab und sagt, warum', async () => {
		s.setzen(KONTAKT, 'unavailable');
		await bis(() => g(KONTAKT).weg);
		for (const senden of [seite().tipp({ id: SCHLOSS, was: 'ab' }), () => programm({ id: SCHLOSS, was: 'ab' })]) expect((await senden()).daten.fehler).toBe('Garagentür: Hus schließt nicht ab, denn der Kontakt „Garagentür“ meldet sich nicht.');
		expect(befehle()).toEqual([]);
	});
	it('Fehlt ein Kontakt, den die Gruppe an der Tür noch nennt, bleibt der Riegel drin, und Hus nennt ihn', async () => {
		const FLUEGEL = 'binary_sensor.tuerfluegel';
		s.dazu(FLUEGEL, 'on', { device_class: 'door', friendly_name: 'Türflügel' }, 'garage');
		s.setzen(KONTAKT, 'off', { entity_id: [FLUEGEL] });
		try {
			await bis(() => g(SCHLOSS).kontakt?.stand === 'offen', 8000);
			s.entfernen(FLUEGEL);
			await bis(() => g(SCHLOSS).kontakt?.fehlt === 'Türflügel');
			expect(g(SCHLOSS).kontakt!.stand).toBe('zu');
			for (const r of [await seite().tipp({ id: SCHLOSS, was: 'ab' })(), await programm({ id: SCHLOSS, was: 'ab' })]) expect(r).toMatchObject({ status: 400, daten: { fehler: 'Garagentür: Hus schließt nicht ab, denn der Kontakt „Türflügel“ meldet sich nicht.' } });
			expect(befehle()).toEqual([]);
		} finally {
			s.setzen(KONTAKT, 'off', { entity_id: undefined });
			await neu_bauen();
			await bis(() => !g(SCHLOSS).kontakt?.fehlt && g(SCHLOSS).kontakt?.stand === 'zu', 8000);
		}
	});
	describe('Hat die Gruppe an der Tür andere Mitglieder als eben noch,', () => {
		const [INNEN, FLUEGEL, FREMD] = ['binary_sensor.innere_gruppe', 'binary_sensor.fluegel', 'binary_sensor.haustuer'];
		const ab = () => seite().tipp({ id: SCHLOSS, was: 'ab' })();
		afterEach(async () => {
			s.setzen(FREMD, 'off');
			s.setzen(KONTAKT, 'off', { entity_id: undefined });
			for (const id of [INNEN, FLUEGEL]) s.entfernen(id);
			await neu_einlesen();
		});
		it('zählt das neue sofort, nicht erst, wenn Hus in drei Sekunden neu einliest', async () => {
			s.setzen(KONTAKT, 'off', { entity_id: [FREMD] });
			await bis(() => g(SCHLOSS).kontakt?.stand === 'zu');
			s.setzen(FREMD, 'on');
			await bis(() => g(FREMD).stand === 'offen');
			expect(g(SCHLOSS).kontakt).toMatchObject({ stand: 'offen' });
			expect(await ab()).toMatchObject({ status: 400, daten: { fehler: 'Garagentür steht noch offen.' } });
			expect(befehle()).toEqual([]);
		});
		it('ist eins, von dem Hus noch gar keine Meldungen bekommt, nicht zu, auch wenn es das beim letzten Einlesen war', async () => {
			// Einen Kontakt ohne Klasse zeigt Hus nicht, also hört es auch nicht auf ihn.
			s.dazu(FLUEGEL, 'off', { friendly_name: 'Türflügel' }, 'garage');
			await neu_einlesen();
			s.setzen(FLUEGEL, 'on');
			s.setzen(KONTAKT, 'off', { entity_id: [FLUEGEL] });
			await bis(() => g(SCHLOSS).kontakt?.fehlt === 'Türflügel', 1000);
			expect((await ab()).daten.fehler).toBe('Garagentür: Hus schließt nicht ab, denn der Kontakt „Türflügel“ meldet sich nicht.');
			await bis(() => g(SCHLOSS).kontakt?.stand === 'offen', 8000);
			expect([(await ab()).daten.fehler, befehle()]).toEqual(['Garagentür steht noch offen.', []]);
		});
		it.each([['on', 'Garagentür steht noch offen.'], ['unavailable', 'Garagentür: Hus schließt nicht ab, denn der Kontakt „Innere Gruppe“ meldet sich nicht.']])('zählt auch eine Gruppe in der Gruppe: Sie sagt „%s“, alles darum herum „zu“', async (sagt, fehler) => {
			s.dazu(FLUEGEL, 'off', { device_class: 'door', friendly_name: 'Türflügel' }, 'garage');
			s.dazu(INNEN, 'off', { device_class: 'door', friendly_name: 'Innere Gruppe', entity_id: [FLUEGEL] }, 'garage');
			s.setzen(KONTAKT, 'off', { entity_id: [INNEN] });
			await neu_einlesen();
			expect(g(SCHLOSS).kontakt).toMatchObject({ stand: 'zu' });
			s.setzen(INNEN, sagt);
			// Gleich, nicht erst mit dem nächsten Einlesen.
			await bis(() => g(SCHLOSS).kontakt?.stand === 'offen' || !!g(SCHLOSS).kontakt?.fehlt, 1000);
			expect(await ab()).toMatchObject({ status: 400, daten: { fehler } });
			expect(befehle()).toEqual([]);
		});
	});
	it('Schließt ein Tor schon, schickt „Schließen“ nichts mehr und klingt wie ein Erfolg: Der zweite Impuls hielte es an', async () => {
		s.setzen(TOR, 'closing', { current_position: 80 });
		await bis(() => g(TOR).faehrt === 'zu');
		// Wer eben aufwachte, sieht noch „offen“ und tippt auf „Schließen“.
		const r = await seite().tipp({ id: TOR, was: 'zu' })();
		expect(r).toMatchObject({ status: 200, daten: { ok: true, fahrten: { [TOR]: { meldet: true } } } });
		expect((await programm({ id: TOR, was: 'zu' })).status).toBe(200);
		await warten(40);
		expect([befehle(TOR), await texte()]).toEqual([[], []]);
		// „Stopp“ geht, und dass es wieder steht, erkennt die Seite an der Nummer.
		expect((await seite().tipp({ id: TOR, was: 'stopp' })()).status).toBe(200);
		await bis(() => g(TOR).faehrt === null);
		expect(g(TOR).fahrten![TOR]).toBeGreaterThan(r.daten.fahrten[TOR].nach[TOR]);
	});
	it.each<[string, [string, number | undefined]]>([['fährt es schon auf', ['opening', 10]], ['steht es schon oben', ['open', 100]], ['steht es offen, und wie weit, sagt es nie', ['open', undefined]]])('Dasselbe beim Öffnen: Während Face ID wartet, macht es jemand anders. %s, geht nichts mehr hinaus', async (_, [stand, current_position]) => {
		s.setzen(TOR, 'closed', { current_position: 0 });
		await bis(() => g(TOR).stand === 'zu');
		const auf = seite().tipp({ id: TOR, was: 'auf' });
		const beweis = iphone.zustimmen((await auf()).daten.freigabe);
		s.setzen(TOR, stand, { current_position });
		await bis(() => g(TOR).stand === 'offen');
		expect((await auf({ beweis })).status).toBe(200);
		await warten(40);
		expect([befehle(TOR), await texte()]).toEqual([[], []]);
	});
	it('Tippen zwei kurz nacheinander dasselbe, noch bevor sich das Tor meldet, geht eins hinaus. Nach fünf Sekunden darf es der Nächste noch einmal versuchen', async () => {
		s.taub.add(TOR);
		const eins = await seite().tipp({ id: TOR, was: 'zu' })();
		const zwei = await seite(ben).tipp({ id: TOR, was: 'zu' })();
		// Seine Seite erfährt, dass es an dem ersten hängt: Hielt es inzwischen jemand am Taster an, weiß Hus davon nichts.
		expect([eins.status, zwei.status, zwei.daten.fahrten[TOR]]).toEqual([200, 200, { ...eins.daten.fahrten[TOR], schon: true }]);
		expect(befehle(TOR)).toEqual(['close_cover']);
		await bis(async () => (await texte()).join() === 'Garagentor: Schließen angefordert');
		uhr.vor += 5000;
		expect((await seite(ben).tipp({ id: TOR, was: 'zu' })()).status).toBe(200);
		expect(befehle(TOR)).toEqual(['close_cover', 'close_cover']);
		// Rollläden bekommen ein Ziel, keinen Impuls.
		s.taub.add(LADEN);
		for (const wer of [anna, ben]) expect((await seite(wer).tipp({ id: LADEN, was: 'pos', wert: 0 })()).status).toBe(200);
		expect(befehle(LADEN)).toEqual(['close_cover', 'close_cover']);
	});
	describe('Hängt der Zweite nur am Ersten, erfährt seine Seite es so,', () => {
		const [LAUT, STILL, BEIDE] = ['cover.tor_laut', 'cover.tor_still', 'cover.tor_beide'];
		beforeEach(async () => {
			for (const id of [LAUT, STILL]) s.dazu(id, 'open', { friendly_name: id === LAUT ? 'Laut' : 'Still', device_class: 'garage' }, 'garage');
			s.dazu(BEIDE, 'open', { friendly_name: 'Beide', device_class: 'garage', entity_id: [LAUT, STILL] }, 'garage');
			await neu_einlesen();
			await einrichtung_laden(JSON.stringify({ geraete: Object.fromEntries([LAUT, STILL, BEIDE].map((id) => [id, { sichtbar: true }])) }));
			// Das eine fuhr schon einmal, und Hus hat es gesehen. Das andere kennt nur „offen“ und „zu“.
			s.setzen(LAUT, 'opening');
			await bis(() => g(LAUT)?.faehrt === 'auf');
			s.setzen(LAUT, 'open');
			await bis(() => g(LAUT).faehrt === null && g(STILL).stand === 'offen');
			for (const id of [LAUT, STILL]) s.taub.add(id);
		});
		afterEach(async () => {
			for (const id of [LAUT, STILL, BEIDE]) s.entfernen(id);
			await neu_einlesen();
		});
		it.each<[string, string, string[], object]>([
			['dass sie nur zehn Sekunden damit rechnet, wenn das Tor sonst meldet, dass es fährt', LAUT, [LAUT], { meldet: true, schon: true }],
			['wie die Seite des Ersten, wenn es nur „offen“ und „zu“ kennt: Es fährt vielleicht noch', STILL, [STILL], { meldet: false }],
			['wie die Seite des Ersten, wenn das nur bei einem von zweien so ist', BEIDE, [LAUT, STILL], { meldet: true }]
		])('%s', async (_, id, tore, erwartet) => {
			const eins = await seite().tipp({ id, was: 'zu' })();
			const zwei = await seite(ben).tipp({ id, was: 'zu' })();
			expect([eins.status, zwei.status, s.aufrufe.map((x) => [x.service, x.ziel])]).toEqual([200, 200, [['close_cover', tore]]]);
			const { nach } = eins.daten.fahrten[id];
			expect([eins.daten.fahrten[id], zwei.daten.fahrten[id]]).toEqual([{ meldet: tore.includes(LAUT), nach }, { ...erwartet, nach }]);
		});
	});
	it.each<[string, string, string]>([
		['das erste ab', 'service_validation_error', 'zu'],
		['auf das erste einen Fehler, nach dem niemand weiß, ob es trotzdem fährt', 'home_assistant_error', 'zu'],
		['auf „Öffnen“ so einen Fehler', 'home_assistant_error', 'auf']
	])('Lehnt Home Assistant %s, geht das zweite gleich hinaus. Fährt das Tor dann doch, zählt das', async (_, code, was) => {
		const [stand, current_position, dienst] = was === 'zu' ? ['open', 100, 'close_cover'] : ['closed', 0, 'open_cover'];
		s.setzen(TOR, stand as string, { current_position });
		await bis(() => g(TOR).stand === (was === 'zu' ? 'offen' : 'zu'));
		const noch_einmal = async () => {
			const tipp = seite().tipp({ id: TOR, was });
			const r = await tipp();
			return r.daten.freigabe ? tipp({ beweis: iphone.zustimmen(r.daten.freigabe) }) : r;
		};
		s.taub.add(TOR);
		s.stoerung.code = code;
		expect(await noch_einmal()).toMatchObject({ status: 502, daten: code === 'home_assistant_error' ? { ungewiss: true } : {} });
		expect([(await noch_einmal()).status, befehle(TOR)], 'Auch das gescheiterte war bei Home Assistant').toEqual([200, [dienst, dienst]]);
		// Jetzt ist es unterwegs, und noch ein Impuls hielte es an.
		s.setzen(TOR, was === 'zu' ? 'closing' : 'opening', { current_position: 50 });
		await bis(() => !!g(TOR).faehrt);
		expect([(await noch_einmal()).status, befehle(TOR).length]).toEqual([200, 2]);
		// Unter „Zuletzt“ steht nur beim zweiten, dass es geklappt hat.
		s.setzen(TOR, was === 'zu' ? 'closed' : 'open', { current_position: was === 'zu' ? 0 : 100 });
		const [ja, offen_geblieben] = was === 'zu' ? ['Garagentor geschlossen', 'Garagentor: Schließen angefordert, nicht bestätigt'] : ['Garagentor geöffnet', 'Garagentor: Öffnen angefordert, nicht bestätigt'];
		await bis(async () => (await texte()).includes(ja));
		expect((await texte()).sort()).toEqual((code === 'home_assistant_error' ? [ja, offen_geblieben] : [ja]).sort());
	});
	it('Geht „Öffnen“ hinaus, während das Tor unten ankommt, sagt es „zu“ erst danach: „Stopp“ gilt trotzdem dem Öffnen', async () => {
		s.setzen(TOR, 'closing', { current_position: 10 });
		await bis(() => g(TOR).faehrt === 'zu');
		s.taub.add(TOR);
		const auf = seite().tipp({ id: TOR, was: 'auf' });
		expect((await auf({ beweis: iphone.zustimmen((await auf()).daten.freigabe) })).status).toBe(200);
		s.setzen(TOR, 'closed', { current_position: 0 });
		await bis(() => g(TOR).stand === 'zu');
		expect((await seite(ben).tipp({ id: TOR, was: 'stopp' })()).status).toBe(200);
		expect(befehle(TOR)).toEqual(['open_cover', 'stop_cover']);
	});
	it('Reißt die Leitung mitten im Ruf ab, verschluckt auch das den nächsten nicht', async () => {
		s.taub.add(TOR);
		s.haengt.add('close_cover');
		const eins = seite().tipp({ id: TOR, was: 'zu' })();
		await bis(() => befehle(TOR).length === 1);
		s.abreissen();
		expect(await eins).toMatchObject({ status: 502, daten: { ungewiss: true, fehler: 'Home Assistant hat nicht mehr geantwortet. Sieh nach, ob es trotzdem geklappt hat.' } });
		s.haengt.clear();
		await bis(() => haus().leitung === 'ja', 8000);
		expect([(await seite(ben).tipp({ id: TOR, was: 'zu' })()).status, befehle(TOR).length]).toEqual([200, 2]);
	});
	it.each([[false], [true]])('Hängt das erste noch bei Home Assistant, geht das zweite nicht hinaus und bekommt dieselbe Antwort (scheitert: %s)', async (scheitert) => {
		s.taub.add(TOR);
		s.haengt.add('close_cover');
		if (scheitert) s.stoerung.code = 'home_assistant_error';
		const eins = seite().tipp({ id: TOR, was: 'zu' })();
		await bis(() => befehle(TOR).length === 1);
		let fertig = 0;
		const andere = [seite(ben).tipp({ id: TOR, was: 'zu' })(), programm({ id: TOR, was: 'zu' })].map((x) => x.finally(() => fertig++));
		await warten(60);
		expect(fertig, 'Noch weiß es niemand').toBe(0);
		s.haengt.clear();
		const [erste, ben_, prog] = [await eins, ...(await Promise.all(andere))];
		expect([erste.status, ben_.status, prog.status]).toEqual(Array(3).fill(scheitert ? 502 : 200));
		expect(befehle(TOR)).toEqual(['close_cover']);
		// Unter „Zuletzt“ steht es einmal, bei dem, der es losschickte.
		await bis(async () => (await texte()).join() === `Garagentor: Schließen angefordert${scheitert ? ', nicht bestätigt' : ''}`);
		if (scheitert) expect([(await seite(ben).tipp({ id: TOR, was: 'zu' })()).status, befehle(TOR).length]).toEqual([200, 2]);
	});
	it('Auch ein Kontakt, den Hus nicht zeigt, hält den Riegel auf. Und fehlt er in Home Assistant ganz, weiß es niemand', async () => {
		await einrichtung_laden(JSON.stringify({ geraete: { [KONTAKT]: { sichtbar: false } } }));
		const ab = () => seite().tipp({ id: SCHLOSS, was: 'ab' })();
		try {
			expect(g(KONTAKT)).toBeUndefined();
			const { rufe } = planen(haus(), 'alles', { id: SCHLOSS, was: 'ab' });
			s.setzen(KONTAKT, 'on');
			await bis(() => g(SCHLOSS).kontakt?.stand === 'offen');
			await expect(ausfuehren(rufe, 'schloss', false)).rejects.toThrow('Garagentür steht noch offen.');
			for (const r of [await ab(), await programm({ id: SCHLOSS, was: 'ab' })]) expect(r).toMatchObject({ status: 400, daten: { fehler: 'Garagentür steht noch offen.' } });
			expect(befehle()).toEqual([]);
			s.setzen(KONTAKT, 'off');
			await bis(() => g(SCHLOSS).kontakt?.stand === 'zu');
			expect((await ab()).status).toBe(200);
			expect(befehle()).toEqual(['lock']);
			s.setzen(KONTAKT, 'unavailable');
			await bis(() => !!g(SCHLOSS).kontakt?.fehlt);
			expect((await ab()).daten.fehler).toBe('Garagentür: Hus schließt nicht ab, denn der Kontakt „Garagentür“ meldet sich nicht.');
		} finally {
			s.setzen(KONTAKT, 'off');
			await einrichtung_laden(JSON.stringify({ geraete: { [KONTAKT]: { sichtbar: true } } }));
			await bis(() => g(KONTAKT)?.stand === 'zu');
		}
	});
	it('Ein Tor, das zu ist, bekommt kein „Stopp“, auch nicht, während Hus gerade ein „Öffnen“ aufschreibt. An manchen wäre das ein Öffnen', async () => {
		s.setzen(TOR, 'closed', { current_position: 0 });
		await bis(() => g(TOR).stand === 'zu');
		const auf = seite().tipp({ id: TOR, was: 'auf' });
		const { freigabe } = (await auf()).daten;
		aufschreiben.schliessen();
		const oeffnen = auf({ beweis: iphone.zustimmen(freigabe) });
		await aufschreiben.steht();
		expect(await seite(ben).tipp({ id: TOR, was: 'stopp' })()).toMatchObject({ status: 400, daten: { fehler: 'Garagentor ist schon zu.' } });
		aufschreiben.oeffnen();
		// Und das Öffnen geht danach auch nicht mehr hinaus.
		expect((await oeffnen).daten.verfallen).toBe('gestoppt');
		expect(befehle()).toEqual([]);
	});
	it('Ging „Öffnen“ hinaus, hält „Stopp“ es an, noch bevor es sich meldet. Heißt es nach zehn Sekunden immer noch „zu“, ist es zu', async () => {
		s.setzen(TOR, 'closed', { current_position: 0 });
		await bis(() => g(TOR).stand === 'zu');
		const oeffnen = async () => {
			const auf = seite().tipp({ id: TOR, was: 'auf' });
			return auf({ beweis: iphone.zustimmen((await auf()).daten.freigabe) });
		};
		// Home Assistant nimmt es an, aber das Tor rührt sich nicht.
		s.taub.add(TOR);
		expect((await oeffnen()).status).toBe(200);
		expect((await seite().tipp({ id: TOR, was: 'stopp' })()).status).toBe(200);
		expect(befehle()).toEqual(['open_cover', 'stop_cover']);
		await warten(5);
		expect((await oeffnen()).status).toBe(200);
		uhr.vor += 10_500;
		s.aufrufe.length = 0;
		expect((await seite().tipp({ id: TOR, was: 'stopp' })()).status).toBe(400);
		expect(befehle()).toEqual([]);
		s.taub.delete(TOR);
	});
	it.each<[string, () => unknown]>([
		['Wird das Haus neu gebaut', neu_bauen],
		['Wird das Haus neu eingelesen', neu_einlesen],
		['Bekommt das Tor einen anderen Namen', () => s.setzen(TOR, 'closed', { friendly_name: 'Garagentor vorn' })],
		['Meldet es sich einen Augenblick nicht', () => (s.setzen(TOR, 'unavailable'), s.setzen(TOR, 'closed'))]
	])('%s, kaum dass „Öffnen“ hinausging, kommt „zu“ noch einmal. Das sagt nichts, und „Stopp“ geht trotzdem', async (_, umbau) => {
		s.setzen(TOR, 'closed', { current_position: 0 });
		await bis(() => g(TOR).stand === 'zu');
		s.taub.add(TOR);
		const auf = seite().tipp({ id: TOR, was: 'auf' });
		expect((await auf({ beweis: iphone.zustimmen((await auf()).daten.freigabe) })).status).toBe(200);
		await umbau();
		// Was danach kommt, kommt auch danach an.
		s.setzen('climate.bad', 'heat', { temperature: 19 });
		await bis(() => g('climate.bad').soll === 19);
		expect((await seite().tipp({ id: TOR, was: 'stopp' })()).status).toBe(200);
		expect(befehle(TOR)).toEqual(['open_cover', 'stop_cover']);
		s.setzen(TOR, 'closed', { friendly_name: 'Garagentor' });
	});
	it('Halten zwei zugleich an, geht ein „Stopp“ hinaus: Der zweite Impuls ließe manches Tor wieder losfahren', async () => {
		s.setzen(TOR, 'closing', { current_position: 50 });
		await bis(() => g(TOR).faehrt === 'zu');
		const stopp = (wer = anna) => seite(wer).tipp({ id: TOR, was: 'stopp' })();
		expect((await Promise.all([stopp(), stopp(ben)])).map((r) => r.status)).toEqual([200, 200]);
		await bis(() => g(TOR).faehrt === null);
		uhr.vor += 1500;
		expect((await stopp()).daten, 'Es steht, und das weiß Hus').toEqual({ ok: true, fahrten: {} });
		expect(befehle(TOR)).toEqual(['stop_cover']);
		// Kam das erste nicht durch und es fährt weiter, geht das nächste hinaus.
		s.setzen(TOR, 'closing', { current_position: 40 });
		await bis(() => g(TOR).faehrt === 'zu');
		s.taub.add(TOR);
		for (const _ of [1, 2]) {
			await stopp();
			uhr.vor += 1500;
		}
		expect(befehle(TOR)).toEqual(['stop_cover', 'stop_cover', 'stop_cover']);
		s.taub.delete(TOR);
	});
});

it('Tippt jemand vor Schreck zweimal auf „Stopp“, geht eins hinaus. Nach einer Sekunde das nächste, solange es noch fahren könnte', async () => {
	const tippen = async (id: string) => {
		s.taub.add(id);
		const x = seite();
		await x.tipp({ id, was: 'zu' })();
		const stopp = async () => expect((await x.tipp({ id, was: 'stopp' })()).status).toBe(200);
		await stopp();
		await stopp();
		const gleich = befehle(id);
		uhr.vor += 1100;
		await stopp();
		const danach = befehle(id);
		uhr.vor += 11_000;
		await stopp();
		return [gleich, danach, befehle(id).slice(danach.length)];
	};
	const wie_oft = [['close_cover', 'stop_cover'], ['close_cover', 'stop_cover', 'stop_cover'], []];
	s.dazu('cover.hoftor', 'open', { device_class: 'gate', friendly_name: 'Hoftor' }, 'garage');
	await bis(() => !!g('cover.hoftor'), 8000);
	expect(await tippen('cover.hoftor'), 'Von dem weiß niemand, ob es fährt').toEqual(wie_oft);
	// Dieses sagt es sonst gleich. Schweigt es jetzt, kam es wohl nicht los. Aber vielleicht hängt nur die Meldung.
	await seite().tipp({ id: TOR, was: 'zu' })();
	await bis(() => g(TOR).stand === 'zu');
	await offen(TOR);
	s.aufrufe.length = 0;
	expect(await tippen(TOR)).toEqual(wie_oft);
	s.entfernen('cover.hoftor');
});

describe('Unter „Zuletzt“', () => {
	it('steht „geschlossen“ erst, wenn das Tor zu ist, und Programme erfahren es auch dann erst', async () => {
		const gehoert: string[] = [];
		const ab = zuhoeren((e) => e.art === 'protokoll' && gehoert.push(e.daten.text));
		await seite().tipp({ id: TOR, was: 'zu' })();
		expect([await texte(), gehoert]).toEqual([['Garagentor: Schließen angefordert'], []]);
		await bis(() => g(TOR).stand === 'zu');
		await bis(async () => (await texte())[0] === 'Garagentor geschlossen');
		await bis(() => gehoert.length === 1);
		expect(gehoert).toEqual(['Garagentor geschlossen']);
		ab();
	});
	it('hielt es jemand an, bleibt es dabei, auch wenn es später jemand anders schließt', async () => {
		await seite().tipp({ id: TOR, was: 'zu' })();
		await bis(() => g(TOR).faehrt === 'zu');
		await seite(ben).tipp({ id: TOR, was: 'stopp' })();
		await bis(async () => (await texte()).length === 2);
		s.setzen(TOR, 'closed', { current_position: 0 });
		await bis(() => g(TOR).stand === 'zu');
		await warten(40);
		expect((await texte()).sort()).toEqual(['Garagentor angehalten', 'Garagentor: Schließen angefordert']);
	});
	it('meldet ein Tor weder Fahrt noch Halt, weiß es niemand. Schließt es später jemand anders, bleibt es dabei', async () => {
		s.taub.add(TOR);
		await seite().tipp({ id: TOR, was: 'zu' })();
		await seite(ben).tipp({ id: TOR, was: 'stopp' })();
		await bis(async () => (await texte()).includes('Garagentor: Stopp angefordert'));
		s.taub.delete(TOR);
		uhr.vor += 11_000;
		s.setzen(TOR, 'closed', { current_position: 0 });
		await bis(() => g(TOR).stand === 'zu');
		await bis(async () => (await texte()).every((t) => t.endsWith('nicht bestätigt')));
		expect((await texte()).sort()).toEqual(['Garagentor: Schließen angefordert, nicht bestätigt', 'Garagentor: Stopp angefordert, nicht bestätigt']);
	});
	it('meldet es nach „Stopp“ immer weiter dasselbe, steht nach 75 Sekunden „nicht bestätigt“ da', async () => {
		s.setzen(TOR, 'closing', { current_position: 50 });
		await bis(() => g(TOR).faehrt === 'zu');
		s.taub.add(TOR);
		expect((await seite().tipp({ id: TOR, was: 'stopp' })()).status).toBe(200);
		await bis(async () => (await texte())[0] === 'Garagentor: Stopp angefordert');
		await warten(40);
		uhr.vor += 70_000;
		await warten(1200);
		expect(await texte()).toEqual(['Garagentor: Stopp angefordert']);
		uhr.vor += 5000;
		await bis(async () => (await texte())[0] === 'Garagentor: Stopp angefordert, nicht bestätigt');
		s.taub.delete(TOR);
	});
	it('steht „geöffnet“ erst, sobald das Tor aufgeht, und „aufgeschlossen“ mit dem Riegel. Programme erfahren es auch dann erst', async () => {
		const gehoert: string[] = [];
		const ab = zuhoeren((e) => e.art === 'protokoll' && gehoert.push(e.daten.text));
		for (const [id, zu, los, auf, angefordert, fertig] of [[TOR, 'closed', 'opening', 'open', 'Garagentor: Öffnen angefordert', 'Garagentor geöffnet'], [SCHLOSS, 'locked', 'unlocking', 'unlocked', 'Garagentür: Aufschließen angefordert', 'Garagentür aufgeschlossen']]) {
			await db.delete(protokoll);
			gehoert.length = 0;
			s.setzen(id, zu, id === TOR ? { current_position: 0 } : {});
			await bis(() => (id === TOR ? g(TOR).stand === 'zu' : g(SCHLOSS).zu === true));
			s.taub.add(id);
			const x = seite().tipp({ id, was: 'auf' });
			expect((await x({ beweis: iphone.zustimmen((await x()).daten.freigabe) })).status).toBe(200);
			await warten(40);
			expect([await texte(), gehoert]).toEqual([[angefordert], []]);
			s.setzen(id, los, id === TOR ? { current_position: 5 } : {});
			if (id === SCHLOSS) {
				await bis(() => g(SCHLOSS).faehrt === 'auf');
				await warten(40);
				expect([await texte(), gehoert], 'Der Riegel bewegt sich erst').toEqual([[angefordert], []]);
				s.setzen(id, auf);
			}
			await bis(async () => (await texte())[0] === fertig && gehoert.length === 1);
			expect(gehoert).toEqual([fertig]);
			s.taub.delete(id);
		}
		ab();
	});
	it('ging ein Tor nie auf, steht das auch da', async () => {
		s.setzen(TOR, 'closed', { current_position: 0 });
		await bis(() => g(TOR).stand === 'zu');
		s.taub.add(TOR);
		const x = seite().tipp({ id: TOR, was: 'auf' });
		expect((await x({ beweis: iphone.zustimmen((await x()).daten.freigabe) })).status).toBe(200);
		uhr.vor += 76_000;
		await bis(async () => (await texte())[0] === 'Garagentor: Öffnen angefordert, nicht bestätigt');
		s.taub.delete(TOR);
	});
	it('half „Stopp“ nichts, steht das da, und Programme hören nichts von „angehalten“', async () => {
		const gehoert: string[] = [];
		const ab = zuhoeren((e) => e.art === 'protokoll' && gehoert.push(e.daten.art));
		s.setzen(TOR, 'closing', { current_position: 80 });
		await bis(() => g(TOR).faehrt === 'zu');
		s.taub.add(TOR);
		expect((await seite().tipp({ id: TOR, was: 'stopp' })()).daten.fahrten[TOR], 'Es sagt selbst, wann es steht').toMatchObject({ meldet: true });
		await bis(async () => (await texte())[0] === 'Garagentor: Stopp angefordert');
		uhr.vor += 3500;
		s.setzen(TOR, 'closing', { current_position: 60 });
		await bis(async () => (await texte())[0] === 'Garagentor: Stopp angefordert, fuhr weiter');
		s.setzen(TOR, 'closed', { current_position: 0 });
		await warten(60);
		expect([await texte(), gehoert]).toEqual([['Garagentor: Stopp angefordert, fuhr weiter'], []]);
		ab();
		s.taub.delete(TOR);
	});
	it('gehört ein „Stopp“ zu der Fahrt, bei der es kam: Antwortet Home Assistant erst, wenn schon die nächste läuft, hält die keins davon an', async () => {
		s.setzen(TOR, 'closing', { current_position: 90 });
		await bis(() => g(TOR).faehrt === 'zu');
		s.taub.add(TOR);
		s.haengt.add('stop_cover');
		const eins = seite().tipp({ id: TOR, was: 'stopp' })();
		await bis(() => befehle(TOR).length === 1);
		s.setzen(TOR, 'open', { current_position: 85 });
		await bis(() => g(TOR).faehrt === null);
		// Ben lässt es wieder fahren und hält gleich noch einmal an.
		expect((await seite(ben).tipp({ id: TOR, was: 'zu' })()).status).toBe(200);
		s.setzen(TOR, 'closing', { current_position: 80 });
		await bis(() => g(TOR).faehrt === 'zu');
		const zwei = seite(ben).tipp({ id: TOR, was: 'stopp' })();
		await bis(() => befehle(TOR).length === 3);
		expect(befehle(TOR)).toEqual(['stop_cover', 'close_cover', 'stop_cover']);
		s.haengt.delete('stop_cover');
		expect([(await eins).status, (await zwei).status]).toEqual([200, 200]);
		const stopps = async () => (await texte()).filter((x) => /angehalten|Stopp/.test(x));
		await bis(async () => (await stopps()).join() === 'Garagentor: Stopp angefordert,Garagentor: Stopp angefordert');
		await warten(40);
		expect(await stopps(), 'Es fährt ja').not.toContain('Garagentor angehalten');
		s.setzen(TOR, 'open', { current_position: 70 });
		await bis(async () => (await stopps())[0] === 'Garagentor angehalten');
		expect(await stopps()).toHaveLength(2);
	});
	it('blieb es von selbst stehen, auch', async () => {
		await seite().tipp({ id: TOR, was: 'zu' })();
		await bis(() => g(TOR).faehrt === 'zu');
		s.setzen(TOR, 'open', { current_position: 70 });
		await bis(() => g(TOR).faehrt === null);
		s.setzen(TOR, 'closed', { current_position: 0 });
		await warten(40);
		expect(await texte()).toEqual(['Garagentor: Schließen angefordert']);
	});
	it('ist es beim Schloss genauso', async () => {
		s.taub.add(SCHLOSS);
		await seite().tipp({ id: SCHLOSS, was: 'ab' })();
		expect(await texte()).toEqual(['Garagentür: Abschließen angefordert']);
		s.taub.delete(SCHLOSS);
		s.setzen(SCHLOSS, 'locked');
		await bis(async () => (await texte())[0] === 'Garagentür abgeschlossen');
	});
	it('steht nichts, wenn es jemand anders öffnete, während Hus noch aufschrieb', async () => {
		s.setzen(TOR, 'closed', { current_position: 0 });
		await bis(() => g(TOR).stand === 'zu');
		const auf = seite().tipp({ id: TOR, was: 'auf' });
		const { freigabe } = (await auf()).daten;
		aufschreiben.schliessen();
		const oeffnen = auf({ beweis: iphone.zustimmen(freigabe) });
		await aufschreiben.steht();
		s.setzen(TOR, 'open', { current_position: 100 });
		await bis(() => g(TOR).stand === 'offen');
		aufschreiben.oeffnen();
		expect((await oeffnen).status).toBe(200);
		expect([befehle(TOR), await texte()]).toEqual([[], []]);
	});
	it('auch wenn das Schloss schneller ist, als Hus aufschreibt', async () => {
		s.taub.add(SCHLOSS);
		nachtragen.schliessen();
		const ab = seite().tipp({ id: SCHLOSS, was: 'ab' })();
		await nachtragen.steht();
		s.setzen(SCHLOSS, 'locked');
		await bis(() => g(SCHLOSS).zu === true);
		nachtragen.oeffnen();
		expect((await ab).status).toBe(200);
		await bis(async () => (await texte())[0] === 'Garagentür abgeschlossen');
		s.taub.delete(SCHLOSS);
	});
	it('geht das Tor erst nach zwei Minuten zu, war das jemand anders', async () => {
		s.taub.add(TOR);
		await seite().tipp({ id: TOR, was: 'zu' })();
		s.taub.delete(TOR);
		uhr.vor += 121_000;
		s.setzen(TOR, 'closed', { current_position: 0 });
		await bis(() => g(TOR).stand === 'zu');
		await bis(async () => (await texte())[0] === 'Garagentor: Schließen angefordert, nicht bestätigt');
	});
	it('fuhr der Riegel ins Leere, weil die Tür inzwischen aufging, heißt es nicht „abgeschlossen“', async () => {
		s.taub.add(SCHLOSS);
		await seite().tipp({ id: SCHLOSS, was: 'ab' })();
		s.taub.delete(SCHLOSS);
		s.setzen(KONTAKT, 'on');
		await bis(() => g(KONTAKT).stand === 'offen');
		s.setzen(SCHLOSS, 'locked');
		await bis(() => g(SCHLOSS).zu === true);
		await warten(40);
		expect(await texte()).toEqual(['Garagentür: Abschließen angefordert']);
	});
	it('wartet „Stopp“ nicht auf die Datenbank, auch die Antwort nicht', async () => {
		s.setzen(TOR, 'closing', { current_position: 50 });
		await bis(() => g(TOR).faehrt === 'zu');
		aufschreiben.schliessen();
		expect((await seite().tipp({ id: TOR, was: 'stopp' })()).status).toBe(200);
		await aufschreiben.steht();
		expect([befehle(TOR), await texte()]).toEqual([['stop_cover'], []]);
		aufschreiben.oeffnen();
		await bis(async () => (await texte()).length === 1);
	});
});

it('Der Strom sagt gleich zu Beginn, wie spät es beim Server ist', async () => {
	const e = mithoeren((await rufen('GET', '/live', { cookies: { hus_sitzung: anna } })).antwort);
	// Baut Hus gerade um, kommt es gleich noch einmal.
	await bis(() => e.von('haus').length > 0);
	expect(e.ereignisse[0].art).toBe('uhr');
	expect(Math.abs(e.ereignisse[0].daten - (serverzeit() - uhr.vor))).toBeLessThan(2000);
	await e.schliessen();
});
