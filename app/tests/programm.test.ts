/** Eine Maschine, die sich selbst pflegt: Die Kaffeemaschine entkalkt, und an der Wand steht, bis wann und worauf sie wartet. Dazu, wie sie im Plan steht. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { blaetter, type Grundriss } from '#lib/grundriss';
import { einarbeiten, type Geraet, type Haus } from '#lib/haus';
import { raum_stand, raum_zeile } from '#lib/hausbild';
import { arbeitet, meldungen } from '#lib/jetzt';
import { MASCHINEN, zeichnen } from '#lib/moebel';
import { db } from '#lib/server/db';
import { geraet, zugang } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { aenderung_fuer_die_wand, fuer_die_wand } from '#lib/server/fuer_die_wand';
import { grundriss_fehler } from '#lib/server/grundriss_pruefen';
import { haus, haus_beenden, verbinden } from '#lib/server/haus';
import { ablesen, bauplan, zuhoeren, type HaZustand, type Register } from '#lib/server/ha/modell';
import { SYMBOLE } from '#lib/symbole';
import { vorab } from '#lib/vorab';
import { leiste, tonnen, wartet_auf_jemanden, zeilen } from '#lib/wand';
import { im_browser } from './browser';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, g, h, leeren, r } from './hilfe';

const KAFFEE = 'switch.kaffee';
const ANGABEN = { programm: 'sensor.kaffee_programm', fertig_um: 'sensor.kaffee_fertig_um', wartet: 'sensor.kaffee_wartet' };
const um = (uhr: string) => new Date(`2026-12-15T${uhr}+01:00`);
const s = (uhr: string) => um(uhr).getTime() / 1000;

describe('Im Modell', () => {
	const z = (state: string, seit = 0): HaZustand => ({ state, attributes: {}, seit });
	const register: Register = { bereiche: [{ area_id: 'kueche', name: 'Küche' }], etagen: [], geraete: [], entities: [{ entity_id: KAFFEE, area_id: 'kueche' }] };
	const mit = (l: Record<string, HaZustand>, angaben: object = ANGABEN) => {
		const zustaende = new Map(Object.entries({ [KAFFEE]: z('on', 100), [ANGABEN.programm]: z('unknown'), [ANGABEN.fertig_um]: z('unknown'), [ANGABEN.wartet]: z('unknown'), ...l }));
		const p = bauplan(register, zustaende, { raeume: new Map(), geraete: new Map([[KAFFEE, { id: KAFFEE, sichtbar: true, name: 'Kaffeemaschine', symbol: 'kaffee', raum: null, art: null, rang: null, angaben }]]) });
		return { p, g: ablesen(p.geraete.get(KAFFEE)!, zustaende) };
	};
	it('nennt das Programm, bis wann es läuft und worauf es wartet, je mit seinem Beginn', () => {
		const { p, g } = mit({ [ANGABEN.programm]: z('entkalkt', 300), [ANGABEN.fertig_um]: z('2026-12-15T07:45:00+00:00'), [ANGABEN.wartet]: z('Wassertank füllen', 900) });
		expect(g).toMatchObject({ an: true, seit: 100, programm: { text: 'entkalkt', seit: 300 }, fertig_um: s('08:45:00'), wartet: { text: 'Wassertank füllen', seit: 900 } });
		expect(zuhoeren(p)).toEqual(expect.arrayContaining(Object.values(ANGABEN)));
	});
	it('ohne Programm gilt auch der Rest nicht, und was niemand weiß, fehlt', () => {
		for (const nichts of ['unknown', 'unavailable', '', ' ']) {
			const { g } = mit({ [ANGABEN.programm]: z(nichts), [ANGABEN.fertig_um]: z('2026-12-15T07:45:00+00:00'), [ANGABEN.wartet]: z('Wassertank füllen') });
			expect([nichts, 'programm' in g, 'fertig_um' in g, 'wartet' in g]).toEqual([nichts, false, false, false]);
		}
		const { g } = mit({ [ANGABEN.programm]: z('entkalkt') });
		expect(['fertig_um' in g, 'wartet' in g]).toEqual([false, false]);
		expect(mit({ [KAFFEE]: z('unavailable'), [ANGABEN.programm]: z('entkalkt') }).g).not.toHaveProperty('programm');
	});
	it('stört nicht, was der Schalter sonst weiß', () => {
		const laeuft = { ...ANGABEN, laeuft: 'binary_sensor.kaffee_arbeitet' };
		expect(mit({ 'binary_sensor.kaffee_arbeitet': z('on', 200), [ANGABEN.programm]: z('entkalkt', 300) }, laeuft).g).toMatchObject({ laeuft: true, seit: 200, programm: { text: 'entkalkt' } });
		expect(mit({ 'binary_sensor.kaffee_arbeitet': z('off') }, laeuft).g).toMatchObject({ laeuft: false });
		expect(mit({}).g).not.toHaveProperty('laeuft');
	});
	it('geht nur an Schaltern, und nur zusammen', async () => {
		const laden = (id: string, angaben: object) => einrichtung_laden(JSON.stringify({ geraete: { [id]: { angaben } } }));
		for (const [k, w] of Object.entries(ANGABEN)) await expect(laden('binary_sensor.tuer', { [k]: w }), k).rejects.toThrow('gibt es nur bei Schaltern');
		for (const k of ['fertig_um', 'wartet'] as const) await expect(laden(KAFFEE, { [k]: ANGABEN[k] }), k).rejects.toThrow(`„${k}“ gehört zu einem „programm“`);
		await expect(laden(KAFFEE, { ...ANGABEN, programm: 'entkalkt' })).rejects.toThrow('„programm“ passt so nicht');
	});
});

/** Ein ganzer Lauf, erfunden: zwei Handgriffe, eine halbe Stunde allein, dann will sie Wasser. */
const BEGINN = s('08:10:00');
const kaffee = (werte: Partial<Geraet> = {}): Geraet => g(KAFFEE, 'schalter', { name: 'Kaffeemaschine', lang: 'Kaffeemaschine', symbol: 'kaffee', raum: 'kueche', an: true, seit: BEGINN - 20, programm: { text: 'entkalkt', seit: BEGINN }, ...werte });
const zu = g('tuer', 'oeffnung', { lang: 'Haustür', form: 'tuer', stand: 'zu' });
const tor = (seit: string) => g('cover.t', 'tor', { lang: 'Garagentor', stand: 'offen', seit: s(seit) });
const spuelen = g('Spülmaschine', 'maschine', { name: 'Spülmaschine', symbol: 'spuelmaschine', an: true, fertig_um: s('10:25:00') });
const trocknen = g('Trockner', 'maschine', { name: 'Trockner', symbol: 'trockner', an: true });
const wasser = (seit: string) => ({ wartet: { text: 'Wassertank ausspülen und füllen', seit: s(seit) } });
const steht_da = (uhr: string, l: Geraet[], muell = [] as ReturnType<typeof tonnen>, werte: Partial<Haus> = {}) => {
	const z = zeilen(h(l, [], werte), muell, um(uhr));
	return [z.gross.map((x) => x.text), z.klein];
};

