/** Der Grundriss: kein Raum verschwindet, Wände, Türen und Fenster sitzen, und kein Möbel steht im Namen. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import spielhaus from '../werkzeuge/spielhaus.json';
import { drin, freier_platz, huelle, platz_fuer, schneidet, schnitt, umriss, type Rechteck } from '#lib/flaechen';
import { ausschnitt, blaetter, fluegel, lage, selbst_angeordnet, um_zimmer, zu_sehen, type Blatt, type Grundriss, type Oeffnung, type PlanMoebel, type Zimmer } from '#lib/grundriss';
import type { Etage, Geraet, Haus, Raum } from '#lib/haus';
import { raum_stand } from '#lib/hausbild';
import { art_von, AUSSTATTUNG, STUECKE, zeichnen } from '#lib/moebel';
import { grundriss_fehler } from '#lib/server/grundriss_pruefen';
import { g, h, r } from './hilfe';

const EG: Etage = { id: 'eg', name: 'Unten', art: 'haus', rang: 0 };
const OG: Etage = { id: 'og', name: 'Oben', art: 'haus', rang: 1 };
const DACH: Etage = { id: 'dach', name: 'Dach', art: 'dach', rang: 90 };
const DRAUSSEN: Etage = { id: 'draussen', name: 'Draußen', art: 'draussen', rang: -90 };
const kennung = (name: string) => name.toLowerCase().replace(/ /g, '_');
const raeume = (etage: string, ...namen: string[]): Raum[] => namen.map((name, i) => r(kennung(name), { name, etage, rang: i }));
const zeichne = (etagen: Etage[], l: Raum[], grundriss: Grundriss | null = null, geraete: Geraet[] = []) => blaetter(h(geraete, l, { etagen, grundriss }));
const zimmer = (l: Blatt[], id: string): Zimmer => l.flatMap((b) => b.zimmer).find((x) => x.raum?.id === id)!;
const um = (x: Zimmer) => huelle(x.feld);
const innen = (x: Zimmer, [a, b, c, d]: Rechteck) => [[a, b], [a + c, b], [a, b + d], [a + c, b + d], [a + c / 2, b + d / 2]].every(([px, py]) => x.feld.some((f) => drin([f[0] - 0.02, f[1] - 0.02, f[2] + 0.04, f[3] + 0.04], [px, py])));
/** Wo eine aufgeschlagene Tür im Zimmer liegt. */
const schwung = (o: Oeffnung): Rechteck => {
	const [x, y, b, t] = o.feld;
	return o.auf === 'n' ? [x, y - b, b, b] : o.auf === 's' ? [x, y + t, b, b] : o.auf === 'w' ? [x - t, y, t, t] : [x + b, y, t, t];
};

describe('Umriss eines Raums', () => {
	it('Rechteck, um die Ecke, und Teile, die nur zusammen eins ergeben', () => {
		expect(umriss([[0, 0, 2, 3]])).toEqual([[0, 0], [2, 0], [2, 3], [0, 3]]);
		expect(umriss([[0, 0, 4, 2], [2, 2, 2, 3]])).toEqual([[0, 0], [4, 0], [4, 5], [2, 5], [2, 2], [0, 2]]);
		expect(umriss([[0, 0, 2, 3], [2, 0, 1, 3], [1, 1, 1, 1]])).toHaveLength(4);
	});
	it('getrennte Teile, ein Loch und nur eine gemeinsame Ecke sind kein Raum', () => {
		expect(umriss([[0, 0, 1, 1], [2, 0, 1, 1]])).toBeNull();
		expect(umriss([[0, 0, 3, 1], [0, 1, 1, 1], [2, 1, 1, 1], [0, 2, 3, 1]])).toBeNull();
		expect(umriss([[0, 0, 1, 1], [1, 1, 1, 1]])).toBeNull();
	});
	it('freier Platz weicht aus und bevorzugt, was für den Namen reicht', () => {
		expect(freier_platz([[0, 0, 4, 4]], [], [2, 1])).toEqual([0, 0, 4, 4]);
		const frei = freier_platz([[0, 0, 4, 4]], [[0, 0, 4, 1.5], [0, 3, 1, 1]], [2, 1])!;
		expect(frei[1]).toBeGreaterThanOrEqual(1.5);
		expect(frei[2]).toBeGreaterThanOrEqual(2);
		expect(freier_platz([[0, 0, 1, 1]], [[-1, -1, 5, 5]], [1, 1])).toBeNull();
	});
});

