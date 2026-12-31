/**
 * Durcheinander mit Leuchten: Gruppen ändern sich, Lampen fallen aus, jemand verschiebt sie, und
 * die Leitung reißt ab. Danach muss auf dem Server und im Browser dastehen, was nach einem frischen
 * Einlesen dasteht. Mehr davon: `WUERFEL=1-50 npx vitest run leuchten_wuerfeln`.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import einrichtung from '../werkzeuge/spielhaus.json';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { einarbeiten, type Haus } from '#lib/haus';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { geraet, raum, zugang } from '#lib/server/db/schema';
import { TAKT } from '#lib/server/ha/leitung';
import { haus, haus_beenden, neu_bauen, neu_einlesen, verbinden } from '#lib/server/haus';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, mithoeren, person, rufen } from './hilfe';
import { GEDULD, gewuerfelt } from './zufall';

const sonst = { ...TAKT };
let s: Spielhaus;
let keks: Record<string, string>;
const warten = (ms: number) => new Promise((f) => setTimeout(f, ms));
const D = { supported_color_modes: ['brightness'] };
const TEILE = Array.from({ length: 8 }, (_, i) => `light.reihe_${i + 1}`);
const GRUPPEN = ['light.reihe', 'light.reihe_links', 'light.reihe_rechts'];

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	Object.assign(TAKT, { puls: 300 });
	await leeren();
	s = await spielhaus({ tempo: 0.02 });
	for (const [i, id] of TEILE.entries()) s.dazu(id, i % 2 ? 'on' : 'off', { friendly_name: `Reihe ${i + 1}`, ...D, ...(i % 2 ? { brightness: 100 } : {}) }, 'flur');
	s.dazu('light.reihe_links', 'on', { friendly_name: 'Links', ...D, brightness: 100, entity_id: TEILE.slice(0, 3) }, 'flur');
	s.dazu('light.reihe_rechts', 'on', { friendly_name: 'Rechts', ...D, brightness: 100, entity_id: TEILE.slice(3, 6) }, 'flur');
	s.dazu('light.reihe', 'on', { friendly_name: 'Flur Reihe', ...D, brightness: 100, entity_id: TEILE }, 'flur');
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	for (const [id, w] of Object.entries(einrichtung.raeume)) await db.insert(raum).values({ id, ...w });
	for (const [id, w] of Object.entries(einrichtung.geraete)) await db.insert(geraet).values({ id, ...w } as typeof geraet.$inferInsert);
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	keks = { hus_sitzung: (await sitzung_anlegen((await person('Anna')).id)).id };
	await warten(3500);
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	Object.assign(TAKT, sonst);
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

const bild = (h: Haus) => JSON.parse(JSON.stringify([...h.leuchten].sort((a, b) => a.id.localeCompare(b.id))));

it('Leuchten auf dem Server, im Browser und frisch eingelesen sind dieselben', { timeout: GEDULD }, async () => {
	const seite = mithoeren((await rufen('GET', '/live', { cookies: keks })).antwort);
	const im_browser = () => seite.ereignisse.reduce<Haus | null>((h, e) => (e.art === 'haus' ? (e.daten as Haus) : e.art === 'aenderung' && h ? einarbeiten(h, e.daten) : h), null)!;
	await gewuerfelt(10, async (r) => {
		const gesendet: Promise<unknown>[] = [];
		const folge: string[] = [];
		for (let n = 0; n < 160; n++) {
			const w = r.zahl();
			if (w < 0.5) {
				const id = r.eins([...TEILE, ...GRUPPEN]);
				if (!s.zustand(id)) continue;
				const st = r.mal(0.15) ? 'unavailable' : r.eins(['on', 'off']);
				s.setzen(id, st, { brightness: st === 'on' ? r.ganz(1, 255) : undefined });
				folge.push(`${id}=${st}`);
			} else if (w < 0.56) {
				const id = r.eins(GRUPPEN);
				const l = id === 'light.reihe' ? r.einige(TEILE, 0.85) : r.einige(TEILE, 0.35);
				if (l.length) (s.setzen(id, s.zustand(id)!.state, { entity_id: l }), folge.push(`${id} hat ${l.map((x) => x.at(-1))}`));
			} else if (w < 0.72) {
				const id = r.eins([...TEILE, ...GRUPPEN, 'light.sofa']);
				const e = r.mal(0.3) ? null : { raum: 'flur', ort: [r.ganz(0, 100) / 100, r.ganz(0, 100) / 100], ...(r.mal(0.3) ? { lumen: r.ganz(5, 900) } : {}) };
				folge.push(`sichern ${id} ${e ? e.ort : 'weg'}`);
				gesendet.push(rufen('POST', '/einstellungen/leuchten', { aktion: 'setzen', felder: { leuchten: JSON.stringify({ [id]: e }) }, cookies: keks }).catch(() => undefined));
				if (r.mal(0.5)) await gesendet.at(-1);
			} else if (w < 0.74) (s.abreissen(), folge.push('Abriss'));
			else if (w < 0.78) (void neu_bauen().catch(() => undefined), folge.push('bauen'));
			else if (w < 0.9) await warten(r.ganz(0, 15));
		}
		await Promise.all(gesendet);
		await bis(() => haus().leitung === 'ja', 8000);
		await warten(3700);
		await bis(() => haus().leitung === 'ja', 3000);
		const [server, browser] = [bild(haus()), bild(im_browser())];
		await neu_einlesen();
		await warten(60);
		const frisch = bild(haus());
		const wo = folge.slice(-25).join('; ');
		expect(browser, `${wo}, im Browser`).toEqual(server);
		expect(server, wo).toEqual(frisch);
		for (const l of frisch) if (l.id !== l.lampe) expect([l.id, l.an], wo).toEqual([l.id, s.zustand(l.id)?.state === 'on']);
	});
	await seite.schliessen();
});
