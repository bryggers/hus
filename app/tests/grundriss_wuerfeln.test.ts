/**
 * Der Grundriss für jedes Haus und jeden Plan, den Hus annimmt. „Jetzt“ zeichnet ihn auf dem
 * Server: Wirft er, ist die Seite weg, auf der steht, ob das Tor offen ist. Gewürfelt, damit
 * auch das vorkommt, woran niemand gedacht hat.
 */
import { describe, expect, it } from 'vitest';
import { blaetter, fluegel, genannt, lage, ausschnitt, plan_schluessel, type Blatt, type Grundriss, type PlanEtage, type PlanOeffnung, type PlanRaum } from '#lib/grundriss';
import { umriss, type Himmel, type Rechteck } from '#lib/flaechen';
import type { Etage, Geraet, Haus, Raum } from '#lib/haus';
import { raum_stand } from '#lib/hausbild';
import { ARTEN, STUECKE, zeichnen } from '#lib/moebel';
import { aenderbar, als_plan, anordnung_aus, aussen, daneben, einmitten, festgehalten, gezeichnet, herausnehmen, messen, tauschen, wand_ziehen, type Anordnung } from '#lib/planer';
import { grundriss_fehler } from '#lib/server/grundriss_pruefen';
import { eingesetzt, plan_von, umgezogen } from '#lib/umraeumen';
import { g, h, r as raum } from './hilfe';
import { AUSGESUCHT, GEDULD, gewuerfelt, type Wuerfel } from './zufall';

const RUNDEN = 400;
const NAMEN = ['Flur', 'Bad', 'HWR', 'Ida', 'Emil', 'Küche', 'WC', 'Wohnzimmer', 'Schlafzimmer', 'Keller', 'Garage', 'Garten', 'Gartenhaus', 'Dachboden', 'Studio', 'Treppenhaus', 'x', 'Ein Zimmer mit einem wirklich sehr langen Namen, den niemand kürzen wollte', '夜', ' '];
const HIMMEL: Himmel[] = ['n', 'o', 's', 'w'];

function haus(r: Wuerfel) {
	const etagen: Etage[] = r.einige([{ id: 'eg', name: 'Unten', art: 'haus', rang: 0 }, { id: 'og', name: 'Oben', art: 'haus', rang: 1 }, { id: 'keller', name: 'Keller', art: 'haus', rang: -1 }, { id: 'dach', name: 'Dach', art: 'dach', rang: 9 }, { id: 'draussen', name: 'Draußen', art: 'draussen', rang: -9 }, { id: 'garten', name: 'Garten', art: 'draussen', rang: -8 }, { id: 'ohne', name: 'Ohne Etage', art: 'haus', rang: -98 }] as Etage[], 0.6);
	if (!etagen.length) etagen.push({ id: 'eg', name: 'Unten', art: 'haus', rang: 0 });
	const raeume: Raum[] = Array.from({ length: r.ganz(0, 14) }, (_, i) => raum(`r${i}`, { name: r.eins(NAMEN), etage: r.eins(etagen).id, rang: r.ganz(1, 3), gross: r.mal(0.15), temperatur: r.eins([null, 21.5, -3]) }));
	const geraete: Geraet[] = Array.from({ length: r.ganz(0, 25) }, (_, i) => {
		const art = r.eins(['rollladen', 'oeffnung', 'tor', 'licht', 'maschine', 'tv'] as const);
		return g(`${art}.${i}`, art, { raum: r.mal(0.1) ? null : `r${r.ganz(0, 15)}`, form: r.eins(['fenster', 'terrasse', 'tuer'] as const), innen: r.mal(0.1), stand: r.eins(['zu', 'offen', 'gekippt', null] as const), weg: r.mal(0.1), pos: r.eins([0, 30, 100, null]), an: r.mal(0.5), ...(r.mal(0.3) ? { tuer: `oeffnung.${r.ganz(0, 25)}` } : {}) });
	});
	return { alle: etagen, etagen: etagen.filter((e) => raeume.some((x) => x.etage === e.id)), raeume, geraete, leistung: r.mal(0.5) ? { netz: 1, sonne: r.eins([null, 5]), haus: null } : null };
}

