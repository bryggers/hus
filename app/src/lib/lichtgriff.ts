/**
 * Was ein Finger an einem Regler oder einer Ecke tut (lib/raumlicht.ts). Die Seite merkt sich zweierlei: das Licht, von dem aus jemand
 * gezogen hat, und wie es danach zuletzt brannte. Steht es noch so da, wird weiter von jenem aus gerechnet, und herunter und wieder
 * herauf ergibt dasselbe Licht. Sonst hat es jemand anders verstellt, und das neue gilt. Getestet (tests/lichtgriff.test.ts).
 */
import type { Geraet } from './haus';
import { auftrag, gestellt, hell, stand, verteilt } from './raumlicht';
import type { Auftrag, Werte } from './vorab';

/** `von`: Davon aus wird gerechnet. `zuletzt`: So brannte es zuletzt. `um`: wann von hier aus zuletzt etwas hinausging. */
type Gemerkt = { von: Werte; zuletzt: Werte; um: number };
/** Je Regler und Ecke. Bis zum Neuladen: Wer die Seite wechselt und zurückkommt, findet es wieder. */
const davor = new Map<string, Gemerkt>();
/** Je Lampe, die jemand auf 0 gezogen hat, wie hell sie davor war. Sie selbst kennt nur noch den letzten Zwischenwert, fast dunkel. */
const wieder = new Map<string, { hell: number; um: number }>();
/** Ging eine Lampe so viel später an oder aus als von hier aus, war es jemand anders. */
const FREMD_MS = 60_000;
/** So lange kommen nach einem Handgriff noch Meldungen von davor. */
const EBEN_MS = 3000;

const da = (l: Geraet[][]) => l.flat().filter((g) => !g.weg);
/** Sie ist an, sagt aber nicht, wie hell. Eben angemacht, sagt sie es gleich, manche sagt es nie. */
const unklar = (g: Geraet) => !g.weg && !!g.an && !!g.dimmbar && !g.hell;
const werte_von = (l: Geraet[][]): Werte => Object.fromEntries(da(l).map((g) => [g.id, !hell(g) ? 0 : g.dimmbar && g.hell ? g.hell : true]));
const brennt = (w: Werte) => Object.values(w).some(Boolean);
const seitdem_fremd = (g: Geraet, um: number) => g.seit * 1000 > um + FREMD_MS;
/** Brennen noch dieselben, und bis auf `spiel` Prozent so hell? */
const noch_so = (l: Geraet[][], w: Werte, spiel: number) =>
	da(l).every((g) => !!w[g.id] === !!hell(g) && (typeof w[g.id] === 'number' ? Math.abs(Number(w[g.id]) - hell(g)) <= spiel : !g.dimmbar || !g.hell));

