/**
 * Was Hus selbst vorschlägt, wenn der Grundriss es nicht nennt: die Aufteilung einer
 * Etage, Türen, Fenster, Treppe, Möbel, Lampen und wo auf dem Grundstück etwas steht.
 * Rein und getestet; zusammengesetzt wird in lib/grundriss.ts.
 */
import { freier_platz, gegenueber, GEGENUEBER, huelle, kanten, mehr, nach_aussen, RICHTUNG, schneidet, schnitt, umfasst, umriss, verschoben, z, type Himmel, type Kante, type Punkt, type Rechteck } from './flaechen';
import type { Blatt, PlanEtage, PlanOeffnung, PlanRaster, PlanRaum, PlanTreppe, Quelle, Rohraum, Seiten, Stellplatz } from './grundriss';
import { ist_tor, type Geraet, type Raum } from './haus';
import type { AUSSTATTUNG, Stueckname, Zimmerart } from './moebel';

const INNENWAND = 0.15;
const summe = (l: number[], von = 0, bis = l.length) => l.slice(von, bis).reduce((n, x) => n + x, 0);

/* ------------------------------------------------------------------ */
/* Aufteilen ohne Maße                                                  */
/* ------------------------------------------------------------------ */

/** Breiten in Metern: links, Flur, rechts. */
export const SPALTEN = [3.4, 2.2, 3.4];
/** So heißt in einer Zeile ein Feld ohne Raum. */
export const FREI = '-';
export const woerter = (zeile: string) => zeile.trim().split(/\s+/);
type Zellen = { spalten: number[]; hoehen: number[]; zellen: (string | null)[][] };

/** Aus Zellen werden Räume: Wo derselbe daneben weitergeht, fehlt die Wand. */
export function aus_zellen({ spalten, hoehen, zellen }: Zellen, wand: number): Record<string, PlanRaum> {
	const [xs, ys] = [spalten, hoehen].map((l) => l.map((_, i) => wand + summe(l, 0, i) + i * INNENWAND));
	const r: Record<string, PlanRaum> = {};
	zellen.forEach((zeile, q) =>
		zeile.forEach((id, s) => {
			if (!id || id === FREI) return;
			const [rechts, unten] = [zeile[s + 1] === id, zellen[q + 1]?.[s] === id];
			const feld: Rechteck[] = [[z(xs[s]), z(ys[q]), z(spalten[s] + (rechts ? INNENWAND : 0)), z(hoehen[q])]];
			if (unten) feld.push([z(xs[s]), z(ys[q] + hoehen[q]), z(spalten[s] + (rechts && zellen[q + 1][s + 1] === id ? INNENWAND : 0)), INNENWAND]);
			(r[id] ??= { feld: [] }).feld.push(...feld);
		})
	);
	return r;
}

/** Ein Plan ohne Maße: Die Zahlen darin sind Verhältnisse, das Haus wird so breit wie eines ohne Plan. */
export function aus_zeilen(p: PlanRaster, haus_spalten: number[] | undefined): Zellen {
	const zellen = p.zeilen.map(woerter);
	const roh = p.spalten ?? haus_spalten ?? SPALTEN;
	const breit = summe(SPALTEN) / summe(roh);
	const hoehen = p.hoehen ?? zellen.map(() => 1);
	// Die niedrigste Zeile muss den Namen tragen, das ganze Haus soll nicht höher als breit werden.
	const mass = Math.max(1.45 / Math.min(...hoehen), Math.min(2.6 / Math.min(...hoehen), 9.4 / summe(hoehen)));
	// Auch die schmalste Spalte bleibt zu sehen: Gerundet auf null fehlten ihre Räume ganz.
	return { spalten: roh.map((n) => Math.max(0.5, n * breit)), hoehen: hoehen.map((n) => n * mass), zellen };
}

/** Wie tief ein Zimmer sein möchte, in Metern: Ein WC braucht weniger als ein Schlafzimmer. */
const TIEF: Partial<Record<Zimmerart, number>> = { wc: 1.7, bad: 2.5, wanne: 2.4, ankleide: 2.1, hwr: 2.4, keller: 2.2 };
const TIEFSTE = 10.4;
/** Darunter trägt ein Zimmer seinen Namen nicht mehr. */
const KLEINSTE = 1.6;