/** Räume auf einem Raster, dann überschneidet sich nichts. Manche gehen um die Ecke. */
function etage(r: Wuerfel, ids: string[]): PlanEtage {
	const raeume: Record<string, PlanRaum> = {};
	const mass = () => Math.round((0.4 + r.zahl() * 5) * r.eins([1, 10, 100, 1000])) / r.eins([1, 10, 100, 1000]);
	const krumm = (n: number) => Math.min(400, Math.max(0.05, n));
	ids.forEach((id, i) => {
		const [x, y] = [(i % 4) * 12 + r.eins([0, 0.3, 0.333, -5]), Math.floor(i / 4) * 12];
		const [b, t] = [krumm(Math.min(6, mass())), krumm(Math.min(6, mass()))];
		const feld: Rechteck[] = [[x, y, b, t]];
		if (r.mal(0.3)) feld.push([x, y + t, Math.max(0.05, b * r.eins([0.5, 1])), r.eins([1, 2.5])]);
		if (r.mal(0.1)) feld.push([x, y, b, t]);
		raeume[id] = { feld, ...(r.mal(0.3) ? { text: [x + 0.1, y + 0.1, 1, 1] } : {}), ...(r.mal(0.1) ? { wert: [x, y, 0.5, 0.5] } : {}), ...(r.mal(0.2) ? { licht: r.eins([[], [[x + 1, y + 1]], [[-400, 400]]]) } : {}), ...(r.mal(0.1) ? { wand: r.eins([0.01, 1]) } : {}), ...(r.mal(0.1) ? { boden: true } : r.mal(0.1) ? { dach: r.eins(['quer', 'laengs'] as const) } : {}) };
	});
	const irgendwo = (): Rechteck => [r.ganz(-10, 50), r.ganz(-10, 40), r.eins([0.021, 0.15, 0.9, 3]), r.eins([0.021, 0.15, 0.9, 3])];
	const oeffnung = (): PlanOeffnung => ({ feld: irgendwo(), ...(r.mal(0.5) ? { id: `oeffnung.${r.ganz(0, 25)}` } : {}), ...(r.mal(0.5) ? { band: r.eins(HIMMEL) } : {}), ...(r.mal(0.6) ? { auf: r.eins(HIMMEL) } : {}), ...(r.mal(0.3) ? { fluegel: r.eins([1, 2]) } : {}) });
	const schiebetuer = (): PlanOeffnung => ({ feld: irgendwo(), ...r.eins([{ schiebt: 'w', auf: 'n' }, { schiebt: 'o', auf: 's' }, { schiebt: 'n', auf: 'w' }] as const), ...(r.mal(0.5) ? { fluegel: 2 } : {}) });
	const l = <T>(f: () => T, wie_oft = 0.4): T[] | undefined => (r.mal(wie_oft) ? Array.from({ length: r.ganz(0, 5) }, f) : undefined);
	const etage: Record<string, unknown> = {
		raeume, leer: l(irgendwo), tueren: l(() => (r.mal(0.3) ? schiebetuer() : oeffnung())), fenster: l(oeffnung), tore: l(oeffnung), pflaster: l(irgendwo), fliesen: l(irgendwo),
		treppen: l(() => ({ feld: irgendwo(), nach: r.eins(HIMMEL), ...(r.mal(0.5) ? { stufen: r.eins([0.5, 1, 7.5, 40]) } : {}) })), moebel: l(() => [r.eins(STUECKE), ...irgendwo(), ...(r.mal(0.5) ? [r.eins(HIMMEL)] : [])])
	};
	for (const k of Object.keys(etage)) if (etage[k] === undefined) delete etage[k];
	return etage as unknown as PlanEtage;
}
function plan(r: Wuerfel): Grundriss | null {
	if (r.mal(0.2)) return null;
	const frei = Array.from({ length: 16 }, (_, i) => `r${i}`).concat('gibt_es_nicht', 'constructor_');
	const etagen: NonNullable<Grundriss['etagen']> = {};
	for (const id of r.einige(['eg', 'og', 'keller', 'dach', 'draussen', 'garten', 'ohne', 'fremd'], 0.5)) {
		const ids = Array.from({ length: r.ganz(1, 6) }, () => frei.splice(r.ganz(0, frei.length - 1), 1)[0]).filter(Boolean);
		if (!ids.length) continue;
		// Ohne Maße: eine Zeile je Raum, manche Felder frei.
		if (r.mal(0.3)) etagen[id] = { zeilen: ids.map((x) => r.eins([`${x} ${x} -`, `- ${x} -`, `${x} - -`, '- - -'])), ...(r.mal(0.5) ? { hoehen: ids.map(() => r.eins([0.001, 1, 500])) } : {}), spalten: r.eins([[1, 1, 1], [0.01, 500, 3]]) };
		else etagen[id] = etage(r, ids);
	}
	return { ...(r.mal(0.9) ? { etagen } : {}), ...(r.mal(0.3) ? { wand: r.eins([0.01, 0.3, 1]) } : {}), ...(r.mal(0.4) ? { arten: Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`r${i}`, r.eins(ARTEN)])) } : {}) };
}

