/**
 * Die Einrichtung auf der Kommandozeile (werkzeuge/einrichtung.ts): mit denselben Regeln wie in der App, und nur mit dem, was im Abbild
 * liegt. Gebaut wird es hier nicht, deshalb kopiert der Test, was das Dockerfile nennt.
 */
import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import vorlage from '../werkzeuge/spielhaus.json';
import { db } from '#lib/server/db';
import { ablauf, einstellung, geraet, raum } from '#lib/server/db/schema';
import { datei_aus, stand_aus } from '#lib/server/einrichtung_pruefen';

const app = fileURLToPath(new URL('..', import.meta.url));
const abbild = mkdtempSync(join(tmpdir(), 'hus-abbild-'));
let server: PGLiteSocketServer;

beforeAll(async () => {
	const zeilen = readFileSync(join(app, 'Dockerfile'), 'utf8').matchAll(/^COPY --from=bau \S+ (.+) (\S+)$/gm);
	for (const [, quellen, ziel] of zeilen) {
		for (const quelle of quellen.split(' ').map((q) => q.replace('/bau/', ''))) {
			// Das eine entsteht erst beim Bauen, vom anderen bleiben dort nur die Pakete für den Betrieb.
			if (quelle === 'build' || quelle === 'node_modules') continue;
			const nach = join(abbild, ziel, ziel.endsWith('/') ? basename(quelle) : '');
			mkdirSync(dirname(nach), { recursive: true });
			cpSync(join(app, quelle), nach, { recursive: true });
		}
	}
	mkdirSync(join(abbild, 'node_modules'));
	for (const paket of Object.keys(JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).dependencies)) {
		mkdirSync(dirname(join(abbild, 'node_modules', paket)), { recursive: true });
		symlinkSync(join(app, 'node_modules', paket), join(abbild, 'node_modules', paket));
	}
	await db.select().from(raum);
	server = new PGLiteSocketServer({ db: (db as unknown as { $client: PGlite }).$client, port: 0 });
	await server.start();
});
afterAll(async () => {
	await server.stop();
	rmSync(abbild, { recursive: true, force: true });
});
beforeEach(async () => {
	for (const t of [raum, geraet, ablauf, einstellung]) await db.delete(t);
});

const lauf = (eingabe: string | Buffer, ...args: string[]) =>
	new Promise<{ code: number; aus: string; fehler: string }>((f) => {
		const p = execFile(process.execPath, ['--experimental-strip-types', 'werkzeuge/einrichtung.ts', ...args], { cwd: abbild, maxBuffer: 1e7, env: { DATABASE_URL: `postgres://postgres@${server.getServerConn()}/postgres` } }, (e, aus, fehler) => f({ code: typeof e?.code === 'number' ? e.code : e ? 1 : 0, aus, fehler }));
		p.stdin!.end(eingabe);
	});
const laden = (d: unknown) => lauf(JSON.stringify(d));
const stand = async () => datei_aus(stand_aus({ raum: await db.select().from(raum), geraet: await db.select().from(geraet), ablauf: await db.select().from(ablauf), einstellung: await db.select().from(einstellung) }));

it('laden, sichern, ergänzen: dasselbe wie in der App', async () => {
	const r = await laden(vorlage);
	expect([r.code, r.fehler]).toEqual([0, '']);
	expect(r.aus.replaceAll('\u00a0', ' ')).toMatch(/^Geladen: 8 Räume, 22 Geräte, 1 Ablauf, Grundriss eg, .*\nJetzt Hus neu starten\.\n$/);
	await db.insert(einstellung).values({ schluessel: 'erste_schritte', wert: 'aus' });
	const gesichert = await lauf('', '--lesen');
	expect(JSON.parse(gesichert.aus)).toEqual({ ...vorlage, ablaeufe: [{ rang: 0, ...vorlage.ablaeufe[0] }] });
	expect((await lauf(gesichert.aus)).aus).toBe('Das stand alles schon so da.\n');
	const danach = await laden({ geraete: { 'lock.garagentuer': { name: 'Haustürschloss' } }, einstellungen: { grundriss: { himmel: { norden: 12 } }, auto: null } });
	expect(danach.aus).toBe('Geladen: 1\u00a0Gerät, Grundriss.\nWeggefallen ist:\n- Auto: alles, was dazu eingestellt ist\nJetzt Hus neu starten.\n');
	const { geraete, einstellungen } = await stand();
	expect(geraete['lock.garagentuer']).toEqual({ ...vorlage.geraete['lock.garagentuer'], name: 'Haustürschloss' });
	expect(einstellungen).toEqual({ ...vorlage.einstellungen, auto: undefined, grundriss: { ...vorlage.einstellungen.grundriss, himmel: { norden: 12 } } });
});
it('ein Ablauf ohne Titel heißt wie sein Name', async () => {
	expect((await laden({ ablaeufe: [{ id: 'nacht', name: 'Gute Nacht', entity: 'script.gute_nacht' }] })).code).toBe(0);
	expect((await stand()).ablaeufe).toEqual([{ id: 'nacht', name: 'Gute Nacht', titel: 'Gute Nacht', symbol: 'mond', entity: 'script.gute_nacht', rang: 0, pruefungen: [] }]);
});
it.each([
	['eine Art, die es nicht gibt', { geraete: { 'light.a': { art: 'quatsch' } } }, '„art“ passt so nicht'],
	['ein Symbol, das es nicht gibt', { geraete: { 'light.a': { symbol: 'gibtsnicht' } } }, '„symbol“ passt so nicht'],
	['ein Plan mit zwei Spalten', { raeume: { bad: { rang: 1 } }, einstellungen: { grundriss: { etagen: { eg: { zeilen: ['bad flur'] } } } } }, 'es gibt aber 3 Spalten'],
	['eine erfundene Einstellung', { einstellungen: { erfunden: 1 } }, 'kennt Hus nicht'],
	['ein Leser der Leistung an einer Tür', { geraete: { 'binary_sensor.a': { angaben: { leistung: 'sensor.w' } } } }, 'nur bei Schaltern']
])('%s: ein Satz statt einer Zeile in der Datenbank', async (_, d, satz) => {
	const r = await laden(d);
	expect([r.code, r.aus]).toEqual([1, '']);
	expect(r.fehler).toMatch(/^[^\n]+\nEs hat sich nichts geändert\.\n$/);
	expect(r.fehler).toContain(satz);
	expect(await stand()).toEqual({ raeume: {}, geraete: {}, ablaeufe: [], einstellungen: {} });
});
it('kein JSON, gar nichts oder zu viel: auch das sagt ein Satz', async () => {
	expect((await lauf('{')).fehler).toMatch(/kein lesbares JSON/);
	expect((await lauf('')).fehler).toMatch(/kein lesbares JSON/);
	expect((await lauf(' '.repeat(1_000_001))).fehler).toMatch(/höchstens 1\u00a0MB/);
});
it('Umlaute bleiben heil, auch wenn die Datei in Stücken ankommt', async () => {
	const name = 'Ä'.repeat(30);
	expect((await laden({ raeume: Object.fromEntries(Array.from({ length: 450 }, (_, i) => [`r${i}`, { name: `${name}${i}` }])) , geraete: Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`light.l${i}`, { name: `${name}${i}` }])) })).code).toBe(0);
	expect((await db.select().from(geraet)).filter((g) => !g.name!.startsWith(name))).toEqual([]);
});