/** `alle`: Ein Regler für drei Leuchten macht alle drei an, auch wenn eine davon vorher aus war. */
export function lichtgriff(id: () => string, lampen: () => Geraet[][], live: { tun: (a: Auftrag) => unknown; uhrzeit: () => Date }, alle = false) {
	/** Solange der Finger zieht: wovon aus, wie es beim Aufsetzen war, was davon gemerkt war und welche Lampen schon etwas bekamen. */
	let griff: { von: Geraet[][]; anfang: Werte; gemerkt?: Gemerkt; bekamen: Set<string> } | null = null;
	const uhr = () => live.uhrzeit().getTime();

	/** Eben angemacht, brennt eine meist wieder wie zuletzt. */
	const ergaenzt = (l: Geraet[][]) => {
		const w = davor.get(id())?.zuletzt ?? {};
		return l.map((x) => x.map((g) => (unklar(g) && typeof w[g.id] === 'number' && w[g.id] ? { ...g, hell: w[g.id] as number } : g)));
	};
	/** Diese Lampen in jenem Licht. Bei einem Regler für mehrere brennt darin jede, und die vorher aus war, im Mittel der anderen. */
	function darin(l: Geraet[][], w: Werte): Geraet[][] {
		const so = gestellt(l, w);
		if (!alle || !stand(so)) return so;
		const an = da(so).filter((g) => g.dimmbar && hell(g));
		const mittel = an.length ? an.reduce((n, g) => n + hell(g), 0) / an.length : null;
		return so.map((x) => x.map((g) => (g.weg || hell(g) ? g : { ...g, an: true, hell: mittel })));
	}
	/** Was gemerkt ist, und wenn alles aus ist, nur, solange niemand anders dort an- oder ausgemacht hat. */
	function gemerkt(l: Geraet[][]): Gemerkt | undefined {
		const m = davor.get(id());
		return m && (stand(l) || !da(l).some((g) => seitdem_fremd(g, m.um))) ? m : undefined;
	}
	/** Wovon aus gerechnet wird. */
	function basis(): Geraet[][] {
		const jetzt = lampen();
		const m = gemerkt(jetzt);
		if (!stand(jetzt)) {
			const so = m && darin(jetzt, m.von);
			// Brannte nur, was an und aus kann, sagt das nichts darüber, wie hell der Rest werden soll.
			return so && da(so).some((g) => g.dimmbar && hell(g)) ? so : jetzt;
		}
		const l = ergaenzt(jetzt);
		// Lampen runden um ein Prozent, von 3 auf 1 ist schon eine Absicht. Gleich nach einem Handgriff steht vielleicht noch der Wert davor da (lib/vorab.ts › nah).
		const spiel = m && uhr() - m.um < EBEN_MS ? 3 : 1;
		// Was inzwischen ausfiel und aus zurückkam, bleibt aus.
		if (m && noch_so(l, m.zuletzt, spiel)) return l.map((x) => x.map((g) => (hell(g) ? gestellt([[g]], m.von)[0][0] : g)));
		davor.set(id(), { von: werte_von(l), zuletzt: werte_von(l), um: 0 });
		return l;
	}
	/** Gleich geht es aus: Was brennt, soll danach wiederkommen. Auch für „Alle aus“ auf derselben Seite. */
	function merken() {
		if (!stand(lampen())) return;
		basis();
		Object.assign(davor.get(id())!, { zuletzt: werte_von(ergaenzt(lampen())), um: uhr() });
	}
	/** So hell gehen sie wieder an, ihr eigenes Gedächtnis stimmt nicht mehr. */
	function wieder_so(w: Werte) {
		for (const [x, h] of Object.entries(w)) if (typeof h === 'number' && h) wieder.set(x, { hell: h, um: uhr() });
	}
	return {
		merken,
		/** Was dasteht. `null`: an, aber noch keine sagt, wie hell. */
		steht(): number | null {
			const l = ergaenzt(lampen());
			const an = da(l).filter((g) => g.dimmbar && hell(g));
			return an.length && an.every(unklar) ? null : stand(l);
		},
		/** Der Finger zieht jetzt. */
		beginnen() {
			const [von, jetzt] = [basis(), lampen()];
			griff = { von, anfang: werte_von(ergaenzt(jetzt)), gemerkt: gemerkt(jetzt), bekamen: new Set() };
		},
		/** Losgelassen: Beim nächsten Mal zählt wieder, was dann ist. */
		fertig: () => void (griff = null),
		/** Das System nahm den Finger weg, etwa für die Zurück-Geste: Was unterwegs schon hinausging, meinte niemand. */
		abbrechen() {
			const g = griff;
			griff = null;
			const l = g ? da(g.von).filter((x) => g.bekamen.has(x.id)) : [];
			if (!g || !l.length) return;
			if (g.gemerkt) davor.set(id(), { ...g.gemerkt, um: uhr() });
			else davor.delete(id());
			if (g.gemerkt && !brennt(g.anfang)) wieder_so(g.gemerkt.zuletzt);
			void live.tun(auftrag(id(), l, { was: 'hell', werte: Object.fromEntries(l.map((x) => [x.id, g.anfang[x.id] ?? 0])) }));
		},
		/** Was dasteht, wenn es auf `wert` gestellt ist. Meist dasselbe, beim Runden manchmal eins daneben. */
		nachher(wert: number): number {
			const l = griff?.von ?? basis();
			return stand(gestellt(l, verteilt(l, wert)));
		},
		stellen(wert: number) {
			const [l, jetzt] = [griff?.von ?? basis(), lampen()];
			const werte = verteilt(l, wert);
			// Was nur an und aus kann, steht nicht darin, solange es brennt. Ging es inzwischen mit aus, kommt es auch mit zurück.
			const an = new Set(da(jetzt).filter(hell).map((g) => g.id));
			if (wert > 0) for (const g of da(l)) if (!g.dimmbar && hell(g) && !an.has(g.id)) werte[g.id] = true;
			if (!Object.keys(werte).length || (wert <= 0 && !an.size)) return;
			if (wert > 0) {
				const zuletzt = werte_von(gestellt(l, werte));
				davor.set(id(), { von: stand(l) ? werte_von(l) : zuletzt, zuletzt, um: uhr() });
				for (const x of Object.keys(werte)) wieder.delete(x);
			} else {
				// Danach soll es wieder sein wie vor dem Ziehen. Begann es im Dunkeln, gilt weiter, was davor gemerkt war.
				const anfang = griff?.anfang ?? werte_von(ergaenzt(jetzt));
				const m = brennt(anfang) ? { von: werte_von(l), zuletzt: anfang } : griff?.gemerkt;
				if (m) davor.set(id(), { ...m, um: uhr() });
				else davor.delete(id());
				wieder_so(m?.zuletzt ?? {});
			}
			for (const x of Object.keys(werte)) griff?.bekamen.add(x);
			void live.tun(auftrag(id(), da(l), { was: 'hell', werte }));
		},
		schalten() {
			const l = lampen();
			if (!da(l).length) return;
			if (stand(l)) {
				merken();
				return void live.tun(auftrag(id(), da(l), { was: 'aus' }));
			}
			const m = gemerkt(l);
			const vorher = m ? da(darin(l, m.zuletzt)).filter(hell) : [];
			if (m && vorher.length) m.um = uhr();
			else davor.delete(id());
			const wen = vorher.length ? vorher : da(l);
			const werte: Werte = Object.fromEntries(
				wen.map((g) => {
					const w = wieder.get(g.id);
					wieder.delete(g.id);
					return [g.id, w && g.dimmbar && !seitdem_fremd(g, w.um) ? w.hell : true];
				})
			);
			void live.tun(auftrag(id(), wen, Object.values(werte).some((w) => w !== true) ? { was: 'hell', werte } : { was: 'an' }));
		}
	};
}
