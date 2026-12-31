/** Was im Abbild unter /app/lizenzen liegt (werkzeuge/lizenzen.ts), und dass docs/lizenzen.md dasselbe sagt. */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const lesen = (weg: string) => readFileSync(new URL(weg, import.meta.url), 'utf8');
const ordner = mkdtempSync(join(tmpdir(), 'hus-lizenzen-'));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

type Liste = { name: string; version: string; identifier?: string; text?: string }[];
/** Wie im Dockerfile, aus den Listen, die Vite beim Bauen schreibt. `null`: Diese gibt es nicht. Die vom Service Worker ist leer, in ihm steckt kein Paket. */
function sammeln(ziel: string, server: Liste | null, browser: Liste | null) {
	const listen = Object.entries({ 'server/.vite/lizenzen.json': server, 'client/.vite/lizenzen-browser.json': browser, 'client/.vite/lizenzen.json': [] }).flatMap(([name, liste]) => {
		if (!liste) return [];
		const datei = join(ordner, 'output', ziel, name);
		mkdirSync(dirname(datei), { recursive: true });
		writeFileSync(datei, JSON.stringify(liste));
		return datei;
	});
	return spawnSync(process.execPath, ['--experimental-strip-types', 'werkzeuge/lizenzen.ts', join(ordner, ziel), ...listen], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8' });
}
const SVELTE = { name: 'svelte', version: '5.0.0', identifier: 'MIT', text: 'Der Text von Svelte' };
const BROWSER = { name: '@simplewebauthn/browser', version: '14.0.0', identifier: 'MIT', text: 'Der Text aus dem Bündel' };

describe('werkzeuge/lizenzen.ts', () => {
	const r = sammeln('gut', [SVELTE], [SVELTE, BROWSER]);
	const da = (datei: string) => readFileSync(join(ordner, 'gut', datei), 'utf8');
	/** Die Liste vorn in pakete.txt. */
	const pakete = () => [...da('pakete.txt').matchAll(/^ {2}(\S+) (\S+) +(\S+) +(im Bündel und daneben|im Bündel|daneben)$/gm)].map(([, name, fassung, lizenz, wo]) => ({ name, fassung, lizenz, wo }));

	it('legt neben die Pakete, was nicht aus npm kommt: Hus selbst, die Schrift und die Symbole', () => {
		expect([r.status, r.stderr]).toEqual([0, '']);
		expect(readdirSync(join(ordner, 'gut')).sort()).toEqual(['framework7-icons.txt', 'hus.txt', 'inter.txt', 'pakete.txt']);
		expect(da('hus.txt')).toBe(lesen('../../LICENSE'));
		expect(da('inter.txt')).toBe(lesen('../src/lib/schrift/OFL.txt'));
		// Derselbe Hinweis steht im Kopf der erzeugten Symbole.
		expect(lesen('../src/lib/symbole.ts').replace(/^ \* ?/gm, '')).toContain(da('framework7-icons.txt'));
	});
	it('nennt, was im Bündel steckt und was daneben liegt, je Fassung einmal und nichts vom Bauen', () => {
		expect(pakete()).toContainEqual({ name: 'svelte', fassung: '5.0.0', lizenz: 'MIT', wo: 'im Bündel' });
		expect(pakete()).toContainEqual(expect.objectContaining({ name: 'web-push', lizenz: 'MPL-2.0', wo: 'daneben' }));
		// Zwei Fassungen, eine davon in einem anderen Paket.
		expect(pakete().filter((p) => p.name === 'tslib')).toHaveLength(2);
		// Sie legen beim Bauen ein paar eigene Zeilen dazu, Vites Liste nennt sie nicht.
		expect(pakete().filter((p) => p.wo === 'im Bündel').map((p) => p.name)).toEqual(['@simplewebauthn/browser', 'rolldown', 'svelte', 'vite']);
		expect(pakete().map((p) => p.name)).not.toContain('vitest');
	});
	it('bringt zu jedem den Text mit, auch wenn er im Paket fehlt', () => {
		const texte = da('pakete.txt').split(/^={80}\n/m).slice(1);
		expect(texte.map((t) => t.split(', ')[0])).toEqual(pakete().map((p) => `${p.name} ${p.fassung}`));
		for (const t of texte) expect(t.split('\n').slice(1).join('').length, t.slice(0, 60)).toBeGreaterThan(15);
		expect(texte.find((t) => t.startsWith('http_ece '))).toContain('Copyright (c) 2015 Martin Thomson');
		expect(texte.find((t) => t.startsWith('drizzle-orm '))).toContain('Apache License');
		// Was nur in Vite selbst steckt, ist nicht im Abbild.
		expect(texte.find((t) => t.startsWith('vite '))).toMatch(/VoidZero Inc\. and Vite contributors[^]*SOFTWARE\.\s*$/);
	});
	it('hält den Bau an, wenn zu einem der Text fehlt, und sagt, wohin er gehört', () => {
		const ohne = sammeln('ohne', [SVELTE, { name: '@neu/paket', version: '1.2.3', identifier: 'MIT' }], [SVELTE]);
		expect([ohne.status, ohne.stderr]).toEqual([1, 'Ohne Lizenztext: @neu/paket 1.2.3. Er gehört aus dem Quelltext des Pakets nach lizenzen/pakete/<name>.txt.\n']);
	});
	it.each([
		['fehlt die des Servers', null, [SVELTE], 'server/.vite/lizenzen.json'],
		['fehlt die des Browsers', [SVELTE], null, 'client/.vite/lizenzen-browser.json'],
		['ist die des Servers leer', [], [SVELTE], 'server/.vite/lizenzen.json'],
		['ist die des Browsers leer', [SVELTE], [], 'client/.vite/lizenzen-browser.json']
	])('hält ihn auch an, wenn Vite eine Liste schuldig bleibt, denn Svelte steckt in Server und Browser: %s', (_, server, browser, welche) => {
		const r = sammeln('luecke', server, browser);
		expect([r.status, r.stderr]).toEqual([1, `Vites Liste fehlt oder nennt nicht einmal Svelte: ${welche}. Stimmt license in vite.config.ts noch?\n`]);
	});
	it('vite.config.ts schreibt beide unter dem Namen, den das Werkzeug verlangt', () => {
		const [config, werkzeug] = ['../vite.config.ts', '../werkzeuge/lizenzen.ts'].map(lesen);
		for (const name of ['.vite/lizenzen.json', '.vite/lizenzen-browser.json']) expect([config.includes(`fileName: '${name}'`), werkzeug.includes(`/${name}'`)], name).toEqual([true, true]);
	});

	it('docs/lizenzen.md nennt jede Lizenz, die vorkommt, und jedes Paket, das nicht unter MIT steht', () => {
		const zeilen = lesen('../../docs/lizenzen.md').split('\n');
		const fehlt = pakete().filter((p) => !zeilen.some((z) => z.startsWith(`| ${p.lizenz} |`) && (p.lizenz === 'MIT' || z.includes(`\`${p.name}\``))));
		expect(fehlt).toEqual([]);
	});
	it('liegt im Abbild unter /app/lizenzen, gesammelt, bevor npm aufräumt', () => {
		expect(lesen('../Dockerfile')).toMatch(/npm run build[^]*werkzeuge\/lizenzen\.ts \/lizenzen [^]*npm prune --omit=dev[^]*^COPY --from=bau --chown=hus:hus \/lizenzen \.\/lizenzen$/m);
	});
});