/** Der Flur in die Mitte, der große Raum darunter, die übrigen in ihrer Reihenfolge links und rechts. */
export function vorschlag(l: Raum[], art: (r: Raum) => Zimmerart | null, wand: number): Record<string, PlanRaum> {
	const ganz = summe(SPALTEN) + 2 * INNENWAND;
	if (l.length < 3) {
		const b = l.length === 1 ? 6 : (ganz - INNENWAND) / 2;
		return Object.fromEntries(l.map((r, i) => [r.id, { feld: [[z(wand + i * (b + INNENWAND)), wand, z(b), 4.6]] }]));
	}
	const flur = l.find((r) => art(r) === 'flur');
	const band = l.find((r) => r.gross && r !== flur);
	const rest = l.filter((r) => r !== flur && r !== band);
	const tief = rest.map((r) => TIEF[art(r) ?? 'leer'] ?? 3.2);
	// So geteilt, dass beide Seiten möglichst gleich lang werden.
	const bei = rest.map((_, i) => i + 1).reduce((a, b) => (Math.abs(summe(tief, 0, b) - summe(tief, b)) < Math.abs(summe(tief, 0, a) - summe(tief, a)) - 0.01 ? b : a));
	const seiten = [{ l: rest.slice(0, bei), tief: tief.slice(0, bei) }, { l: rest.slice(bei), tief: tief.slice(bei) }].filter((s) => s.l.length);
	// Auch das kleinste Zimmer muss seinen Namen tragen.
	const gesamt = Math.max(flur ? 5 : 0, ...seiten.map((s) => Math.max(s.l.length * KLEINSTE, Math.min(TIEFSTE, summe(s.tief)))));
	const breiten = seiten.length < 2 ? [flur ? SPALTEN[0] + SPALTEN[1] + INNENWAND : ganz] : flur ? [SPALTEN[0], SPALTEN[2]] : [(ganz - INNENWAND) / 2, (ganz - INNENWAND) / 2];
	const r: Record<string, PlanRaum> = {};
	/** Wo links die Wände stehen: Rechts fluchten sie damit, wenn sie ohnehin fast auf einer Höhe lägen. */
	let fluchten: number[] = [];
	seiten.forEach((s, i) => {
		const x = i ? wand + ganz - breiten[1] : wand;
		// Erst jedem das Mindeste, den Rest nach Wunsch.
		const wunsch = s.tief.map((n) => Math.max(0.1, n - KLEINSTE));
		let y = 0;
		const enden = s.l.map((_, n) => {
			const danach = s.l.length - 1 - n;
			if (!danach) return gesamt;
			const ende = y + KLEINSTE + (Math.max(0, gesamt - y - (danach + 1) * KLEINSTE) * wunsch[n]) / summe(wunsch, n);
			return (y = fluchten.find((f) => Math.abs(f - ende) < 0.45 && f - y >= KLEINSTE - 0.01 && gesamt - f >= danach * KLEINSTE - 0.01) ?? ende);
		});
		s.l.forEach((raum, n) => {
			const von = enden[n - 1] ?? 0;
			r[raum.id] = { feld: [[z(x), z(wand + von), z(breiten[i]), z(enden[n] - von - (n < s.l.length - 1 ? INNENWAND : 0))]] };
		});
		fluchten = enden;
	});
	if (flur) r[flur.id] = { feld: [[z(wand + (seiten.length < 2 ? breiten[0] : SPALTEN[0]) + INNENWAND), wand, seiten.length < 2 ? SPALTEN[2] : SPALTEN[1], z(gesamt)]] };
	if (band) r[band.id] = { feld: [[wand, z(wand + gesamt + INNENWAND), z(ganz), 3.6]] };
	return r;
}

/* ------------------------------------------------------------------ */
/* Türen, Treppe, Fenster                                               */
/* ------------------------------------------------------------------ */

const TUER = 0.85;
/** So heißt die Haustür in `seiten`, wenn Home Assistant keinen Kontakt an ihr kennt. */
export const HAUSTUER = 'haustuer';

