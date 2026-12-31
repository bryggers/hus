/**
 * Wo die Sonne steht, ob sie gerade scheint, und wohin sie durch die Fenster fällt. Ihre
 * Strahlen sind parallel, jeder Fleck auf dem Boden ist deshalb ein Vieleck: Gerechnet wird
 * in Flächen und nicht im Raster wie bei den Lampen (lib/licht.ts). Rein und getestet.
 */
import { frei, GEGENUEBER, RICHTUNG, z, type Punkt, type Rechteck } from './flaechen';
import { um_zimmer, type Blatt, type Oeffnung, type PlanHimmel } from './grundriss';
import type { Haus } from './haus';
import { im_plan } from './lamellen';

/** Grad: `azimut` von Norden über Osten, `hoehe` über dem Horizont. */
export type Sonnenstand = { azimut: number; hoehe: number };
/** `scheint`: 0 bis 1, so viel kommt davon durch die Wolken. */
export type Himmelsblick = Sonnenstand & { scheint: number };

const RAD = Math.PI / 180;
const TAG_MS = 86_400_000;

/** Auf ein Zehntel Grad genau, das reicht für ein Haus. Formeln des Astronomical Almanac, gültig bis 2050. */
export function sonnenstand(ms: number, [breite, laenge]: Punkt): Sonnenstand {
	const d = ms / TAG_MS - 10_957.5;
	const g = (357.529 + 0.98560028 * d) * RAD;
	const l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
	const schiefe = (23.439 - 3.6e-7 * d) * RAD;
	const dekl = Math.asin(Math.sin(schiefe) * Math.sin(l));
	const stunden = (((18.697374558 + 24.06570982441908 * d) % 24) * 15 + laenge) * RAD - Math.atan2(Math.cos(schiefe) * Math.sin(l), Math.cos(l));
	const b = breite * RAD;
	const hoehe = Math.asin(Math.sin(b) * Math.sin(dekl) + Math.cos(b) * Math.cos(dekl) * Math.cos(stunden));
	const azimut = Math.atan2(-Math.sin(stunden), Math.tan(dekl) * Math.cos(b) - Math.sin(b) * Math.cos(stunden));
	return { azimut: (azimut / RAD + 360) % 360, hoehe: hoehe / RAD };
}

/* ------------------------------------------------------------------ */
/* Scheint sie?                                                         */
/* ------------------------------------------------------------------ */

/** Die Module auf dem Dach: Spitzenleistung in kW, Neigung und Richtung in Grad. */
export type Module = { kwp: number; neigung: number; azimut: number };

/** Darunter steht sie hinter Bäumen und Nachbarn, und ihre Strahlen reichten quer durchs ganze Haus. */
export const TIEFSTE = 3;
/** So lange darf ihre Leistung gleich bleiben. Tagsüber ändert sie sich jede Minute; steht sie still, ist der Wert alt, und das Wetter zählt. */
export const STEHT_S = 20 * 60;
/** So flach streift sie die Module nur noch, dann sagt deren Leistung nichts mehr über sie. */
const STREIFT = 0.25;

/** Wie steil sie auf die Module fällt, 0 bis 1. */
const auf_module = (s: Sonnenstand, m: Module) => Math.max(0, Math.sin(s.hoehe * RAD) * Math.cos(m.neigung * RAD) + Math.cos(s.hoehe * RAD) * Math.sin(m.neigung * RAD) * Math.cos((s.azimut - m.azimut) * RAD));

/** Was die Module bei klarem Himmel liefern, in Watt: direkte Strahlung nach Meinel, ein Zehntel davon gestreut, 80 Prozent bleiben übrig. */
export function bei_klarem_himmel(s: Sonnenstand, m: Module): number {
	if (s.hoehe < 1) return 0;
	const luft = 1 / (Math.sin(s.hoehe * RAD) + 0.50572 * (s.hoehe + 6.07995) ** -1.6364);
	const direkt = 1361 * 0.7 ** (luft ** 0.678);
	return m.kwp * 0.8 * direkt * (auf_module(s, m) + 0.05 * (1 + Math.cos(m.neigung * RAD)));
}

/** Zustände einer Wetter-Entity in Home Assistant, bei denen man die Sonne sieht. */
const WETTER: Record<string, number> = { sunny: 1, partlycloudy: 0.6, windy: 0.6 };

