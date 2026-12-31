/**
 * Jalousien und Raffstores: Dort stellt man jeden Tag die Lamellen, und unten mit offenen Lamellen ist nicht „zu“. Was Home Assistant dazu sagt,
 * was Hus daraus macht, was hinausgeht und was dasteht. Was die Seite vorwegnimmt: live.test.ts.
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { blaetter } from '#lib/grundriss';
import { handgriffe } from '#lib/handgriffe';
import type { Geraet } from '#lib/haus';
import { raum_zeile, rollladen_text } from '#lib/hausbild';
import { markise_text } from '#lib/jetzt';
import { behang_wort, gemeinsam, im_plan } from '#lib/lamellen';
import { AUFTRAG_KOPF, GILT_MS, zettel_schreiben } from '#lib/reihenfolge';
import { haus_um } from '#lib/rueckblick';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { auswahl } from '#lib/server/anpassen';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { fahrten } from '#lib/server/auftraege';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { geraet, protokoll, zugang } from '#lib/server/db/schema';
import { fuer_die_wand } from '#lib/server/fuer_die_wand';
import { mit_enden, neigen } from '#lib/server/ha/lamellen';
import { ablesen, deuten, kann_stopp, type Def, type HaZustand } from '#lib/server/ha/modell';
import { vorgaenge, type Umfeld } from '#lib/server/ha/ursachen';
import { haus, haus_beenden, verbinden } from '#lib/server/haus';
import { serverzeit } from '#lib/server/live';
import { planen } from '#lib/server/plan';
import { rueckblick } from '#lib/server/rueckblick';
import { vorab } from '#lib/vorab';
import { stand_satz } from '#lib/was_war';
import { tag_schluessel } from '#lib/zeit';
import { stand_danach } from '#lib/zugang_ansage.svelte';
import { im_browser } from './browser';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, g, h, leeren, person, r, rufen } from './hilfe';

const NBSP = '\u00a0';
const DEF: Def = { id: 'cover.a', art: 'rollladen', name: 'Raffstore', lang: 'Raffstore Bad', raum: 'bad', symbol: '', rang: 1 };
const z = (state: string, attributes: Record<string, unknown>): HaZustand => ({ state, attributes, seit: 0 });
/** Was Hus davon liest, nur das, worum es hier geht. */
const liest = (state: string, attributes: Record<string, unknown>) => {
	const { pos, neigung, neigbar, nur_lamellen, ohne_stopp } = deuten(DEF, z(state, attributes));
	return { pos, neigung, neigbar, nur_lamellen, ohne_stopp };
};
/** OPEN, CLOSE, SET_POSITION und STOP, und dieselben vier für die Lamellen. */
const [BEHANG, LAMELLEN] = [15, 240];
/** Wie SwitchBot und Lutron: in der Mitte offen, an beiden Enden zu. */
const BEIDE_ENDEN = { supported_features: LAMELLEN, open_tilt_position: 50, closed_tilt_positions: [0, 100] };

describe('Was Home Assistant über Lamellen sagt', () => {
	it('100 ist offen und 0 zu, wie dort', () => {
		expect(liest('closed', { current_position: 0, current_tilt_position: 100, supported_features: BEHANG | LAMELLEN })).toEqual({ pos: 0, neigung: 100, neigbar: 'genau', nur_lamellen: undefined, ohne_stopp: undefined });
		expect(liest('open', { current_position: 40, current_tilt_position: 0, supported_features: BEHANG | LAMELLEN, open_tilt_position: 100, closed_tilt_positions: [0] })).toMatchObject({ pos: 40, neigung: 0 });
	});
	it('kann einer nicht neigen, steht an ihm genau dasselbe wie bisher', () => {
		for (const at of [{ current_position: 30 }, { current_position: 30, supported_features: BEHANG }, { supported_features: 3 }]) expect(Object.keys(deuten(DEF, z('open', at))).filter((k) => /neig|lamell/.test(k)), JSON.stringify(at)).toEqual([]);
	});
	it('kennt er nur ganz auf und ganz zu, sagt Hus das, und sagt er nicht, wie sie stehen, weiß es niemand', () => {
		expect(liest('open', { current_position: 100, supported_features: BEHANG | 16 | 32 })).toMatchObject({ neigung: null, neigbar: 'ganz' });
		// Er nennt sie, stellen lassen sie sich nicht.
		expect(liest('open', { current_position: 100, current_tilt_position: 30, supported_features: BEHANG })).toMatchObject({ neigung: 30, neigbar: undefined });
	});
	it('gibt es nur Lamellen, ist er immer unten, und „Stopp“ kann er nur, wenn er sie anhalten kann', () => {
		expect(liest('open', { current_tilt_position: 70, supported_features: LAMELLEN })).toEqual({ pos: 0, neigung: 70, neigbar: 'genau', nur_lamellen: true, ohne_stopp: undefined });
		expect(liest('open', { supported_features: 16 | 32 })).toEqual({ pos: 0, neigung: 100, neigbar: 'ganz', nur_lamellen: true, ohne_stopp: true });
		expect(liest('closed', { supported_features: 16 | 32 })).toMatchObject({ pos: 0, neigung: 0 });
		// Am Funk weiß es niemand.
		expect(deuten(DEF, z('closed', { supported_features: 16 | 32, assumed_state: true }))).toMatchObject({ pos: null, neigung: null, vermutet: 'zu' });
		expect(kann_stopp(z('open', { supported_features: LAMELLEN }))).toBe(true);
	});
	it('meldet er sich nicht, bleibt, was er kann, sonst spränge die Seite', () => {
		expect(liest('unavailable', { supported_features: BEHANG | LAMELLEN })).toMatchObject({ pos: null, neigung: null, neigbar: 'genau' });
	});
	it('sind sie an beiden Enden zu, heißt die Mitte offen', () => {
		const n = (roh: number, at: object = BEIDE_ENDEN, state = 'open') => liest(state, { ...at, current_tilt_position: roh }).neigung;
		expect([0, 25, 50, 75, 100].map((roh) => n(roh))).toEqual([0, 50, 100, 50, 0]);
		// Hinter offen dreht dieser noch weiter, ohne ganz zu schließen (Pergola von Somfy).
		expect([0, 30, 60, 80, 100].map((roh) => n(roh, { ...BEIDE_ENDEN, open_tilt_position: 60, closed_tilt_positions: [0] }))).toEqual([0, 50, 100, 67, 33]);
		// Und dieser zählt andersherum.
		expect([0, 30, 100].map((roh) => n(roh, { ...BEIDE_ENDEN, open_tilt_position: 0, closed_tilt_positions: [100] }))).toEqual([100, 70, 0]);
		// Schließen sie nur oben, stehen sie ganz unten schräg und nicht zu.
		expect([0, 33, 66, 100].map((roh) => n(roh, { ...BEIDE_ENDEN, open_tilt_position: 33, closed_tilt_positions: [100] }))).toEqual([51, 100, 51, 0]);
	});
	it('eine Gruppe sagt nicht, wo ihre Lamellen offen sind. Sind sich alle darin einig, gilt das auch für sie', () => {
		const gruppe = z('open', { entity_id: ['cover.1', 'cover.2'], supported_features: LAMELLEN, current_tilt_position: 50 });
		const [mitte, oben] = [z('open', { ...BEIDE_ENDEN, current_tilt_position: 50 }), z('open', { supported_features: LAMELLEN, open_tilt_position: 100, closed_tilt_positions: [0], current_tilt_position: 50 })];
		const als = (...glieder: (HaZustand | undefined)[]) => deuten(DEF, mit_enden(gruppe, glieder)).neigung;
		expect([als(mitte, mitte), als(oben, oben), als(mitte, oben), als(mitte, undefined), als()]).toEqual([100, 50, 50, 50, 50]);
		expect(neigen(mit_enden(gruppe, [mitte, mitte]), 90).daten).toEqual({ tilt_position: 45 });
		expect(ablesen(DEF, new Map([[DEF.id, gruppe], ['cover.1', mitte], ['cover.2', mitte]])).neigung, 'so steht es auch auf der Seite').toBe(100);
		expect(mit_enden(oben, [mitte]), 'Wer es selbst sagt, weiß es besser').toBe(oben);
	});
	it('sagt eine ältere Fassung nicht, wo offen ist, stimmt wenigstens „zu“', () => {
		const alt = { supported_features: LAMELLEN };
		expect([liest('closed', { ...alt, current_tilt_position: 100 }).neigung, liest('closed', { ...alt, current_tilt_position: 0 }).neigung, liest('open', { ...alt, current_tilt_position: 50 }).neigung]).toEqual([0, 0, 50]);
		// Am Raffstore meint „closed“ den Behang.
		expect(liest('closed', { supported_features: BEHANG | LAMELLEN, current_position: 0, current_tilt_position: 100 }).neigung).toBe(100);
	});
});