/** So große Häuser gibt es nur aus gewürfelten Zeilen, die nimmt der Server nicht an. */
const riesig = (x: Haus) => Object.values(x.grundriss?.etagen ?? {}).some((p) => 'raeume' in p && Object.values(p.raeume).some((y) => y.feld.flat().some((n) => Math.abs(n) > 500)));
/** Ein Handgriff im Editor, oder in Home Assistant geschieht etwas. `zurueck`: Das tat jemand hier, und so nimmt er es zurück. */
function handgriff(r: Wuerfel, x: Haus, alle: Etage[]): { was: string; danach: Haus; zurueck?: (y: Haus) => Haus } | null {
	const mit = (raeume: Raum[]) => ({ ...x, raeume, etagen: alle.filter((e) => raeume.some((y) => y.etage === e.id)) });
	const [was, wer] = [r.eins(['kommt', 'geht', 'zieht dort um', 'zieht hier um', 'raten', 'ziehen', 'ziehen', 'setzen', 'setzen'] as const), x.raeume.length ? r.eins(x.raeume) : null];
	if (was === 'kommt') return { was, danach: mit([...x.raeume, raum(`neu${r.ganz(1, 1_000_000)}`, { name: r.eins(NAMEN), etage: r.eins(alle).id })]) };
	if (!wer) return null;
	if (was === 'geht') return { was, danach: mit(x.raeume.filter((y) => y !== wer)) };
	if (was === 'zieht dort um') return { was, danach: mit(x.raeume.map((y) => (y === wer ? { ...y, etage: r.eins(alle).id } : y))) };
	/** Was davor gesichert war, auf jeder Etage, an der sich etwas tat, diese zuerst. Das Grundstück sichert die App nicht. */
	const wieder = (y: Haus, ...zuerst: string[]) => [...new Set([...zuerst, ...alle.map((e) => e.id)])].filter((e) => alle.find((z) => z.id === e)!.art !== 'draussen').reduce((z, e) => (JSON.stringify(plan_von(z, e)) === JSON.stringify(plan_von(x, e)) ? z : eingesetzt(z, e, plan_von(x, e), true)), y);
	if (was === 'zieht hier um') {
		// Wen die Datei gezeichnet hat, der bleibt dort.
		if ([...plan_schluessel(x).values(), 'draussen'].some((k) => gezeichnet(x.grundriss, k) && genannt(x.grundriss!.etagen![k]).includes(wer.id))) return null;
		const nach = r.eins(alle).id;
		return { was, danach: umgezogen(x, wer.id, nach, alle), zurueck: (y) => wieder(umgezogen(y, wer.id, wer.etage, alle), wer.etage, nach) };
	}
	const da = blaetter(x).filter((b) => aenderbar(x.grundriss, b));
	if (!da.length) return null;
	const b = r.eins(da);
	const p = anordnung_aus(b)!;
	const [id, anderer, s] = [r.eins(Object.keys(p)), r.eins(Object.keys(p)), r.eins(HIMMEL)];
	const neu: Anordnung | null = was === 'raten' ? null : was === 'ziehen' ? r.eins([wand_ziehen(p, id, s, r.zahl() * 4 - 2), messen(p, id, r.eins(['breite', 'tiefe'] as const), r.zahl() * 6)]) : id === anderer ? aussen(p, id, s) : r.mal(0.2) && !x.raeume.some((y) => y.id === id) ? herausnehmen(p, id) : r.mal(0.5) ? tauschen(p, id, anderer) : daneben(p, id, anderer, s);
	if (was !== 'raten' && !neu) return null;
	return { was, danach: eingesetzt(x, b.id, neu && als_plan(einmitten(neu), festgehalten(b))), zurueck: (y) => wieder(y, b.id) };
}

