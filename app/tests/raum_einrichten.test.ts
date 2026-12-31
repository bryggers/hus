import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { nach_etage } from '#lib/einstellungen';
import { im_raum } from '#lib/haus';
import { raumlicht } from '#lib/raumlicht';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { geraet, raum, zugang } from '#lib/server/db/schema';
import { einrichtung_ausgeben } from '#lib/server/einrichtung';
import { einstellung_lesen, einstellung_setzen } from '#lib/server/einstellung';
import { haus, haus_beenden, neu_bauen, verbinden } from '#lib/server/haus';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';

let s: Spielhaus;
let cookies: Record<string, string>;
const senden = (aktion: string, felder: Record<string, string>) => rufen('POST', '/einstellungen/geraete', { aktion, felder, cookies });
const licht = (plan: unknown, vorher: unknown = {}) => senden('licht', { id: 'wohnzimmer', plan: JSON.stringify(plan), vorher: JSON.stringify(vorher) });
const ordnen = (id: string, vorher: string[], neu: string[] | null, gruppe?: string) => senden('ordnen', { id, vorher: JSON.stringify(vorher), neu: JSON.stringify(neu), ...(gruppe ? { gruppe } : {}) });
const lampen = () => im_raum(haus(), 'wohnzimmer', 'licht').map((g) => g.id);
const unten = () => nach_etage(haus()).find((e) => e.id === 'eg')!.raeume.map((r) => r.id);
const ecken = [{ name: 'Lesen', regler: [{ name: 'Sofa', lampen: ['light.sofa', 'light.stehlampe'] }] }];

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ tempo: 0.02 });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	cookies = { hus_sitzung: (await sitzung_anlegen((await person('Anna')).id)).id };
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
beforeEach(async () => {
	await einstellung_setzen('licht', null);
	await db.delete(raum);
	await db.delete(geraet);
	await neu_bauen();
});

it('fasst Lampen zusammen, behält andere Räume und lässt neue Lampen einzeln stehen', async () => {
	const kueche = { ohne: ['light.kueche_decke'] };
	await einstellung_setzen('licht', JSON.stringify({ kueche }));
	await neu_bauen();
	expect((await licht({ ecken })).status).toBe(200);
	const l = raumlicht(haus(), 'wohnzimmer');
	expect(l.ecken[0].regler[0].lampen.map((g) => g.id)).toEqual(['light.sofa', 'light.stehlampe']);
	expect(l.regler.map((r) => r.id)).toContain('light.esstisch');
	expect(await einrichtung_ausgeben()).toMatchObject({ einstellungen: { licht: { wohnzimmer: { ecken }, kueche } } });
	expect((await licht({}, { ecken })).status).toBe(200);
	expect(haus().licht).toEqual({ kueche });
});

it('nimmt denselben Entwurf zweimal an, aber überschreibt keine fremde Änderung', async () => {
	expect((await licht({ ecken })).status).toBe(200);
	expect((await licht({ ecken })).status).toBe(200);
	expect((await licht({ ohne: ['light.sofa'] })).status).toBe(400);
	expect(haus().licht.wohnzimmer).toEqual({ ecken });
});

it('lässt eine fehlende Lampe in der alten Ecke, aber nimmt keine erfundenen Lampen oder Räume dazu', async () => {
	const bisher = { regler: [{ lampen: ['light.abgebaut'] }] };
	await einstellung_setzen('licht', JSON.stringify({ wohnzimmer: bisher }));
	await neu_bauen();
	for (const dazu of [{ ohne: ['lock.haustuer'] }, { ohne: ['light.erfunden'] }, { nebenan: ['nirgends'] }, { ecken, ohne: ['light.sofa'] }])
		expect((await licht({ ...bisher, ...dazu }, bisher)).status).toBe(400);
	expect((await licht({ ...bisher, ecken }, bisher)).status).toBe(200);
	expect(haus().licht.wohnzimmer).toEqual({ ...bisher, ecken });
});

it('sortiert eine Etage, lässt die andere in Ruhe und stellt die automatische Reihenfolge wieder her', async () => {
	const vorher = unten();
	const oben = nach_etage(haus()).find((e) => e.id === 'og');
	expect((await ordnen('eg', vorher, vorher.toReversed())).status).toBe(200);
	expect(unten()).toEqual(vorher.toReversed());
	expect(nach_etage(haus()).find((e) => e.id === 'og')).toEqual(oben);
	expect((await ordnen('eg', unten(), null)).status).toBe(200);
	expect(unten()).toEqual(vorher);
});

it('sortiert Lampen, ohne den Namen, das Symbol oder die Reihenfolge der Rollläden zu ändern', async () => {
	const id = 'light.sofa';
	await senden('geraet', { id, name: 'Lesen', symbol: 'licht-tisch' });
	const vorher = lampen();
	const rolllaeden = im_raum(haus(), 'wohnzimmer', 'rollladen').map((g) => g.id);
	expect((await ordnen('wohnzimmer', vorher, vorher.toReversed(), 'Licht')).status).toBe(200);
	expect(lampen()).toEqual(vorher.toReversed());
	expect(haus().geraete[id]).toMatchObject({ name: 'Lesen', symbol: 'licht-tisch' });
	expect(im_raum(haus(), 'wohnzimmer', 'rollladen').map((g) => g.id)).toEqual(rolllaeden);
});

it('lehnt doppelte, unvollständige, fremde und überholte Listen ab', async () => {
	const vorher = lampen();
	const rest = vorher.slice(1);
	for (const neu of [rest, [rest[0], ...rest], ['light.kueche_decke', ...rest]]) expect((await ordnen('wohnzimmer', vorher, neu, 'Licht')).status).toBe(400);
	expect((await ordnen('wohnzimmer', vorher.toReversed(), rest.concat(vorher[0]), 'Licht')).status).toBe(400);
	expect(lampen()).toEqual(vorher);
});

it('wählt ein Symbol, lehnt ein unbekanntes ab und kommt zum Vorschlag zurück', async () => {
	const id = 'light.sofa';
	const erkannt = haus().geraete[id].symbol;
	expect((await senden('geraet', { id, symbol: 'licht-band' })).status).toBe(200);
	expect(haus().geraete[id].symbol).toBe('licht-band');
	expect((await senden('geraet', { id, symbol: 'unbekannt' })).status).toBe(400);
	expect(haus().geraete[id].symbol).toBe('licht-band');
	expect((await senden('geraet', { id, symbol: '' })).status).toBe(200);
	expect(haus().geraete[id].symbol).toBe(erkannt);
});

it('behält das Zustandszeichen des Schlosses und bietet für eine Lampe nur passende Symbole an', async () => {
	const id = 'lock.garagentuer';
	const vorher = haus().geraete[id].symbol;
	expect((await senden('geraet', { id, symbol: 'licht' })).status).toBe(400);
	expect(haus().geraete[id].symbol).toBe(vorher);
	expect((await senden('geraet', { id: 'light.sofa', symbol: 'waschmaschine' })).status).toBe(400);
});

it('meldet unlesbare Lichtgruppen, ohne sie durch den Entwurf zu ersetzen', async () => {
	await einstellung_setzen('licht', '{');
	expect((await licht({ ecken })).status).toBe(400);
	expect(await einstellung_lesen('licht')).toBe('{');
});
