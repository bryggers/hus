/**
 * „Rückgängig“ nach „Alle aus“, auf dem Server: Zurück kommt genau, was an war, und nur Lampen, an
 * denen seitdem niemand war. Was der Browser daraus macht: live.test.ts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { geraet_anpassen } from '#lib/server/anpassen';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { geraet, zugang } from '#lib/server/db/schema';
import { haus, haus_beenden, neu_bauen, neu_einlesen, verbinden } from '#lib/server/haus';
import { serverzeit } from '#lib/server/live';
import { Merkzettel, type Lampe, type Mittel } from '#lib/server/rueckgaengig';
import { AUFTRAG_KOPF, GILT_MS, zettel_schreiben } from '#lib/reihenfolge';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';

/* ------------------------------------------------------------------ */
/* Der Merkzettel für sich, mit der Uhr in der Hand                     */
/* ------------------------------------------------------------------ */

describe('Was als angefasst gilt', () => {
	const mittel = (id: string, brightness: number | null, mehr: Partial<Mittel> = {}): Mittel => ({ id, an: brightness !== 0, weg: false, ...(brightness ? { brightness } : {}), ...mehr });
	const lampe = (id: string, brightness: number | null, einzeln: Mittel[] = [mittel(id, brightness)]): Lampe => ({ ...mittel(id, brightness), hell: brightness && Math.round(brightness / 2.55), einzeln });
	/** Anna macht zur Sekunde null `lampen` aus. `melden`: Home Assistant sagt etwas, `kommt`: was „Rückgängig“ dann bringt. */
	function anna(...lampen: Lampe[]) {
		const z = new Merkzettel();
		const jetzt = new Map(lampen.flatMap((l) => l.einzeln).map((m) => [m.id, m]));
		const stand = (id: string): Lampe => ({ ...(jetzt.get(id) ?? lampen.find((l) => l.id === id)!), hell: null, einzeln: lampen.find((l) => l.id === id)?.einzeln ?? [] });
		const { nr } = z.merken('anna', 'haus', lampen, 0).angebot()!;
		return {
			z,
			nr,
			melden: (s: number, ...l: Mittel[]) => l.forEach((m) => (jetzt.set(m.id, m), z.gehoert(m, s * 1000))),
			kommt: (s: number, n = nr) => z.einloesen('anna', 'haus', n, s * 1000, stand).map((l) => l.id)
		};
	}

	it('aus und sonst nichts: Sie kommt zurück', () => {
		const a = anna(lampe('light.a', 90), lampe('light.b', null));
		a.melden(0.3, mittel('light.a', 0), mittel('light.b', 0));
		expect(a.kommt(5)).toEqual(['light.a', 'light.b']);
	});
	it('wieder an, auch wenn sie danach wieder aus ist, gilt', () => {
		const a = anna(lampe('light.a', 90), lampe('light.b', 90), lampe('light.c', null));
		a.melden(0.3, mittel('light.a', 0), mittel('light.b', 0), mittel('light.c', 0));
		a.melden(2, mittel('light.a', 90), mittel('light.c', null));
		a.melden(4, mittel('light.a', 0));
		expect(a.kommt(5)).toEqual(['light.b']);
	});
	/** Eine Gruppe aus A und B, beide an, und was inzwischen in ihr steckt. */
	const gruppe = (inzwischen: { mitglieder: string[]; einzeln: Mittel[] }) => {
		const z = new Merkzettel();
		const [ma, mb] = [mittel('light.a', 90), mittel('light.b', 90)];
		const { nr } = z.merken('anna', 'haus', [{ ...lampe('light.gruppe', 90, [ma, mb]), mitglieder: ['light.a', 'light.b'] }], 0).angebot()!;
		const aus = new Map([ma, mb, ...inzwischen.einzeln].map((m) => [m.id, { ...m, an: false }]));
		const stand = (id: string): Lampe => (id === 'light.gruppe' ? { ...lampe(id, 0, inzwischen.einzeln.map((m) => aus.get(m.id)!)), mitglieder: inzwischen.mitglieder } : { ...aus.get(id)!, hell: null, einzeln: [aus.get(id)!], mitglieder: [id] });
		return z.einloesen('anna', 'haus', nr, 5000, stand).flatMap((l) => l.wieder.flatMap((w) => w.ziel));
	};
	it('ist inzwischen eine Lampe in der Gruppe, von der Hus noch nichts weiß, geht es an die einzelnen', () => {
		const [ma, mb] = [mittel('light.a', 90), mittel('light.b', 90)];
		expect(gruppe({ mitglieder: ['light.a', 'light.b'], einzeln: [ma, mb] })).toEqual(['light.gruppe']);
		expect(gruppe({ mitglieder: ['light.a', 'light.b', 'light.neu'], einzeln: [ma, mb] })).toEqual(['light.a', 'light.b']);
	});
	it('was aus der Gruppe genommen wurde, bleibt aus', () => {
		expect(gruppe({ mitglieder: ['light.a'], einzeln: [mittel('light.a', 90)] })).toEqual(['light.gruppe']);
		expect(gruppe({ mitglieder: ['light.c'], einzeln: [mittel('light.c', 90)] })).toEqual([]);
	});
	it('ein zweiter Tipp, der noch unterwegs ist, bietet nichts an; gelingt er, zählt er mit', () => {
		const z = new Merkzettel();
		const aus = (id: string): Lampe => ({ ...lampe(id, 0), an: false });
		const erster = z.merken('anna', 'haus', [lampe('light.a', 90)], 0);
		const zweiter = z.merken('anna', 'haus', [lampe('light.b', 90)], 500);
		expect(Object.keys(erster.angebot()!.lampen)).toEqual(['light.a']);
		expect(Object.keys(zweiter.angebot()!.lampen)).toEqual(['light.a', 'light.b']);
		const y = new Merkzettel();
		const { nr } = y.merken('anna', 'haus', [lampe('light.a', 90)], 0).angebot()!;
		y.merken('anna', 'haus', [lampe('light.b', 90)], 500);
		expect(y.einloesen('anna', 'haus', nr, 900, aus).map((l) => l.id)).toEqual(['light.a']);
	});
	it('meldet sie noch gar nichts, war niemand dran', () => {
		expect(anna(lampe('light.a', 90)).kommt(0.2)).toEqual(['light.a']);
	});
	it('beim Ausgehen darf sie dunkler werden, aber nicht heller und nicht später', () => {
		const dunkler = () => {
			const a = anna(lampe('light.a', 200));
			a.melden(1, mittel('light.a', 60));
			return a;
		};
		expect(dunkler().kommt(1.5)).toEqual(['light.a']);
		// Nach drei Sekunden blendet nichts mehr aus. Da hat jemand gedimmt.
		expect(dunkler().kommt(4)).toEqual([]);
		const heller = anna(lampe('light.a', 100));
		heller.melden(0.5, mittel('light.a', 200));
		expect(heller.kommt(1)).toEqual([]);
	});
	it('wird sie erst dunkler und dann wieder heller, war es jemand, auch wenn sie noch nicht so hell ist wie vorher', () => {
		const nach = (...stufen: (number | null)[]) => {
			const a = anna(lampe('light.a', 200));
			stufen.forEach((b, i) => a.melden((i + 1) / 10, mittel('light.a', b)));
			return a.kommt(1);
		};
		expect(nach(100, 150)).toEqual([]);
		// Auch in kleinen Schritten, und ganz unten.
		expect(nach(100, 102, 104, 106)).toEqual([]);
		expect(nach(100, 0, 2)).toEqual([]);
		// Eine Stufe daneben ist keine Änderung, und „an“ ohne Helligkeit sagt nichts.
		expect(nach(100, 102, 60, 0)).toEqual(['light.a']);
		expect(nach(100, null, 40)).toEqual(['light.a']);
	});
	it('wer sich nicht meldet, bleibt weg. Ist er wieder da und aus, war es niemand', () => {
		const a = anna(lampe('light.a', 90), lampe('light.b', 90));
		a.melden(0.3, mittel('light.a', 0), mittel('light.b', 0));
		a.melden(1, mittel('light.a', 0, { weg: true }), mittel('light.b', 0, { weg: true }));
		a.melden(3, mittel('light.b', 0));
		expect(a.kommt(5)).toEqual(['light.b']);
	});
	it('in einer Gruppe zählt jedes Leuchtmittel: Macht jemand eins davon an, bleibt die ganze, wie sie ist', () => {
		const gruppe = lampe('light.g', 90, [mittel('light.g1', 90), mittel('light.g2', 0)]);
		const a = anna(gruppe);
		a.melden(0.3, mittel('light.g1', 0));
		a.melden(2, mittel('light.g2', 40));
		expect(a.kommt(5)).toEqual([]);
	});
	it('fällt in einer Gruppe eine aus, kommt der Rest zurück. War nur die an, nichts', () => {
		const gruppe = lampe('light.g', 90, [mittel('light.g1', 90), mittel('light.g2', 90), mittel('light.g3', 0)]);
		const nach = (...stumm: string[]) => {
			const z = new Merkzettel();
			const { nr } = z.merken('anna', 'haus', [gruppe], 0).angebot()!;
			const jetzt = (m: Mittel) => ({ ...m, an: false, weg: stumm.includes(m.id) });
			return z.einloesen('anna', 'haus', nr, 5000, (id) => ({ ...jetzt(gruppe.einzeln.find((m) => m.id === id) ?? gruppe), hell: null, einzeln: id === 'light.g' ? gruppe.einzeln.map(jetzt) : [] }));
		};
		expect(nach('light.g1')).toEqual([{ id: 'light.g', wieder: [{ ziel: ['light.g2'], brightness: 90 }] }]);
		expect(nach('light.g1', 'light.g2')).toEqual([]);
	});
	it('es gilt zwanzig Sekunden und einmal', () => {
		const a = anna(lampe('light.a', 90));
		a.melden(0.3, mittel('light.a', 0));
		expect(a.kommt(19)).toEqual(['light.a']);
		expect(a.kommt(19)).toEqual([]);
		expect(anna(lampe('light.a', 90)).kommt(21)).toEqual([]);
	});
	it('zwei Tipps hintereinander sind einer, zwei Sekunden später ist es ein neuer', () => {
		const a = anna(lampe('light.a', 90), lampe('light.b', 90));
		a.melden(0.3, mittel('light.a', 0));
		expect(a.z.merken('anna', 'haus', [lampe('light.b', 90)], 500).angebot()).toEqual({ nr: a.nr, lampen: { 'light.a': 35, 'light.b': 35 } });
		expect(a.z.merken('anna', 'haus', [], 900).angebot()?.nr).toBe(a.nr);
		const neu = a.z.merken('anna', 'haus', [lampe('light.b', 90)], 3000).angebot()!;
		expect(neu).toEqual({ nr: expect.any(Number), lampen: { 'light.b': 35 } });
		expect(neu.nr).not.toBe(a.nr);
	});
	it('aus, zurück und gleich wieder aus: Es zählt, was beim letzten Mal an war', () => {
		const a = anna(lampe('light.a', 90), lampe('light.b', 90));
		a.melden(0.2, mittel('light.a', 0), mittel('light.b', 0));
		a.kommt(0.6);
		a.melden(0.8, mittel('light.a', 90), mittel('light.b', 90));
		a.melden(0.9, mittel('light.b', 0));
		expect(a.z.merken('anna', 'haus', [lampe('light.a', 90)], 1200).angebot()!.lampen).toEqual({ 'light.a': 35 });
		// War beim zweiten Mal nichts an, gibt es auch nichts zurückzuholen.
		expect(new Merkzettel().merken('anna', 'haus', [], 0).angebot()).toBeUndefined();
	});
	it('lehnt Home Assistant einen von zwei Tipps ab, zählt nur der andere, egal welche Antwort zuerst kommt', () => {
		const [l1, l2, l3] = ['light.a', 'light.b', 'light.c'].map((id) => lampe(id, 90));
		for (const spaet of [false, true]) {
			const z = new Merkzettel();
			const erster = z.merken('anna', 'haus', [l1, l2], 0);
			if (!spaet) erster.streichen();
			// Bis zum zweiten Tipp hat jemand die erste von Hand ausgemacht.
			const zweiter = z.merken('anna', 'haus', [l2, l3], 800);
			if (spaet) erster.streichen();
			expect(Object.keys(zweiter.angebot()!.lampen)).toEqual(['light.b', 'light.c']);
			zweiter.streichen();
			expect(zweiter.angebot()).toBeUndefined();
		}
		// Umgekehrt bleibt, was der erste ausgemacht hat.
		const z = new Merkzettel();
		const erster = z.merken('anna', 'haus', [l1, l2], 0);
		z.merken('anna', 'haus', [l2, l3], 800).streichen();
		expect(Object.keys(erster.angebot()!.lampen)).toEqual(['light.a', 'light.b']);
	});
	it('riss die Leitung ab, bevor die Antwort da war, wird nichts angeboten', () => {
		const z = new Merkzettel();
		const tipp = z.merken('anna', 'haus', [lampe('light.a', 90)], 0);
		z.vergessen();
		expect(tipp.angebot()).toBeUndefined();
	});
	it('ein anderer Raum und eine andere Person haben ihren eigenen Zettel', () => {
		const a = anna(lampe('light.a', 90));
		const ben = a.z.merken('ben', 'haus', [lampe('light.a', 90)], 100).angebot()!;
		const flur = a.z.merken('anna', 'raum:flur', [lampe('light.a', 90)], 200).angebot()!;
		expect(new Set([a.nr, ben.nr, flur.nr]).size).toBe(3);
		expect(a.kommt(1, ben.nr)).toEqual([]);
		expect(a.kommt(1, flur.nr)).toEqual([]);
		expect(a.kommt(1)).toEqual(['light.a']);
	});
});