/**
 * Wie viel Sonne gerade durchkommt, 0 bis 1. Die Module wissen es besser als jeder Wetterdienst:
 * Ab 80 Prozent der Erwartung scheint sie, unter 45 nicht, dazwischen ein wenig. Steht die Sonne hinter dem Dach, zählt das Wetter. `null`: Das weiß Hus nicht.
 */
export function scheint(s: Sonnenstand, watt: number | null, m: Module | null, wetter: string | null): number | null {
	if (m && watt !== null && auf_module(s, m) >= STREIFT) return Math.min(1, Math.max(0, (watt / bei_klarem_himmel(s, m) - 0.45) / 0.35));
	return wetter === null ? null : (WETTER[wetter] ?? 0);
}

/** Wohin die Seiten des Blatts zeigen, wenn oben Norden ist. */
const SEITE = { n: 0, o: 90, s: 180, w: 270 };
const halbe = (n: number) => Math.round(n * 2) / 2;

/**
 * Was Hus gerade vom Himmel weiß. `davor` ist das letzte Mal, etwa eine Viertelminute her: So blendet eine Wolke
 * den Fleck aus, statt ihn auszuknipsen. Kommt nichts durch, erfahren die Seiten auch nicht, wo sie stünde.
 */
export function blick(ms: number, ort: Punkt, p: PlanHimmel, watt: number | null, wetter: string | null, davor: number | null): { genau: number | null; himmel: Himmelsblick | null } {
	const s = sonnenstand(ms, ort);
	const jetzt = s.hoehe < TIEFSTE ? null : scheint(s, watt, p.solar ? { ...p.solar, azimut: SEITE[p.solar.nach] - p.norden } : null, wetter);
	if (jetzt === null) return { genau: null, himmel: null };
	const genau = davor === null ? jetzt : davor + (jetzt - davor) * 0.3;
	const rund = Math.round(genau * 10) / 10;
	// Ein halbes Grad sind zwei Minuten. Öfter müssen es die offenen Seiten nicht wissen.
	return { genau, himmel: rund ? { azimut: halbe(s.azimut), hoehe: halbe(s.hoehe), scheint: rund } : null };
}

/* ------------------------------------------------------------------ */
/* Durch die Fenster                                                    */
/* ------------------------------------------------------------------ */

/** Ein Fleck auf dem Boden. Von `von` nach `bis` blendet er vorn schnell, hinten langsam aus: Die Sonne ist kein Punkt. */
export type Fleck = { d: string; von: Punkt; bis: Punkt; vorn: number; hinten: number };

/** Über dem Fußboden: ein Fenster mit Brüstung, eine Tür bis unten. */
const FENSTER: Punkt = [0.9, 2.1];
const TUER: Punkt = [0, 2.1];
/** Rahmen und Flügel verdecken das Glas an jeder Seite, zwischen zwei Flügeln etwas mehr. */
const [RAHMEN, STULP] = [0.09, 0.14];
const EPS = 1e-3;

/** Zur Sonne hin, auf dem Blatt. `norden`: So viele Grad weiter rechts als oben liegt Norden. */
export function zur_sonne(s: Sonnenstand, norden: number): Punkt {
	const a = (s.azimut + norden) * RAD;
	return [Math.sin(a), -Math.cos(a)];
}

/** Wo Glas ist, vom Rand der Öffnung aus. */
const scheiben = (lang: number, o: Oeffnung): Punkt[] =>
	o.art === 'tor' ? [[0, lang]] : o.fluegel > 1 ? [[RAHMEN, (lang - STULP) / 2], [(lang + STULP) / 2, lang - RAHMEN]] : [[RAHMEN, lang - RAHMEN]];

function hoehe_von(o: Oeffnung, h: Haus): Punkt {
	const g = h.geraete[o.id ?? ''];
	const kontakt = g?.art === 'rollladen' ? h.geraete[g.tuer ?? ''] : g;
	return o.hoehe ?? (o.art === 'tor' || kontakt?.form === 'terrasse' || kontakt?.form === 'tuer' ? TUER : FENSTER);
}

