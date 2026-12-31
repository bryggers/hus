/**
 * Die Einrichtung als Datei, so kaputt, wie sie nur kommen kann. Entweder lehnt Hus sie mit
 * einem Satz ab und nichts hat sich geändert, oder sie gilt ganz, lässt sich wieder sichern
 * und noch einmal laden, und das Haus steht noch.
 *
 * Und gewürfelte Einrichtungen, die stimmen: Gesichert und wieder geladen kommt dasselbe heraus, egal, was inzwischen da war.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import vorlage from '../werkzeuge/spielhaus.json';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { ablauf, einstellung, geraet, raum, zugang } from '#lib/server/db/schema';
import { ablauf_sichern, einrichtung_ausgeben, einrichtung_laden, einrichtung_zuruecknehmen } from '#lib/server/einrichtung';
import { datei_aus, datei_lesen, inhalt as als_text, stand_aus, zusammenfuehren, type Felder, type Stand } from '#lib/server/einrichtung_pruefen';
import { EingabeFehler } from '#lib/server/fehler';
import { grundriss_fehler } from '#lib/server/grundriss_pruefen';
import { haus, haus_beenden, neu_bauen, verbinden } from '#lib/server/haus';
import { vorschau } from '#lib/server/vorschau';
import { blaetter } from '#lib/grundriss';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rechenzeit, rufen } from './hilfe';
import { durch_liste, nur_null, ohne, wege } from './stellen';
import { AUSGESUCHT, GEDULD, gewuerfelt, type Wuerfel } from './zufall';

const RUNDEN = 250;
let s: Spielhaus;
let keks: Record<string, string>;
const laden = (d: unknown) => einrichtung_laden(JSON.stringify(d));
const inhalt = async () => JSON.stringify(await Promise.all([raum, geraet, ablauf, einstellung].map((t) => db.select().from(t))).then((l) => l.map((x) => (x as object[]).map((y) => JSON.stringify(y)).sort())));

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ tempo: 0.02 });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	keks = { hus_sitzung: (await sitzung_anlegen((await person('Anna')).id)).id };
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
beforeEach(async () => {
	for (const t of [raum, geraet, ablauf, einstellung]) await db.delete(t);
	await neu_bauen();
});

const UNSINN = [null, 0, -1, 1.5, 1e21, 99999999999, true, '', ' ', 'x', 'a\u0000b', '\ud800', 'x'.repeat(5000), '<script>', '__proto__', 'constructor', [], [null], [[]], {}, { x: 1 }, 'light.sofa', 'cover.garagentor', 'tor', 'zu', '30', '{kaputt', '[]', 'null', '{"netz":5}'];
type Knoten = Record<string | number, unknown>;
/** Ein, zwei Stellen der Vorlage durch etwas anderes ersetzt, weggelassen oder verdoppelt. */
function verderben(r: Wuerfel): unknown {
	const d = JSON.parse(JSON.stringify(vorlage)) as Knoten;
	for (let n = r.ganz(1, 3); n > 0; n--) {
		let [ort, tiefe]: [Knoten, number] = [d, 0];
		for (;;) {
			const k = Object.keys(ort);
			if (!k.length) break;
			const wahl = r.eins(k);
			const w = ort[wahl];
			if (w && typeof w === 'object' && (tiefe < 1 || r.mal(0.7))) {
				[ort, tiefe] = [w as Knoten, tiefe + 1];
				continue;
			}
			if (r.mal(0.15)) delete ort[wahl];
			else if (r.mal(0.15)) Object.defineProperty(ort, r.eins(['__proto__', 'constructor', 'neu', '']), { value: r.eins(UNSINN), enumerable: true, configurable: true, writable: true });
			else ort[wahl] = r.eins(UNSINN);
			break;
		}
	}
	return d;
}