/** Alles, was in der Zeichnung landet, als ein Text. */
const alles = (l: Blatt[]) => JSON.stringify(l.map((b) => ({ ...b, zimmer: b.zimmer.map((x) => ({ ...x, raum: x.raum?.id, css: [lage(x.text ?? x.feld[0], b.rahmen), ausschnitt(x)], fluegel: x.oeffnungen.map(fluegel), moebel: x.moebel.map((m) => zeichnen(m.was, m.feld[2], m.feld[3])) })) })), (_, w) => (typeof w === 'number' && !Number.isFinite(w) ? 'NaN' : w));

describe('Gewürfelte Häuser und Pläne', () => {
	/** Nicht, unter welchem Schlüssel der Plan steht: Wer sichert, benennt ihn nach seiner Etage. */
	const bild = (x: Haus) => alles(blaetter(x).map((b) => ({ ...b, schluessel: null })));
	it('zeichnen sich immer, und kein Raum verschwindet oder steht zweimal da, auch wenn jemand umräumt und sich dabei das Haus ändert', { timeout: GEDULD }, async () => {
		let gueltig = 0;
		const wie_oft: Record<string, number> = {};
		await gewuerfelt(RUNDEN, (r) => {
			const { alle, etagen, raeume, geraete, leistung } = haus(r);
			const grundriss = plan(r);
			// Was Hus nicht annähme, zählt nicht.
			if (grundriss && grundriss_fehler(grundriss)) return;
			gueltig++;
			const wo = `${JSON.stringify({ raeume: raeume.map((x) => [x.id, x.name, x.etage]), grundriss })}`;
			const pruefen = (x: Haus, wo: string) => {
				let l: Blatt[] = [];
				expect(() => (l = blaetter(x)), wo).not.toThrow();
				expect(alles(l), wo).not.toMatch(/NaN|undefined|Infinity/);
				const da = l.flatMap((b) => b.zimmer.flatMap((z) => z.raum?.id ?? []));
				const falsch = [...x.raeume.filter((y) => !da.includes(y.id)).map((y) => `${y.id} fehlt`), ...da.filter((id, i) => da.indexOf(id) !== i).map((id) => `${id} doppelt`)];
				expect(falsch, wo).toEqual([]);
				expect(new Set(l.map((b) => b.id)).size, wo).toBe(l.length);
				for (const b of l) {
					expect(b.rahmen[2] > 0 && b.rahmen[3] > 0, wo).toBe(true);
					for (const z of b.zimmer) {
						expect(umriss(z.feld), wo).not.toBeNull();
						if (z.raum) expect(raum_stand(x, z.raum).vorlesen, wo).not.toMatch(/undefined|null|NaN/);
					}
				}
			};
			let x = h(geraete, raeume, { etagen, grundriss, leistung });
			pruefen(x, wo);
			for (let schritt = 1; schritt <= 5; schritt++) {
				const griff = handgriff(r, x, alle);
				if (!griff || riesig(griff.danach)) continue;
				const hier = `Schritt ${schritt}, ${griff.was}: ${JSON.stringify({ raeume: x.raeume.map((y) => [y.id, y.name, y.etage]), grundriss: x.grundriss })}`;
				wie_oft[griff.was] = (wie_oft[griff.was] ?? 0) + 1;
				pruefen(griff.danach, hier);
				if (griff.zurueck) {
					// Der Server nimmt es an, und zurückgenommen ist es genau wie davor.
					expect(griff.danach.grundriss && grundriss_fehler(griff.danach.grundriss), hier).toBeNull();
					expect(bild(griff.zurueck(griff.danach)), hier).toBe(bild(x));
				}
				x = griff.danach;
			}
		});
		// Sonst prüfte der Würfel nur, dass Hus ablehnt.
		if (!AUSGESUCHT) expect(gueltig).toBeGreaterThan(RUNDEN * 0.6);
		if (!AUSGESUCHT) expect(Math.min(...Object.values(wie_oft)), JSON.stringify(wie_oft)).toBeGreaterThan(RUNDEN * 0.1);
	});
});
