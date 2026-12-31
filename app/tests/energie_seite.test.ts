/** „Energie“, wie es dasteht: welche Zahlen es in welchem Haus gibt, und dass die Seite ohne Verbindung nichts behauptet. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Leistung } from '#lib/haus';
import type { Kurve, Mengen } from '#lib/strom';
import { im_browser } from './browser';
import { h } from './hilfe';

const browser = im_browser();
let seite: (leitung: 'ja' | 'getrennt' | 'aus', data: { bereit: boolean; kurve?: Kurve }, leistung?: Leistung) => string;
let balken: (tage: object[]) => string;
beforeAll(async () => {
	const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
	const leitung = await browser.laden<typeof import('#lib/live.svelte')>('/src/lib/live.svelte.ts');
	const { default: Seite } = await browser.laden<{ default: (z: unknown, p: object) => void }>('/src/routes/energie/+page.svelte');
	const { default: Wochenbalken } = await browser.laden<{ default: never }>('/src/lib/components/Wochenbalken.svelte');
	const text = (html: string) => html.replace(/<!--.*?-->/g, '').replace(/<(style|svg)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
	seite = (stand, data, leistung) => {
		const haus = { ...h([]), leitung: stand, leistung: leistung ?? null };
		return text(render(((z: unknown, p: object) => (leitung.live_setzen(new leitung.Live(haus, Date.now())), Seite(z, p))) as never, { props: { data: { kurve: null, benutzer: null, ...data } } } as never).body);
	};
	balken = (tage) => text(render(Wochenbalken, { props: { tage } } as never).body);
});
const kurve = (summen: Mengen, mehr: Partial<Kurve> = {}): Kurve => ({ bereich: '12h', start: Date.parse('2027-01-12T06:00:00+01:00') / 1000, schritt: 30, n: 2, min: [100, 100], max: [100, 100], sonne: [null, null], spuren: [], spur_schritt: 60, summen, ...mehr });
const KEIN_ZAEHLER = 'Dort ist noch kein Stromzähler mit Leistung eingetragen.';

describe('Ohne Zähler', () => {
	it('sagt die Seite, was fehlt, aber nur, solange Home Assistant da ist: Sonst weiß es niemand', () => {
		expect(seite('ja', { bereit: false })).toContain(KEIN_ZAEHLER);
		expect(seite('getrennt', { bereit: false })).not.toContain(KEIN_ZAEHLER);
		expect(seite('getrennt', { bereit: false })).toContain('Home Assistant antwortet nicht.');
		expect(seite('aus', { bereit: false })).not.toContain(KEIN_ZAEHLER);
	});
});

describe('Die Zahlen', () => {
	const zahlen = (summen: Mengen) => /7 Tage (.*?)(?= ins Netz aus dem Netz| aus dem Netz Ab| Ab |$)/.exec(seite('ja', { bereit: true, kurve: kurve(summen) }))?.[1];
	it('mit einer Solaranlage wie immer', () => expect(zahlen({ sonne: 5, bezug: 4, einspeisung: 1 })).toMatch(/^5,0 kWh Sonne 4,0 kWh aus dem Netz 1,0 kWh ins Netz 8,0 kWh verbraucht/));
	it('ohne nur, was das Haus verbraucht', () => {
		expect(zahlen({ bezug: 7, einspeisung: 0 })).toMatch(/^7,0 kWh verbraucht/);
		expect(seite('ja', { bereit: true, kurve: kurve({ bezug: 7, einspeisung: 0 }) })).not.toMatch(/Sonne|ins Netz/);
	});
	it('mit einem Speicher auch, was hinein- und herausging', () => {
		expect(zahlen({ sonne: 9, bezug: 2, einspeisung: 1, geladen: 5, entladen: 3 })).toMatch(/^9,0 kWh Sonne 2,0 kWh aus dem Netz 1,0 kWh ins Netz 5,0 kWh geladen 3,0 kWh entladen 8,0 kWh verbraucht/);
	});
	it('der Satz darüber nennt ihn auch, solange er etwas tut', () => {
		const satz = (l: Leistung) => seite('ja', { bereit: true }, l).split(' 1 Std.')[0];
		expect(satz({ netz: 450, sonne: 2200, speicher: -800, haus: 1850 })).toContain('450 W aus dem Netz, 2,2 kW von der Sonne, 800 W in den Speicher.');
		expect(satz({ netz: 0, sonne: 0, speicher: 819, haus: 819 })).toContain('0 W aus dem Netz, 819 W aus dem Speicher.');
		expect(satz({ netz: 300, sonne: 0, speicher: 4, haus: 304 })).toMatch(/300 W aus dem Netz\.$/);
		expect(satz({ netz: 300, sonne: null, haus: 300 })).toMatch(/300 W aus dem Netz\.$/);
	});
});

it('Unter den sieben Tagen steht ein Satz, der zum Haus passt', () => {
	const tag = (mehr: object) => balken([{ tag: '2027-01-12', bezug: 4, einspeisung: 0, ...mehr }]);
	expect(tag({ sonne: 5, einspeisung: 1 })).toContain('4,0 kWh aus dem Netz, 5,0 kWh Sonne, davon 1,0 kWh ins Netz. Verbraucht 8,0 kWh.');
	expect(tag({})).toContain('4,0 kWh verbraucht.');
	expect(tag({})).not.toMatch(/Sonne|Netz/);
	expect(tag({ sonne: 5, geladen: 3, entladen: 2 })).toContain('4,0 kWh aus dem Netz, 5,0 kWh Sonne, 3,0 kWh geladen, 2,0 kWh entladen. Verbraucht 8,0 kWh.');
	expect(tag({ einspeisung: 1 })).toContain('4,0 kWh aus dem Netz, 1,0 kWh ins Netz.');
});