describe('Was hinausgeht', () => {
	const ruf = (at: Record<string, unknown>, neigung: number) => neigen(z('open', at), neigung);
	it('ganz auf und ganz zu mit der eigenen Aktion des Antriebs, sonst mit der Stellung', () => {
		const alles = { supported_features: BEHANG | LAMELLEN };
		expect([ruf(alles, 100), ruf(alles, 0), ruf(alles, 40)]).toEqual([{ service: 'open_cover_tilt' }, { service: 'close_cover_tilt' }, { service: 'set_cover_tilt_position', daten: { tilt_position: 40 } }]);
		// „Zu“ liegt oben, auch wenn sie gerade unten schräg stehen.
		expect(ruf({ supported_features: BEHANG | 128, open_tilt_position: 33, closed_tilt_positions: [100], current_tilt_position: 0 }, 0).daten).toEqual({ tilt_position: 100 });
		// Mancher kennt nur die Stellung.
		expect([ruf({ supported_features: BEHANG | 128 }, 100), ruf({ supported_features: BEHANG | 128 }, 0)].map((x) => x.daten)).toEqual([{ tilt_position: 100 }, { tilt_position: 0 }]);
	});
	it('bleibt auf der Seite, auf der sie gerade stehen, und kommt so zurück, wie es gemeint war', () => {
		expect([10, 90].map((roh) => ruf({ ...BEIDE_ENDEN, current_tilt_position: roh }, 40).daten)).toEqual([{ tilt_position: 20 }, { tilt_position: 80 }]);
		for (const [offen, zu] of [[100, [0]], [50, [0, 100]], [60, [0]], [0, [100]], [70, [0, 100]], [33, [100]]] as const)
			for (const steht of [0, 35, 50, 65, 100])
				for (let soll = 5; soll < 100; soll += 5) {
					const at = { supported_features: LAMELLEN, open_tilt_position: offen, closed_tilt_positions: zu, current_tilt_position: steht };
					const roh = Number(ruf(at, soll).daten!.tilt_position);
					expect([roh >= 0 && roh <= 100, Math.abs(liest('open', { ...at, current_tilt_position: roh }).neigung! - soll) <= 3], `${offen} ${zu} ${steht} ${soll}`).toEqual([true, true]);
				}
	});
});

/* ------------------------------------------------------------------ */

const raffstore = (id: string, werte: Partial<Geraet> = {}) => g(`cover.${id}`, 'rollladen', { raum: 'bad', name: `Raffstore ${id}`, lang: `Raffstore ${id}`, pos: 0, faehrt: null, neigung: 0, neigbar: 'genau', ...werte });
const rollladen = (id: string, werte: Partial<Geraet> = {}) => g(`cover.${id}`, 'rollladen', { raum: 'bad', name: `Rollladen ${id}`, lang: `Rollladen ${id}`, pos: 0, faehrt: null, ...werte });
const jalousie = (werte: Partial<Geraet> = {}) => raffstore('j', { name: 'Jalousie', lang: 'Jalousie Bad', nur_lamellen: true, ohne_stellung: true, ...werte });