describe('An der Wand', () => {
	it.each<[string, Partial<Geraet>, string[], string[]]>([
		['08:10:40', { wartet: { text: 'Tropfschale leeren', seit: s('08:10:00') } }, ['Alles zu'], ['Kaffeemaschine entkalkt']],
		['08:12:45', { wartet: { text: 'Entkalker einfüllen', seit: s('08:11:20') } }, ['Alles zu'], ['Kaffeemaschine entkalkt']],
		['08:16:00', { fertig_um: s('08:46:40') }, ['Alles zu'], ['Kaffeemaschine entkalkt bis etwa 08:45 Uhr']],
		['08:31:00', { fertig_um: s('08:43:10') }, ['Alles zu'], ['Kaffeemaschine entkalkt bis etwa 08:45 Uhr']],
		['08:40:30', { fertig_um: s('08:43:00') }, ['Alles zu'], ['Kaffeemaschine entkalkt, gleich fertig']],
		['08:44:20', { fertig_um: s('08:43:50'), ...wasser('08:44:05') }, ['Kaffeemaschine wartet'], ['Wassertank ausspülen und füllen']],
		['08:47:10', { fertig_um: s('08:49:30') }, ['Alles zu'], ['Kaffeemaschine entkalkt, gleich fertig']],
		['08:51:00', { fertig_um: s('08:49:30') }, ['Alles zu'], ['Kaffeemaschine entkalkt']]
	])('ein Entkalken von Anfang bis Ende, um %s', (uhr, werte, gross, klein) => {
		expect(steht_da(uhr, [zu, kaffee(werte)])).toEqual([gross, klein]);
	});
	it('die ersten Handgriffe macht, wer es gestartet hat. Bleiben sie zwei Minuten liegen, steht es doch groß da', () => {
		const entkalker = kaffee({ wartet: { text: 'Entkalker einfüllen', seit: s('08:11:20') } });
		expect([wartet_auf_jemanden(entkalker, um('08:13:19')), wartet_auf_jemanden(entkalker, um('08:13:20'))]).toEqual([false, true]);
		expect(wartet_auf_jemanden(kaffee(wasser('08:14:59')), um('08:14:59')), 'eine Sekunde zu früh').toBe(false);
		expect(wartet_auf_jemanden(kaffee(wasser('08:15:00')), um('08:15:00'))).toBe(true);
	});
	it('verdrängt nichts, was offen steht oder hinaus muss, und was läuft, bleibt stehen', () => {
		const wartend = kaffee(wasser('08:44:05'));
		const rest = tonnen([{ tag: '2026-12-16', was: 'Restmüll' }], '2026-12-15', 18);
		expect(steht_da('08:44:25', [zu, spuelen, wartend])).toEqual([['Kaffeemaschine wartet'], ['Wassertank ausspülen und füllen']]);
		expect(steht_da('08:44:25', [zu, tor('07:20:00'), spuelen, wartend])).toEqual([['Garagentor offen', 'Kaffeemaschine wartet'], ['Wassertank ausspülen und füllen']]);
		expect(steht_da('08:44:25', [zu, tor('07:20:00'), wartend])).toEqual([['Garagentor offen', 'Kaffeemaschine wartet'], ['Wassertank ausspülen und füllen']]);
		expect(steht_da('17:40:00', [zu, wartend], rest)).toEqual([['Restmüll rausstellen', 'Kaffeemaschine wartet'], ['Wassertank ausspülen und füllen']]);
		expect(steht_da('17:40:00', [zu, tor('07:20:00'), wartend, trocknen], rest), 'mehr als zwei große passen nicht').toEqual([['Garagentor offen', 'Restmüll rausstellen'], ['Kaffeemaschine wartet: Wassertank ausspülen und füllen']]);
		expect(steht_da('08:44:25', [zu, wartend], [], { geklingelt: s('08:44:17') })).toEqual([['Es hat geklingelt'], ['Kaffeemaschine wartet: Wassertank ausspülen und füllen']]);
	});
	it('die Kaffeemaschine behält ihre Zeile, auch wenn andere Maschinen laufen', () => {
		const entkalkt = kaffee({ fertig_um: s('08:43:20') });
		const l = [entkalkt, spuelen, trocknen];
		expect(steht_da('08:21:00', l)).toEqual([[], ['Kaffeemaschine entkalkt bis etwa 08:45 Uhr']]);
		expect(steht_da('08:42:00', l)).toEqual([[], ['Kaffeemaschine entkalkt, gleich fertig']]);
		expect(leiste(h(l), [], um('08:21:00')).map((f) => f.name).sort()).toEqual(['Spülmaschine', 'Trockner']);
	});
	it('mehrere Pflegeprogramme stehen nach der Endzeit sortiert und bei Platzmangel in einer Zeile', () => {
		const a = kaffee({ fertig_um: s('08:43:20') });
		const b = kaffee({ id: 'switch.zwei', name: 'Zweite', fertig_um: s('09:12:00') });
		expect(steht_da('08:21:00', [b, a])[1]).toEqual(['Kaffeemaschine entkalkt bis etwa 08:45 Uhr', 'Zweite entkalkt bis etwa 09:10 Uhr']);
		expect(steht_da('08:42:00', [tor('07:35:00'), b, a])[1]).toEqual(['seit 07:35', 'Kaffeemaschine gleich fertig, Zweite bis 09:10 Uhr']);
	});
	it('ohne Programm steht nichts da, auch wenn sie an ist', () => {
		expect(steht_da('08:21:00', [zu, kaffee({ programm: undefined })])).toEqual([['Alles zu'], []]);
		expect(steht_da('08:57:00', [zu, kaffee({ ...wasser('08:44:05'), weg: true })])).toEqual([['Alles zu'], []]);
	});
	const etagen = [{ id: 'eg', name: 'EG', art: 'haus' as const, rang: 0 }];
	const lampe = g('switch.lampe', 'schalter', { name: 'Lampe', symbol: 'schalter' });
	it('ein Bildschirm bekommt nur die Maschine, nicht den Schalter, und zeigt dasselbe', () => {
		const wartend = kaffee(wasser('08:44:05'));
		const hinaus = fuer_die_wand(h([zu, spuelen, wartend, lampe], [], { etagen }));
		const { an, art, id, ...rest } = hinaus.geraete['maschine.kaffee'];
		expect([an, art, id, rest.wartet, rest.programm]).toEqual([false, 'maschine', 'maschine.kaffee', wartend.wartet, wartend.programm]);
		expect(Object.keys(hinaus.geraete).filter((x) => x.startsWith('switch.'))).toEqual([]);
		for (const uhr of ['08:21:00', '08:44:25', '08:57:00']) expect(zeilen(hinaus, [], um(uhr)), uhr).toEqual(zeilen(h([zu, spuelen, wartend]), [], um(uhr)));
	});
	it('auch das Ende geht hinaus: Bliebe es hier hängen, entkalkte sie an der Wand für immer', () => {
		const fertig = kaffee({ programm: undefined, laeuft: false });
		const a = aenderung_fuer_die_wand({ geraete: [fertig, lampe] }, h([fertig, lampe], [], { etagen }));
		expect(a?.geraete?.map((x) => [x.id, 'programm' in x])).toEqual([['maschine.kaffee', false]]);
		const weg = einarbeiten(fuer_die_wand(h([zu, kaffee()], [], { etagen })), a!);
		expect(zeilen(weg, [], um('08:57:00'))).toEqual({ gross: [expect.objectContaining({ text: 'Alles zu' })], klein: [] });
	});
	it('die ungefähre Uhrzeit einer Spülmaschine kommt an, und steht sie fest, bleibt nichts davon hängen', () => {
		const etwa: Geraet = { ...spuelen, fertig_um: undefined, fertig_etwa: um('10:40:00').getTime() / 1000 };
		const wand = fuer_die_wand(h([zu, etwa], [], { etagen }));
		const steht = (x: typeof wand) => leiste(x, [], um('08:21:00')).map((f) => f.wert);
		expect(steht(wand)).toEqual(['bis ca. 10:40']);
		const a = aenderung_fuer_die_wand({ geraete: [spuelen] }, h([zu, spuelen], [], { etagen }));
		expect(steht(einarbeiten(wand, a!))).toEqual(['bis 10:25']);
	});
});

