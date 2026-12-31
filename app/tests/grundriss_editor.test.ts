/** Die Seite „Grundriss“, wie der Server sie zeichnet: was sie sagt und was sie zur Wahl stellt. */
import { beforeAll, describe, expect, it } from 'vitest';
import { OHNE_HOEHE } from '#lib/etagen';
import type { Grundriss, Seiten } from '#lib/grundriss';
import type { Etage, Geraet, Raum } from '#lib/haus';
import { im_browser } from './browser';
import { g, h, r } from './hilfe';

const browser = im_browser();
const EG: Etage = { id: 'eg', name: 'Erdgeschoss', art: 'haus', rang: 0 };
const DG: Etage = { id: 'dg', name: 'Dachgeschoss', art: 'dach', rang: 2 };
const RAEUME = [['kueche', 'Küche'], ['flur', 'Flur'], ['wohnen', 'Wohnzimmer'], ['balkon', 'Balkon']].map(([id, name], i) => r(id, { name, etage: 'eg', rang: i }));
let seite: (raeume: Raum[], grundriss: Grundriss | null, frage: string, werte?: { etagen?: Etage[]; geraete?: Geraet[] }) => string;
beforeAll(async () => {
	const leitung = await browser.laden<typeof import('#lib/live.svelte')>('/src/lib/live.svelte.ts');
	const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
	const { page } = await browser.laden<{ page: { url: URL } }>('$app/state');
	const { default: Seite } = await browser.laden<{ default: (z: unknown, p: object) => void }>('/src/routes/einstellungen/grundriss/+page.svelte');
	seite = (raeume, grundriss, frage, { etagen = [EG], geraete = [] } = {}) => {
		page.url = new URL(`https://hus.test/einstellungen/grundriss?${frage}`);
		const x = h(geraete, raeume, { etagen, grundriss });
		return render(((z: unknown, p: object) => (leitung.live_setzen(new leitung.Live(x, Date.now())), Seite(z, p))) as never, { props: { data: { alle_etagen: etagen, benutzer: { rolle: 'alles' } } } as never }).body.replace(/<!--.*?-->/g, '');
	};
});
/** Was in einem Feld zur Wahl steht, das Gewählte in Klammern. */
const wahl = (html: string, wort: string) => [...(new RegExp(`${wort}</span>\\s*<select[^>]*>(.*?)</select>`, 's').exec(html)?.[1] ?? '').matchAll(/<option[^>]*?( selected[^>]*)?>(.*?)<\/option>/gs)].map((m) => (m[1] ? `[${m[2]}]` : m[2]));

describe('Warum sich eine Etage nicht ändern lässt', () => {
	it('geht nur ein Zimmer um die Ecke, ist nicht von Türen und Möbeln die Rede', () => {
		const html = seite(RAEUME, { etagen: { eg: { zeilen: ['kueche kueche flur', 'balkon kueche flur', 'wohnen wohnen wohnen'] } } }, 'etage=eg');
		expect(html).toContain('class="planer');
		expect(html).toContain('geht ein Zimmer um die Ecke');
		expect(html).not.toContain('mit Türen, Fenstern und Möbeln');
	});
	it('steht sie gezeichnet in der Datei, auch unter „dach“, sagt es die Seite. Sonst lässt sich verwerfen, was gesichert ist', () => {
		const alle = [...RAEUME, r('ida', { etage: 'dg' }), r('emil', { etage: 'dg' })];
		const dach = { raeume: { ida: { feld: [[0.3, 0.3, 4, 3]] }, emil: { feld: [[4.45, 0.3, 4, 3]] } } };
		const mit = (g: object) => seite(alle, { etagen: { dach: g } } as Grundriss, 'etage=dg', { etagen: [EG, DG] });
		expect(mit(dach)).toContain('Dachgeschoss wieder raten lassen');
		expect(mit({ ...dach, moebel: [] })).toContain('mit Türen, Fenstern und Möbeln. Ändern lässt sie sich nur dort');
		expect(mit({ ...dach, moebel: [] })).not.toContain('wieder raten lassen');
	});
});

