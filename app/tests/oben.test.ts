/** Welche Fernseher am iPhone ganz oben auf „Jetzt“ stehen: für wen, wann, und wie es in die Einrichtung kommt. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Geraet, Haus, Oben } from '#lib/haus';
import { fernseher_oben } from '#lib/jetzt';
import { andere_leute } from '#lib/personen';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { db } from '#lib/server/db';
import { geraet, zugang, type Benutzer } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { haus, haus_beenden, neu_bauen, verbinden } from '#lib/server/haus';
import type { Rolle } from '#lib/rollen';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { im_browser } from './browser';
import { load as ganz_oben } from '../src/routes/+layout.server';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, g, h, leeren, person, r } from './hilfe';

const browser = im_browser();
/** Ein Wintertag in Berlin. */
const um = (uhr: string, tag = '2027-01-23', zone = '+01:00') => new Date(`${tag}T${uhr}:00${zone}`);
const s = (d: Date) => d.getTime() / 1000;
const ABENDS: Oben = { von: 19, bis: 2, licht: true };

describe('Wer ihn sieht', () => {
	const anna = (werte: Partial<Geraet>) => g('person.anna', 'person', werte);
	const ben = (werte: Partial<Geraet>) => g('person.ben', 'person', werte);
	const oben = (personen: Geraet[], ich: string | null, mehr: { rolle?: Rolle; nur_zeigen?: Haus['nur_zeigen'] } = {}) =>
		fernseher_oben(h([g('media_player.wohnen', 'tv', { oben: true }), ...personen], [], { nur_zeigen: mehr.nur_zeigen ?? [] }), { rolle: mehr.rolle ?? 'alles', ich }, um('15:00')).length > 0;
	it('nur, wer selbst zu Hause ist', () => {
		const h1 = [anna({ da: true }), ben({ da: false })];
		expect([oben(h1, 'person.anna'), oben(h1, 'person.ben')]).toEqual([true, false]);
	});
	it('weiß Home Assistant es gerade nicht, steht er nicht da', () => {
		expect(oben([anna({ da: false, weg: true }), ben({ da: true })], 'person.anna')).toBe(false);
	});
	it('und nur, wer ihn auch bedienen darf: keine Kinder, und niemand, wenn der Haushalt Fernseher nur zeigt', () => {
		const l = [anna({ da: true })];
		expect([oben(l, 'person.anna'), oben(l, 'person.anna', { rolle: 'kind' }), oben(l, 'person.anna', { rolle: 'anzeige' }), oben(l, 'person.anna', { nur_zeigen: ['fernseher'] }), oben(l, 'person.anna', { nur_zeigen: ['heizung'] })]).toEqual([true, false, false, false, true]);
	});
	it('weiß Hus nicht, wer das ist, genügt, dass jemand da ist. Kennt Home Assistant gar niemanden, steht er immer da', () => {
		expect([oben([anna({ da: true })], null), oben([anna({ da: false })], null), oben([anna({ da: true })], 'person.gibt_es_nicht'), oben([], null)]).toEqual([true, false, true, true]);
	});
	it('kommen nach dem Laden Personen dazu, stimmt nicht mehr, wer man ist. Kommt nur jemand heim, schon', () => {
		const beide = h([anna({ da: false }), ben({ da: true })]);
		expect([andere_leute(h([]), beide), andere_leute(beide, h([anna({ da: false })])), andere_leute(beide, h([ben({ da: false }), anna({ da: true }), g('light.a', 'licht')]))]).toEqual([true, true, false]);
	});
});

