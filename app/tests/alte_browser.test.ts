/**
 * Browser, die Hus nicht ausführen können (app.html): Dort bliebe „Alles zu“ stehen, wie es beim Laden war. Das Skript, das es verdeckt, muss
 * auch der älteste lesen, und nie darf es jemandem dazwischenkommen, dessen Gerät nur länger braucht.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { leeren, person, rufen } from './hilfe';

const vorlage = readFileSync('src/app.html', 'utf8');
const skripte = [...vorlage.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const [wache] = skripte.filter((s) => s.includes('uebernommen'));

/** Liest es wie ein Browser von 2009. Den Leser bringt Svelte mit. */
const { parse } = createRequire(createRequire(import.meta.url).resolve('svelte/package.json'))('acorn') as { parse: (s: string, o: object) => unknown };
const es5 = (skript: string) => parse(skript, { ecmaVersion: 5 });

type Hoerer = (e?: unknown) => void;
/** Eine Seite, so weit das Skript sie kennt. `alt`: was dieser Browser nicht kann. */
function seite({ stand = '30. Dezember um 17:18 Uhr', alt }: { stand?: string; alt?: 'skript' | 'css' | 'alles' } = {}) {
	const klassen = new Set<string>();
	const hoerer = new Map<string, Hoerer>();
	const von_wann = { textContent: '' };
	let [uhr, jetzt, versteckt]: [(() => void) | undefined, number, boolean] = [undefined, 0, false];
	class Alt extends RegExp {
		constructor(m: string) {
			super(m);
			if (alt === 'skript') throw new SyntaxError('invalid group specifier name');
		}
	}
	const window: Record<string, unknown> = {
		addEventListener: (art: string, f: Hoerer) => void hoerer.set(art, f),
		removeEventListener: (art: string) => void hoerer.delete(art)
	};
	const umgebung = {
		window,
		document: { documentElement: { getAttribute: (n: string) => (n === 'data-stand' ? stand : null), classList: { add: (k: string) => klassen.add(k), remove: (k: string) => klassen.delete(k) } }, getElementById: () => von_wann, get hidden() { return versteckt; } },
		RegExp: Alt,
		Date: class { getTime = () => jetzt; },
		setInterval: (f: () => void) => ((uhr = f), 1),
		clearInterval: () => void (uhr = undefined),
		...(alt === 'alles' ? {} : { CSS: { supports: () => alt !== 'css' } })
	};
	vm.runInNewContext(wache, umgebung);
	return {
		verdeckt: () => (klassen.has('verdeckt') ? von_wann.textContent : false),
		/** So viele Sekunden vergehen. `zu_sehen`: Es sieht jemand hin, sonst liegt die Seite hinten. `steht`: Das Gerät schläft, und die Uhr der Seite auch. */
		vergehen: (s: number, { zu_sehen = true, steht = false } = {}) => {
			versteckt = !zu_sehen;
			for (let i = 0; i < s; i++) {
				jetzt += 1000;
				if (!steht) uhr?.();
			}
			versteckt = false;
		},
		geschieht: (art: 'error' | 'unhandledrejection') => hoerer.get(art)?.(),
		uebernimmt: () => (window.uebernommen as (() => void) | undefined)?.(),
		laeuft: () => uhr !== undefined
	};
}
const STAND = '30. Dezember um 17:18 Uhr';