describe('Eine verdorbene Datei', () => {
	it('wird ganz abgelehnt oder gilt ganz, und das Haus steht danach noch', { timeout: GEDULD }, async () => {
		let [genommen, abgelehnt] = [0, 0];
		await gewuerfelt(RUNDEN, async (r) => {
			const datei = JSON.stringify(verderben(r));
			const vorher = await inhalt();
			const f = await einrichtung_laden(datei).then(() => null, (e: unknown) => e as Error);
			const wo = f?.message.slice(0, 200);
			if (f) {
				abgelehnt++;
				// Ein Satz für die Person davor, kein Fehler im Server.
				expect(f, wo).toBeInstanceOf(EingabeFehler);
				expect(await inhalt(), wo).toBe(vorher);
				return;
			}
			genommen++;
			expect([haus().leitung, Object.keys(haus().geraete).length > 40, haus().raeume.length > 5], wo).toEqual(['ja', true, true]);
			expect(() => blaetter(haus()), wo).not.toThrow();
			const aus = await einrichtung_ausgeben();
			await laden(aus);
			expect(await einrichtung_ausgeben(), wo).toEqual(aus);
			for (const t of [raum, geraet, ablauf, einstellung]) await db.delete(t);
		});
		if (!AUSGESUCHT) expect(Math.min(genommen, abgelehnt)).toBeGreaterThan(RUNDEN / 20);
	});
	it.each([
		['ein Nullzeichen im Namen', { raeume: { bad: { name: 'Ba\u0000d' } } }],
		['ein Nullzeichen in den Angaben', { geraete: { 'light.bad': { angaben: { lang: 'Li\u0000cht' } } } }],
		['ein halbes Zeichen in einem Punkt', { ablaeufe: [{ id: 'x', name: 'X', entity: 'script.gute_nacht', pruefungen: [{ soll: 'zu', text: 'Tor \ud83d zu', ids: ['cover.garagentor'] }] }] }],
		['ein Nullzeichen als Raum', { raeume: { 'ba\u0000d': {} } }]
	])('%s: Das nimmt Postgres nicht, also sagt Hus es vorher', async (_, d) => {
		await expect(laden(d)).rejects.toBeInstanceOf(EingabeFehler);
	});
	it('zweimal dasselbe Gerät in einem Punkt zählt einmal: Sonst bricht das Blatt ab', async () => {
		await laden({ ablaeufe: [{ id: 'x', name: 'X', entity: 'script.gute_nacht', pruefungen: [{ soll: 'zu', text: 'Zu', ids: ['cover.garagentor', 'cover.garagentor'] }, { soll: 'licht_aus', text: 'Aus', raeume: ['bad', 'bad', 'flur'] }] }] });
		expect((await db.select().from(ablauf))[0].pruefungen).toMatchObject([{ ids: ['cover.garagentor'] }, { raeume: ['bad', 'flur'] }]);
	});
});

/* ---------- Einrichtungen, die stimmen ---------- */