/** Jeder Raum bekommt eine Tür zum Flur; wer dort nicht anliegt, zu einem Nachbarn, der schon eine hat. */
export function tueren_setzen(l: Rohraum[], treppen: Rechteck[]): PlanOeffnung[] {
	const rang = (x: Rohraum) => (x.art === 'flur' ? 0 : x.raum?.gross ? 1 : 2);
	const offen = [...l].sort((a, b) => rang(a) - rang(b));
	const r: PlanOeffnung[] = [];
	const verbunden = offen.splice(0, 1);
	for (let i = 0; i < verbunden.length; i++) {
		const da = verbunden[i];
		for (const x of [...offen]) {
			const stellen = kanten(x.umriss).flatMap((k) => kanten(da.umriss).flatMap((n) => {
				const g = gegenueber(k, n);
				return g ? [{ ...g, k }] : [];
			}));
			// Ohne Wand dazwischen braucht es keine Tür.
			const ohne_wand = stellen.some((g) => g.abstand < 0.02);
			// Nah an einer Ecke, damit im Zimmer eine Wand für Möbel bleibt.
			const tuer = stellen
				.flatMap(({ von, bis, abstand, k }) =>
					[von + 0.12, bis - 0.12 - TUER, (von + bis - TUER) / 2].filter((v) => v >= von + 0.04 && v + TUER <= bis - 0.04).map((v): PlanOeffnung => {
						const lage = k.innen === 's' || k.innen === 'o' ? k.lage - abstand : k.lage;
						const anfang = v - von < bis - v - TUER;
						return { feld: k.quer ? [z(v), z(lage), TUER, z(abstand)] : [z(lage), z(v), z(abstand), TUER], band: k.quer ? (anfang ? 'w' : 'o') : anfang ? 'n' : 's', auf: k.innen };
					})
				)
				.find((p) => !treppen.some((t) => schneidet(p.feld, t, 0.05)));
			if (!ohne_wand && !tuer) continue;
			if (!ohne_wand) r.push(tuer!);
			verbunden.push(...offen.splice(offen.indexOf(x), 1));
		}
	}
	return r;
}

/** Wo in diesem Flur eine Treppe stehen kann: längs der langen Seite, am Rand, und an beiden Enden bleibt Platz zum Stehen. */
function treppen_stellen([x, y, b, t]: Rechteck, lang: number): PlanTreppe[] {
	const hoch = t >= b;
	const [breite, laenge] = hoch ? [b, t] : [t, b];
	if (lang < 2 || breite < 1.9) return [];
	return [breite - 0.9, 0].flatMap((quer) => [1.05, (laenge - lang) / 2, laenge - lang - 0.95].map((vor): PlanTreppe => (hoch ? { feld: [z(x + quer), z(y + vor), 0.9, z(lang)], nach: 's' } : { feld: [z(x + vor), z(y + quer), z(lang), 0.9], nach: 'o' })));
}

/** Die Flure einer Etage, der wichtigste zuerst. Nie so, wie sie im Plan stehen: Das ändert sich, sobald jemand einen verschiebt, und Haustür und Treppe sprängen mit. */
const flure = (l: Rohraum[]) =>
	l.filter((x) => x.art === 'flur').sort((a, b) => (a.raum?.rang ?? Infinity) - (b.raum?.rang ?? Infinity) || (a.raum?.name ?? a.id).localeCompare(b.raum?.name ?? b.id, 'de', { numeric: true }));
/** So lang kann eine Treppe in diesen Fluren höchstens sein. */
const treppe_lang = (l: Rechteck[]) => Math.min(3, ...l.map(([, , b, t]) => Math.max(b, t) - 1.9));

/** Wohin eine Etage rücken könnte, um über einer anderen zu liegen: Ihre Ecke oben links kommt auf eine Wand der anderen, oder umgekehrt. Das Nächste zuerst. */
function rueckungen(hier: Rohraum[], dort: Rohraum[]): Punkt[] {
	const achse = (q: 0 | 1) => {
		const [a, b] = [hier, dort].map((l) => l.map((x) => huelle(x.plan.feld)[q]));
		return [...new Set([...a.map((n) => z(n - Math.min(...b))), ...b.map((n) => z(Math.min(...a) - n))])];
	};
	const weit = ([dx, dy]: Punkt) => Math.abs(dx) + Math.abs(dy);
	return achse(0).flatMap((dx) => achse(1).map((dy): Punkt => [dx, dy])).sort((a, b) => weit(a) - weit(b));
}

/**
 * Je Etage eine Treppe im Flur, dort, wo sie am wenigsten Türen verstellt. Auf allen an derselben Stelle, wenn die Flure übereinanderliegen. Sonst rücken die
 * `beweglichen` Etagen, bis es so ist, etwa nach einem Anbau auf einer Seite. `versatz`: um so viel weiter rechts und unten liegt eine danach.
 */