describe('Ohne Grundriss', () => {
	const NAMEN = ['Flur', 'Bad', 'HWR', 'Ida', 'Emil', 'Arbeitszimmer', 'Küche', 'WC', 'Esszimmer', 'Schlafzimmer', 'Keller', 'Studio', 'Ankleide', 'Abstellraum'];
	it('jeder Raum steht genau einmal da, mit Platz für den Namen, und jeder ist erreichbar', () => {
		for (let n = 1; n <= NAMEN.length; n++) {
			for (const gross of [-1, 0, n - 1]) {
				for (const ab of [0, 1, 4]) {
					const l = raeume('eg', ...[...NAMEN, ...NAMEN.map((x) => `${x} 2`)].slice(ab, ab + n));
					if (l[gross]) l[gross].gross = true;
					const [b, ...rest] = zeichne([EG], l);
					const wo = `${n} Räume ab ${ab}, groß ${gross}`;
					expect(rest).toEqual([]);
					expect(b.zimmer.map((x) => x.raum!.id).sort(), wo).toEqual(l.map((x) => x.id).sort());
					for (const [i, x] of b.zimmer.entries()) {
						expect(x.umriss, wo).toHaveLength(4);
						expect(um(x)[3], `${wo}: ${x.raum!.name} tief`).toBeGreaterThan(1.4);
						for (const y of b.zimmer.slice(i + 1)) expect(x.feld.some((a) => y.feld.some((c) => schneidet(a, c))), `${wo}: ${x.raum!.name} und ${y.raum!.name}`).toBe(false);
						expect(x.text![2], `${wo}: ${x.raum!.name} breit`).toBeGreaterThan(1.4);
						// Zwei Zeilen; ohne Flur geht es von Zimmer zu Zimmer, da bleibt manchmal nur Platz für den Namen.
						expect(x.text![3], `${wo}: ${x.raum!.name} hoch`).toBeGreaterThan(l.some((y) => y.name.startsWith('Flur')) ? 0.7 : 0.42);
						expect(innen(x, x.text!), `${wo}: Schild von ${x.raum!.name}`).toBe(true);
					}
					// Türen gehören dem Zimmer, in das sie aufgehen. Bis auf einen hat jeder Raum eine.
					if (n > 1) expect(b.zimmer.flatMap((x) => x.oeffnungen).filter((o) => o.art === 'tuer' && !o.aussen), wo).toHaveLength(n - 1);
				}
			}
		}
	});
	it('steht eine Terrassentür oder ein Fenster offen, läuft der Flügel nicht durch den Namen', () => {
		for (const namen of [['Dining Room', 'Kitchen', 'Entryway', 'Living Room', 'Mudroom', 'Powder Room'], ['Schlafzimmer', 'Bad', 'Kinderzimmer', 'Flur oben', 'Ankleide'], ['Wohnküche', 'Flur', 'Schlafzimmer', 'Bad']]) {
			const l = raeume('eg', ...namen);
			const [b] = zeichne([EG], l, null, l.map((x) => g(`binary_sensor.${x.id}`, 'oeffnung', { raum: x.id, form: 'terrasse' })));
			const breit = huelle(b.zimmer.flatMap((x) => x.feld))[2];
			for (const x of b.zimmer) {
				const [nb, nt] = platz_fuer(x.raum!.name, breit);
				const [tx, ty, tb, tt] = x.text!;
				const name: Rechteck = [tx + (tb - nb) / 2, ty + (tt - nt) / 2, nb, nt];
				const offen = x.oeffnungen.filter((o) => o.art === 'fenster' && o.id).flatMap(fluegel);
				expect(offen.length, `${x.raum!.name} hat eine`).toBeGreaterThan(x.raum!.name.includes('Flur') || x.raum!.name === 'Entryway' ? -1 : 0);
				for (const { blatt } of offen) {
					const [ax, ay, bx, by] = blatt.slice(1).split(/[ L]/).map(Number);
					expect(schneidet([Math.min(ax, bx) - 0.05, Math.min(ay, by) - 0.05, Math.abs(ax - bx) + 0.1, Math.abs(ay - by) + 0.1], name), `${namen[0]}: ${x.raum!.name}`).toBe(false);
				}
			}
		}
	});
	it('kein Möbel steht im Namen, in einer Tür, in einem anderen oder außerhalb', () => {
		const l = [...raeume('eg', 'Wohnzimmer', 'Küche', 'Flur', 'Gäste-WC', 'HWR', 'Büro'), ...raeume('og', 'Schlafzimmer', 'Ankleide', 'Bad', 'Kinderzimmer', 'Kinderbad', 'Flur oben')];
		l[0].gross = true;
		const alle = zeichne([EG, OG], l);
		expect(alle.flatMap((b) => b.zimmer.flatMap((x) => x.moebel)).length).toBeGreaterThan(20);
		for (const [x, da] of alle.flatMap((b) => b.zimmer.map((x) => [x, b.zimmer] as const))) {
			const tueren = da.flatMap((y) => y.oeffnungen).filter((o) => o.art === 'tuer').map(schwung).filter((s) => innen(x, s));
			for (const [i, m] of x.moebel.entries()) {
				const wo = `${m.was} in ${x.raum!.name}`;
				expect(innen(x, m.feld), `${wo} draußen`).toBe(true);
				expect(schneidet(m.feld, x.text!), `${wo} im Namen`).toBe(false);
				expect(tueren.some((s) => schneidet(m.feld, s)), `${wo} in der Tür`).toBe(false);
				expect(x.treppen.some((s) => schneidet(m.feld, s.feld)), `${wo} auf der Treppe`).toBe(false);
				for (const y of x.moebel.slice(i + 1)) expect(schneidet(m.feld, y.feld), `${wo} in ${y.was}`).toBe(false);
			}
		}
	});
	it('Flur in der Mitte, der große Raum darunter, die Treppe auf beiden Etagen an derselben Stelle', () => {
		const l = [...raeume('eg', 'Wohnzimmer', 'Küche', 'Flur', 'HWR'), ...raeume('og', 'Ida', 'Emil', 'Flur oben', 'Bad')];
		l[0].gross = true;
		const alle = zeichne([OG, EG], l);
		expect(alle.map((b) => b.id)).toEqual(['eg', 'og']);
		const [kueche, flur, hwr, wohnen] = ['küche', 'flur', 'hwr', 'wohnzimmer'].map((id) => um(zimmer(alle, id)));
		expect(kueche[0]).toBeLessThan(flur[0]);
		expect(flur[0]).toBeLessThan(hwr[0]);
		expect(wohnen[1]).toBeGreaterThan(flur[1] + flur[3]);
		expect(wohnen[2]).toBeGreaterThan(9);
		expect(zimmer(alle, 'flur').treppen).toHaveLength(1);
		expect(zimmer(alle, 'flur').treppen[0].feld).toEqual(zimmer(alle, 'flur_oben').treppen[0].feld);
		// In einer Wohnung gibt es keine.
		expect(zimmer(zeichne([EG], l.slice(0, 4)), 'flur').treppen).toEqual([]);
	});
	it('ein WC wird kleiner als ein Schlafzimmer', () => {
		const alle = zeichne([EG], raeume('eg', 'Schlafzimmer', 'WC', 'Büro', 'Bad', 'Flur'));
		expect(um(zimmer(alle, 'wc'))[3]).toBeLessThan(um(zimmer(alle, 'schlafzimmer'))[3] * 0.8);
	});
	it('Rollläden und Fenster kommen an die Außenwand ihres Raums, ein Kontakt hinter dem Rollladen nicht doppelt', () => {
		const l = raeume('eg', 'Wohnzimmer', 'Küche', 'Flur', 'Bad');
		l[0].gross = true;
		const alle = zeichne([EG], l, null, [
			g('cover.a', 'rollladen', { raum: 'wohnzimmer', tuer: 'sensor.a' }), g('sensor.a', 'oeffnung', { raum: 'wohnzimmer', form: 'terrasse' }),
			g('cover.b', 'rollladen', { raum: 'wohnzimmer' }), g('sensor.k', 'oeffnung', { raum: 'küche', form: 'fenster' }),
			g('binary_sensor.haustuer', 'oeffnung', { raum: 'flur', form: 'tuer' }), g('binary_sensor.innen', 'oeffnung', { raum: 'bad', form: 'tuer', innen: true })
		]);
		expect(zimmer(alle, 'wohnzimmer').oeffnungen.filter((o) => o.art === 'fenster').map((o) => o.id).sort()).toEqual(['cover.a', 'cover.b']);
		expect(zimmer(alle, 'küche').oeffnungen.find((o) => o.art === 'fenster')).toMatchObject({ id: 'sensor.k', aussen: true });
		expect(zimmer(alle, 'flur').oeffnungen.find((o) => o.art === 'tuer' && o.aussen)).toMatchObject({ id: 'binary_sensor.haustuer', auf: 's' });
		// Ohne Kontakt bekommt das Bad trotzdem ein Fenster.
		expect(zimmer(alle, 'bad').oeffnungen.filter((o) => o.art === 'fenster').map((o) => o.id)).toEqual([null]);
	});
});