it('nur mit einer weiteren Hausetage führt der Hinweis zur Etagenwahl', () => {
	const ohne: Etage = { id: '_ohne', name: 'Ohne Etage', art: 'haus', rang: OHNE_HOEHE };
	const raeume = [...RAEUME, r('buero', { etage: ohne.id })];
	const etagen = [EG, ohne];
	expect(seite(raeume, null, 'etage=_ohne', { etagen })).toContain('wähle darunter die Etage');
	expect(wahl(seite(raeume, null, 'raum=buero', { etagen }), 'Etage')).toEqual(['Erdgeschoss', '[Ohne Etage]']);
	expect(seite(raeume, null, 'etage=eg', { etagen })).not.toContain('wähle darunter die Etage');
	expect(seite(raeume.slice(-1), null, 'etage=_ohne', { etagen: [DG, { ...ohne, name: 'Zuhause' }] })).not.toContain('wähle darunter die Etage');
});

describe('Die Karte eines Zimmers', () => {
	it('was Hus am Namen erkennt, fragt es nicht, und dorthin führt immer ein Weg zurück', () => {
		expect(seite(RAEUME, null, 'raum=balkon')).toContain('aria-label="Balkon"');
		expect(wahl(seite(RAEUME, null, 'raum=balkon'), 'Zimmer')[0]).toBe('[wie der Name sagt]');
		const falsch = wahl(seite(RAEUME, { arten: { balkon: 'schlafen' } }, 'raum=balkon'), 'Zimmer');
		expect([falsch[0], falsch.includes('[Schlafzimmer]')]).toEqual(['wie der Name sagt', true]);
		expect(wahl(seite(RAEUME, null, 'raum=kueche'), 'Zimmer')).toContain('[Küche]');
		const ida = [...RAEUME, r('ida', { name: 'Ida', etage: 'eg', rang: 9 })];
		expect(wahl(seite(ida, null, 'raum=ida'), 'Zimmer')[0]).toBe('[was für eins?]');
		expect(wahl(seite(ida, { arten: { ida: 'kind' } }, 'raum=ida'), 'Zimmer')[0]).toBe('was für eins?');
	});
	it('auch ohne Ziehen lässt sich ein Zimmer neben jedes andere setzen, und außen an', () => {
		expect(wahl(seite(RAEUME, null, 'raum=kueche'), 'Daneben setzen')).toEqual(['[neben …]', 'Balkon', 'Flur', 'Wohnzimmer', 'außen anbauen']);
	});
	it('„An welcher Wand“ steht in der Reihenfolge der Geräte, egal, an welcher sie gerade sind', () => {
		const f = (id: string, name: string, rang = 100) => g(`binary_sensor.${id}`, 'oeffnung', { name, raum: 'wohnen', form: 'fenster', stand: 'zu', rang });
		const geraete = [f('c', 'Fenster 10'), f('b', 'Fenster 2'), f('a', 'Terrassentür', 1)];
		for (const seiten of [{}, { 'binary_sensor.a': 's', 'binary_sensor.c': 'n' }, { 'binary_sensor.a': 'n', 'binary_sensor.b': 's' }] as Seiten[]) {
			const html = seite(RAEUME, { etagen: { eg: { raeume: { kueche: { feld: [[0.3, 0.3, 3, 4]] }, flur: { feld: [[3.45, 0.3, 2, 4]] }, wohnen: { feld: [[5.6, 0.3, 4, 4]] }, balkon: { feld: [[0.3, 4.45, 9.3, 2]] } }, seiten } } }, 'raum=wohnen', { geraete });
			expect([...html.matchAll(/aria-label="([^"]*), Wand"/g)].map((m) => m[1])).toEqual(['Terrassentür', 'Fenster 2', 'Fenster 10']);
		}
	});
});

it('ein Raum, den Hus gerade nicht zeigt, ist ein leerer Platz ohne Namen, der sich antippen lässt', () => {
	const g: Grundriss = { etagen: { eg: { raeume: { kueche: { feld: [[0.3, 0.3, 3, 4]] }, flur: { feld: [[3.45, 0.3, 2, 4]] }, wohnen: { feld: [[5.6, 0.3, 4, 4]] }, balkon: { feld: [[0.3, 4.45, 4, 2]] }, abstellkammer: { feld: [[4.45, 4.45, 5.15, 2]] } } } } };
	const html = seite(RAEUME, g, 'etage=eg');
	expect(html).toContain('aria-label="Leerer Platz, 5,15 mal 2,00 Meter"');
	expect(html).not.toContain('abstellkammer');
	expect(html).toMatch(/Erdgeschoss.*?>4</s);
});
