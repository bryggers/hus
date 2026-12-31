/** Den Grundriss zurechtrücken: Nach jedem Handgriff steht das Haus noch, lückenlos und ohne Überschneidung. */
import { describe, expect, it } from 'vitest';
import { huelle, z, type Himmel, type Rechteck } from '#lib/flaechen';
import { blaetter, type Grundriss } from '#lib/grundriss';
import { absetzen, aenderbar, als_plan, anbau, anordnung_aus, aussen, daneben, einmitten, festgehalten, gerutscht, gezeichnet, herausnehmen, in_ruhe, liegt_aussen, messen, nachbarn, SCHMALSTE, stimmig, tauschen, waende_aussen, wand_ziehen, wandstueck, WAND, ziel_bei, zimmer_bei, ZIMMERARTEN, zu_sichern, type Anordnung } from '#lib/planer';
import type { Etage, Haus, Raum } from '#lib/haus';
import { ARTEN } from '#lib/moebel';
import { eingesetzt, plan_von, umgezogen } from '#lib/umraeumen';
import { grundriss_fehler } from '#lib/server/grundriss_pruefen';
import { g, h, r } from './hilfe';
import { AUSGESUCHT, GEDULD, gewuerfelt } from './zufall';

/** Links Küche über Bad, in der Mitte der Flur, rechts ein langes Wohnzimmer. */
const HAUS: Anordnung = { kueche: [0.3, 0.3, 3, 3], bad: [0.3, 3.45, 3, 2], flur: [3.45, 0.3, 1.5, 5.15], wohnen: [5.1, 0.3, 4, 5.15] };
const flaeche = (p: Anordnung) => Object.values(p).reduce((n, [, , b, t]) => n + b * t, 0);
/** Was innen weder Zimmer noch Wand ist. */
const luecke = (p: Anordnung) => {
	const [x, y, b, t] = huelle(Object.values(p));
	let leer = 0;
	for (let i = 0.05; i < b; i += 0.1) for (let j = 0.05; j < t; j += 0.1) if (!Object.values(p).some(([a, c, d, e]) => x + i > a - 0.09 && x + i < a + d + 0.09 && y + j > c - 0.09 && y + j < c + e + 0.09)) leer++;
	return leer / 100;
};

it('Im Editor ist das Haus in Ruhe: Ein offenes Fenster und ein halber Rollladen lenken nur ab', () => {
	const h_offen = h([g('binary_sensor.f', 'oeffnung', { stand: 'offen' }), g('cover.t', 'tor', { stand: null, vermutet: 'unbekannt' }), g('cover.r', 'rollladen', { pos: 30 }), g('light.l', 'licht', { an: true })]);
	const ruhig = in_ruhe(h_offen);
	expect(Object.values(ruhig.geraete).map((x) => [x.stand, x.pos, x.an])).toEqual([['zu', undefined, undefined], ['zu', undefined, undefined], [undefined, 100, undefined], [undefined, undefined, true]]);
	expect([ruhig.himmel, h_offen.geraete['binary_sensor.f'].stand]).toEqual([null, 'offen']);
});