/** Wohin die Sonne auf diesem Blatt fällt. Wände und geschlossene Türen halten sie auf, Rollläden auch. */
export function flecken(blatt: Blatt, h: Haus, s: Sonnenstand, norden: number, offen: (o: Blatt['loecher'][number]) => boolean): Fleck[] {
	if (s.hoehe < TIEFSTE) return [];
	const sonne = zur_sonne(s, norden);
	const d: Punkt = [-sonne[0], -sonne[1]];
	const steil = Math.tan(s.hoehe * RAD);
	const raeume = blatt.zimmer.filter((x) => x.art === 'zimmer');
	const boeden = [...raeume.flatMap((x) => x.feld), ...blatt.loecher.filter(offen).map((o) => o.feld)];

	return raeume.flatMap((x) => x.oeffnungen).flatMap((o): Fleck[] => {
		const g = h.geraete[o.id ?? ''];
		if (o.art === 'tuer' || !o.aussen || (o.art === 'tor' && (g?.stand !== 'offen' || g.weg))) return [];
		// `auf` zeigt nach innen, bei einem Tor steht es andersherum im Plan, wenn es nach draußen aufgeht.
		const innen = RICHTUNG[o.hinaus ? GEGENUEBER[o.auf] : o.auf];
		const quer = o.quer ? 1 : 0;
		const senkrecht = d[quer] * innen[quer];
		if (senkrecht < 0.02) return [];
		const [lang, dick] = [o.feld[quer ? 2 : 3], o.feld[quer ? 3 : 2]];
		const am = (u: number, weg = 0): Punkt => (quer ? [o.feld[0] + u + d[0] * weg, o.feld[1] + dick / 2 + d[1] * weg] : [o.feld[0] + dick / 2 + d[0] * weg, o.feld[1] + u + d[1] * weg]);
		const seitlich = d[1 - quer];

		/* Wie weit der Fleck reicht. Der Sturz liegt weiter draußen als das Glas, der Rollladen dazwischen. */
		const [unten, oben] = hoehe_von(o, h);
		const halb = dick / 2 / senkrecht;
		const pos = g?.art === 'rollladen' && !g.weg && typeof g.pos === 'number' ? im_plan(g.pos, g.neigung) : 1;
		const rand = o.art === 'tor' ? 0 : RAHMEN;
		const kante = Math.min(oben - Math.max(rand, halb * steil), unten + (oben - unten) * pos - (halb / 2) * steil);
		const [nah, fern] = [(unten + rand) / steil, kante / steil];
		if (fern - nah < 0.02) return [];
		const [vorn, hinten] = [Math.min(0.06, (fern - nah) / 4), Math.min(1, (fern - nah) / 2, (fern * 0.0093) / Math.sin(s.hoehe * RAD) + 0.04)];
		const ende = fern + hinten / 2;

		const im_loch = [o.feld, ...boeden];
		/** Ohne die Leibung: Von schräg draußen trifft die Sonne erst die Wand neben dem Glas. */
		const licht = (a: number, b: number): Punkt => [Math.max(a, seitlich * halb), Math.min(b, lang + seitlich * halb)];
		return scheiben(lang, o).flatMap(([a, b]): Fleck[] => {
			const [von, bis] = licht(a, b);
			if (bis - von < 0.02) return [];
			// Zwischen zwei Ecken ändert sich gleichmäßig, wie weit ein Strahl kommt. Es genügt, dort nachzusehen.
			const ecken = im_loch.flatMap(([ex, ey, eb, et]) => [[ex, ey], [ex + eb, ey], [ex, ey + et], [ex + eb, ey + et]]).flatMap((e) => {
				const weg = (e[quer] - am(0)[quer]) / d[quer];
				const u = e[1 - quer] - o.feld[1 - quer] - seitlich * weg;
				return weg > 0 && u > von + EPS && u < bis - EPS ? [z(u)] : [];
			});
			const stellen = [von, ...[...new Set(ecken)].sort((p, q) => p - q), bis];
			/** Je Vieleck, wie weit es an welcher Stelle der Scheibe reicht. */
			const vielecke: Punkt[][] = [[]];
			stellen.slice(1).forEach((zweite, i) => {
				const erste = stellen[i];
				if (zweite - erste < 4 * EPS) return;
				const [w0, w1] = [frei(am(erste + EPS), d, im_loch), frei(am(zweite - EPS), d, im_loch)];
				const w = (u: number) => w0 + ((w1 - w0) * (u - erste)) / (zweite - erste);
				// Dazwischen knickt der Rand, wo eine Wand die Vorder- oder die Hinterkante schneidet.
				const knicke = [nah, ende].filter((g) => w0 < g !== w1 < g).map((g) => erste + ((g - w0) / (w1 - w0)) * (zweite - erste)).sort((p, q) => p - q);
				const l = [erste, ...knicke, zweite];
				l.slice(1).forEach((u1, n) => {
					if (Math.max(w(l[n]), w(u1)) <= nah + EPS) return void (vielecke.at(-1)!.length && vielecke.push([]));
					vielecke.at(-1)!.push([l[n], Math.min(ende, w(l[n]))], [u1, Math.min(ende, w(u1))]);
				});
			});
			const punkt = (u: number, w: number) => am(u, w).map(z).join(' ');
			const wege = vielecke.filter((v) => v.length).map((v) => `M${punkt(v[0][0], nah - vorn / 2)}L${[...v.map(([u, w]) => punkt(u, w)).filter((x, i, l) => x !== l[i - 1]), punkt(v.at(-1)![0], nah - vorn / 2)].join('L')}z`);
			if (!wege.length) return [];
			// Der Verlauf steht senkrecht zur Wand, denn dazu liegen Vorder- und Hinterkante parallel.
			const [mx, my] = am(lang / 2);
			const tief = (weg: number): Punkt => [z(mx + innen[0] * weg * senkrecht), z(my + innen[1] * weg * senkrecht)];
			const strecke = ende - nah + vorn / 2;
			return [{ d: wege.join(''), von: tief(nah - vorn / 2), bis: tief(ende), vorn: z(vorn / strecke), hinten: z(1 - hinten / strecke) }];
		});
	});
}

