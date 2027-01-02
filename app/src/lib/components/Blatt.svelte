<script lang="ts">
	/**
	 * Ein Blatt des Grundrisses: eine Etage oder das Grundstück von oben. Um jede Lampe,
	 * die brennt, wird der Boden hell, Wände halten das Licht auf, offene Türen lassen es
	 * durch (lib/licht.ts). Was offen steht, ist aufgeschlagen und orange, Rollläden sind so
	 * dicht wie in Wirklichkeit, was läuft, ist kräftiger, ein Fernseher leuchtet ins Zimmer
	 * (lib/bildschirm.ts). Wo der Mähroboter heute war, ist der Rasen hell (lib/maeher.ts). Ein Tipp
	 * öffnet den Raum, einer auf den Mäher seine Seite.
	 *
	 * Gezeichnet wird in Metern (lib/grundriss.ts, lib/moebel.ts), in drei Lagen: der Boden,
	 * darauf das Licht als Bild, darüber Wände und Möbel in den Farben, die sie in diesem
	 * Licht haben. Darüber liegen die Räume als Links; was von ihrem Schild nicht
	 * hineinpasst, fällt weg. Vorgelesen wird je Raum ein Satz (lib/hausbild.ts), auch das,
	 * was nicht hineinpasst, und sonst nichts von der Zeichnung.
	 */
	import { griff, RUHE_MS } from '#lib/griff';
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { fade } from 'svelte/transition';
	import Symbol from './Symbol.svelte';
	import { bildschirme, lichtkegel, nur_schein } from '#lib/bildschirm';
	import { darf_offen, im_raum, type Geraet, type Haus } from '#lib/haus';
	import { DREHUNG, drin, GEGENUEBER, huelle, kasten, mehr, RICHTUNG, schraeg, z, type Punkt, type Rechteck, type Richtung } from '#lib/flaechen';
	import { ausschnitt, fluegel, lage, um_zimmer, zu_sehen, type Blatt, type Oeffnung, type Zimmer } from '#lib/grundriss';
	import { raum_stand, type Raumstand } from '#lib/hausbild';
	import { im_plan } from '#lib/lamellen';
	import { Leinwand } from '#lib/leinwand';
	import { css, GRUND, GRUND_AN_DER_WAND, moebel, schrift, type Thema } from '#lib/lichtfarben';
	import { mittel } from '#lib/licht';
	import { auf_dieser_karte, kurz_gedreht, linienzug, maeher_pfad, platz, was_er_tut } from '#lib/maeher';
	import { MASCHINEN, zeichnen, type Stueckname } from '#lib/moebel';
	import Schall from './Schall.svelte';
	import { musikorte } from '#lib/musik';
	import { pfad } from '#lib/pfad';
	import { auf_blatt, flaeche } from '#lib/regner';
	import { beleuchten, lage as lichtlage, offen as laesst_durch, type Schein } from '#lib/schein';
	import { flecken, schatten } from '#lib/sonne';
	import { kw } from '#lib/strom';

	let {
		blatt,
		haus,
		mit_licht = true,
		nur_bild = false,
		ohne_ziel = false,
		lichttaste,
		ungewiss = false,
		musik_aktuell = true,
		an_der_wand = false,
		zaehlt = () => true
	}: {
		blatt: Blatt;
		haus: Haus;
		/** `false`, solange noch andere Blätter dran sind: Das erste Rechnen dauert einen Moment. */
		mit_licht?: boolean;
		/** Ohne Namen und Links, für einen Ausschnitt. */
		nur_bild?: boolean;
		/** Mit Namen, aber ein Tipp führt nirgendwohin. */
		ohne_ziel?: boolean;
		/** Auf dem Tablet schaltet ein Tipp nur die ausdrücklich gewählten Räume. */
		lichttaste?: (raum: string) => { text: string; tippen: () => void } | undefined;
		/** Was offen oder zu ist, wird gerade geprüft (components/Zugang.svelte). Licht und Räume bleiben, wie sie sind. */
		ungewiss?: boolean;
		musik_aktuell?: boolean;
		/** Immer dunkel und ohne Bewegung, für einen Bildschirm an der Wand: Dort hängt oft ein kleiner Rechner, und was flimmert, zieht den ganzen Tag den Blick auf sich. */
		an_der_wand?: boolean;
		/** Ob etwas Offenes schon orange ist. An der Wand erst nach zwei Minuten (lib/wand.ts). */
		zaehlt?: (g: Geraet) => boolean;
	} = $props();
	const eigene = $props.id();
	const raumgriff = (el: HTMLElement, text: string | undefined) => {
		if (!text) return;
		const schutz = griff(el, { was: text, ruhe: RUHE_MS });
		return {
			update: (neu: string | undefined) => schutz?.update?.({ was: neu ?? '', ruhe: RUHE_MS }),
			destroy: () => schutz?.destroy?.()
		};
	};

	const raeume = $derived(new Map(haus.raeume.map((r) => [r.id, r])));
	const raum_von = (x: Zimmer) => (x.raum ? (raeume.get(x.raum.id) ?? x.raum) : null);
	const grund = $derived(blatt.zimmer.filter((x) => x.art === 'boden'));
	const stehend = $derived(blatt.zimmer.filter((x) => x.art !== 'boden'));
	const musik = $derived(!musik_aktuell || (nur_bild && !an_der_wand) ? [] : stehend.flatMap((x) => musikorte(haus, x).map((g) => ({ x, ...g }))));
	const sonne = $derived(haus.leistung?.sonne ?? null);
	/** Alle Module eines Dachs zusammen: Lassen sie in der Mitte Platz, etwa für ein Fenster, steht dort, was sie liefern. */
	const module = $derived(blatt.zimmer.map((x) => x.moebel.filter((m) => m.was === 'solar').map((m) => m.feld)).find((l) => l.length) ?? null);

	/** Mit dem Rücken zu dieser Seite: der Weg dorthin, Breite und Tiefe. */
	function gedreht([x, y, b, t]: Rechteck, wand: Richtung): { transform: string; b: number; t: number } {
		if (schraeg(wand)) return { transform: `translate(${z(x + b / 2)} ${z(y + t / 2)}) rotate(${DREHUNG[wand]}) translate(${z(-b / 2)} ${z(-t / 2)})`, b, t };
		if (wand === 'n') return { transform: `translate(${x} ${y})`, b, t };
		if (wand === 's') return { transform: `translate(${z(x + b)} ${z(y + t)}) rotate(180)`, b, t };
		return { transform: wand === 'o' ? `translate(${z(x + b)} ${y}) rotate(90)` : `translate(${x} ${z(y + t)}) rotate(-90)`, b: t, t: b };
	}

	/** Was der Kontakt und der Rollladen davor melden. */
	function stand_von(o: Oeffnung) {
		const g = haus.geraete[o.id ?? ''];
		const kontakt = g?.art === 'rollladen' ? haus.geraete[g.tuer ?? ''] : g;
		return {
			/** Wie weit er offen ist, 0 bis 1; ohne Rollladen `null`. */
			behang: g?.behang,
			rollladen: g?.art === 'rollladen' && !g.weg && typeof g.pos === 'number' ? im_plan(g.pos, g.neigung) : null,
			stand: kontakt && !kontakt.weg ? (kontakt.stand ?? null) : null,
			/** Dann ist sie zwar aufgeschlagen, aber nicht orange. */
			darf: !!kontakt && (darf_offen(haus, kontakt) || !zaehlt(kontakt))
		};
	}
	/** Blick von oben. Vorhänge geben das Glas in der Mitte frei. Bei den übrigen zeigt die Strichstärke oder die Lücke, wie viel Licht noch durchkommt. */
	function vor_dem_glas(art: Geraet['behang'], offen: number, b: number, t: number) {
		const y = z(t * 0.17);
		const zu = 1 - offen;
		const n = Math.max(1, Math.round(b / 0.22));
		const schritt = b / n;
		if (art === 'vorhang') {
			const haelfte = b * zu / 2;
			const falten = Math.max(1, Math.round(haelfte / 0.19));
			const fluegel = (richtung: number) => {
				const dx = z(richtung * haelfte / (2 * falten));
				return `q${dx} .16 ${2 * dx} 0`.repeat(falten);
			};
			return { d: `M0 .04${fluegel(1)}M${b} .04${fluegel(-1)}`, dicke: 0.075 };
		}
		if (art === 'jalousie') {
			const d = Array.from({ length: n }, (_, i) => `M${z(i * schritt)} .14l${z(schritt * 0.73)} -.11`).join('');
			return { d, dicke: z(0.025 + 0.085 * zu) };
		}
		if (art === 'plissee') {
			const d = 'M0 .14' + `l${z(schritt / 2)} -.11 ${z(schritt / 2)} .11`.repeat(n);
			return { d, dicke: z(0.02 + 0.06 * zu) };
		}
		if (art === 'rollo') return { d: `M0 ${y}h${b}`, dicke: z(0.035 + 0.12 * zu) };
		return { d: `M0 ${y}h${b}`, dicke: 0.11, striche: offen > 0.03 ? `${z(zu * 0.2)} ${z(offen * 0.2)}` : undefined };
	}

	/** Was gerade beregnet wird. Häuser und Garage liegen darüber. */
	const nass = $derived(auf_blatt(haus, blatt).filter((x) => x.an).map((x) => flaeche(x.r, x.ort)));
	const GRUEN = ['baum', 'hecke', 'teich'];
	/** Die Pumpe steht nur im Plan, solange Hus sie zeigt. Im Winter ist sie abgebaut. */
	const pumpe = (x: Zimmer) => Object.values(haus.geraete).find((g) => g.art === 'schalter' && g.symbol === 'pumpe' && g.raum === x.raum?.id);
	/** Was in diesem Stück steckt, der Reihe nach. Zwei Öfen übereinander sind eins. Hängt es an einem Schalter, zählt nur, was der über die Maschine weiß. */
	const maschinen = (x: Zimmer, was: Stueckname) => (MASCHINEN[was] && x.raum ? im_raum(haus, x.raum.id, 'maschine', 'schalter').filter((g) => g.symbol === MASCHINEN[was] && (g.art === 'maschine' || g.laeuft !== undefined)) : []);
	const arbeitet = (g: Geraet) => !g.weg && !!(g.art === 'schalter' ? g.laeuft : g.an);
	/** Von denen liegt nur der Schein im Plan, und zwar woanders: Das Möbel im selben Zimmer sind sie nicht. */
	const nur_als_schein = $derived(bildschirme(haus.grundriss));
	const fernseher = (x: Zimmer) => (x.raum ? im_raum(haus, x.raum.id, 'tv').filter((g) => g.an && !g.weg && !nur_als_schein.includes(g.id)) : []);
	const laeuft = (x: Zimmer, was: Stueckname) =>
		was === 'wechselrichter' ? (sonne ?? 0) > 0 : was === 'pumpe' ? !!pumpe(x)?.laeuft && !pumpe(x)!.weg : was === 'fernseher' ? fernseher(x).length > 0 : maschinen(x, was).some(arbeitet);
	const OFEN = /^(backofen|doppelofen)$/;
	/** Zeigt auf seine Art, dass es arbeitet, und wird nicht einfach kräftiger. */
	const EIGEN = /^(backofen|doppelofen|usv|fernseher)$/;
	/** Heizt der Ofen hinter dieser Scheibe? Der obere hat den kleineren Rang. */
	function glueht(x: Zimmer, was: Stueckname, nr: number | undefined): boolean {
		const g = nr === undefined ? undefined : maschinen(x, was)[nr];
		return !!g && arbeitet(g);
	}

	/** Striche quer zur Treppe, dazu der Pfeil nach oben. */
	function treppe({ feld: [x, y, b, t], nach, stufen }: Zimmer['treppen'][number]) {
		const hoch = nach === 'n' || nach === 's';
		const l = Array.from({ length: stufen - 1 }, (_, i) => (hoch ? `M${x} ${z(y + (t / stufen) * (i + 1))}h${b}` : `M${z(x + (b / stufen) * (i + 1))} ${y}v${t}`)).join('');
		const vor = nach === 's' || nach === 'o' ? 1 : -1;
		const [mx, my] = [z(x + b / 2), z(y + t / 2)];
		const [von, bis] = hoch ? [vor > 0 ? y + 0.2 : y + t - 0.2, vor > 0 ? y + t - 0.12 : y + 0.12] : [vor > 0 ? x + 0.2 : x + b - 0.2, vor > 0 ? x + b - 0.12 : x + 0.12];
		const pfeil = hoch ? `M${mx} ${z(von)}V${z(bis)}M${z(mx - 0.13)} ${z(bis - vor * 0.18)}L${mx} ${z(bis)}l.13 ${z(-vor * 0.18)}` : `M${z(von)} ${my}H${z(bis)}M${z(bis - vor * 0.18)} ${z(my - 0.13)}L${z(bis)} ${my}l${z(-vor * 0.18)} .13`;
		return { stufen: l, pfeil };
	}
	/** Das Dach von oben: zwei Hälften und der First. */
	function dach(x: Zimmer) {
		const [dx, dy, b, t] = um_zimmer(x);
		const [quer, tief] = [x.art === 'dach-quer', x.art === 'dach-quer' ? t : b];
		// Ziegelreihen parallel zum First.
		const reihen = Array.from({ length: Math.floor(tief / 0.42) - 1 }, (_, i) => (quer ? `M${dx} ${z(dy + (i + 1) * 0.42)}h${b}` : `M${z(dx + (i + 1) * 0.42)} ${dy}v${t}`)).join('');
		return quer ? { schatten: kasten([dx, dy, b, t / 2]), first: `M${dx} ${z(dy + t / 2)}h${b}`, reihen } : { schatten: kasten([dx, dy, b / 2, t]), first: `M${z(dx + b / 2)} ${dy}v${t}`, reihen };
	}

	/* ---------- Licht ---------- */
	const dunkel = new MediaQuery('prefers-color-scheme: dark');
	const wenig_bewegung = new MediaQuery('prefers-reduced-motion: reduce');
	const ruhig = $derived({ current: an_der_wand || wenig_bewegung.current });
	const kontrastreich = new MediaQuery('prefers-contrast: more');
	const thema = $derived<Thema>(an_der_wand || dunkel.current ? 'dunkel' : 'hell');
	/** Nur bei einer neuen Lichtlage rechnen, nicht bei jeder Meldung vom Stromzähler. */
	const licht_jetzt = $derived(mit_licht ? lichtlage(blatt, haus) : null);
	let fertig = $state.raw<{ blatt: Blatt; schein: Schein; sofort: boolean } | null>(null);
	const licht = $derived(mit_licht && fertig?.blatt === blatt ? fertig.schein : null);
	$effect(() => {
		const b = blatt;
		if (licht_jetzt === null) return;
		return beleuchten(b, untrack(() => haus), licht_jetzt, (schein, sofort) => {
			fertig = { blatt: b, schein, sofort };
		});
	});

	const leinwand = new Leinwand();
	let bild: HTMLCanvasElement | undefined = $state();
	$effect(() => {
		if (!bild || !fertig) return;
		leinwand.zeigen(bild, licht, thema, fertig.sofort || ruhig.current);
	});
	$effect(() => () => leinwand.beenden());

	/* ---------- Sonne ---------- */
	/** Zahlen statt Objekten: Sonst rechnete jede Meldung vom Stromzähler neu. */
	const himmel = $derived(haus.himmel);
	const norden = $derived(haus.grundriss?.himmel?.norden ?? null);
	const scheint = $derived(himmel && norden !== null ? himmel.scheint : 0);
	const sonnenlage = $derived(scheint > 0 && himmel ? `${himmel.azimut} ${himmel.hoehe} ${blatt.zimmer.flatMap((x) => x.oeffnungen).map((o) => { const s = stand_von(o); return `${s.rollladen ?? ''}${o.art === 'tor' ? s.stand : ''}`; })} ${blatt.loecher.map((o) => laesst_durch(haus, o))}` : null);
	const sonnig = $derived.by(() => {
		const b = blatt;
		if (sonnenlage === null) return null;
		return untrack(() => ({ flecken: flecken(b, haus, himmel!, norden!, (o) => laesst_durch(haus, o)), schatten: schatten(b, himmel!, norden!) }));
	});

	/* ---------- Fernseher und andere Bildschirme ---------- */
	/** Je Zimmer, in dem ein Fernseher an ist: wohin sein Licht fällt, und ob sich im Bild etwas bewegt. */
	/** Wo Licht hinkann: An einer Wand endet es, in einen offenen Raum daneben fällt es hinein. */
	const boden = $derived(stehend.flatMap((x) => (x.art === 'zimmer' ? x.feld : [])));
	const fernsehlicht = $derived(
		stehend.flatMap((x) => {
			const [an, m] = [x.art === 'zimmer' ? fernseher(x) : [], x.moebel.find((y) => y.was === 'fernseher')];
			return an.length && m ? [{ ...lichtkegel(m.feld, m.wand, boden), bewegt: an.some((g) => g.laeuft) }] : [];
		})
	);
	/** Dazu die, von denen nur der Schein zu sehen ist: Das Gerät zeichnet der Plan nicht. An der Wand fehlen sie, dort ist es meist der, auf dem man das gerade liest. */
	const schirme = $derived(
		[
			...fernsehlicht.map((s) => ({ ...s, leiser: false })),
			...(an_der_wand ? [] : blatt.bildschirme).flatMap((p) => {
				const [g, [vx, vy]] = [haus.geraete[p.id], RICHTUNG[p.nach]];
				const x = g?.an && !g.weg ? stehend.find((y) => y.art === 'zimmer' && y.feld.some((f) => drin(mehr(f, 0.005), [p.ort[0] + vx * 0.1, p.ort[1] + vy * 0.1]))) : undefined;
				return x ? [{ ...nur_schein(p, boden), bewegt: g.art === 'tv' && !!g.laeuft, leiser: true }] : [];
			})
			// Stehen für denselben Schirm zwei Geräte da, etwa Steckdose und Fernseher, leuchtet er einmal.
		].filter((s, i, l) => l.findIndex((t) => t.d === s.d) === i)
	);

	/* ---------- Mähroboter ---------- */
	/** Sein Rasen und die Bahnen von heute. Pflaster und Beete liegen darüber. */
	const rasen = $derived(
		blatt.maeher.flatMap((p) => {
			const k = haus.geraete[p.id]?.art === 'maeher' ? haus.rasen[p.id] : undefined;
			return k && auf_dieser_karte(p, k.karte) ? [{ id: p.id, flaeche: linienzug(k.flaechen, p, true), bahnen: linienzug(k.bahnen, p) }] : [];
		})
	);
	/** Wo er wohnt. Im Winter ist sie abgebaut wie er. */
	const stationen = $derived(
		blatt.maeher.flatMap((p) => {
			const wo = platz(haus.geraete[p.id], p, 'station');
			return wo && drin(blatt.rahmen, wo.ort) ? [{ id: p.id, transform: `translate(${wo.ort.join(' ')}) rotate(${wo.blick})` }] : [];
		})
	);
	/** Wo er zuletzt gezeichnet war und wohin er schaute. */
	const zuletzt = new Map<string, { ort: Punkt; blick: number }>();
	/** Weiter kommt er zwischen zwei Meldungen nicht. War die App solange zu, soll er nicht quer übers Haus fahren. */
	const SPRUNG = 4;
	const maeher = $derived(
		blatt.maeher.flatMap((p) => {
			const [g, wo] = [haus.geraete[p.id], platz(haus.geraete[p.id], p)];
			// Trägt ihn jemand vom Grundstück, ist er hier nicht mehr zu sehen.
			if (!wo || !drin(blatt.rahmen, wo.ort)) return [];
			const davor = zuletzt.get(p.id) ?? wo;
			const blick = kurz_gedreht(davor.blick, wo.blick);
			zuletzt.set(p.id, { ort: wo.ort, blick });
			const je = 100 / blatt.rahmen[2];
			return [{ g, x: z((wo.ort[0] - blatt.rahmen[0]) * je), y: z((wo.ort[1] - blatt.rahmen[1]) * je), blick, springt: Math.hypot(wo.ort[0] - davor.ort[0], wo.ort[1] - davor.ort[1]) > SPRUNG }];
		})
	);

	const hell_bei = (f: Rechteck) => (licht ? mittel(licht.r, licht.e, f) : 0);
	/** Über mehrere Teile hinweg, jedes nach seiner Größe. */
	const hell_auf = (l: Rechteck[]) => l.reduce((n, f) => n + hell_bei(f) * f[2] * f[3], 0) / l.reduce((n, f) => n + f[2] * f[3], 0);
	/** Was in diesem Licht steht. Unter dem Dach ist keins zu sehen. */
	function im_licht(x: Zimmer, f: Rechteck, was: 'laub' | 'laeuft' | '' = '', platte?: Rechteck[]): string | undefined {
		const m = licht && (x.art === 'zimmer' || x.art === 'boden') ? moebel(thema, platte ? hell_auf(platte) : hell_bei(f), was, kontrastreich.current, an_der_wand ? GRUND_AN_DER_WAND : undefined) : null;
		return m ? `--zimmer-moebel:${m.flaeche};--zimmer-strich:${m.strich};--zimmer-rand:${m.hell}` : undefined;
	}
	/** Das Orange muss sich vom Licht abheben. */
	function orange(feld: Rechteck): string | undefined {
		const f = licht ? schrift(thema, [hell_bei(feld)]) : null;
		return f ? css(f.offen) : undefined;
	}
	/** Schlägt der Flügel nach draußen auf, liegt er nicht im Licht des Zimmers. */
	const offen_im_licht = (o: Oeffnung) => (o.hinaus ? undefined : orange(um_die_oeffnung(o.feld)));
	const um_die_oeffnung = ([x, y, b, t]: Rechteck): Rechteck => [x - 0.3, y - 0.3, b + 0.6, t + 0.6];
	/** Wo die Zeilen eines Schilds wirklich stehen, am iPhone gemessen. */
	function zeilen(laenge: number, wie_viele: number, [x, y, b, t]: Rechteck): Rechteck {
		const m = blatt.rahmen[2] / 10;
		const [breit, hoch] = [Math.min(b, Math.max(laenge * 0.2, 1.5) * m), Math.min(t, 0.475 * wie_viele * m)];
		return [x + (b - breit) / 2, y + (t - hoch) / 2, breit, hoch];
	}
	/** Schein und Schatten hinter der Schrift: Farbe und Größe je Lage. Zeichen kennen keinen Textschatten, sie bekommen dasselbe als Filter. */
	const HOF: Record<'dunkel' | 'hell', [groesse: number, farbe: string][]> = {
		dunkel: [[2, '36 26 6 / .9'], [6, '36 26 6 / .75'], [14, '36 26 6 / .65']],
		hell: [[3, '255 232 184 / .6'], [8, '255 232 184 / .55']]
	};
	/** Name und Werte stehen manchmal getrennt, der eine im Dunkeln, die anderen im Licht: Jedes Schild bekommt seine Farben. */
	function schriftfarben(x: Zimmer, feld: Rechteck | null, laenge: number, wie_viele: number): string {
		if (!licht || !feld || (x.art !== 'zimmer' && x.art !== 'boden')) return '';
		const [a, b, c, d] = zeilen(laenge, wie_viele, feld);
		const stellen = Array.from({ length: 8 }, (_, i) => hell_bei([a + (c / 4) * (i % 4), b + (d / 2) * (i >> 2), c / 4, d / 2]));
		const f = schrift(thema, stellen, GRUND[thema][x.art === 'boden' || x.daneben ? 'garten' : 'boden'], kontrastreich.current);
		if (!f) return '';
		const hof = f.hof ? `--schrift-hof:${HOF[f.hof].map(([n, farbe]) => `0 0 ${n}px rgb(${farbe})`)};--bild-hof:${HOF[f.hof].slice(0, 2).map(([n, farbe]) => `drop-shadow(0 0 ${n / 2}px rgb(${farbe}))`).join(' ')}` : '';
		return `--zimmer-text:${css(f.text)};--zimmer-zweit:${css(f.zweit)};--zimmer-offen:${css(f.offen)};${hof}`;
	}