describe('Wann', () => {
	const bauen = (tv: Partial<Geraet> = {}, licht: Partial<Geraet> = { an: true }): Haus =>
		// Mit Absicht verkehrt herum: Wer links steht, sagt der Rang.
		h([g('person.anna', 'person', { da: true }), g('media_player.schlafen', 'tv', { raum: 'schlafen', oben: ABENDS, rang: 2, an: false, ...tv }), g('media_player.wohnen', 'tv', { raum: 'wohnen', oben: true, rang: 1 }), g('light.nacht', 'licht', { raum: 'schlafen', an: false, ...licht })]);
	const da = (x: Haus, wann: Date) => fernseher_oben(x, { rolle: 'alles', ich: 'person.anna' }, wann).map((t) => t.id.split('.')[1]);
	it('von 19 bis 2 Uhr, wenn dort Licht brennt, auch im Sommer nach unserer Uhr', () => {
		for (const [uhr, soll] of [['07:30', 1], ['18:59', 1], ['19:00', 2], ['23:30', 2], ['00:10', 2], ['01:59', 2], ['02:00', 1]] as const) {
			expect(da(bauen(), um(uhr)).length, uhr).toBe(soll);
			expect(da(bauen(), um(uhr, '2026-07-01', '+02:00')).length, `${uhr} im Juli`).toBe(soll);
		}
	});
	it('der mit dem kleineren Rang steht links', () => {
		expect(da(bauen(), um('21:00'))).toEqual(['wohnen', 'schlafen']);
	});
	it('ohne Licht nicht, auch nicht, wenn die Lampe schweigt oder das Licht woanders brennt', () => {
		expect(da(bauen({}, { an: false }), um('21:00'))).toEqual(['wohnen']);
		expect(da(bauen({}, { an: true, weg: true }), um('21:00'))).toEqual(['wohnen']);
		expect(da(bauen({}, { an: true, raum: 'flur' }), um('21:00'))).toEqual(['wohnen']);
		// Ohne Raum gibt es kein Licht, das zählt. Nicht das im ganzen Haus.
		expect(da(bauen({ raum: null }), um('21:00'))).toEqual(['wohnen']);
	});
	it('läuft dort etwas, bleibt er im Dunkeln, und noch eine halbe Stunde danach', () => {
		const dunkel = { an: false };
		const jetzt = um('23:00');
		expect(da(bauen({ an: true, laeuft: true }, dunkel), jetzt)).toContain('schlafen');
		expect(da(bauen({ an: true, laeuft: false, lief: s(um('22:31')) }, dunkel), jetzt)).toContain('schlafen');
		expect(da(bauen({ an: true, laeuft: false, lief: s(um('22:29')) }, dunkel), jetzt)).not.toContain('schlafen');
		// Eben erst „an“ heißt nicht, dass etwas lief: So meldet er sich auch nach einem Neustart von Home Assistant zurück.
		expect(da(bauen({ an: true, laeuft: false, seit: s(um('22:55')) }, dunkel), jetzt)).not.toContain('schlafen');
		// Aus ist aus.
		expect(da(bauen({ an: false, lief: s(um('22:55')) }, dunkel), jetzt)).not.toContain('schlafen');
		// Schweigt er mitten im Film, bleibt er. Das dauert meist keine Minute.
		expect(da(bauen({ an: false, weg: true, lief: s(um('22:59')) }, dunkel), jetzt)).toContain('schlafen');
		// Um 2 Uhr ist trotzdem Schluss.
		expect(da(bauen({ an: true, laeuft: true }, dunkel), um('02:00'))).not.toContain('schlafen');
	});
	it('jede Bedingung geht auch allein, und ohne Angabe steht er nur in der Liste', () => {
		const tag = um('15:00');
		expect(da(bauen({ oben: { licht: true } }), tag)).toContain('schlafen');
		expect(da(bauen({ oben: { von: 14, bis: 16 } }, { an: false }), tag)).toContain('schlafen');
		expect(da(bauen({ oben: { von: 16, bis: 18 } }), tag)).not.toContain('schlafen');
		expect(da(bauen({ oben: undefined }), um('21:00'))).toEqual(['wohnen']);
	});
	it('meldet er sich kurz nicht, bleibt sein Platz, sonst rückte darunter alles', () => {
		const x = h([g('person.anna', 'person', { da: true }), g('media_player.wohnen', 'tv', { oben: true, weg: true })]);
		expect(da(x, um('15:00'))).toEqual(['wohnen']);
	});
});

describe('Die Kachel', () => {
	it('führt zur Fernbedienung und sagt, was läuft. Meldet er sich nicht, führt sie nirgendwohin', async () => {
		const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
		const { default: Kacheln } = await browser.laden<{ default: never }>('/src/lib/components/Fernsehkacheln.svelte');
		const l = [g('media_player.a', 'tv', { lang: 'Wohnzimmer', an: true, text: 'Netflix' }), g('media_player.b', 'tv', { lang: 'Schlafzimmer', an: false }), g('media_player.c', 'tv', { lang: 'Keller', weg: true })];
		const { body } = render(Kacheln, { props: { l } as never });
		expect([...body.matchAll(/href="([^"]+)" aria-label="([^"]+)"/g)].map((m) => m.slice(1))).toEqual([['/fernbedienung/media_player.a', 'Fernbedienung Wohnzimmer, Netflix'], ['/fernbedienung/media_player.b', 'Fernbedienung Schlafzimmer, aus']]);
		expect(body).toContain('meldet sich nicht');
	});
});

