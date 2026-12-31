/**
 * Legt die Lizenztexte von allem zusammen, was ins Abbild kommt. Das Dockerfile
 * ruft es gleich nach dem Bauen auf, bevor npm die Pakete wegräumt, von denen
 * nur ein Teil im Bündel steckt:
 *
 *   node --experimental-strip-types werkzeuge/lizenzen.ts <ordner> <liste.json …>
 *
 * Die Listen schreibt Vite beim Bauen (vite.config.ts): wessen Code im Bündel ist,
 * je eine für Server, Browser und Service Worker.
 * In lizenzen/ liegt von Hand, was nicht aus npm kommt, und unter lizenzen/pakete/
 * der Text zu Paketen, die ihren nicht mitbringen. Fehlt trotzdem einer oder eine Liste,
 * bricht es ab.
 */
import { copyFileSync, cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [ziel, ...listen] = process.argv.slice(2);
if (!ziel || !listen.length) {
	console.error('Aufruf: node --experimental-strip-types werkzeuge/lizenzen.ts <ordner> <liste.json …>');
	process.exit(2);
}
const json = (datei: string) => JSON.parse(readFileSync(datei, 'utf8'));
const text_im = (ordner: string) =>
	readdirSync(ordner, { withFileTypes: true })
		.filter((d) => d.isFile() && /^((un)?licen[cs]e|copying|notice)/i.test(d.name))
		.map((d) => readFileSync(join(ordner, d.name), 'utf8').trim())
		.join('\n\n');

type Paket = { wer: string; lizenz: string; text: string; wo: string };
const pakete = new Map<string, Paket>();
function dazu(name: string, fassung: string, lizenz: string | undefined, text: string | undefined, wo: string) {
	const [wer, von_hand] = [`${name} ${fassung}`, `lizenzen/pakete/${name}.txt`];
	const da = pakete.get(wer);
	if (da) da.wo = da.wo === wo ? wo : 'im Bündel und daneben';
	else pakete.set(wer, { wer, lizenz: lizenz ?? 'ohne Angabe', text: (text || (existsSync(von_hand) ? readFileSync(von_hand, 'utf8') : '')).trim(), wo });
}

type Eintrag = { name: string; version: string; identifier?: string; text?: string };
const im_buendel = listen.map((datei) => ({ datei, pakete: json(datei) as Eintrag[] }));
for (const p of im_buendel.flatMap((l) => l.pakete)) dazu(p.name, p.version, p.identifier, p.text, 'im Bündel');
// In diesen beiden steckt immer Svelte. Bleibt Vite eine schuldig, fehlten sonst still Texte. Im Service Worker steckt bisher kein Paket.
const schuldig = ['server/.vite/lizenzen.json', 'client/.vite/lizenzen-browser.json'].filter((bau) => !im_buendel.some((l) => l.datei.endsWith(bau) && l.pakete.some((p) => p.name === 'svelte')));
// Vite und Rolldown legen beim Bauen ein paar eigene Zeilen dazu und nennen sich nicht. In Vites Datei steht danach, was nur in Vite selbst steckt.
for (const name of ['vite', 'rolldown']) {
	const { version, license } = json(`node_modules/${name}/package.json`);
	dazu(name, version, license, text_im(`node_modules/${name}`).split('\n# Licenses of bundled dependencies')[0], 'im Bündel');
}
// Was npm beim Aufräumen stehen lässt.
for (const [ordner, p] of Object.entries(json('node_modules/.package-lock.json').packages as Record<string, { version: string; license?: string; dev?: true }>)) {
	if (!p.dev) dazu(ordner.split('node_modules/').at(-1)!, p.version, p.license, text_im(ordner), 'daneben');
}

const l = [...pakete.values()].sort((a, b) => (a.wer < b.wer ? -1 : 1));
const ohne = l.filter((p) => !p.text).map((p) => p.wer);
const fehler = schuldig.length
	? `Vites Liste fehlt oder nennt nicht einmal Svelte: ${schuldig.join(', ')}. Stimmt license in vite.config.ts noch?`
	: ohne.length
		? `Ohne Lizenztext: ${ohne.join(', ')}. Er gehört aus dem Quelltext des Pakets nach lizenzen/pakete/<name>.txt.`
		: null;
if (fehler) {
	console.error(fehler);
	process.exit(1);
}

cpSync('lizenzen', ziel, { recursive: true, filter: (von) => von !== join('lizenzen', 'pakete') });
copyFileSync('src/lib/schrift/OFL.txt', join(ziel, 'inter.txt'));
const [breit, breite] = [(p: Paket) => p.wer.length, (p: Paket) => p.lizenz.length].map((f) => Math.max(...l.map(f)));
writeFileSync(
	join(ziel, 'pakete.txt'),
	[
		'Pakete aus npm in diesem Abbild. „Im Bündel“ heißt: Ein Teil davon steckt in /app/build. „Daneben“ liegen sie unter /app/node_modules.\n',
		...l.map((p) => `  ${p.wer.padEnd(breit)}  ${p.lizenz.padEnd(breite)}  ${p.wo}`),
		...l.map((p) => `\n${'='.repeat(80)}\n${p.wer}, ${p.lizenz}\n\n${p.text}`)
	].join('\n') + '\n'
);
console.log(`Lizenztexte von ${l.length} Paketen, dazu Hus, Schrift und Symbole, liegen in ${ziel}.`);