export function treppen_setzen(etagen: Rohraum[][], beweglich: number[] = []): { treppe: PlanTreppe | null; versatz: Punkt }[] {
	const flur = etagen.map((l) => ((alle) => alle.find((x) => ((f) => treppen_stellen(f, treppe_lang([f])).length)(huelle(x.plan.feld))) ?? alle[0])(flure(l)));
	const felder = flur.map((f) => (f ? huelle(f.plan.feld) : null));
	const mit = felder.flatMap((f, i) => (f ? [i] : []));
	const r = etagen.map((): { treppe: PlanTreppe | null; versatz: Punkt } => ({ treppe: null, versatz: [0, 0] }));
	if (mit.length < 2) return r;
	/** Wo eine Stelle, an der sie über allen steht, auf dieser Etage ist. */
	const hier = (i: number, f: Rechteck) => verschoben(f, [-r[i].versatz[0], -r[i].versatz[1]]);
	const stellen_fuer = (l: number[]) => treppen_stellen(felder[l[0]]!, treppe_lang(l.map((i) => felder[i]!)));
	const passt = (l: PlanTreppe[], i: number, v: Punkt) => l.filter((s) => umfasst(verschoben(felder[i]!, v), s.feld));
	const zum_flur = (i: number, f: Rechteck) => tueren_setzen(etagen[i], [f]).filter((o) => flur[i]!.plan.feld.some((g) => schneidet(g, o.feld, 0.02))).length;
	const beste = (l: PlanTreppe[], wo: number[]) => (l.length ? l.map((s) => ({ s, n: summe(wo.map((i) => zum_flur(i, hier(i, s.feld)))) })).reduce((a, c) => (c.n > a.n ? c : a)).s : null);

	const ueberall = beste(mit.reduce((l, i) => passt(l, i, [0, 0]), stellen_fuer(mit)), mit);
	for (const i of mit) r[i].treppe = ueberall ?? beste(stellen_fuer([i]), [i]);
	const [erste, ...andere] = mit.filter((i) => beweglich.includes(i));
	if (ueberall || !andere.length) return r;
	let stellen = stellen_fuer([erste, ...andere]);
	const zusammen = [erste];
	for (const i of andere) {
		const v = rueckungen(etagen[erste], etagen[i]).find((v) => passt(stellen, i, v).length);
		if (!v) continue;
		stellen = passt(stellen, i, v);
		zusammen.push(i);
		r[i].versatz = v;
	}
	const gemeinsam = zusammen.length > 1 ? beste(stellen, zusammen) : null;
	if (gemeinsam) for (const i of zusammen) r[i].treppe = { ...gemeinsam, feld: hier(i, gemeinsam.feld) };
	// Passt keine auf beide, liegen wenigstens ihre Ecken übereinander, und wo eine Etage keine hat, die Flure.
	for (const i of andere.filter((i) => !zusammen.includes(i))) {
		const [a, b, f, g] = [r[erste].treppe?.feld, r[i].treppe?.feld, felder[erste]!, felder[i]!];
		const deckt = (v: Punkt) => ((s) => !!s && s[2] * s[3] >= Math.min(f[2] * f[3], g[2] * g[3]) / 2)(schnitt(f, verschoben(g, v)));
		r[i].versatz = a && b ? [z(a[0] - b[0]), z(a[1] - b[1])] : (rueckungen(etagen[erste], etagen[i]).find(deckt) ?? [0, 0]);
	}
	return r;
}

/** An welcher Seite des Zimmers diese Wand steht. */
const seite = (k: Kante): Himmel => GEGENUEBER[k.innen];
const gesagt = (seiten: Seiten | undefined, id: string | undefined) => (seiten && id && Object.hasOwn(seiten, id) ? seiten[id] : undefined);
/** Neben einer Tür ist kein Platz für ein Fenster. */
const ohne_tueren = (k: Kante, tueren: Rechteck[]): Kante[] =>
	tueren.reduce<Kante[]>((l, [x, y, b, t]) => {
		if (!(k.quer ? Math.abs(y + t / 2 - k.lage) < 0.4 : Math.abs(x + b / 2 - k.lage) < 0.4)) return l;
		const [von, bis] = k.quer ? [x - 0.15, x + b + 0.15] : [y - 0.15, y + t + 0.15];
		return l.flatMap((s) => (bis <= s.von || von >= s.bis ? [s] : [{ ...s, bis: von }, { ...s, von: bis }]));
	}, [k]);

