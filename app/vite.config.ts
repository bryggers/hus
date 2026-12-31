import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-node';
import { defineConfig } from 'vite';

/**
 * Seit SvelteKit 3 steht die Kit-Konfiguration hier statt in einer
 * eigenen svelte.config.js.
 */
export default defineConfig({
	plugins: [
		sveltekit({
			adapter: adapter(),
			// Die Herkunft prüft hooks.server.ts, strenger als SvelteKit und für
			// jede schreibende Anfrage; hinter Home Assistant gegen dessen Adresse.
			csrf: { trustedOrigins: ['*'] },
			// Angemeldet wird er in routes/+layout.svelte, nur außerhalb von
			// Home Assistant: Dort liefert ihn niemand aus.
			serviceWorker: { register: false }
		})
	],
	// Wessen Pakete im Bündel stecken, mit Lizenztext. Daraus macht werkzeuge/lizenzen.ts die Liste im Abbild. Die für den Browser hat einen
	// eigenen Namen, sonst überschriebe sie der Service Worker, der danach in denselben Ordner baut.
	build: { license: { fileName: '.vite/lizenzen.json' } },
	environments: { client: { build: { license: { fileName: '.vite/lizenzen-browser.json' } } } },
	server: { host: '127.0.0.1', port: 5197 }
});
