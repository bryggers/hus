<script lang="ts">
	/**
	 * Hus für einen Bildschirm an der Wand (docs/oberflaeche.md › An der Wand). Niemand fasst ihn an, und gelesen wird er
	 * im Vorbeigehen: keine Knöpfe, nichts zum Blättern, alles immer an derselben Stelle.
	 *
	 * Fast alles hat eine von zwei Schriftgrößen: Die große liest man vom Tisch, die kleine aus der Nähe. Gezeichnet ist
	 * er für 1920 × 1080, jedes Maß in Teilen der Breite, damit er auf jedem anderen Schirm genauso aussieht.
	 */
	import Blatt from './Blatt.svelte';
	import Symbol from './Symbol.svelte';
	import { blaetter } from '#lib/grundriss';
	import type { Haus } from '#lib/haus';
	import { pfad } from '#lib/pfad';
	import { kw } from '#lib/strom';
	import type { Symbolname } from '#lib/symbole';
	import { seit_kurz } from '#lib/unterwegs';
	import { autarkie, getrennt, KURVE, KURVE_S, leiste, neben_personen, strombild, stunden, tafelpreis, tonnen, verkleinert, WETTER, zaehlt, zeilen, type Preis, type Wanddaten } from '#lib/wand';
	import { stunde_jetzt, tag_ausgeschrieben, tag_schluessel, uhrzeit } from '#lib/zeit';

	let { haus, daten, jetzt, weg = null }: { haus: Haus; daten: Wanddaten; jetzt: Date; /** Keine Verbindung, und seit wann, wenn das jemand weiß. */ weg?: { seit: Date | null } | null } = $props();
	const eigene = $props.id();

	const heute = $derived(tag_schluessel(jetzt));

	/* ---------- Wetter ---------- */
	const grad = (w: number | null | undefined) => (w == null ? null : `${Math.round(w) || 0}°`.replace('-', '−'));
	const wetter = $derived(daten.wetter ? WETTER[daten.wetter.zustand ?? ''] : undefined);
	/** Draußen der eigene Fühler, ohne ihn der Wetterdienst. */
	const draussen = $derived(grad(daten.grad.draussen ?? daten.wetter?.temperatur));
	const drinnen = $derived(grad(daten.grad.drinnen));
	const feuchte = $derived(!weg && drinnen && daten.feuchte != null && daten.feuchte >= 0 && daten.feuchte <= 100 ? Math.round(daten.feuchte) : null);
	const himmel = $derived.by(() => {
		const tag = daten.wetter?.tage.find((t) => t.tag === heute);
		return [wetter?.[1], tag && `${grad(tag.von)!.slice(0, -1)} bis ${grad(tag.bis)}`].filter(Boolean).join(', ');
	});

	/* ---------- Was zu tun ist ---------- */
	const muell = $derived(tonnen(daten.abfuhren, heute, stunde_jetzt(jetzt)));
	const sagt = $derived(weg ? getrennt(weg.seit) : zeilen(haus, muell, jetzt));
	const unten = $derived(leiste(haus, muell, jetzt, !!weg, daten.preis));

	/* ---------- Wer unterwegs ist ---------- */
	/** Der rote Balken bei einem Melder und beim Klingeln braucht die ganze Breite, und ohne Verbindung weiß es niemand. */
	const fort = $derived(weg || sagt.gross.some((z) => z.art === 'klingel' || z.art === 'alarm') ? [] : (daten.unterwegs ?? []));
	const neben = $derived(neben_personen(fort.length, sagt));
	/** Kam ein Bild nicht an, steht solange der Buchstabe da. Nach einer Minute versucht es die Wand noch einmal, denn hier lädt niemand neu. */
	let ohne_bild = $state.raw<string[]>([]);
	function bild_fehlt(id: string) {
		ohne_bild = [...ohne_bild, id];
		setTimeout(() => (ohne_bild = ohne_bild.filter((x) => x !== id)), 60_000);
	}

	/* ---------- Strom ---------- */
	const netz = $derived(weg ? null : (haus.leistung?.netz ?? null));
	const sonne = $derived(weg ? null : (haus.leistung?.sonne ?? null));
	const solartext = $derived.by(() => {
		if (sonne === null || !Number.isFinite(sonne) || sonne <= 0) return null;
		return sonne < 1 ? '<1\u00a0W' : kw(sonne);
	});
	const anteil = $derived(autarkie(netz, sonne, haus.leistung?.speicher));
	const beschreibung = $derived(anteil === null ? '' : `Autarkie ${anteil > 0 && anteil < 0.01 ? 'unter 1' : Math.round(anteil * 100)} %`);
	const bild = $derived(daten.kurve && strombild(daten.kurve));
	/** Rechts ist jetzt. Kommen keine Werte mehr, wandert die Kurve nach links, und der Rest bleibt leer. */
	const links = $derived(Math.max(bild?.bis ?? 0, Math.floor(jetzt.getTime() / 60_000) * 60) - KURVE_S);
	const zeiten = $derived(stunden(links));

	/* ---------- Das Haus ---------- */
	/** Übereinander wie im Haus: oben, was oben ist. Was draußen ist, hängt nicht an der Wand. */
	const hoehe = $derived(new Map(haus.etagen.map((e) => [e.id, e.rang])));
	const etagen = $derived(blaetter(haus).filter((b) => b.id !== 'draussen').sort((a, b) => (hoehe.get(b.id) ?? 0) - (hoehe.get(a.id) ?? 0)));
	/** Alle gleich breit, und zusammen nicht höher als der Schirm. */
	const breit = $derived(etagen.length ? Math.min(462, ((984 - 20 * (etagen.length - 1)) / etagen.length / etagen[0].rahmen[3]) * etagen[0].rahmen[2]) : 0);
