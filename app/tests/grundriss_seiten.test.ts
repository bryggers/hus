/** Was Hus in einem Plan aus der App selbst setzt: Fenster und Haustür an der genannten Wand, eine Treppe je Etage, Räume unterm Dach. */
import { describe, expect, it } from 'vitest';
import { huelle, type Himmel, type Rechteck } from '#lib/flaechen';
import { blaetter, type Blatt, type Grundriss } from '#lib/grundriss';
import type { Etage, Geraet, Raum } from '#lib/haus';
import { art_nach_symbol } from '#lib/moebel';
import { aenderbar, als_plan, anbau, anordnung_aus, daneben, einmitten, festgehalten, herausnehmen, messen, type Anordnung } from '#lib/planer';
import { grundriss_fehler } from '#lib/server/grundriss_pruefen';
import { bauplan } from '#lib/server/ha/modell';
import { g, h, r } from './hilfe';

const EG: Etage = { id: 'eg', name: 'Erdgeschoss', art: 'haus', rang: 0 };
const OG: Etage = { id: 'og', name: 'Obergeschoss', art: 'haus', rang: 1 };
const DG: Etage = { id: 'dg', name: 'Dachgeschoss', art: 'dach', rang: 2 };
const FELDER: Record<string, Rechteck> = { kueche: [0.3, 0.3, 3.4, 3], flur: [3.85, 0.3, 2.2, 6.4], wohnen: [6.2, 0.3, 3.4, 6.4], bad: [0.3, 3.45, 3.4, 3.25] };
const plan = (seiten: Record<string, Himmel> = {}, felder = FELDER): Grundriss => ({ etagen: { eg: { raeume: Object.fromEntries(Object.entries(felder).map(([id, f]) => [id, { feld: [f] }])), seiten } } });
const RAEUME = Object.keys(FELDER).map((id, i) => r(id, { name: { kueche: 'Küche', flur: 'Flur', wohnen: 'Wohnzimmer', bad: 'Bad' }[id]!, etage: 'eg', rang: i }));
const OBEN = ['flur_oben', 'bad_oben', 'kind'].map((id, i) => r(id, { name: ['Flur', 'Bad', 'Kinderzimmer'][i], etage: 'og', rang: i }));
const zeichne = (geraete: Geraet[], grundriss: Grundriss | null, raeume: Raum[] = RAEUME, etagen: Etage[] = [EG]) => blaetter(h(geraete, raeume, { etagen, grundriss }));
/** An welcher Seite seines Zimmers etwas sitzt. `null`: die Haustür ohne Kontakt. */
function seite(b: Blatt, id: string | null): Himmel | null {
	for (const x of b.zimmer) for (const o of x.oeffnungen) {
		if (o.id !== id || !o.aussen || (id === null && o.art !== 'tuer')) continue;
		const [[zx, zy, zb, zt], [ox, oy, ob, ot]] = [x.bezug, o.feld];
		return o.quer ? (oy + ot / 2 < zy + zt / 2 ? 'n' : 's') : ox + ob / 2 < zx + zb / 2 ? 'w' : 'o';
	}
	return null;
}
const fenster = (id: string, raum: string, werte: Partial<Geraet> = {}) => g(id, 'oeffnung', { raum, form: 'fenster', stand: 'zu', ...werte });