describe('Am Haus', () => {
	let ha: Spielhaus;
	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		await leeren();
		ha = await spielhaus({ zeit: 'weg' });
		ha.zaehler_anhalten();
		ha.dazu(KAFFEE, 'on', { friendly_name: 'Kaffeemaschine' }, 'kueche');
		for (const id of Object.values(ANGABEN)) ha.dazu(id, 'unknown');
		await db.insert(zugang).values({ dienst: 'home_assistant', url: ha.url, schluessel: TOKEN });
		await db.insert(geraet).values({ id: KAFFEE, sichtbar: true, name: 'Kaffeemaschine', symbol: 'kaffee', angaben: ANGABEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
	});
	afterAll(async () => {
		haus_beenden();
		await ha.schliessen();
		vi.restoreAllMocks();
	});
	const da = () => haus().geraete[KAFFEE];
	it('kommt und geht das Programm von selbst, auch wenn sich am Schalter nichts tut', async () => {
		expect(da()).not.toHaveProperty('programm');
		ha.setzen(ANGABEN.programm, 'entkalkt');
		ha.setzen(ANGABEN.fertig_um, '2026-12-15T07:45:00+00:00');
		await bis(() => !!da().fertig_um);
		expect(da()).toMatchObject({ programm: { text: 'entkalkt' }, fertig_um: s('08:45:00') });
		ha.setzen(ANGABEN.wartet, 'Wassertank füllen');
		await bis(() => da().wartet?.text === 'Wassertank füllen');
		ha.setzen(ANGABEN.wartet, 'unknown');
		await bis(() => !da().wartet);
		ha.setzen(ANGABEN.programm, 'unknown');
		await bis(() => !da().programm);
		expect(da()).not.toHaveProperty('fertig_um');
		expect(ha.aufrufe, 'geschaltet hat dabei niemand etwas').toEqual([]);
	});
});

