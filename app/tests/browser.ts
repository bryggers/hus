/**
 * Module, die nur im Browser laufen, für Tests laden. Runen und `$app/…` kennt vitest hier
 * nicht (vitest.config.ts kommt ohne SvelteKit aus), deshalb übersetzt ein eigener Vite sie
 * mit dem Svelte-Plugin und Attrappen für das, was SvelteKit im Browser mitbringt.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll } from 'vitest';
import { echte_arbeit } from './gestellte_zeit';

/** `neu` zählt, wie oft SvelteKit die Daten neu holen sollte; `was` nennt, welche. */
export const kit = { neu: 0, was: [] as (string | undefined)[] };
(globalThis as unknown as { kit: typeof kit }).kit = kit;

const KIT: Record<string, string> = {
	'$app/forms': 'export const deserialize = (t) => JSON.parse(t);',
	'$app/navigation': 'import { page } from "$app/state"; export const goto = async () => {}; export const invalidate = async (was) => { kit.neu++; kit.was.push(was); page.data = {}; }; export const refreshAll = () => invalidate(); export const preloadData = async () => ({ type: "error" }); export const [afterNavigate, replaceState, beforeNavigate, onNavigate, pushState, preloadCode] = Array(6).fill(() => {});',
	'$app/paths': 'export const resolve = (p) => p;',
	'$app/state': 'export const page = { data: {}, state: {} }; export const navigating = { to: null, type: null };'
};

/** Oben in der Testdatei aufrufen. Danach lädt `laden('/src/lib/…')` ein Modul. */
export function im_browser() {
	const wurzel = fileURLToPath(new URL('..', import.meta.url));
	let vite: ViteDevServer;
	let ablage: string;
	beforeAll(async () => {
		ablage = await mkdtemp(join(tmpdir(), 'hus-test-'));
		vite = await createServer({
			configFile: false,
			root: wurzel,
			logLevel: 'error',
			appType: 'custom',
			cacheDir: ablage,
			optimizeDeps: { noDiscovery: true, include: [] },
			server: { middlewareMode: true, hmr: false, ws: false, watch: null },
			resolve: { alias: { '#lib': `${wurzel}src/lib` } },
			plugins: [{ name: 'kit', enforce: 'pre', resolveId: (id) => (id in KIT ? `\0${id}` : undefined), load: (id) => KIT[id.slice(1)] }, svelte({ configFile: false, prebundleSvelteLibraries: false })]
		});
	});
	afterAll(async () => {
		await vite.close();
		await rm(ablage, { recursive: true, force: true });
	});
	return { laden: <T>(datei: string) => echte_arbeit(vite.ssrLoadModule(datei)) as Promise<T> };
}
