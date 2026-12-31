/**
 * docs/einrichtung.md: Jedes Beispiel darin lässt sich so laden, wie es dasteht, und was die Tabellen aufzählen, gibt es genauso im
 * Programm. Kommt dort etwas dazu, sagt ein roter Test, was in der Anleitung fehlt.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { symbolblatt } from '../werkzeuge/symbolblatt';
import { db } from '#lib/server/db';
import { ablauf, einstellung, geraet, raum, zugang } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { ANGABEN, ARTEN, EINSTELLUNG_NAMEN, GERAET, RAUM } from '#lib/server/einrichtung_pruefen';
import { haus, haus_beenden, verbinden } from '#lib/server/haus';
import { ARTEN as ZIMMER, STUECKE } from '#lib/moebel';
import { WORTE } from '#lib/server/vorschau';
import { SPALTEN } from '#lib/vorschlag';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren } from './hilfe';

const lesen = (weg: string) => readFileSync(new URL(weg, import.meta.url), 'utf8');
const seite = lesen('../../docs/einrichtung.md');
/** Von dieser Überschrift bis zur nächsten derselben Stufe. */
function kapitel(titel: string): string {
	const [stufe] = titel.split(' ');
	const ab = seite.split(`\n${titel}\n`)[1];
	expect(ab, `Das Kapitel „${titel}“ fehlt.`).toBeDefined();
	return ab.split(new RegExp(`\\n#{1,${stufe.length}} `))[0];
}
/** Was in der ersten Spalte der ersten Tabelle in Schreibmaschinenschrift steht. */
const spalte = (text: string) => [...new Set((/(?:^\|.*\|\n)+/m.exec(text)?.[0] ?? '').split('\n').slice(2).flatMap((z) => [...(z.split(/(?<!\\)\|/)[1] ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1])))].sort();
/** Und in der Aufzählung, die mit diesem Wort beginnt. */
const liste = (text: string, erstes: string) => [...text.slice(text.indexOf(`\`${erstes}\``)).split(/\.\n/)[0].matchAll(/`([^`]+)`/g)].map((m) => m[1]);

const beispiele = [...seite.matchAll(/^```json\n([^]*?)^```$/gm)].map((m) => ({ zeile: seite.slice(0, m.index).split('\n').length + 1, text: m[1] }));

/** Ohne das, was dort weg soll, und ohne, was danach leer ist. */
function uebrig(w: any): any {
	if (!w || typeof w !== 'object' || Array.isArray(w)) return w ?? undefined;
	const o = Object.fromEntries(Object.entries(w).map(([k, x]) => [k, uebrig(x)]).filter(([, x]) => x !== undefined));
	return Object.keys(o).length ? o : undefined;
}

describe('Die Beispiele', () => {
	let s: Spielhaus;
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		await leeren();
		s = await spielhaus({ tempo: 0.02 });
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		vi.restoreAllMocks();
	});
	beforeEach(async () => {
		for (const t of [raum, geraet, ablauf, einstellung]) await db.delete(t);
	});

	it('gibt es, und jedes ist eine ganze Datei', () => {
		expect(beispiele.length).toBeGreaterThan(20);
		// Kein Beispiel ohne Sprache am Block: Es bliebe hier ungeprüft.
		expect(seite.match(/^```\S*$/gm)!.filter((z) => !['```', '```json', '```yaml', '```sh'].includes(z))).toEqual([]);
		expect([...seite.matchAll(/^```\n(\s*\{)/gm)]).toEqual([]);
	});
	it.each(beispiele)('Zeile $zeile lässt sich laden, und danach steht es so da', async ({ text }) => {
		await einrichtung_laden(text);
		const { raeume, geraete, ablaeufe, einstellungen } = await einrichtung_ausgeben();
		const d = uebrig(JSON.parse(text)) ?? {};
		expect(raeume).toEqual(d.raeume ?? {});
		expect(geraete).toEqual(d.geraete ?? {});
		expect(ablaeufe).toMatchObject(d.ablaeufe ?? []);
		expect(Object.keys(einstellungen).sort()).toEqual(Object.keys(d.einstellungen ?? {}).sort());
	});
});

describe('Die Tabellen', () => {
	it('nennen jedes Feld eines Raums und eines Geräts und keins, das es nicht gibt', () => {
		expect(spalte(kapitel('### `raeume`'))).toEqual(Object.keys(RAUM).sort());
		expect(spalte(kapitel('### `geraete`'))).toEqual([...Object.keys(GERAET).filter((k) => k !== 'angaben'), ...Object.keys(ANGABEN).map((k) => `angaben.${k}`)].sort());
	});
	it('nennen jede Art, jeden Zweck und jede Einstellung', () => {
		expect(spalte(kapitel('#### Arten'))).toEqual([...ARTEN].sort());
		const zweck = spalte(kapitel('#### Zweck'));
		expect(zweck).toEqual(['abwesend', 'gaeste', 'kameras']);
		expect(zweck.map((z) => ANGABEN.zweck(z))).toEqual(zweck);
		expect(spalte(kapitel('### `einstellungen`'))).toEqual([...EINSTELLUNG_NAMEN].sort());
	});
	it('nennen, was im Grundriss, an einer Leuchte und beim Licht stehen kann', () => {
		const { zeilen: _, hoehen: __, spalten: ___, ...mit_massen } = WORTE.etage;
		expect(spalte(kapitel('### Mit Maßen, aus dem Bauplan'))).toEqual(['himmel', 'wand', ...Object.keys(mit_massen)].sort());
		expect(spalte(kapitel('## `leuchten`'))).toEqual(Object.keys(WORTE.leuchte).sort());
		expect(spalte(kapitel('## `licht`'))).toEqual(Object.keys(WORTE.licht).sort());
	});
	it('nennen alle Zimmerarten und Möbel', () => {
		expect(liste(kapitel('### Was für ein Zimmer'), 'schlafen').sort()).toEqual([...ZIMMER].sort());
		expect(liste(kapitel('### Möbel'), 'bett').sort()).toEqual([...STUECKE].sort());
	});
	it('sagen, was ohne „spalten“ gilt', () => {
		expect(kapitel('### In Zeilen, ohne Maße')).toContain(`sind es drei,** links, Mitte und rechts wie ${SPALTEN.map((n) => n.toLocaleString('de-DE')).join(' zu ')}`);
	});
	it('zeigen jedes Symbol: Fehlt eins, hilft werkzeuge/symbolblatt.ts', () => {
		expect(lesen('../../docs/bilder/symbole.svg') === symbolblatt(), 'docs/bilder/symbole.svg passt nicht mehr zu lib/symbole.ts').toBe(true);
	});
});

it('Die Befehle ohne laufendes Hus sind die, die .github/workflows/sicherung.yml in echtem Docker ausprobiert', () => {
	const probe = lesen('../../.github/workflows/sicherung.yml');
	const befehle = [...kapitel('### Ohne laufendes Hus').matchAll(/^docker compose run.*einrichtung\.ts(?: --lesen)?/gm)].map((m) => m[0]);
	expect(befehle).toHaveLength(2);
	expect(befehle.filter((b) => !probe.includes(b))).toEqual([]);
});

it('Kein Verweis in docs/ und im README zeigt ins Leere', () => {
	const ordner = fileURLToPath(new URL('../../docs/', import.meta.url));
	const seiten = new Map([...readdirSync(ordner).filter((n) => n.endsWith('.md')).map((n) => `${ordner}${n}`), fileURLToPath(new URL('../../README.md', import.meta.url))].map((weg) => [weg, readFileSync(weg, 'utf8').replace(/^```[^]*?^```$/gm, '')]));
	/** Wie GitHub Überschriften zu Ankern macht. */
	const anker = (text: string) => {
		const da = new Map<string, number>();
		return new Set([...text.matchAll(/^#{1,6} (.+)$/gm)].map(([, t]) => {
			const a = t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
			const n = da.get(a) ?? 0;
			da.set(a, n + 1);
			return n ? `${a}-${n}` : a;
		}));
	};
	const tot = [...seiten].flatMap(([weg, text]) =>
		[...text.matchAll(/\]\((?!https?:|mailto:)([^)#\s]*)(?:#([^)\s]*))?\)/g)].flatMap(([, datei, a]) => {
			const ziel = datei ? fileURLToPath(new URL(datei, `file://${weg}`)) : weg;
			const gut = existsSync(ziel) && (!a || !seiten.has(ziel) || anker(seiten.get(ziel)!).has(decodeURIComponent(a)));
			return gut ? [] : [`${weg.split('/').at(-1)}: ${datei}${a ? `#${a}` : ''}`];
		})
	);
	expect(tot).toEqual([]);
});