describe('In der App', () => {
	const JETZT = um('08:21:00');
	const mit = (werte: Partial<Geraet>) => kaffee({ programm: undefined, laeuft: false, leise: true, ...werte });
	it('neben ihrem Schalter steht, was sie tut', () => {
		const text = (w: Partial<Geraet>) => arbeitet(mit(w), JETZT);
		expect([text({}), text({ an: false }), text({ laeuft: true, seit: s('08:19:00') })]).toEqual(['bereit', 'aus', 'läuft seit 08:19']);
		const entkalkt = { laeuft: true, programm: { text: 'entkalkt', seit: BEGINN } };
		expect([text(entkalkt), text({ ...entkalkt, wartet: { text: 'Wassertank füllen', seit: BEGINN } })]).toEqual(['entkalkt seit 08:10', 'wartet: Wassertank füllen']);
	});
	it('ein Getränk dauert keine zwei Minuten: Auf „Jetzt“, im Schild und in der Liste der Räume steht es nicht', () => {
		const x = h([mit({ laeuft: true })], [r('kueche')]);
		expect(meldungen(x, JETZT, 8)).toEqual([]);
		expect([raum_stand(x, x.raeume[0]).laufend, raum_zeile(x, x.raeume[0])]).toEqual([[], []]);
	});
	it('ausgeschaltet entkalkt sie gleich nicht mehr', () => {
		const an = mit({ laeuft: true, programm: { text: 'entkalkt', seit: BEGINN } });
		expect(arbeitet({ ...an, ...vorab(h([an]), { id: KAFFEE, was: 'aus' })[KAFFEE].werte }, JETZT)).toBe('aus');
	});
});