describe('Fenster an der genannten Wand', () => {
	const da = [fenster('binary_sensor.a', 'kueche'), fenster('binary_sensor.b', 'wohnen')];
	it('steht dort, wo jemand es hingesetzt hat', () => {
		for (const s of ['n', 'w'] as const) expect(seite(zeichne(da, plan({ 'binary_sensor.a': s }))[0], 'binary_sensor.a')).toBe(s);
		for (const s of ['n', 'o', 's'] as const) expect(seite(zeichne(da, plan({ 'binary_sensor.b': s }))[0], 'binary_sensor.b')).toBe(s);
	});
	it('ist dort inzwischen ein anderes Zimmer, sucht Hus selbst eine Wand', () => {
		const [b] = zeichne(da, plan({ 'binary_sensor.a': 'o' }));
		expect(['n', 'w']).toContain(seite(b, 'binary_sensor.a'));
	});
	it('zwei an derselben Wand liegen nebeneinander', () => {
		const zwei = [fenster('binary_sensor.a', 'wohnen'), fenster('binary_sensor.b', 'wohnen')];
		const [b] = zeichne(zwei, plan({ 'binary_sensor.a': 's', 'binary_sensor.b': 's' }));
		const felder = b.zimmer.flatMap((x) => x.oeffnungen).filter((o) => o.id).map((o) => o.feld).sort((x, y) => x[0] - y[0]);
		expect(felder).toHaveLength(2);
		expect(felder[0][0] + felder[0][2]).toBeLessThan(felder[1][0]);
	});
	it('eine Tür nach draußen steht auch dann im Plan, wenn sie nicht im Flur ist', () => {
		const [b] = zeichne([fenster('binary_sensor.terrasse', 'wohnen', { form: 'tuer' })], plan({ 'binary_sensor.terrasse': 's' }));
		expect(seite(b, 'binary_sensor.terrasse')).toBe('s');
		const [mit_innen] = zeichne([fenster('binary_sensor.terrasse', 'wohnen', { form: 'tuer', innen: true })], plan());
		expect(seite(mit_innen, 'binary_sensor.terrasse')).toBeNull();
	});
	it('versetzt man eins, bleibt das andere, wo es ist', () => {
		const zwei = [fenster('binary_sensor.a', 'kueche'), fenster('binary_sensor.b', 'kueche')];
		const beide = (seiten: Record<string, Himmel>) => ['a', 'b'].map((x) => seite(zeichne(zwei, plan(seiten))[0], `binary_sensor.${x}`));
		expect(beide({})).toEqual(['n', 'w']);
		expect(beide({ 'binary_sensor.b': 'n' })).toEqual(['n', 'n']);
		expect(beide({ 'binary_sensor.a': 'w' })).toEqual(['w', 'w']);
	});
	it('festgehalten bleibt jedes an seiner Wand, auch wenn sein Zimmer schmaler wird. Nur wer dort keinen Platz mehr hat, wandert, und kommt wieder, sobald sie frei ist', () => {
		const alle = [fenster('binary_sensor.a', 'kueche'), fenster('binary_sensor.b', 'kueche'), fenster('binary_sensor.c', 'wohnen')];
		const [b] = zeichne(alle, plan());
		const fest = festgehalten(b);
		expect(fest).toEqual({ 'binary_sensor.a': 'n', 'binary_sensor.b': 'w', 'binary_sensor.c': 'o', haustuer: 'n' });
		const wo = (p: Anordnung, seiten = fest) => ['a', 'b', 'c'].map((x) => seite(zeichne(alle, { etagen: { eg: als_plan(p, seiten) } })[0], `binary_sensor.${x}`));
		const p = anordnung_aus(b)!;
		for (const n of [2.8, 1.5, 0.95]) expect(wo(messen(p, 'kueche', 'breite', n)), String(n)).toEqual(['n', 'w', 'o']);
		expect(wo(messen(p, 'kueche', 'breite', 2.8), {})).not.toEqual(['n', 'w', 'o']);
		// Kommt das Bad über die Küche, ist oben keine Wand mehr frei. Zieht es wieder fort, schon.
		const drueber = anbau(p, 'bad', [2, -3])!;
		expect(wo(einmitten(drueber))).toEqual(['w', 'w', 'o']);
		expect(wo(daneben(drueber, 'bad', 'wohnen', 's')!)).toEqual(['n', 'w', 'o']);
	});
	it('ist die Wand kurz, wird es schmaler, statt zu fehlen, und bleibt an ihr', () => {
		const eng = (breit: number, ...ids: string[]) => {
			const f: Record<string, Rechteck> = { kueche: [0.3, 0.3, 3, 4], bad: [3.45, 0.3, breit, 4], wohnen: [3.6 + breit, 0.3, 3, 4], flur: [0.3, 4.45, 6.3 + breit, 2] };
			return zeichne(ids.map((id) => fenster(id, 'bad')), plan({}, f))[0].zimmer.find((x) => x.raum!.id === 'bad')!.oeffnungen.filter((o) => o.id);
		};
		for (const n of [1, 2, 3, 6]) for (const breit of [0.95, 1.1, 1.5]) {
			const l = eng(breit, ...Array.from({ length: n }, (_, i) => `binary_sensor.f${i}`));
			expect(l, `${n} an ${breit} m`).toHaveLength(n);
			for (const [i, o] of l.entries()) {
				expect(o.feld[2], `${n} an ${breit} m`).toBeGreaterThan(0.05);
				expect([o.feld[1], o.feld[0] >= 3.45, o.feld[0] + o.feld[2] <= 3.45 + breit]).toEqual([0, true, true]);
				if (i) expect(o.feld[0]).toBeGreaterThan(l[i - 1].feld[0] + l[i - 1].feld[2]);
			}
		}
	});
});