describe('Draußen und Dach', () => {
	const l = [...raeume('eg', 'Wohnzimmer', 'Küche', 'Flur'), ...raeume('draussen', 'Garage', 'Garten', 'Gartenhaus'), ...raeume('dach', 'Dachboden')];
	it('ein einzelner Dachboden ist das Dach auf dem Grundstück, der Garten der Grund darunter', () => {
		const alle = zeichne([DACH, DRAUSSEN, EG], l, null, [g('cover.tor', 'tor', { raum: 'garage' })]);
		expect(alle.map((b) => b.id)).toEqual(['eg', 'draussen']);
		expect(alle[1].zimmer.map((x) => [x.raum!.id, x.art])).toEqual([['garten', 'boden'], ['garage', 'zimmer'], ['gartenhaus', 'zimmer'], ['dachboden', 'dach-quer']]);
		expect(zimmer(alle, 'garage').oeffnungen).toMatchObject([{ art: 'tor', id: 'cover.tor' }]);
		const frei = ['garage', 'gartenhaus', 'dachboden'].map((id) => um(zimmer(alle, id)));
		for (const [i, a] of frei.entries()) for (const b of [...frei.slice(i + 1), zimmer(alle, 'garten').text!]) expect(schneidet(a, b)).toBe(false);
	});
	it('mehrere Räume unterm Dach sind eine Etage wie jede andere', () => {
		expect(zeichne([DACH, EG], [...l.slice(0, 3), ...raeume('dach', 'Studio', 'Bad oben')]).map((b) => b.id)).toEqual(['eg', 'dach']);
	});
	it('Module liegen nur auf dem Dach, wenn es eine Anlage gibt', () => {
		const mit = (sonne: number | null) => blaetter(h([], l, { etagen: [EG, DRAUSSEN, DACH], leistung: { netz: 100, sonne, haus: null } })).flatMap((b) => b.zimmer.flatMap((x) => x.moebel)).filter((m) => m.was === 'solar').length;
		expect(mit(0)).toBe(1);
		expect(mit(null)).toBe(0);
	});
	it('alle Blätter sind gleich hoch, sonst springt beim Blättern die Seite', () => {
		const v = zeichne([EG, DRAUSSEN, DACH], l).map((b) => b.rahmen[3] / b.rahmen[2]);
		expect(Math.max(...v) - Math.min(...v)).toBeLessThan(0.01);
	});
});

describe('Das Haus ragt aus dem Bild', () => {
	/** Rechts und unten steht das Dach über den Garten hinaus, die Einfahrt nach rechts. */
	const plan = (mehr: object = {}, garten: Rechteck = [0, 0, 20, 20]): Grundriss => ({
		wand: 0.3,
		etagen: { draussen: { raeume: { garten: { feld: [garten], boden: true }, garage: { feld: [[2, 2, 6, 5]] }, dachboden: { feld: [[12, 9, 14, 12]], dach: 'quer' } }, pflaster: [[8.3, 2, 30, 5]], tueren: [], moebel: [], ...mehr } }
	});
	const zeigen = (g: Grundriss) => zeichne([DRAUSSEN, DACH], [...raeume('draussen', 'Garten', 'Garage'), ...raeume('dach', 'Dachboden')], g);
	it('das Blatt ist so groß wie der Garten, nicht wie das Dach oder die Einfahrt', () => {
		const [b] = zeigen(plan());
		expect(b.rahmen).toEqual([0, 0, 20, 20]);
		// Gezeichnet wird das ganze Dach, sonst läge der First falsch.
		expect(um(zimmer([b], 'dachboden'))).toEqual([12, 9, 14, 12]);
		expect(zu_sehen(um_zimmer(zimmer([b], 'dachboden')), b)).toEqual([12, 9, 8, 11]);
		expect(zu_sehen(um_zimmer(zimmer([b], 'garage')), b)).toEqual([2, 2, 6, 5]);
	});
	it('der Name steht im sichtbaren Teil', () => {
		const [b] = zeigen(plan());
		const [x, y, breit, tief] = zimmer([b], 'dachboden').text!;
		expect([x >= 12, y >= 9, x + breit <= 20, y + tief <= 20]).toEqual([true, true, true, true]);
	});
	it('ein Raum mit Wänden ist immer ganz zu sehen, und was ganz neben dem Garten liegt, auch', () => {
		expect(zeigen(plan({}, [3, 0, 20, 20]))[0].rahmen).toEqual([1.8, 0, 21.2, 20]);
		expect(zeigen(plan({ pflaster: [[25, 2, 3, 3]] }))[0].rahmen).toEqual([0, 0, 28, 20]);
	});
	it('ohne Garten zählt alles, wie bisher', () => {
		const g = plan();
		delete (g.etagen!.draussen as { raeume: Record<string, unknown> }).raeume.garten;
		const [x, y, breit, tief] = zeigen(g)[0].rahmen;
		expect([x, y, x + breit >= 38.3, y + tief >= 21]).toEqual([1.8, 1.8, true, true]);
	});
	it('ein Raum um die Ecke wird passend zum sichtbaren Teil ausgeschnitten', () => {
		const [b] = zeigen(plan());
		const x = { ...zimmer([b], 'garage'), feld: [[10, 0, 20, 10], [10, 10, 5, 10]] as Rechteck[], umriss: umriss([[10, 0, 20, 10], [10, 10, 5, 10]])! };
		expect(ausschnitt(x)).toBe('polygon(0% 0%, 100% 0%, 100% 50%, 25% 50%, 25% 100%, 0% 100%)');
		expect(ausschnitt(x, zu_sehen(um_zimmer(x), b))).toBe('polygon(0% 0%, 200% 0%, 200% 50%, 50% 50%, 50% 100%, 0% 100%)');
	});
	it('was zwei Rechtecke gemeinsam haben', () => {
		expect(schnitt([0, 0, 4, 4], [2, 3, 5, 5])).toEqual([2, 3, 2, 1]);
		expect(schnitt([0, 0, 4, 4], [4, 0, 2, 2])).toBeNull();
		expect(schnitt([0, 0, 4, 4], [6, 6, 2, 2])).toBeNull();
	});
});