</script>

{#snippet temperatur(symbol: Symbolname, wert: string, groesse: string)}
	<span class={symbol}><Symbol name={symbol} gefuellt={symbol !== 'jetzt'} {groesse} /><b>{wert}</b></span>
{/snippet}

{#snippet preis(p: Preis, symbol?: Symbolname)}
	<em aria-label="Kraftstoff {p.wert.toFixed(3).replace('.', ',')} Euro je Liter{p.guenstig ? ', günstig' : ''}">{#if symbol}<Symbol name={symbol} groesse="0.92em" />{/if}{tafelpreis(p.wert)}<sup>€</sup></em>
{/snippet}

<main class="wand" class:getrennt={!!weg}>
	<div class="text">
		<div class="reihe">
			<time class="uhr">{uhrzeit(jetzt)}</time>
			<div class="grade" class:knapp={(draussen?.length ?? 0) > 3}>
				{#if draussen}{@render temperatur(wetter?.[0] ?? 'thermometer', draussen, '0.68em')}{/if}
				{#if drinnen}{@render temperatur('jetzt', drinnen, '0.6em')}{/if}
			</div>
		</div>
		<div class="reihe klein datum">
			<span>{tag_ausgeschrieben(heute)}</span>
			<div class:klima={feuchte !== null}>
				<span class="himmel" style:--anteil={verkleinert(himmel, 'wetter')}>{himmel}</span>
				{#if feuchte !== null}
					<span class="feuchte" aria-label="Luftfeuchtigkeit drinnen {feuchte} Prozent"><Symbol name="pumpe" groesse="0.94em" />{feuchte} %</span>
				{/if}
			</div>
		</div>

		<div class="tun">
			{#each sagt.gross as z (z.art === 'alarm' ? z.text : ['raus', 'wartet', 'klingel'].includes(z.art) ? z.art : '')}
				<p class={z.art} class:zu={z.symbol === 'erledigt'} style:--anteil={verkleinert(z.text + (z.rechts ?? ''), 'gross', neben.platz)}><Symbol name={z.symbol} gefuellt={z.art === 'alarm' || ['erledigt', 'zu-tun', 'klingel'].includes(z.symbol)} groesse="0.86em" />{z.text}{#if z.danach}<span class="danach"><Symbol name={z.danach} gefuellt groesse="0.86em" /></span>{/if}{#if z.rechts}<span class="rechts">{z.rechts}</span>{/if}</p>
			{/each}
			{#each sagt.klein as z (z)}<p class="klein" style:--anteil={verkleinert(z, 'klein', neben.platz)}>{z}</p>{/each}
			{#if fort.length}
				<ul class="fort" class:eng={neben.klein}>
					{#each fort as p (p.nr)}
						{@const id = `${p.nr}?v=${p.bild}`}
						{@const wo = p.wo ?? 'Unterwegs'}
						{@const seit = seit_kurz(p.seit, jetzt)}
						<li>
							<span class="bild">{#if p.bild && !ohne_bild.includes(id)}<img src={pfad(`/wand/bild/${id}`)} alt="" style:--breit={p.ausschnitt ? 100 / p.ausschnitt.breit : 1} style:--x={p.ausschnitt?.x ?? 0} style:--y={p.ausschnitt?.y ?? 0} style:--hell={p.hell ?? 1} onerror={() => bild_fehlt(id)} />{:else}{p.anfang}{/if}</span>
							<b style:--anteil={verkleinert(wo, 'ort')}>{wo}</b>
							<span class="seit" style:--anteil={verkleinert(seit, 'seit')}>{seit}</span>
						</li>
					{/each}
				</ul>
			{/if}
		</div>

		{#if haus.leistung || bild}
			<div class="strom">
				<div class="stromlinie" class:erzeugt={(anteil ?? 0) > 0} style:--anteil={anteil ?? 0} role="img" aria-label={beschreibung} aria-hidden={!beschreibung}></div>
				<div class="watt">
					<p class="klein sonne">{#if solartext}<Symbol name="sonne" gefuellt groesse="0.92em" />{solartext} Sonne{/if}</p>
					<b class={netz !== null && netz < 0 ? 'hinaus' : 'herein'}>{netz === null ? '– W' : kw(Math.abs(netz))}</b>
					<span class="klein">{netz === null ? 'unbekannt' : netz < 0 ? 'ins Netz' : 'aus dem Netz'}</span>
				</div>
				{#if bild}
					<svg class="kurve" viewBox="0 0 {KURVE.breit} {KURVE.hoch}" aria-hidden="true">
						<defs>
							<linearGradient id="{eigene}-linie" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2={KURVE.darin}><stop offset={bild.null_y / KURVE.darin} stop-color="var(--einspeisung)" /><stop offset={bild.null_y / KURVE.darin} stop-color="var(--netz)" /></linearGradient>
							<linearGradient id="{eigene}-flaeche" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2={KURVE.darin}><stop offset={bild.null_y / KURVE.darin} stop-color="var(--einspeisung-flaeche)" /><stop offset={bild.null_y / KURVE.darin} stop-color="var(--netz)" stop-opacity="0.45" /></linearGradient>
							<clipPath id="{eigene}-rahmen"><rect y="-4" width={KURVE.breit} height={KURVE.darin + 8} /></clipPath>
						</defs>
						{#each zeiten as s (s.t)}<path class="stunde" d="M{s.x} {bild.null_y}V{KURVE.darin}" /><text x={s.x} y={KURVE.hoch - 7} text-anchor="middle">{s.h} Uhr</text>{/each}
						<g clip-path="url(#{eigene}-rahmen)">
							<g transform="translate({(((bild.start - links) / KURVE_S) * KURVE.breit).toFixed(1)} 0)">
								<path class="berg" d={bild.sonne} />
								<path d={bild.flaeche} fill="url(#{eigene}-flaeche)" />
								<path d={bild.linie} fill="none" stroke="url(#{eigene}-linie)" stroke-width="2.5" stroke-linejoin="round" />
							</g>
						</g>
						<path class="null" d="M0 {bild.null_y}H{KURVE.breit}" />
					</svg>
				{/if}
			</div>
		{/if}

		{#if unten.length}
			<ul class="leiste">
				{#each unten as f (f.id)}
					<li class:blass={f.blass} class:mit-preis={f.preis} class:guenstig={f.preis?.guenstig} class:auffuellen={f.auffuellen} style:grid-column={f.platz} style:--farbe={f.farbe} style:--anteil={f.anteil}><span>{#if f.symbol && !f.preis}<Symbol name={f.symbol} groesse="0.92em" />{/if}{f.name}</span>{#if f.preis}{@render preis(f.preis, f.symbol)}{/if}<b>{f.wert}</b></li>
				{/each}
			</ul>
		{/if}
	</div>

	{#if etagen.length}
		<div class="etagen" class:eine={etagen.length === 1} style:--breit={Math.round(breit)}>
			{#each etagen as b (b.id)}
				<div class="etage"><Blatt blatt={b} {haus} nur_bild ohne_ziel an_der_wand musik_aktuell={!weg} zaehlt={(g) => zaehlt(g, jetzt)} /></div>
			{/each}
		</div>
	{/if}
</main>

<style>
	/* Ein kleiner Rechner an der Wand hat selten eine Schrift, die man von weitem gern liest. */
	@font-face {
		font-family: 'Inter Wand';
		src: url('../schrift/inter.woff2') format('woff2');
		font-weight: 100 900;
		font-display: block;
	}

	/* ---------- Der Schirm: 1920 × 1080, ein --u ist ein Teil davon ---------- */
	.wand {
		--breite: min(100vw, 100vh * 16 / 9);
		--u: calc(var(--breite) / 1920);
		--gross: calc(124 * var(--u));
		--klein: calc(52 * var(--u));
		/* Die Farben der dunklen App (app.css), auch wenn der Rechner dahinter hell eingestellt ist. Der Grundriss nimmt sie mit. */
		--text: #f2f2f7;
		/* Beim Strom sagt die Farbe, was er kostet: Rot kommt aus dem Netz, Grün geht hinaus, Gelb ist die Sonne. Alle sind
		   gedämpft, auf halbem Weg zu den Strichen der Tonnen (`SORTEN` in lib/wand.ts): Ganz kräftig wirkten sie daneben grell.
		   Nur „günstig“ ist dasselbe Grün wie dort, denn es steht in ihrer Reihe. Auf Schwarz bleibt jede über 5,5 : 1
		   (tests/wand.test.ts). */
		--netz: #dd5f67;
		--einspeisung: #6fad6f;
		/* Liegt über dem Berg der Sonne und deckt ihn zu, sonst würde aus Grün und Gelb ein Gelbgrün. */
		--einspeisung-flaeche: color-mix(in srgb, var(--einspeisung) 72%, #000);
		--sonne: #e2c943;
		--offen: #ec9546;
		--zu: #6fad6f;
		--guenstig: #6b9c74;
		--mond: #dac98a; /* blasser als die Sonne */
		--draussen: #6192db;
		--drinnen: #ad7ac7;
		/* Von unten gesehen wird das Schwarz mancher Monitore blau. Das Grau der App ginge darin unter. */
		--text-zweit: #bdbec7;
		--strich-hoehe: calc(4 * var(--u));
		--strich-grau: #4a4b53;
		position: fixed;
		inset: 0;
		z-index: 10;
		box-sizing: border-box;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: calc(56 * var(--u));
		max-width: none;
		width: var(--breite);
		height: calc(var(--breite) * 9 / 16);
		margin: auto;
		padding: calc(48 * var(--u)) calc(52 * var(--u));
		overflow: hidden;
		background: #000;
		box-shadow: 0 0 0 100vmax #000; /* auch neben dem Bild, wenn der Schirm nicht 16:9 ist */
		color: var(--text);
		font-family: 'Inter Wand', var(--schrift);
		font-size: var(--gross);
		font-feature-settings: 'cv11', 'ss03';
		font-variant-numeric: tabular-nums;
		line-height: 1;
		letter-spacing: -0.035em;
	}

	p,
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.klein {
		font-size: var(--klein);
		font-weight: 400;
		letter-spacing: -0.015em;
		color: var(--text-zweit);
	}

	.text {
		display: grid;
		grid-template-rows: auto auto minmax(0, 1fr) auto auto;
		min-width: 0;
	}

	.reihe {
		display: flex;
		justify-content: space-between;
		align-items: center;
		white-space: nowrap;
	}

	.uhr {
		margin-left: calc(-10 * var(--u));
		font-size: calc(224 * var(--u));
		font-weight: 600;
		letter-spacing: -0.045em;
		line-height: 0.76;
	}

	/* Die Symbole sagen nur, welche Temperatur es ist. Lesen soll man die Zahl. */
	.grade {
		display: flex;
		gap: calc(56 * var(--u));
	}

	/* „−12°“ */
	.grade.knapp {
		gap: calc(34 * var(--u));
	}

	.grade span {
		display: flex;
		align-items: center;
		gap: 0.13em;
	}

	.grade b {
		font-weight: 600;
	}

	.grade :global(svg) {
		color: var(--draussen);
	}

	.grade .sonne :global(svg) {
		color: var(--sonne);
	}

	.grade .jetzt {
		color: var(--text-zweit);
	}

	.grade .jetzt :global(svg),
	.feuchte :global(svg) {
		color: var(--drinnen);
	}

	.datum {
		position: relative;
		margin-top: calc(26 * var(--u));
	}

	/* Beide Werte sitzen dicht unter den Temperaturen. Die Uhr und das Datum bleiben an ihrem Platz. */
	.klima {
		position: absolute;
		right: 0;
		top: calc(-46 * var(--u));
		display: grid;
		grid-template-columns: calc(450 * var(--u)) calc(252 * var(--u));
		place-items: center;
	}

	.klima .himmel {
		font-size: calc(var(--klein) * var(--anteil));
	}

	.feuchte {
		display: flex;
		align-items: center;
		gap: 0.18em;
		font-size: calc(54 * var(--u));
		font-weight: 570;
		letter-spacing: -0.032em;
	}

	/* ---------- Was zu tun ist: Die erste Zeile steht immer an derselben Stelle ---------- */
	.tun {
		--zeile: calc(92 * var(--u)); /* drei Viertel der großen Schrift */
		position: relative;
		display: grid;
		align-content: start;
		gap: calc(5 * var(--u));
		padding-top: calc(38 * var(--u));
		font-weight: 650;
		white-space: nowrap;
	}

	.tun p {
		display: flex;
		align-items: center;
		gap: 0.22em;
		min-height: var(--zeile);
		font-size: calc(var(--zeile) * var(--anteil));
	}

	.tun .offen {
		color: var(--offen);
	}

	.tun .ruhig {
		color: var(--text-zweit);
		font-weight: 600;
	}

	/* Nur wenn wirklich alles zu ist, nicht bei „Keine Verbindung“. */
	.tun .zu :global(svg) {
		color: var(--zu);
	}

	.tun .danach {
		display: contents;
	}

	/* Steht nach `.zu`, sonst wäre er grün wie der Haken. */
	.tun .danach :global(svg) {
		color: var(--mond);
	}

	/* Nur ein Melder und die Klingel bekommen hier eine Fläche: Man soll es auch sehen, ohne hinzusehen. Symbol und Schrift bleiben auf ihrer Linie. */
	.tun .alarm,
	.tun .klingel {
		margin: calc(-14 * var(--u)) calc(-28 * var(--u)) calc(6 * var(--u));
		padding: calc(22 * var(--u)) calc(28 * var(--u));
		border-radius: calc(24 * var(--u));
		background: #dc2626; /* Weiß darauf 4.8:1 */
		color: #fff;
	}

	/* Zwei davon übereinander, mit einer Fuge. */
	.tun .alarm + :is(.alarm, .klingel) {
		margin-top: calc(6 * var(--u));
	}

	.rechts {
		margin-left: auto;
		font-size: var(--klein);
		font-weight: 500;
	}

	.tun .klein {
		min-height: var(--klein);
		font-size: calc(var(--klein) * var(--anteil));
		font-weight: 400;
		font-variant-numeric: normal; /* sonst steht der Bindestrich so breit wie eine Ziffer */
	}

	/* ---------- Wer unterwegs ist: rechts neben den Meldungen, Bild, Ort und seit wann ---------- */
	.fort {
		--person: calc(250 * var(--u));
		--rund: calc(148 * var(--u));
		--ort: calc(48 * var(--u));
		--seit: calc(40 * var(--u));
		position: absolute;
		right: 0;
		bottom: calc(18 * var(--u));
		display: flex;
		gap: calc(36 * var(--u));
	}

	.fort.eng {
		--person: calc(170 * var(--u));
		--rund: calc(116 * var(--u));
		--ort: calc(34 * var(--u));
		--seit: calc(30 * var(--u));
		gap: calc(20 * var(--u));
	}

	.fort li {
		display: grid;
		justify-items: center;
		width: var(--person);
		font-size: var(--seit);
		font-weight: 400;
		line-height: 1.15;
		letter-spacing: -0.02em;
		font-variant-numeric: normal;
		color: var(--text-zweit);
	}

	.fort .bild {
		position: relative;
		display: grid;
		place-items: center;
		width: var(--rund);
		height: var(--rund);
		margin-bottom: calc(8 * var(--u));
		overflow: hidden;
		border-radius: 50%;
		background: #3a3b42;
		color: var(--text);
		font-size: calc(var(--rund) * 0.45);
		font-weight: 550;
		line-height: 1;
	}

	/* Etwas gedämpft wie alle Farben hier. */
	.fort img {
		position: absolute;
		left: calc(var(--x) * var(--breit) * -1%);
		top: calc(var(--y) * var(--breit) * -1%);
		width: calc(var(--breit) * 100%);
		height: calc(var(--breit) * 100%);
		max-width: none;
		object-fit: cover;
		filter: brightness(calc(var(--hell) * 0.92)) saturate(0.85);
	}

	.fort b {
		font-size: calc(var(--ort) * var(--anteil));
		font-weight: 600;
		line-height: calc(var(--ort) * 1.15);
		color: var(--text);
	}

	.fort .seit {
		min-height: 1.15em;
		font-size: calc(var(--seit) * var(--anteil));
	}

	/* ---------- Strom ---------- */
	.strom {
		position: relative;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: end;
		gap: calc(48 * var(--u));
		padding-top: calc(var(--strich-hoehe) + 24 * var(--u));
	}

	.stromlinie {
		position: absolute;
		inset: 0 0 auto;
		height: var(--strich-hoehe);
		background: var(--strich-grau);
	}

	.stromlinie.erzeugt {
		background-image: linear-gradient(90deg, var(--sonne) calc(var(--anteil) * 100%), var(--strich-grau) 0);
	}

	/* Drei Zeilen, so hoch wie die Kurve: oben die Sonne, darunter der Zähler. Ohne Sonne bleibt die erste leer, und nichts verrutscht. */
	.watt {
		display: grid;
		grid-template-rows: minmax(var(--klein), 1fr) auto auto;
		align-self: stretch;
		white-space: nowrap;
	}

	/* In der Farbe des Bergs in der Kurve, damit klar ist, was er zeigt. */
	.watt .sonne {
		display: flex;
		align-items: center;
		align-self: start;
		gap: 0.24em;
		height: 1em;
		color: var(--sonne);
	}

	.watt b {
		min-width: 3.1em;
		font-weight: 650;
		line-height: 0.95;
	}

	.watt span {
		margin-top: calc(8 * var(--u));
	}

	.herein {
		color: var(--netz);
	}

	.hinaus {
		color: var(--einspeisung);
	}

	.kurve {
		display: block;
		width: 100%;
		overflow: visible;
	}

	.berg {
		fill: var(--sonne);
	}

	.null {
		fill: none;
		stroke: #5a5b62;
		stroke-width: 2;
	}

	.stunde {
		stroke: #43444c;
		stroke-width: 2;
	}

	.kurve text {
		fill: var(--text-zweit);
		font-size: 52px;
		font-weight: 400;
		letter-spacing: -0.015em;
	}

	/* ---------- Die Leiste: vier gleich breite Plätze, links die nächsten Tonnen, dann die Maschinen, rechts das Auto ---------- */
	.leiste {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		column-gap: calc(28 * var(--u));
		margin-top: calc(48 * var(--u));
	}

	/* Nur eine Linie, wie die Nulllinie der Stromkurve. Eine Fläche passte nicht zum Rest. Bei einer Tonne hat sie deren Farbe, sonst zeigt sie, wie weit etwas ist. */
	.leiste li {
		display: grid;
		grid-row: 1;
		row-gap: calc(12 * var(--u));
		white-space: nowrap;
	}

	/* Der Preis kommt nicht vom Auto. Schweigt nur das, gilt er weiter. */
	.leiste .blass::before,
	.leiste .blass > :not(em),
	.getrennt .leiste em {
		opacity: 0.45;
	}

	.leiste li::before {
		content: '';
		height: var(--strich-hoehe);
		background: var(--farbe, linear-gradient(90deg, var(--text) calc(var(--anteil) * 100%), var(--rest, var(--strich-grau)) 0));
		margin-bottom: calc(10 * var(--u));
	}

	/* Rechts neben dem Namen, was Kraftstoff kostet, so grau und dünn wie die Namen: Es steht nur am Rand. Ist er günstig, wird auch der leere Teil vom Tank grün: Das ließe sich jetzt günstig nachfüllen. Weiß niemand, wie viel drin ist, bleibt er grau. */
	.leiste .mit-preis {
		grid-template-columns: minmax(0, 1fr) auto;
		column-gap: calc(16 * var(--u));
	}

	.leiste .mit-preis::before,
	.leiste .mit-preis b {
		grid-column: 1 / -1;
	}

	.leiste .auffuellen {
		--rest: var(--guenstig);
	}

	.leiste em {
		margin-block: -0.1em;
		font-size: calc(40 * var(--u));
		font-style: normal;
		font-weight: 400;
		line-height: 1.2;
		letter-spacing: -0.01em;
		font-variant-numeric: normal;
		color: var(--text-zweit);
	}

	.leiste .guenstig em {
		color: var(--guenstig);
	}

	/* Das Symbol sagt nur, wovon es der Preis ist. */
	.leiste em :global(svg) {
		color: var(--text-zweit);
	}

	.leiste sup {
		margin-left: 0.09em;
		font-size: 0.6em;
		line-height: 0;
		vertical-align: 0.52em;
	}

	.leiste span {
		margin-block: -0.1em;
		overflow: hidden;
		text-overflow: ellipsis;
		font-size: calc(40 * var(--u));
		font-weight: 400;
		line-height: 1.2; /* sonst schnitte es unten das „p“ ab */
		letter-spacing: -0.01em;
		color: var(--text-zweit);
	}

	/* Links bündig mit dem Strich darüber, denn im Raster hat das Symbol dort etwas Luft, und in der Höhe mittig zu den Großbuchstaben. */
	.leiste :is(span, em) :global(svg) {
		margin: 0 0.24em 0 -0.07em;
		vertical-align: -0.09em;
	}

	.leiste b {
		font-size: calc(56 * var(--u));
		font-weight: 550;
		letter-spacing: -0.02em;
		font-variant-numeric: normal;
	}

	/* ---------- Das Haus: oben über unten ---------- */
	.etagen {
		/* Im Plan ist „offen“ nur ein schmaler Strich und bleibt kräftig. */
		--offen: #ff9830;
		display: grid;
		align-content: space-between;
		width: calc(var(--breit) * var(--u));
	}

	.etagen.eine {
		align-content: center;
	}

	/* ---------- Ohne Verbindung gilt nur, was Hus ohne das Haus weiß: Uhr, Datum, Müll ---------- */
	.getrennt :is(.etagen, .strom, .grade, .himmel) {
		opacity: 0.3;
		filter: grayscale(1);
	}

	.getrennt :global(canvas) {
		display: none;
	}
</style>