describe('Die Haustür', () => {
	const tuer = [fenster('binary_sensor.tuer', 'flur', { form: 'tuer' })];
	it('sitzt an der genannten Wand, mit Kontakt und ohne', () => {
		for (const s of ['n', 's'] as const) {
			expect(seite(zeichne(tuer, plan({ 'binary_sensor.tuer': s }))[0], 'binary_sensor.tuer')).toBe(s);
			expect(seite(zeichne([], plan({ haustuer: s }))[0], null)).toBe(s);
			// Kam der Kontakt erst später dazu, bleibt sie, wo sie war.
			expect(seite(zeichne(tuer, plan({ haustuer: s }))[0], 'binary_sensor.tuer')).toBe(s);
		}
	});
	it('ein Fenster im Flur weicht ihr aus', () => {
		const [b] = zeichne([...tuer, fenster('binary_sensor.f', 'flur')], plan({ 'binary_sensor.tuer': 'n', 'binary_sensor.f': 'n' }));
		const [a, c] = ['binary_sensor.tuer', 'binary_sensor.f'].map((id) => b.zimmer.flatMap((x) => x.oeffnungen).find((o) => o.id === id)!.feld);
		expect(a[1] === c[1] && a[0] < c[0] + c[2] && c[0] < a[0] + a[2]).toBe(false);
	});
	it('ist der Flur schmal, ist sie es auch. Ab 1,20 m ist sie einen Meter breit, auch wo die Rechnung knapp darunter bleibt', () => {
		const p = anordnung_aus(zeichne(tuer, plan())[0])!;
		const breit = (n: number) => zeichne(tuer, { etagen: { eg: als_plan(messen(p, 'flur', 'breite', n)) } })[0].zimmer.flatMap((x) => x.oeffnungen).filter((o) => o.id).map((o) => o.feld[2]);
		// Der Flur beginnt bei 3,85 m: 5,05 − 3,85 ist in JavaScript weniger als 1,2.
		expect([0.95, 1.1, 1.15, 1.2, 1.4].map(breit)).toEqual([[0.75], [0.9], [0.95], [1], [1]]);
		const ohne = zeichne([], { etagen: { eg: als_plan(messen(p, 'flur', 'breite', 1.1)) } })[0];
		expect(seite(ohne, null)).toBe('n');
	});
});

