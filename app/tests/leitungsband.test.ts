/** Wo es dasteht, wenn etwas zwischen Hus und Home Assistant klemmt: das Band über den Ansichten, die Zeile unter „Technik“ und das Blatt für den Token. Die Sätze selbst stehen in verbindung.test.ts. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Haus } from '#lib/haus';
import type { Rolle } from '#lib/rollen';
import { im_browser } from './browser';
import { h } from './hilfe';

const browser = im_browser();
let band: (haus: Partial<Haus>, rolle: Rolle, steht?: boolean) => string;
let raeume: (leitung: Haus['leitung']) => string;
/** Die Seite „Technik“. `fehler`: was der Server dazu weiß, `geladen`: bei welchem Stand er es sagte. */
let technik: (haus: Partial<Haus>, fehler?: string | null, geladen?: Haus['leitung']) => string;
let blatt: (abgelehnt: boolean) => string;
beforeAll(async () => {
	const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
	const { page } = await browser.laden<{ page: { data: unknown } }>('$app/state');
	const { default: Leitungsband } = await browser.laden<{ default: never }>('/src/lib/components/Leitungsband.svelte');
	band = (haus, rolle, steht = true) => {
		page.data = { benutzer: { rolle } };
		return render(Leitungsband, { props: { live: { steht, haus: h([], [], haus) } } } as never).body.replace(/<!--.*?-->/g, '').trim();
	};
	const leitung = await browser.laden<typeof import('#lib/live.svelte')>('/src/lib/live.svelte.ts');
	const { default: Raeume } = await browser.laden<{ default: (z: unknown, p: object) => void }>('/src/routes/raeume/+page.svelte');
	raeume = (stand) => {
		page.data = { benutzer: { rolle: 'alles', anzeigename: 'Anna', bild: null } };
		return render(((z: unknown, p: object) => (leitung.live_setzen(new leitung.Live(h([], [], { leitung: stand }), Date.now())), Raeume(z, p))) as never, { props: { data: page.data } } as never).body;
	};
	const { default: Technik } = await browser.laden<{ default: (z: unknown, p: object) => void }>('/src/routes/einstellungen/technik/+page.svelte');
	const text = (html: string) => html.replace(/<!--.*?-->/g, '').replace(/<(style|svg|dialog)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\u00a0/g, ' ').replace(/\s+/g, ' ');
	technik = (stand, fehler = null, geladen = stand.leitung) => {
		const rahmen = { benutzer: { rolle: 'alles', anzeigename: 'Anna', bild: null }, passkey_wort: 'Face ID' };
		page.data = rahmen;
		const verbindung = { leitung: geladen, url: 'http://ha.lan:8123', herkunft: 'hand', info: { raeume: 14, geraete: 56, seit: null }, fehler, schaltet: true, darf: [], namen: true, wetter: { gewaehlt: '', von_selbst: null, alle: [] }, schluessel: [], hoert_mit: false, adresse: null };
		const zugang = { oidc: null, lokal: true, lokal_fest: false, nur_passwort: [], rueckruf: 'https://hus.example.net/anmelden/rueckruf' };
		return text(render(((z: unknown, p: object) => (leitung.live_setzen(new leitung.Live(h([], [], stand), Date.now())), Technik(z, p))) as never, { props: { data: { ...rahmen, verbindung, zugang } } } as never).body);
	};
	const { default: VerbindungBlatt } = await browser.laden<{ default: never }>('/src/lib/components/VerbindungBlatt.svelte');
	blatt = (abgelehnt) => render(VerbindungBlatt, { props: { offen: true, url: 'http://ha.lan:8123', abgelehnt, onschliessen: () => {}, ongeaendert: async () => {} } } as never).body;
});