describe('Ein Browser, der zu alt ist,', () => {
	it('kann das Skript lesen: Es ist in der Schreibweise von 2009, wie alles, was um den Hinweis herum steht', () => {
		expect(() => es5(wache)).not.toThrow();
		// Gegenprobe: Die anderen beiden dürfen neuer sein, ohne sie folgt der Browser den Verweisen eben selbst.
		expect(() => es5(skripte.find((s) => s.includes('nachholen'))!)).toThrow();
		const stile = [...vorlage.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join();
		expect(stile).not.toMatch(/var\(|inset|:is\(|:where\(|:has\(|color-mix|dvh|svh|\bgap\b|clamp\(|min\(|max\(|&/);
	});
	it.each(['skript', 'css', 'alles'] as const)('sieht nach fünfzehn Sekunden nichts mehr vom Haus, sondern von wann es war (es fehlt: %s)', (alt) => {
		const s = seite({ alt });
		s.vergehen(14);
		expect(s.verdeckt()).toBe(false);
		s.vergehen(1);
		expect(s.verdeckt()).toBe(STAND);
	});
	it('auch wenn das Tablet dazwischen schlief: Sonst stünde nach dem Aufwachen noch einmal der Stand von gestern da', () => {
		const s = seite({ alt: 'skript' });
		s.vergehen(3);
		s.vergehen(3600, { steht: true });
		s.vergehen(1);
		expect(s.verdeckt()).toBe(STAND);
	});
});

describe('Ein Browser, der alles kann,', () => {
	it('sieht es nicht, solange er nur länger braucht, und übernimmt die App, nie mehr', () => {
		const s = seite();
		s.vergehen(59);
		expect(s.verdeckt()).toBe(false);
		s.uebernimmt();
		s.geschieht('error');
		s.vergehen(3600);
		expect([s.verdeckt(), s.laeuft()]).toEqual([false, false]);
	});
	it.each(['error', 'unhandledrejection'] as const)('kommen die Skripte nicht an oder brechen sie ab (%s), steht es nach fünfzehn Sekunden da', (art) => {
		const s = seite();
		s.vergehen(3);
		s.geschieht(art);
		s.vergehen(11);
		expect(s.verdeckt()).toBe(false);
		s.vergehen(1);
		expect(s.verdeckt()).toBe(STAND);
	});
	it('kommt gar nichts, nach einer Minute, aber nur nach einer, in der jemand hinsah', () => {
		const s = seite();
		s.vergehen(30);
		s.vergehen(500, { zu_sehen: false });
		s.vergehen(29);
		expect(s.verdeckt()).toBe(false);
		s.vergehen(1);
		expect(s.verdeckt()).toBe(STAND);
	});
	it('übernimmt die App dann doch noch, geht es wieder weg', () => {
		const s = seite();
		s.vergehen(60);
		expect(s.verdeckt()).toBe(STAND);
		s.uebernimmt();
		expect(s.verdeckt()).toBe(false);
	});
});

it('Steht nichts vom Haus da, gibt es nichts zu verdecken', () => {
	const s = seite({ stand: '', alt: 'alles' });
	s.vergehen(100);
	s.uebernimmt();
	expect([s.verdeckt(), s.laeuft()]).toEqual([false, false]);
});

it('Verdeckt heißt: Der Hinweis ist da, und vom Haus ist nichts mehr zu sehen, zu hören oder anzutippen. Vorher ist es umgekehrt', () => {
	const stil = /<style>([\s\S]*?)<\/style>/.exec(vorlage)![1];
	const gilt = (auswahl: string) => stil.split('\n').map((z) => z.trim()).find((z) => z.startsWith(`${auswahl} {`))?.slice(auswahl.length + 3, -2);
	expect(gilt('#laeuft-nicht')).toMatch(/^display: none; /);
	expect(gilt('.verdeckt #laeuft-nicht')).toBe('display: block;');
	expect(gilt('.verdeckt #hus')).toBe('visibility: hidden;');
	for (const id of ['hus', 'laeuft-nicht', 'von-wann']) expect(vorlage.split(`id="${id}"`)).toHaveLength(2);
});

describe('Der Server sagt der Seite, von wann sie ist,', () => {
	beforeEach(async () => {
		vi.spyOn(console, 'log').mockImplementation(() => {});
		konfig_setzen(konfig_bilden({}));
		await leeren();
		vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T17:18:00+01:00') });
	});
	afterEach(() => {
		vi.useRealTimers();
		konfig_setzen(undefined);
		vi.restoreAllMocks();
	});
	const stand = async (pfad: string, hus_sitzung?: string) => / data-stand="([^"]*)"/.exec(await (await rufen('GET', pfad, { html: vorlage, ...(hus_sitzung ? { cookies: { hus_sitzung } } : {}) })).antwort.text())?.[1];
	it('sobald dort etwas vom Haus steht', async () => {
		const { id } = await sitzung_anlegen((await person('Anna')).id);
		expect((await stand('/jetzt', id))?.replace('\u00a0', ' ')).toBe(STAND);
	});
	it('vor der Anmeldung nicht: Dort muss das Formular erreichbar bleiben, auch auf einem alten Tablet, das nur die Wand zeigen soll', async () => {
		expect(await stand('/anmelden/fehler')).toBe('');
		const { id } = await sitzung_anlegen((await person('Wand', { rolle: 'anzeige' })).id);
		expect(await stand('/wand', id)).toBe('');
	});
});

it('An der Wand lädt sich die Seite auch dort jede Minute neu: Ihr Skript ist genauso alt geschrieben', () => {
	const seite = /@html '<script>(.*?)<\/' \+ 'script>'/.exec(readFileSync('src/routes/wand/+page.svelte', 'utf8'))![1];
	expect(() => es5(seite)).not.toThrow();
	expect(seite).toContain('location.reload()');
});

it('Welche Browser es sein müssen, steht im Hinweis und in der Anleitung gleich', () => {
	const anleitung = readFileSync('../docs/installation.md', 'utf8');
	const hinweis = /Hus braucht mindestens (.*?)\. Ist/.exec(vorlage)![1].replaceAll('&nbsp;', ' ');
	expect(hinweis).toBe('iOS 16.4, auf anderen Geräten Safari 16.4, Chrome 111, Edge 111 oder Firefox 121');
	for (const zeile of ['| iPhone und iPad | iOS 16.4 |', '| Safari am Mac | 16.4 |', '| Chrome, Edge und andere auf dieser Grundlage | 111 |', '| Firefox | 121 |']) expect(anleitung).toContain(zeile);
});

it('Der Rahmen meldet sich, sobald er läuft, und ohne JavaScript steht gleich da, was fehlt', () => {
	expect(readFileSync('src/routes/+layout.svelte', 'utf8')).toContain('onMount(() => window.uebernommen?.());');
	expect(vorlage).toMatch(/<noscript>[\s\S]*Hus braucht JavaScript[\s\S]*<\/noscript>/);
});