describe('Zwei Flure', () => {
	const mit = (name: string, rang = 9) => [...RAEUME, r('windfang', { name, etage: 'eg', rang })];
	const wo = (b: Blatt, id: string | null) => b.zimmer.filter((x) => x.oeffnungen.some((o) => o.aussen && o.art === 'tuer' && o.id === id)).map((x) => x.raum!.id);
	const tuer_in = (raum: string) => [fenster('binary_sensor.tuer', raum, { form: 'tuer' })];
	it('die Haustür steht dort, wo ihr Kontakt ist', () => {
		for (const raum of ['flur', 'windfang']) expect(wo(zeichne(tuer_in(raum), null, mit('Windfang'))[0], 'binary_sensor.tuer')).toEqual([raum]);
	});
	it('ohne Kontakt im ersten nach der Reihenfolge der Räume, der eine Außenwand hat, egal, wer im Plan zuerst steht', () => {
		const eng: Anordnung = { wohnen: [0.3, 0.3, 9, 3], flur: [3.45, 3.45, 3, 2], kueche: [0.3, 3.45, 3, 2], bad: [6.6, 3.45, 2.7, 2], windfang: [0.3, 5.6, 9, 2] };
		const gedreht = Object.fromEntries(Object.entries(eng).reverse());
		// Rundherum liegen andere Zimmer, der Flur hat keine Außenwand.
		for (const p of [eng, gedreht]) expect(wo(zeichne([], { etagen: { eg: als_plan(p) } }, mit('Windfang'))[0], null)).toEqual(['windfang']);
		const p = anordnung_aus(zeichne([], null, mit('Windfang'))[0])!;
		for (const q of [p, Object.fromEntries(Object.entries(p).reverse())]) {
			expect(wo(zeichne([], { etagen: { eg: als_plan(q) } }, mit('Windfang'))[0], null)).toEqual(['flur']);
			expect(wo(zeichne([], { etagen: { eg: als_plan(q) } }, mit('Windfang', 0))[0], null)).toEqual(['windfang']);
		}
	});
	it('sie springt nicht, wenn man einen davon verschiebt', () => {
		for (const raum of ['flur', 'windfang']) {
			const p = anordnung_aus(zeichne(tuer_in(raum), null, mit('Windfang'))[0])!;
			for (const q of [p, daneben(p, 'windfang', 'wohnen', 'n')!, daneben(p, 'windfang', 'bad', 's')!]) expect(wo(zeichne(tuer_in(raum), { etagen: { eg: als_plan(q) } }, mit('Windfang'))[0], 'binary_sensor.tuer')).toEqual([raum]);
		}
	});
	it('jede weitere Außentür steht in der Wand wie in jedem Raum, auch die zum Balkon oben', () => {
		const [b] = zeichne(['a', 'b'].map((x) => fenster(`binary_sensor.${x}`, 'flur', { form: 'tuer' })), plan());
		expect(['a', 'b'].map((x) => seite(b, `binary_sensor.${x}`)).sort()).toEqual(['n', 's']);
		const oben = [...RAEUME, ...OBEN];
		expect(seite(zeichne([fenster('binary_sensor.balkon', 'flur_oben', { form: 'tuer' })], null, oben, [EG, OG])[1], 'binary_sensor.balkon')).not.toBeNull();
		expect(seite(zeichne([fenster('binary_sensor.innen', 'flur_oben', { form: 'tuer', innen: true })], null, oben, [EG, OG])[1], 'binary_sensor.innen')).toBeNull();
	});
	it('nennt die Datei die Türen, kommt im Flur keine dazu', () => {
		const g = plan();
		(g.etagen!.eg as { tueren?: unknown }).tueren = [{ feld: [4.4, 0, 1, 0.3], band: 'o', auf: 's' }];
		expect(seite(zeichne(tuer_in('flur'), g)[0], 'binary_sensor.tuer')).toBeNull();
	});
	it('ein Windfang nimmt dem Flur nicht die Treppe, auch wenn er in der Reihenfolge davor steht', () => {
		for (const rang of [0, 9]) for (const g of [null, { etagen: { eg: als_plan({ windfang: [0.3, 6.85, 3.4, 1.6], ...(FELDER as Anordnung) }) } }]) {
			if (!g && !rang) continue;
			expect(zeichne([], g, [...mit('Windfang', rang), ...OBEN], [EG, OG])[0].zimmer.filter((x) => x.treppen.length).map((x) => x.raum!.id)).toEqual(['flur']);
		}
	});
});