const WEG = /<a href="([^"]*)">([^<]*)<\/a>/;
describe('Kennt Home Assistant den Token nicht mehr,', () => {
	it('führt es Erwachsene dorthin, wo ein neuer hineinkommt', () => {
		const da = band({ leitung: 'getrennt', woran: 'token' }, 'alles');
		expect(da).toMatch(/Home Assistant kennt den Token von Hus nicht mehr\. .* gerade nicht\. <a/);
		expect(WEG.exec(da)?.slice(1)).toEqual(['/einstellungen/technik', 'Neuen Token eintragen']);
	});
	it('ein Kind nicht, und als App in Home Assistant hilft dort nichts', () => {
		expect(band({ leitung: 'getrennt', woran: 'token' }, 'kind')).toMatch(/Da muss jemand Erwachsenes nachsehen\.\s*<\/span><\/p>$/);
		const app = band({ leitung: 'getrennt', woran: 'token_app' }, 'alles');
		expect([app.includes('Starte die App Hus in Home Assistant neu'), WEG.test(app)]).toEqual([true, false]);
	});
});
it('Lässt es sich nicht lesen, steht auch da, wo der Grund steht', () => expect(WEG.exec(band({ leitung: 'getrennt', woran: 'unlesbar' }, 'alles'))?.[2]).toBe('Nachsehen, woran es liegt'));
it('Antwortet Home Assistant nicht, gibt es nichts zu tun, und ist Hus selbst weg, zählt nur das', () => {
	expect(band({ leitung: 'getrennt' }, 'alles')).toContain('Home Assistant antwortet nicht.');
	expect(band({ leitung: 'getrennt' }, 'alles')).not.toMatch(WEG);
	expect(band({ leitung: 'getrennt', woran: 'token' }, 'alles', false)).toContain('Keine Verbindung zu Hus.');
	expect(band({ leitung: 'getrennt', woran: 'token' }, 'alles', false)).not.toMatch(WEG);
	expect(band({}, 'alles')).toBe('');
});
it('Kam Hus noch nie ans Haus heran, behauptet es nicht, in Home Assistant gäbe es keine Räume', () => {
	for (const stand of ['aus', 'getrennt', 'startet'] as const) expect(raeume(stand), stand).toContain('Hier stehen eure Räume, sobald Hus mit Home Assistant verbunden ist.');
	expect(raeume('ja')).toContain('Hier steht jeder Raum, in dem es etwas gibt.');
});

describe('Unter „Technik“', () => {
	it.each(['token', 'token_app', 'unlesbar', undefined] as const)('steht „Erneut versuchen“, wenn die Verbindung weg ist (%s): Mit einem abgelehnten Token geht es nur so weiter', (woran) => {
		const da = technik({ leitung: 'getrennt', woran });
		expect([da.includes('Erneut versuchen'), da.includes('Neu lesen')]).toEqual([true, false]);
	});
	it('sonst nicht: Steht sie, liest man neu, und startet Home Assistant, wartet man', () => {
		expect([technik({ leitung: 'ja' }).includes('Neu lesen'), technik({ leitung: 'ja' }).includes('Erneut versuchen')]).toEqual([true, false]);
		expect(technik({ leitung: 'startet' })).not.toMatch(/Erneut versuchen|Neu lesen/);
	});
	it('steht sie, und Hus kann nur nichts Neues mehr lesen, steht der Grund daneben', () => {
		expect(technik({ leitung: 'ja' }, 'Darum.')).toContain('Verbunden Neue Räume, Geräte und Namen kommen gerade nicht an. Darum.');
		expect(technik({ leitung: 'ja' })).toContain('Verbunden 14 Räume, 56 Geräte');
	});
	it('gilt ein Grund nur für den Stand, bei dem ihn der Server nannte. Bis die Seite neu geladen ist, stünde sonst der von eben da', () => {
		expect(technik({ leitung: 'ja' }, 'Unter http://ha.lan:8123 antwortet niemand.', 'getrennt')).toContain('Verbunden 14 Räume, 56 Geräte');
		expect(technik({ leitung: 'getrennt' }, 'Darum.', 'ja')).toContain('Keine Verbindung Hus versucht es weiter');
		expect(technik({ leitung: 'getrennt' }, 'Darum.')).toContain('Keine Verbindung Darum.');
	});
	it('sagt das Feld für den Token nicht „unverändert“, wenn der alte nicht mehr gilt', () => {
		const feld = (html: string) => /<input[^>]*type="password"[^>]*placeholder="([^"]*)"/.exec(html)?.[1];
		expect([feld(blatt(true)), feld(blatt(false))]).toEqual(['eyJ…', 'unverändert']);
	});
});
