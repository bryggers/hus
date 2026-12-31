/** Ein Schalter in einem Raum: Rechts wird geschaltet, der Name führt Erwachsene zu seiner Seite. Wer ihn dort nur sucht, darf ihn nicht aus Versehen schalten. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Geraet } from '#lib/haus';
import type { Gruppe, Rolle } from '#lib/rollen';
import { im_browser } from './browser';
import { g, h } from './hilfe';

const browser = im_browser();
let zeile: (rolle: Rolle, werte?: Partial<Geraet>, nur_zeigen?: Gruppe[]) => string;
beforeAll(async () => {
	const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
	const { default: Schalterzeile } = await browser.laden<{ default: never }>('/src/lib/components/Schalterzeile.svelte');
	zeile = (rolle, werte = {}, nur_zeigen = []) => {
		const kaffee = g('switch.kaffee', 'schalter', { name: 'Kaffeemaschine', symbol: 'kaffee', raum: 'kueche', ...werte });
		return render(Schalterzeile, { props: { g: kaffee, live: { haus: h([kaffee], [], { nur_zeigen }), jetzt: new Date() }, rolle } } as never).body;
	};
});

const verweis = (html: string) => /<a\b[^]*?<\/a>/.exec(html)?.[0] ?? '';
const schalter = (html: string) => /<input\b[^>]*>/.exec(html)?.[0] ?? '';
const worte = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

describe('Für Erwachsene', () => {
	it('führt der Name zur Seite, und der Schalter steht daneben, nicht darin: Sonst schaltete ein Tipp auf den Namen mit', () => {
		const html = zeile('alles');
		expect([/href="([^"]*)"/.exec(verweis(html))?.[1], worte(verweis(html))]).toEqual(['/geraet/switch.kaffee', 'Kaffeemaschine']);
		expect([verweis(html).includes('<input'), html.split('role="switch"').length - 1]).toEqual([false, 1]);
		// Der Name steht nicht im Label. Dort schaltete er wieder.
		expect(worte(/<label\b[^]*?<\/label>/.exec(html)![0])).toBe('');
	});
	it('sagt der Winkel, dass der Name weiterführt, und er steht nur dort', () => {
		const html = zeile('alles');
		expect([verweis(html).includes('am-namen'), html.includes('class="winkel')]).toEqual([true, false]);
	});
	it('hört man am Schalter nur seinen Namen. Was er gerade tut, steht schon am Verweis davor', () => {
		const html = zeile('alles', { an: true, laeuft: false });
		expect(/aria-label="([^"]*)"/.exec(schalter(html))?.[1]).toBe('Kaffeemaschine');
		expect(worte(verweis(html))).toBe('Kaffeemaschine bereit');
	});
	it.each<[string, Partial<Geraet>, Gruppe[]]>([
		['meldet er sich nicht', { weg: true }, []],
		['zeigt Hus Schalter nur', {}, ['schalter']]
	])('%s, ist nur der Schalter gesperrt. Auf die Seite kommt man trotzdem', (_, werte, nur_zeigen) => {
		const html = zeile('alles', werte, nur_zeigen);
		expect([/\sdisabled\b/.test(schalter(html)), verweis(html) !== '']).toEqual([true, true]);
	});
});

it('Für Kinder gibt es die Seite nicht: Die ganze Zeile ist wie bisher der Schalter, ohne Verweis und ohne Winkel', () => {
	const html = zeile('kind', { an: true, laeuft: false });
	expect([verweis(html), html.includes('am-namen')]).toEqual(['', false]);
	expect(worte(/<label\b[^]*?<\/label>/.exec(html)![0])).toBe('Kaffeemaschine bereit');
	expect([/aria-label="([^"]*)"/.exec(schalter(html))?.[1], /\sdisabled\b/.test(schalter(html))]).toEqual(['Kaffeemaschine, bereit', true]);
});