describe('Eine Wand ziehen', () => {
	it('was der eine bekommt, verliert der andere', () => {
		const p = wand_ziehen(HAUS, 'kueche', 's', 0.5);
		expect([p.kueche, p.bad]).toEqual([[0.3, 0.3, 3, 3.5], [0.3, 3.95, 3, 1.5]]);
		expect([p.flur, p.wohnen]).toEqual([HAUS.flur, HAUS.wohnen]);
	});
	it('grenzt drüben ein langes Zimmer an zwei, gehen beide mit', () => {
		expect(wandstueck(HAUS, 'kueche', 'o')).toEqual({ hier: ['kueche', 'bad'], drueben: ['flur'] });
		const p = wand_ziehen(HAUS, 'kueche', 'o', 0.3);
		expect([p.kueche[2], p.bad[2], p.flur]).toEqual([3.3, 3.3, [3.75, 0.3, 1.2, 5.15]]);
	});
	it('die Außenwand bleibt gerade', () => {
		const p = wand_ziehen(HAUS, 'kueche', 'w', -1);
		expect([p.kueche, p.bad]).toEqual([[-0.7, 0.3, 4, 3], [-0.7, 3.45, 4, 2]]);
		const tiefer = wand_ziehen(HAUS, 'flur', 's', 1);
		expect([tiefer.bad[3], tiefer.flur[3], tiefer.wohnen[3], tiefer.kueche]).toEqual([3, 6.15, 6.15, HAUS.kueche]);
	});
	it('schmaler als neunzig Zentimeter wird keins', () => {
		expect(wand_ziehen(HAUS, 'kueche', 'o', 5).flur[2]).toBe(SCHMALSTE);
		expect(wand_ziehen(HAUS, 'kueche', 'o', -9).kueche[2]).toBe(SCHMALSTE);
	});
	it('auch dann nicht, wenn die Wände nicht genau in einer Flucht stehen', () => {
		expect(wand_ziehen({ kueche: [0.3, 0.3, 3, 3], bad: [3.45, 0.25, 3, 1.5] }, 'kueche', 'n', 2)).toEqual({ kueche: [0.3, 0.85, 3, 2.45], bad: [3.45, 0.85, 3, SCHMALSTE] });
		expect(wand_ziehen({ kueche: [0.3, 0.3, 3, 3], bad: [3.4, 0.3, 1.5, 1.5], wc: [3.5, 1.95, 1.4, 1.35] }, 'kueche', 'o', 2).wc[2]).toBe(SCHMALSTE);
	});
	it('rastet ein, wo schon eine Wand steht', () => {
		const p = { a: [0, 0, 3, 3], b: [3.15, 0, 3, 3], c: [0, 3.15, 2.5, 3], d: [2.65, 3.15, 3.5, 3] } as Anordnung;
		expect(wand_ziehen(p, 'a', 'o', -0.42).a[2]).toBe(2.5);
		expect(wand_ziehen(p, 'a', 'o', -0.2).a[2]).toBe(2.8);
	});
	it('eine Lücke füllt sie bis zum nächsten Zimmer', () => {
		const p = { a: [0, 0, 2, 3], b: [5, 0, 2, 3] } as Anordnung;
		expect(wand_ziehen(p, 'a', 'o', 9).a).toEqual([0, 0, 4.85, 3]);
	});
	it('auch der Nachbar, der dabei wächst, läuft in kein drittes Zimmer', () => {
		// Hinter der Wand von a liegt b, länger als a. Unter a liegt c, etwas schmaler.
		const p = { a: [0.3, 0.3, 3, 3], b: [3.45, 0.3, 3, 5.9], c: [0.3, 4.2, 2.5, 2] } as Anordnung;
		const q = wand_ziehen(p, 'a', 'o', -1.5);
		expect([q.a, q.b, q.c]).toEqual([[0.3, 0.3, 2.5, 3], [2.95, 0.3, 3.5, 5.9], p.c]);
		expect(stimmig(wand_ziehen(p, 'b', 'w', -1.5))).toBe(true);
	});
});

