/** Geräte aus anderen Häusern auf ihren Seiten, als HTML gerechnet: dass der Saugroboter in seinem Raum steht, ein Alarm überall vorn und die Suche sagt, woran es liegt. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { EinstellungenDaten, Eintrag, OhneArt } from '#lib/einstellungen';
import type { Geraet, Haus } from '#lib/haus';
import type { Schritt } from '#lib/schritte';
import { im_browser } from './browser';
import { g, h, r } from './hilfe';

const browser = im_browser();
type Baustein = (r: unknown, p: object) => void;
let leitung: typeof import('#lib/live.svelte');
let render: typeof import('svelte/server').render;
let suche: { begriff: string };
const seiten: Record<string, Baustein> = {};
beforeAll(async () => {
	leitung = await browser.laden('/src/lib/live.svelte.ts');
	({ render } = await browser.laden<typeof import('svelte/server')>('svelte/server'));
	({ suche } = await browser.laden<typeof import('#lib/einstellungen_suche.svelte')>('/src/lib/einstellungen_suche.svelte.ts'));
	const { page } = await browser.laden<{ page: { url: URL } }>('$app/state');
	page.url = new URL('https://hus.test/einstellungen');
	for (const [name, datei] of [['raum', 'routes/raeume/[id]/+page'], ['jetzt', 'routes/jetzt/+page'], ['tueren', 'routes/einstellungen/tueren/+page'], ['liste', 'lib/components/EinstellungenListe'], ['blatt', 'lib/components/GeraetBlatt']]) seiten[name] = (await browser.laden<{ default: Baustein }>(`/src/${datei}.svelte`)).default;
});

function zeichnen(seite: string, haus: Haus, props: object): string {
	const live = new leitung.Live(haus, Date.now());
	live.sicher = true;
	return render(((z: unknown, p: object) => {
		leitung.live_setzen(live);
		seiten[seite](z, p);
	}) as never, { props: props as never }).body;
}
/** Was man lesen kann. */
const zu_lesen = (html: string) => html.replace(/<!--[^]*?-->|<style[^]*?<\/style>|<svg\b[^]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const [flur, keller] = [r('flur', { name: 'Flur' }), r('keller', { name: 'Keller', temperatur: 14 })];
const robi = (werte: Partial<Geraet> = {}) => g('vacuum.robi', 'sauger', { name: 'Robi', lang: 'Robi', symbol: 'sauger', raum: 'flur', macht: 'station', an: false, ...werte });
const wasser = (an: boolean) => g('binary_sensor.w', 'melder', { melder: 'wasser', name: 'Wassermelder', lang: 'Wasser im Keller', raum: 'keller', an });
const ANNA = { rolle: 'alles', anzeigename: 'Anna' };

describe('Ein Raum', () => {
	const raum = (id: string, ...l: Geraet[]) => zeichnen('raum', h(l, [flur, keller]), { data: { id, benutzer: ANNA } });
	it('zählt eine offene Tür nur einmal, auch wenn davor zwei Rollläden hängen', () => {
		const beide = [1, 2].map((n) => g(`cover.r${n}`, 'rollladen', { raum: 'flur', pos: 100, tuer: 'binary_sensor.t', kontakt: { name: 'Terrassentür', stand: 'offen', seit: 0 } }));
		expect(zu_lesen(raum('flur', ...beide))).toContain('Terrassentür steht offen, „Zu“ lässt die Rollläden davor aus.');
	});
	it('nennt den Saugroboter bei den Geräten, mit dem, was er tut, und führt zu seiner Seite', () => {
		expect([robi(), robi({ macht: 'saugt', an: true }), robi({ macht: 'steht', stoerung: true }), robi({ weg: true })].map((x) => /Geräte Robi (.*)$/.exec(zu_lesen(raum('flur', x)))?.[1])).toEqual(['in der Station', 'saugt', 'braucht Hilfe, steht', 'meldet sich nicht']);
		expect(raum('flur', robi())).toContain('href="/sauger/vacuum.robi"');
		expect(raum('keller', robi()), 'nur dort, wo er steht').not.toContain('Robi');
	});
	it('beginnt mit dem Alarm, noch vor der Temperatur, und nur in dem Raum, in dem etwas ist', () => {
		const lampe = g('light.k', 'licht', { raum: 'keller' });
		expect(zu_lesen(raum('keller', lampe, wasser(true)))).toMatch(/^Räume Bearbeiten Keller Wasser gemeldet\. 14,0°/);
		expect(raum('keller', lampe, wasser(true))).toMatch(/class="[^"]*\balarm\b[^"]*"[^>]*>Wasser gemeldet/);
		for (const html of [raum('keller', lampe, wasser(false)), raum('flur', g('light.f', 'licht', { raum: 'flur' }), wasser(true))]) expect(html).not.toContain('Wasser');
	});
});

describe('„Jetzt“', () => {
	const jetzt = (l: Geraet[], schritte: Schritt[] | null = null) => zu_lesen(zeichnen('jetzt', h(l, [flur, keller]), { data: { benutzer: ANNA, schritte, gesichter: {} } }));
	const lader = g('switch.lader', 'schalter', { name: 'Ladegerät' });
	const mit_schalter = (schalter: Geraet, rolle = 'alles', nur_zeigen: Haus['nur_zeigen'] = []) =>
		zeichnen('jetzt', h([schalter], [flur, keller], { nur_zeigen }), { data: { benutzer: { rolle }, schritte: null, gesichter: {} } });
	it('führt vom Namen eines Schalters ohne Raum zu „Was war“, nur rechts wird geschaltet', () => {
		const html = mit_schalter(lader);
		const name = /<a\b[^>]*href="\/geraet\/switch\.lader"[^>]*>[^]*?<\/a>/.exec(html)?.[0] ?? '';
		expect(zu_lesen(name)).toBe('Ladegerät');
		expect(name).not.toContain('<input');
		expect(zu_lesen(/<label\b[^]*?role="switch"[^]*?<\/label>/.exec(html)![0])).toBe('');
		expect(html).toMatch(/<input\b[^>]*aria-label="Ladegerät"/);
	});
	it('auch unter „Haus“ führt der Name weiter und der Stand der Kameras bleibt zu sehen', () => {
		const kamera = g('input_boolean.kameras', 'schalter', { name: 'Kameras', zweck: 'kameras', an: true });
		const html = mit_schalter(kamera, 'alles', ['schalter']);
		expect(html).toContain('href="/geraet/input_boolean.kameras"');
		expect(zu_lesen(html)).toContain('Kameras an');
		expect(html).toMatch(/<input\b[^>]*\bdisabled\b/);
		expect(zu_lesen(mit_schalter({ ...kamera, weg: true }))).toContain('Kameras meldet sich nicht');
	});
	it('Kinder können weder schalten noch den Verlauf öffnen', () => {
		const html = mit_schalter(lader, 'kind');
		expect(html).not.toContain('/geraet/switch.lader');
		expect(html).toMatch(/<input\b[^>]*\bdisabled\b/);
		expect(zu_lesen(html)).toContain('Ladegerät');
	});
	it('nennt einen Saugroboter ohne Raum unter „Geräte“, sonst stünde er nirgends. Saugt er, steht er schon oben', () => {
		expect(jetzt([robi({ raum: null })])).toMatch(/Geräte Robi in der Station/);
		expect(jetzt([robi()])).not.toContain('Robi');
		const saugt = jetzt([robi({ raum: null, macht: 'saugt', an: true })]);
		expect([saugt.includes('Robi saugt'), saugt.includes('Geräte Robi')]).toEqual([true, false]);
	});
	it('schlägt etwas an, warten die ersten Schritte: Jetzt ist nicht die Zeit für den Grundriss', () => {
		const mit = (an: boolean) => jetzt([g('light.k', 'licht', { raum: 'keller' }), wasser(an)], [{ art: 'grundriss', etage: 'eg' }]);
		expect(mit(false)).toContain('Grundriss zurechtrücken');
		expect(mit(true)).not.toContain('Grundriss zurechtrücken');
		expect(mit(true)).toMatch(/^Jetzt Wasser im Keller\. /);
	});
});

/** Ein Eintrag der Einstellungen, wie ihn `auswahl()` liefert (server/anpassen.ts). */
const eintrag = (id: string, art: Eintrag['art'], name: string, mehr: Partial<Eintrag> = {}) => ({ id, art, name, ha_name: name, raum: 'flur', sichtbar: true, ...mehr }) as Eintrag;
const daten = (mehr: Partial<EinstellungenDaten> = {}) => ({ geraete: [], bereiche: [{ id: 'flur', name: 'Flur', ha_name: 'Flur' }], personen: [], ablaeufe: [], passkeys: [], wartend: [], tueren: [], schalter: [], vorschlag: {}, mitteilungen: { maschinen: [] }, ich: { id: 'p' }, ohne_art: [], ...mehr });

describe('Die Suche in den Einstellungen', () => {
	const SONOS: OhneArt = { name: 'Sonos Flur', worte: 'Sonos Lautsprecher', raum: 'flur' };
	const suchen = (begriff: string, mehr: Partial<EinstellungenDaten> = { ohne_art: [SONOS] }) => {
		suche.begriff = begriff;
		try {
			return zu_lesen(zeichnen('liste', h([], [flur]), { data: daten(mehr) }));
		} finally {
			suche.begriff = '';
		}
	};
	const SATZ = '„Sonos Flur“ gibt es in Home Assistant. Diese Art Gerät zeigt Hus nicht.';
	it('sagt, dass es das Gerät gibt und woran es liegt, sichtbar und vorgelesen', () => {
		for (const s of ['sonos', 'lautsprecher flur']) expect(suchen(s).split(SATZ), s).toHaveLength(3);
		expect(suchen('sonos')).not.toContain('Nichts gefunden');
		expect(suchen('aussperrschutz')).toContain('Türen durchgehen');
		expect(suchen('Kopfhörer')).toContain('Nichts gefunden');
	});
	it('zeigt Hus etwas, das passt, ist es wohl das, und der Satz fehlt', () => {
		expect(suchen('flur', { ohne_art: [SONOS], geraete: [eintrag('light.f', 'licht', 'Decke')] })).not.toContain('Sonos');
	});
});

it('Unter „Türen durchgehen“ stehen die Türen an Geräten und Schränken für sich, solange niemand etwas dazu gesagt hat', () => {
	const seite = (mehr: Partial<Eintrag>) => zu_lesen(zeichnen('tueren', h([], [flur]), { data: { ...daten({ geraete: [eintrag('binary_sensor.k', 'oeffnung', 'Kühlschrank', { am_geraet: true, sichtbar: false, form: 'tuer', innen: false, ...mehr })] }), stand: {} } }));
	expect(seite({})).toMatch(/An Geräten und Schränken 1 Kühlschrank Flur nach draußen innen nicht zeigen Sie zählen nicht mit\./);
	for (const x of [{ sichtbar: true }, { abgelehnt: true as const }]) expect(seite(x), JSON.stringify(x)).not.toContain('An Geräten und Schränken');
});

describe('Das Blatt eines Geräts', () => {
	const blatt = (x: Eintrag) => zu_lesen(zeichnen('blatt', h([]), { geraet: x, daten: daten(), onschliessen() {}, onsichern: async () => true }));
	const TIPP = 'Hängt daran eine Lampe, stell den Schalter in Home Assistant unter „Anzeigen als“ auf Licht.';
	it('sagt am Schalter, wie daraus eine Lampe wird, und was danach mit ihm ist', () => {
		expect(blatt(eintrag('switch.s', 'schalter', 'Stecker', { sichtbar: false }))).toContain(`${TIPP} Dann ist sie auch hier eine. `);
		expect(blatt(eintrag('switch.s', 'schalter', 'Stecker'))).toContain(`${TIPP} Dann ist sie auch hier eine, und den Schalter kannst du ausblenden. `);
		for (const id of ['input_boolean.gaeste', 'fan.decke']) expect(blatt(eintrag(id, 'schalter', 'X')), id).not.toContain('Anzeigen als');
	});
	it('sagt am Rollladen, wenn der Schutz fehlt, und an einer Jalousie, dass sie sich trotzdem dreht', () => {
		const [laden, jalousie] = [{}, { nur_lamellen: true as const }].map((mehr) => blatt(eintrag('cover.r', 'rollladen', 'Rollladen', { tuer: null, ...mehr })));
		expect(laden).toContain('Ohne Türkontakt fährt der Rollladen auch bei offener Tür herunter.');
		expect([jalousie.includes('Lamellen drehen sich auch, wenn die Tür davor offen steht.'), jalousie.includes('fährt der Rollladen nicht herunter')]).toEqual([true, false]);
	});
	it('sagt am Melder, wann er zu sehen ist, und an der Tür des Kühlschranks, warum nicht', () => {
		expect(blatt(eintrag('binary_sensor.w', 'melder', 'Wasser', { melder: 'wasser' }))).toContain('Zu sehen ist er nur, wenn er anschlägt.');
		expect(blatt(eintrag('alarm_control_panel.a', 'melder', 'Alarm', { melder: 'alarm' }))).toContain('nie, ob sie scharf ist');
		expect(blatt(eintrag('binary_sensor.k', 'oeffnung', 'Kühlschrank', { am_geraet: true, sichtbar: false, innen: false }))).toContain('Das klingt nach der Tür an einem Gerät');
	});
});