/* ------------------------------------------------------------------ */
/* Vom Tipp bis zur Lampe, am Spielhaus                                 */
/* ------------------------------------------------------------------ */

describe('Am Spielhaus', () => {
	let s: Spielhaus;
	let anna: string;
	let ben: string;
	const g = (id: string) => haus().geraete[id];
	const schalten = (keks: string, body: Record<string, unknown>) => rufen('POST', '/schalten', { cookies: { hus_sitzung: keks }, body });
	const aus = (id = 'haus', wer = anna) => schalten(wer, { id, was: 'licht_aus' });
	const zurueck = (nr: unknown, id = 'haus', wer = anna) => schalten(wer, { id, was: 'licht_zurueck', wert: nr });
	const DIMMBAR = { supported_color_modes: ['brightness'] };
	const LAMPEN = ['light.esstisch', 'light.stehlampe', 'light.sofa', 'light.regal', 'light.fensterstern', 'light.flur', 'light.garage_decke', 'light.hauswand', 'light.strahler'];
	/** Wie hell jede Lampe in Home Assistant ist, `null`: aus. */
	const stand = () => Object.fromEntries(Object.values(haus().geraete).filter((x) => x.art === 'licht').map(({ id }) => [id, s.zustand(id)!.state === 'on' ? (s.zustand(id)!.attributes.brightness ?? 'an') : s.zustand(id)!.state === 'off' ? null : 'weg']));
	const dunkel = (...l: string[]) => bis(() => l.every((id) => g(id).an === false));
	const rufe = () => s.aufrufe.map((a) => `${a.domain}.${a.service} ${a.ziel} ${a.daten.brightness ?? ''}`.trim());

	gestellte_zeit();
	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		konfig_setzen(konfig_bilden({}));
		await leeren();
		s = await spielhaus({ tempo: 0.02, zeit: 'abend' });
		for (const n of [1, 2, 3, 4]) s.dazu(`light.strahler_${n}`, 'off', { friendly_name: `Strahler ${n}`, ...DIMMBAR }, 'flur');
		s.dazu('light.strahler', 'off', { friendly_name: 'Flur Strahler', ...DIMMBAR, entity_id: [1, 2, 3].map((n) => `light.strahler_${n}`) }, 'flur');
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		konfig_setzen(undefined);
		vi.restoreAllMocks();
	});
	let nr = 0;
	beforeEach(async () => {
		await bis(() => haus().leitung === 'ja', 9000);
		await db.delete(geraet);
		await neu_bauen();
		// Jedes Mal andere: Ein Tipp gleich nach dem im letzten Test gälte sonst als derselbe.
		[anna, ben] = await Promise.all(['Anna', 'Ben'].map(async (n) => (await sitzung_anlegen((await person(`${n}${++nr}`)).id)).id));
		for (const x of Object.values(haus().geraete)) if (x.art === 'licht' && !LAMPEN.includes(x.id)) s.setzen(x.id, 'off', { brightness: undefined });
		for (const [id, hell] of [['esstisch', 89], ['stehlampe', 102], ['sofa', 63], ['regal', 77], ['flur', 115], ['hauswand', 179]] as const) s.setzen(`light.${id}`, 'on', { brightness: hell });
		for (const id of ['light.fensterstern', 'light.garage_decke']) s.setzen(id, 'on');
		for (const id of ['light.strahler', 'light.strahler_1', 'light.strahler_2', 'light.strahler_3']) s.setzen(id, 'off', { brightness: undefined });
		await bis(() => LAMPEN.every((id) => g(id).an === (id !== 'light.strahler')) && g('light.stehlampe').hell === 40 && !Object.values(haus().geraete).some((x) => x.art === 'licht' && x.an && !LAMPEN.includes(x.id)));
		s.aufrufe.length = 0;
	});

	it('zurück holt nur, was es ausgemacht hat. Wer dazwischen eine andere Lampe antippt, behält sie, auch wenn der Tipp erst danach ankommt', async () => {
		const zettel = (nr: number) => ({ [AUFTRAG_KOPF]: zettel_schreiben({ seite: 'iphone-von-anna', nr, bis: serverzeit() + GILT_MS }) });
		const tippen = (nr: number, body: object) => rufen('POST', '/schalten', { cookies: { hus_sitzung: anna }, kopf: zettel(nr), body });
		const { daten } = await tippen(1, { id: 'raum:flur', was: 'licht_aus' });
		await dunkel('light.flur');
		expect((await tippen(3, { id: 'raum:flur', was: 'licht_zurueck', wert: daten.zurueck.nr })).status).toBe(200);
		expect((await tippen(2, { id: 'light.garderobe', was: 'an' })).status).toBe(200);
		// Eine Nummer, die nicht (mehr) gilt, verdrängt auch nichts.
		expect((await tippen(5, { id: 'raum:flur', was: 'licht_zurueck', wert: daten.zurueck.nr })).status).toBe(404);
		expect((await tippen(4, { id: 'light.flur', was: 'aus' })).status).toBe(200);
	});
	it('„Alle aus“ meint auch die Lampe, die eben erst angeht. Zurück kommt sie nicht, denn vorher war sie dunkel', async () => {
		const [an, alle] = [schalten(anna, { id: 'light.garderobe', was: 'an' }), aus('raum:flur')];
		await an;
		const { daten } = await alle;
		expect(rufe()).toEqual(['light.turn_on light.garderobe', 'light.turn_off light.flur,light.garderobe']);
		expect(Object.keys(daten.zurueck.lampen)).toEqual(['light.flur']);
		await bis(() => !g('light.garderobe').an && !g('light.flur').an);
	});
	it('Alle aus und zurück: Jede Lampe ist wieder so hell wie vorher, und keine mehr ist an', async () => {
		const vorher = stand();
		const { daten } = await aus();
		expect(daten.zurueck.lampen).toEqual({ 'light.esstisch': 35, 'light.stehlampe': 40, 'light.sofa': 25, 'light.regal': 30, 'light.flur': 45, 'light.hauswand': 70, 'light.fensterstern': null, 'light.garage_decke': null });
		await dunkel('light.esstisch', 'light.stehlampe', 'light.sofa', 'light.regal', 'light.flur', 'light.hauswand', 'light.fensterstern');
		s.aufrufe.length = 0;
		const r = await zurueck(daten.zurueck.nr);
		expect([r.status, r.daten.an.sort()]).toEqual([200, Object.keys(daten.zurueck.lampen).sort()]);
		await bis(() => JSON.stringify(stand()) === JSON.stringify(vorher));
		// Nur Licht, nur „an“, und was sich nicht dimmen lässt, bekommt keine Helligkeit.
		expect(s.aufrufe.every((a) => a.domain === 'light' && a.service === 'turn_on')).toBe(true);
		expect(rufe()).toContain('light.turn_on light.stehlampe 102');
		expect(s.aufrufe.find((a) => a.ziel.includes('light.fensterstern'))!.daten).toEqual({});
	});
	it('ein Raum bringt nur zurück, was in ihm an war', async () => {
		const { daten } = await aus('raum:wohnzimmer');
		expect(Object.keys(daten.zurueck.lampen).sort()).toEqual(['light.esstisch', 'light.fensterstern', 'light.regal', 'light.sofa', 'light.stehlampe']);
		await dunkel('light.sofa', 'light.regal');
		await zurueck(daten.zurueck.nr, 'raum:wohnzimmer');
		await bis(() => g('light.sofa').hell === 25 && g('light.regal').hell === 30);
		expect(s.aufrufe.flatMap((a) => a.ziel)).not.toContain('light.flur');
	});
	it('war nichts an oder nimmt Home Assistant es nicht an, gibt es nichts anzubieten', async () => {
		expect((await aus('raum:bad')).daten).toEqual({ ok: true });
		expect(s.aufrufe).toEqual([]);
		s.kaputt.add('light.flur');
		const r = await aus('raum:flur');
		s.kaputt.clear();
		expect([r.status, r.daten.zurueck]).toEqual([502, undefined]);
	});
	it('woran inzwischen jemand war, bleibt, wie es ist', async () => {
		const { nr } = (await aus()).daten.zurueck;
		await dunkel('light.esstisch', 'light.stehlampe', 'light.sofa', 'light.regal', 'light.flur');
		// Ben dimmt eine neu, ein Taster macht eine an und wieder aus, eine fällt aus, eine blendet jemand aus.
		await schalten(ben, { id: 'light.esstisch', was: 'hell', wert: 10 });
		s.setzen('light.stehlampe', 'on', { brightness: 102 });
		s.setzen('light.sofa', 'unavailable');
		await bis(() => g('light.esstisch').hell === 10 && g('light.stehlampe').an === true && g('light.sofa').weg);
		s.setzen('light.stehlampe', 'off', { brightness: undefined });
		await dunkel('light.stehlampe');
		await geraet_anpassen('light.regal', { sichtbar: false }, async () => expect.unreachable('Eine Lampe fragt nicht nach.'));
		s.aufrufe.length = 0;
		expect((await zurueck(nr)).daten.an.sort()).toEqual(['light.fensterstern', 'light.flur', 'light.garage_decke', 'light.hauswand']);
		await bis(() => g('light.flur').hell === 45);
		expect(s.aufrufe.flatMap((a) => a.ziel).sort()).toEqual(['light.fensterstern', 'light.flur', 'light.garage_decke', 'light.hauswand']);
		expect([g('light.esstisch').hell, g('light.stehlampe').an]).toEqual([10, false]);
	});
	it('jemand anders holt nichts zurück, und nichts geht zweimal, woanders oder auf gut Glück', async () => {
		const { nr } = (await aus()).daten.zurueck;
		await dunkel('light.flur');
		s.aufrufe.length = 0;
		for (const r of [zurueck(nr, 'haus', ben), zurueck(nr, 'raum:flur'), zurueck(nr + 1), zurueck(undefined), schalten(anna, { id: 'light.flur', was: 'licht_zurueck', wert: nr })]) expect((await r).status).toBeGreaterThanOrEqual(400);
		expect(s.aufrufe).toEqual([]);
		expect((await zurueck(nr)).status).toBe(200);
		expect(await zurueck(nr)).toMatchObject({ status: 404, daten: { fehler: 'Das lässt sich nicht mehr zurückholen.' } });
	});
	it('ein Kind darf es auch, ein Programm nicht', async () => {
		const ida = (await sitzung_anlegen((await person(`Ida${nr}`, { rolle: 'kind' })).id)).id;
		const r = (await aus('haus', ida)).daten.zurueck;
		await dunkel('light.flur');
		expect((await zurueck(r.nr, 'haus', ida)).status).toBe(200);
		const { klartext } = await schluessel_anlegen({ name: `Skript ${nr}`, bereich: 'haushalt', von: (await person(`Emma${nr}`)).id });
		const programm = (body: object) => rufen('POST', '/api/v1/schalten', { kopf: { authorization: `Bearer ${klartext}` }, herkunft: null, body });
		expect((await programm({ id: 'haus', was: 'licht_aus' })).daten).toEqual({ ok: true, hinweis: null, ausgelassen: [] });
		expect((await programm({ id: 'haus', was: 'licht_zurueck', wert: r.nr })).status).toBe(404);
	});
	it('wer zweimal tippt, bekommt trotzdem alles zurück', async () => {
		const erster = (await aus()).daten.zurueck;
		await dunkel('light.esstisch', 'light.stehlampe', 'light.sofa', 'light.regal', 'light.flur', 'light.hauswand', 'light.fensterstern');
		// Nur noch die in der Garage meldet „an“.
		s.aufrufe.length = 0;
		const zweiter = (await aus()).daten.zurueck;
		expect(rufe()).toEqual(['light.turn_off light.garage_decke']);
		expect(zweiter).toEqual(erster);
		await zurueck(zweiter.nr);
		await bis(() => g('light.flur').hell === 45 && g('light.sofa').hell === 25);
	});
	it('zwei machen fast zugleich alles aus: Holt es eine Person zurück, hat die andere nichts mehr zu holen', async () => {
		const [a, b] = await Promise.all([aus('haus', anna), aus('haus', ben)]);
		await dunkel('light.flur', 'light.sofa');
		expect((await zurueck(a.daten.zurueck.nr)).status).toBe(200);
		await bis(() => g('light.flur').hell === 45 && g('light.sofa').hell === 25);
		s.setzen('light.garage_decke', 'off');
		await dunkel('light.garage_decke');
		s.setzen('light.garage_decke', 'on');
		await bis(() => g('light.garage_decke').an === true && g('light.hauswand').an === true && g('light.fensterstern').an === true);
		s.aufrufe.length = 0;
		expect((await zurueck(b.daten.zurueck.nr, 'haus', ben)).status).toBe(404);
		expect(s.aufrufe).toEqual([]);
	});
	it('in einer Gruppe bekommt jedes Leuchtmittel seine Helligkeit zurück, und was aus war, bleibt aus', async () => {
		for (const [n, hell] of [[1, 128], [3, 40]]) s.setzen(`light.strahler_${n}`, 'on', { brightness: hell });
		s.setzen('light.strahler', 'on', { brightness: 84 });
		await bis(() => g('light.strahler').hell === 33);
		const { zurueck: r } = (await aus('raum:flur')).daten;
		expect(r.lampen).toEqual({ 'light.flur': 45, 'light.strahler': 33 });
		for (const n of [1, 3]) s.setzen(`light.strahler_${n}`, 'off', { brightness: undefined });
		await dunkel('light.strahler', 'light.flur');
		s.aufrufe.length = 0;
		await zurueck(r.nr, 'raum:flur');
		expect(rufe().sort()).toEqual(['light.turn_on light.flur 115', 'light.turn_on light.strahler_1 128', 'light.turn_on light.strahler_3 40']);
	});
	it('meldet eine Gruppe noch „an“, obwohl in ihr alles aus ist, war sie aus', async () => {
		s.setzen('light.strahler', 'on', { brightness: 84 });
		await bis(() => g('light.strahler').hell === 33);
		const { zurueck: r } = (await aus('raum:flur')).daten;
		expect(r.lampen).toEqual({ 'light.flur': 45 });
		await dunkel('light.flur');
		s.aufrufe.length = 0;
		expect((await zurueck(r.nr, 'raum:flur')).daten.an).toEqual(['light.flur']);
		expect(rufe()).toEqual(['light.turn_on light.flur 115']);
		await bis(() => g('light.flur').hell === 45);
		// Ist sonst nichts an, gibt es auch nichts anzubieten.
		s.setzen('light.flur', 'off', { brightness: undefined });
		s.setzen('light.strahler', 'on', { brightness: 84 });
		await bis(() => g('light.flur').an === false && g('light.strahler').an === true);
		expect((await aus('raum:flur', ben)).daten).toEqual({ ok: true });
	});
	/** Die drei Strahler, alle gleich hell, und die Gruppe dazu. Danach alles im Flur aus. */
	async function strahler_aus() {
		for (const n of [1, 2, 3]) s.setzen(`light.strahler_${n}`, 'on', { brightness: 90 });
		s.setzen('light.strahler', 'on', { brightness: 90 });
		await bis(() => g('light.strahler').hell === 35);
		const { nr } = (await aus('raum:flur')).daten.zurueck;
		for (const n of [1, 2, 3]) s.setzen(`light.strahler_${n}`, 'off', { brightness: undefined });
		await dunkel('light.strahler', 'light.flur');
		s.aufrufe.length = 0;
		return nr as number;
	}
	it('brannte die ganze Gruppe gleich hell, geht ein Ruf an sie: Dann gehen sie zusammen an', async () => {
		await zurueck(await strahler_aus(), 'raum:flur');
		expect(rufe()).toContain('light.turn_on light.strahler 90');
	});
	it.each([['gleich', async () => undefined], ['nachdem Hus das Haus neu gebaut hat', neu_einlesen]])('steckt in der Gruppe inzwischen eine Lampe mehr, geht die nicht mit an (%s)', async (_, umbauen) => {
		const drin = (...n: number[]) => s.setzen('light.strahler', 'off', { entity_id: n.map((x) => `light.strahler_${x}`) });
		const nr = await strahler_aus();
		drin(1, 2, 3, 4);
		await umbauen();
		await new Promise((f) => setTimeout(f, 30));
		await zurueck(nr, 'raum:flur');
		drin(1, 2, 3);
		expect(rufe().sort()).toEqual(['light.turn_on light.flur 115', 'light.turn_on light.strahler_1,light.strahler_2,light.strahler_3 90']);
	});
	it('nach einem Umbau des Hauses geht es trotzdem noch: Dafür genügt, dass jemand etwas einstellt', async () => {
		const { nr } = (await aus()).daten.zurueck;
		await dunkel('light.flur');
		await neu_einlesen();
		expect((await zurueck(nr)).status).toBe(200);
	});
	it('mit einem anderen Home Assistant gilt es nicht mehr', async () => {
		const { nr } = (await aus()).daten.zurueck;
		await dunkel('light.flur');
		await verbinden();
		await bis(() => haus().leitung === 'ja', 9000);
		s.aufrufe.length = 0;
		expect((await zurueck(nr)).status).toBe(404);
		expect(s.aufrufe).toEqual([]);
	});
	it('macht jemand eine heller, während sie ausgeht, bleibt es dabei', async () => {
		// Die in der Garage nimmt keinen Auftrag an, an ihr lässt sich jede Stufe nachstellen.
		s.setzen('light.garage_decke', 'on', { ...DIMMBAR, brightness: 200 });
		await bis(() => g('light.garage_decke').hell === 78);
		const { nr } = (await aus('raum:garage')).daten.zurueck;
		for (const [brightness, hell] of [[100, 39], [150, 59]]) {
			s.setzen('light.garage_decke', 'on', { brightness });
			await bis(() => g('light.garage_decke').hell === hell);
		}
		s.aufrufe.length = 0;
		const r = await zurueck(nr, 'raum:garage');
		s.setzen('light.garage_decke', 'on', { supported_color_modes: ['onoff'], brightness: undefined });
		expect([r.status, s.aufrufe]).toEqual([404, []]);
	});
	it('lehnt Home Assistant ab, zählt der Tipp nicht: Was danach jemand ausmacht, kommt mit dem nächsten nicht zurück', async () => {
		s.stoerung.code = 'service_validation_error';
		expect((await aus()).status).toBe(502);
		s.setzen('light.flur', 'off', { brightness: undefined });
		await dunkel('light.flur');
		const { zurueck: r } = (await aus()).daten;
		expect(Object.keys(r.lampen)).not.toContain('light.flur');
		await dunkel('light.sofa');
		expect((await zurueck(r.nr)).daten.an).not.toContain('light.flur');
	});
	it('meldet es nur einen Fehler, kann das Licht trotzdem ausgegangen sein: Der nächste Tipp holt alles zurück', async () => {
		s.stoerung.code = 'home_assistant_error';
		expect((await aus()).status).toBe(502);
		await dunkel('light.flur', 'light.sofa');
		const { zurueck: r } = (await aus()).daten;
		expect(Object.keys(r.lampen)).toEqual(expect.arrayContaining(['light.flur', 'light.sofa', 'light.garage_decke']));
	});
	it('riss die Verbindung zu Home Assistant dazwischen ab, weiß niemand, wer an den Lampen war', async () => {
		const { nr } = (await aus()).daten.zurueck;
		await dunkel('light.flur');
		s.abreissen();
		await bis(() => haus().leitung === 'getrennt');
		await bis(() => haus().leitung === 'ja', 9000);
		s.aufrufe.length = 0;
		expect((await zurueck(nr)).status).toBe(404);
		expect(s.aufrufe).toEqual([]);
	});
});
