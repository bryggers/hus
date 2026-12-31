/** Der Schalter APP_BILDER, und ob man auf den Kacheln die Namen lesen kann. In einer eigenen Datei, denn für den Schalter lädt sie den Server zweimal neu. */
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { kontrast, type RGB } from '#lib/lichtfarben';
import { variables } from '../src/env';

const lesen = (weg: string) => readFileSync(new URL(weg, import.meta.url), 'utf8');

it('Ohne Angabe holt Hus keine: Fremde Bilder soll jemand wollen', () => {
	const gilt = (wert?: string) => variables.APP_BILDER.schema['~standard'].validate(wert) as { value?: boolean };
	expect([undefined, '', 'aus', 'an'].map((w) => gilt(w).value)).toEqual([false, false, false, true]);
});

it.each([[true, 'fragt Hus bei Apple'], [false, 'fragt es nie']])('APP_BILDER: %s, dann %s', async (an) => {
	vi.resetModules();
	vi.doMock('./umgebung', async (echt) => ({ ...((await echt()) as object), APP_BILDER: an }));
	const { APPLE } = await import('../src/lib/server/apps');
	expect(typeof APPLE.abruf).toBe(an ? 'function' : 'object');
	expect(APPLE.abruf === null).toBe(!an);
});

it('„Einstellungen“ hat jeder Apple TV, und nie ein Bild dazu: Auf Schirmen ab 375 px steht es auch auf einer kleinen Kachel in einer Zeile', () => {
	const rand = Number(/\.wort \{[^}]*\tpadding: 0 ([\d.]+)%;/.exec(lesen('../src/lib/components/Appkachel.svelte'))![1]) / 100;
	// Vier Kacheln, dazwischen dreimal --raum-2, außen der Rand der Seite. Das Wort ist darauf 71,9 px breit, gemessen in WebKit und Chromium.
	expect(((375 - 2 * 16 - 3 * 8) / 4) * (1 - 2 * rand)).toBeGreaterThan(72);
});

it('Ist eine App schon gewählt, wird ihr Name in der Auswahl blasser und bleibt trotzdem lesbar', () => {
	const css = lesen('../src/app.css');
	/** Zuerst hell, dann dunkel. */
	const farben = (text: string, name: string) => [...text.matchAll(new RegExp(`${name}: #([0-9a-f]{6});`, 'g'))].map(([, f]) => [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)) as RGB);
	const [schrift, kachel] = [farben(css, '--akzent'), farben(css, '--akzent-leise')];
	// Im Dunkeln liegt ein Blatt eine Stufe höher als die Seite.
	const blatt = [farben(css, '--flaeche-tief')[0], farben(lesen('../src/lib/components/Formblatt.svelte'), '--flaeche-tief')[0]];
	const deckt = Number(/\.dabei > :global\(\.kachel\.ohne\) \{\s*opacity: ([\d.]+);/.exec(lesen('../src/lib/components/AppBlatt.svelte'))![1]);
	const auf_dem_blatt = (f: RGB, i: number) => f.map((x, k) => Math.round(x * deckt + blatt[i][k] * (1 - deckt))) as RGB;
	for (const i of [0, 1]) expect(kontrast(auf_dem_blatt(schrift[i], i), auf_dem_blatt(kachel[i], i)), ['hell', 'dunkel'][i]).toBeGreaterThanOrEqual(4.5);
});
