/** Von der Steckdose bis aufs Handy: Eine Maschine wird fertig, und wer es wissen will, erfährt es. Dazu die Einstellungen im eigenen Konto. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import type { Messpunkt } from '#lib/durchgang';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { benutzer, fertigMeldung, geraet, pushAnmeldung, zugang, type Benutzer } from '#lib/server/db/schema';
import { haus, haus_beenden, maschinen_pruefen, meldende_maschinen, verbinden } from '#lib/server/haus';
import { ANFANG, gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';

const schicken = vi.hoisted(() => vi.fn(async (_g: { endpoint: string }, _inhalt: string) => ({ statusCode: 201 })));
vi.mock('web-push', async (echt) => ({ ...((await echt()) as object), sendNotification: schicken }));
vi.mock('./umgebung', async (echt) => {
	const { publicKey, privateKey } = (await vi.importActual<typeof import('web-push')>('web-push')).generateVAPIDKeys();
	return { ...((await echt()) as object), VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: 'mailto:anna@example.net' };
});

const WM = 'binary_sensor.waschmaschine';
const STROM = 'sensor.waschmaschine_leistung';
const jetzt = ANFANG / 1000;
/** Eine Wäsche von 90 Minuten, seit fünf Minuten zu Ende, und danach 1,6 W. Es ist die erste, die Hus sieht. */
const ab = jetzt - 5700;
const watt = (m: number) => (m < 4 ? 90 : m < 20 ? 1900 : m < 82 ? 110 : 400);
const WAESCHE: Messpunkt[] = [...Array.from({ length: 360 }, (_, i): Messpunkt => [ab + i * 15, watt(i / 4) * (1 + ((i % 5) - 2) / 100)]), [ab + 5400, 1.6]];
const gleich = () => new Promise((f) => setTimeout(f, 80));