const RAEUME = ['bad', 'flur', 'kueche', 'ida', 'emil', 'garage'];
/** Jedes Feld fehlt, steht da oder soll weg. */
const auswahl = (r: Wuerfel, felder: Record<string, unknown[]>, wie_oft = 0.4) => Object.fromEntries(Object.entries(felder).flatMap(([k, l]) => (r.mal(wie_oft) ? [[k, r.mal(0.15) ? null : r.eins(l)]] : [])));
const feld = (i: number) => ({ feld: [[0.3 + i * 5, 0.3, 4, 4]] });
const BREITEN = [[2, 1], [1, 1, 1], [3, 1, 2], [1, 1, 1, 1]];
/** Von links nach rechts, so viele Felder je Zeile, und was übrig ist, bleibt frei. */
const in_zeilen = (l: string[], breit: number) => Array.from({ length: Math.ceil(l.length / breit) }, (_, z) => Array.from({ length: breit }, (_, s) => l[z * breit + s] ?? '-').join(' '));
/** `neben`: die Spalten neben `etagen`. */
function etagen(r: Wuerfel, neben: unknown): Felder {
	const offen = [...RAEUME];
	const dazu_noch = { moebel: [[], [['sofa', 1, 1, 2, 1]], [['bett', 1, 1, 2, 1], ['regal', 2, 2, 1, 0.4]]], tueren: [[], [{ feld: [1, 0, 1, 0.3] }], [{ feld: [1, 0, 1, 0.3], id: 'binary_sensor.a', auf: 's' }]], seiten: [{ 'cover.a': 'n' }, { 'cover.a': null }], treppen: [[{ feld: [1, 1, 1, 3], nach: 's' }]] };
	return Object.fromEntries(
		['eg', 'og', 'draussen'].flatMap((id): [string, unknown][] => {
			// Wer nur etwas nachträgt, nennt die Räume nicht noch einmal. Ist die Etage neu, lehnt Hus es ab.
			if (r.mal(0.06)) return [[id, auswahl(r, dazu_noch)]];
			const hier = Array.from({ length: r.ganz(0, 3) }, () => offen.splice(r.ganz(0, offen.length - 1), 1)[0]).filter(Boolean);
			if (!hier.length || r.mal(0.2)) return r.mal(0.3) ? [[id, null]] : [];
			if (r.mal(0.4)) {
				const eigene = r.mal(0.4) ? r.eins(BREITEN) : null;
				const zeilen = in_zeilen(hier, ((eigene ?? neben ?? BREITEN[1]) as number[]).length);
				return [[id, { ...(eigene ? { spalten: eigene } : {}), zeilen, ...(r.mal(0.4) ? { hoehen: zeilen.map((_, i) => i + 1) } : {}) }]];
			}
			return [[id, { raeume: Object.fromEntries(hier.map((x, i) => [x, { ...feld(i), ...auswahl(r, { text: [[1, 1, 2, 1]], wand: [0.2], dach: ['quer'] }, 0.2) }])), ...auswahl(r, dazu_noch) }]];
		})
	);
}
/** Eine Datei, die für sich allein gilt: von allem etwas, manches davon `null`. */
function irgendeine(r: Wuerfel): object {
	const lampen = () => Object.fromEntries(['light.a', 'light.b', 'light.c'].flatMap((id) => (r.mal(0.5) ? [[id, r.mal(0.2) ? null : { ort: [r.ganz(0, 9) / 10, 0.5], ...(r.mal(0.4) ? { weite: r.eins([2, 2, 3, null]) } : {}), ...(r.mal(0.3) ? { raum: r.eins(RAEUME) } : {}) }]] : [])));
	const plan = auswahl(r, { wand: [0.3, 0.4], spalten: BREITEN, arten: [{ ida: 'kind' }, { emil: 'kind', bad: 'wanne' }], himmel: [{ norden: 5 }, { norden: 9, wetter: 'weather.a' }, { wetter: null }] }, 0.3);
	return {
		raeume: Object.fromEntries(RAEUME.flatMap((id) => (r.mal(0.4) ? [[id, r.mal(0.1) ? null : auswahl(r, { sichtbar: [true, false], name: ['Oben', 'Unten'], etage: ['eg', 'og'], rang: [1, 2, -3], gross: [true], temperatur: ['sensor.a', 'sensor.b'] })]] : []))),
		geraete: Object.fromEntries(
			(
				[
					['light.a', { lumen: [400, 800], lang: ['Lampe'], leise: [true, false] }, ['licht']],
					['cover.tor', { tuer: ['binary_sensor.a'], form: ['fenster', 'tuer'], lang: ['Tor'] }, ['tor', 'rollladen', 'markise']],
					['lock.a', { tuer: [false, 'binary_sensor.a'], lang: ['Schloss'] }, ['schloss']],
					['switch.pumpe', { laeuft: ['binary_sensor.b'], leistung: ['sensor.w'], programm: ['sensor.p'], fertig_um: ['sensor.f'], wartet: ['sensor.g'], freigabe: [true, false], zweck: ['gaeste', 'abwesend'] }, ['schalter', 'maschine']],
					['media_player.tv', { oben: [true, { von: 20, bis: 2 }, { licht: true }] }, ['tv']],
					['camera.garten', { schalter: ['switch.pumpe'] }, ['kamera']]
				] as const
			).flatMap(([id, angaben, arten]) => (r.mal(0.6) ? [[id, r.mal(0.1) ? null : { ...auswahl(r, { sichtbar: [true, false], name: ['A', 'B'], symbol: ['mond', 'licht'], raum: RAEUME, art: [...arten], rang: [1, 5] }), ...(r.mal(0.7) ? { angaben: r.mal(0.1) ? null : auswahl(r, angaben as never) } : {}) }]] : []))
		),
		ablaeufe: ['nacht', 'los'].flatMap((id) => (r.mal(0.4) ? [{ id, name: `${id}${r.ganz(1, 2)}`, entity: 'script.gute_nacht', ...(r.mal(0.5) ? { von: 20, bis: 4 } : {}), ...(r.mal(0.4) ? { freigabe: r.mal(0.5) } : {}), pruefungen: r.mal(0.5) ? [{ soll: 'zu', text: 'Tor zu', ids: ['cover.tor'], frist: 30 }] : [] }] : [])),
		einstellungen: {
			...auswahl(r, { rollladen_mitte: ['30', 40], ha_namen: ['an', 'aus'], nur_zeigen: [[], ['oeffnen'], ['oeffnen', 'schalter']], wetter: ['weather.a', 'weather.b'], strom: [{ netz: 'sensor.a' }, { sonne: ['sensor.b', 'sensor.c'], haus: 'sensor.d' }, { sonne: 'sensor.b' }, { haus: null }], klingel: [{ entity: 'event.k', bei: 'ring' }, { entity: 'binary_sensor.k' }], muell: [{ entity: 'switch.m', bei: 'off' }], auto: [{ entity: 'sensor.t', name: 'Kombi', preis: 'sensor.p' }, { entity: 'sensor.t', name: 'Kombi', stand: null }, { preis: null }], apps: [{ gross: ['net.example.radio'], klein: [] }] }, 0.3),
			...(r.mal(0.6) ? { grundriss: r.mal(0.1) ? null : { ...plan, etagen: etagen(r, plan.spalten) } } : {}),
			...(r.mal(0.6) ? { leuchten: lampen() } : {}),
			...(r.mal(0.5) ? { licht: Object.fromEntries(['bad', 'flur'].flatMap((id) => (r.mal(0.6) ? [[id, r.mal(0.2) ? null : r.eins([{ ohne: ['light.a'] }, { ohne: null }, { regler: ['light.a', { name: 'Beide', lampen: ['light.b', 'light.c'] }], nebenan: ['ida'] }, { ecken: [{ name: 'Sofa', regler: ['light.a'] }] }])]] : []))) } : {})
		}
	};
}