describe('Genaue Maße', () => {
	it('es bewegt sich die Wand zum Nachbarn, nicht die Außenwand', () => {
		const p = messen(HAUS, 'wohnen', 'breite', 4.4);
		expect([p.wohnen, p.flur[2]]).toEqual([[4.7, 0.3, 4.4, 5.15], 1.1]);
	});
	it('ist innen kein Platz mehr, gibt die Außenwand nach', () => {
		const p = messen(HAUS, 'wohnen', 'breite', 6);
		expect([p.wohnen[2], p.flur[2], stimmig(p)]).toEqual([6, SCHMALSTE, true]);
	});
	it('stimmt es schon, bleibt alles, wie es ist', () => {
		expect(messen(HAUS, 'wohnen', 'breite', 4)).toBe(HAUS);
	});
	it('was jemand tippt, gilt auf den Zentimeter, auch wenn die Wände krumm stehen', () => {
		for (const n of [4.38, 3.47, 3.62, 4.01]) expect(messen(HAUS, 'wohnen', 'breite', n).wohnen[2]).toBeCloseTo(n, 6);
		expect(messen(HAUS, 'wohnen', 'breite', 4.3849).wohnen[2]).toBeCloseTo(4.38, 6);
		const krumm = { a: [0.3, 0.3, 3.4, 2.456], b: [0.3, 2.906, 3.4, 3.127] } as Anordnung;
		for (const n of [1.81, 2.46, 2.47]) expect(messen(krumm, 'a', 'tiefe', n).a[3]).toBeCloseTo(n, 6);
		// Mit dem Finger bleibt es bei fünf Zentimetern.
		expect(wand_ziehen(HAUS, 'flur', 'o', 0.38).flur[2]).toBe(1.9);
	});
});

