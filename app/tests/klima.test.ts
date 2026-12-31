/** Klimaanlagen: was sie gerade tun, zwei Grenzen statt eines Ziels, und Fahrenheit. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { nach_art, type Eintrag } from '#lib/einstellungen';
import { heizkoerper_an } from '#lib/handgriffe';
import { raum_zeile } from '#lib/hausbild';
import type { Geraet } from '#lib/haus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { zugang } from '#lib/server/db/schema';
import { deuten, type HaZustand } from '#lib/server/ha/modell';
import { haus, haus_beenden, neu_einlesen, verbinden } from '#lib/server/haus';
import { planen } from '#lib/server/plan';
import { vorab } from '#lib/vorab';
import { im_browser } from './browser';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, g, h, leeren, person, r, rufen } from './hilfe';

const HEIZT = { hvac_modes: ['heat', 'off'], temperature: 21, current_temperature: 20.5, min_temp: 5, max_temp: 30 };
const KANN_ALLES = { hvac_modes: ['off', 'heat', 'cool', 'heat_cool', 'dry', 'fan_only'], temperature: 23, current_temperature: 27, min_temp: 16, max_temp: 30, target_temp_step: 1 };
const lesen = (state: string, attributes: Record<string, unknown>, mehr: object = {}) => deuten({ id: 'climate.a', art: 'klima', name: 'A', lang: 'A', raum: 'bad', symbol: 'heizung', rang: 1, ...mehr }, { state, attributes, seit: 1 } satisfies HaZustand);

describe('Was sie tut', () => {
	it.each([['heating', 'heizt gerade'], ['preheating', 'heizt gerade'], ['cooling', 'kühlt gerade'], ['drying', 'entfeuchtet gerade'], ['fan', 'lüftet gerade'], ['defrosting', 'taut gerade ab']])('%s: %s', (hvac_action, text) => {
		expect(lesen('heat_cool', { ...KANN_ALLES, hvac_action }).text).toBe(text);
	});
	it('tut sie nichts oder sagt es nicht, steht da, worauf sie steht: Ob 23° warm oder kalt gemeint sind, sähe man sonst nicht', () => {
		for (const [state, text] of [['cool', 'auf Kühlen'], ['heat', 'auf Heizen'], ['dry', 'auf Entfeuchten'], ['fan_only', 'auf Lüften'], ['heat_cool', 'auf Automatik'], ['off', undefined]] as const) for (const hvac_action of [undefined, 'idle']) expect(lesen(state, { ...KANN_ALLES, hvac_action }).text, state).toBe(text);
	});
	it('ein Heizkörper bleibt still, solange er nicht heizt', () => {
		expect([lesen('heat', { ...HEIZT, hvac_action: 'idle' }), lesen('heat', HEIZT)].map((x) => [x.text, x.kann_kuehlen, x.symbol])).toEqual(Array(2).fill([undefined, undefined, 'heizung']));
		expect(lesen('heat', { ...HEIZT, hvac_action: 'heating' }).text).toBe('heizt gerade');
	});
	it('kühlen kann, wer diese Betriebsart hat', () => {
		expect([['cool', 'off'], ['heat_cool', 'off'], ['auto', 'heat', 'off'], ['heat', 'off'], undefined].map((hvac_modes) => lesen('off', { hvac_modes }).kann_kuehlen)).toEqual([true, true, undefined, undefined, undefined]);
	});
	it('in den Einstellungen steht darüber „Klima“, sobald eine kühlen kann', () => {
		const e = (id: string, kuehlt?: true) => ({ id, art: 'klima', name: id, ...(kuehlt ? { kuehlt } : {}) }) as Eintrag;
		expect([nach_art([e('a')]), nach_art([e('a'), e('b', true)])].map((l) => l.map((x) => x.name))).toEqual([['Heizung'], ['Klima']]);
	});
});

describe('Zwei Grenzen', () => {
	const ZWISCHEN = { ...KANN_ALLES, temperature: null, target_temp_low: 20, target_temp_high: 24 };
	const da = (mehr: Partial<Geraet> = {}) => ({ ...lesen('heat_cool', ZWISCHEN), ...mehr });
	const plan = (werte: Record<string, number | true> | undefined, x = da()) => planen(h([x]), 'alles', { id: x.id, was: 'spanne', werte });
	it('gibt es kein eines Ziel, gelten sie. Gibt es eins, stehen sie nur daneben', () => {
		expect([da().soll, da().spanne]).toEqual([null, [20, 24]]);
		expect(lesen('heat', { ...ZWISCHEN, temperature: 21 }).spanne).toBeUndefined();
		expect(lesen('heat_cool', { ...ZWISCHEN, target_temp_low: null }).spanne).toBeUndefined();
	});
	it('gehen zusammen hinaus, in ihren Schritten und nie weiter, als sie kann', () => {
		expect(plan({ von: 21.4, bis: 25 }).rufe).toEqual([{ domain: 'climate', service: 'set_temperature', daten: { target_temp_low: 21, target_temp_high: 25 }, ziel: ['climate.a'] }]);
		expect(plan({ von: 1, bis: 99 }).rufe[0].daten).toEqual({ target_temp_low: 16, target_temp_high: 30 });
	});
	it('verdreht, halb oder bei einer mit einem Ziel geht es nicht', () => {
		for (const werte of [{ von: 25, bis: 20 }, { von: 20 }, { von: 20, bis: true as const }, { von: NaN, bis: 24 }, undefined]) expect(() => plan(werte as never), JSON.stringify(werte)).toThrow();
		expect(() => plan({ von: 20, bis: 24 }, lesen('cool', KANN_ALLES))).toThrow();
	});
	it('steht sofort da und ist angekommen, wenn beide gelten', () => {
		const v = vorab(h([da()]), { id: 'climate.a', was: 'spanne', werte: { von: 21, bis: 24 } })['climate.a'];
		expect(v.werte).toEqual({ spanne: [21, 24] });
		expect([da(), da({ spanne: [21, 24] }), da({ spanne: undefined, soll: 21 })].map(v.fertig)).toEqual([false, true, false]);
	});
	it('in der Liste der Räume steht beides', () => {
		const zeile = (x: Geraet) => raum_zeile(h([x], [r('bad')]), r('bad')).map((t) => t.text);
		expect([zeile(da()), zeile(da({ spanne: [20.5, 24] })), zeile(lesen('cool', KANN_ALLES)), zeile(da({ an: false }))]).toEqual([['Ziel 20 bis 24°'], ['Ziel 20,5 bis 24°'], ['Ziel 23°'], []]);
	});
});

describe('Fahrenheit', () => {
	const at = { hvac_modes: ['heat', 'off'], temperature: 70, current_temperature: 71 };
	it('ohne eigene Angabe ein ganzer Schritt und Grenzen, die dazu passen', () => {
		expect(lesen('heat', at, { fahrenheit: true })).toMatchObject({ schritt: 1, min: 45, max: 95, fahrenheit: true });
		expect(lesen('heat', { ...at, target_temp_step: 0.5, min_temp: 50 }, { fahrenheit: true })).toMatchObject({ schritt: 0.5, min: 50 });
		expect(lesen('heat', at)).toMatchObject({ schritt: 0.5, min: 5, max: 30 });
	});
});

describe('Die Zeilen im Raum', () => {
	const browser = im_browser();
	let zeile: (x: Geraet, fest?: boolean) => { text: string; gesperrt: string[] };
	beforeAll(async () => {
		const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
		const { default: Thermostat } = await browser.laden<{ default: never }>('/src/lib/components/Thermostat.svelte');
		zeile = (x, fest = false) => {
			const { body } = render(Thermostat, { props: { g: x, live: {}, fest } } as never);
			return { text: body.replace(/<!--.*?-->/g, '').replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), gesperrt: [...body.matchAll(/aria-label="(Kälter|Wärmer)" aria-disabled="(true|false)"/g)].map((m) => `${m[1]} ${m[2]}`) };
		};
	});
	const ZWISCHEN = { ...KANN_ALLES, temperature: null, target_temp_low: 20, target_temp_high: 24, hvac_action: 'cooling' };
	it('ein Ziel steht neben dem Namen, zwei Grenzen stehen darunter, jede mit ihren Knöpfen', () => {
		expect(zeile(lesen('cool', { ...KANN_ALLES, hvac_action: 'cooling' })).text).toBe('A 27,0°, kühlt gerade 23°');
		expect(zeile(lesen('heat_cool', ZWISCHEN))).toEqual({ text: 'A 27,0°, kühlt gerade Nicht kälter als 20° Nicht wärmer als 24°', gesperrt: ['Kälter false', 'Wärmer false', 'Kälter false', 'Wärmer false'] });
	});
	it('die untere kommt nicht über die obere', () => {
		expect(zeile(lesen('heat_cool', { ...ZWISCHEN, target_temp_low: 24 })).gesperrt).toEqual(['Kälter false', 'Wärmer true', 'Kälter true', 'Wärmer false']);
		expect(zeile(lesen('heat_cool', { ...ZWISCHEN, target_temp_low: 16, target_temp_high: 30 })).gesperrt).toEqual(['Kälter true', 'Wärmer false', 'Kälter false', 'Wärmer true']);
	});
	it('wer nicht stellen darf, sieht nur die Zahlen', () => expect(zeile(lesen('heat_cool', ZWISCHEN), true)).toEqual({ text: 'A 27,0°, kühlt gerade Nicht kälter als 20° Nicht wärmer als 24°', gesperrt: [] }));
	const [AUS, AN] = [128, 256];
	const kann = (features: number, at: object = KANN_ALLES) => ({ ...at, supported_features: features });
	it('eine Klimaanlage lässt sich ein- und ausschalten. Ist sie aus, steht das statt des Ziels da: Ein neues Ziel schaltete sie nicht ein', () => {
		const ein_aus = kann(1 + AUS + AN);
		expect([zeile(lesen('cool', ein_aus)).text, zeile(lesen('off', ein_aus))]).toEqual(['A 27,0°, auf Kühlen Ausschalten Ziel 23°', { text: 'A 27,0°, aus Einschalten', gesperrt: [] }]);
		expect(zeile(lesen('heat_cool', kann(2 + AUS + AN, ZWISCHEN))).text).toBe('A 27,0°, kühlt gerade Ausschalten Nicht kälter als 20° Nicht wärmer als 24°');
		// Beim Lüften nennt sie kein Ziel, ausschalten lässt sie sich trotzdem.
		expect(zeile(lesen('fan_only', kann(AUS + AN, { ...KANN_ALLES, temperature: null }))).text).toBe('A 27,0°, auf Lüften Ausschalten');
	});
	it('kann sie davon nur eins oder nichts, steht nur da, was geht', () => {
		expect([zeile(lesen('cool', kann(1 + AN))).text, zeile(lesen('off', kann(1 + AUS))).text, zeile(lesen('off', kann(1))).text]).toEqual(['A 27,0°, auf Kühlen 23°', 'A 27,0°, aus 23°', 'A 27,0°, aus 23°']);
	});
	it('wer nicht stellen darf oder wo sie sich nicht meldet, sieht keinen Knopf', () => {
		expect([zeile(lesen('cool', kann(1 + AUS + AN)), true).text, zeile(lesen('off', kann(1 + AUS + AN)), true).text, zeile({ ...lesen('off', kann(1 + AUS + AN)), weg: true }).text]).toEqual(['A 27,0°, auf Kühlen 23°', 'A 27,0°, aus 23°', 'A meldet sich nicht']);
	});
	it('ein Heizkörper behält Ziel und Knöpfe in einer Zeile. Ausschalten steht über allen im Raum', () => {
		expect([zeile(lesen('heat', kann(1 + AUS + AN, HEIZT))).text, zeile(lesen('off', kann(1 + AUS + AN, HEIZT))).text]).toEqual(['A 20,5° 21°', 'A 20,5°, aus Einschalten']);
	});
	it('und meint die, die an sind und es können', () => {
		const da = (id: string, werte: Partial<Geraet> = {}) => g(id, 'klima', { an: true, soll: 21, ...werte });
		expect(heizkoerper_an([da('a'), da('b', { an: false }), da('c', { ohne_aus: true }), da('d', { kann_kuehlen: true }), da('e', { weg: true }), da('f', { soll: null }), da('g')]).map((x) => x.id)).toEqual(['a', 'g']);
	});
	it('ein Heizkörper sieht aus wie immer, in Fahrenheit ohne Nachkomma', () => {
		expect([zeile(lesen('heat', { ...HEIZT, hvac_action: 'heating' })).text, zeile(lesen('heat', HEIZT)).text, zeile(lesen('off', HEIZT)).text]).toEqual(['A 20,5°, heizt gerade 21°', 'A 20,5° 21°', 'A 20,5°, aus 21°']);
		expect(zeile(lesen('heat', { ...HEIZT, temperature: 70, current_temperature: 71 }, { fahrenheit: true })).text).toBe('A 71° 70°');
	});
});

describe('Am Haus', () => {
	let s: Spielhaus;
	let cookies: Record<string, string>;
	const da = () => haus().geraete['climate.anlage'];
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		konfig_setzen(konfig_bilden({}));
		await leeren();
		s = await spielhaus();
		s.dazu('climate.anlage', 'heat_cool', { friendly_name: 'Anlage', ...KANN_ALLES, temperature: null, target_temp_low: 20, target_temp_high: 24, hvac_action: 'cooling' }, 'bad');
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		cookies = { hus_sitzung: (await sitzung_anlegen((await person('Anna')).id)).id };
	});
	afterAll(async () => {
		konfig_setzen(undefined);
		haus_beenden();
		await s.schliessen();
		vi.restoreAllMocks();
	});
	it('stellt beide Grenzen und zeigt, was dann gilt', async () => {
		expect(da()).toMatchObject({ text: 'kühlt gerade', spanne: [20, 24], kann_kuehlen: true, symbol: 'wind' });
		expect(haus().geraete['climate.bad'].symbol).toBe('heizung');
		expect((await rufen('POST', '/schalten', { cookies, body: { id: 'climate.anlage', was: 'spanne', werte: { von: 21, bis: 25 } } })).status).toBe(200);
		expect(s.aufrufe.at(-1)).toMatchObject({ domain: 'climate', service: 'set_temperature', daten: { target_temp_low: 21, target_temp_high: 25 } });
		await bis(() => da().spanne?.[0] === 21 && da().spanne?.[1] === 25);
		expect(da().text).toBe('kühlt gerade');
	});
	it('ob es Fahrenheit sind, sagt Home Assistant', async () => {
		expect(da().fahrenheit).toBeUndefined();
		s.stoerung.fahrenheit = true;
		await neu_einlesen();
		expect(da().fahrenheit).toBe(true);
	});
	it('unter „Technik“ heißt der Schalter dann auch so', async () => {
		const darf = async () => ((await rufen('GET', '/einstellungen/technik', { cookies })).daten.verbindung.darf as { id: string; name: string }[]).find((x) => x.id === 'heizung')!.name;
		expect(await darf()).toBe('Klima verstellen');
		s.entfernen('climate.anlage');
		await neu_einlesen();
		expect(await darf()).toBe('Heizung verstellen');
	});
});