const LEER = stand_aus({ raum: [], geraet: [], ablauf: [], einstellung: [] });
const dazu = (s: Stand, d: object) => zusammenfuehren(s, datei_lesen(JSON.stringify(d)));
const passt = (s: Stand, d: object): Stand | null => {
	try {
		return dazu(s, d);
	} catch (e) {
		if (e instanceof EingabeFehler) return null;
		throw e;
	}
};
/** Ein Stand, wie er mit der Zeit entsteht: ein paar Dateien nacheinander. Was nicht passt, lehnt Hus ab. */
const stand = (r: Wuerfel) => Array.from({ length: r.ganz(1, 4) }).reduce<Stand>((s) => passt(s, irgendeine(r)) ?? s, LEER);
/** Steht alles aus `teil` so auch in `ganz`? Räume, Geräte und Etagen Feld für Feld, alles andere im Ganzen. */
function steht_darin(teil: Felder, ganz: Felder, tief: number, wo = ''): string[] {
	return Object.entries(teil).flatMap(([k, w]) => (als_text(w) === als_text(ganz?.[k]) ? [] : tief && w && typeof w === 'object' && !Array.isArray(w) ? steht_darin(w as Felder, (ganz?.[k] ?? {}) as Felder, tief - 1, `${wo}/${k}`) : [`${wo}/${k}`]));
}

