/** Die Seite zu einem Ablauf: wie seine Schritte heißen, was gerade nicht stimmt, und was der letzte Lauf übrig ließ. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { abweichungen, auswerten, nachholbar, stichworte, was_ist, zeichen, type Pruefung } from '#lib/ablauf';
import type { Geraet } from '#lib/haus';
import type { Ablauf } from '#lib/server/db/schema';
import { Laeufe } from '#lib/server/lauf';
import { im_browser } from './browser';
import { g, h } from './hilfe';

const browser = im_browser();
const lampe = (name: string, mehr: object = {}) => g(`light.${name.toLowerCase()}`, 'licht', { lang: name, name, an: true, ...mehr });
const tor = (mehr: object = {}) => g('cover.tor', 'tor', { lang: 'Garagentor', name: 'Garagentor', stand: 'offen', faehrt: null, ...mehr });
const p = (soll: Pruefung['soll'], text: string, mehr: Partial<Pruefung> = {}): Pruefung => ({ soll, text, ...mehr });

describe('Je Schritt ein Wort und ein Symbol', () => {
	const x = h([tor(), g('cover.hof', 'tor', { lang: 'Hoftor' }), g('media_player.tv', 'tv', { lang: 'Wohnzimmer' }), g('input_boolean.k', 'schalter', { zweck: 'kameras' })]);
	const worte = (...l: Pruefung[]) => stichworte(l, x);
	it('kurz genug, um darunter zu passen', () => {
		const l = [p('an', 'Kameras an', { ids: ['input_boolean.k'] }), p('aus', 'Apple TV und Stehlampe aus', { ids: ['media_player.tv'] }), p('licht_aus', 'Lichter aus'), p('ab', 'Haustür abgeschlossen', { ids: ['lock.x'] }), p('zu', 'Hoftor zu', { ids: ['cover.hof'] })];
		expect(stichworte(l, x)).toEqual(['Kameras', 'Apple TV', 'Lichter', 'Schloss', 'Tor']);
		expect(l.map((q) => zeichen(q, x))).toEqual(['kamera', 'appletv', 'licht', 'schloss', 'tor-zu']);
		expect(zeichen(p('aus', 'LG aus', { ids: ['media_player.lg'] }), h([g('media_player.lg', 'tv', { symbol: 'fernseher', ohne_fernbedienung: true })])), 'das Zeichen von Apple nur am Apple TV').toBe('fernseher');
		expect(worte(p('licht_aus', 'Licht aus in 5 Räumen'), p('zu', 'Garagentor und Hoftor zu', { ids: ['cover.tor', 'cover.hof'] }), p('ab', 'Haustür und Kellertür abgeschlossen', { ids: ['lock.a', 'lock.b'] }))).toEqual(['Licht', 'Tore', 'Schlösser']);
	});
	it('zwei heißen nie gleich, wenn es sich vermeiden lässt', () => {
		expect(worte(p('zu', 'Garagentor zu', { ids: ['cover.tor'] }), p('zu', 'Hoftor zu', { ids: ['cover.hof'] }))).toEqual(['Garagentor', 'Hoftor']);
		expect(worte(p('an', 'Pumpe an'), p('aus', 'Pumpe aus'))).toEqual(['Pumpe an', 'Pumpe aus']);
		expect(worte(p('licht_aus', 'Licht aus: Küche und Bad'), p('licht_aus', 'Licht aus: Flur'))).toEqual(['Küche', 'Flur']);
	});
});

describe('Was gerade nicht stimmt', () => {
	const L = [p('licht_aus', 'Lichter aus', { raeume: ['eg'] }), p('aus', 'Leselampe aus', { ids: ['light.lese'] })];
	it('jedes Gerät einmal, auch wenn es zu zwei Punkten gehört', () => {
		const l = abweichungen(L, [0, 1], h([lampe('Lese', { raum: 'eg' }), lampe('Decke', { raum: 'eg' })]));
		expect(l.map((x) => [x.g.lang, x.i])).toEqual([['Lese', 0], ['Decke', 0]]);
	});
	it('soll etwas erst an- und später ausgehen, gilt der spätere Punkt, sobald er dran ist', () => {
		const P = [p('aus', 'Pumpe und Lüfter aus', { ids: ['switch.p', 'switch.l'], nach: 300, frist: 60 }), p('an', 'Pumpe an', { ids: ['switch.p'], frist: 5 })];
		const mit = (pumpe: boolean, luefter = false) => h([g('switch.p', 'schalter', { an: pumpe }), g('switch.l', 'schalter', { an: luefter })]);
		expect(abweichungen(P, [0, 1], mit(false)), 'aus ist richtig, „Erneut versuchen“ schaltete sie wieder ein').toEqual([]);
		expect(abweichungen(P, [0, 1], mit(true))).toMatchObject([{ i: 0 }]);
		expect(abweichungen(P, [1], mit(false), 100), 'der spätere ist noch nicht dran').toMatchObject([{ i: 1 }]);
		// Der spätere Punkt ist dran, aber noch nicht ganz erledigt: Die Pumpe hat er schon.
		const { ergebnisse } = auswerten(P, mit(false, true), 320, new Set());
		expect(ergebnisse.map((e) => [e.stand, e.schuld.map((x) => x.id)])).toEqual([['wartet', ['switch.l']], ['gut', []]]);
	});
	it('„Lichter aus“, dann „Nachtlicht an“: Das Nachtlicht hält nichts auf', () => {
		const P = [p('licht_aus', 'Lichter aus', { raeume: ['eg'] }), p('an', 'Nachtlicht an', { ids: ['light.nacht'] })];
		const mit = (nacht: boolean, decke = false) => auswerten(P, h([lampe('Nacht', { raum: 'eg', an: nacht }), lampe('Decke', { raum: 'eg', an: decke })]), 60, new Set());
		expect(mit(true).stand).toBe('fertig');
		expect(mit(true, true).ergebnisse.map((e) => [e.stand, e.schuld.map((x) => x.lang)])).toEqual([['haengt', ['Decke']], ['gut', []]]);
		expect(mit(false).ergebnisse.map((e) => e.stand)).toEqual(['gut', 'haengt']);
	});
	it('ein Schloss, das sich nicht meldet, gilt nie als erledigt', () => {
		const [x] = abweichungen([p('ab', 'Zu', { ids: ['lock.a'] })], [0], h([g('lock.a', 'schloss', { zu: null, weg: true })]));
		expect([was_ist(x.p, x.g, ''), nachholbar(x.p, x.g)]).toEqual(['meldet sich nicht', false]);
	});
	it('sagt, wie es ist', () => {
		const ist = (p: Pruefung, g: Geraet, wort: 'noch' | 'wieder' | '' = '') => was_ist(p, g, wort);
		expect([ist(L[0], lampe('a'), 'noch'), ist(L[0], lampe('a'), 'wieder'), ist(L[0], lampe('a'))]).toEqual(['brennt noch', 'brennt wieder', 'brennt']);
		const zu = p('zu', 'x');
		expect([ist(zu, tor(), 'noch'), ist(zu, tor({ stand: 'gekippt' })), ist(zu, tor({ faehrt: 'zu' }), 'noch'), ist(zu, tor({ faehrt: 'zu', haelt: true }), 'noch')]).toEqual(['steht noch offen', 'steht gekippt', 'schließt gerade', 'wird angehalten …']);
		expect([ist(p('an', 'x'), g('switch.k', 'schalter', {}), 'wieder'), ist(p('aus', 'x'), g('switch.k', 'schalter', {}), 'noch')]).toEqual(['wieder aus', 'noch an']);
	});
	it('„Erneut versuchen“ gibt es nur, wo es etwas bewirkt', () => {
		const zu = p('zu', 'x');
		expect(nachholbar(zu, tor())).toBe(true);
		expect(nachholbar(zu, tor({ faehrt: 'zu' })), 'ein zweiter Impuls hielte manches Tor an').toBe(false);
		expect(nachholbar(zu, g('binary_sensor.f', 'oeffnung', { stand: 'offen' }))).toBe(false);
		expect(nachholbar(p('aus', 'x'), g('sensor.m', 'maschine', { an: true }))).toBe(false);
	});
});

describe('Was ansteht, wenn man aufsteht', () => {
	const browser = im_browser();
	let seite: (uhr: string, ...kalender: Geraet[]) => string;
	beforeAll(async () => {
		const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
		const leitung = await browser.laden<typeof import('#lib/live.svelte')>('/src/lib/live.svelte.ts');
		const { default: Seite } = await browser.laden<{ default: (z: unknown, p: object) => void }>('/src/routes/ablauf/[id]/+page.svelte');
		seite = (uhr, ...kalender) => {
			vi.setSystemTime(new Date(uhr));
			const eben = { id: 'nacht', name: 'Gute Nacht', titel: 'Gute Nacht', neben: null, symbol: 'mond', von: null, bis: null, punkte: [], stand: 'ruht', seit: null, wartet: 0, haengt: [], geschafft: [], davor: { stand: 'fertig', seit: Date.now() / 1000 - 600, haengt: [] } };
			const haus = h(kalender, [], { ablaeufe: [eben] as never });
			const { body } = render(((z: unknown, p: object) => (leitung.live_setzen(new leitung.Live(haus, Date.now())), Seite(z, p))) as never, { props: { data: { id: 'nacht', name: 'Gute Nacht', titel: 'Gute Nacht', benutzer: null } } } as never);
			return body.replace(/<!--.*?-->/g, '').replace(/<(style|svg)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
		};
	});
	beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
	afterEach(() => void vi.useRealTimers());
	const familie = (mehr: object) => g('calendar.familie', 'kalender', { name: 'Familie', symbol: 'kalender', ...mehr });

	it('steht abends der Termin von morgen da, auch wenn heute noch etwas läuft', () => {
		const danach = { tag: '2027-05-13', text: 'Zahnarzt' };
		expect(seite('2027-05-12T22:30:00+02:00', familie({ tag: '2027-05-12', text: 'Geburtstag', danach }))).toMatch(/Morgen Zahnarzt Familie/);
		expect(seite('2027-05-12T22:30:00+02:00', familie({ tag: '2027-05-12', text: 'Geburtstag', danach }))).not.toContain('Geburtstag');
		expect(seite('2027-05-12T22:30:00+02:00', familie(danach))).toMatch(/Morgen Zahnarzt Familie/);
	});
	it('nach Mitternacht heißt es heute, und was erst übermorgen kommt, steht nicht da', () => {
		expect(seite('2027-05-13T00:30:00+02:00', familie({ tag: '2027-05-13', text: 'Zahnarzt', danach: { tag: '2027-05-14', text: 'Markt' } }))).toMatch(/Heute Zahnarzt Familie/);
		expect(seite('2027-05-12T22:30:00+02:00', familie({ tag: '2027-05-12', text: 'Geburtstag', danach: { tag: '2027-05-14', text: 'Markt' } }))).not.toMatch(/Morgen|Markt/);
	});
});

describe('Was der letzte Lauf übrig ließ', () => {
	const a = { id: 'a', name: 'A', pruefungen: [p('zu', 'Tor zu', { ids: ['cover.tor'] }), p('licht_aus', 'Lichter aus', { raeume: ['eg'] })] } as unknown as Ablauf;
	const am_haus = (lese: boolean) => h([tor({ stand: 'zu' }), lampe('Lese', { raum: 'eg', an: lese }), lampe('Decke', { raum: 'eg', an: false })]);
	it('nennt die Geräte, an denen es lag, und vergisst es, wenn sich die Punkte ändern', () => {
		const l = new Laeufe();
		l.beginnen(a, 100, null);
		l.pruefen([a], am_haus(true), 150);
		expect(l.kurz(a)).toMatchObject({ punkte: a.pruefungen, stand: 'haengt', haengt: [1], geschafft: [0], davor: null });
		l.pruefen([a], am_haus(true), 100 + 901);
		expect(l.kurz(a)).toMatchObject({ seit: null, stand: 'ruht', haengt: [], davor: { stand: 'haengt', seit: 100, haengt: [{ punkt: 1, ids: ['light.lese'] }] } });
		expect(l.json(a, am_haus(false), 2000, () => null).zuletzt).toMatchObject({ haengt: ['Lichter aus'] });
		l.vergessen('a');
		expect(l.kurz(a).davor).toBeNull();
	});
});

describe('Nach „Alles erledigt“', () => {
	const seit = Math.floor(Date.now() / 1000) - 3600;
	/** Der erste Satz der Seite. */
	async function satz(mehr: object, lauf: object = { seit, stand: 'fertig', haengt: [], geschafft: [0], davor: null }) {
		const leitung = await browser.laden<typeof import('#lib/live.svelte')>('/src/lib/live.svelte.ts');
		const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
		const { default: Seite } = await browser.laden<{ default: (z: unknown, p: object) => void }>('/src/routes/ablauf/[id]/+page.svelte');
		const x = { ...h([tor({ stand: null, ...mehr })]), ablaeufe: [{ id: 'nacht', name: 'Nacht', titel: 'Gute Nacht', neben: null, symbol: 'haken', von: null, bis: null, punkte: [p('zu', 'Garagentor zu', { ids: ['cover.tor'] })], ...lauf }] } as unknown as ReturnType<typeof h>;
		const { body } = render(((z: unknown, props: object) => (leitung.live_setzen(new leitung.Live(x, Date.now())), Seite(z, props))) as never, { props: { data: { id: 'nacht', titel: 'Gute Nacht', benutzer: { rolle: 'alles' } } } as never });
		return body.replace(/<!--.*?-->|<[^>]+>/g, ' ').replace(/\s+/g, ' ');
	}
	it('steht das Tor wieder offen, sagt es die Seite', async () => expect(await satz({ stand: 'offen' })).toContain('Alles erledigt. Garagentor steht wieder offen.'));
	it.each([{ weg: true }, { vermutet: 'unbekannt' }])('weiß Home Assistant nur gerade nichts vom Tor, ist das nicht „wieder anders“ (%j)', async (aus) => {
		const text = await satz(aus);
		expect(text).toContain('Alles erledigt.');
		expect(text).not.toMatch(/Garagentor (steht|meldet|Stand)|seitdem wieder anders/);
	});
	it.each([{ weg: true }, { vermutet: 'unbekannt' }])('und hat es davor nicht geklappt, heißt es nicht „stimmt noch nicht“ (%j)', async (aus) => {
		const davor = { stand: 'haengt', seit, haengt: [{ punkt: 0, ids: ['cover.tor'] }] };
		expect(await satz(aus, { seit: null, stand: 'ruht', haengt: [], geschafft: [], davor })).toContain('Eins hat nicht geklappt. Es meldet sich nicht.');
		expect(await satz({ stand: 'offen' }, { seit: null, stand: 'ruht', haengt: [], geschafft: [], davor })).toContain('Es stimmt noch nicht.');
	});
});
