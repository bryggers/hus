/**
 * Damit ein Werkzeug auf der Kommandozeile dieselben Regeln benutzt wie der Server: Node allein findet `#lib/haus` und `./muell` nicht,
 * dort fehlt die Endung. Zuerst laden, danach die Regeln mit `await import(…)`. Es geht nur mit Dateien, die ohne SvelteKit und ohne
 * die Datenbank des Servers auskommen (tests/werkzeug_einrichtung.test.ts).
 */
import { registerHooks } from 'node:module';

const LIB = new URL('../src/lib/', import.meta.url);
registerHooks({
	resolve(name, kontext, weiter) {
		const ziel = name.startsWith('#lib/') ? new URL(`${name.slice(5)}.ts`, LIB) : /^\.\.?\/[^?]*$/.test(name) && !/\.[cm]?[jt]s$/.test(name) && kontext.parentURL?.startsWith(LIB.href) ? new URL(`${name}.ts`, kontext.parentURL) : null;
		return weiter(ziel?.href ?? name, kontext);
	}
});