describe('In Worten', () => {
	it('unten mit offenen Lamellen heißt nirgends „zu“', () => {
		expect([[100, 100], [40, 100], [0, 0], [0, null], [0, undefined], [2, 2], [0, 100], [1, 98], [0, 40]].map(([p, n]) => behang_wort(p!, n))).toEqual(['auf', `40${NBSP}%`, 'zu', 'zu', 'zu', 'zu', 'Lamellen offen', 'Lamellen offen', `Lamellen 40${NBSP}%`]);
	});
	it('auf seiner Seite steht beides, und an einem ohne Lamellen steht, was immer dort stand', () => {
		const satz = (x: Geraet) => stand_satz(h([x]), x, new Date()).map((t) => t.text).join('');
		expect([{ pos: 0, neigung: 100 }, { pos: 0, neigung: 40 }, { pos: 0 }, { pos: 0, neigung: null }, { pos: 40, neigung: 0 }, { pos: 40, neigung: 60 }, { pos: 100, neigung: 100 }, { pos: null, neigung: null }].map((w) => satz(raffstore('a', w)))).toEqual([
			'Zu, Lamellen offen.', `Zu, Lamellen 40${NBSP}% offen.`, 'Zu.', 'Zu.', `40${NBSP}% offen, Lamellen zu.`, `40${NBSP}% offen, Lamellen 60${NBSP}% offen.`, 'Auf.', 'Stand unbekannt.'
		]);
		expect([rollladen('a'), rollladen('a', { pos: 40 }), rollladen('a', { pos: 100 }), rollladen('a', { pos: null })].map(satz)).toEqual(['Zu.', `40${NBSP}% offen.`, 'Auf.', 'Stand unbekannt.']);
		expect([jalousie({ neigung: 100 }), jalousie(), jalousie({ neigung: 40 }), jalousie({ faehrt: 'auf' }), jalousie({ faehrt: 'zu' })].map(satz)).toEqual(['Lamellen offen.', 'Lamellen zu.', `Lamellen 40${NBSP}% offen.`, 'Öffnet gerade.', 'Schließt gerade.']);
	});
	it('unter „Räume“ und in der Ansage auch', () => {
		const text = (...l: Geraet[]) => rollladen_text(l);
		expect([
			text(raffstore('a', { neigung: 100 })), text(raffstore('a', { neigung: 40 })), text(raffstore('a')), text(raffstore('a', { pos: 100, neigung: 100 })),
			text(raffstore('a', { neigung: 100 }), raffstore('b', { neigung: 100 })), text(raffstore('a', { neigung: 100 }), raffstore('b')), text(raffstore('a', { neigung: 100 }), rollladen('b')), text(rollladen('a'), rollladen('b'))
		]).toEqual(['Rollladen zu, Lamellen offen', `Rollladen zu, Lamellen 40${NBSP}%`, 'Rollladen zu', 'Rollladen offen', 'Rollläden zu, Lamellen offen', 'Rollläden zu, Lamellen teils offen', 'Rollläden zu, Lamellen offen', 'Rollläden zu']);
		const haus = h([raffstore('a', { neigung: 100 })], [r('bad', { name: 'Bad' })]);
		expect(raum_zeile(haus, haus.raeume[0]).map((t) => t.text)).toEqual(['Rollladen zu, Lamellen offen']);
		for (const was of ['cover.a', 'cover.a lamellen']) expect(stand_danach(haus, was)).toEqual({ satz: 'Raffstore a zu, Lamellen offen.', faehrt: false });
		expect(stand_danach(haus, 'raum:bad lamellen')!.satz).toBe('Bad: Rollladen zu, Lamellen offen.');
	});
	it('ein Dach aus Lamellen, das Home Assistant Markise nennt, fährt nicht aus, es geht auf und zu', () => {
		const d = (state: string, at: object) => ({ ...deuten({ ...DEF, art: 'markise', lang: 'Terrassendach' }, z(state, { supported_features: LAMELLEN, open_tilt_position: 60, closed_tilt_positions: [0], ...at })) });
		const lagen = [d('open', { current_tilt_position: 60 }), d('open', { current_tilt_position: 30 }), d('closed', { current_tilt_position: 0 }), d('opening', { current_tilt_position: 30 })];
		const knoepfe = (x: Geraet) => handgriffe(x, { darf: true, darf_auf: false }).map((k) => k.text);
		expect(lagen.map((x) => [markise_text(x), knoepfe(x)])).toEqual([['Lamellen offen', ['Schließen']], [`Lamellen 50${NBSP}%`, ['Öffnen', 'Schließen']], ['Lamellen zu', ['Öffnen']], ['öffnet …', ['Stopp']]]);
		expect(planen(h([lagen[0]]), 'alles', { id: DEF.id, was: 'pos', wert: 0 }, { drehen: () => ({ service: 'close_cover_tilt' }) }).rufe[0].service).toBe('close_cover_tilt');
		expect(vorab(h([lagen[0]]), { id: DEF.id, was: 'pos', wert: 0 })[DEF.id].werte).toEqual({ neigung: 0, faehrt: 'zu' });
		// Eine gewöhnliche bleibt, wie sie war.
		const m = deuten({ ...DEF, art: 'markise' }, z('open', { current_position: 100, supported_features: BEHANG }));
		expect([Object.keys(m).filter((k) => /neig|lamell/.test(k)), markise_text(m), knoepfe(m)]).toEqual([[], 'ausgefahren', ['Einfahren']]);
	});
	it('ein Schieber für mehrere sagt nur eine Zahl, wenn sie für alle stimmt', () => {
		const zusammen = (...l: (number | null)[]) => gemeinsam(l.map((neigung) => ({ neigung })));
		expect([zusammen(40, 42), zusammen(40, 60), zusammen(null), zusammen(40, null), zusammen()]).toEqual([{ neigung: 41, wort: `41${NBSP}%` }, { neigung: null, wort: 'verschieden' }, { neigung: null, wort: 'unbekannt' }, { neigung: null, wort: 'verschieden' }, { neigung: null, wort: 'unbekannt' }]);
	});
	it('im Grundriss ist er unten mit offenen Lamellen so durchsichtig wie einer, der halb oben ist, und einer ohne Lamellen wie immer', () => {
		expect([im_plan(0, 100), im_plan(0, 0), im_plan(0), im_plan(50, 100), im_plan(100, 0)]).toEqual([0.5, 0, 0, 0.75, 1]);
		for (let p = 0; p <= 100; p++) expect(im_plan(p)).toBe(p / 100);
	});
	it('sagt für unterschiedliche Antriebe im Raum „Sonnenschutz“ und ignoriert stumme Geräte', () => {
		const vorhang = rollladen('a', { behang: 'vorhang', pos: 20, faehrt: 'auf' });
		const satz = (weg: boolean) => stand_danach(h([vorhang, rollladen('b', { weg })], [r('bad', { name: 'Bad' })]), 'raum:bad')!.satz;
		expect([satz(false), satz(true)]).toEqual(['Bad: Sonnenschutz fährt.', 'Bad: Vorhang fährt.']);
	});
	it('und an der Wand kommt es auch an', () => {
		const haus = h([raffstore('a', { behang: 'jalousie', neigung: 100 })], [r('bad')], { etagen: [{ id: 'eg', name: 'EG', art: 'haus', rang: 0 }] });
		expect(fuer_die_wand(haus).geraete['cover.a']).toMatchObject({ behang: 'jalousie', pos: 0, neigung: 100 });
	});
});