describe('Treppen', () => {
	const treppen = (g: Grundriss | null) => zeichne([], g, [...RAEUME, ...OBEN], [EG, OG]).map((b) => b.zimmer.flatMap((x) => x.treppen.map((t) => ({ ...t, in: x.raum!.id }))));
	it('rückt jemand eine Etage zurecht, hat jede weiter ihre Treppe, und sie steht ganz im Flur', () => {
		for (const felder of [FELDER, { ...FELDER, flur: [0.3, 6.85, 9.3, 2.4] as Rechteck }]) {
			const alle = treppen(plan({}, felder));
			expect(alle.map((l) => l.map((t) => t.in))).toEqual([['flur'], ['flur_oben']]);
			const [{ feld, nach }] = alle[0];
			const [x, y, b, t] = felder.flur;
			expect(feld[0] >= x && feld[1] >= y && feld[0] + feld[2] <= x + b + 0.001 && feld[1] + feld[3] <= y + t + 0.001).toBe(true);
			// Sie läuft längs, sonst wäre der Flur zu.
			expect(nach).toBe(b > t ? 'o' : 's');
		}
	});
	it('ist der Flur zu schmal, steht dort keine', () => {
		expect(treppen(plan({}, { ...FELDER, flur: [3.85, 0.3, 1.2, 6.4] }))[0]).toEqual([]);
	});
	it('wer in der Datei mehr nennt als Zimmer, nennt auch die Treppe selbst', () => {
		const g = plan();
		(g.etagen!.eg as { tueren?: unknown }).tueren = [];
		expect(treppen(g)[0]).toEqual([]);
	});
});

describe('Liegen die Etagen übereinander', () => {
	const alle = [...RAEUME, r('garage', { name: 'Garage', etage: 'eg', rang: 9 }), ...OBEN];
	const treppen = (eg: Anordnung | null, og: Anordnung | null = null) => zeichne([], { etagen: { ...(eg ? { eg: als_plan(eg) } : {}), ...(og ? { og: als_plan(og) } : {}) } }, alle, [EG, OG]).map((b) => b.zimmer.flatMap((x) => x.treppen.map((t) => t.feld.map((n, i) => Math.round((i < 2 ? n - b.rahmen[i] : n) * 1000) / 1000))));
	const geraten = (nr: number) => anordnung_aus(zeichne([], null, alle, [EG, OG])[nr])!;
	const an = (p: Anordnung, id: string, s: Himmel) => {
		const [x, y, b, t] = huelle(Object.values(p));
		return einmitten(anbau(p, id, { n: [x + b / 2, y - 2], s: [x + b / 2, y + t + 2], w: [x - 2, y + t / 2], o: [x + b + 2, y + t / 2] }[s] as [number, number])!);
	};
	it('steht die Treppe auf beiden an derselben Stelle, auch nach einem Anbau links oder oben', () => {
		for (const s of ['n', 'o', 's', 'w'] as const) {
			for (const [unten, oben] of [treppen(an(geraten(0), 'garage', s)), treppen(null, an(geraten(1), 'bad_oben', s)), treppen(an(geraten(0), 'garage', s), an(geraten(1), 'bad_oben', s))]) {
				expect(unten, s).toHaveLength(1);
				expect(oben, s).toEqual(unten);
			}
		}
	});
	it('passt keine gemeinsame, liegen wenigstens ihre Ecken übereinander, und ist der Flur zu schmal, die Flure', () => {
		const quer: Anordnung = { flur: [0.3, 0.3, 9.3, 2.2], kueche: [0.3, 2.65, 4, 3], wohnen: [4.45, 2.65, 5.15, 3], bad: [0.3, 5.8, 4, 2], garage: [4.45, 5.8, 5.15, 3] };
		const [unten, oben] = treppen(quer);
		expect(oben[0].slice(0, 2)).toEqual(unten[0].slice(0, 2));
		const p = an(messen(geraten(0), 'flur', 'breite', 1.2), 'garage', 'w');
		const [eg, og] = zeichne([], { etagen: { eg: als_plan(p) } }, alle, [EG, OG]);
		expect([eg.zimmer.flatMap((x) => x.treppen), og.zimmer.flatMap((x) => x.treppen)].map((l) => l.length)).toEqual([0, 1]);
		const links = (b: Blatt, id: string) => Math.round((b.zimmer.find((x) => x.raum!.id === id)!.bezug[0] - b.rahmen[0]) * 1000) / 1000;
		expect(links(og, 'bad_oben')).toBe(links(eg, 'kueche'));
	});
	it('ohne Anbau und im geratenen Haus rückt nichts, und was die Datei zeichnet, auch nicht', () => {
		const [eg, og] = zeichne([], null, alle, [EG, OG]);
		expect(eg.rahmen).toEqual(og.rahmen);
		const g: Grundriss = { etagen: { eg: { ...als_plan(an(geraten(0), 'garage', 'w')), moebel: [] } } };
		const mit = zeichne([], g, alle, [EG, OG]);
		expect(mit[0].rahmen).toEqual(mit[1].rahmen);
	});
});