let s: Spielhaus;
let anna: Benutzer;
let ida: Benutzer;
const kekse: Record<string, Record<string, string>> = {};
gestellte_zeit();
beforeAll(async () => {
	for (const m of ['log', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ zeit: 'tag', erlebt: true });
	s.zaehler_anhalten();
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await db.insert(geraet).values({ id: WM, art: 'maschine', symbol: 'waschmaschine', angaben: { leistung: STROM } });
	[anna, ida] = [await person('Anna', { ruheVon: null, ruheBis: null }), await person('Ida', { rolle: 'kind' })];
	for (const [name, id] of [['anna', anna.id], ['ida', ida.id], ['wand', (await person('Küche', { rolle: 'anzeige' })).id]]) kekse[name] = { hus_sitzung: (await sitzung_anlegen(id)).id };
	await db.insert(pushAnmeldung).values({ benutzerId: anna.id, endpunkt: 'https://push.example.net/anna', p256dh: 'p', auth: 'a' });
	s.erlebt(STROM, [[20 * 3600, '1.6'], ...WAESCHE.map(([t, w]): [number, string] => [jetzt - t, w.toFixed(1)])]);
	s.setzen(STROM, 'unavailable');
	await verbinden();
	await bis(() => haus().leitung === 'ja');
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

it('Sobald die Steckdose sagt, dass die Maschine steht, kommt eine, mit Namen und Uhrzeit. Schweigt sie, weiß es niemand', async () => {
	await maschinen_pruefen();
	await gleich();
	expect(schicken).not.toHaveBeenCalled();
	s.setzen(STROM, '1.6');
	await bis(async () => (await maschinen_pruefen(), haus().geraete[WM].an === false));
	await gleich();
	expect(schicken, 'nach fünf Minuten könnte es bei einer fremden Maschine noch eine Pause sein').not.toHaveBeenCalled();
	vi.setSystemTime((jetzt + 360) * 1000);
	await bis(async () => {
		await maschinen_pruefen();
		await gleich();
		return schicken.mock.calls.length > 0;
	});
	expect(JSON.parse(schicken.mock.calls[0][1])).toMatchObject({ titel: 'Waschmaschine ist fertig', text: expect.stringMatching(/^Seit (gestern, )?\d\d:\d\d Uhr\.$/), pfad: `/geraet/${WM}` });
	await maschinen_pruefen();
	await gleich();
	expect(schicken).toHaveBeenCalledTimes(1);
});

describe('Einstellungen › Konto', () => {
	const sehen = async (wer: string) => (await rufen('GET', '/einstellungen/konto', { cookies: kekse[wer], daten: 'rahmen' })).daten.mitteilungen;
	const tun = (wer: string, aktion: string, felder: Record<string, string>) => rufen('POST', '/einstellungen', { aktion, felder, cookies: kekse[wer] });
	const wm = (an: boolean) => [{ id: WM, name: 'Waschmaschine', symbol: 'waschmaschine', an }];
	/** Weder Klingel noch Kamera sind hier eingerichtet. */
	const NICHTS = { klingel: null, person: null, stoerung: [], heizung: [], abwesend: [] };
	/** Nur bei Erwachsenen (abwesend_haus.test.ts). */
	const TUEREN = [{ id: 'tueren', name: 'Türen und Fenster', symbol: 'tuer-offen', an: true }];

	it('zeigt die Maschinen, deren Strom Hus liest, und die eigene Nachtruhe, auch Kindern', async () => {
		expect(meldende_maschinen()).toEqual([{ id: WM, name: 'Waschmaschine', symbol: 'waschmaschine' }]);
		expect([await sehen('anna'), await sehen('ida')]).toEqual([{ ...NICHTS, maschinen: wm(true), abwesend: TUEREN, ruhe: null }, { ...NICHTS, maschinen: wm(true), ruhe: { von: 22, bis: 7 } }]);
	});
	it('jede Person stellt nur für sich um', async () => {
		expect((await tun('ida', 'melden', { id: WM, an: 'aus' })).status).toBe(200);
		expect((await tun('ida', 'nachtruhe', { an: 'an', von: '20', bis: '6' })).status).toBe(200);
		expect([await sehen('anna'), await sehen('ida')]).toEqual([{ ...NICHTS, maschinen: wm(true), abwesend: TUEREN, ruhe: null }, { ...NICHTS, maschinen: wm(false), ruhe: { von: 20, bis: 6 } }]);
		await tun('ida', 'nachtruhe', { an: 'aus' });
		await tun('ida', 'melden', { id: WM, an: 'an' });
		expect(await sehen('ida')).toEqual({ ...NICHTS, maschinen: wm(true), ruhe: null });
	});
	it('nimmt nur Maschinen, die es gibt, und zwei verschiedene volle Stunden', async () => {
		const vorher = [await db.select().from(fertigMeldung), await sehen('ida')];
		for (const id of ['', 'light.kueche_decke', 'binary_sensor.gibt_es_nicht']) expect((await tun('ida', 'melden', { id, an: 'aus' })).daten.fehler, id).toContain('gibt es nicht mehr');
		for (const [von, bis] of [['', ''], ['22', ''], ['24', '7'], ['-1', '7'], ['x', '7'], ['7', '7'], ['1.5', '7']]) expect((await tun('ida', 'nachtruhe', { an: 'an', von, bis })).status, `${von}–${bis}`).toBe(400);
		expect([await db.select().from(fertigMeldung), await sehen('ida')]).toEqual(vorher);
	});
	it('ein Bildschirm an der Wand stellt nichts um, und ohne Anmeldung niemand', async () => {
		for (const [aktion, felder] of [['melden', { id: WM, an: 'aus' }], ['nachtruhe', { an: 'aus' }]] as const) {
			expect((await tun('wand', aktion, felder)).status, aktion).toBe(403);
			expect((await rufen('POST', '/einstellungen', { aktion, felder })).status, aktion).toBe(401);
		}
	});
	it('gelöscht wird es mit der Person', async () => {
		await tun('ida', 'melden', { id: WM, an: 'aus' });
		await db.delete(benutzer).where(eq(benutzer.id, ida.id));
		expect((await db.select().from(fertigMeldung)).map((z) => z.benutzerId)).not.toContain(ida.id);
	});
});