describe('Was geschaltet wird', () => {
	const plan = (l: Geraet[], a: { id: string; was: string; wert?: number; ziele?: string[] }, rolle: 'alles' | 'kind' = 'alles', mehr = {}) => planen(h(l, [r('bad'), r('leer')]), rolle, a, mehr);
	it('„neigung“ dreht nur die Lamellen, auch für Kinder', () => {
		expect(plan([raffstore('a')], { id: 'cover.a', was: 'neigung', wert: 40 }, 'kind')).toEqual({ rufe: [{ domain: 'cover', service: 'set_cover_tilt_position', daten: { tilt_position: 40 }, ziel: ['cover.a'], neigung: 40 }], freigabe: false });
	});
	it('kennt er nur ganz auf und ganz zu, gibt es nichts dazwischen, und wer keine hat, kann es gar nicht', () => {
		const ganz = raffstore('a', { neigbar: 'ganz' });
		expect(plan([ganz], { id: 'cover.a', was: 'neigung', wert: 100 }).rufe).toHaveLength(1);
		expect(() => plan([ganz], { id: 'cover.a', was: 'neigung', wert: 40 })).toThrow('Raffstore a kennt bei den Lamellen nur ganz auf und ganz zu.');
		for (const x of [rollladen('a'), raffstore('a', { neigbar: undefined }), g('cover.a', 'markise', { pos: 0 }), g('cover.a', 'tor', { stand: 'offen' })]) expect(() => plan([x], { id: 'cover.a', was: 'neigung', wert: 40 }), x.art).toThrow('geht bei');
		expect(() => plan([raffstore('a')], { id: 'cover.a', was: 'neigung' })).toThrow('Prozent');
		expect(() => plan([raffstore('a', { weg: true })], { id: 'cover.a', was: 'neigung', wert: 40 })).toThrow('meldet sich gerade nicht');
	});
	it('im ganzen Raum für alle, die es können. Die offene Tür zählt nur für den Behang', () => {
		const tuer = g('sensor.t', 'oeffnung', { stand: 'offen', lang: 'Terrassentür' });
		const alle = [raffstore('a', { pos: 100, tuer: 'sensor.t' }), raffstore('b', { neigbar: 'ganz' }), raffstore('c', { weg: true }), rollladen('d'), tuer];
		const v = plan(alle, { id: 'raum:bad', was: 'neigung', wert: 40 });
		expect(v).toMatchObject({ hinweis: 'Raffstore b kennt bei den Lamellen nur ganz auf und ganz zu.', ausgelassen: [{ id: 'cover.b', grund: 'nur_ganz' }, { id: 'cover.c', grund: 'stumm' }] });
		expect([v.rufe.map((x) => x.ziel[0]), plan(alle, { id: 'haus', was: 'neigung', wert: 0 }).rufe.map((x) => x.ziel[0])]).toEqual([['cover.a'], ['cover.a', 'cover.b']]);
		expect(plan(alle, { id: 'raum:bad', was: 'neigung', wert: 0, ziele: ['cover.b'] }).rufe.map((x) => x.ziel[0])).toEqual(['cover.b']);
		expect(() => plan(alle, { id: 'raum:leer', was: 'neigung', wert: 0 })).toThrow('keine Lamellen');
	});
	it('hat er nur Lamellen, meinen „Auf“, „Zu“ und „Stopp“ sie, auch vor einer offenen Tür und zusammen mit den anderen', () => {
		const j = jalousie({ neigung: 50, tuer: 'sensor.t', faehrt: 'auf' });
		const alle = [j, rollladen('d', { pos: 100 }), g('sensor.t', 'oeffnung', { stand: 'offen' })];
		const drehen = (_: string, p: number) => ({ service: p >= 100 ? 'open_cover_tilt' : p <= 0 ? 'close_cover_tilt' : 'set_cover_tilt_position' });
		const geht = (id: string, was: string, wert?: number) => plan(alle, { id, was, wert }, 'kind', { drehen }).rufe.map((x) => `${x.service} ${x.ziel}`);
		expect([geht('cover.j', 'pos', 100), geht('cover.j', 'pos', 0), geht('cover.j', 'stopp')]).toEqual([['open_cover_tilt cover.j'], ['close_cover_tilt cover.j'], ['stop_cover_tilt cover.j']]);
		expect([geht('raum:bad', 'pos', 0), geht('raum:bad', 'pos', 30), geht('raum:bad', 'stopp')]).toEqual([['close_cover_tilt cover.j', 'close_cover cover.d'], ['set_cover_tilt_position cover.j', 'set_cover_position cover.d'], ['stop_cover_tilt cover.j', 'stop_cover cover.d']]);
		expect(() => plan([jalousie({ neigbar: 'ganz' })], { id: 'cover.j', was: 'pos', wert: 30 })).toThrow('Jalousie Bad kennt nur ganz auf und ganz zu.');
	});
});

/* ------------------------------------------------------------------ */