describe('Auf welcher Etage ein Raum liegt, sagt das Haus', () => {
	const auf = (l: Blatt[]) => Object.fromEntries(l.map((b) => [b.id, b.zimmer.flatMap((x) => x.raum?.id ?? []).sort()]));
	const mit = (etagen: Record<string, string>) => [...RAEUME.map((x) => ({ ...x, etage: etagen[x.id] ?? x.etage })), r('bad_oben', { name: 'Bad oben', etage: 'og' })];
	it('zieht einer in Home Assistant um, steht er auf der neuen, und die Lücke schließt sich', () => {
		const l = zeichne([], plan(), mit({ kueche: 'og' }), [EG, OG]);
		expect(auf(l)).toEqual({ eg: ['bad', 'flur', 'wohnen'], og: ['bad_oben', 'kueche'] });
		expect(anordnung_aus(l[0])).toEqual(herausnehmen(FELDER as Anordnung, 'kueche'));
		// Kommt er zurück, liegt er wieder, wo er lag.
		expect(anordnung_aus(zeichne([], plan(), mit({}), [EG, OG])[0])).toEqual(FELDER);
	});
	it('auch aus einem Plan in Zeilen', () => {
		const l = zeichne([], { etagen: { eg: { zeilen: ['kueche flur wohnen', 'bad flur wohnen'] } } }, mit({ kueche: 'og' }), [EG, OG]);
		expect(auf(l)).toEqual({ eg: ['bad', 'flur', 'wohnen'], og: ['bad_oben', 'kueche'] });
		const { bad, flur } = anordnung_aus(l[0])!;
		expect([bad[1], bad[3]]).toEqual([flur[1], flur[3]]);
	});
	it('hat die Datei die Etage gezeichnet, bleibt er dort, wo sie ihn nennt', () => {
		for (const dazu of [{ tueren: [] }, { fenster: [] }, { moebel: [] }]) {
			const g: Grundriss = { etagen: { eg: { ...(plan().etagen!.eg as object), ...dazu } as never } };
			expect(auf(zeichne([], g, mit({ kueche: 'og' }), [EG, OG]))).toEqual({ eg: ['bad', 'flur', 'kueche', 'wohnen'], og: ['bad_oben'] });
		}
	});
	it('kommen die Etagen erst nach dem Zurechtrücken, steht jeder auf seiner, auch wenn einer ohne bleibt', () => {
		const OHNE: Etage = { id: 'ohne', name: 'Ohne Etage', art: 'haus', rang: -98 };
		const l = zeichne([], { etagen: { ohne: plan().etagen!.eg } }, RAEUME.map((x) => (x.id === 'bad' ? { ...x, etage: 'ohne' } : x)), [EG, OHNE]);
		expect(l.map((b) => [b.id, auf([b])[b.id]])).toEqual([['eg', ['flur', 'kueche', 'wohnen']], ['ohne', ['bad']]]);
	});
	it('wohnt keiner seiner Räume mehr dort, gilt der Plan nicht', () => {
		const l = zeichne([], plan(), [r('neu', { name: 'Neu', etage: 'eg' }), ...RAEUME.map((x) => ({ ...x, etage: x.id === 'bad' ? 'dg' : 'og' }))], [EG, OG, DG]);
		expect(auf(l)).toEqual({ eg: ['neu'], og: ['flur', 'kueche', 'wohnen'], dg: ['bad'] });
		expect(l.map((b) => b.schluessel)).toEqual([null, null, null]);
	});
});

