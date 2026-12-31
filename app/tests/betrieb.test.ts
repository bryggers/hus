/**
 * Was jemand zum Installieren in die Hand bekommt: Compose-Datei, Abbild, das Beispiel für Tailscale und die Vorlage für die .env. Dazu, was
 * dasteht, wenn die Datenbank fehlt. Die Programme aus der Compose-Datei laufen hier mit Attrappen, in Docker probiert sie
 * .github/workflows/sicherung.yml.
 */
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { schluessel_anlegen, schluessel_aufloesen } from '#lib/server/api_schluessel';
import { sitzung_anlegen, sitzung_pruefen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { einladung, passkey, passwortLink, pushAnmeldung } from '#lib/server/db/schema';
import { variables } from '../src/env';
import { leeren, person, rufen } from './hilfe';

const lesen = (weg: string) => readFileSync(new URL(weg, import.meta.url), 'utf8');
const compose = lesen('../../docker/docker-compose.yml');
/** Ein Stück Shell aus der Compose-Datei, wie es im Container ankommt. */
const shell = (stueck: string) => stueck.replace(/^ {8}/gm, '').replaceAll('$$', '$');
const beim_zurueckspielen = compose.match(/BEIM_ZURUECKSPIELEN: >-\n((?: {8}\S.*\n)+)/)![1].trim().replace(/\s+/g, ' ');
const pglite = () => (db as unknown as { $client: PGlite }).$client;

const ordner = mkdtempSync(join(tmpdir(), 'hus-betrieb-'));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

describe('docker-compose.yml', () => {
	it('kommt mit Docker 24 und Compose 2.20 aus, mehr hat eine Synology nicht', () => {
		expect(compose).not.toMatch(/start_interval|- path:|^configs:/m);
	});
	it('nennt zu jeder Größe des Logs auch seine Art: Mit journald als Vorgabe startete sonst nichts', () => {
		expect(compose.match(/max-size/g)).toHaveLength(3);
		expect(compose.match(/driver: json-file\n\s+options: \{ max-size/g)).toHaveLength(3);
	});
	it.each([
		['Portainer legt stack.env an und keine .env', /^ {4}env_file: \$\{ENV_DATEI:-\.env\}$/m],
		['Auf einer SD-Karte dauert der erste Start der Datenbank Minuten', /^ {6}start_period: 5m$/m],
		['Fällt gleich danach der Strom aus, ist sie schon ganz auf der Platte', /^ {8}echo sync > \/docker-entrypoint-initdb\.d\/sync\.sh\n {8}exec docker-entrypoint\.sh /m]
	])('%s', (_, zeile) => {
		expect(compose).toMatch(zeile);
	});
	it.each(['3201', '127.0.0.1:3201', '[::1]:3201'])('ohne ORIGIN gilt localhost mit dem Port aus HUS_PORT=%s', (port) => {
		const start = shell(compose.split(/ {4}command:\n {6}- sh\n {6}- -c\n {6}- \|\n/)[1].split(/^ {6}- sh$/m)[0]);
		writeFileSync(join(ordner, 'start.sh'), '#!/bin/sh\necho "$ORIGIN"\n', { mode: 0o755 });
		const mit = (ORIGIN: string) => spawnSync('sh', ['-c', start, 'sh', port], { cwd: ordner, encoding: 'utf8', env: { PATH: process.env.PATH, ORIGIN } }).stdout;
		expect(mit('')).toBe('http://localhost:3201\n');
		expect(mit('https://hus.example.net')).toBe('https://hus.example.net\n');
	});

	it('nach dem Zurückspielen ist niemand angemeldet, und kein alter Link gilt. Personen, Face ID und Schlüssel sind da', async () => {
		await leeren();
		const [anna, ben] = [await person('Anna'), await person('Ben')];
		const anmeldung = await sitzung_anlegen(anna.id);
		const schluessel = await schluessel_anlegen({ name: 'Home Assistant', bereich: 'haushalt', von: anna.id });
		const in_einer_woche = new Date(Date.now() + 7 * 86_400_000);
		await db.insert(einladung).values([
			{ tokenHash: 'offen', angelegtVon: anna.id, laeuftAbAm: in_einer_woche },
			{ tokenHash: 'benutzt', angelegtVon: anna.id, laeuftAbAm: in_einer_woche, eingeloestVon: ben.id, eingeloestAm: new Date() }
		]);
		await db.insert(passwortLink).values({ tokenHash: 'offen', benutzerId: ben.id, laeuftAbAm: in_einer_woche });
		await db.insert(passkey).values({ id: 'a', benutzerId: anna.id, oeffentlich: new Uint8Array([1]), name: 'iPhone' });
		await db.insert(pushAnmeldung).values({ benutzerId: anna.id, endpunkt: 'https://push.example.net/a', p256dh: 'p', auth: 'a' });

		await pglite().exec(beim_zurueckspielen);

		expect(await sitzung_pruefen(anmeldung.id)).toBeNull();
		expect((await db.select().from(einladung)).map((e) => e.tokenHash)).toEqual(['benutzt']);
		expect(await db.select().from(passwortLink)).toEqual([]);
		expect(await db.query.benutzer.findMany()).toHaveLength(2);
		expect(await db.select().from(passkey)).toHaveLength(1);
		expect(await db.select().from(pushAnmeldung)).toHaveLength(1);
		expect(await schluessel_aufloesen(schluessel.klartext)).toMatchObject({ name: 'Home Assistant' });
	});
});

describe('Das Programm für die Nacht', () => {
	const programm = shell(compose.split("cat > /nachtprogramm <<'ENDE'\n")[1].split(/^ +ENDE$/m)[0]);
	const [geheim, sicherungen, bin, gerufen] = ['geheim', 'sicherungen', 'bin', 'gerufen'].map((n) => join(ordner, n));
	/** Statt Postgres und dem, was nur Alpine oder nur root kann. Jede schreibt auf, womit sie gerufen wurde. */
	const attrappe = `#!/bin/sh
echo "\${0##*/} $*" >> '${gerufen}'
case "\${0##*/} $*" in
"pg_restore --list"*) echo ' TABLE public ' ;;
psql*"select count"*) echo 0 ;;
stat*) echo 0:0 ;;
"mv -T"*) shift; /bin/mv "$@" ;;
mv*) /bin/mv "$@" ;;
esac
`;
	function laufen(...befehl: string[]): string[] {
		rmSync(gerufen, { force: true });
		// Im Container liegt das alles ganz oben.
		const hier = programm.replace(/ \/(geheim|sicherungen|tmp)\b/g, ` ${ordner}/$1`);
		const r = spawnSync('sh', ['-c', hier, 'sh', ...befehl], { encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}`, PGDATABASE: 'hus', BEIM_ZURUECKSPIELEN: beim_zurueckspielen } });
		expect([r.status, r.stderr]).toEqual([0, '']);
		return readFileSync(gerufen, 'utf8').split('\n');
	}
	beforeEach(() => {
		for (const n of [geheim, sicherungen, bin, join(ordner, 'tmp')]) {
			rmSync(n, { recursive: true, force: true });
			mkdirSync(n);
		}
		for (const n of ['pg_dump', 'pg_restore', 'psql', 'createdb', 'dropdb', 'flock', 'chown', 'sync', 'stat', 'mv']) writeFileSync(join(bin, n), attrappe, { mode: 0o755 });
		writeFileSync(join(geheim, 'db_passwort'), 'geheim');
		writeFileSync(join(geheim, 'vapid.json'), 'von damals');
	});

	it('meldet beim Zurückspielen alle ab, bevor der alte Stand gilt', () => {
		laufen('jetzt');
		writeFileSync(join(geheim, 'vapid.json'), 'von heute');
		const schritte = laufen('zurueck', readdirSync(sicherungen)[0], 'ersetzen').filter((z) => /^pg_restore .*-d |^psql .*(delete|rename)/.test(z));
		expect(schritte).toEqual([expect.stringMatching(/^pg_restore .* -d hus-neu /), expect.stringMatching(/ -d hus-neu -c delete from sitzung;/), expect.stringMatching(/ rename to "hus"$/)]);
		expect(readFileSync(join(geheim, 'vapid.json'), 'utf8')).toBe('von damals');
	});
	it('räumt einen alten Stand ganz weg, auch mit dem Zertifikat einer eigenen Stelle darin', () => {
		const alt = join(sicherungen, 'hus-2001-02-03');
		mkdirSync(join(alt, 'geheim'), { recursive: true });
		for (const n of ['daten.dump', 'SHA256SUMS', 'geheim/db_passwort', 'geheim/vapid.json', 'geheim/ca.crt']) writeFileSync(join(alt, n), '');
		const vor_35_tagen = Date.now() / 1000 - 35 * 86_400;
		utimesSync(alt, vor_35_tagen, vor_35_tagen);
		// Die sieben jüngsten bleiben immer.
		for (let i = 1; i < 8; i++) mkdirSync(join(sicherungen, `hus-2001-03-0${i}`));
		laufen('jetzt');
		expect(existsSync(alt)).toBe(false);
		expect(readdirSync(sicherungen)).toHaveLength(8);
	});
});

describe('Das Abbild', () => {
	it('nimmt eine Einrichtung an, die 1 MB groß ist', () => {
		expect(lesen('../Dockerfile')).toMatch(/^ENV BODY_SIZE_LIMIT=2M$/m);
	});
	it('heißt nur mit einer Nummer auch latest, nie von main', () => {
		expect(lesen('../../.github/workflows/image.yml')).toMatch(/^ +flavor: latest=auto$/m);
	});
});

describe('Das Beispiel für Tailscale', () => {
	const block = lesen('../../docker/beispiele/tailscale/LIESMICH.md').split('```bash\n')[1].split('```')[0];
	/** Was danach in der .env steht. Der Block kommt wie eingefügt, Zeile für Zeile, und dahinter erst die Antwort auf seine Frage. */
	function danach(vorher: string) {
		const hier = mkdtempSync(join(ordner, 'tailscale-'));
		writeFileSync(join(hier, 'docker-compose.yml'), '');
		writeFileSync(join(hier, '.env'), vorher);
		const r = spawnSync('bash', { cwd: hier, input: `${block}tail1234.ts.net\n`, encoding: 'utf8' });
		expect([r.status, r.stderr]).toEqual([0, '']);
		return readFileSync(join(hier, '.env'), 'utf8').trimEnd().split('\n');
	}
	// Er ist für Linux gedacht, und das sed am Mac versteht ihn nicht.
	const gnu = spawnSync('sed', ['--version'], { encoding: 'utf8' }).stdout.includes('GNU');
	it.skipIf(!gnu).each([
		['nichts', '', 3200],
		['ein eigener Port', 'ORIGIN=http://192.168.1.20:3201\nHUS_PORT=3201', 3201],
		['einer mit Adresse', 'HUS_PORT=192.168.1.20:3201\n', 3201],
		['er selbst', 'HUS_PORT=127.0.0.1:3201\nADDRESS_HEADER=x-forwarded-for\n', 3201]
	])('Danach erreicht den Port nur noch der Rechner selbst. Vorher in der .env: %s', (_, vorher, port) => {
		expect(danach(vorher).toSorted()).toEqual(['ADDRESS_HEADER=x-forwarded-for', 'COMPOSE_FILE=docker-compose.yml:tailscale.yml', `HUS_PORT=127.0.0.1:${port}`, 'ORIGIN=https://hus.tail1234.ts.net']);
	});
});

describe('werkzeuge/konto.ts', () => {
	it('gibt auch ohne ORIGIN einen Link aus, der geht, und meldet die Person überall ab', async () => {
		await leeren();
		const anna = await person('Anna');
		const anmeldung = await sitzung_anlegen(anna.id);
		const server = new PGLiteSocketServer({ db: pglite(), port: 0 });
		await server.start();
		try {
			const { stdout } = await promisify(execFile)(process.execPath, ['--experimental-strip-types', fileURLToPath(new URL('../werkzeuge/konto.ts', import.meta.url)), 'anna'], { env: { DATABASE_URL: `postgres://postgres@${server.getServerConn()}/postgres`, ORIGIN: '' } });
			const [, pfad] = stdout.match(/^ {2}http:\/\/localhost:3200(\/passwort\/\S+)$/m)!;
			expect((await rufen('GET', pfad)).daten).toMatchObject({ person: { anzeigename: 'Anna' } });
		} finally {
			await server.stop();
		}
		expect(await sitzung_pruefen(anmeldung.id)).toBeNull();
	});
});

describe('.env.example', () => {
	const genannt = [...lesen('../.env.example').matchAll(/^(?:# )?([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]);
	/** Nur zum Entwickeln, oder die App für Home Assistant setzt sie selbst. */
	const nicht_von_hand = ['SCHEIN_BENUTZER', 'HA_APP_SLUG', 'HA_SOCKET', 'HA_INGRESS', 'HA_INGRESS_VERTRAUT', 'HA_INGRESS_ANMELDUNG', 'HA_INGRESS_ROLLE'];

	it('nennt jede Variable aus env.ts', () => {
		expect(Object.keys(variables).filter((v) => !nicht_von_hand.includes(v) && !genannt.includes(v))).toEqual([]);
	});
	it('nennt keine, die es nicht gibt', () => {
		const vom_server_und_compose = ['ORIGIN', 'HUS_PORT', 'ADDRESS_HEADER', 'TZ'];
		expect(genannt.filter((v) => !(v in variables) && !vom_server_und_compose.includes(v))).toEqual([]);
	});
});

describe('error.html', () => {
	const seite = lesen('../src/error.html');
	it('braucht nichts von außen und lädt sich selbst neu: Am Home-Bildschirm fehlt der Knopf dafür', () => {
		expect(seite).toMatch(/<html lang="de">[^]*http-equiv="refresh" content="30"[^]*<a href="">Neu laden<\/a>[^]*%sveltekit\.status%/);
		// Die Meldung des Fehlers ist englisch oder verrät, woran es liegt.
		expect(seite).not.toMatch(/<script|<link|\ssrc=|https?:|%sveltekit\.error/);
	});
});