const lang = (k: Kante) => k.bis - k.von;
/** Kommazahlen treffen ein Maß nicht genau: 5,05 − 3,85 ist etwas weniger als 1,2. */
const reicht = (k: Kante, meter: number) => lang(k) > meter - 0.001;
/** Kürzer trägt eine Wand gar nichts mehr. */
export const KURZ = 0.3;
/** So breit wird etwas an so viel Wand: mit etwas Luft daneben, und wo es eng ist, halb so breit wie sie. */
const breit_an = (wand: number, luft: number, hoechstens: number) => Math.min(hoechstens, Math.max(wand - luft, wand / 2));

/** Was in den Außenwänden dieses Zimmers steht, ohne die Haustür (`haustuer`, wie bei `fenster_setzen`). Vor einem Rollladen steht nicht noch sein Fenster. */
function in_der_wand(h: Quelle, x: Rohraum, haustuer: string | null | undefined): string[] {
	const da = Object.values(h.geraete).filter((g) => g.raum === x.id && (g.art === 'rollladen' || (g.art === 'tor' && g.form === 'fenster') || (g.art === 'oeffnung' && !g.innen && g.id !== haustuer && (haustuer !== undefined || g.form !== 'tuer' || x.art !== 'flur'))));
	const hinter = new Set(da.map((g) => g.tuer));
	return da.filter((g) => !hinter.has(g.id)).sort((a, b) => a.rang - b.rang || a.name.localeCompare(b.name, 'de', { numeric: true })).map((g) => g.id);
}

/**
 * Fenster dort, wo Home Assistant welche kennt, sonst eins je Zimmer mit Außenwand. Eine Tür nach draußen steht wie ein Fenster in der Wand, bis auf die
 * Haustür. `haustuer`: welcher Kontakt sie schon ist. Ohne Angabe nennt die Datei die Türen, dann kommt im Flur keine dazu.
 */
export function fenster_setzen(h: Quelle, l: Rohraum[], wand: number, { seiten, tueren = [], haustuer }: { seiten?: Seiten; tueren?: Rechteck[]; haustuer?: string | null } = {}): PlanOeffnung[] {
	return l.flatMap((x) => {
		const andere = l.filter((n) => n !== x).flatMap((n) => kanten(n.umriss));
		const waende = kanten(x.umriss).flatMap((k) => nach_aussen(k, andere)).flatMap((k) => ohne_tueren(k, tueren)).filter((k) => reicht(k, KURZ));
		const ids: (string | undefined)[] = in_der_wand(h, x, haustuer);
		if (!ids.length && x.art !== 'flur') ids.push(undefined);
		const auf = waende.map((): (string | undefined)[] => []);
		const platz = (n: number) => lang(waende[n]) / (auf[n].length + 1);
		const alle = [...waende.keys()];
		/** Dorthin, wo danach am meisten Platz bleibt. An eine kurze Wand nur, wenn es keine andere gibt. */
		const beste = (l: number[]) => ((gut) => (gut.length ? gut : l))(l.filter((n) => reicht(waende[n], 1))).reduce<number | undefined>((a, b) => (a === undefined || platz(b) > platz(a) + 0.01 ? b : a), undefined);
		for (const id of ids) {
			const n = beste(id ? alle : alle.filter((n) => reicht(waende[n], 1)));
			if (n !== undefined) auf[n].push(id);
		}
		// Erst danach zieht um, was jemand woanders haben will: So bleibt alles andere, wo es war.
		for (const id of ids) {
			const wunsch = gesagt(seiten, id);
			const dort = alle.filter((n) => seite(waende[n]) === wunsch);
			if (!dort.length || dort.some((n) => auf[n].includes(id))) continue;
			for (const l of auf) if (l.includes(id)) l.splice(l.indexOf(id), 1);
			auf[beste(dort)!].push(id);
		}
		return waende.flatMap((k, i) =>
			auf[i].sort((a, b) => ids.indexOf(a) - ids.indexOf(b)).map((id, n): PlanOeffnung => {
				const je = lang(k) / auf[i].length;
				const breit = breit_an(je, 0.4, 1.2);
				const von = k.von + je * (n + 0.5) - breit / 2;
				const lage = k.innen === 's' || k.innen === 'o' ? k.lage - wand : k.lage;
				return { feld: k.quer ? [z(von), z(lage), z(breit), wand] : [z(lage), z(von), wand, z(breit)], ...(id ? { id } : {}) };
			})
		);
	});
}

