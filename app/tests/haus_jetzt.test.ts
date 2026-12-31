/**
 * Eine Seite für etwas aus dem Haus: Ob es das gibt, sagt die Leitung und nicht der Stand vom Öffnen der App.
 */
import { afterEach, expect, it, vi } from 'vitest';
import type { Haus } from '#lib/haus';
import { haus_jetzt, haus_melden } from '#lib/haus_jetzt';
import { load as fernbedienung } from '../src/routes/fernbedienung/[id]/+page';
import { load as kamera } from '../src/routes/kameras/[id]/+page';
import { load as raum } from '../src/routes/raeume/[id]/+page';
import { g, h, r } from './hilfe';

vi.mock('#lib/pfad', () => ({ pfad: (x: string) => x }));

let weg = () => {};
afterEach(() => weg());

const alles = h([g('media_player.tv', 'tv'), g('camera.garten', 'kamera')], [r('kueche')]);
const nichts = h([], []);
const SEITEN = [['Raum', raum, 'kueche'], ['Fernseher', fernbedienung, 'media_player.tv'], ['Kamera', kamera, 'camera.garten']] as const;
/** Was die Seite bekommt, sonst der Status. `rahmen`: das Haus vom Öffnen der App. */
const oeffnen = async (load: unknown, id: string, rahmen: Haus, dazu = '') =>
	(load as (e: object) => Promise<unknown>)({ params: { id }, url: new URL(`https://hus.test/${dazu}`), parent: async () => ({ haus: rahmen, benutzer: { rolle: 'alles' } }) }).catch((e: { status: number }) => e.status);

it.each(SEITEN)('%s, eben erst dazugekommen: Der Tipp auf die neue Zeile führt dorthin', async (_name, load, id) => {
	expect(await oeffnen(load, id, nichts), 'ohne Leitung gilt der Rahmen').toBe(404);
	weg = haus_melden(() => alles);
	expect(await oeffnen(load, id, nichts)).toMatchObject({ id });
});
it.each(SEITEN)('%s, inzwischen weg: Das steht da, auch wenn der Rahmen es noch kennt', async (_name, load, id) => {
	expect(await oeffnen(load, id, alles)).toMatchObject({ id });
	weg = haus_melden(() => nichts);
	expect(await oeffnen(load, id, alles)).toBe(404);
});
it('aus einer Mitteilung weiß die Kamera, um welchen Moment es geht', async () => {
	const um = async (dazu: string) => ((await oeffnen(kamera, 'camera.garten', alles, dazu)) as { um: number | null }).um;
	expect([await um('?um=1798650000'), await um(''), await um('?um=abc')]).toEqual([1798650000, null, null]);
});
it('meldet sich jemand ab, gilt wieder, was der Rahmen sagt. Der alte Rahmen nimmt dem neuen dabei nichts weg', () => {
	const [alt, neu] = [haus_melden(() => nichts), haus_melden(() => alles)];
	alt();
	expect(haus_jetzt(nichts)).toBe(alles);
	neu();
	expect(haus_jetzt(nichts)).toBe(nichts);
});
