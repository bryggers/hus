/** Den Grundriss in der App ändern, bis in die Datenbank: wer darf, was gesichert wird, was sich zwei gegenseitig nicht nehmen. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { raum, zugang } from '#lib/server/db/schema';
import { einrichtung_ansehen, einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { fuer_die_wand } from '#lib/server/fuer_die_wand';
import { einstellung_lesen, einstellung_setzen } from '#lib/server/einstellung';
import { alle_etagen, haus, haus_beenden, neu_bauen, verbinden } from '#lib/server/haus';
import { blaetter } from '#lib/grundriss';
import type { Haus } from '#lib/haus';
import type { Antwort, Planentwurf } from '#lib/planentwurf.svelte';
import { als_plan, anordnung_aus, daneben, einmitten, festgehalten, herausnehmen, stimmig, tauschen, wand_ziehen } from '#lib/planer';
import { grundriss_fehler } from '#lib/server/grundriss_pruefen';
import { SCHNELLER } from '#lib/umraeumen';
import { im_browser } from './browser';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';
import { wuerfel } from './zufall';

let s: Spielhaus;
let haus_steht = true;
let anna: Record<string, string>;
let ida: Record<string, string>;
const WEG = '/einstellungen/grundriss';
const setzen = (etage: string, plan: unknown, davor: unknown = null, cookies = anna) => rufen('POST', WEG, { aktion: 'setzen', felder: { etage, plan: JSON.stringify(plan), davor: JSON.stringify(davor) }, cookies });
/** „Rückgängig“: Der Plan war schon einmal gesichert. */
const zurueck = (etage: string, plan: unknown, davor: unknown) => rufen('POST', WEG, { aktion: 'setzen', felder: { etage, plan: JSON.stringify(plan), davor: JSON.stringify(davor), zurueck: '1' }, cookies: anna });
const gesichert = async () => JSON.parse((await einstellung_lesen('grundriss')) ?? 'null');
/** Wie aus einer Datei. */
const laden = async (g: unknown) => (await einstellung_setzen('grundriss', JSON.stringify(g)), await neu_bauen());
const blatt = (id: string) => blaetter(haus()).find((b) => b.id === id)!;
const geraten = (id = 'eg') => anordnung_aus(blatt(id))!;

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ tempo: 0.02 });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	anna = { hus_sitzung: (await sitzung_anlegen((await person('Anna')).id)).id };
	ida = { hus_sitzung: (await sitzung_anlegen((await person('Ida', { rolle: 'kind' })).id)).id };
});
afterAll(async () => {
	haus_beenden();
	if (haus_steht) await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
beforeEach(async () => {
	await einstellung_setzen('grundriss', null);
	await db.delete(raum);
	await neu_bauen();
});

describe('Eine Etage', () => {
	it('gesichert steht sie so im Plan, in der Datei und für alle anderen', async () => {
		const [a, b] = Object.keys(geraten());
		const neu = als_plan(tauschen(geraten(), a, b));
		const r = await setzen('eg', neu);
		expect([r.status, r.daten.plan]).toEqual([200, neu]);
		expect(await gesichert()).toEqual({ etagen: { eg: neu } });
		expect(anordnung_aus(blatt('eg'))).toEqual(Object.fromEntries(Object.entries(neu.raeume).map(([id, x]) => [id, x.feld[0]])));
		// Damit fängt an, wer von Hand weitermachen will.
		const datei = await einrichtung_ausgeben();
		expect(datei.einstellungen!.grundriss).toEqual({ etagen: { eg: neu } });
		await einrichtung_laden(JSON.stringify(datei));
		expect(await gesichert()).toEqual({ etagen: { eg: neu } });
	});
	it('wieder raten: Danach ist nichts mehr gesichert', async () => {
		const vorher = geraten();
		const neu = als_plan(vorher);
		await setzen('eg', neu);
		expect((await setzen('eg', null, neu)).status).toBe(200);
		expect([await einstellung_lesen('grundriss'), geraten()]).toEqual([null, vorher]);
	});
	it('die anderen Etagen, der Himmel und die Arten bleiben', async () => {
		const og = als_plan(geraten('og'));
		await einstellung_setzen('grundriss', JSON.stringify({ himmel: { norden: 12 }, arten: { kueche: 'essen' }, etagen: { og } }));
		await neu_bauen();
		const eg = als_plan(geraten());
		await setzen('eg', eg);
		expect(await gesichert()).toEqual({ himmel: { norden: 12 }, arten: { kueche: 'essen' }, etagen: { og, eg } });
		await setzen('eg', null, eg);
		expect(await gesichert()).toEqual({ himmel: { norden: 12 }, arten: { kueche: 'essen' }, etagen: { og } });
	});
	it('hat jemand anders inzwischen etwas verschoben, verschwindet das nicht still', async () => {
		const [a, b, c] = Object.keys(geraten());
		const [erst, dann] = [als_plan(tauschen(geraten(), a, b)), als_plan(tauschen(geraten(), b, c))];
		await setzen('eg', erst);
		const r = await setzen('eg', dann);
		expect([r.status, r.daten.fehler]).toEqual([400, 'Jemand hat den Grundriss gerade an einem anderen Gerät geändert.']);
		expect(await gesichert()).toEqual({ etagen: { eg: erst } });
		// Kam die Antwort nicht an und die Seite schickt dasselbe noch einmal, ist es kein Streit.
		expect((await setzen('eg', erst)).status).toBe(200);
		expect((await setzen('eg', dann, erst)).status).toBe(200);
	});
	it('eine Etage aus der Einrichtungsdatei fasst sie nicht an', async () => {
		const g = { etagen: { eg: { ...als_plan(geraten()), moebel: [] } } };
		await einstellung_setzen('grundriss', JSON.stringify(g));
		await neu_bauen();
		expect((await setzen('eg', als_plan(geraten()), g.etagen.eg)).daten.fehler).toContain('Einrichtungsdatei');
		expect((await setzen('eg', null, g.etagen.eg)).daten.fehler).toContain('Einrichtungsdatei');
		expect(await gesichert()).toEqual(g);
	});
	it('was sich nicht vertragen hat, steht mit Namen da, nicht mit Kennungen', async () => {
		const p = als_plan(geraten());
		const r = await setzen('eg', { raeume: { ...p.raeume, gaeste_wc: p.raeume.kueche } });
		expect(r.daten.fehler).toMatch(/^Grundriss, Unten: „(Küche|Gäste-WC)“ und „(Küche|Gäste-WC)“ überschneiden sich\.$/);
	});
	it('zog ein Raum in Home Assistant um, lässt sich seine alte Etage weiter ändern, und er fällt dort heraus', async () => {
		const davor = als_plan(geraten());
		await setzen('eg', davor);
		await db.insert(raum).values({ id: 'kueche', etage: 'og' });
		await neu_bauen();
		const zu_sehen = geraten();
		expect(zu_sehen).toEqual(herausnehmen(Object.fromEntries(Object.entries(davor.raeume).map(([id, x]) => [id, x.feld[0]])), 'kueche'));
		// Eine Seite, die davon noch nichts weiß, schickt ihn mit.
		const mit = als_plan(wand_ziehen(Object.fromEntries(Object.entries(davor.raeume).map(([id, x]) => [id, x.feld[0]])), 'wohnzimmer', 's', 0.5));
		const r = await setzen('eg', mit, davor);
		expect([r.status, r.daten.fehler]).toEqual([200, undefined]);
		expect(geraten()).toEqual(wand_ziehen(zu_sehen, 'wohnzimmer', 's', 0.5));
		expect(Object.keys((await gesichert()).etagen.eg.raeume)).not.toContain('kueche');
	});
	it('ein Raum, den Home Assistant nicht kennt oder Hus gerade nicht zeigt, übersteht jede Änderung und behält seinen Platz', async () => {
		const abstellkammer = { feld: [[0.3, 20, 3.4, 1.2]] };
		await laden({ etagen: { eg: { raeume: { ...als_plan(geraten()).raeume, abstellkammer } } } });
		const platz = geraten().hwr;
		await db.insert(raum).values({ id: 'hwr', sichtbar: false });
		await neu_bauen();
		const davor = (await gesichert()).etagen.eg;
		expect(Object.keys(geraten()).sort()).toEqual(Object.keys(davor.raeume).sort());
		const r = await setzen('eg', als_plan(wand_ziehen(geraten(), 'wohnzimmer', 'n', -0.3)), davor);
		expect(r.daten.fehler).toBeUndefined();
		expect((await gesichert()).etagen.eg.raeume.abstellkammer).toEqual(abstellkammer);
		await db.delete(raum);
		await neu_bauen();
		expect(geraten().hwr).toEqual(platz);
	});
	it('nimmt jemand den leeren Platz heraus, bringt „Rückgängig“ ihn wieder, sonst kommt nichts Unbekanntes hinein', async () => {
		const mit = { raeume: { ...als_plan(geraten()).raeume, abstellkammer: { feld: [[0.3, 20, 3.4, 1.2]] } } };
		await laden({ etagen: { eg: mit } });
		const ohne = als_plan(herausnehmen(geraten(), 'abstellkammer'));
		expect((await setzen('eg', ohne, mit)).status).toBe(200);
		expect((await setzen('eg', mit, ohne)).daten.fehler).toContain('auf dieser Etage nicht mehr');
		expect((await zurueck('eg', mit, ohne)).status).toBe(200);
		expect(await gesichert()).toEqual({ etagen: { eg: mit } });
	});
	it('„Rückgängig“ bringt auch einen Plan in Zeilen wieder, Wort für Wort', async () => {
		const zeilen = { zeilen: ['kueche flur gaeste_wc', 'kueche flur hwr', 'wohnzimmer wohnzimmer wohnzimmer'], hoehen: [2, 1, 3] };
		await laden({ etagen: { eg: zeilen } });
		const neu = als_plan(wand_ziehen(geraten(), 'kueche', 'o', 0.4));
		expect((await setzen('eg', neu, zeilen)).status).toBe(200);
		expect(await gesichert()).toEqual({ etagen: { eg: neu } });
		expect((await setzen('eg', zeilen, neu)).daten.fehler).toContain('versteht Hus nicht');
		expect((await zurueck('eg', zeilen, neu)).status).toBe(200);
		expect(await gesichert()).toEqual({ etagen: { eg: zeilen } });
	});
	it('ein Plan für eine Etage, die es nicht mehr gibt, sperrt nichts, und die Räume kommen aus ihm heraus', async () => {
		const p = als_plan(geraten());
		await laden({ etagen: { erdgeschoss_alt: { ...p, tueren: [] } } });
		expect((await setzen('eg', p)).daten.fehler).toBeUndefined();
		expect(await gesichert()).toEqual({ etagen: { eg: p } });
		await laden({ etagen: { erdgeschoss_alt: { ...p, tueren: [] } } });
		expect((await rufen('POST', WEG, { aktion: 'etage', felder: { raum: 'kueche', etage: 'og' }, cookies: anna })).daten.fehler).toBeUndefined();
		expect(Object.keys((await gesichert()).etagen.erdgeschoss_alt.raeume)).not.toContain('kueche');
	});
	it('liegt der Plan noch unter „ohne“, gilt er weiter, und mit der nächsten Änderung heißt er wie seine Etage', async () => {
		const p = als_plan(tauschen(geraten(), 'kueche', 'gaeste_wc'));
		await laden({ etagen: { ohne: p } });
		expect(als_plan(geraten())).toEqual(p);
		const neu = als_plan(wand_ziehen(geraten(), 'wohnzimmer', 'n', -0.3));
		expect((await setzen('eg', neu, p)).status).toBe(200);
		expect(await gesichert()).toEqual({ etagen: { eg: neu } });
		// Dann schadet ihm auch ein neuer Raum nicht mehr, ein Umzug genauso wenig.
		await laden({ etagen: { ohne: p } });
		await rufen('POST', WEG, { aktion: 'etage', felder: { raum: 'bad', etage: 'eg' }, cookies: anna });
		expect(Object.keys((await gesichert()).etagen)).toEqual(['eg']);
		expect(geraten().kueche).toEqual(p.raeume.kueche.feld[0]);
	});
	it('was nicht stimmt, bleibt draußen', async () => {
		const ok = als_plan(geraten());
		const id = Object.keys(ok.raeume)[0];
		for (const [etage, plan, text] of [
			['eg', { raeume: { ...ok.raeume, gibt_es_nicht: { feld: [[0, 0, 1, 1]] } } }, 'auf dieser Etage nicht mehr'],
			['eg', { raeume: { ...ok.raeume, [id]: { feld: [[0, 0, 40, 40]] } } }, 'überschneiden sich'],
			['eg', { raeume: { [id]: { feld: [['a', 0, 1, 1]] } } }, 'Liste aus Rechtecken'],
			['eg', { ...ok, seiten: { haustuer: 'oben' } }, 'seiten'],
			['eg', { raeume: {} }, 'raeume'],
			['eg', { zeilen: ['kueche'] }, 'versteht Hus nicht'],
			['eg', [], 'versteht Hus nicht'],
			['eg', 'x', 'versteht Hus nicht'],
			['keller', ok, 'Diese Etage gibt es in Home Assistant nicht mehr'],
			['draussen', ok, 'Diese Etage gibt es in Home Assistant nicht mehr']
		] as const) {
			const r = await setzen(etage, plan);
			expect([r.status, r.daten.fehler], JSON.stringify([etage, plan]).slice(0, 90)).toEqual([400, expect.stringContaining(text)]);
		}
		expect((await rufen('POST', WEG, { aktion: 'setzen', felder: { etage: 'eg', plan: '{' }, cookies: anna })).status).toBe(400);
		expect(await einstellung_lesen('grundriss')).toBeNull();
	});
	it('Kinder kommen nicht heran', async () => {
		for (const r of [
			await setzen('eg', als_plan(geraten()), null, ida),
			await rufen('POST', WEG, { aktion: 'art', felder: { raum: 'kueche', art: 'bad' }, cookies: ida }),
			await rufen('POST', WEG, { aktion: 'etage', felder: { raum: 'kueche', etage: 'og' }, cookies: ida })
		]) expect(r.daten.fehler).toBe('Das dürfen nur die Erwachsenen.');
		expect(await einstellung_lesen('grundriss')).toBeNull();
		expect((await rufen('GET', WEG, { cookies: ida })).status).toBe(303);
	});
});

describe('Ein Raum', () => {
	const art = (id: string, a: string) => rufen('POST', WEG, { aktion: 'art', felder: { raum: id, art: a }, cookies: anna });
	const etage = (id: string, e: string) => rufen('POST', WEG, { aktion: 'etage', felder: { raum: id, etage: e }, cookies: anna });
	const steht_auf = (id: string) => haus().raeume.find((r) => r.id === id)?.etage;
	it('was für ein Zimmer er ist, und wieder nach dem Namen', async () => {
		expect((await art('kueche', 'essen')).status).toBe(200);
		expect(await gesichert()).toEqual({ arten: { kueche: 'essen' } });
		await art('kueche', '');
		expect(await einstellung_lesen('grundriss')).toBeNull();
		for (const [id, a, text] of [['kueche', 'thronsaal', 'Diese Art Zimmer'], ['gibt_es_nicht', 'bad', 'Diesen Raum'], ['__proto__', 'bad', 'Diesen Raum']]) expect((await art(id, a)).daten.fehler).toContain(text);
		expect(await einstellung_lesen('grundriss')).toBeNull();
	});
	it('zieht er auf eine andere Etage, verlässt er den gesicherten Plan der alten', async () => {
		await setzen('eg', als_plan(geraten()));
		expect((await etage('kueche', 'og')).status).toBe(200);
		expect(steht_auf('kueche')).toBe('og');
		expect(Object.keys((await gesichert()).etagen.eg.raeume)).not.toContain('kueche');
		expect(blatt('og').zimmer.some((x) => x.raum?.id === 'kueche')).toBe(true);
		expect(blatt('eg').zimmer.some((x) => x.raum?.id === 'kueche')).toBe(false);
		await etage('kueche', '');
		expect(steht_auf('kueche')).toBe('eg');
	});
	it('auch auf eine, auf der noch keiner liegt, aber auf keine, die es nicht gibt', async () => {
		expect(alle_etagen().map((e) => e.id)).toContain('dach');
		expect((await etage('kueche', 'dach')).status).toBe(200);
		expect(steht_auf('kueche')).toBe('dach');
		expect((await etage('kueche', 'keller')).daten.fehler).toContain('Diese Etage');
		await etage('kueche', '');
		expect(steht_auf('kueche')).toBe('eg');
	});
	it('die Lücke schließt sich, wer genau daneben passt, rückt nach', async () => {
		await setzen('eg', als_plan(geraten()));
		const danach = herausnehmen(geraten(), 'gaeste_wc');
		const r = await etage('gaeste_wc', 'og');
		expect(geraten()).toEqual(danach);
		expect(r.daten.plaene).toEqual({ eg: als_plan(danach), og: null });
	});
	it('zurückgenommen ist alles wie davor, auf beiden Etagen', async () => {
		await setzen('eg', als_plan(geraten()));
		await setzen('og', als_plan(wand_ziehen(geraten('og'), 'bad', 's', 0.4)));
		const [davor, eg, og] = [await gesichert(), geraten(), geraten('og')];
		const { plaene } = (await etage('kueche', 'og')).daten;
		// Oben schiebt inzwischen jemand weiter, dann wäre das weg.
		const nimm = (d: unknown) => rufen('POST', WEG, { aktion: 'etage', felder: { raum: 'kueche', etage: 'eg', plaene: JSON.stringify(davor.etagen), davor: JSON.stringify(d) }, cookies: anna });
		const weiter = als_plan(daneben(geraten('og'), 'kueche', 'bad', 's')!);
		await setzen('og', weiter, plaene.og);
		expect((await nimm(plaene)).daten.fehler).toContain('an einem anderen Gerät');
		expect(steht_auf('kueche')).toBe('og');
		expect((await nimm({ ...plaene, og: weiter })).status).toBe(200);
		expect([await gesichert(), geraten(), geraten('og'), steht_auf('kueche')]).toEqual([davor, eg, og, 'eg']);
	});
	it('wählt jemand die Etage aus Home Assistant, folgt er ihm wieder', async () => {
		for (const [id, auf] of [['kueche', ['og', 'eg']], ['garten', ['eg', 'draussen']], ['garage', ['ohne', 'draussen']]] as const) for (const e of auf) expect((await etage(id, e)).daten.fehler).toBeUndefined();
		expect((await db.select().from(raum)).filter((z) => z.etage !== null)).toEqual([]);
		await etage('kueche', 'og');
		await etage('kueche', '');
		expect((await db.select().from(raum)).filter((z) => z.etage !== null)).toEqual([]);
	});
	it('auf der Seite des Raums steht die Wahl für jeden, auch für den Dachboden, nur nicht, wo die Datei ihn gezeichnet hat', async () => {
		const wahl = async (id: string) => (await rufen('GET', `/einstellungen/raeume/${id}`, { cookies: anna })).daten.etage;
		expect(await wahl('kueche')).toMatchObject({ gewaehlt: '', von_selbst: 'Unten' });
		expect((await wahl('dachboden')).alle.map((e: { name: string }) => e.name)).toEqual(alle_etagen().map((e) => e.name));
		await etage('dachboden', 'og');
		expect(await wahl('dachboden')).toMatchObject({ gewaehlt: 'og', von_selbst: 'Dachboden' });
		await laden({ etagen: { eg: { ...als_plan(geraten()), tueren: [] } } });
		expect(await wahl('kueche')).toBeNull();
		expect(await wahl('bad')).not.toBeNull();
		await db.insert(raum).values({ id: 'bad', sichtbar: false });
		await neu_bauen();
		expect(await wahl('bad')).toBeNull();
	});
	it('steht er im Plan aus der Datei, bleibt er dort', async () => {
		await einstellung_setzen('grundriss', JSON.stringify({ etagen: { eg: { ...als_plan(geraten()), tueren: [] } } }));
		await neu_bauen();
		expect((await etage('kueche', 'og')).daten.fehler).toContain('Einrichtungsdatei');
		expect(steht_auf('kueche')).toBe('eg');
	});
});

describe('Eine Datei, die nur Möbel nennt,', () => {
	const MOEBEL = JSON.stringify({ einstellungen: { grundriss: { etagen: { eg: { moebel: [['sofa', 1, 1, 2, 0.9, 'n']] } } } } });
	const treppen = (id: string) => blatt(id).zimmer.flatMap((x) => x.treppen).length;
	it('holt keinen Raum zurück, der inzwischen woanders liegt, und sagt, dass die Treppen gehen', async () => {
		await setzen('eg', als_plan(geraten()));
		await db.insert(raum).values({ id: 'kueche', etage: 'og' });
		await neu_bauen();
		const vorher = geraten();
		expect([Object.keys(vorher).includes('kueche'), treppen('eg'), treppen('og')]).toEqual([false, 1, 1]);
		const v = await einrichtung_ansehen(MOEBEL);
		expect(v.weg.filter((x) => x.neben.includes('Treppe')).map((x) => x.titel)).toEqual([`Grundriss ${blatt('eg').name}`, `Grundriss ${blatt('og').name}`]);
		await einrichtung_laden(MOEBEL);
		expect(geraten()).toEqual(vorher);
		expect(blatt('og').zimmer.some((x) => x.id === 'kueche')).toBe(true);
		expect([treppen('eg'), treppen('og')]).toEqual([0, 0]);
	});
	it('Stellt sie ihn selbst hierher, steht er da', async () => {
		await setzen('eg', als_plan(geraten()));
		await db.insert(raum).values({ id: 'kueche', etage: 'og' });
		await neu_bauen();
		await einrichtung_laden(JSON.stringify({ einstellungen: { grundriss: { etagen: { eg: { raeume: { flur: { feld: [[16, 0, 3.85, 3]] }, kueche: { feld: [[20, 0, 3, 3]] } }, moebel: [] } } } } }));
		expect([blatt('eg'), blatt('og')].map((b) => b.zimmer.some((x) => x.id === 'kueche'))).toEqual([true, false]);
	});
});

describe('An der Wand steht derselbe Plan wie in der App', () => {
	const bild = (h: Haus, id: string) => blaetter(h).find((b) => b.id === id)!.zimmer.map((z) => [z.id, !!z.raum, z.feld]);
	const gleich = (id = 'eg') => expect(bild(fuer_die_wand(haus()), id)).toEqual(bild(haus(), id));
	it('auch unter dem alten Namen der Etage', async () => {
		await laden({ etagen: { frueher: als_plan(tauschen(geraten(), 'kueche', 'wohnzimmer')) } });
		gleich();
	});
	it('auch wenn ein Raum daraus nach draußen zog', async () => {
		await setzen('eg', als_plan(geraten()));
		await db.insert(raum).values({ id: 'hwr', etage: 'draussen' });
		await neu_bauen();
		gleich();
	});
});

describe('Der Editor am Server', () => {
	const browser = im_browser();
	let Klasse: typeof Planentwurf;
	beforeAll(async () => void ({ Planentwurf: Klasse } = await browser.laden<{ Planentwurf: typeof Planentwurf }>('/src/lib/planentwurf.svelte.ts')));
	/** Eine offene Seite. Was am Haus geschieht, erfährt sie erst mit `sagt`. */
	function seite() {
		let hier = structuredClone(haus());
		const meldungen: string[] = [];
		let unterwegs = 0;
		const sagt = () => (hier = structuredClone(haus()));
		const e = new Klasse({
			haus: () => hier,
			etagen: alle_etagen,
			melden: (t) => void meldungen.push(t),
			nachladen: async () => void sagt(),
			senden: async (aktion, felder): Promise<Antwort> => {
				unterwegs++;
				const r = await rufen('POST', WEG, { aktion, felder, cookies: anna });
				unterwegs--;
				return r.status === 200 ? { ok: true, daten: JSON.parse(JSON.stringify(r.daten)) } : { ok: false, fehler: r.daten.fehler };
			}
		});
		return { e, meldungen, sagt, ruht: () => bis(async () => (await new Promise((f) => setTimeout(f)), !unterwegs)) };
	}
	const zu_sehen = (h: Haus) => blaetter(h).map((b) => [b.id, b.zimmer.map((x) => [x.id, !!x.raum, x.feld, x.oeffnungen.map((o) => [o.id, o.feld]), x.treppen.map((t) => t.feld)])]);
	const pruefen = (h: Haus, wo: string) => {
		const da = blaetter(h).flatMap((b) => b.zimmer.flatMap((x) => x.raum?.id ?? []));
		expect(da.sort(), wo).toEqual(h.raeume.map((x) => x.id).sort());
		expect(h.grundriss && grundriss_fehler(h.grundriss), wo).toBeNull();
	};
	/** Irgendetwas im Editor, wie es Finger und Karte tun. */
	function handgriff(e: Planentwurf, { eins, zahl, mal }: ReturnType<typeof wuerfel>) {
		if (mal(0.2)) return e.umziehen(eins(e.haus.raeume).id, eins(alle_etagen()).id);
		const b = eins(blaetter(e.haus).filter((x) => x.id !== 'draussen'));
		if (mal(0.1)) return e.setzen(b.id, null);
		const p = anordnung_aus(b)!;
		const [a, c, s] = [eins(Object.keys(p)), eins(Object.keys(p)), eins(['n', 'o', 's', 'w'] as const)];
		const neu = mal(0.5) ? wand_ziehen(p, a, s, zahl() * 3 - 1.5) : a === c ? null : mal(0.5) ? tauschen(p, a, c) : daneben(p, a, c, s);
		if (!neu) return;
		expect(stimmig(neu)).toBe(true);
		e.setzen(b.id, als_plan(einmitten(neu), festgehalten(b)));
	}
	it('jeder Handgriff wird genau so gesichert, wie er dasteht, und alle zusammen zurückgenommen ergeben den Anfang', async () => {
		for (let start = 1; start <= 5; start++) {
			const r = wuerfel(start);
			await einstellung_setzen('grundriss', start % 2 ? null : JSON.stringify({ etagen: { eg: { zeilen: ['kueche flur hwr', 'kueche flur gaeste_wc', 'wohnzimmer wohnzimmer wohnzimmer'], hoehen: [1, 1, 2] }, og: { raeume: { ...als_plan(geraten('og')).raeume, weg: { feld: [[0.3, 20, 3, 2]] } } } } }));
			await db.delete(raum);
			await neu_bauen();
			const [anfang, bild] = [await gesichert(), zu_sehen(haus())];
			const s = seite();
			let n = 0;
			for (let i = 0; i < 14; i++) {
				handgriff(s.e, r);
				// Manchmal kommt der nächste, ehe der davor durch ist.
				if (r.mal(0.6)) await s.ruht();
				if (r.mal(0.6)) s.sagt(), s.e.nachsehen();
				pruefen(s.e.haus, `Start ${start}, Handgriff ${i}`);
				n = Math.max(n, s.e.schritte.length);
			}
			await s.ruht();
			expect(zu_sehen(haus()), `Start ${start}`).toEqual(zu_sehen(s.e.haus));
			expect([s.meldungen, n > 3], `Start ${start}`).toEqual([[], true]);
			while (s.e.zuruecknehmen()) if (r.mal(0.5)) await s.ruht();
			await s.ruht();
			expect([s.meldungen, await gesichert(), zu_sehen(haus())], `Start ${start}`).toEqual([[], anfang, bild]);
			expect((await db.select().from(raum)).filter((z) => z.etage !== null)).toEqual([]);
		}
	});
	it('zwei Seiten zugleich, und dazwischen ändert sich das Haus: Niemand überschreibt still den anderen, am Ende sehen beide, was gesichert ist', async () => {
		for (let start = 1; start <= 5; start++) {
			const r = wuerfel(100 + start);
			await einstellung_setzen('grundriss', null);
			await db.delete(raum);
			await neu_bauen();
			const seiten = [seite(), seite()];
			for (let i = 0; i < 16; i++) {
				const wo = `Start ${start}, Schritt ${i}`;
				if (r.mal(0.25)) {
					const [id, sichtbar] = [r.eins(['hwr', 'keller', 'bad', 'ida']), r.mal(0.5)];
					await db.insert(raum).values({ id, sichtbar }).onConflictDoUpdate({ target: raum.id, set: { sichtbar } });
					await neu_bauen();
				} else handgriff(r.eins(seiten).e, r);
				if (r.mal(0.5)) for (const s of seiten) await s.ruht();
				for (const s of seiten) {
					if (r.mal(0.6)) s.sagt(), s.e.nachsehen();
					pruefen(s.e.haus, wo);
				}
			}
			for (const s of seiten) await s.ruht();
			for (const s of seiten) {
				s.sagt();
				s.e.nachsehen();
				expect(zu_sehen(s.e.haus), `Start ${start}`).toEqual(zu_sehen(haus()));
				for (const m of s.meldungen) expect(m).toMatch(new RegExp(`^(${SCHNELLER}|Einen dieser Räume gibt es auf dieser Etage nicht mehr\\.|Diesen Raum gibt es in Home Assistant nicht mehr\\.|Diese Etage gibt es in Home Assistant nicht mehr\\.) Es gilt wieder, was gesichert war\\.$`));
			}
			pruefen(haus(), `Start ${start}`);
		}
	});
	/** Danach steht das Spielhaus nicht mehr. Deshalb der letzte. */
	const ohne_verbindung = async () => {
		haus_steht = false;
		s.abreissen();
		await s.schliessen();
		await bis(() => haus().leitung !== 'ja');
	};
	it('nimmt jemand ohne Verbindung zu Home Assistant einen Umzug zurück, steht der Raum wieder da, und die Schritte davor bleiben', async () => {
		await ohne_verbindung();
		const x = seite();
		const weiter = async () => (await x.ruht(), x.sagt(), x.e.nachsehen());
		x.e.setzen('eg', als_plan(einmitten(tauschen(anordnung_aus(blaetter(x.e.haus).find((b) => b.id === 'eg')!)!, 'kueche', 'hwr'))));
		await weiter();
		const vorher = zu_sehen(x.e.haus);
		x.e.umziehen('kueche', 'og');
		await weiter();
		expect(x.e.zuruecknehmen()).toBe('eg');
		await weiter();
		expect([zu_sehen(x.e.haus), x.e.schritte.length]).toEqual([vorher, 1]);
		x.e.zuruecknehmen();
		await weiter();
		expect([await gesichert(), x.e.schritte.length, x.meldungen]).toEqual([null, 0, []]);
	});
});