/** Die Haustür: im Flur, in dem ihr Kontakt liegt, sonst im ersten mit einer Außenwand. */
export function haustuer_setzen(h: Quelle, l: Rohraum[], wand: number, seiten?: Seiten): PlanOeffnung[] {
	const moeglich = flure(l).flatMap((x) => {
		const andere = l.filter((n) => n !== x).flatMap((n) => kanten(n.umriss));
		const waende = kanten(x.umriss).flatMap((w) => nach_aussen(w, andere)).filter((w) => reicht(w, KURZ));
		return waende.length ? [{ x, waende, id: Object.values(h.geraete).find((g) => g.raum === x.id && g.art === 'oeffnung' && g.form === 'tuer' && !g.innen)?.id }] : [];
	});
	const flur = moeglich.find((x) => x.id) ?? moeglich[0];
	if (!flur) return [];
	const { x, waende, id } = flur;
	/** Die erste, an die sie ganz passt, sonst die längste. */
	const beste = (l: Kante[]) => l.find((w) => reicht(w, 1.2)) ?? l.toSorted((a, b) => lang(b) - lang(a))[0];
	const wunsch = gesagt(seiten, id) ?? gesagt(seiten, HAUSTUER);
	const k = beste(waende.filter((w) => seite(w) === wunsch)) ?? beste(waende);
	const lage = k.innen === 's' || k.innen === 'o' ? k.lage - wand : k.lage;
	const feld = (von: number, breit: number): Rechteck => (k.quer ? [z(von), z(lage), z(breit), wand] : [z(lage), z(von), wand, z(breit)]);
	const breit = breit_an(lang(k), 0.2, 1);
	const mitten = feld((k.von + k.bis) / 2 - breit / 2, breit);
	/** In einem schmalen Flur nähme sie in der Mitte allem anderen die Wand weg, auch einem Fenster, das offen steht. Dann rückt sie an die Seite. */
	const andere = in_der_wand(h, x, id ?? null);
	const bleibt = waende.flatMap((w) => ohne_tueren(w, [mitten])).filter((w) => reicht(w, KURZ));
	const hierher = andere.filter((o) => gesagt(seiten, o) === seite(k)).length;
	const eng = (andere.length > 0 && !bleibt.length) || (hierher > 0 && !bleibt.some((w) => seite(w) === seite(k)));
	const schmal = Math.min(breit, Math.max(lang(k) * 0.4, lang(k) - 0.2 - 0.35 * (bleibt.length ? hierher : andere.length)));
	return [{ feld: eng ? feld(k.von + 0.05, schmal) : mitten, band: k.quer ? 'o' : 's', auf: k.innen, ...(id ? { id } : {}) }];
}

/** So viel Luft bleibt zwischen Möbel und Schild. */
export const LUFT = 0.03;
/** Davor darf ein Fenster sein. */
const NIEDRIG: Stueckname[] = ['schreibtisch', 'sofa', 'kuechenzeile', 'bett', 'doppelbett', 'sideboard', 'wanne', 'waschbecken', 'wc', 'kommode', 'pflanze', 'waschmaschine', 'trockner'];