describe('Umräumen', () => {
	it('tauschen: Jedes nimmt den Platz des anderen', () => {
		expect(tauschen(HAUS, 'bad', 'wohnen')).toEqual({ ...HAUS, bad: HAUS.wohnen, wohnen: HAUS.bad });
	});
	it('geht eins weg, rückt nach, wer genau daneben passt', () => {
		expect(herausnehmen(HAUS, 'bad').kueche).toEqual([0.3, 0.3, 3, 5.15]);
		expect(herausnehmen(HAUS, 'flur').kueche).toEqual([0.3, 0.3, 4.65, 3]);
	});
	it('daneben: Das Ziel macht Platz, an der Seite, an der jemand losgelassen hat', () => {
		const p = daneben(HAUS, 'bad', 'wohnen', 'n')!;
		expect(p.bad[1]).toBe(0.3);
		expect(p.wohnen[1]).toBe(z(p.bad[1] + p.bad[3] + WAND));
		expect([p.bad[0], p.bad[2], p.wohnen[2]]).toEqual([5.1, 4, 4]);
		expect([stimmig(p), luecke(p)]).toEqual([true, 0]);
	});
	it('ist dort kein Platz für zwei, geht es nicht', () => {
		expect(daneben(HAUS, 'bad', 'flur', 'w')).toBeNull();
	});
	it('auch bei krummen Maßen bleiben für beide mindestens neunzig Zentimeter', () => {
		const p = daneben({ kueche: [0.3, 0.3, 3.55, 2.377], flur: [4, 0.3, 2.05, 9.15] }, 'flur', 'kueche', 's')!;
		expect([p.kueche[3], p.flur[3]]).toEqual([SCHMALSTE, 1.327]);
	});
	it('außen angebaut behält es seine Größe und liegt an der Wand', () => {
		const p = anbau(HAUS, 'bad', [11, 1.4])!;
		expect(p.bad).toEqual([z(9.1 + WAND), 0.3, 3, 2]);
		expect(nachbarn(p, 'bad', 'w')).toEqual(['wohnen']);
	});
	it('mitten im Haus ist kein Anbau', () => {
		expect(anbau(HAUS, 'bad', [4, 2])).toBeNull();
	});
	it('ohne Ziehen geht es an jede Seite des Hauses, möglichst auf der Höhe, auf der es schon lag', () => {
		for (const s of ['n', 'o', 's', 'w'] as const) for (const id of Object.keys(HAUS)) {
			const p = aussen(HAUS, id, s)!;
			expect(stimmig(p), `${id} ${s}`).toBe(true);
			const { [id]: hier, ...rest } = p;
			const [[x, y, b, t], [hx, hy, hb, ht]] = [hier, huelle(Object.values(rest))];
			expect({ n: y + t < hy, o: x > hx + hb, s: y > hy + ht, w: x + b < hx }[s], `${id} ${s}`).toBe(true);
		}
		expect(aussen(HAUS, 'bad', 'o')!.bad).toEqual([9.25, 3.45, 3, 2]);
		expect(aussen({ a: [0, 0, 3, 3] }, 'a', 'o')).toBeNull();
	});
	it('liegt es dort schon, steht es fest, und von da geht es an jede andere Seite, ohne dass deshalb ein anderes wächst', () => {
		const SEITEN = ['n', 'o', 's', 'w'] as const;
		const wo = (p: Anordnung, id: string) => SEITEN.filter((s) => liegt_aussen(p, id, s));
		const andere = ({ ...p }: Anordnung, id: string) => (delete p[id], p);
		expect(Object.keys(HAUS).map((id) => wo(HAUS, id))).toEqual([[], [], [], ['o']]);
		for (const s of SEITEN) for (const id of Object.keys(HAUS)) {
			const p = aussen(HAUS, id, s)!;
			expect(wo(p, id), `${id} ${s}`).toEqual([s]);
			for (const t of SEITEN) expect(andere(aussen(p, id, t)!, id), `${id} von ${s} nach ${t}`).toEqual(andere(p, id));
		}
		expect(wo({ a: [0, 0, 3, 3] }, 'a')).toEqual([]);
	});
	it('ragt es über das Haus hinaus, hinterlässt es keine Lücke', () => {
		const p = aussen(HAUS, 'kueche', 'n')!;
		const { kueche: _, ...haus } = p;
		expect(herausnehmen(p, 'kueche')).toEqual(haus);
		// Wieder hineingesetzt, ist das Haus so groß wie zuvor.
		expect(huelle(Object.values(daneben(p, 'kueche', 'bad', 'n')!))).toEqual(huelle(Object.values(HAUS)));
		// So lang wie das ganze Haus: Es bleibt ein Rechteck, wenn der Flur nachrückt.
		expect(herausnehmen(HAUS, 'wohnen').flur).toEqual([3.45, 0.3, 5.65, 5.15]);
	});
	it('wohin es ginge, sagt die Stelle unter dem Finger', () => {
		expect(ziel_bei(HAUS, 'bad', [7, 2.8])).toEqual({ art: 'tauschen', mit: 'wohnen' });
		expect(ziel_bei(HAUS, 'bad', [7, 0.5])).toEqual({ art: 'daneben', an: 'wohnen', seite: 'n' });
		expect(ziel_bei(HAUS, 'bad', [8.9, 2.8])).toEqual({ art: 'daneben', an: 'wohnen', seite: 'o' });
		expect(ziel_bei(HAUS, 'bad', [12, 2])).toEqual({ art: 'anbau' });
		// Am schmalen Flur ist seitlich kein Platz für zwei: Dort tauschen sie.
		expect(ziel_bei(HAUS, 'bad', [3.5, 2.8])).toEqual({ art: 'tauschen', mit: 'flur' });
	});
	it('welches Zimmer unter dem Finger liegt, ohne die Wand oder mit', () => {
		expect([[1, 1], [4.9, 5.4], [5.2, 5.4]].map((x) => zimmer_bei(HAUS, x as [number, number]))).toEqual(['kueche', 'flur', 'wohnen']);
		expect([[3.36, 1], [1, 3.36], [0.2, 1], [12, 1]].map((x) => zimmer_bei(HAUS, x as [number, number]))).toEqual([null, null, null, null]);
		expect([[3.36, 1], [3.42, 1], [0.24, 1], [0.2, 1]].map((x) => zimmer_bei(HAUS, x as [number, number], WAND / 2))).toEqual(['kueche', 'flur', 'kueche', null]);
	});
	it('das Haus fängt immer oben links an derselben Ecke an', () => {
		const p = einmitten(wand_ziehen(HAUS, 'kueche', 'w', -1));
		expect(huelle(Object.values(p)).slice(0, 2)).toEqual([0.3, 0.3]);
		expect(huelle(Object.values(einmitten(HAUS, [0, -2]))).slice(0, 2)).toEqual([0, -2]);
	});
	it('wie weit es dabei auf dem Blatt rutscht, sagen die Zimmer, an denen niemand etwas tat', () => {
		expect(gerutscht(HAUS, tauschen(HAUS, 'bad', 'wohnen'))).toEqual([0, 0]);
		const links = einmitten(anbau(HAUS, 'bad', [-1, 1.4])!);
		expect(gerutscht(HAUS, links)).toEqual([3.15, 0]);
		expect(gerutscht(links, HAUS)).toEqual([-3.15, 0]);
		expect(gerutscht(HAUS, { neu: [0, 0, 1, 1] })).toEqual([0, 0]);
	});
});

