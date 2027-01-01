/**
 * Was die Bausteine zeigen, als HTML gerechnet: dass nach einer Pause nichts über Zugänge behauptet wird, solange es
 * ungeprüft ist (lib/live.svelte.ts › geprueft), dass beim Wechsel der Etage nur die vordere Tipps annimmt, und dass
 * Zahl und Einheit in einer Zeile bleiben.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Etage, Haus } from '#lib/haus';
import type { Live } from '#lib/live.svelte';
import hausbild from '../src/lib/components/Hausbild.svelte?raw';
import { im_browser } from './browser';
import { g, h, r } from './hilfe';

const browser = im_browser();
type Baustein = (r: unknown, p: object) => void;
let leitung: typeof import('#lib/live.svelte');
let render: typeof import('svelte/server').render;
const bausteine: Record<string, Baustein> = {};
beforeAll(async () => {
	leitung = await browser.laden('/src/lib/live.svelte.ts');
	// Von demselben Svelte wie die Bausteine.
	({ render } = await browser.laden<typeof import('svelte/server')>('svelte/server'));
	for (const name of ['Oeffnung', 'Hausbild', 'Fernseher', 'Zeile', 'Hinweis', 'Teile', 'Tablet']) bausteine[name] = (await browser.laden<{ default: Baustein }>(`/src/lib/components/${name}.svelte`)).default;
});

const EG: Etage = { id: 'eg', name: 'Unten', art: 'haus', rang: 0 };
const OG: Etage = { id: 'og', name: 'Oben', art: 'haus', rang: 1 };
const haus: Haus = h(
	[
		g('lock.a', 'schloss', { raum: 'flur', lang: 'Haustür', zu: true }),
		g('cover.t', 'tor', { raum: 'flur', lang: 'Garagentor', stand: 'offen', seit: 1 }),
		g('binary_sensor.t', 'oeffnung', { raum: 'bad', lang: 'Badtür', form: 'tuer', stand: 'zu' }),
		g('binary_sensor.f', 'oeffnung', { raum: 'bad', lang: 'Badfenster', form: 'fenster', stand: 'gekippt', seit: 1 }),
		g('light.f', 'licht', { raum: 'flur', lang: 'Flurlicht', an: true })
	],
	[r('flur', { name: 'Flur' }), r('bad', { name: 'Bad', etage: 'og' })],
	{ etagen: [EG, OG] }
);
function zeichnen(name: string, geprueft: boolean, dazu: (live: Live) => object, zweifel = true, hier = haus) {
	const live = new leitung.Live(hier, Date.now());
	live.sicher = geprueft;
	live.zweifel_zeigen = zweifel;
	return render(((z: unknown, p: object) => {
		leitung.live_setzen(live);
		bausteine[name](z, p);
	}) as never, { props: dazu(live) as never }).body;
}
/** Was man lesen kann: ohne das, was nur seinen Platz hält, und ohne Knöpfe, die bieten nur etwas an. */
function zu_lesen(html: string) {
	for (;;) {
		const ab = html.search(/<span class="davor/);
		if (ab < 0) break;
		let [tief, bis] = [0, ab];
		for (const m of html.slice(ab).matchAll(/<(\/?)span\b[^>]*>/g)) if (!(tief += m[1] ? -1 : 1)) { bis = ab + m.index + m[0].length; break; }
		html = html.slice(0, ab) + html.slice(bis);
	}
	// Auf dem Blatt versteckt es das CSS (components/Blatt.svelte). In der Leiste und im Namen der Etage darüber nicht.
	html = html.replace(/<div class="blatt[^"]*\bungewiss\b[^]*?<\/section>/g, (blatt) => blatt.replace(/<span class="(offen|zugang)\b[^"]*">[^<]*<\/span>/g, ''));
	return html.replace(/<button\b[^]*?<\/button>/g, (k) => (k.includes('aria-pressed') ? k : '')).replace(/<!--[^]*?-->|<style[^]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

describe('Am Tablet', () => {
	const jetzt = new Date('2027-01-01T10:00:00+01:00');
	const daten = { unterwegs: [{ nr: 0, wo: 'Arbeit', seit: 1, anfang: 'A', bild: null }], abfuhren: [], grad: { drinnen: 24, draussen: -1 } };
	const tablet = (ansicht: string, mehr: Partial<Haus> = {}, weg = false) => {
		const hier = { ...haus, ...mehr };
		const profil = { ansicht, nacht: null, bedienen: ['light.f', 'cover.r'] };
		return zeichnen('Tablet', !weg, () => ({ haus: hier, jetzt, daten, profil, ansicht, weg: weg ? { seit: null } : null }), true, hier);
	};
	it('verbirgt bei einem Ausfall den letzten Stand und alle Knöpfe', () => {
		expect(tablet('licht')).toContain('Licht in Flur ausschalten');
		const ohne = tablet('licht', {}, true);
		expect(ohne).toContain('Keine Verbindung');
		expect(ohne).not.toMatch(/<button|Badfenster|24°|Arbeit/);
	});
	it('bei der Klingel weichen die Personen, auch nachts bleibt die Meldung sichtbar', () => {
		expect(tablet('flur')).toContain('Arbeit');
		for (const ansicht of ['flur', 'nacht']) {
			const klingeln = tablet(ansicht, { geklingelt: jetzt.getTime() / 1000 });
			expect(klingeln).toContain('Es hat geklingelt');
			expect(klingeln).not.toContain('Arbeit');
		}
	});
	it('bei Nacht bleibt von der Bedienung nur ein Stopp für bereits fahrende Rollläden', () => {
		const bild = tablet('nacht', { geraete: { 'cover.r': g('cover.r', 'rollladen', { faehrt: 'auf', lang: 'Antrieb' }) } });
		expect(bild).toContain('Antrieb stoppen');
		expect(bild).not.toMatch(/schließen|öffnen|Arbeit/);
	});
});

describe('Nach einer Pause', () => {
	const STAND = /\b(offen|zu|gekippt|abgeschlossen)\b/;
	it.each([['lock.a', 'abgeschlossen'], ['cover.t', 'offen'], ['binary_sensor.t', 'zu'], ['binary_sensor.f', 'gekippt']])('steht bei %s erst „%s“, wenn es geprüft ist', (id, stand) => {
		const zeile = (geprueft: boolean) => zu_lesen(zeichnen('Oeffnung', geprueft, (live) => ({ g: haus.geraete[id], live, rolle: 'alles' })));
		expect(zeile(true)).toContain(stand);
		expect(zeile(false)).not.toMatch(STAND);
		expect(zeile(false)).toMatch(/wird geprüft …|…/);
	});
	it('ohne den Schalter bleibt der letzte Stand stehen, auch im Grundriss', () => {
		expect(new leitung.Live(haus, Date.now()).zweifel_zeigen).toBe(true);
		const zeile = (geprueft: boolean) => zeichnen('Oeffnung', geprueft, (live) => ({ g: haus.geraete['cover.t'], live, rolle: 'alles' }), false);
		expect(zeile(false)).toBe(zeile(true));
		const bild = (geprueft: boolean) => zeichnen('Hausbild', geprueft, () => ({ haus }), false);
		expect(bild(false)).toBe(bild(true));
	});
	it('sagt der Grundriss nichts über Türen und Tore, wohl aber über das Licht', () => {
		const bild = (geprueft: boolean) => zeichnen('Hausbild', geprueft, () => ({ haus }));
		expect(zu_lesen(bild(true))).toMatch(/1 offen/);
		expect(zu_lesen(bild(false))).not.toMatch(STAND);
		expect(bild(false)).not.toMatch(/aria-label="[^"]*\b(offen|gekippt|abgeschlossen)\b/);
		// Was damals war, ist längst geprüft.
		expect(zu_lesen(zeichnen('Hausbild', false, () => ({ haus, von_damals: true })))).toMatch(/1 offen/);
	});
});

it('Meldet sich der Kontakt an der Tür nicht, steht das beim Schloss, und kein „seit“: Von da an war vielleicht nur der Riegel draußen', () => {
	const mit = (stand: 'zu' | 'offen' | 'gekippt' | null, zu = true) => ({ ...haus, geraete: { ...haus.geraete, 'lock.a': g('lock.a', 'schloss', { raum: 'flur', lang: 'Haustür', zu, seit: 1, tuer: 'binary_sensor.k', kontakt: { name: 'Haustür', stand, seit: 2, ...(stand ? {} : { fehlt: 'Haustür' }) } }) } });
	const roh = (h: Haus) => zeichnen('Oeffnung', true, (live) => ({ g: h.geraete['lock.a'], live, rolle: 'alles' }), true, h);
	const zeile = (h: Haus) => zu_lesen(roh(h));
	expect(zeile(mit(null))).toBe('Haustür abgeschlossen, ob die Tür zu ist, meldet niemand');
	expect(zeile(mit('zu'))).toMatch(/^Haustür abgeschlossen seit /);
	// Steht sie nicht zu, sagt die Zeile Stellung und Riegel getrennt, und abschließen lässt sie sich nicht.
	for (const stand of ['offen', 'gekippt'] as const) {
		expect(zeile(mit(stand))).toMatch(new RegExp(`^Haustür ${stand} seit .+, der Riegel ist ausgefahren`));
		expect(zeile(mit(stand, false))).toMatch(new RegExp(`^Haustür ${stand} seit (?!.*Riegel)`));
		expect(roh(mit(stand, false))).not.toMatch(/Abschließen/);
	}
	expect(roh(mit('zu', false))).toMatch(/Abschließen/);
});

it('Schlägt ein Melder an, steht sein Zeichen im Schild des Raums, und vorgelesen wird es zuerst, auch solange Türen noch geprüft werden', () => {
	const mit = (an: boolean) => ({ ...haus, geraete: { ...haus.geraete, m: g('m', 'melder', { raum: 'flur', melder: 'rauch', lang: 'Rauch im Flur', an }) } });
	const bild = (an: boolean, geprueft = true) => zeichnen('Hausbild', geprueft, () => ({ haus: mit(an) }), true, mit(an));
	for (const geprueft of [true, false]) expect(bild(true, geprueft), String(geprueft)).toMatch(/aria-label="Flur, Rauch gemeldet, [^"]*"[^]*?class="alarm /);
	expect(bild(false)).not.toMatch(/Rauch|class="alarm /);
});

it('Ein Fernseher, der kein Apple TV ist, führt nirgendwohin, und sein Knopf fehlt, wo er nichts täte', () => {
	const zeile = (werte: object) => {
		const x = zeichnen('Fernseher', true, (live) => ({ g: g('media_player.lg', 'tv', { lang: 'LG', an: false, ohne_fernbedienung: true, ...werte }), live }));
		return [/<a\b/.test(x), /<button\b/.test(x)];
	};
	expect([zeile({}), zeile({ ohne_an: true }), zeile({ ohne_an: true, an: true }), zeile({ weg: true }), zeile({ ohne_fernbedienung: undefined })]).toEqual([[false, true], [false, false], [false, true], [false, false], [true, true]]);
});

it('Beim Wechsel der Etage gehört der nächste Tipp sofort der neuen, auch während die alte noch ausblendet. Stehen sie untereinander, gehen alle', () => {
	const [schmal, hoch] = hausbild.split('<style>')[1].split('@media (min-width: 768px) and (min-height: 1000px)');
	const tipps = (css: string, was: string) => new RegExp(`\\t${was} \\{[^}]*pointer-events: (\\w+);`).exec(css)?.[1];
	expect([tipps(schmal, 'section'), tipps(schmal, 'section\\.vorn'), tipps(hoch, 'section')]).toEqual(['none', 'auto', 'auto']);
});

it('Was Hus nicht selbst schreibt, reißt auch nicht zwischen Zahl und Einheit auseinander, in jeder Zeile und im Hinweis unten', async () => {
	const zeile = render(bausteine.Zeile as never, { props: { titel: 'Rollläden auf 30 %', neben: 'Müll ab 6 Uhr, Terrassentür 2' } as never }).body;
	expect(zeile).toContain('Rollläden auf 30\u00a0%');
	expect(zeile).toContain('Müll ab 6\u00a0Uhr, Terrassentür\u00a02');
	expect(render(bausteine.Teile as never, { props: { teile: [{ text: 'Zwei zu Hause. ' }, { text: 'Terrassentür 2 Wohnzimmer offen', art: 'offen' }] } as never }).body).toContain('Terrassentür\u00a02 Wohnzimmer offen');
	const { hinweis_weg, hinweis_zeigen } = await browser.laden<typeof import('#lib/hinweis.svelte')>('/src/lib/hinweis.svelte.ts');
	hinweis_zeigen({ text: 'Lampe A und 2 mehr haben nicht reagiert.' });
	expect(render(bausteine.Hinweis as never, { props: {} as never }).body).toContain('Lampe A und 2\u00a0mehr haben nicht reagiert.');
	hinweis_weg();
});