describe('„Was war“', () => {
	const T = Date.parse('2027-03-08T12:00:00+01:00') / 1000;
	const u: Umfeld = { hus: 'u-hus', allein: true, klasse: () => null, am_geraet: () => false, raum: () => null, mqtt: () => null, geraet: () => undefined };
	const dienst = (service: string) => ({ context_event_type: 'call_service', context_domain: 'cover', context_service: service, context_user_id: 'u-hus' });
	const war = (l: [number, string, string?][], mehr: Partial<Umfeld> = {}) => vorgaenge(DEF, l.map(([t, s]) => ({ s, lu: T + t })), l.flatMap(([t, s, service]) => (service ? [{ when: T + t, entity_id: DEF.id, state: s, ...dienst(service) }] : [])), { ...u, ...mehr }).map((v) => `${v.titel} | ${v.grund}`);
	it('drehen sich nur die Lamellen, fuhr nichts hoch, auch wenn der Antrieb es so meldet', () => {
		expect(war([[0, 'closed'], [60, 'opening', 'set_cover_tilt_position'], [61, 'closed'], [600, 'closing', 'close_cover_tilt'], [601, 'closed'], [900, 'opening', 'open_cover'], [930, 'open']])).toEqual(['fuhr hoch | Hus', 'stellte die Lamellen | Hus', 'stellte die Lamellen | Hus']);
	});
	it('auch dann, wenn eine Automation, die Home-App oder ein Taster es war: Davor und danach hing er ganz unten', () => {
		const mit = { dreht_auch: () => true };
		expect(war([[0, 'closed'], [60, 'opening'], [62, 'closed'], [600, 'closing'], [602, 'closed']], mit)).toEqual(['stellte die Lamellen | Ursache nicht bekannt', 'stellte die Lamellen | Ursache nicht bekannt']);
		// Wer hochfährt und gleich wieder herunter, meldet beides.
		expect(war([[0, 'closed'], [60, 'opening'], [70, 'closing'], [80, 'closed']], mit).map((x) => x.split(' |')[0])).toEqual(['fuhr herunter', 'fuhr hoch']);
		expect(war([[0, 'closed'], [60, 'opening']], mit).map((x) => x.split(' |')[0]), 'Noch weiß es niemand').toEqual(['fährt hoch']);
		expect(war([[0, 'closed'], [60, 'opening'], [62, 'closed']]).map((x) => x.split(' |')[0]), 'Ohne Lamellen war es der Rollladen').toEqual(['fuhr hoch']);
		// Halb offen sieht man es nur am Befehl. Den der Home-App nennt Home Assistant an anderer Stelle.
		const homekit = (befehl: string) => vorgaenge(DEF, [[0, 'open'], [60, 'opening'], [62, 'open']].map(([t, s]) => ({ s: s as string, lu: T + (t as number) })), [{ when: T + 60, entity_id: DEF.id, state: 'opening', context_event_type: 'homekit_state_change', context_domain: 'homekit', context_message: `send command ${befehl} for Raffstore Bad` }], { ...u, ...mit }).map((v) => v.titel);
		expect([homekit('set_cover_tilt_position to 45'), homekit('set_cover_position to 60')]).toEqual([['stellte die Lamellen'], ['fuhr hoch']]);
	});
	it('an einer Jalousie, die nur Lamellen hat, geht etwas auf und zu', () => {
		const nur = { dreht_nur: () => true };
		expect(war([[0, 'closed'], [60, 'opening', 'open_cover_tilt'], [62, 'open'], [600, 'closed'], [900, 'opening']], nur)).toEqual(['geht auf | Ursache nicht bekannt', 'ging zu | Ursache nicht bekannt', 'ging auf | Hus']);
		// Weiter zu, aber nicht zu: Das ist kein „ging zu“.
		expect(war([[0, 'open'], [60, 'closing', 'set_cover_tilt_position'], [62, 'open'], [600, 'closing'], [602, 'closed']], nur)).toEqual(['ging zu | Ursache nicht bekannt', 'stellte die Lamellen | Hus']);
		expect(war([[0, 'open'], [60, 'unavailable'], [90, 'closed']], nur)).toEqual(['meldete sich nicht | danach zu']);
		expect(war([[0, 'open'], [60, 'closed']], { ...nur, geraten: () => true })).toEqual(['sollte zugehen | Ursache nicht bekannt']);
	});
});

/* ------------------------------------------------------------------ */