describe('Mit Grundriss', () => {
	const plan: Grundriss = {
		wand: 0.3,
		etagen: {
			eg: {
				raeume: { stube: { feld: [[0.3, 2.45, 5, 3], [3.45, 0.3, 1.85, 2.15]] }, flur: { feld: [[0.3, 0.3, 3, 2]], text: [1, 1, 1.5, 1] }, weg: { feld: [[5.45, 0.3, 2, 5.15]] } },
				tueren: [{ feld: [1, 2.3, 0.9, 0.15], band: 'o', auf: 's', id: 'binary_sensor.t' }, { feld: [3.3, 1, 0.15, 0.8] }, { feld: [1, 0, 1, 0.3], band: 'w', auf: 's' }],
				fenster: [{ feld: [0, 3, 0.3, 1.6], fluegel: 2, band: 's', id: 'cover.w' }],
				moebel: [['sofa', 0.4, 4.4, 2, 0.9, 's'], ['wc', 6, 0.4, 0.4, 0.5]]
			}
		}
	};
	const da = raeume('eg', 'Stube', 'Flur');
	const [b] = zeichne([EG], da, plan);
	it('Räume liegen, wo sie stehen, auch um die Ecke, und die Wände folgen von selbst', () => {
		expect(zimmer([b], 'stube').umriss).toHaveLength(6);
		expect(ausschnitt(zimmer([b], 'stube'))).toMatch(/^polygon\(.*63% 0%/);
		expect(ausschnitt(zimmer([b], 'flur'))).toBeNull();
		expect(b.rahmen).toEqual([0, 0, 7.75, 5.75]);
		expect(zimmer([b], 'flur').text).toEqual([1, 1, 1.5, 1]);
	});
	it('ein Raum, den Home Assistant nicht mehr kennt, bleibt leer stehen', () => {
		expect(b.zimmer.filter((x) => !x.raum)).toHaveLength(1);
	});
	it('Türen gehören dem Raum, in den sie aufgehen; ohne „auf“ sind sie ein Durchgang', () => {
		expect(zimmer([b], 'stube').oeffnungen).toMatchObject([{ art: 'tuer', quer: true, auf: 's', band: 'o', aussen: false, id: 'binary_sensor.t' }, { art: 'fenster', quer: false, auf: 'o', band: 's', fluegel: 2, aussen: true }]);
		expect(zimmer([b], 'flur').oeffnungen).toMatchObject([{ art: 'tuer', aussen: true, hinaus: false, auf: 's' }]);
		// Der Boden reicht bis in die Mitte der Öffnung, von beiden Seiten.
		expect(zimmer([b], 'flur').flaeche).toContain('M1 2.3h0.9v0.075');
		expect(zimmer([b], 'stube').flaeche).toContain('M1 2.375h0.9v0.075');
		expect(zimmer([b], 'stube').flaeche).toContain('M3.375 1h0.075v0.8');
	});
	it('ein Name darf neben dem Raum stehen, die Werte bleiben darin', () => {
		const [q] = zeichne([EG], raeume('eg', 'Bad'), { etagen: { eg: { raeume: { bad: { feld: [[0.3, 0.3, 2, 2]], text: [0.3, 2.6, 2, 0.5], wert: [0.3, 0.3, 2, 1] } } } } });
		expect(zimmer([q], 'bad')).toMatchObject({ daneben: true, wert: [0.3, 0.3, 2, 1] });
		expect(zimmer([b], 'flur')).toMatchObject({ daneben: false, wert: null });
	});
	it('Möbel stehen in dem Raum, in dem sie liegen', () => {
		expect(zimmer([b], 'stube').moebel).toEqual([{ was: 'sofa', feld: [0.4, 4.4, 2, 0.9], wand: 's' }]);
		expect(b.zimmer.find((x) => !x.raum)!.moebel).toHaveLength(1);
	});
	it('ein neuer Raum steht unter dem Haus statt zu fehlen, einer aus einer anderen Etage nur dort, wo der Plan ihn nennt', () => {
		const alle = zeichne([EG, OG], [...da, ...raeume('eg', 'Sauna'), ...raeume('og', 'Weg', 'Ida')], plan);
		expect(um(zimmer(alle, 'sauna'))[1]).toBeGreaterThan(5.7);
		expect(alle[0].zimmer.filter((x) => x.raum?.id === 'weg')).toHaveLength(1);
		expect(alle[1].zimmer.map((x) => x.raum!.id)).toEqual(['ida']);
	});
	it('nennt der Plan nur die Räume, ergänzt Hus den Rest', () => {
		const alle = zeichne([EG], raeume('eg', 'Bad', 'Flur'), { etagen: { eg: { raeume: { bad: { feld: [[0.3, 0.3, 3, 3]] }, flur: { feld: [[3.45, 0.3, 2, 3]] } } } } });
		expect(zimmer(alle, 'bad').moebel.map((m) => m.was)).toContain('dusche');
		expect(zimmer(alle, 'bad').oeffnungen.map((o) => o.art).sort()).toEqual(['fenster', 'tuer']);
		expect(zimmer(alle, 'bad').fliesen).not.toBe('');
	});
	it('auf allen Etagen bleibt Platz für die Haustüren an allen vier Rändern, auch wenn sie zu sind', () => {
		const grundriss: Grundriss = {
			etagen: {
				eg: {
					raeume: { flur: { feld: [[0.3, 0.3, 5, 4]] } },
					tueren: [
						{ feld: [2, 0, 1, 0.3], auf: 'n', id: 'binary_sensor.haustuer' },
						{ feld: [2, 4.3, 1.6, 0.3], auf: 's', fluegel: 2 },
						{ feld: [0, 1, 0.3, 0.9], auf: 'w' },
						{ feld: [5.3, 2, 0.3, 1.1], auf: 'o' }
					]
				},
				og: { raeume: { bad: { feld: [[0.3, 0.3, 5, 4]] } } }
			}
		};
		const rahmen = (stand: 'zu' | 'offen') => zeichne([EG, OG], [...raeume('eg', 'Flur'), ...raeume('og', 'Bad')], grundriss, [g('binary_sensor.haustuer', 'oeffnung', { raum: 'flur', form: 'tuer', stand })]).map((b) => b.rahmen);
		const [eg, og] = rahmen('zu');
		// Mit den runden Strichenden. Unten reicht die halbe Türbreite.
		expect(eg).toEqual([-0.95, -1.05, 7.7, 6.5]);
		expect(og).toEqual(eg);
		expect(rahmen('offen')).toEqual([eg, og]);
	});
	it('eine Schiebetür außen braucht Platz neben der Öffnung und nur eine Handbreit davor', () => {
		const [b] = zeichne([EG], raeume('eg', 'Flur'), { etagen: { eg: { raeume: { flur: { feld: [[0.3, 0.3, 5, 4]] } }, tueren: [{ feld: [0.5, 0, 1, 0.3], auf: 'n', schiebt: 'w' }] } } });
		expect(b.rahmen).toEqual([-0.55, -0.12, 6.15, 4.72]);
	});
	it('eine Schiebetür gehört dem Raum, vor dessen Wand sie läuft, und dort steht kein Möbel', () => {
		const mit = (tuer: object) => zimmer(zeichne([EG], raeume('eg', 'Ankleide', 'Flur'), { etagen: { eg: { raeume: { ankleide: { feld: [[0.3, 0.3, 4, 3.4]] }, flur: { feld: [[0.3, 3.85, 4, 2]] } }, tueren: [{ feld: [2, 3.7, 0.9, 0.15], ...tuer }] } } }), 'ankleide');
		const im_weg = (x: Zimmer) => x.moebel.filter((m) => schneidet(m.feld, [1.1, 3.6, 1.8, 0.1])).map((m) => m.was);
		const schiebt = mit({ schiebt: 'w', auf: 'n', id: 'binary_sensor.t' });
		expect(schiebt.oeffnungen[0]).toMatchObject({ art: 'tuer', schiebt: true, quer: true, band: 'w', auf: 'n', durchgang: false, id: 'binary_sensor.t' });
		expect(im_weg(schiebt)).toEqual([]);
		expect(im_weg(mit({ band: 'o', auf: 's' }))).toEqual(['schrank']);
	});
	it('ohne Maße reichen Zeilen: Was mehrfach dasteht, ist ein Raum', () => {
		const alle = zeichne([OG], raeume('og', 'Ida', 'Emil', 'Flur oben', 'Bad'), { etagen: { og: { zeilen: ['bad flur_oben ida', 'bad flur_oben emil', '- flur_oben emil'], hoehen: [2, 1, 1] } } });
		const [ida, emil, bad] = ['ida', 'emil', 'bad'].map((id) => um(zimmer(alle, id)));
		expect(ida[3] / (emil[3] - 0.15)).toBeCloseTo(1, 1);
		expect(emil[1]).toBeGreaterThan(ida[1] + ida[3]);
		expect(bad[3]).toBeLessThan(ida[3] + emil[3]);
		expect(ida[2] + bad[2]).toBeCloseTo(6.8, 1);
	});
	it('ob ein Raum über die ganze Breite geht, zählt nur, wo Hus ihn selbst anordnet', () => {
		const l = [...da, ...raeume('og', 'Ida', 'Emil'), ...raeume('draussen', 'Garten', 'Garage'), ...raeume('dach', 'Dachboden')];
		const selbst = (grundriss: Grundriss | null) => l.map((x) => x.id).filter((id) => selbst_angeordnet(h([], l, { etagen: [EG, OG, DRAUSSEN, DACH], grundriss }), id));
		expect(selbst(null)).toEqual(['stube', 'flur', 'ida', 'emil']);
		expect(selbst({ arten: { ida: 'kind' } })).toEqual(['stube', 'flur', 'ida', 'emil']);
		expect(selbst(plan)).toEqual(['ida', 'emil']);
		expect(selbst({ etagen: { ...plan.etagen, og: { zeilen: ['ida - emil'] } } })).toEqual([]);
	});
	it('rechnet nur neu, wenn sich am Haus etwas ändert, nicht bei jeder Lampe', () => {
		const haus = h([g('light.a', 'licht', { raum: 'flur', an: false })], da, { etagen: [EG], grundriss: plan });
		const alle = blaetter(haus);
		expect(blaetter({ ...haus, geraete: { 'light.a': { ...haus.geraete['light.a'], an: true } }, raeume: da.map((x) => ({ ...x, temperatur: 21 })) })).toBe(alle);
		expect(blaetter({ ...haus, raeume: [...da, ...raeume('eg', 'Bad')] })).not.toBe(alle);
	});
});

describe('Arbeitsplatten', () => {
	const kueche = (...moebel: PlanMoebel[]) => zimmer(zeichne([EG], raeume('eg', 'Küche'), { etagen: { eg: { raeume: { küche: { feld: [[0, 0, 4, 4]] } }, tueren: [], fenster: [], moebel } } }), 'küche');
	const U: PlanMoebel[] = [['zeile', 1.5, 0, 1.9, 0.6, 'n'], ['zeile', 3.4, 0, 0.6, 3.5, 'o'], ['zeile', 1.5, 2.8, 1.9, 0.7, 's']];
	it('stoßen sie aneinander, sind sie eine, auch über Eck: ein Rand ohne Naht', () => {
		const [platte, ...rest] = kueche(...U).moebel;
		expect(rest).toEqual([]);
		expect(platte).toMatchObject({ was: 'zeile', feld: [1.5, 0, 2.5, 3.5], wand: 'n', umriss: 'M0 0L2.5 0L2.5 3.5L0 3.5L0 2.8L1.9 2.8L1.9 0.6L0 0.6z' });
		// In jeder Reihenfolge dieselbe, auch wenn erst das letzte Teil die anderen verbindet.
		for (const l of [[U[0], U[2], U[1]], [U[2], U[1], U[0]]]) expect(kueche(...l).moebel.map((m) => m.umriss)).toEqual([platte.umriss]);
	});
	it('was darauf steht, ist so hell wie sie, alles andere so hell wie sein Platz', () => {
		const l = kueche(['kuehlschrank', 0, 0, 0.6, 0.6, 'w'], ...U, ['spuele', 2, 0.05, 0.8, 0.5, 'n'], ['kochfeld', 3.45, 1.5, 0.5, 0.75, 'o'], ['kaffeemaschine', 3.55, 2.95, 0.32, 0.42, 'so'], ['stuhl', 1.8, 3.55, 0.42, 0.42, 's']).moebel;
		expect(l.map((m) => m.was)).toEqual(['kuehlschrank', 'zeile', 'spuele', 'kochfeld', 'kaffeemaschine', 'stuhl']);
		expect(l.map((m) => m.platte?.length ?? 0)).toEqual([0, 3, 3, 3, 3, 0]);
	});
	it('eine allein, zwei getrennte, über Eck ohne gemeinsame Kante und ein Ring bleiben, wie sie sind', () => {
		for (const l of [[U[0]], [U[0], U[2]], [['zeile', 0, 0, 1, 0.6, 'n'], ['zeile', 1, 0.6, 1, 0.6, 'n']], [...U, ['zeile', 1.5, 0.6, 0.6, 2.2, 'w']]] as PlanMoebel[][]) {
			expect(kueche(...l).moebel).toEqual(l.map(([was, x, y, b, t, wand]) => ({ was, feld: [x, y, b, t], wand })));
		}
	});
	it('der Name darf weiter in ihrer Mitte stehen', () => {
		const rundum: PlanMoebel[] = [['zeile', 0, 0, 4, 0.6, 'n'], ['zeile', 0, 0.6, 0.6, 3.4, 'w'], ['zeile', 3.4, 0.6, 0.6, 3.4, 'o']];
		const x = kueche(...rundum);
		expect(x.moebel).toHaveLength(1);
		expect(x.text![0]).toBeGreaterThan(0.6);
		expect(x.text![0] + x.text![2]).toBeLessThan(3.4);
	});
});

describe('Türen und Fenster', () => {
	const o = (werte: Partial<Oeffnung>): Oeffnung => ({ art: 'tuer', feld: [2, 1, 0.2, 0.9], quer: false, auf: 'w', band: 'n', fluegel: 1, id: null, aussen: false, hinaus: false, durchgang: false, schiebt: false, hoehe: null, ...werte });
	it('hängt am Band, liegt bündig auf der Seite, zu der sie aufgeht, und schlägt einen Viertelkreis', () => {
		const [f] = fluegel(o({}));
		expect(f).toMatchObject({ blatt: 'M2 1L1.1 1', zu: 'M2 1L2 1.9', bogen: 'M1.1 1A0.9 0.9 0 0 0 2 1.9' });
		expect(fluegel(o({ band: 's', auf: 'o' }))[0]).toMatchObject({ blatt: 'M2.2 1.9L3.1 1.9', bogen: 'M3.1 1.9A0.9 0.9 0 0 0 2.2 1' });
		expect(fluegel(o({ quer: true, feld: [2, 1, 0.9, 0.2], band: 'o', auf: 'n' }))[0]).toMatchObject({ blatt: 'M2.9 1L2.9 0.1', bogen: 'M2.9 0.1A0.9 0.9 0 0 0 2 1' });
	});
	it('zwei Flügel teilen sich das Fenster, der am Band ist der erste', () => {
		const l = fluegel(o({ art: 'fenster', quer: true, feld: [0, 5, 2, 0.3], auf: 'n', band: 'o', fluegel: 2 }));
		expect(l.map((f) => f.feld)).toEqual([[1, 5, 1, 0.3], [0, 5, 1, 0.3]]);
		expect(l[0].blatt).toMatch(/^M2 .*L2 /);
	});
	it('eine Schiebetür fährt vor der Wand zur Seite, zwei Flügel fahren auseinander', () => {
		const quer = { quer: true, feld: [2, 1, 0.9, 0.2] as Rechteck, schiebt: true };
		expect(fluegel(o({ ...quer, band: 'w', auf: 'n' }))).toMatchObject([{ zu: 'M2 0.93L2.9 0.93', blatt: 'M2 0.93L1.1 0.93', bogen: 'M2 0.93L2.9 0.93' }]);
		expect(fluegel(o({ ...quer, band: 'o', auf: 's' }))).toMatchObject([{ zu: 'M2.9 1.27L2 1.27', blatt: 'M2.9 1.27L3.8 1.27' }]);
		expect(fluegel(o({ schiebt: true, band: 's', auf: 'o' }))).toMatchObject([{ zu: 'M2.27 1.9L2.27 1', blatt: 'M2.27 1.9L2.27 2.8' }]);
		expect(fluegel(o({ ...quer, feld: [2, 1, 2, 0.2], band: 'w', auf: 'n', fluegel: 2 })).map((f) => f.blatt)).toEqual(['M2 0.93L1 0.93', 'M4 0.93L5 0.93']);
	});
});

describe('Prüfen', () => {
	const eg = (e: unknown) => ({ etagen: { eg: e } });
	const raum = { a: { feld: [[0, 0, 3, 3]] } };
	it.each<[string, unknown, string]>([
		['kein Objekt', [], 'Objekt'],
		['das alte Format', { moebel: { a: ['bett'] }, schornstein: true }, 'moebel, schornstein kennt Hus nicht'],
		['eine unbekannte Art', { arten: { a: 'thronsaal' } }, 'arten'],
		['eine Wand aus Text', { wand: '0.3' }, 'wand'],
		['eine Etage ohne Räume', eg({ raeume: {} }), 'raeume'],
		['ein Raum ohne Feld', eg({ raeume: { a: {} } }), '„a“: „feld“'],
		['drei Zahlen statt vier', eg({ raeume: { a: { feld: [[0, 0, 3]] } } }), '„a“: „feld“'],
		['eine Zahl als Text', eg({ raeume: { a: { feld: [[0, 0, 3, '3"/><script>']] } } }), '„a“: „feld“'],
		['eine Breite von null', eg({ raeume: { a: { feld: [[0, 0, 0, 3]] } } }), '„a“: „feld“'],
		['getrennte Teile', eg({ raeume: { a: { feld: [[0, 0, 1, 1], [3, 0, 1, 1]] } } }), 'hängen nicht zusammen'],
		['zwei Räume übereinander', eg({ raeume: { a: { feld: [[0, 0, 3, 3]] }, b: { feld: [[2, 2, 3, 3]] } } }), '„a“ und „b“ überschneiden sich'],
		['ein Raum in zwei Etagen', { etagen: { eg: { raeume: raum }, og: { raeume: raum } } }, '„a“ steht in „eg“ und in „og“'],
		['ein Schild aus Text', eg({ raeume: { a: { feld: [[0, 0, 3, 3]], wert: 'links' } } }), '„wert“ ist ein Rechteck'],
		['eine Tür nach oben', eg({ raeume: raum, tueren: [{ feld: [0, 0, 1, 1], auf: 'oben' }] }), '„tueren“, Nummer 1'],
		['eine Schiebetür quer durch die Wand', eg({ raeume: raum, tueren: [{ feld: [0, 3, 1, 0.2], schiebt: 'n', auf: 's' }] }), '„tueren“, Nummer 1, stimmt „schiebt“ nicht'],
		['eine Schiebetür ohne Seite', eg({ raeume: raum, tueren: [{ feld: [0, 3, 1, 0.2], schiebt: 'w' }] }), '„tueren“, Nummer 1, stimmt „schiebt“ nicht'],
		['eine Schiebetür mit Band', eg({ raeume: raum, tueren: [{ feld: [0, 3, 1, 0.2], schiebt: 'w', auf: 's', band: 'o' }] }), '„tueren“, Nummer 1, stimmt „schiebt“ nicht'],
		['ein Fenster zum Schieben', eg({ raeume: raum, fenster: [{ feld: [0, 3, 1, 0.2], schiebt: 'w', auf: 's' }] }), '„fenster“, Nummer 1, stimmt „schiebt“ nicht'],
		['ein unbekanntes Möbel', eg({ raeume: raum, moebel: [['bett', 0, 0, 1, 2, 'n'], ['thron', 0, 0, 1, 1]] }), '„moebel“, Nummer 2'],
		['eine Treppe ohne Richtung', eg({ raeume: raum, treppen: [{ feld: [0, 0, 1, 3] }] }), 'treppen'],
		['ein fremdes Feld', eg({ raeume: raum, teppich: [] }), 'teppich'],
		['zu wenige Räume in einer Zeile', eg({ zeilen: ['a b c', 'a b'] }), 'Zeile 2 stehen 2'],
		['Höhen passen nicht', eg({ zeilen: ['a b c'], hoehen: [1, 2] }), 'hoehen'],
		['ein zerrissener Raum', eg({ zeilen: ['a b a'] }), '„a“ hängen nicht'],
		['Spalten als Text', { spalten: ['1'] }, 'spalten']
	])('%s wird abgelehnt', (_, w, text) => expect(grundriss_fehler(w)).toContain(text));
	it('eine Schiebetür mit Richtung und Seite ist in Ordnung', () => {
		expect(grundriss_fehler(eg({ raeume: raum, tueren: [{ feld: [0, 3, 1, 0.2], schiebt: 'w', auf: 's', id: 'binary_sensor.t' }, { feld: [3, 0, 0.2, 1], schiebt: 's', auf: 'w' }] }))).toBeNull();
	});
	it('Ziegel gehören auf ein Dach und sind aus Schiefer oder rot', () => {
		const mit = (raum: object) => ({ etagen: { draussen: { raeume: { boden: { feld: [[0, 0, 9, 9]], ...raum } } } } });
		for (const ziegel of ['rot', 'schiefer']) expect(grundriss_fehler(mit({ dach: 'quer', ziegel }))).toBeNull();
		for (const raum of [{ ziegel: 'rot' }, { dach: 'quer', ziegel: 'blau' }, { dach: 'laengs', ziegel: true }]) expect(grundriss_fehler(mit(raum))).toContain('„ziegel“');
		const rot = (raum: object) => zimmer(zeichne([DRAUSSEN, DACH], raeume('dach', 'Dachboden'), { etagen: { draussen: { raeume: { dachboden: { feld: [[0, 0, 9, 9]], dach: 'quer', ...raum } } } } }), 'dachboden').rote_ziegel;
		expect([rot({ ziegel: 'rot' }), rot({ ziegel: 'schiefer' }), rot({})]).toEqual([true, false, false]);
	});
	it('Garten, Dach und Garage dürfen übereinanderliegen', () => {
		expect(grundriss_fehler({})).toBeNull();
		expect(grundriss_fehler({ spalten: [1, 2], etagen: { eg: { zeilen: ['a -', '- b'] }, draussen: { raeume: { garten: { feld: [[0, 0, 20, 20]], boden: true }, garage: { feld: [[1, 1, 5, 5]], wand: 0.2 }, dach: { feld: [[8, 4, 9, 9]], dach: 'laengs' } } } } })).toBeNull();
	});
});

describe('Die Anleitung', () => {
	const text = readFileSync(new URL('../../docs/einrichtung.md', import.meta.url), 'utf8').split('## `grundriss`')[1].split('## `leuchten`')[0];
	const beispiele = [...text.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]).einstellungen.grundriss as Grundriss);
	it('zeigt Beispiele, die Hus so zeichnet, wie sie gemeint sind', () => {
		expect(beispiele).toHaveLength(6);
		const [zwei] = zeichne([EG], raeume('eg', 'Wohnzimmer', 'Küche', 'Flur'), beispiele[2]);
		expect(um(zimmer([zwei], 'wohnzimmer'))[2] / um(zimmer([zwei], 'flur'))[2]).toBeCloseTo(2, 1);
		const [b] = zeichne([EG], raeume('eg', 'Flur', 'Wohnzimmer'), beispiele[3]);
		expect(zimmer([b], 'wohnzimmer').moebel).toHaveLength(2);
		expect(zimmer([b], 'wohnzimmer').oeffnungen).toMatchObject([{ art: 'tuer', aussen: false }, { art: 'fenster', id: 'cover.rollladen_1' }]);
		expect(zeichne([DRAUSSEN], raeume('draussen', 'Garten'), beispiele[5])[0].maeher).toEqual([{ id: 'lawn_mower.rasmus', ort: [-2.6, 4.6], drehung: 90 }]);
	});
});