describe('Eine gewürfelte Einrichtung', () => {
	const NAMEN = { raum: () => undefined, geraet: () => undefined, etage: () => undefined };
	const N = RUNDEN * 4;
	it('gesichert und geladen: leer angefangen dieselbe, auf sich selbst ohne Wirkung, und auf jedem anderen Stand steht danach alles aus der Datei da', { timeout: GEDULD }, async () => {
		let [voll, anders] = [0, 0];
		await gewuerfelt(N, (r) => {
			const [hier, dort] = [stand(r), stand(r)];
			const datei = datei_aus(hier);
			expect(datei_aus(dazu(LEER, datei)), 'leer').toEqual(datei);
			expect(datei_aus(dazu(hier, datei)), 'dieselbe').toEqual(datei);
			// Eine gesicherte Datei lässt sich immer laden, egal, was seitdem dazukam.
			const danach = dazu(dort, datei);
			const { einstellungen, ...rest } = datei_aus(danach);
			const { einstellungen: e, ...r2 } = datei;
			expect(steht_darin({ raeume: r2.raeume, geraete: r2.geraete }, rest as unknown as Felder, 3), 'darin').toEqual([]);
			expect(r2.ablaeufe.filter((a) => !rest.ablaeufe.some((b) => als_text(a) === als_text(b))), 'Abläufe').toEqual([]);
			const { grundriss, leuchten, licht, ...andere } = e as Record<string, Felder>;
			expect([...steht_darin(andere, einstellungen, 0), ...steht_darin({ grundriss: grundriss ?? {} }, einstellungen, 3), ...steht_darin({ leuchten: leuchten ?? {}, licht: licht ?? {} }, einstellungen, 1)].filter((x) => !(x in {}) && x !== ''), 'Einstellungen').toEqual([]);
			if (als_text(datei_aus(danach)) !== als_text(datei_aus(dort))) anders++;
			if (Object.keys(datei.geraete).length > 2 && grundriss) voll++;
		});
		if (!AUSGESUCHT) expect([voll > N / 10, anders > N / 2]).toEqual([true, true]);
	});
	it('die Vorschau sagt genau dann nichts, wenn sich nichts ändert, und nennt nichts doppelt', { timeout: GEDULD }, () =>
		gewuerfelt(N, (r) => {
			const davor = stand(r);
			const danach = passt(davor, irgendeine(r));
			if (!danach) return;
			const { anders, weg } = vorschau(davor, danach, NAMEN);
			const wo = JSON.stringify([anders, weg]);
			expect(anders.length + weg.length > 0, wo).toBe(als_text(datei_aus(davor)) !== als_text(datei_aus(danach)));
			for (const l of [anders, weg]) expect(new Set(l.map((p) => p.titel)).size, wo).toBe(l.length);
			expect([...anders, ...weg].filter((p) => !p.neben || /undefined|\[object|null/.test(p.titel + p.neben)), wo).toEqual([]);
		}));
	it('null an irgendeiner Stelle: Danach steht dasselbe da, als hätte es dort nie gestanden, und die Vorschau nennt es', { timeout: GEDULD }, async () => {
		const text = (s: Stand | null) => (s ? als_text(datei_aus(s)) : 'abgelehnt');
		let geprueft = 0;
		await gewuerfelt(N, (r) => {
			const da = stand(r);
			const datei = datei_aus(da);
			const stellen = wege(datei).filter((w) => w.length > 1 && !durch_liste(w));
			if (!stellen.length) return;
			const weg = r.eins(stellen);
			// Ohne Maße ist ein Raum im Plan keiner.
			if (weg.at(-1) === 'feld') return void expect(passt(da, nur_null(weg)), weg.join(' › ')).toBeNull();
			// Ohne ihre Räume gibt es eine Etage nicht mehr.
			const als = weg[2] === 'etagen' && /^(raeume|zeilen)$/.test(String(weg[4])) && (weg.length === 5 || Object.keys((datei.einstellungen as any).grundriss.etagen[weg[3]].raeume).length === 1) && weg.length < 7 ? weg.slice(0, 4) : weg;
			const [danach, erwartet] = [passt(da, nur_null(weg)), text(passt(LEER, ohne(datei, als) as object))];
			// An einem Gerät geht mit, was allein nicht mehr stimmt, und eine Etage in Zeilen behält ihre Spalten. In einer Datei wäre beides ein Fehler.
			if (erwartet === 'abgelehnt' && (weg[0] === 'geraete' || weg.at(-1) === 'spalten')) return;
			expect(text(danach), weg.join(' › ')).toBe(erwartet);
			// War die Liste schon leer, ändert sich nichts.
			if (danach && text(danach) !== text(da)) expect(vorschau(da, danach, NAMEN).weg, weg.join(' › ')).not.toEqual([]);
			geprueft++;
		});
		if (!AUSGESUCHT) expect(geprueft).toBeGreaterThan(N / 2);
	});
	it('durch die Datenbank: geladen gilt, was gerechnet ist, und zurückgenommen steht wieder da, was vorher war', { timeout: GEDULD }, async () => {
		let zurueck = 0;
		await gewuerfelt(RUNDEN / 5, async (r) => {
			for (const t of [raum, geraet, ablauf, einstellung]) await db.delete(t);
			await laden(datei_aus(stand(r)));
			const davor = await einrichtung_ausgeben();
			const datei = irgendeine(r);
			const gerechnet = passt(dazu(LEER, davor), datei);
			if (!gerechnet) {
				await expect(laden(datei), 'geladen').rejects.toBeInstanceOf(EingabeFehler);
				return;
			}
			const { nr } = await laden(datei);
			// Die Datenbank ordnet die Abläufe.
			const geordnet = (d: ReturnType<typeof datei_aus>) => als_text({ ...d, ablaeufe: d.ablaeufe.toSorted((a, b) => (a.id < b.id ? -1 : 1)) });
			expect(geordnet(await einrichtung_ausgeben()), 'geladen').toBe(geordnet(datei_aus(gerechnet)));
			if (!nr) return;
			expect(await einrichtung_zuruecknehmen(nr)).toEqual({ blieb: 0 });
			expect(await einrichtung_ausgeben(), 'zurück').toEqual(davor);
			zurueck++;
		});
		if (!AUSGESUCHT) expect(zurueck).toBeGreaterThan(RUNDEN / 20);
	});
});

describe('Eine riesige Datei', () => {
	const dauer = async (f: () => unknown) => {
		const ms = rechenzeit();
		await f();
		return ms();
	};
	it('mit Tausenden Räumen im Grundriss hält Hus nicht an: So lange schaltete niemand etwas', async () => {
		const raeume = Object.fromEntries(Array.from({ length: 25_000 }, (_, i) => [`r${i}`, { feld: [[(i % 400) - 200 + 0.1, Math.floor(i / 400) + 0.1, 0.8, 0.8]] }]));
		let fehler: string | null = null;
		expect(await dauer(() => (fehler = grundriss_fehler({ etagen: { eg: { raeume } } })))).toBeLessThan(500);
		expect(fehler).toContain('höchstens');
	});
	it('mit Tausenden Etagen, Räumen, Geräten oder Abläufen auch nicht', async () => {
		const viele = <T>(n: number, f: (i: number) => [string, T]) => Object.fromEntries(Array.from({ length: n }, (_, i) => f(i)));
		for (const d of [
			{ einstellungen: { grundriss: { etagen: viele(5000, (i) => [`e${i}`, { zeilen: [`r${i} - -`] }]) } } },
			{ einstellungen: { grundriss: { arten: viele(30_000, (i) => [`r${i}`, 'bad']) } } },
			{ raeume: viele(30_000, (i) => [`r${i}`, {}]) },
			{ geraete: viele(30_000, (i) => [`light.l${i}`, {}]) },
			{ ablaeufe: Array.from({ length: 10_000 }, (_, i) => ({ id: `a${i}`, name: 'A', entity: 'script.a' })) }
		]) {
			let f: unknown;
			expect(await dauer(() => laden(d).catch((e: unknown) => (f = e))), Object.keys(d)[0]).toBeLessThan(1000);
			expect(f, Object.keys(d)[0]).toBeInstanceOf(EingabeFehler);
		}
	});
	it('von außen kommt sie gar nicht erst an', async () => {
		const datei = new File([`{"raeume":{"bad":{"name":"${'x'.repeat(1_100_000)}"}}}`], 'x.json');
		expect((await rufen('POST', '/einstellungen/geraete', { aktion: 'laden', felder: { datei }, cookies: keks })).status).toBe(400);
	});
});

describe('Eine Datei von früher', () => {
	it('mit dem alten Grundriss sagt, woran es liegt', async () => {
		await expect(laden({ einstellungen: { grundriss: { moebel: { ida: ['bett'] }, schornstein: true } } })).rejects.toThrow('moebel, schornstein kennt Hus nicht');
	});
	it('steht er noch in der Datenbank, lässt sich die Einrichtung trotzdem sichern, auch wenn er gar kein JSON ist', async () => {
		for (const wert of ['{"moebel":{}}', '{kaputt']) {
			await db.insert(einstellung).values({ schluessel: 'grundriss', wert }).onConflictDoUpdate({ target: einstellung.schluessel, set: { wert } });
			const r = await rufen('GET', '/einstellungen/einrichtung', { cookies: keks });
			expect(r.status).toBe(200);
			expect(r.daten.einstellungen.grundriss).toBeTruthy();
		}
	});
});

it('ein Ablauf, der ohne Symbol über die Kommandozeile kam, lässt sich sichern und wieder laden', async () => {
	// Die Tabelle setzt dann ihren alten Vorgabewert ein.
	await db.insert(ablauf).values({ id: 'kurz', name: 'Kurz', titel: 'Kurz', entity: 'script.gute_nacht' });
	await laden(await einrichtung_ausgeben());
	expect((await db.select().from(ablauf))[0].symbol).toBe('mond');
});

describe('Was die App selbst einstellt', () => {
	it('lässt sich als Datei sichern und wieder laden', async () => {
		await db.update((await import('#lib/server/db/schema')).sitzung).set({ bestaetigtAm: new Date() });
		const seite = (aktion: string, felder: Record<string, string>) => rufen('POST', '/einstellungen/geraete', { aktion, felder, cookies: keks });
		// So lang lässt das Feld in der App keinen Namen werden, eine fremde Seite schon.
		expect((await seite('geraet', { id: 'cover.rollladen_1', name: 'n'.repeat(119), tuer: 'sensor.terrassentuer_1', raum: 'kueche' })).status).toBe(200);
		expect((await seite('raum', { id: 'bad', name: `${'n'.repeat(40)}\0${'n'.repeat(119)}` })).status).toBe(200);
		for (const falsch of [{ tuer: 'keine Entity' }, { raum: 'gibt_es_nicht' }] as Record<string, string>[]) expect((await seite('geraet', { id: 'cover.rollladen_1', ...falsch })).status, JSON.stringify(falsch)).toBe(400);
		await ablauf_sichern({ name: 'Ins Bett', entity: 'script.gute_nacht', symbol: 'mond', pruefungen: [] }, async () => undefined);
		await expect(laden(await einrichtung_ausgeben())).resolves.toBeTruthy();
	});
});