describe('Im Plan', () => {
	const browser = im_browser();
	let zeichnen_: (geraete: Geraet[]) => string;
	const plan: Grundriss = { etagen: { eg: { raeume: { kueche: { feld: [[0, 0, 4, 3]] } }, tueren: [], fenster: [], moebel: [['zeile', 3.4, 0, 0.6, 2.8, 'o'], ['kaffeemaschine', 3.54, 2.2, 0.32, 0.42, 'so']] } } };
	beforeAll(async () => {
		const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
		const { default: Blatt } = await browser.laden<{ default: Parameters<typeof render>[0] }>('/src/lib/components/Blatt.svelte');
		zeichnen_ = (geraete) => {
			const x = h(geraete, [r('kueche')], { etagen: [{ id: 'eg', name: 'Unten', art: 'haus', rang: 0 }], grundriss: plan });
			return render(Blatt, { props: { blatt: blaetter(x)[0], haus: x, nur_bild: true } } as never).body.replace(/<!--.*?-->/g, '');
		};
	});
	const stueck = (html: string) => /<g class="(stueck[^"]*kaffeemaschine[^"]*)"[^>]*transform="([^"]*)"/.exec(html)!;
	it('ist sie gültig, passt in ihr Maß, und die Tasse steht vorn', () => {
		expect([grundriss_fehler(plan), MASCHINEN.kaffeemaschine, Object.keys(SYMBOLE).includes('kaffee')]).toEqual([null, 'kaffee', true]);
		const [koerper, , tasse] = zeichnen('kaffeemaschine', 0.32, 0.42);
		expect([koerper.wie, tasse.wie]).toEqual([undefined, 'hell']);
		const [, x, y, rx] = /^M([\d.]+) ([\d.]+)a([\d.]+)/.exec(tasse.d)!.map(Number);
		expect([x > 0, x + 2 * rx < 0.32, y - rx > 0.42 / 2, y + rx < 0.42]).toEqual([true, true, true, true]);
	});
	it('steht sie schräg in der Ecke, mit dem Rücken dorthin und ganz auf der Zeile', () => {
		const [, , transform] = stueck(zeichnen_([kaffee()]));
		const [cx, cy, grad, dx, dy] = transform.match(/-?[\d.]+/g)!.map(Number);
		expect([cx, cy, grad, dx, dy]).toEqual([3.7, 2.41, 135, -0.16, -0.21]);
		const w = (grad * Math.PI) / 180;
		const wohin = (x: number, y: number) => [cx + (x + dx) * Math.cos(w) - (y + dy) * Math.sin(w), cy + (x + dx) * Math.sin(w) + (y + dy) * Math.cos(w)];
		for (const [x, y] of [[0, 0], [0.32, 0], [0, 0.42], [0.32, 0.42]]) {
			const [px, py] = wohin(x, y);
			expect([px > 3.4, px < 4, py < 2.8], `${x} ${y}`).toEqual([true, true, true]);
		}
		const [hinten, vorn] = [wohin(0.16, 0), wohin(0.16, 0.42)];
		expect([hinten[0] > vorn[0], hinten[1] > vorn[1]]).toEqual([true, true]);
	});
	it('fällt sie auf, solange sie arbeitet, und nicht schon, wenn sie nur an ist', () => {
		const auffaellig = (g: Geraet) => / laeuft\b/.test(stueck(zeichnen_([g]))[1]);
		expect(auffaellig(kaffee({ programm: undefined, laeuft: true }))).toBe(true);
		for (const w of [{ laeuft: false }, { laeuft: undefined }, { laeuft: true, weg: true }]) expect(auffaellig(kaffee({ programm: undefined, ...w })), JSON.stringify(w)).toBe(false);
		// An der Wand ist sie eine Maschine, und manche ist von sich aus eine.
		expect([true, false].map((an) => auffaellig(kaffee({ art: 'maschine', an })))).toEqual([true, false]);
	});
	it('nur Möbel dürfen schräg stehen, eine Tür nicht', () => {
		const eg = (dazu: object) => ({ etagen: { eg: { raeume: { a: { feld: [[0, 0, 4, 3]] } }, ...dazu } } });
		for (const ecke of ['no', 'so', 'sw', 'nw']) expect(grundriss_fehler(eg({ moebel: [['sessel', 1, 1, 0.8, 0.8, ecke]] })), ecke).toBeNull();
		for (const falsch of ['on', 'nso', 'toString', 45]) expect(grundriss_fehler(eg({ moebel: [['sessel', 1, 1, 0.8, 0.8, falsch]] })), String(falsch)).toContain('„moebel“, Nummer 1');
		expect(grundriss_fehler(eg({ tueren: [{ feld: [0, 3, 1, 0.2], auf: 'so' }] }))).toContain('„tueren“, Nummer 1');
	});
});