/** Möbel an die Wände stellen, das Wichtigste zuerst, solange Türen frei bleiben und der Name noch Platz hat. */
export function einrichten(x: Rohraum, wuensche: (typeof AUSSTATTUNG)[Zimmerart], weg: Rechteck[], fenster: Rechteck[], platz: [number, number]): Stellplatz[] {
	const [gut_b, gut_t] = platz;
	const reicht = (w: Rechteck[]) => {
		const f = freier_platz(x.plan.feld, w, platz);
		return !!f && f[2] >= Math.min(gut_b, huelle(x.plan.feld)[2]) - 0.01 && f[3] >= gut_t - 0.01;
	};
	const waende = kanten(x.umriss);
	const da: Stellplatz[] = [];
	for (const [was, b, t, davor = 0] of wuensche) {
		const plaetze = waende.flatMap((k) =>
			[k.von + 0.04, k.bis - b - 0.04, (k.von + k.bis - b) / 2].filter((v) => v >= k.von && v + b <= k.bis).map((v): Stellplatz & { wand: Himmel } => {
				const [tiefer, lage] = [k.innen === 's' || k.innen === 'o', k.lage];
				const feld: Rechteck = k.quer ? [z(v), z(tiefer ? lage : lage - t), b, t] : [z(tiefer ? lage : lage - t), z(v), t, b];
				return { was, feld, wand: GEGENUEBER[k.innen] };
			})
		);
		const gut = plaetze.find(({ feld, wand }) => {
			const [vx, vy] = RICHTUNG[GEGENUEBER[wand]];
			const mit: Rechteck = [feld[0] + Math.min(0, vx * davor), feld[1] + Math.min(0, vy * davor), feld[2] + Math.abs(vx * davor), feld[3] + Math.abs(vy * davor)];
			// Ganz im Zimmer: Dann ändert es den Umriss nicht.
			if (umriss([...x.plan.feld, mit])?.join() !== x.umriss.join()) return false;
			const belegt = [...weg, ...da.map((m) => m.feld)];
			if (belegt.some((r) => schneidet(mit, r, 0.04)) || (!NIEDRIG.includes(was) && fenster.some((r) => schneidet(mit, r, 0.1)))) return false;
			return reicht([...weg, ...[...da.map((m) => m.feld), mit].map((r) => mehr(r, LUFT))]);
		});
		if (gut) da.push(gut);
	}
	return da;
}

/** Eine Lampe in die Mitte, in langen Räumen mehrere. */
export function lampen(x: Rohraum): Punkt[] {
	const [fx, fy, b, t] = x.umriss.length > 4 ? x.plan.feld.reduce((a, c) => (c[2] * c[3] > a[2] * a[3] ? c : a)) : huelle(x.plan.feld);
	const n = Math.max(1, Math.round(Math.max(b, t) / 4.2));
	return Array.from({ length: n }, (_, i): Punkt => (b >= t ? [z(fx + (b / n) * (i + 0.5)), z(fy + t / 2)] : [z(fx + b / 2), z(fy + (t / n) * (i + 0.5))]));
}

/* ------------------------------------------------------------------ */
/* Draußen                                                              */
/* ------------------------------------------------------------------ */

/** Garage, Gartenhaus und Dach auf dem Garten, wenn niemand sagt, wo sie stehen. Terrasse und Einfahrt liegen darauf, ohne Wände. */
export function lageplan(h: Quelle, raeume: Raum[], boden: Raum | null, art: (r: Raum) => Zimmerart | null): PlanEtage {
	const breit = 17;
	const offen = raeume.filter((r) => art(r) === 'garten');
	// Der Rasen ist der, der so heißt, nicht die Terrasse davor.
	const garten = offen.find((r) => /garten|yard|garden|hof/i.test(r.name) && !/vor|front/i.test(r.name)) ?? offen[0];
	const rest = raeume.filter((r) => r !== garten);
	const je = rest.length <= 3 ? rest.length : Math.ceil(rest.length / Math.ceil(rest.length / 3));
	const reihen = Math.ceil(rest.length / Math.max(1, je));
	const dach: Rechteck = [2.4, 1.2, breit - 4.8, 6.6];
	const unten = boden ? dach[1] + dach[3] + 1.5 : 1.2;
	const [b, t] = [Math.min(6.4, (breit - 1.8 - (je - 1) * 0.9) / Math.max(1, je)), 4.6];
	const hoch = Math.max(unten + reihen * (t + 0.9) + (garten ? 2.4 : 0.4), breit * 0.72);
	const plan: Record<string, PlanRaum> = {};
	const [tore, tueren, fenster]: PlanOeffnung[][] = [[], [], []];
	if (garten) plan[garten.id] = { feld: [[0, 0, breit, z(hoch)]], boden: true };
	if (boden) plan[boden.id] = { feld: [dach], dach: 'quer', text: [dach[0], z(dach[1] + dach[3] * 0.08), dach[2], z(dach[3] * 0.38)] };
	rest.forEach((r, i) => {
		const [q, s] = [Math.floor(i / je), i % je];
		const in_reihe = Math.min(je, rest.length - q * je);
		const luft = (breit - 1.8 - in_reihe * b) / Math.max(1, in_reihe - 1);
		const [x, y] = [z(in_reihe === 1 ? (breit - b) / 2 : 0.9 + s * (b + luft)), z(unten + q * (t + 0.9))];
		if (offen.includes(r)) return void (plan[r.id] = { feld: [[x, y, z(b), t]], wand: 0 });
		plan[r.id] = { feld: [[x, y, z(b), t]], wand: 0.2 };
		// Das Tor vorn, vor dem Auto, Türen links, Fenster rechts.
		const hier = Object.values(h.geraete).filter((g) => g.raum === r.id && (g.art === 'oeffnung' || g.art === 'tor')).sort((a, b) => a.rang - b.rang || a.name.localeCompare(b.name, 'de', { numeric: true }));
		const [zu_t, zu_f, zu_g] = [hier.filter((g) => ist_tor(g)), hier.filter((g) => !ist_tor(g) && g.form !== 'tuer'), hier.filter((g) => !ist_tor(g) && g.form === 'tuer')];
		/** Mehrere teilen sich die Wand, sonst läge das geschlossene Tor auf dem offenen. */
		const geteilt = (l: Geraet[], g: Geraet, von: number, lang: number, hoechstens: number): [number, number] => ((je) => [von + l.indexOf(g) * je, Math.min(hoechstens, je - 0.2)])(lang / l.length);
		for (const g of hier) {
			if (ist_tor(g)) {
				const [von, breit] = zu_t.length === 1 ? [b * 0.32, b * 0.64] : geteilt(zu_t, g, b * 0.05, b * 0.95, b);
				tore.push({ feld: [z(x + von), z(y + t), z(breit), 0.2], id: g.id });
			} else if (g.form === 'tuer') {
				const [von, breit] = zu_g.length === 1 ? [t - 1.6, 0.95] : geteilt(zu_g, g, 0.3, t - 0.4, 0.95);
				tueren.push({ feld: [z(x - 0.2), z(y + von), 0.2, z(breit)], band: 'n', auf: 'w', id: g.id });
			} else {
				const [von, breit] = zu_f.length === 1 ? [0.8, 1.3] : geteilt(zu_f, g, 0.3, t - 0.4, 1.3);
				fenster.push({ feld: [z(x + b), z(y + von), 0.2, z(breit)], id: g.id });
			}
		}
	});
	return { raeume: plan, tueren, fenster, tore };
}

