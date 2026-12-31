/**
 * Mithören über lange Zeit: Lampen gehen an, Kontakte fallen aus, Gruppen bekommen andere
 * Mitglieder, Entities verschwinden und heißen anders, die Leitung reißt ab, und jemand
 * stellt nebenbei etwas ein. Danach muss dastehen, was dasteht, wenn Hus ganz neu einliest.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import einrichtung from '../werkzeuge/spielhaus.json';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { einarbeiten, type Haus } from '#lib/haus';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { ablauf, geraet, raum, zugang } from '#lib/server/db/schema';
import { TAKT } from '#lib/server/ha/leitung';
import { haus, haus_beenden, neu_bauen, neu_einlesen, verbinden } from '#lib/server/haus';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, mithoeren, person, rufen } from './hilfe';
import { GEDULD, gewuerfelt } from './zufall';

const sonst = { ...TAKT };
let s: Spielhaus;
let keks: Record<string, string>;
const warten = (ms: number) => new Promise((f) => setTimeout(f, ms));
/** Ohne Zeiten: Die weiß nach einem Neustart nur noch, wer dabei war. */
const bild = (h: Haus) => ({ leitung: h.leitung, raeume: h.raeume, geraete: Object.fromEntries(Object.values(h.geraete).filter((g) => g.art !== 'kalender').map(({ seit: _, ...g }) => [g.id, g]).sort(([a], [b]) => String(a).localeCompare(String(b)))) });

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	// Ein harter Abriss fällt nicht immer sofort auf (am Mac erst beim nächsten Senden), dann hilft der Puls.
	Object.assign(TAKT, { puls: 300 });
	await leeren();
	s = await spielhaus({ tempo: 0.02 });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	for (const [id, w] of Object.entries(einrichtung.raeume)) await db.insert(raum).values({ id, ...w });
	for (const [id, w] of Object.entries(einrichtung.geraete)) await db.insert(geraet).values({ id, ...w } as typeof geraet.$inferInsert);
	for (const w of einrichtung.ablaeufe) await db.insert(ablauf).values(w as typeof ablauf.$inferInsert);
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	keks = { hus_sitzung: (await sitzung_anlegen((await person('Anna')).id)).id };
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	Object.assign(TAKT, sonst);
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

const ZUSTAENDE: Record<string, string[]> = {
	light: ['on', 'off'], cover: ['open', 'closed', 'opening', 'closing'], lock: ['locked', 'unlocked', 'locking', 'jammed'], climate: ['heat', 'off'], switch: ['on', 'off'], input_boolean: ['on', 'off'], person: ['home', 'not_home', 'Büro'],
	binary_sensor: ['on', 'off'], sensor: ['closed', 'tilted', 'open'], media_player: ['off', 'idle', 'playing'], scene: ['2026-12-20T18:00:00+00:00']
};

it('nach jedem Durcheinander stimmt, was Hus zeigt, auf dem Server wie auf der offenen Seite', { timeout: GEDULD }, async () => {
	const seite = mithoeren((await rufen('GET', '/live', { cookies: keks })).antwort);
	/** Was der Browser daraus macht (lib/live.svelte.ts). */
	const im_browser = () => seite.ereignisse.reduce<Haus | null>((h, e) => (e.art === 'haus' ? (e.daten as Haus) : e.art === 'aenderung' && h ? einarbeiten(h, e.daten) : h), null)!;
	const neue: string[] = [];
	await gewuerfelt(10, async (r, start) => {
		const alle = () => Object.keys(haus().geraete).concat('cover.rollladen_1', 'binary_sensor.haustuer', 'sensor.fenster_ida', 'switch.stoerer').filter((id) => s.zustand(id) && ZUSTAENDE[id.split('.')[0]]);
		const folge: string[] = [];
		for (let n = 0; n < 250; n++) {
			const id = r.eins(alle());
			const art = id.split('.')[0];
			const wahl = r.zahl();
			if (wahl < 0.72) {
				const state = r.mal(0.15) ? r.eins(['unavailable', 'unknown']) : id.startsWith('sensor.') && !id.includes('fenster') && !id.includes('terrassen') ? '21.5' : r.eins(ZUSTAENDE[art]);
				const attribute = art === 'light' ? { brightness: r.eins([undefined, 1, 128, 255]) } : art === 'cover' ? { current_position: r.eins([0, 30, 100]) } : art === 'climate' ? { temperature: r.ganz(15, 25) } : {};
				s.setzen(id, state, attribute, r.mal(0.02) ? r.eins([0, -5, 5e9]) : undefined);
				folge.push(`${id}=${state}`);
			} else if (wahl < 0.78 && (art === 'cover' || art === 'binary_sensor' || art === 'light')) {
				const l = r.einige(alle().filter((x) => x.startsWith(`${art}.`) && x !== id), 0.15);
				s.setzen(id, s.zustand(id)!.state, { entity_id: l.length ? l : undefined });
				folge.push(`${id} hat ${l}`);
			} else if (wahl < 0.8) {
				s.setzen(id, s.zustand(id)!.state, { device_class: r.eins([undefined, 'garage', 'shutter', 'window', 'door']) });
			} else if (wahl < 0.83) {
				const neu = `${r.eins(['light', 'binary_sensor', 'cover'])}.neu_${start}_${n}`;
				s.dazu(neu, 'off', { friendly_name: `Neu ${n}`, device_class: r.eins(['window', 'garage', undefined]) }, r.eins(['kueche', 'flur', null]));
				neue.push(neu);
			} else if (wahl < 0.85 && neue.length) {
				const weg = neue.splice(r.ganz(0, neue.length - 1), 1)[0];
				if (r.mal(0.5)) s.entfernen(weg);
				else (s.umbenennen(weg, `${weg}x`), neue.push(`${weg}x`));
			} else if (wahl < 0.86) {
				await db.insert(geraet).values({ id, name: `Anders ${n}` }).onConflictDoUpdate({ target: geraet.id, set: { name: `Anders ${n}` } });
				void neu_bauen().catch(() => undefined);
			} else if (wahl < 0.865) s.abreissen();
			else if (wahl < 0.87) s.neustart();
			else if (wahl < 0.95) await warten(r.ganz(0, 12));
		}
		// Ruhe: verbinden, sammeln, neu einlesen.
		await bis(() => haus().leitung === 'ja', 6000);
		await warten(3700);
		await bis(() => haus().leitung === 'ja', 3000);
		const [mitgehoert, browser] = [bild(haus()), bild(im_browser())];
		await neu_einlesen();
		expect(mitgehoert).toEqual(bild(haus()));
		expect(browser, 'im Browser').toEqual(JSON.parse(JSON.stringify(mitgehoert)));
		// Und das ist auch, was Home Assistant gerade meldet.
		for (const g of Object.values(haus().geraete)) if (g.art === 'licht') expect([g.id, g.an]).toEqual([g.id, s.zustand(g.id)?.state === 'on']);
		// Das alte Abo ist noch unterwegs zum Abbestellen.
		await warten(60);
		expect(s.zaehlen()).toEqual({ verbindungen: 1, abos: 1 });
	});
	await seite.schliessen();
	await db.delete(geraet).where(eq(geraet.id, 'x'));
});