/* ------------------------------------------------------------------ */
/* Draußen                                                              */
/* ------------------------------------------------------------------ */

/** Ein Dach ohne Angabe: Traufe, und der First bei 40 Grad Neigung. */
const TRAUFE = 3;
const FLACH = 2.5;
const LAENGSTER = 40;

/** Einmal außen herum um alle Punkte. */
function huellkurve(p: Punkt[]): string {
	const l = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
	const kreuz = (o: Punkt, a: Punkt, b: Punkt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
	const halb = (q: Punkt[]) => {
		const s: Punkt[] = [];
		for (const x of q) {
			while (s.length > 1 && kreuz(s.at(-2)!, s.at(-1)!, x) <= 0) s.pop();
			s.push(x);
		}
		return s.slice(0, -1);
	};
	return `M${[...halb(l), ...halb([...l].reverse())].map(([x, y]) => `${z(x)} ${z(y)}`).join('L')}z`;
}

/** Was Haus, Garage und Schuppen auf das Grundstück werfen. */
export function schatten(blatt: Blatt, s: Sonnenstand, norden: number): string {
	if (s.hoehe < TIEFSTE || !blatt.zimmer.some((x) => x.art === 'boden')) return '';
	const [sx, sy] = zur_sonne(s, norden);
	const steil = Math.tan(s.hoehe * RAD);
	const wirft = ([x, y]: Punkt, hoch: number): Punkt => { const weit = Math.min(LAENGSTER, hoch / steil); return [x - sx * weit, y - sy * weit]; };
	return blatt.zimmer.filter((x) => x.art !== 'boden').flatMap((x) => {
		const dach = x.art !== 'zimmer';
		return (dach ? [um_zimmer(x)] : x.feld.map(([a, b, c, e]): Rechteck => [a - x.wand, b - x.wand, c + 2 * x.wand, e + 2 * x.wand])).map(([a, b, breit, tief]) => {
			const quer = x.art === 'dach-quer';
			const ueber = ((quer ? tief : breit) / 2) * Math.tan(40 * RAD);
			const [traufe, first] = typeof x.hoehe === 'number' ? [x.hoehe, x.hoehe + (dach ? ueber : 0)] : (x.hoehe ?? (dach ? [TRAUFE, TRAUFE + ueber] : [FLACH, FLACH]));
			const ecken: Punkt[] = [[a, b], [a + breit, b], [a, b + tief], [a + breit, b + tief]];
			const enden: Punkt[] = quer ? [[a, b + tief / 2], [a + breit, b + tief / 2]] : [[a + breit / 2, b], [a + breit / 2, b + tief]];
			return huellkurve([...ecken, ...ecken.map((p) => wirft(p, traufe)), ...(dach ? enden.map((p) => wirft(p, first)) : [])]);
		});
	}).join('');
}