/** Räume, die es seit dem Zeichnen neu gibt, stehen unter dem Haus statt zu fehlen. */
export function anbauen(plan: PlanEtage, dazu: Raum[], wand: number): PlanEtage {
	if (!dazu.length) return plan;
	const [x, y, b, t] = huelle([...Object.values(plan.raeume).flatMap((r) => r.feld), ...(plan.leer ?? [])]);
	const je = Math.min(3, dazu.length);
	// Nennt der Plan bisher nur eine Kammer, werden sie breiter als sie: Sonst bliebe für sie nichts übrig.
	const breit = Math.max(KLEINSTE, (b - (je - 1) * INNENWAND) / je);
	return { ...plan, raeume: { ...plan.raeume, ...Object.fromEntries(dazu.map((r, i): [string, PlanRaum] => [r.id, { feld: [[z(x + (i % je) * (breit + INNENWAND)), z(y + t + 2 * wand + 0.3 + Math.floor(i / je) * (1.6 + INNENWAND)), z(breit), 1.6]] }])) } };
}

/** Bäume, wo der Garten frei ist, und Module aufs Dach, wenn es eine Anlage gibt. */
export function schmuecken(b: Blatt, sonne: boolean) {
	for (const x of b.zimmer) {
		if (x.art.startsWith('dach') && sonne) {
			const [dx, dy, db, dt] = huelle(x.feld);
			x.moebel.push({ was: 'solar', feld: [z(dx + 0.5), z(dy + dt * 0.56), z(db - 1), z(dt * 0.36)], wand: 'n' });
		}
		if (x.art !== 'boden') continue;
		const [gx, gy, gb, gt] = huelle(x.feld);
		const belegt = [...b.zimmer.filter((n) => n !== x).flatMap((n) => n.feld.map((r) => mehr(r, 0.3))), ...(x.text ? [x.text] : [])];
		for (const [px, py, d] of [[0.02, 0.05, 1.9], [0.88, 0.3, 1.8], [0.03, 0.82, 2.2], [0.84, 0.84, 2.4], [0.7, 0.88, 1.5]] as const) {
			const feld: Rechteck = [z(gx + gb * px), z(Math.min(gy + gt * py, gy + gt - d - 0.2)), d, d];
			if (!belegt.some((r) => schneidet(r, feld))) x.moebel.push({ was: 'baum', feld, wand: 'n' });
		}
	}
}