</script>

{#snippet oeffnung(o: Oeffnung, x: Zimmer)}
	{@const s = stand_von(o)}
	{@const offen = s.stand === 'offen'}
	{@const teile = fluegel(o)}
	{@const w = gedreht(o.feld, GEGENUEBER[o.auf])}
	{@const f = im_licht(x, um_die_oeffnung(o.feld))}
	<g class="beleuchtet" style={f} style:--zimmer-offen={offen ? offen_im_licht(o) : undefined}>
	{#if o.art === 'fenster' || o.aussen}<path class="fensterglas" d={kasten(o.feld)} />{/if}
	{#if o.art === 'tor'}
		<!-- Meldet es sich nicht, darf es nicht geschlossen aussehen. -->
		<path class={offen ? 'torweg' : 'torblatt'} class:unklar={!!o.id && !s.stand} transform={w.transform} d="M0 {z(w.t / 2)}h{w.b}" />
	{:else if o.art === 'fenster'}
		<g transform={w.transform}>
			<path class="rahmen" d="M0 {z(w.t * 0.42)}h{w.b}M0 {z(w.t * 0.62)}h{w.b}M.03 {z(w.t * 0.34)}v{z(w.t * 0.36)}M{z(w.b - 0.03)} {z(w.t * 0.34)}v{z(w.t * 0.36)}{o.fluegel > 1 ? `M${z(w.b / 2)} ${z(w.t * 0.34)}v${z(w.t * 0.36)}` : ''}" />
		</g>
		{#if offen}<path class="fensterglas" d={kasten(teile[0].feld)} />{/if}
		{#if s.rollladen !== null && s.rollladen < 0.97}
			{@const muster = vor_dem_glas(s.behang, s.rollladen, w.b, w.t)}
			<path class="panzer" transform={w.transform} d={muster.d} stroke-width={muster.dicke} stroke-dasharray={muster.striche} />
		{/if}
		{#if offen}<path class={s.darf ? 'tuerblatt' : 'auf'} d={teile[0].blatt} />{:else if s.stand === 'gekippt'}<path class={s.darf ? 'tuerblatt' : 'auf'} d={teile[0].gekippt} />{/if}
	{:else}
		<!-- Ohne Kontakt steht die Tür wie im Bauplan: aufgeschlagen, mit ihrem Bogen. -->
		{#each teile as f, i (i)}
			{#if s.stand === 'zu'}<path class="tuerblatt" d={f.zu} />{:else}<g class:auf={offen && o.aussen && !s.darf} class:hinaus={o.hinaus}><path class="tuerblatt" d={f.blatt} /><path class="bogen" d={f.bogen} /></g>{/if}
		{/each}
	{/if}
	</g>
{/snippet}

{#snippet pflaster()}
	{#if blatt.pflaster}
		<pattern id="{eigene}-pflaster" width="0.9" height="0.9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path class="fuge" d="M0 0H.9M0 0V.9" /></pattern>
		<path class="pflaster" d={blatt.pflaster} /><path d={blatt.pflaster} fill="url(#{eigene}-pflaster)" />
	{/if}
{/snippet}

{#snippet zeichnung(x: Zimmer, i: number)}
	<g class="zimmer {x.art}" class:rot={x.rote_ziegel}>
		{#if x.art === 'dach-quer' || x.art === 'dach-laengs'}<path class="flaeche" d={x.flaeche} />{/if}
		{#if x.art === 'dach-quer' || x.art === 'dach-laengs'}{@const d = dach(x)}<path class="schatten" d={d.schatten} /><path class="ziegel" d={d.reihen} /><path class="first" d={d.first} />{/if}
		{#if x.fliesen}
			<pattern id="{eigene}-{i}" x={x.feld[0][0]} y={x.feld[0][1]} width="0.5" height="0.5" patternUnits="userSpaceOnUse"><path class="fliese" d="M0 0H.5M0 0V.5" style={im_licht(x, um_zimmer(x))} /></pattern>
			<path d={x.fliesen} fill="url(#{eigene}-{i})" />
		{/if}
		{#each x.treppen as t, n (n)}{@const d = treppe(t)}<g class="beleuchtet" style={im_licht(x, t.feld)}><path class="treppe" d={kasten(t.feld)} /><path class="fein" d={d.stufen} /><path class="fein" d={d.pfeil} /></g>{/each}
		{#each x.moebel as m, n (n)}
			{#if m.was !== 'pumpe' || pumpe(x)}
			{@const w = gedreht(m.feld, m.wand)}
			{@const an = laeuft(x, m.was)}
			<g class="stueck beleuchtet {m.was}" class:laeuft={an} class:gestoert={m.was === 'pumpe' ? !!pumpe(x)?.stoerung : m.was === 'usv' && an} transform={w.transform} style={im_licht(x, m.feld, an && !EIGEN.test(m.was) ? 'laeuft' : GRUEN.includes(m.was) ? 'laub' : '', m.platte)} style:--zimmer-offen={m.was === 'usv' && an ? orange(m.feld) : undefined}>
				{#each m.umriss ? [{ d: m.umriss }] : zeichnen(m.was, w.b, w.t) as t, j (j)}
					{@const glut = glueht(x, m.was, t.nr)}
					<path class={t.wie ?? 'koerper'} class:glut style:fill={glut && (t.wie === 'scheibe' || t.wie === 'hof') ? `url(#${eigene}-${t.wie})` : undefined} d={t.d} />
				{/each}
			</g>
			{/if}
		{/each}
		{#each x.oeffnungen as o, n (n)}{@render oeffnung(o, x)}{/each}
	</g>
{/snippet}

{#snippet angaben(s: Raumstand, gezeichnet: string[], unterm_dach: boolean)}
	<span class="reihe angaben" class:vorn={s.offen}>
		{#if s.offen}<span class="offen"><Symbol name={s.offen.symbol} groesse="1.25em" /></span><span class="offen wort">{s.text}</span>{/if}
		<!-- Sonst sieht man es am Schein. Unterm Dach sagt es nur das Schild. -->
		{#if s.licht && unterm_dach}<span class="birne"><Symbol name="licht" gefuellt groesse="1.1em" /></span>{/if}
		{#each s.laufend.filter((m) => !gezeichnet.includes(m)) as m, i (i)}<span><Symbol name={m} groesse="1.2em" /></span>{/each}
		{#if !s.offen && s.text}<span class:zugang={s.zugang}>{s.text}</span>{/if}
	</span>
{/snippet}

<!-- Vor dem Namen: Der steht auch dort noch, wo für mehr kein Platz ist. -->
{#snippet alarm(s: Raumstand)}{#if s.alarm}<span class="alarm"><Symbol name={s.alarm} gefuellt groesse="1em" /></span>{/if}{/snippet}

{#snippet schild(x: Zimmer)}
	{@const r = raum_von(x)}
	{#if r}
		{@const s = raum_stand(haus, r, !ungewiss, musik_aktuell)}
		{@const um = zu_sehen(um_zimmer(x), blatt)}
		{@const gezeichnet = [...x.moebel.map((m): string => MASCHINEN[m.was] ?? m.was), ...maeher.map((m) => m.g.symbol)]}
		{@const dach = x.art === 'dach-quer' || x.art === 'dach-laengs'}
		{@const taste = lichttaste?.(r.id)}
		<svelte:element this={taste ? 'button' : ohne_ziel ? 'div' : 'a'} class="raum {x.art}" href={ohne_ziel ? undefined : pfad(`/raeume/${r.id}`)} role={ohne_ziel && !taste ? 'img' : undefined} use:raumgriff={taste?.text} onclick={taste?.tippen} aria-label={taste?.text ?? s.vorlesen} style="{lage(um, blatt.rahmen)};{ausschnitt(x, um) ? `clip-path:${ausschnitt(x, um)};` : ''}">
			{#if x.text}
				<span class="schild" class:daneben={x.daneben} aria-hidden="true" style="{lage(x.text, um)};{schriftfarben(x, x.text, r.name.length, x.wert ? 1 : 2)};--breit:{z((x.text[2] / blatt.rahmen[2]) * 100)}cqi;--lang:{z(r.name.length * 0.56 + (s.alarm ? 2.7 : 0.7))}">
					<span class="reihe raumname">{@render alarm(s)}<b>{r.name}</b></span>
					{#if !x.wert}{@render angaben(s, gezeichnet, dach)}{/if}
				</span>
			{:else if s.alarm}<span class="schild" aria-hidden="true" style={lage(um, um)}><span class="reihe">{@render alarm(s)}</span></span>
			{/if}
			{#if x.wert}<span class="schild" aria-hidden="true" style="{lage(x.wert, um)};{schriftfarben(x, x.wert, s.text ? 9 : 5, 1)}">{@render angaben(s, gezeichnet, dach)}</span>{/if}
		</svelte:element>
	{/if}
{/snippet}

<div class="blatt" class:an-der-wand={an_der_wand} class:ungewiss class:sonnt={!!sonnig?.flecken.length} class:grundstueck={grund.length > 0} data-bild={nur_bild ? undefined : `plan:${blatt.id}`} data-sicht={nur_bild ? undefined : blatt.rahmen.join(' ')} style:aspect-ratio="{blatt.rahmen[2]} / {blatt.rahmen[3]}">
	<svg viewBox={blatt.rahmen.join(' ')} aria-hidden="true" focusable="false">
		{#each grund as x, i (i)}<path class="garten" d={x.flaeche} />{/each}
		{#each rasen as k, i (k.id)}
			<clipPath id="{eigene}-rasen-{i}"><path d={k.flaeche} /></clipPath>
			<path class="rasen" d={k.flaeche} />
			<g clip-path="url(#{eigene}-rasen-{i})"><path class="gemaeht" d={k.bahnen} /><path class="bahn" d={k.bahnen} /></g>
		{/each}
		{@render pflaster()}
		{#each nass as d, i (i)}<path class="nass" {d} />{/each}
		{#if sonnig?.schatten}<path class="wurf" style:opacity={scheint} d={sonnig.schatten} />{/if}
		{#each stehend as x, i (i)}{#if x.art === 'zimmer'}<path class="boden" d={x.flaeche} />{/if}{/each}
		<path class="fuge-zu" d={blatt.naehte} />
		{#if sonnig}
			<!-- Wo die Sonne nicht hinkommt, ist es im Vergleich dunkler. -->
			<g class="sonnig" style:opacity={scheint}>{#each stehend as x, i (i)}{#if x.art === 'zimmer'}<path class="drinnen" d={x.flaeche} />{/if}{/each}</g>
		{/if}
	</svg>
	{#if sonnig?.flecken.length}
		<svg class="sonnig strahlen" style:opacity={scheint} viewBox={blatt.rahmen.join(' ')} aria-hidden="true">
			{#each sonnig.flecken as f, i (i)}
				<linearGradient id="{eigene}-sonne-{i}" gradientUnits="userSpaceOnUse" x1={f.von[0]} y1={f.von[1]} x2={f.bis[0]} y2={f.bis[1]}><stop class="sonnenschein" stop-opacity="0" /><stop class="sonnenschein" offset={f.vorn} /><stop class="sonnenschein" offset={f.hinten} style="stop-opacity:var(--plan-fern)" /><stop class="sonnenschein" offset="1" stop-opacity="0" /></linearGradient>
				<path d={f.d} fill="url(#{eigene}-sonne-{i})" />
			{/each}
		</svg>
	{/if}
	<canvas bind:this={bild} aria-hidden="true"></canvas>
	{#each schirme as s, i (s.d)}
		<svg class="schirmlicht" class:bewegt={s.bewegt} class:leiser={s.leiser} viewBox={blatt.rahmen.join(' ')} aria-hidden="true" transition:fade={{ duration: ruhig.current ? 0 : 400 }}>
			<radialGradient id="{eigene}-schirm-{i}" gradientUnits="userSpaceOnUse" cx={s.mitte[0]} cy={s.mitte[1]} r={s.reicht}><stop stop-opacity=".95" /><stop offset=".2" stop-opacity=".62" /><stop offset=".5" stop-opacity=".25" /><stop offset=".78" stop-opacity=".05" /><stop offset="1" stop-opacity="0" /></radialGradient>
			<!-- Weich gezeichnet wird im Bild, nicht im Stil: Sonst rechnete es das Telefon mit jedem Flimmern neu. -->
			<filter id="{eigene}-weich-{i}" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation=".09" /></filter>
			<path d={s.d} fill="url(#{eigene}-schirm-{i})" filter="url(#{eigene}-weich-{i})" />
		</svg>
	{/each}
	<svg viewBox={blatt.rahmen.join(' ')} aria-hidden="true" focusable="false">
		<!-- Das Licht reicht ein Stück unter die Wände. Sie liegen darüber, mit den Räumen ausgespart. -->
		<mask id="{eigene}-waende" maskUnits="userSpaceOnUse" x={blatt.rahmen[0]} y={blatt.rahmen[1]} width={blatt.rahmen[2]} height={blatt.rahmen[3]}>
			<path d={kasten(blatt.rahmen)} fill="#fff" />
			{#each stehend as x, i (i)}{#if x.art === 'zimmer'}<path d={x.flaeche} />{/if}{/each}
			<!-- Ohne Wand dazwischen bliebe von ihr eine Haarlinie stehen. -->
			<path d={blatt.naehte} stroke="#000" stroke-width=".04" />
		</mask>
		{#if blatt.zimmer.some((x) => x.moebel.some((m) => OFEN.test(m.was)))}
			<radialGradient id="{eigene}-scheibe" r=".62"><stop class="glut-mitte" /><stop class="glut-ring" offset=".6" /><stop class="glut-rand" offset="1" /></radialGradient>
			<radialGradient id="{eigene}-hof"><stop class="glut-ring" stop-opacity=".55" /><stop class="glut-ring" offset=".55" stop-opacity=".25" /><stop class="glut-ring" offset="1" stop-opacity="0" /></radialGradient>
		{/if}
		<g class="mauern"><g mask="url(#{eigene}-waende)"><path class="wand" d={blatt.waende} /><path class="leer" d={blatt.leer} /></g></g>
		{#each stationen as s (s.id)}
			<g class="station" transform={s.transform}><path class="platte" d="M-.72-.5h1.36q.16 0 .16.16v.68q0 .16-.16.16h-1.36q-.1 0-.1-.1v-.8q0-.1.1-.1z" /><path class="saeule" d="M.62-.34v.68" /><path class="blitz" d="M.1-.27l-.3.33h.2l-.1.23.3-.33h-.2z" /></g>
		{/each}
		{#each [...grund, ...stehend] as x, i (i)}{@render zeichnung(x, i)}{/each}
	</svg>
	{#each musik as { id, ort, radius } (id)}
		<Schall sicht={blatt.rahmen} {blatt} {ort} {radius} />
	{/each}
	{#if !nur_bild}
		{#each [...grund, ...stehend] as x (x.raum?.id ?? x)}{@render schild(x)}{/each}
		{#if module && sonne}
			<svelte:element this={ohne_ziel ? 'div' : 'a'} class="sonne" href={ohne_ziel ? undefined : pfad('/energie')} role={ohne_ziel ? 'img' : undefined} aria-label="{kw(sonne)} von der Sonne" style={lage(zu_sehen(huelle(module), blatt), blatt.rahmen)}><span aria-hidden="true"><Symbol name="sonne" groesse="1.3em" />{kw(sonne)}</span></svelte:element>
		{/if}
	{/if}
	{#if !ohne_ziel}
		{#each musik as { x, id, ort } (id)}
			{@const r = raum_von(x)}
			{#if r}
				<span class="musik" style={lage([ort[0], ort[1], 0, 0], blatt.rahmen)}>
					<a href={pfad(`/raeume/${r.id}#musik`)} aria-label="Zur Musik · {r.name}"></a>
				</span>
			{/if}
		{/each}
	{/if}
	{#if maeher.length}
		<!-- Über den Schildern: Ihn muss man finden, wie das Gartenhaus heißt, weiß man. -->
		<div class="fahrbahn" aria-hidden="true">
			{#each maeher as m (m.g.id)}
				<svg class="maeher" class:gestoert={m.g.stoerung} class:stumm={m.g.weg} class:springt={m.springt} class:daheim={m.g.macht === 'station' || m.g.macht === 'laedt'} viewBox="-1 -1 2 2" style="--x:{m.x}cqi;--y:{m.y}cqi;--blick:{m.blick}deg">
					<path class="raeder" d="M-.62-.6h.5M-.62.6h.5" /><path class="koerper" d="M-.7-.34q0-.17.17-.17h.65q.62.03.62.51t-.62.51h-.65q-.17 0-.17-.17z" /><path class="kante" d="M.36-.36q.2.36 0 .72" /><circle class="knopf" cx="-.12" r=".17" />
				</svg>
			{/each}
		</div>
		{#if !nur_bild}
			{#each maeher as m (m.g.id)}
				<svelte:element this={ohne_ziel ? 'div' : 'a'} class="zum-maeher" href={ohne_ziel ? undefined : pfad(maeher_pfad(m.g.id))} role={ohne_ziel ? 'img' : undefined} aria-label="{m.g.name} {was_er_tut(m.g) ?? 'in der Station'}" style="--x:{m.x}cqi;--y:{m.y}cqi"></svelte:element>
			{/each}
		{/if}
	{/if}
</div>

<style>
	.blatt {
		container: blatt / inline-size;
		position: relative;
		width: 100%;
	}

	.blatt > svg,
	canvas {
		position: absolute;
		inset: 0;
		display: block;
		width: 100%;
		height: 100%;
	}

	.blatt > svg {
		overflow: visible;
	}

	/* Draußen darf das Haus aus dem Bild ragen. */
	.grundstueck > svg {
		overflow: hidden;
	}

	/* ---- Mauern ---- */
	.wand {
		fill: var(--plan-wand);
	}

	.leer {
		fill: var(--plan-leer);
	}

	.pflaster {
		fill: var(--plan-pflaster);
	}

	.nass {
		fill: var(--plan-foerdert);
		fill-opacity: 0.42;
		stroke: var(--plan-foerdert);
		stroke-width: 0.07;
	}

	.fuge {
		stroke: var(--plan-boden);
		stroke-width: 0.05;
		opacity: 0.35;
	}

	.fliese {
		stroke: var(--zimmer-moebel);
		stroke-width: 0.04;
		opacity: 0.7;
	}

	/* ---- Zimmer ---- */
	.garten {
		fill: var(--plan-garten);
	}

	/* ---- Mähroboter: Hoch steht der Rasen dunkel, gemäht ist er hell, in den Bahnen, die er fuhr. ---- */
	.rasen {
		fill: var(--plan-rasen);
	}

	/* So breit wie sein Messer. */
	.gemaeht {
		fill: none;
		stroke: var(--plan-gemaeht);
		stroke-width: 0.24;
		stroke-linejoin: round;
		stroke-linecap: round;
	}

	.bahn {
		fill: none;
		stroke: var(--plan-bahn);
		stroke-width: 0.035;
	}

	/* Er liegt für sich, damit beim Fahren nicht der ganze Plan neu gemalt wird. Am Rand des Blatts ist Schluss. */
	.fahrbahn {
		position: absolute;
		inset: 0;
		overflow: hidden;
		pointer-events: none;
	}

	.maeher,
	.zum-maeher {
		position: absolute;
		inset: 0 auto auto 0;
	}

	/* In jedem Garten gleich groß und immer größer als in echt, sonst fände ihn niemand. */
	.maeher {
		width: 9.6cqi;
		height: 9.6cqi;
		margin: -4.8cqi 0 0 -4.8cqi;
		transform: translate(var(--x), var(--y)) rotate(var(--blick)) scale(var(--gross, 1));
		/* Alle drei Sekunden kommt sein nächster Ort, so lange fährt er dorthin. */
		transition: transform 3s linear;
	}

	.maeher.springt {
		transition: none;
	}

	.maeher .koerper {
		fill: var(--plan-maeher);
		stroke: var(--plan-wand);
		stroke-width: 0.07;
	}

	.maeher .raeder {
		stroke: var(--plan-wand);
		stroke-width: 0.17;
		stroke-linecap: round;
	}

	.maeher .kante {
		fill: none;
		stroke: var(--plan-wand);
		stroke-width: 0.06;
	}

	.maeher .knopf {
		fill: var(--plan-wand);
	}

	.maeher.gestoert .koerper {
		fill: var(--offen);
	}

	/* In seiner Station muss ihn niemand suchen: Dort ist er so klein, dass er hineinpasst. */
	.maeher.daheim {
		--gross: 0.58;
	}

	.platte {
		fill: var(--plan-moebel);
		stroke: var(--plan-strich);
		stroke-width: 0.05;
	}

	.saeule {
		stroke: var(--plan-wand);
		stroke-width: 0.12;
		stroke-linecap: round;
	}

	.station .blitz {
		fill: var(--plan-wand);
	}

	/* Zuletzt war er hier. Ob er es noch ist, weiß niemand. */
	.maeher.stumm {
		opacity: 0.6;
	}

	.zum-maeher {
		width: 44px;
		height: 44px;
		margin: -22px 0 0 -22px;
		border-radius: 50%;
		transform: translate(var(--x), var(--y));
		-webkit-tap-highlight-color: transparent;
	}

	path.boden {
		fill: var(--plan-boden);
	}

	/* ---- Sonne ---- */
	.sonnig,
	.wurf {
		transition: opacity 3s linear;
	}

	.drinnen {
		fill: var(--plan-drinnen);
	}

	/* Auf einem Sonnenfleck wäre das Grau der Temperaturen zu blass. */
	.sonnt {
		--plan-zweit: color-mix(in srgb, var(--text) 75%, var(--plan-boden));
	}

	/* Ein Hauch: Die Sonne ist kein Punkt, eine harte Kante gibt es nicht. */
	.strahlen {
		filter: blur(0.22cqi);
	}

	.sonnenschein {
		stop-color: var(--plan-sonne);
	}

	.wurf {
		fill: var(--plan-wurf);
	}

	.fuge-zu {
		stroke: var(--plan-boden);
		stroke-width: 0.04;
	}

	.flaeche {
		fill: var(--zimmer-rand);
	}

	/* So schnell wie das Licht auf dem Boden (lib/leinwand.ts). */
	.beleuchtet {
		transition:
			--zimmer-rand 0.35s ease,
			--zimmer-moebel 0.35s ease,
			--zimmer-strich 0.35s ease;
	}

	.koerper,
	.treppe {
		fill: var(--zimmer-moebel);
		stroke: var(--zimmer-strich);
	}

	.hell {
		fill: var(--zimmer-rand);
		stroke: var(--zimmer-strich);
	}

	.voll {
		fill: var(--zimmer-strich);
	}

	.strich,
	.fein {
		fill: none;
		stroke: var(--zimmer-strich);
	}

	.stueck path,
	.treppe,
	.fein {
		stroke-width: 0.025;
		stroke-linejoin: round;
		stroke-linecap: round;
	}

	.stueck .strich {
		stroke-width: 0.05;
	}

	.stueck .gedacht {
		fill: none;
		stroke: var(--zimmer-strich);
		stroke-dasharray: 0.09 0.07;
	}

	.stueck .wand {
		fill: var(--plan-leer);
	}

	/* Was läuft, ist kräftiger gezeichnet. */
	.laeuft:not(.backofen, .doppelofen, .usv, .fernseher) {
		--zimmer-moebel: var(--plan-laeuft);
		--zimmer-strich: var(--text);
	}

	/* ---- Fernseher: Die Scheibe leuchtet und wirft ihr Licht ins Zimmer. Es bewegt sich nur, solange etwas läuft. ---- */
	.fernseher.laeuft .voll {
		fill: var(--plan-scheibe);
		stroke: var(--plan-scheibe);
	}

	.schirmlicht {
		pointer-events: none;
	}

	.schirmlicht stop {
		stop-color: var(--plan-schirm);
	}

	.schirmlicht path {
		opacity: var(--plan-schirm-kraft);
	}

	/* Ohne Gerät ist es meist eine Anzeige, die den ganzen Tag läuft. Sie soll nicht das Auffälligste im Plan sein. */
	.leiser path {
		opacity: calc(var(--plan-schirm-kraft) * 0.75);
	}

	.bewegt {
		animation: flimmern 19s linear infinite;
		/* Liegt gerade ein anderes Blatt vorn, sieht es niemand (Hausbild.svelte). */
		animation-play-state: var(--bewegung, running);
	}

	/* Schnitt auf Schnitt, dazwischen steht das Bild fast still. */
	@keyframes flimmern {
		0%, 100% { opacity: 0.92; }
		5% { opacity: 0.88; }
		6% { opacity: 0.62; }
		10% { opacity: 0.66; }
		11% { opacity: 1; }
		19% { opacity: 0.95; }
		20% { opacity: 0.74; }
		24% { opacity: 0.7; }
		25% { opacity: 0.86; }
		34% { opacity: 0.9; }
		35% { opacity: 0.55; }
		39% { opacity: 0.6; }
		40% { opacity: 0.97; }
		46% { opacity: 1; }
		47% { opacity: 0.8; }
		57% { opacity: 0.76; }
		58% { opacity: 0.94; }
		63% { opacity: 0.9; }
		64% { opacity: 0.68; }
		71% { opacity: 0.72; }
		72% { opacity: 1; }
		80% { opacity: 0.93; }
		81% { opacity: 0.6; }
		86% { opacity: 0.64; }
		87% { opacity: 0.84; }
		94% { opacity: 0.8; }
		95% { opacity: 0.96; }
	}

	.solar .voll {
		fill: var(--plan-solar);
	}

	.solar .rahmen {
		fill: var(--plan-rahmen);
	}

	.solar .fein {
		stroke: var(--plan-rahmen);
		stroke-width: 0.012;
		opacity: 0.4;
	}

	.stueck .wasser {
		fill: var(--plan-wasser);
		stroke: var(--zimmer-strich);
	}

	/* Ein Brunnen ist trocken gezeichnet, bis die Pumpe läuft. */
	.pumpe .wasser {
		fill: var(--plan-boden);
	}

	/* ---- Ofen: dunkles Glas. Heizt er, glüht nur seine Scheibe und wirft einen Schein. ---- */
	.scheibe {
		fill: color-mix(in srgb, var(--zimmer-strich) 62%, var(--zimmer-moebel));
	}

	.stueck .glanz,
	.stueck .stab {
		fill: none;
		stroke: var(--zimmer-rand);
		stroke-width: 0.018;
		opacity: 0.55;
	}

	.stueck .stab {
		stroke: color-mix(in srgb, var(--plan-heiss) 25%, #fff1d6);
		stroke-width: 0.014;
		opacity: 0.85;
	}

	.hof:not(.glut),
	.stab:not(.glut),
	.glanz.glut {
		display: none;
	}

	.glut-mitte {
		stop-color: color-mix(in srgb, var(--plan-heiss) 55%, #ffe0b8);
	}

	.glut-ring {
		stop-color: var(--plan-heiss);
	}

	.glut-rand {
		stop-color: color-mix(in srgb, var(--plan-heiss) 78%, #5a1408);
	}

	.pumpe.laeuft {
		--zimmer-moebel: var(--plan-moebel);
		--zimmer-strich: var(--plan-foerdert);
	}

	.pumpe.laeuft .wasser {
		fill: color-mix(in srgb, var(--plan-foerdert) 45%, var(--plan-boden));
	}

	.an-der-wand .pumpe.laeuft .voll {
		animation: none;
	}

	.pumpe.laeuft .voll {
		transform-box: fill-box;
		transform-origin: center;
		animation: foerdern 2.4s ease-in-out infinite;
	}

	@keyframes foerdern {
		50% {
			transform: scale(1.45);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.pumpe.laeuft .voll,
		.bewegt {
			animation: none;
		}
	}

	.pumpe.gestoert {
		--zimmer-strich: var(--offen);
	}

	/* Am Netz steht sie nur da. Ist der Strom weg, ist ihr Akku orange. */
	.usv.gestoert .akku {
		fill: var(--zimmer-offen);
		stroke: var(--zimmer-offen);
	}

	.usv.gestoert .voll {
		fill: var(--zimmer-offen);
	}

	.usv.gestoert .blitz {
		fill: var(--zimmer-rand);
	}

	.akku {
		fill: var(--zimmer-rand);
		stroke: var(--zimmer-strich);
	}

	.blitz {
		fill: var(--zimmer-strich);
	}

	/* ---- Dach ---- */
	.schatten {
		fill: rgb(0 0 0 / 0.12);
	}

	.ziegel {
		fill: none;
		stroke: var(--plan-first);
		stroke-width: 0.03;
		opacity: 0.35;
	}

	.first {
		fill: none;
		stroke: var(--plan-first);
		stroke-width: 0.09;
	}

	/* ---- Türen und Fenster ---- */
	/* Nicht `glas`: So heißt die unscharfe Bedienebene in app.css, und jede Scheibe rechnete sie mit. */
	.fensterglas {
		fill: var(--plan-glas);
	}

	.rahmen {
		fill: none;
		stroke: var(--plan-wand);
		stroke-width: 0.035;
	}

	.panzer {
		fill: none;
		stroke: var(--plan-wand);
		stroke-linejoin: round;
	}

	.tuerblatt {
		fill: none;
		stroke: var(--zimmer-strich);
		stroke-width: 0.05;
		stroke-linecap: round;
	}

	.bogen {
		fill: none;
		stroke: var(--zimmer-strich);
		stroke-width: 0.022;
	}

	path.auf,
	.auf .tuerblatt {
		fill: none;
		stroke: var(--zimmer-offen);
		stroke-width: 0.085;
		stroke-linecap: round;
	}

	.auf .bogen {
		stroke: var(--zimmer-offen);
		stroke-width: 0.03;
		stroke-dasharray: 0.09 0.08;
	}

	/* Draußen liegt der Flügel nicht im Licht des Zimmers. */
	.auf.hinaus,
	.torweg {
		--zimmer-offen: var(--offen);
	}

	.torblatt {
		fill: none;
		stroke: var(--plan-wand);
		stroke-width: 0.12;
	}

	.unklar {
		stroke-width: 0.05;
		stroke-dasharray: 0.12 0.14;
	}

	.torweg {
		fill: none;
		stroke: var(--zimmer-offen);
		stroke-width: 0.14;
		stroke-dasharray: 0.3 0.2;
	}

	/* Bis Hus nachgesehen hat, steht nicht da, was offen oder zu ist. Die Linien bleiben blass liegen, sonst spränge das Bild. */
	.ungewiss :is(.auf, .torweg, .torblatt) {
		opacity: 0.25;
	}

	.ungewiss .angaben :is(.offen, .zugang) {
		visibility: hidden;
	}

	/* Ein Tipp auf den HomePod führt direkt zur Musik, einer daneben öffnet das Zimmer oben. */
	.musik {
		position: absolute;
		pointer-events: none;
		display: grid;
		place-content: center;
	}

	.musik a {
		pointer-events: auto;
		width: var(--treffflaeche);
		height: var(--treffflaeche);
		border-radius: 50%;
	}

	/* ---- Schilder ---- */
	.raum {
		position: absolute;
		text-decoration: none;
		-webkit-tap-highlight-color: transparent;
	}

	button.raum {
		background: transparent;
		border: none;
		padding: 0;
		touch-action: manipulation;
	}

	button.raum:focus-visible {
		outline: 3px solid white;
		outline-offset: -3px;
	}

	/* Grau wie eine angetippte Zeile (app.css) deckte es das Zimmer zu, in das man gerade fährt. */
	.raum:global(.angetippt.angetippt) {
		background-color: transparent;
	}
	.raum:global(.war-angetippt) {
		animation: none;
	}

	/* Was nicht hineinpasst, bricht um und liegt damit außerhalb: erst die Temperatur, dann das Licht, zuletzt der Name. */
	.schild {
		position: absolute;
		display: flex;
		flex-flow: column wrap;
		justify-content: center;
		overflow: hidden;
		color: var(--zimmer-text);
		text-shadow: var(--schrift-hof, none);
		pointer-events: none;
		/* Wächst mit dem Bild und der Systemschrift, aber nur, solange der Name noch hineinpasst. */
		font-size: max(11px, min(calc(0.49em + 1cqi), calc(var(--breit, 100cqi) / var(--lang, 1))));
		line-height: 1.2;
	}

	.reihe {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		width: 100%;
		height: 1.2em;
		overflow: hidden;
		white-space: nowrap;
	}

	/* Der Schatten hinter der Schrift soll auslaufen, nicht am Rand der Zeile abreißen. Umgebrochenes bleibt trotzdem draußen: Der Abstand ist größer als der Saum. */
	.schild,
	.reihe {
		--saum: 16px;
		box-sizing: content-box;
		margin: calc(-1 * var(--saum));
		padding: var(--saum);
		align-content: flex-start;
	}

	.schild {
		column-gap: calc(2 * var(--saum));
	}

	.reihe {
		row-gap: calc(2 * var(--saum));
	}

	.schild :global(svg) {
		filter: var(--bild-hof, none);
	}

	.reihe::before {
		content: '';
		width: 0.5px;
		height: 1.2em;
	}

	.reihe > * {
		display: inline-flex;
		align-items: center;
		height: 1.2em;
	}

	.raumname b {
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.angaben {
		flex-direction: row-reverse;
		font-variant-numeric: tabular-nums;
		color: var(--zimmer-zweit);
	}

	.angaben.vorn {
		flex-direction: row;
	}

	.angaben > * {
		padding-inline: 0.16em;
	}

	.birne {
		font-weight: 600;
		color: var(--zimmer-text);
	}

	.offen {
		font-weight: 600;
		color: var(--zimmer-offen);
	}

	/* Rot auf dem Boden ginge im Schein einer Lampe unter, deshalb liegt das Zeichen auf einer Fläche. */
	.reihe .alarm {
		width: 1.6em;
		justify-content: center;
		margin-inline: 0.16em;
		border-radius: var(--radius-rund);
		background: #c4161c; /* Weiß darauf 6.0:1 */
		color: #fff;
	}

	.reihe .alarm :global(svg) {
		filter: none;
	}

	.sonne {
		position: absolute;
		display: grid;
		place-items: center;
		color: var(--plan-auf-dach);
		text-decoration: none;
		font-size: calc(0.45em + 1cqi);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		-webkit-tap-highlight-color: transparent;
	}

	.sonne span {
		display: inline-flex;
		align-items: center;
		gap: 0.25em;
		padding: 0.1em 0.6em 0.1em 0.4em;
		border-radius: var(--radius-rund);
		background: var(--plan-solar);
	}

	/* ---- Farben ohne Licht. Was darin steht, bekommt seine aus lib/lichtfarben.ts. ---- */
	.zimmer,
	.raum {
		--zimmer-rand: var(--plan-boden);
		--zimmer-text: var(--text);
		--zimmer-zweit: var(--plan-zweit, var(--text-zweit));
		--zimmer-moebel: var(--plan-moebel);
		--zimmer-strich: var(--plan-strich);
		--zimmer-offen: var(--offen);
	}

	.zimmer.boden {
		--zimmer-rand: var(--plan-garten);
	}

	.boden .baum,
	.boden .hecke,
	.boden .teich {
		--zimmer-moebel: var(--plan-laub);
	}

	.blatt {
		--plan-wand: #4a5f7c;
		--plan-leer: #aebccd;
		--plan-boden: #ffffff;
		--plan-moebel: #e9eef4;
		--plan-strich: #a7b6c8;
		--plan-laeuft: #8d9db1;
		--plan-glas: #ffffff;
		--plan-dach: #5b7291;
		--plan-first: #8fa3bd;
		--plan-ziegel: #ad5140;
		--plan-ziegel-first: #d79383;
		--plan-auf-dach: #ffffff;
		--plan-solar: #25437a;
		--plan-rahmen: #c6d0dc;
		--plan-garten: #e4eae2;
		--plan-laub: #cfdacb;
		--plan-rasen: #c8d8bc;
		--plan-gemaeht: #edf4e7;
		--plan-bahn: #d2dfc8;
		--plan-maeher: #a9bdd6;
		--plan-pflaster: #d5dadf;
		--plan-wasser: #b9cbdf;
		--plan-foerdert: #2f7fc1;
		--plan-heiss: #d9583b;
		--plan-scheibe: #3d86f0;
		--plan-schirm: #5b9bf5;
		--plan-schall: #7762c9;
		--plan-schirm-kraft: 0.62;
		--plan-drinnen: rgb(74 98 134 / 0.15);
		--plan-sonne: #fffae6;
		--plan-fern: 0.9;
		--plan-wurf: rgb(38 58 84 / 0.2);
	}

	@media (prefers-color-scheme: dark) {
		.blatt {
			--plan-wand: #435873;
			--plan-leer: #293546;
			--plan-boden: #1c1c1e;
			--plan-moebel: #262d36;
			--plan-strich: #4d5b6d;
			--plan-laeuft: #6d7f96;
			--plan-glas: #0c121b;
			--plan-dach: #33455d;
			--plan-first: #56708f;
			--plan-solar: #172b52;
			--plan-rahmen: #6b7f99;
			--plan-garten: #151a15;
			--plan-laub: #222c22;
			--plan-rasen: #10150c;
			--plan-gemaeht: #26301e;
			--plan-bahn: #323f28;
			--plan-pflaster: #2c3138;
			--plan-wasser: #20344c;
			--plan-foerdert: #5aa7e6;
			--plan-heiss: #f0714f;
			--plan-scheibe: #cfe2ff;
			--plan-schirm: #6fa8ff;
			--plan-schall: #a999ff;
			--plan-schirm-kraft: 1;
			--plan-drinnen: transparent;
			--plan-sonne: rgb(255 234 188 / 0.24);
			--plan-fern: 0.6;
			--plan-wurf: rgb(0 0 0 / 0.45);
		}
	}

	/* An der Wand immer dunkel. Mauern und Möbel sind dort grau: Auf einem großen Schirm wäre das Schieferblau das Lauteste im Bild, und
	   das soll das Licht sein. Von weitem zählen die Mauern, deshalb sind sie heller als sonst. Alles andere ist wie eben, das prüft tests/wand.test.ts. */
	.blatt.an-der-wand {
		--plan-wand: #8d8e94;
		--plan-leer: #35363a;
		--plan-boden: #1c1c1e;
		--plan-moebel: #27272a;
		--plan-strich: #4a4b51;
		--plan-laeuft: #77787f;
		--plan-glas: #0a0a0c;
		--plan-dach: #33455d;
		--plan-first: #56708f;
		--plan-solar: #172b52;
		--plan-rahmen: #6b7f99;
		--plan-garten: #151a15;
		--plan-laub: #222c22;
		--plan-rasen: #10150c;
		--plan-gemaeht: #26301e;
		--plan-bahn: #323f28;
		--plan-pflaster: #2c3138;
		--plan-wasser: #20344c;
		--plan-foerdert: #5aa7e6;
		--plan-heiss: #f0714f;
		--plan-scheibe: #cfe2ff;
		--plan-schirm: #6fa8ff;
		--plan-schall: #a999ff;
		--plan-schirm-kraft: 1;
		--plan-drinnen: transparent;
		--plan-sonne: rgb(255 234 188 / 0.24);
		--plan-fern: 0.6;
		--plan-wurf: rgb(0 0 0 / 0.45);
		--bewegung: paused;
	}

	/* Ein Hauch Schatten auf dem Boden, dann stehen die Mauern wie im Modell. In Metern. */
	.an-der-wand .mauern {
		filter: drop-shadow(0 0.02px 0.1px rgb(0 0 0 / 0.7));
	}

	/* Das Dach ist zu: Brennt darunter Licht, sagt es das Schild. */
	.dach-quer,
	.dach-laengs {
		--zimmer-rand: var(--plan-dach);
		--zimmer-text: var(--plan-auf-dach);
		--zimmer-zweit: var(--plan-auf-dach);
		--zimmer-moebel: var(--plan-moebel);
		--zimmer-strich: var(--plan-strich);
		--zimmer-offen: var(--plan-auf-dach);
	}

	/* Rot nur bei Tag, im Dunkeln soll das Licht auffallen. Dachfenster und Schornstein zeigen, was unter ihnen liegt, und wären
	   sonst mit rot. */
	@media (prefers-color-scheme: light) {
		.rot {
			--zimmer-rand: var(--plan-ziegel);
			--plan-first: var(--plan-ziegel-first);
		}

		.rot .dachfenster .hell {
			fill: var(--plan-wasser);
		}

		.rot .schornstein .hell {
			fill: var(--plan-wand);
		}
	}

	.dach-quer .birne,
	.dach-laengs .birne {
		padding-inline: 0.35em;
		border-radius: var(--radius-rund);
		background: var(--licht-3);
		color: var(--auf-licht-3);
	}

	/* Steht der Name neben dem Raum, liegt er auf der Abseite, dem Pflaster oder dem Rasen: überall gut zu lesen, und ein Tipp darauf öffnet den Raum trotzdem. */
	.schild.daneben {
		--zimmer-text: var(--text);
		--zimmer-zweit: color-mix(in srgb, var(--text) 25%, var(--text-zweit));
		--zimmer-offen: color-mix(in srgb, var(--text) 15%, var(--offen));
	}

	.daneben .reihe > * {
		pointer-events: auto;
	}

	@media (prefers-contrast: more) {
		.blatt {
			--plan-wand: #22364f;
			--plan-strich: #56687e;
		}
	}

	@media (prefers-contrast: more) and (prefers-color-scheme: dark) {
		.blatt {
			--plan-wand: #a9bdd6;
			--plan-strich: #8fa1b8;
		}
	}

	/* ---- Antworten auf Finger und Zeiger ---- */
	a:active {
		background: rgb(0 0 0 / 0.08);
	}

	a:focus-visible {
		outline: 3px solid var(--akzent);
		outline-offset: -3px;
	}

	@media (hover: hover) and (pointer: fine) {
		a.raum:hover:not(:active) {
			background: rgb(0 0 0 / 0.04);
		}
	}

	@media (prefers-color-scheme: dark) {
		a:active,
		a.raum:hover:not(:active) {
			background: rgb(255 255 255 / 0.08);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.beleuchtet,
		.sonnig,
		.wurf,
		.maeher {
			transition: none;
		}
	}
</style>
