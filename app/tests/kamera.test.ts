/** Kameras: wer ihre Bilder sieht und wann, was dafür an Home Assistant geht, und das Livebild aus Stücken. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { alter_text, gleiches_bild } from '#lib/kamera';
import { anfang, aufholen, danach, film_text, frage_nach, liste_lesen, schritt } from '#lib/film';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { geraet_anpassen } from '#lib/server/anpassen';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { geraet, zugang } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { grundriss_fehler } from '#lib/server/grundriss_pruefen';
import { haus, haus_beenden, neu_bauen, verbinden } from '#lib/server/haus';
import { ingress_konfig_setzen } from '#lib/server/ingress';
import { ablesen, bauplan, zuhoeren, type HaZustand, type Register } from '#lib/server/ha/modell';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';

const GARTEN = 'camera.garten';
const SCHALTER = 'input_boolean.kameras';

describe('Im Modell', () => {
	const z = (state: string, attributes: Record<string, unknown> = {}): HaZustand => ({ state, attributes, seit: 0 });
	const register: Register = { bereiche: [{ area_id: 'garten', name: 'Garten' }], etagen: [], geraete: [], entities: [GARTEN, 'switch.a'].map((entity_id) => ({ entity_id, area_id: 'garten' })) };
	const w = { sichtbar: true, name: null, symbol: null, raum: null, art: null, rang: null, angaben: null };
	const plan = (zustaende: Map<string, HaZustand>, ...l: object[]) => bauplan(register, zustaende, { raeume: new Map(), geraete: new Map((l as { id: string }[]).map((x) => [x.id, { ...w, ...x }])) });
	const da = (schalter = 'on') => new Map([[GARTEN, z('idle', { friendly_name: 'Garten Kamera' })], ['switch.a', z(schalter)]]);

	it('kommt eine Kamera nur auf Wunsch: Ob Hus Bilder zeigt, entscheidet der Haushalt', () => {
		const p = plan(da());
		expect(p.geraete.has(GARTEN)).toBe(false);
		expect(p.kandidaten.find((k) => k.id === GARTEN)).toMatchObject({ art: 'kamera', sichtbar: false });
		expect(plan(da(), { id: GARTEN, name: 'Einfahrt' }).geraete.get(GARTEN)).toMatchObject({ art: 'kamera', name: 'Einfahrt', lang: 'Kamera Einfahrt', symbol: 'kamera' });
		expect(plan(da(), { id: GARTEN }).geraete.get(GARTEN)!.lang).toBe('Kamera');
	});
	it('bleibt eine Kamera eine, und nichts anderes wird zu einer', () => {
		expect(plan(da(), { id: GARTEN, art: 'schalter' }).geraete.get(GARTEN)!.art).toBe('kamera');
		expect(plan(da(), { id: 'switch.a', art: 'kamera' }).geraete.has('switch.a')).toBe(false);
	});
	it('ist sie an, solange ihr Schalter es ist. Meldet der sich nicht, weiß es niemand', () => {
		const mit = (s?: string) => {
			const l = da(s);
			if (!s) l.delete('switch.a');
			const p = plan(l, { id: GARTEN, angaben: { schalter: 'switch.a' } });
			expect(zuhoeren(p)).toContain('switch.a');
			return ablesen(p.geraete.get(GARTEN)!, l);
		};
		expect(mit('on')).toMatchObject({ an: true, weg: false });
		expect(mit('off')).toMatchObject({ an: false, weg: false });
		for (const s of ['unavailable', 'unknown', undefined]) expect(mit(s).weg, s).toBe(true);
		// An einer Steckdose meldet sie sich ausgeschaltet nicht mehr. Dann ist sie aus und lässt sich einschalten.
		const stromlos = (schalter: string) => {
			const l = da(schalter).set(GARTEN, z('unavailable'));
			return ablesen(plan(l, { id: GARTEN, angaben: { schalter: 'switch.a' } }).geraete.get(GARTEN)!, l);
		};
		expect(stromlos('off')).toMatchObject({ an: false, weg: false });
		expect(stromlos('on').weg).toBe(true);
		const ohne = plan(da('off'), { id: GARTEN });
		expect(ablesen(ohne.geraete.get(GARTEN)!, da('off'))).toMatchObject({ an: true, weg: false });
	});
});

describe('In der Einrichtung', () => {
	it('gibt es Schalter und Art nur bei Kameras', async () => {
		await expect(einrichtung_laden(JSON.stringify({ geraete: { 'light.a': { angaben: { schalter: SCHALTER } } } }))).rejects.toThrow('ist keine Kamera');
		await expect(einrichtung_laden(JSON.stringify({ geraete: { 'switch.a': { art: 'kamera' } } }))).rejects.toThrow('ist keine Kamera');
	});
	it('steht im Grundriss, wo sie hängt und wohin sie schaut', () => {
		const mit = (k: unknown) => grundriss_fehler({ etagen: { eg: { raeume: { a: { feld: [[0, 0, 3, 3]] } }, kameras: k } } });
		expect(mit([{ id: GARTEN, ort: [1, 2], blick: 200 }, { id: 'camera.b', ort: [0, 0], blick: 0, weite: 8 }])).toBeNull();
		for (const falsch of [{}, [{}], [{ id: 'light.a', ort: [1, 2], blick: 0 }], [{ id: GARTEN, ort: [1], blick: 0 }], [{ id: GARTEN, ort: [1, 2] }], [{ id: GARTEN, ort: [1, 2], blick: 400 }], [{ id: GARTEN, ort: [1, 2], blick: 0, weite: 0 }], [{ id: GARTEN, ort: [1, 2], blick: 0, zoom: 2 }]]) expect(mit(falsch), JSON.stringify(falsch)).toContain('„kameras“');
	});
});

describe('Bilder', () => {
	let s: Spielhaus;
	let kekse: Record<string, Record<string, string>>;
	let schluessel: string;
	const bild = (wer: string, id = GARTEN, g = 'klein') => rufen('GET', `/kameras/${id}/bild?g=${g}`, { cookies: kekse[wer] });
	const live = (wer: string, datei: string, id = GARTEN) => rufen('GET', `/kameras/${id}/live/${datei}`, { cookies: kekse[wer] });
	const geholt = () => s.abrufe.filter((x) => x.startsWith('/api/camera_proxy/') || x.startsWith('/api/hls/'));

	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		konfig_setzen(konfig_bilden({}));
		await leeren();
		s = await spielhaus({ zeit: 'weg' });
		s.zaehler_anhalten();
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await db.insert(geraet).values([{ id: GARTEN, sichtbar: true, name: 'Garten', angaben: { schalter: SCHALTER } }, { id: 'camera.garage', sichtbar: true, name: 'Garage' }, { id: SCHALTER, sichtbar: true, angaben: { zweck: 'kameras' } }]);
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		const [anna, ida] = [await person('Anna', { haBenutzerId: 'ha-anna' }), await person('Ida', { rolle: 'kind' })];
		kekse = { anna: { hus_sitzung: (await sitzung_anlegen(anna.id)).id }, ida: { hus_sitzung: (await sitzung_anlegen(ida.id)).id }, niemand: {} };
		schluessel = (await schluessel_anlegen({ name: 'Skript', bereich: 'haushalt', von: anna.id })).klartext;
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		konfig_setzen(undefined);
		ingress_konfig_setzen(undefined);
		vi.restoreAllMocks();
	});
	beforeEach(async () => {
		s.kaputt.clear();
		s.film.clear();
		s.setzen(SCHALTER, 'on');
		s.setzen(GARTEN, 'idle');
		await bis(() => haus().geraete[GARTEN].an === true && !haus().geraete[GARTEN].weg);
		// Ein Standbild liegt eine knappe Sekunde im Speicher.
		await new Promise((f) => setTimeout(f, 950));
		s.abrufe.length = 0;
	});

	it('sehen Erwachsene, Kinder nicht, und ohne Anmeldung niemand, auch nicht mit einem Schlüssel', async () => {
		const r = await bild('anna');
		expect([r.status, r.kopf.get('content-type'), r.kopf.get('cache-control'), r.kopf.get('x-content-type-options')]).toEqual([200, 'image/png', 'no-store', 'nosniff']);
		expect(new Uint8Array(await r.antwort.arrayBuffer()).slice(1, 4)).toEqual(new TextEncoder().encode('PNG'));
		s.abrufe.length = 0;
		s.film.set(GARTEN, 'abc');
		for (const datei of ['master_playlist.m3u8', 'playlist.m3u8', 'init.mp4', 'segment/0.m4s']) {
			expect((await live('ida', datei)).status, datei).toBe(403);
			expect((await live('niemand', datei)).status, datei).toBe(401);
		}
		expect((await bild('ida')).status).toBe(403);
		expect((await bild('niemand')).status).toBe(401);
		expect((await rufen('GET', `/kameras/${GARTEN}/bild`, { kopf: { authorization: `Bearer ${schluessel}` }, herkunft: null })).status).toBe(401);
		expect(geholt()).toEqual([]);
	});
	it('gehen auch in Home Assistant geöffnet, dort gilt die Person, die davorsitzt', async () => {
		ingress_konfig_setzen({ anmeldung: 'eingeladen' });
		const kopf = { 'x-ingress-path': '/api/hassio_ingress/abc', 'x-remote-user-id': 'ha-anna', 'x-remote-user-name': 'anna', 'x-forwarded-host': 'ha.test:8123' };
		const r = await rufen('GET', `/kameras/${GARTEN}/bild?g=klein`, { von: '172.30.32.2', kopf, cookies: kekse.ida });
		expect([r.status, r.kopf.get('content-type')]).toEqual([200, 'image/png']);
		ingress_konfig_setzen(undefined);
	});
	it('gibt es nur von Kameras, die Hus zeigt, und nur in drei Größen', async () => {
		for (const id of ['camera.nachbar', 'light.sofa', '__proto__', 'constructor', 'camera.garten%2F..%2F..%2Fconfig']) expect((await bild('anna', id)).status, id).toBe(404);
		expect((await bild('anna', GARTEN, 'riesig')).status).toBe(400);
		expect(geholt()).toEqual([]);
		await db.update(geraet).set({ sichtbar: false });
		await neu_bauen();
		expect((await bild('anna')).status).toBe(404);
		await db.update(geraet).set({ sichtbar: true });
		await neu_bauen();
		for (const g of ['klein', 'mittel', 'gross']) await bild('anna', GARTEN, g);
		expect(geholt()).toEqual(['320&height=180', '960&height=540', '1920&height=1080'].map((x) => `/api/camera_proxy/${GARTEN}?width=${x}`));
	});
	it('holt Hus einmal, auch wenn mehrere Seiten zugleich fragen, und den Token nennt es nur im Kopf', async () => {
		const alle = await Promise.all(Array.from({ length: 6 }, () => bild('anna')));
		expect(alle.map((r) => r.status)).toEqual(Array(6).fill(200));
		await bild('anna');
		expect(geholt()).toHaveLength(1);
		expect(geholt()[0]).not.toContain(TOKEN);
		await new Promise((f) => setTimeout(f, 950));
		await bild('anna');
		expect(geholt()).toHaveLength(2);
	});
	it('gibt es keine, solange der Schalter aus ist, auch keins, das eben noch unterwegs war', async () => {
		const unterwegs = bild('anna');
		s.setzen(SCHALTER, 'off');
		await bis(() => haus().geraete[GARTEN].an === false);
		expect([200, 409]).toContain((await unterwegs).status);
		const r = await bild('anna');
		expect([r.status, r.daten.fehler]).toEqual([409, 'Kamera Garten ist aus.']);
		s.film.set(GARTEN, 'abc');
		expect((await live('anna', 'master_playlist.m3u8')).status).toBe(409);
		// Die andere hat keinen Schalter.
		expect((await bild('anna', 'camera.garage')).status).toBe(200);
	});
	it('scheitert mit einem Satz, wenn die Kamera nicht will', async () => {
		s.kaputt.add(GARTEN);
		const r = await bild('anna');
		expect([r.status, r.daten.fehler]).toEqual([503, 'Die Kamera liefert gerade kein Bild.']);
		s.setzen(GARTEN, 'unavailable');
		await bis(() => haus().geraete[GARTEN].weg);
		expect((await bild('anna')).daten.fehler).toBe('Kamera Garten meldet sich nicht.');
	});

	it('Livebild: Hus reicht nur Liste und Stücke durch und von der Abfrage nur, was dazugehört', async () => {
		expect((await live('anna', 'playlist.m3u8')).status, 'noch nicht angefangen').toBe(404);
		expect((await live('anna', 'master_playlist.m3u8')).status, 'kann die Kamera nicht').toBe(503);
		s.film.set(GARTEN, 'abc-123');
		s.abrufe.length = 0;
		const erste = await live('anna', 'master_playlist.m3u8');
		expect([erste.status, erste.kopf.get('content-type'), erste.kopf.get('cache-control')]).toEqual([200, 'application/vnd.apple.mpegurl', 'no-store']);
		const liste = await erste.antwort.text();
		expect(liste).toContain('playlist.m3u8');
		expect(liste).not.toContain('abc-123');
		expect((await live('anna', 'playlist.m3u8?_HLS_msn=4&_HLS_part=2&token=x&_HLS_msn=9')).status).toBe(200);
		for (const datei of ['init.mp4', 'segment/0.m4s', 'segment/0.1.m4s']) expect((await live('anna', datei)).status, datei).toBe(200);
		expect(s.abrufe).toEqual(['master_playlist.m3u8', 'playlist.m3u8?_HLS_msn=4&_HLS_part=2', 'init.mp4', 'segment/0.m4s', 'segment/0.1.m4s'].map((x) => `/api/hls/abc-123/${x}`));
		s.abrufe.length = 0;
		for (const datei of ['geheim.txt', 'segment/0.m4s.bak', 'segment/..%2F..%2Fconfig', '..%2F..%2F..%2Fapi%2Fstates', 'segment/x.m4s']) expect((await live('anna', datei)).status, datei).toBe(404);
		expect(s.abrufe).toEqual([]);
		// Home Assistant hat neu angefangen, die alte Adresse gilt nicht mehr.
		s.film.set(GARTEN, 'neu');
		expect((await live('anna', 'playlist.m3u8')).status).toBe(404);
		await live('anna', 'master_playlist.m3u8');
		expect((await live('anna', 'playlist.m3u8')).status).toBe(200);
	});
	it('Livebild: Geht die Kamera aus, während ein Stück unterwegs ist, kommt es nicht mehr an', async () => {
		s.film.set(GARTEN, 'abc');
		await live('anna', 'master_playlist.m3u8');
		let los = () => {};
		s.bremse.film = new Promise((f) => (los = f));
		const unterwegs = live('anna', 'segment/0.1.m4s');
		await bis(() => s.abrufe.some((x) => x.endsWith('segment/0.1.m4s')));
		s.setzen(SCHALTER, 'off');
		await bis(() => haus().geraete[GARTEN].an === false);
		los();
		s.bremse.film = undefined;
		expect((await unterwegs).status).toBe(409);
	});
	it('Einstellungen: „An mit“ nimmt nur Schalter und nur bei Kameras', async () => {
		const nie = async () => expect.unreachable();
		await geraet_anpassen('camera.garage', { schalter: SCHALTER }, nie);
		expect(haus().geraete['camera.garage'].schalter).toBe(SCHALTER);
		await expect(geraet_anpassen('camera.garage', { schalter: 'light.sofa' }, nie)).rejects.toThrow('Diesen Schalter gibt es');
		await expect(geraet_anpassen('light.sofa', { schalter: SCHALTER }, nie)).rejects.toThrow('Diesen Schalter gibt es');
		await geraet_anpassen('camera.garage', { schalter: null }, nie);
		expect(haus().geraete['camera.garage'].schalter).toBeUndefined();
	});
});

describe('Wie alt ein Bild ist', () => {
	it('steht dabei, sobald es nicht mehr das von eben ist', () => {
		const am = Date.parse('2026-12-24T09:42:00Z');
		expect([0, 6, 7, 59, 60, 200, 3599, 3600, -5].map((s) => alter_text(am, am + s * 1000))).toEqual(['gerade eben', 'gerade eben', 'vor 7\u00a0Sek.', 'vor 59\u00a0Sek.', 'vor 1\u00a0Min.', 'vor 3\u00a0Min.', 'vor 59\u00a0Min.', 'von 10:42', 'gerade eben']);
		expect([14, 40, 24 * 9].map((h) => alter_text(am, am + h * 3_600_000))).toEqual(['von gestern, 10:42', 'von Do., 24.\u00a0Dez., 10:42', 'von Do., 24.\u00a0Dez., 10:42']);
	});
	it('zählt nur ein neues: Dieselben Bytes noch einmal sind keins', () => {
		const b = (...x: number[]) => new Uint8Array(x);
		expect([gleiches_bild(b(1, 2), b(1, 2)), gleiches_bild(b(1, 2), b(1, 3)), gleiches_bild(b(1, 2), b(1, 2, 3)), gleiches_bild(b(), b(1))]).toEqual([true, false, false, false]);
	});
});

describe('Livebild aus Stücken', () => {
	const LISTE = `#EXTM3U
#EXT-X-MEDIA-SEQUENCE:2
#EXT-X-DISCONTINUITY-SEQUENCE:0
#EXTINF:5.6,
./segment/2.m4s
#EXT-X-PART:DURATION=0.93,URI="./segment/3.0.m4s",INDEPENDENT=YES
#EXT-X-PART:DURATION=0.93,URI="./segment/3.1.m4s"
#EXTINF:1.86,
./segment/3.m4s
#EXT-X-PART:DURATION=0.93,URI="./segment/4.0.m4s",INDEPENDENT=YES
#EXT-X-PART:DURATION=0.93,URI="./segment/4.1.m4s"
#EXT-X-PART:DURATION=0.93,URI="./segment/4.2.m4s",INDEPENDENT=YES
#EXT-X-PRELOAD-HINT:TYPE=PART,URI="./segment/4.3.m4s"
`;
	const namen = (l: { adresse: string }[] | null) => l?.map((s) => s.adresse.slice(8, -4)) ?? null;
	const stuecke = liste_lesen(LISTE);
	const s = (n: string, l = stuecke) => l.find((x) => x.adresse === `segment/${n}.m4s`)!;
	const nur_ganze = liste_lesen(LISTE.replace(/#EXT-X-PART:.*\n/g, ''));
	it('liest Teile, wo es welche gibt, sonst ganze Segmente, und was erst angekündigt ist, nicht', () => {
		expect(namen(stuecke)).toEqual(['2', '3.0', '3.1', '4.0', '4.1', '4.2']);
		expect(stuecke.map((x) => x.dauer)).toEqual([5.6, 0.93, 0.93, 0.93, 0.93, 0.93]);
		expect(namen(stuecke.filter((x) => x.einstieg))).toEqual(['2', '3.0', '4.0', '4.2']);
		expect(nur_ganze.map((x) => [x.segment, x.teil, x.dauer])).toEqual([[2, null, 5.6], [3, null, 1.86]]);
		expect(liste_lesen('')).toEqual([]);
	});
	it('weiß, in welchen Schritten Neues kommt: Ganze Segmente zählen nur, wenn es keine Teile gibt', () => {
		expect([schritt(stuecke), schritt(nur_ganze)]).toEqual([0.93, 5.6]);
	});
	it('fängt hinten an, bei einem ganzen Bild und mit einem Stück Vorrat', () => {
		expect(namen(anfang(stuecke))).toEqual(['4.0', '4.1', '4.2']);
		expect(namen(anfang(stuecke.slice(0, 5)))).toEqual(['4.0', '4.1']);
		expect(namen(anfang(stuecke.slice(0, 1)))).toEqual(['2']);
	});
	it('hängt an, was dazukam, und fängt neu an, wenn etwas fehlt', () => {
		expect(namen(danach(stuecke, s('4.0')))).toEqual(['4.1', '4.2']);
		expect(namen(danach(stuecke, s('3.1')))).toEqual(['4.0', '4.1', '4.2']);
		expect(danach(stuecke, s('4.2'))).toEqual([]);
		expect(danach(stuecke.slice(4), s('3.1')), 'der Anfang von 4 fehlt').toBeNull();
		expect(danach(stuecke.slice(3), { ...s('2'), segment: 1 }), 'ein Segment fehlt').toBeNull();
		expect(namen(danach(nur_ganze, s('2')))).toEqual(['3']);
	});
	it('fängt auch neu an, wenn die Kamera es tat, aber nur einmal: Die Marke bleibt noch eine Weile in der Liste', () => {
		const neu = liste_lesen(LISTE.replace('#EXT-X-PART:DURATION=0.93,URI="./segment/4.0', '#EXT-X-DISCONTINUITY\n$&'));
		expect(namen(neu.filter((x) => x.bruch))).toEqual(['4.0']);
		expect(danach(neu, s('3.1', neu))).toBeNull();
		expect(namen(danach(neu, s('4.0', neu)))).toEqual(['4.1', '4.2']);
		expect(namen(anfang(neu.slice(0, 4))), 'nicht über den Bruch hinweg').toEqual(['4.0']);
		expect(liste_lesen(LISTE.replace('SEQUENCE:0', 'SEQUENCE:3')).some((x) => x.bruch), 'wie oft davor, ist egal').toBe(false);
	});
	it('holt ein paar Sekunden auf, mehr überspringt es, wenn dort ein ganzes Bild anfängt', () => {
		const lang = (...einstiege: number[]) => liste_lesen(Array.from({ length: 9 }, (_, i) => `#EXT-X-PART:DURATION=1.0,URI="./segment/7.${i}.m4s"${einstiege.includes(i) ? ',INDEPENDENT=YES' : ''}`).join('\n'));
		const ab = (l: ReturnType<typeof lang>, i: number) => namen(aufholen(l, l[i], danach(l, l[i])!));
		expect(ab(lang(0, 5), 0)).toEqual(['7.5', '7.6', '7.7', '7.8']);
		expect(ab(lang(0, 5), 3)).toEqual(['7.4', '7.5', '7.6', '7.7', '7.8']);
		expect(ab(lang(0), 1)).toHaveLength(7);
	});
	it('fragt nach dem nächsten Stück', () => {
		expect(frage_nach(stuecke[5])).toBe('playlist.m3u8?_HLS_msn=4&_HLS_part=3');
		expect(frage_nach(stuecke[0])).toBe('playlist.m3u8?_HLS_msn=3');
	});
	it('heißt nur „live“, solange es das ist, sonst steht sein Alter da', () => {
		expect([0, 2400, 6000, 6400, 6600, 22_000].map(film_text)).toEqual(['live', 'live', 'live', 'live', 'vor 7\u00a0Sek.', 'vor 22\u00a0Sek.']);
	});
});