describe('Unter welchem Schlüssel der Plan steht', () => {
	const NEU: Etage = { id: 'wohnung', name: 'Wohnung', art: 'haus', rang: 0 };
	const dort = RAEUME.map((x) => ({ ...x, etage: 'wohnung' }));
	const uebrig = (g: object = {}): Grundriss => ({ etagen: { ohne: { ...(plan().etagen!.eg as object), ...g } as never } });
	it('nennt ein übrig gebliebener genau die Räume einer neuen Etage, gilt er dort weiter', () => {
		const [b] = zeichne([], uebrig(), dort, [NEU]);
		expect([b.id, b.schluessel, anordnung_aus(b)]).toEqual(['wohnung', 'ohne', FELDER]);
		expect(aenderbar(uebrig(), b)).toBe(true);
	});
	it('auch, wenn unter seinem alten Namen inzwischen ein anderer Raum liegt', () => {
		const OHNE: Etage = { id: 'ohne', name: 'Ohne Etage', art: 'haus', rang: -98 };
		const l = zeichne([], uebrig(), [...dort, r('speis', { name: 'Speis', etage: 'ohne' })], [NEU, OHNE]);
		expect(l.map((b) => [b.id, b.schluessel])).toEqual([['wohnung', 'ohne'], ['ohne', null]]);
		expect(anordnung_aus(l[0])).toEqual(FELDER);
	});
	it('nennt er mehr oder weniger, hat die Etage selbst einen, oder nennt er Türen, gilt er nicht', () => {
		for (const [g, raeume, etagen] of [
			[uebrig(), [...dort, r('mehr', { etage: 'wohnung' })], [NEU]],
			[uebrig(), dort.map((x) => (x.id === 'bad' ? { ...x, etage: 'og' } : x)), [NEU, OG]],
			[uebrig({ tueren: [] }), dort, [NEU]]
		] as [Grundriss, Raum[], Etage[]][]) expect(zeichne([], g, raeume, etagen).map((b) => b.schluessel)).toEqual(etagen.map(() => null));
		const selbst = { etagen: { ...uebrig().etagen, wohnung: { zeilen: ['kueche flur wohnen', 'bad flur wohnen'] } } };
		expect(zeichne([], selbst, dort, [NEU])[0].schluessel).toBe('wohnung');
	});
	it('„dach“ gilt für die Dachetage, wie sie auch heißt, und nie für zwei', () => {
		const kinder = ['ida', 'emil'].map((id) => r(id, { name: id, etage: 'dg' }));
		const dach = (dazu: object = {}): Grundriss => ({ etagen: { dach: { raeume: { ida: { feld: [[0.3, 0.3, 4, 3]] }, emil: { feld: [[4.45, 0.3, 4, 3]] } }, ...dazu } as never } });
		const [b] = zeichne([], dach(), kinder, [DG]);
		expect([b.id, b.schluessel, aenderbar(dach(), b)]).toEqual(['dg', 'dach', true]);
		// Mit Möbeln ist sie gezeichnet, dann fasst die App sie nicht an.
		expect(aenderbar(dach({ moebel: [] }), zeichne([], dach({ moebel: [] }), kinder, [DG])[0])).toBe(false);
		const ZWEI: Etage = { id: 'speicher', name: 'Speicher', art: 'dach', rang: 3 };
		for (const g of [dach(), dach({ moebel: [] })]) {
			const l = zeichne([], g, [r('studio', { etage: 'speicher' }), r('kammer', { etage: 'speicher' }), ...kinder], [ZWEI, DG]);
			expect(Object.fromEntries(l.map((x) => [x.id, x.zimmer.map((y) => y.raum?.id).sort()]))).toEqual({ dg: ['emil', 'ida'], speicher: ['kammer', 'studio'] });
		}
	});
});