describe('Das Spielhaus', () => {
	const plan = spielhaus.einstellungen.grundriss as unknown as Grundriss;
	const l = Object.entries(plan.etagen!).flatMap(([etage, e]) => Object.keys((e as { raeume: object }).raeume).map((id) => r(id, { etage: id === 'dachboden' ? 'dach' : etage })));
	const alle = zeichne([EG, OG, DACH, DRAUSSEN], l, plan);
	it('ist ein gültiger Grundriss mit jedem Raum auf einem Blatt', () => {
		expect(grundriss_fehler(plan)).toBeNull();
		expect(alle.map((b) => b.id)).toEqual(['eg', 'og', 'draussen']);
		expect(alle.flatMap((b) => b.zimmer.map((x) => x.raum?.id)).sort()).toEqual(l.map((x) => x.id).sort());
	});
	it('jedes Möbel, jede Tür und jedes Fenster gehört zu einem Raum, und kein Name liegt darauf', () => {
		const e = Object.values(plan.etagen!) as { moebel: unknown[]; tueren: { auf?: string }[]; fenster: unknown[]; tore?: unknown[] }[];
		const da = alle.flatMap((b) => b.zimmer);
		expect(da.flatMap((x) => x.moebel)).toHaveLength(e.flatMap((x) => x.moebel).length);
		expect(da.flatMap((x) => x.oeffnungen)).toHaveLength(e.flatMap((x) => [...x.tueren.filter((t) => t.auf), ...x.fenster, ...(x.tore ?? [])]).length);
		for (const x of da) for (const m of x.moebel) expect(schneidet(m.feld, x.text!), `${m.was} in ${x.raum!.id}`).toBe(false);
	});
	it('vor jeder Tür ist Platz, auf beiden Seiten', () => {
		for (const b of alle) {
			const steht = b.zimmer.flatMap((x) => [...x.moebel.map((m) => [m.was, m.feld] as const), ...x.treppen.map((t) => ['treppe', t.feld] as const)]);
			for (const o of b.zimmer.flatMap((x) => x.oeffnungen).filter((x) => x.art === 'tuer')) {
				const [x, y, breit, tief] = o.feld;
				const davor: Rechteck = breit > tief ? [x, y - 0.6, breit, tief + 1.2] : [x - 0.6, y, breit + 1.2, tief];
				for (const [was, feld] of steht) expect(schneidet(feld, davor) || schneidet(feld, schwung(o)), `${was} vor der Tür bei ${x} | ${y} (${b.id})`).toBe(false);
			}
		}
	});
});