describe('Vom Plan hierher und zurück', () => {
	const EG = { id: 'eg', name: 'EG', art: 'haus', rang: 0 } as const;
	const raeume = Object.keys(HAUS).map((id, i) => r(id, { etage: 'eg', rang: i }));
	const blatt = (grundriss: Parameters<typeof aenderbar>[0], l = raeume) => blaetter(h([], l, { etagen: [EG], grundriss }))[0];
	it('gesichert und wieder gelesen ist es dieselbe Anordnung', () => {
		const plan = { etagen: { eg: als_plan(HAUS) } };
		expect(grundriss_fehler(plan)).toBeNull();
		expect(anordnung_aus(blatt(plan))).toEqual(HAUS);
		expect(aenderbar(plan, blatt(plan))).toBe(true);
	});
	it('auch, was Hus geraten hat, lässt sich zurechtrücken', () => {
		expect(Object.keys(anordnung_aus(blatt(null))!).sort()).toEqual(Object.keys(HAUS).sort());
		expect(aenderbar(null, blatt(null))).toBe(true);
	});
	it('was der Plan nennt und Hus gerade nicht zeigt, bleibt darin und rückt mit', () => {
		const plan = { etagen: { eg: als_plan({ ...HAUS, abstellkammer: [0.3, 5.6, 8.8, 1.2] }) } };
		const p = anordnung_aus(blatt(plan))!;
		expect(p.abstellkammer).toEqual([0.3, 5.6, 8.8, 1.2]);
		expect(wand_ziehen(p, 'wohnen', 's', 0.5).abstellkammer).toEqual([0.3, 5.9, 8.8, SCHMALSTE]);
		// Ohne einen einzigen Raum ist nichts zurechtzurücken.
		expect(anordnung_aus({ ...blatt(plan), zimmer: blatt(plan).zimmer.filter((x) => !x.raum) })).toBeNull();
	});
	it('nennt die Einrichtung mehr als Zimmer, fasst Hus sie nicht an', () => {
		const mit = (dazu: object, am_raum: object = {}) => ({ etagen: { eg: { raeume: Object.fromEntries(Object.entries(HAUS).map(([id, f]) => [id, { feld: [f], ...am_raum }])), ...dazu } } });
		for (const g of [mit({ tueren: [] }), mit({ moebel: [] }), mit({ leer: [] }), mit({}, { wand: 0.2 })]) expect([gezeichnet(g, 'eg'), aenderbar(g, blatt(g))]).toEqual([true, false]);
		for (const g of [mit({}), mit({ seiten: { haustuer: 'n' } }), { etagen: { eg: { zeilen: ['kueche flur wohnen', 'bad flur wohnen'] } } }, {}, null]) expect(gezeichnet(g as never, 'eg')).toBe(false);
	});
	it('ein Zimmer um die Ecke kann es nicht', () => {
		const g = { etagen: { eg: { raeume: { kueche: { feld: [[0, 0, 3, 3], [0, 3, 2, 2]] as Rechteck[] }, bad: { feld: [[3.15, 0, 2, 3]] as Rechteck[] } } } } };
		expect([anordnung_aus(blatt(g, raeume.slice(0, 2))), aenderbar(g, blatt(g, raeume.slice(0, 2)))]).toEqual([null, false]);
	});
	it('draußen bleibt, wie es ist', () => {
		const [b] = blaetter(h([], [r('garten', { name: 'Garten', etage: 'draussen' })], { etagen: [{ id: 'draussen', name: 'Draußen', art: 'draussen', rang: -90 }] }));
		expect(aenderbar(null, b)).toBe(false);
	});
	it('an welchen Seiten ein Fenster sein kann', () => {
		expect(waende_aussen(HAUS, 'kueche').sort()).toEqual(['n', 'w']);
		expect(waende_aussen(HAUS, 'wohnen').sort()).toEqual(['n', 'o', 's']);
		expect(waende_aussen({ a: [0, 0, 3, 3] }, 'a').sort()).toEqual(['n', 'o', 's', 'w']);
	});
	it('zur Auswahl steht jede Art Zimmer, die Hus einrichten kann, und keine doppelt', () => {
		expect(ZIMMERARTEN.map(([a]) => a).sort()).toEqual(ARTEN.filter((a) => a !== 'garten').sort());
	});
});