describe('Die Front im Raum', () => {
	const browser = im_browser();
	let front: (...l: Geraet[]) => string;
	beforeAll(async () => {
		const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
		const { default: Rolllaeden } = await browser.laden<{ default: never }>('/src/lib/components/Rolllaeden.svelte');
		front = (...l) => render(Rolllaeden, { props: { l, raum: 'bad', live: { haus: h(l, [r('bad')]), haelt: new Map(), geprueft: true } } } as never).body;
	});
	const worte = (html: string) => html.replace(/<!--[^]*?-->/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
	const hat = (html: string, was: string) => [...html.matchAll(new RegExp(`${was}="([^"]*)"`, 'g'))].map((m) => m[1].replaceAll(NBSP, ' '));
	it('lässt einen Vorhang seitlich ziehen und schützt die offene Tür davor', () => {
		const g = rollladen('a', { name: 'Sofa', behang: 'vorhang', pos: 60, kontakt: { name: 'Terrassentür', stand: 'offen', seit: 0 } });
		const html = front(g, rollladen('b', { pos: 0 }));
		expect(hat(html, 'aria-orientation')).toEqual(['horizontal', 'vertical']);
		expect(hat(html, 'aria-label')[0]).toContain('Vorhang');
		expect(worte(html)).toContain('den Vorhang');
		expect(() => planen(h([g], [r('bad')]), 'alles', { id: g.id, was: 'pos', wert: 0 }, {})).toThrow(/Terrassentür steht offen.*Vorhang/);
	});
	it('ohne Lamellen steht dort nichts davon', () => {
		const html = front(rollladen('a'), rollladen('b', { pos: 40 }));
		expect([/lamell/i.test(worte(html)), html.includes('--dick'), hat(html, 'aria-valuetext')]).toEqual([false, false, ['0 Prozent offen', '40 Prozent offen']]);
	});
	it('mit Lamellen steht unter jedem, wie er steht, und darunter ein Band für alle', () => {
		const html = front(raffstore('a', { neigung: 100 }), raffstore('b', { neigung: 40 }));
		expect(worte(html)).toMatch(/^Lamellen offen Raffstore a Lamellen 40 % Raffstore b Auf 50 % Zu Lamellen verschieden /);
		expect(hat(html, 'aria-valuetext')).toEqual(['0 Prozent offen, Lamellen offen', '0 Prozent offen, Lamellen 40 Prozent offen', 'verschieden']);
		expect(hat(html, 'aria-label')).toEqual(['Raffstore a', 'Raffstore b', 'Alle Rollläden', 'Lamellen']);
	});
	it('einer, der sich nicht meldet, macht aus einer Zahl kein „verschieden“', () => {
		expect(hat(front(raffstore('a', { neigung: 40 }), raffstore('b', { weg: true, pos: null, neigung: null })), 'aria-valuetext').at(-1)).toBe('40 Prozent offen');
	});
	it('kennt er nur ganz auf und ganz zu, sind es zwei Knöpfe statt eines Bands', () => {
		const html = front(raffstore('a', { neigbar: 'ganz', neigung: null }));
		expect([hat(html, 'aria-label').at(-1), worte(html.slice(html.indexOf('class="lamellen')))]).toEqual(['Lamellen', expect.stringMatching(/^class="lamellen svelte-\w+"> Lamellen unbekannt Auf Zu /)]);
	});
	it('gibt es nur Lamellen und nur ganz auf und ganz zu, können das schon die Knöpfe darüber', () => {
		const funk = jalousie({ neigbar: 'ganz', neigung: null, pos: null });
		expect(worte(front(funk))).toMatch(/^unbekannt Jalousie Auf Stopp Zu Er meldet nicht/);
		// Neben einem, der mehr kann, hat er trotzdem seine Lamellen.
		expect(worte(front(funk, raffstore('a')))).toMatch(/ Zu Lamellen verschieden /);
	});
	it('steht die Tür offen, lässt „Zu“ den Behang davor aus, aber keine Jalousie, die nur Lamellen dreht', () => {
		const kontakt = { name: 'Terrassentür', stand: 'offen' as const, seit: 0 };
		expect([worte(front(raffstore('a', { kontakt }))), worte(front(jalousie({ kontakt })))].map((x) => /„Zu“ lässt/.test(x))).toEqual([true, false]);
	});
	it('hat er nur Lamellen, lässt er sich nicht hochziehen, und zu hören ist nichts von „0 Prozent offen“', () => {
		const html = front(jalousie({ neigung: 40 }));
		expect([hat(html, 'aria-label').slice(0, 1), hat(html, 'role').slice(0, 1), worte(html).slice(0, 25)]).toEqual([['Jalousie, Lamellen 40 Prozent offen'], ['img'], 'Lamellen 40 % Jalousie Au']);
	});
});

describe('Im Grundriss und unter dem Finger', () => {
	const browser = im_browser();
	it('ist ein Raffstore mit offenen Lamellen vor dem Fenster lichter gezeichnet als einer, der zu ist', async () => {
		const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
		const { default: Blatt } = await browser.laden<{ default: Parameters<typeof render>[0] }>('/src/lib/components/Blatt.svelte');
		const bild = (neigung: number | undefined, pos = 0, behang?: Geraet['behang']) => {
			const x = h([rollladen('a', { pos, behang, ...(neigung === undefined ? {} : { neigung }) })], [r('bad')], { etagen: [{ id: 'eg', name: 'Unten', art: 'haus', rang: 0 }], grundriss: { etagen: { eg: { raeume: { bad: { feld: [[0, 0, 4, 3]] } }, tueren: [], moebel: [], fenster: [{ feld: [1, -0.3, 1.4, 0.3], id: 'cover.a' }] } } } });
			return render(Blatt, { props: { blatt: blaetter(x)[0], haus: x, nur_bild: true } } as never).body.replace(/<!--.*?-->/g, '');
		};
		const arten = [undefined, 'vorhang', 'jalousie', 'plissee', 'rollo'] as const;
		for (const pos of [0, 40, 100]) {
			const bilder = arten.map((art) => bild(undefined, pos, art));
			expect(new Set(bilder).size).toBe(pos === 100 ? 1 : arten.length);
		}
		expect(bild(0)).toBe(bild(undefined));
		expect(new Set([bild(0), bild(40), bild(100), bild(undefined, 100)]).size).toBe(4);
	});
	it('geht erst hinaus, wo der Finger loslässt, und nichts, wenn er nur die rollende Seite anhält', () => {
		const quelle = (datei: string) => readFileSync(new URL(`../src/lib/components/${datei}.svelte`, import.meta.url), 'utf8');
		// Was das Band damit macht, steht in band.test.ts.
		expect(quelle('Lamellen')).toMatch(/<Farbband\s[^]*?\stakt=\{Infinity\}\s[^]*?\s\{frei\}\s/);
		expect(quelle('Rolllaeden')).toMatch(/<Lamellen [^\n]*frei=\{\(e\) => e\.pointerType === 'mouse' \|\| !finger\.rollt\(\)\}/);
	});
});

/* ------------------------------------------------------------------ */
/* Am nachgespielten Home Assistant                                     */
/* ------------------------------------------------------------------ */

describe('Vom Tipp bis zum Antrieb', () => {
	gestellte_zeit();
	const [LINKS, RECHTS, JALOUSIE, FUNK] = ['cover.raffstore_links', 'cover.raffstore_rechts', 'cover.jalousie', 'cover.jalousie_funk'];
	let s: Spielhaus;
	let kind: string;
	let key: string;
	const x = (id: string) => haus().geraete[id];
	const post = (body: unknown, kopf?: Record<string, string>) => rufen('POST', '/schalten', { cookies: { hus_sitzung: kind }, body, kopf });
	const api = (body: unknown) => rufen('POST', '/api/v1/schalten', { kopf: { authorization: `Bearer ${key}` }, herkunft: null, body });
	const ging = () => s.aufrufe.map((a) => `${a.service} ${a.ziel.join(' ')}${a.daten.tilt_position === undefined ? '' : ` ${a.daten.tilt_position}`}`);
	const steht = (id: string) => bis(() => !fahrten.vielleicht(id, serverzeit()) && !x(id).faehrt);

	beforeAll(async () => {
		for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		konfig_setzen(konfig_bilden({}));
		await leeren();
		s = await spielhaus({ tempo: 0.02, zeit: 'abend', fremd: true });
		await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
		// Vor dem linken liegt eine Tür, und die steht offen.
		await db.insert(geraet).values({ id: LINKS, angaben: { tuer: 'binary_sensor.badtuer' } });
		await verbinden();
		await bis(() => haus().leitung === 'ja');
		const anna = await person('Anna');
		kind = (await sitzung_anlegen((await person('Ida', { rolle: 'kind' })).id)).id;
		key = (await schluessel_anlegen({ name: 'Skript', bereich: 'haushalt', von: anna.id })).klartext;
		// Wie nach ein paar Minuten: Gleich nach dem Start weiß Hus von keinem Antrieb, ob er steht.
		(fahrten as unknown as { seit: number }).seit = serverzeit() - 600_000;
	});
	afterAll(async () => {
		haus_beenden();
		await s.schliessen();
		konfig_setzen(undefined);
		vi.restoreAllMocks();
	});
	beforeEach(() => void (s.aufrufe.length = 0));

	it('kommt an, was gemeint war, auch über die Schnittstelle, und im Protokoll steht es so wenig wie beim Rollladen', async () => {
		expect([x(LINKS), x(RECHTS)]).toMatchObject([{ pos: 0, neigung: 100, neigbar: 'genau' }, { pos: 0, neigung: 40 }]);
		expect((await post({ id: LINKS, was: 'neigung', wert: 60 })).daten).toEqual({ ok: true, fahrten: {} });
		await bis(() => x(LINKS).neigung === 60);
		expect([x(LINKS).pos, x(LINKS).faehrt]).toEqual([0, null]);
		expect((await api({ id: RECHTS, was: 'neigung', wert: 0 })).daten).toEqual({ ok: true, hinweis: null, ausgelassen: [] });
		await bis(() => x(RECHTS).neigung === 0);
		expect(ging()).toEqual([`set_cover_tilt_position ${LINKS} 60`, `close_cover_tilt ${RECHTS}`]);
		expect(await db.select().from(protokoll)).toEqual([]);
	});
	it('ein Raum auf einmal', async () => {
		expect((await post({ id: 'raum:schlafzimmer', was: 'neigung', wert: 100, ziele: [LINKS, RECHTS] })).status).toBe(200);
		await bis(() => x(LINKS).neigung === 100 && x(RECHTS).neigung === 100);
		expect(ging()).toEqual([`open_cover_tilt ${LINKS}`, `open_cover_tilt ${RECHTS}`]);
		expect((await api({ id: 'raum:kueche', was: 'neigung', wert: 100 })).status).toBe(400);
	});
	it('nur Lamellen: „Zu“, „Auf“ und „Stopp“ gehen an die Aktionen, die der Antrieb hat', async () => {
		expect(x(JALOUSIE)).toMatchObject({ pos: 0, neigung: 100, nur_lamellen: true });
		const r = await post({ id: JALOUSIE, was: 'pos', wert: 0 });
		expect(Object.keys(r.daten.fahrten)).toEqual([JALOUSIE]);
		await bis(() => x(JALOUSIE).faehrt === 'zu');
		expect((await post({ id: JALOUSIE, was: 'stopp' })).status).toBe(200);
		await steht(JALOUSIE);
		expect((await post({ id: JALOUSIE, was: 'neigung', wert: 40 })).status).toBe(200);
		await bis(() => x(JALOUSIE).neigung === 40 && !x(JALOUSIE).faehrt);
		expect((await post({ id: JALOUSIE, was: 'pos', wert: 100 })).status).toBe(200);
		await bis(() => x(JALOUSIE).neigung === 100 && !x(JALOUSIE).faehrt);
		expect(ging()).toEqual([`close_cover_tilt ${JALOUSIE}`, `stop_cover_tilt ${JALOUSIE}`, `set_cover_tilt_position ${JALOUSIE} 20`, `open_cover_tilt ${JALOUSIE}`]);
		// Sie steht: Ein zweites „Stopp“ geht nicht hinaus, manche führe damit los.
		s.aufrufe.length = 0;
		await steht(JALOUSIE);
		expect((await post({ id: JALOUSIE, was: 'stopp' })).status).toBe(200);
		expect(ging()).toEqual([]);
	});
	/** Getippt in diesem Augenblick, angekommen erst jetzt. */
	const zettel = (seite: string, nr: number, getippt: number) => ({ [AUFTRAG_KOPF]: zettel_schreiben({ seite, nr, bis: getippt + GILT_MS }) });
	it('steht die Tür davor offen, bleibt der Behang oben, und die Lamellen drehen sich trotzdem', async () => {
		s.setzen(LINKS, 'open', { current_position: 100 });
		await bis(() => x(LINKS).pos === 100);
		expect(x(LINKS).kontakt?.stand).toBe('offen');
		expect((await post({ id: LINKS, was: 'pos', wert: 0 })).status).toBe(400);
		for (const wert of [40, 0]) expect((await post({ id: LINKS, was: 'neigung', wert })).status, String(wert)).toBe(200);
		expect(ging()).toEqual([`set_cover_tilt_position ${LINKS} 40`, `close_cover_tilt ${LINKS}`]);
		await bis(() => x(LINKS).neigung === 0);
		s.setzen(LINKS, 'closed', { current_position: 0, current_tilt_position: 100 });
		await bis(() => x(LINKS).pos === 0 && x(LINKS).neigung === 100);
	});
	it('ist eine Jalousie angekommen, nimmt sie an, was jemand tippte, während sie noch drehte', async () => {
		expect((await post({ id: JALOUSIE, was: 'neigung', wert: 10 })).status).toBe(200);
		await bis(() => !!x(JALOUSIE).faehrt);
		const getippt = serverzeit();
		await bis(() => !x(JALOUSIE).faehrt && x(JALOUSIE).neigung === 10);
		expect(await post({ id: JALOUSIE, was: 'neigung', wert: 60 }, zettel('badezimmer-ida', 1, getippt))).toMatchObject({ status: 200 });
		await steht(JALOUSIE);
	});
	it('meldet ein Raffstore das Drehen als Fahrt, ist sein Stehenbleiben danach kein „Stopp“', async () => {
		s.setzen(RECHTS, 'open', { current_position: 40, current_tilt_position: 0 });
		await bis(() => x(RECHTS).pos === 40 && x(RECHTS).neigung === 0);
		expect((await post({ id: RECHTS, was: 'neigung', wert: 60 })).status).toBe(200);
		await bis(() => !!x(RECHTS).faehrt);
		const getippt = serverzeit();
		await bis(() => !x(RECHTS).faehrt && x(RECHTS).neigung === 60);
		expect((await post({ id: RECHTS, was: 'neigung', wert: 90 }, zettel('flur-ida', 1, getippt))).status).toBe(200);
		await bis(() => !x(RECHTS).faehrt && x(RECHTS).neigung === 90);
		expect((await post({ id: RECHTS, was: 'pos', wert: 0 }, zettel('flur-ida', 2, getippt))).status, 'auch „Zu“ für den Behang').toBe(200);
		await bis(() => x(RECHTS).pos === 0 && !x(RECHTS).faehrt);
		// Hielt ihn wirklich jemand am Taster an, gilt das weiter.
		expect((await post({ id: RECHTS, was: 'pos', wert: 100 })).status).toBe(200);
		await bis(() => !!x(RECHTS).faehrt);
		const davor = serverzeit();
		s.setzen(RECHTS, 'open', { current_position: 30 });
		await bis(() => !x(RECHTS).faehrt);
		expect((await post({ id: RECHTS, was: 'pos', wert: 100 }, zettel('flur-ida', 3, davor))).status).toBe(409);
	});
	it('die Einstellungen wissen, wo nur Lamellen sind: Dort sperrt eine offene Tür nichts', async () => {
		const { geraete } = await auswahl(false);
		expect([JALOUSIE, FUNK, LINKS, 'cover.garagentor'].map((id) => geraete.find((k) => k.id === id)!.nur_lamellen)).toEqual([true, undefined, undefined, undefined]);
	});
	it('am Funk kennt sie nur ganz auf und ganz zu', async () => {
		expect(x(FUNK)).toMatchObject({ neigung: null, neigbar: 'ganz', weg: false });
		expect((await post({ id: FUNK, was: 'neigung', wert: 50 })).status).toBe(400);
		for (const wert of [100, 0]) expect((await post({ id: FUNK, was: 'neigung', wert })).status).toBe(200);
		expect(ging()).toEqual([`open_cover_tilt ${FUNK}`, `close_cover_tilt ${FUNK}`]);
	});
	it('im Rückblick stehen sie, wie sie damals standen', async () => {
		const jetzt = Math.floor(Date.now() / 1000);
		// Was ein Antrieb kann und wo seine Lamellen offen sind, hebt Home Assistant im Verlauf nicht auf.
		s.verlauf.set(LINKS, [{ s: 'closed', a: { current_position: 0, current_tilt_position: 0 }, lu: jetzt - 40 }, { s: 'closed', a: { current_tilt_position: 100 }, lu: jetzt - 20 }]);
		s.verlauf.set(JALOUSIE, [{ s: 'closed', a: { current_tilt_position: 100 }, lu: jetzt - 40 }, { s: 'open', a: { current_tilt_position: 50 }, lu: jetzt - 20 }]);
		const film = await rueckblick(tag_schluessel(new Date()));
		expect(film.geraete[LINKS].map(([, x]) => x)).toEqual([{ pos: 0, neigung: 0, weg: false }, { pos: 0, neigung: 100, weg: false }]);
		expect(film.geraete[JALOUSIE].map(([, x]) => x), 'in der Mitte offen, und hoch fährt dort nichts').toEqual([{ pos: 0, neigung: 0, weg: false }, { pos: 0, neigung: 100, weg: false }]);
		expect(haus_um(haus(), film, jetzt - 1).geraete[LINKS].neigung).toBe(100);
		// Von einem ohne Lamellen steht dort nichts darüber.
		expect(Object.keys(film.geraete['cover.kueche'][0][1])).toEqual(['pos', 'weg']);
	});
	it('wer nach „Hoch“ und „Stopp“ gleich die Lamellen stellt, hält damit beides nicht auf, auch wenn es erst danach ankommt', async () => {
		const kopf = (nr: number) => ({ [AUFTRAG_KOPF]: zettel_schreiben({ seite: 'schlafzimmer-ida', nr, bis: serverzeit() + GILT_MS }) });
		expect((await post({ id: LINKS, was: 'neigung', wert: 30 }, kopf(12))).status).toBe(200);
		expect((await post({ id: LINKS, was: 'pos', wert: 100 }, kopf(11))).status, 'Hoch, einen Tipp davor').toBe(200);
		expect((await post({ id: LINKS, was: 'neigung', wert: 60 }, kopf(14))).status).toBe(200);
		expect((await post({ id: LINKS, was: 'stopp' }, kopf(13))).status, 'Stopp, einen Tipp davor').toBe(200);
		expect(ging().map((a) => a.split(' ')[0])).toEqual(['set_cover_tilt_position', 'open_cover', 'set_cover_tilt_position', 'stop_cover']);
		// Was davor die Lamellen wollte, gilt nach „Stopp“ aber nicht mehr.
		expect((await post({ id: LINKS, was: 'neigung', wert: 90 }, kopf(10))).status).toBe(409);
		// Und gibt es nur Lamellen, ist es dasselbe wie „Auf“: Da gilt das Jüngere.
		expect((await post({ id: JALOUSIE, was: 'neigung', wert: 40 }, kopf(22))).status).toBe(200);
		expect((await post({ id: JALOUSIE, was: 'pos', wert: 100 }, kopf(21))).status).toBe(409);
	});
});