describe('Unterm Dach', () => {
	const mit = (name: string) => zeichne([], null, [...RAEUME, r('oben', { name, etage: 'dg' })], [EG, DG]).map((b) => b.zimmer.find((x) => x.raum?.id === 'oben')?.art).filter(Boolean);
	it('ein Dachboden ist das Dach auf dem Grundstück', () => {
		for (const name of ['Dachboden', 'Speicher', 'Dach', 'Attic']) expect(mit(name), name).toEqual(['dach-quer']);
	});
	it('wohnt dort jemand, ist es ein Zimmer mit Wänden', () => {
		for (const name of ['Schlafzimmer', 'Ida', 'Studio']) expect(mit(name), name).toEqual(['zimmer']);
	});
});

describe('Was für ein Zimmer', () => {
	const moebel = (werte: Partial<Raum>, arten: Grundriss['arten'] = {}) => zeichne([], { arten }, [...RAEUME, r('x', { name: 'Lenas Reich', etage: 'eg', ...werte })])[0].zimmer.find((x) => x.raum?.id === 'x')!.moebel.map((m) => m.was);
	it('verrät der Name es nicht, hilft das Symbol, und was jemand gesagt hat, gilt vor beidem', () => {
		expect(moebel({})).toEqual([]);
		expect(moebel({ wohl: 'kind' })).toContain('bett');
		expect(moebel({ wohl: 'kind', name: 'Büro' })).toContain('schreibtisch');
		expect(moebel({ wohl: 'kind', name: 'Büro' })).not.toContain('bett');
		expect(moebel({ wohl: 'kind' }, { x: 'bad' })).toContain('dusche');
	});
	it('Symbole aus Home Assistant', () => {
		expect(['mdi:bed-king', 'mdi:sofa', 'mdi:stove', 'mdi:silverware-fork-knife', 'mdi:shower-head', 'mdi:bathtub', 'mdi:toilet', 'mdi:desk', 'mdi:teddy-bear', 'mdi:stairs-up', 'mdi:garage-variant', 'mdi:flower', 'mdi:home-roof', 'mdi:lightbulb', '', null, undefined].map(art_nach_symbol)).toEqual(['schlafen', 'wohnen', 'kueche', 'essen', 'bad', 'wanne', 'wc', 'buero', 'kind', 'flur', 'garage', 'garten', 'dachboden', null, null, null, null]);
	});
	it('vom Bereich bis zum Raum, auch auf welche Etage er gehört', () => {
		const p = bauplan({ bereiche: [{ area_id: 'x', name: 'Lenas Reich', floor_id: 'eg', icon: 'mdi:teddy-bear' }, { area_id: 'k', name: 'Küche', floor_id: 'eg', icon: 'mdi:sofa' }, { area_id: 'g', name: 'Grønt', floor_id: null, icon: 'mdi:flower' }], etagen: [{ floor_id: 'eg', name: 'EG', level: 0 }], geraete: [], entities: ['x', 'k', 'g'].map((b) => ({ entity_id: `light.${b}`, area_id: b, device_id: null, platform: 'demo' })) } as never, new Map(['x', 'k', 'g'].map((b) => [`light.${b}`, { state: 'on', attributes: { friendly_name: b, supported_color_modes: ['onoff'] }, seit: 0 }])), { geraete: new Map(), raeume: new Map() } as never);
		expect(p.raeume.map((x) => [x.id, x.wohl, x.etage])).toEqual([['x', 'kind', 'eg'], ['k', undefined, 'eg'], ['g', 'garten', 'draussen']]);
	});
});

describe('Aus der Datei', () => {
	it('„seiten“ nennt Seiten, sonst nichts', () => {
		expect(grundriss_fehler(plan({ haustuer: 'n' }))).toBeNull();
		for (const falsch of [{ haustuer: 'oben' }, { haustuer: ['n'] }, [], 'n']) expect(grundriss_fehler({ etagen: { eg: { ...plan().etagen!.eg, seiten: falsch } } })).toContain('seiten');
	});
});