describe('Beliebige Häuser, beliebige Handgriffe', () => {
	const SEITEN: Himmel[] = ['n', 'o', 's', 'w'];
	const NAMEN = ['Flur', 'Küche', 'Bad', 'Wohnzimmer', 'Schlafzimmer', 'Büro', 'Ida', 'Emil', 'HWR', 'Gäste-WC', 'Ankleide', 'Esszimmer'];
	it('danach stehen immer noch alle Zimmer da, keins im anderen, und jeder Raum lässt sich zeichnen', { timeout: GEDULD }, async () => {
		let gezogen = 0, getauscht = 0, gesetzt = 0, angebaut = 0;
		await gewuerfelt(60, ({ zahl: w }) => {
			const raeume = NAMEN.slice(0, 2 + Math.floor(w() * 11)).map((name, i) => r(`r${i}`, { name, etage: 'eg', rang: i, gross: name === 'Wohnzimmer' && w() < 0.5 }));
			const [b] = blaetter(h([], raeume, { etagen: [{ id: 'eg', name: 'EG', art: 'haus', rang: 0 }] }));
			let p: Anordnung = Object.fromEntries(b.zimmer.map((x) => [x.raum!.id, x.feld[0]]));
			expect(stimmig(p)).toBe(true);
			const ids = Object.keys(p);
			for (let n = 0; n < 25; n++) {
				const id = ids[Math.floor(w() * ids.length)];
				const davor = p;
				if (w() < 0.45) (p = wand_ziehen(p, id, SEITEN[Math.floor(w() * 4)], (w() - 0.5) * 4)), gezogen++;
				else {
					const [hx, hy, hb, ht] = huelle(Object.values(p));
					const wo: [number, number] = [hx - 1.5 + w() * (hb + 3), hy - 1.5 + w() * (ht + 3)];
					const ziel = ziel_bei(p, id, wo);
					p = (ziel && absetzen(p, id, ziel, wo)) ?? p;
					if (p !== davor) ziel!.art === 'tauschen' ? getauscht++ : ziel!.art === 'daneben' ? gesetzt++ : angebaut++;
				}
				p = einmitten(p);
				expect(Object.keys(p).sort(), `Schritt ${n}`).toEqual([...ids].sort());
				expect(stimmig(p), `Schritt ${n}: ${JSON.stringify(davor)} → ${JSON.stringify(p)}`).toBe(true);
			}
			const plan = { etagen: { eg: { raeume: Object.fromEntries(Object.entries(p).map(([x, f]) => [x, { feld: [f] }])) } } };
			const [neu] = blaetter(h([], raeume, { etagen: [{ id: 'eg', name: 'EG', art: 'haus', rang: 0 }], grundriss: plan }));
			expect(neu.zimmer.map((x) => x.raum!.id).sort()).toEqual([...ids].sort());
		});
		if (AUSGESUCHT) return;
		// Jede Art Handgriff kam oft genug vor.
		expect(Math.min(gezogen, getauscht, gesetzt, angebaut)).toBeGreaterThan(30);
	});
	const ETAGEN: Etage[] = [{ id: 'eg', name: 'EG', art: 'haus', rang: 0 }, { id: 'og', name: 'OG', art: 'haus', rang: 1 }, { id: 'dg', name: 'DG', art: 'dach', rang: 2 }, { id: 'ohne', name: 'Ohne Etage', art: 'haus', rang: -98 }];
	const haus = (raeume: Raum[], grundriss: Haus['grundriss']) => h([], raeume, { etagen: ETAGEN.filter((e) => raeume.some((x) => x.etage === e.id)), grundriss });
	/** Was zu sehen ist, ohne wie der Plan in der Datei heißt. */
	const bild = (x: Haus) => JSON.stringify(blaetter(x).map((b) => ({ ...b, schluessel: null })));
	it('Räume kommen, gehen und ziehen um: Keiner steht zweimal da, keiner fehlt, der Server nähme es an, und zurückgenommen ist es genau wie davor', { timeout: GEDULD }, async () => {
		const wie_oft: Record<string, number> = {};
		await gewuerfelt(100, ({ zahl: w, eins, ganz, mal }) => {
			let nr = 0;
			const neuer = () => r(`r${nr++}`, { name: eins(NAMEN), etage: eins(ETAGEN).id, rang: ganz(0, 3), gross: mal(0.1) });
			let x = haus(Array.from({ length: ganz(2, 12) }, neuer), null);
			for (let n = 0; n < 25; n++) {
				const davor = x;
				const wo = () => `Schritt ${n}, ${was}: ${JSON.stringify([davor.raeume.map((y) => [y.id, y.name, y.etage]), davor.grundriss])}`;
				let was = eins(['ziehen', 'ziehen', 'ziehen', 'setzen', 'setzen', 'aussen', 'heraus', 'heraus', 'raten', 'umzug', 'umzug_dort', 'kommt', 'geht', 'geht'] as const);
				let zurueck: ((y: Haus) => Haus) | null = null;
				/** Was gesichert war, auf jeder Etage, an der sich etwas tat. */
				const wieder = (y: Haus, ...zuerst: string[]) => [...new Set([...zuerst, ...ETAGEN.map((e) => e.id)])].reduce((z, e) => (JSON.stringify(plan_von(z, e)) === JSON.stringify(plan_von(davor, e)) ? z : eingesetzt(z, e, plan_von(davor, e), true)), y);
				const raum = eins(x.raeume);
				const blaetter_da = blaetter(x);
				const b = (was === 'heraus' && blaetter_da.find((y) => y.zimmer.some((z) => !z.raum))) || eins(blaetter_da);
				const p = anordnung_aus(b);
				if (was === 'kommt') x = haus([...x.raeume, neuer()], x.grundriss);
				else if (was === 'geht') x = x.raeume.length > 2 ? haus(x.raeume.filter((y) => y !== raum), x.grundriss) : x;
				else if (was === 'umzug_dort') x = haus(x.raeume.map((y) => (y === raum ? { ...y, etage: eins(ETAGEN).id } : y)), x.grundriss);
				else if (was === 'umzug') {
					const nach = eins(ETAGEN).id;
					x = umgezogen(x, raum.id, nach, ETAGEN);
					zurueck = (y) => wieder(umgezogen(y, raum.id, raum.etage, ETAGEN), raum.etage, nach);
				} else if (b.id !== 'draussen' && aenderbar(x.grundriss, b)) {
					const ids = Object.keys(p!);
					const id = eins(ids);
					const [hx, hy, hb, ht] = huelle(Object.values(p!));
					const bei: [number, number] = [hx - 1.5 + w() * (hb + 3), hy - 1.5 + w() * (ht + 3)];
					const ziel = ziel_bei(p!, id, bei);
					const leer = ids.find((y) => !x.raeume.some((z) => z.id === y));
					if (was === 'heraus' && !leer) was = 'raten';
					const neu = was === 'ziehen' ? wand_ziehen(p!, id, eins(SEITEN), (w() - 0.5) * 4) : was === 'setzen' ? ziel && absetzen(p!, id, ziel, bei) : was === 'aussen' ? aussen(p!, id, eins(SEITEN)) : was === 'heraus' ? herausnehmen(p!, leer!) : null;
					if (neu || was === 'raten') {
						x = eingesetzt(x, b.id, neu && als_plan(einmitten(neu), festgehalten(b)));
						zurueck = (y) => wieder(y, b.id);
						if (neu) expect(stimmig(neu), wo()).toBe(true);
					}
				}
				wie_oft[was] = (wie_oft[was] ?? 0) + Number(x !== davor);
				const da = blaetter(x).flatMap((y) => y.zimmer.flatMap((z) => z.raum?.id ?? []));
				expect(da.sort(), wo()).toEqual(x.raeume.map((y) => y.id).sort());
				if (x.grundriss) expect(grundriss_fehler(x.grundriss), wo()).toBeNull();
				if (zurueck) expect(bild(zurueck(x)), wo()).toBe(bild(davor));
			}
		});
		if (AUSGESUCHT) return;
		expect(Math.min(...Object.values(wie_oft)), JSON.stringify(wie_oft)).toBeGreaterThan(30);
		expect(Object.keys(wie_oft)).toHaveLength(9);
	});
	it('eine Wand hin und wieder zurück ändert nichts', () => {
		const p = wand_ziehen(wand_ziehen(HAUS, 'kueche', 'o', 0.4), 'kueche', 'o', -0.4);
		expect(p).toEqual(HAUS);
		expect(flaeche(p)).toBeCloseTo(flaeche(HAUS));
	});
});