describe('Möbel und Schilder', () => {
	it('jedes Stück lässt sich in jeder Größe zeichnen', () => {
		for (const was of STUECKE) for (const [b, t] of [[0.3, 0.3], [1, 2], [4, 0.6]]) {
			const teile = zeichnen(was, b, t);
			expect(teile.length, was).toBeGreaterThan(0);
			for (const { d } of teile) expect(d, `${was} ${b}×${t}`).not.toMatch(/NaN|undefined|Infinity/);
		}
		for (const l of Object.values(AUSSTATTUNG)) for (const [was] of l) expect(STUECKE).toContain(was);
	});
	it('zeichnet so viele Solarmodule, wie auf das Feld passen', () => {
		const module = (b: number, t: number) => zeichnen('solar', b, t).find((x) => x.wie === 'voll')!.d.match(/M/g)!.length;
		expect([module(7, 3.78), module(4, 5.04), module(1, 1.26), module(0.3, 0.3)]).toEqual([21, 16, 1, 1]);
	});
	it('erkennt Zimmer am Namen, Kinder nicht', () => {
		expect(['Schlafzimmer', 'Kinderbad', 'Bad', 'Gäste-WC', 'Gartenhaus', 'Garten', 'HWR', 'Küche', 'Treppenhaus', 'Dachboden', 'Büro'].map(art_von)).toEqual(['schlafen', 'wanne', 'bad', 'wc', 'schuppen', 'garten', 'hwr', 'kueche', 'flur', 'dachboden', 'buero']);
		expect(art_von('Ida')).toBeNull();
	});
	it('nennt, was läuft, aber nichts Leises', () => {
		const m: Haus = h([g('w', 'maschine', { raum: 'x', an: true, symbol: 'waschmaschine' }), g('z', 'maschine', { raum: 'x', an: true, symbol: 'heizung', leise: true })], [r('x')]);
		expect(raum_stand(m, m.raeume[0]).laufend).toEqual(['waschmaschine']);
	});
	it('Lagen für CSS sind Prozente des Blatts', () => {
		expect(lage([2, 1, 5, 2.5], [0, 0, 10, 10])).toBe('left:20%;top:10%;width:50%;height:25%');
	});
});