describe('Auf „Jetzt“', () => {
	const EG = { id: 'eg', name: 'Unten', art: 'haus' as const, rang: 0 };
	const x = h([g('person.anna', 'person', { name: 'Anna', da: true }), g('person.ben', 'person', { name: 'Ben', da: false }), g('media_player.a', 'tv', { lang: 'Wohnzimmer', raum: 'wohnen', oben: true, an: true, text: 'Netflix' }), g('media_player.b', 'tv', { lang: 'Schlafzimmer', raum: 'wohnen', an: false })], [r('wohnen')], { etagen: [EG] });
	/** Die Seite als HTML: was als Kachel dasteht, und welche Fernseher in der Liste, am iPhone und sonst. */
	async function seite(benutzer: { rolle: Rolle }, ich: string | null) {
		const leitung = await browser.laden<typeof import('#lib/live.svelte')>('/src/lib/live.svelte.ts');
		const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
		const { default: Jetzt } = await browser.laden<{ default: (z: unknown, p: object) => void }>('/src/routes/jetzt/+page.svelte');
		const { body } = render(((z: unknown, p: object) => (leitung.live_setzen(new leitung.Live(x, um('15:00').getTime())), Jetzt(z, p))) as never, { props: { data: { benutzer: { id: 'k', anzeigename: 'Anna', benutzername: 'anna', bild: null, ...benutzer }, selbst: ich, gesichter: {}, haus: x } } as never });
		const teil = (klasse: string) => new RegExp(`<div class="${klasse}[^"]*">([^]*?)</section>`).exec(body)?.[1] ?? '';
		const namen = (html: string) => ['Wohnzimmer', 'Schlafzimmer'].filter((n) => html.includes(n));
		// VoiceOver liest in der Reihenfolge des Dokuments, und die Kachel steht über dem Grundriss.
		if (body.includes('Fernbedienung')) expect(body.indexOf('Fernbedienung ')).toBeLessThan(body.indexOf('aria-label="Grundriss"'));
		return { kacheln: [...body.matchAll(/aria-label="Fernbedienung (\w+), /g)].map((m) => m[1]), am_iphone: namen(teil('am-iphone svelte')), sonst: namen(teil('sonst svelte')) };
	}
	it('sieht die Kachel, wer selbst zu Hause ist, und in der Liste darunter fehlt er dann. Am iPad und am Mac steht dort alles', async () => {
		expect(await seite({ rolle: 'alles' }, 'person.anna')).toEqual({ kacheln: ['Wohnzimmer'], am_iphone: ['Schlafzimmer'], sonst: ['Wohnzimmer', 'Schlafzimmer'] });
	});
	it('wer unterwegs ist, nicht, auch wenn jemand anders da ist, und Kinder nie', async () => {
		expect((await seite({ rolle: 'alles' }, 'person.ben')).kacheln).toEqual([]);
		expect((await seite({ rolle: 'kind' }, 'person.anna')).kacheln).toEqual([]);
	});
});

describe('In der Einrichtung', () => {
	let sh: Spielhaus;
	const TV = 'media_player.apple_tv';
	const laden = (oben: unknown, id = TV) => einrichtung_laden(JSON.stringify({ geraete: { [id]: { angaben: { oben } } } }));
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		konfig_setzen(konfig_bilden({}));
		await leeren();
		sh = await spielhaus({ tempo: 0.02 });
		await db.insert(zugang).values({ dienst: 'home_assistant', url: sh.url, schluessel: TOKEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
	});
	afterAll(async () => {
		haus_beenden();
		await sh.schliessen();
		konfig_setzen(undefined);
		vi.restoreAllMocks();
	});
	beforeEach(async () => void (await db.delete(geraet)));

	it('steht so im Haus, wie sie geladen wurde, und kommt so wieder heraus', async () => {
		for (const oben of [true, ABENDS, { licht: true }, { von: 8, bis: 12 }] satisfies Oben[]) {
			await laden(oben);
			expect(haus().geraete[TV].oben).toEqual(oben);
			expect((await einrichtung_ausgeben()).geraete[TV]).toEqual({ angaben: { oben } });
		}
		await einrichtung_laden(JSON.stringify({ geraete: { [TV]: { name: 'Fernseher', angaben: { oben: null } } } }));
		expect(haus().geraete[TV].oben).toBeUndefined();
	});
	it.each([
		['nur ein Anfang', { von: 20 }, 'gehören zusammen'],
		['Anfang und Ende gleich', { von: 20, bis: 20 }, 'verschiedene'],
		['eine Uhrzeit, die es nicht gibt', { von: 24, bis: 5 }, '„von“ passt so nicht'],
		['Licht aus', { licht: false }, '„licht“ passt so nicht'],
		['nichts darin', {}, '„oben“ passt so nicht'],
		['ein unbekanntes Feld', { ab: 20 }, 'ab kennt Hus nicht'],
		['ein Text', 'abends', 'Objekt']
	])('%s wird abgelehnt', async (_, oben, text) => {
		await expect(laden(oben)).rejects.toThrow(text);
		expect(await db.select().from(geraet)).toEqual([]);
	});
	it('gibt es nur bei Fernsehern', async () => {
		await expect(laden(true, 'light.esstisch')).rejects.toThrow('nur bei Fernsehern');
	});
	it('wann zuletzt etwas lief, weiß Hus auch, wenn der Titel bei einer Pause stehen bleibt', async () => {
		const jetzt = Math.floor(Date.now() / 1000);
		const film = { app_name: 'Mediathek', media_title: 'Krimi' };
		const tv = () => haus().geraete[TV];
		const melden = async (state: string, seit: number, werte: Record<string, unknown> = film) => (sh.setzen(TV, state, werte, seit), bis(() => zustand_ist(state)));
		const zustand_ist = (state: string) => (state === 'playing' ? !!tv().laeuft : state === 'unavailable' ? tv().weg : state === 'off' ? !tv().an && !tv().weg : !tv().laeuft && !!tv().an);
		await melden('playing', jetzt - 7200);
		expect(tv().lief).toBeUndefined();
		await melden('paused', jetzt - 60);
		// „Seit“ meint weiter den Film.
		expect([tv().text, tv().lief, tv().seit]).toEqual(['Mediathek, Krimi', jetzt - 60, jetzt - 7200]);
		// Wer weitersieht, hat keine Pause mehr, und ein Aussetzer mittendrin zählt als Ende, bis er sich meldet.
		await melden('playing', jetzt - 50);
		expect(tv().lief).toBeUndefined();
		await melden('unavailable', jetzt - 40);
		expect(tv().lief).toBe(jetzt - 40);
		await melden('playing', jetzt - 25);
		expect(tv().lief).toBeUndefined();
		// Danach steht er auf dem Startbildschirm, auch nach einem Neustart von Home Assistant: Gelaufen ist seitdem nichts.
		await melden('idle', jetzt - 20, { app_name: undefined, media_title: undefined });
		await melden('unavailable', jetzt - 10);
		await melden('idle', jetzt - 5);
		expect(tv().lief).toBe(jetzt - 20);
	});
	it('ein anderes Home Assistant erbt das nicht: Dort lief vielleicht nie etwas', async () => {
		const tv = () => haus().geraete[TV];
		const jetzt = Math.floor(Date.now() / 1000);
		sh.setzen(TV, 'playing', {}, jetzt - 60);
		await bis(() => !!tv().laeuft);
		sh.setzen(TV, 'idle', {}, jetzt - 30);
		await bis(() => tv().lief === jetzt - 30);
		await verbinden();
		await bis(() => haus().leitung === 'ja' && !!tv());
		expect([tv().an, tv().lief]).toEqual([true, undefined]);
	});
	it('jedes Konto erfährt, welche Person es selbst ist. Heißt niemand so, bleibt es offen', async () => {
		const ich = async (benutzer: Benutzer) => ((await ganz_oben({ locals: { benutzer, ingressPfad: '' }, depends: () => {}, cookies: { get: () => undefined }, request: new Request('https://hus.test') } as never)) as { selbst?: string | null }).selbst;
		const wer = Object.values(haus().geraete).find((x) => x.art === 'person')!;
		const konto = await person(wer.name);
		expect(await ich(konto)).toBe(wer.id);
		expect(await ich(await person('Zoe'))).toBeNull();
		// Ein Bildschirm an der Wand ist niemand.
		expect(await ich(await person('Kueche', { rolle: 'anzeige' }))).toBeUndefined();
		// Und wen Hus nicht zeigt, den nennt es auch hier nicht.
		await db.insert(geraet).values({ id: wer.id, sichtbar: false });
		await neu_bauen();
		expect(await ich(konto)).toBeNull();
	});
});