describe('Ein Flur mit einer einzigen Außenwand', () => {
	const EG = { id: 'eg', name: 'EG', art: 'haus', rang: 0 } as const;
	const R = [r('flur', { name: 'Flur', etage: 'eg', rang: 0 }), r('kueche', { name: 'Küche', etage: 'eg', rang: 1 }), r('bad', { name: 'Bad', etage: 'eg', rang: 2 }), r('wohnen', { name: 'Wohnzimmer', etage: 'eg', rang: 3, gross: true })];
	const da = [g('binary_sensor.tuer', 'oeffnung', { raum: 'flur', form: 'tuer', stand: 'zu' }), g('binary_sensor.fenster', 'oeffnung', { raum: 'flur', form: 'fenster', stand: 'offen' })];
	const eg = (grundriss: Grundriss | null) => blaetter(h(da, R, { etagen: [EG], grundriss }))[0];
	it.each([2.2, 1.9, 1.8, 1.5, 1.2, 0.9])('%s m breit: Haustür und Fenster stehen beide im Plan, nebeneinander', (breit) => {
		const p = messen(anordnung_aus(eg(null))!, 'flur', 'breite', breit);
		expect([p.flur[2], waende_aussen(p, 'flur')]).toEqual([breit, ['n']]);
		const o = eg({ etagen: { eg: als_plan(p) } }).zimmer.find((x) => x.id === 'flur')!.oeffnungen.filter((x) => x.id).sort((a, b) => a.feld[0] - b.feld[0]);
		expect(o.map((x) => x.id).sort()).toEqual(['binary_sensor.fenster', 'binary_sensor.tuer']);
		expect(o[0].feld[0] + o[0].feld[2]).toBeLessThan(o[1].feld[0]);
		expect(o[1].feld[0] + o[1].feld[2]).toBeLessThanOrEqual(p.flur[0] + breit + 0.6);
	});
	it('was gesichert wird, hält jede Öffnung an ihrer Wand, bis jemand sie versetzt', () => {
		const b = eg(null);
		const p = anordnung_aus(b)!;
		expect(zu_sichern(b, p).seiten).toEqual(festgehalten(b));
		expect(zu_sichern(b, p, { 'binary_sensor.fenster': 's' }, { 'binary_sensor.fenster': 'w', 'binary_sensor.weg': 'o' }).seiten).toEqual({ ...festgehalten(b), 'binary_sensor.fenster': 's', 'binary_sensor.weg': 'o' });
	});
});
