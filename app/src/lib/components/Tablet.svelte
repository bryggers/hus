<script lang="ts">
	import { maschinenzeiten, mit_tipp, type Ansicht, type Wandprofil } from '#lib/anzeige';
	import { griff } from '#lib/griff';
	import { live_holen } from '#lib/live.svelte';
	import { blaetter } from '#lib/grundriss';
	import { von_art, type Haus } from '#lib/haus';
	import { kw } from '#lib/strom';
	import { seit_kurz } from '#lib/unterwegs';
	import { getrennt, in_tagen, leiste, tafelpreis, tonnen, WETTER, zaehlt, zeilen, type Wanddaten } from '#lib/wand';
	import { stunde_jetzt, tag_ausgeschrieben, tag_schluessel, uhrzeit } from '#lib/zeit';
	import Blatt from './Blatt.svelte';
	import Lichtplan from './Lichtplan.svelte';
	import Symbol from './Symbol.svelte';
	import Wandbild from './Wandbild.svelte';

	let { haus, profil, ansicht, jetzt, daten, weg }: {
		haus: Haus; profil: Wandprofil; ansicht: Ansicht; jetzt: Date; daten: Wanddaten; weg: { seit: Date | null } | null;
	} = $props();
	const live = live_holen();
	const faehrt = $derived(von_art(haus, 'rollladen').filter((g) => profil.bedienen.includes(g.id) && !g.ohne_stopp && (g.faehrt || live.wartet(g.id))));
	const heute = $derived(tag_schluessel(jetzt));
	const nacht = $derived(ansicht === 'nacht');
	const flur = $derived(ansicht === 'flur');
	const klima = (w: number | null | undefined) => w == null ? '' : (Math.round(w) || 0) + '°';
	const innen = $derived(klima(daten.grad.drinnen));
	const aussen = $derived(klima(daten.grad.draussen ?? daten.wetter?.temperatur));
	const wetter = $derived(WETTER[daten.wetter?.zustand ?? '']);
	const blatt = $derived(blaetter(haus).find((b) => b.id !== 'draussen'));
	const muell = $derived(tonnen(daten.abfuhren, heute, stunde_jetzt(jetzt)));
	const sagt = $derived(weg ? getrennt(weg.seit) : zeilen(haus, nacht ? [] : muell, jetzt));
	const wichtig = $derived(sagt.gross.some((z) => z.art === 'alarm' || z.art === 'klingel'));
	const auto = $derived(leiste(haus, [], jetzt, false, daten.preis).find((p) => p.id === 'auto'));
	const maschinen = $derived(maschinenzeiten(haus, jetzt, ansicht === 'waesche'));
	const netz = $derived(haus.leistung?.netz);
	const sonne = $derived(haus.leistung?.sonne);
	const fort = $derived(wichtig || nacht || weg ? [] : daten.unterwegs);
	let fehlt = $state.raw<string[]>([]);
	function bild_fehlt(id: string) {
		fehlt = [...fehlt, id];
		setTimeout(() => (fehlt = fehlt.filter((x) => x !== id)), 60_000);
	}
</script>

{#snippet kopf()}
	<header>
		<div><time>{uhrzeit(jetzt)}</time>
			{#if !nacht}<div class="detail">{tag_ausgeschrieben(heute)}</div>{/if}
		</div>
		{#if !weg}
			<div class="grade">
				{#if aussen && !nacht}<span aria-label="Draußen {aussen}"><i><Symbol name={wetter?.[0] ?? 'thermometer'} gefuellt groesse=".82em" /></i>{aussen}</span>{/if}
				{#if innen}<span aria-label="Drinnen {innen}"><i class="innen"><Symbol name="jetzt" groesse=".8em" /></i>{innen}</span>{/if}
			</div>
		{/if}
	</header>
{/snippet}

{#snippet meldung()}
	{#if sagt.gross.length && (weg || !nacht || wichtig || sagt.gross.some((z) => z.art === 'offen'))}
		<div class="meldung" class:wichtig role="status">
			{#each sagt.gross.filter((z) => weg || !nacht || ['alarm', 'klingel', 'offen'].includes(z.art)) as z}
				<div class={z.art} class:zu={z.symbol === 'erledigt'}>
					<Symbol name={z.symbol} gefuellt groesse="1em" />
					<span>{z.text}{#if z.rechts} <small>{z.rechts}</small>{/if}</span>
				</div>
			{/each}
			{#if !nacht || weg || wichtig}
				{#each sagt.klein as text}<div class="detail">{text}</div>{/each}
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet fahrzeug()}
	{#if auto && haus.auto}
		<div class="auto" class:blass={auto.blass}>
			<span><Symbol name={auto.symbol ?? 'auto'} groesse="1em" />{auto.name}</span>
			<b>{auto.wert}</b>
			{#if haus.auto.prozent != null && haus.auto.km != null}<span>{haus.auto.prozent} %</span>{/if}
			{#if auto.preis}<span class:gut={auto.preis.guenstig}>{tafelpreis(auto.preis.wert)} €/l</span>{/if}
		</div>
	{/if}
{/snippet}

<main class="tablet" class:nacht class:flur class:weg={!!weg} class:tippen={mit_tipp(ansicht) && !weg} class:garage={ansicht === 'garage'}>
	{#if weg || nacht}
		{@render kopf()}
		{@render meldung()}
		{#if nacht && !weg}
			{#each faehrt as g (g.id)}
				<button class="stopp" use:griff={'stopp'} onclick={() => void live.tun({ id: g.id, was: 'stopp' })}>{g.lang} stoppen</button>
			{/each}
		{/if}
	{:else if mit_tipp(ansicht)}
		{#if wichtig}{@render meldung()}{/if}
		<Lichtplan {haus} {profil} {jetzt} {blatt} />
		{#if !wichtig}{@render meldung()}{/if}
	{:else}
		{@render kopf()}
		{#if flur}
			<div class="flurplan" class:mit_plan={blatt && sagt.gross.length}>
				{@render meldung()}
				{#if blatt}
					<div class="platz">
						<div style:width="min(100cqw, {100 * blatt.rahmen[2] / blatt.rahmen[3]}cqh)">
							<Blatt {blatt} {haus} ohne_ziel an_der_wand zaehlt={(g) => zaehlt(g, jetzt)} />
						</div>
					</div>
				{/if}
			</div>
		{:else}
			{@render meldung()}
			{#if ansicht === 'garage'}
				<div class="fahrzeuge">
					{@render fahrzeug()}
					{#each von_art(haus, 'tor') as g (g.id)}
						<div class="tor"><span>{g.lang}</span><b class:offen={g.stand === 'offen'}>{g.weg || g.vermutet ? 'unbekannt' : g.faehrt ? 'fährt ' + g.faehrt : g.stand ?? 'unbekannt'}</b></div>
					{/each}
					{#if !auto && !von_art(haus, 'tor').length}<div class="detail">Kein Auto oder Tor eingerichtet</div>{/if}
				</div>
			{:else}
				<div class="maschinen" class:viele={maschinen.length > 2}>
					{#each maschinen as m (m.id)}
						<div>
							<span><Symbol name={haus.geraete[m.id].symbol} groesse="1.1em" />{m.name}</span>
							<b>{m.wert}</b>
							{#if m.anteil != null}<div class="linie"><div style:width={m.anteil * 100 + '%'}></div></div>{/if}
						</div>
					{:else}
						<div class="detail">{ansicht === 'waesche' ? 'Keine Maschine ausgewählt oder erreichbar' : 'Keine Maschine in Betrieb gemeldet'}</div>
					{/each}
				</div>
			{/if}
		{/if}
		{#if fort.length}
			<div class="fort">
				{#each fort as p (p.nr)}
					{@const id = p.nr + '?v=' + p.bild}
					<div>
						<span class="bild">
							{#if p.bild && !fehlt.includes(id)}
								<Wandbild weg={'/wand/bild/' + id} ausschnitt={p.ausschnitt} hell={p.hell} onfehler={() => bild_fehlt(id)} />
							{:else}{p.anfang}{/if}
						</span>
						<span>{p.wo ?? 'Unterwegs'}<small>{seit_kurz(p.seit, jetzt)}</small></span>
					</div>
				{/each}
			</div>
		{/if}
		{#if netz != null || sonne != null}
			<div class="strom">
				{#if sonne != null}<span><i class="gelb"><Symbol name="sonne" gefuellt groesse="1em" /></i>{kw(sonne)} Sonne</span>{/if}
				{#if netz != null}<span class:gut={netz < 0}>{kw(Math.abs(netz))} {netz < 0 ? 'ins Netz' : 'aus dem Netz'}</span>{/if}
			</div>
		{/if}
		{#if muell.length || (flur && auto)}
			<footer>
				{#each muell.filter((t) => !(t.tage === 1 && haus.muell_draussen)).slice(0, flur && auto ? 1 : 2) as t}
					<span><i style:color={t.farbe}><Symbol name="muell" groesse="1em" /></i>{t.lang} {t.tage > 1 ? in_tagen(t.tage) : in_tagen(t.tage).toLowerCase()}</span>
				{/each}
				{#if flur}{@render fahrzeug()}{/if}
			</footer>
		{/if}
	{/if}
</main>

<style>
	.tablet {
		--text: #f2f2f7;
		--text-zweit: #bdbec7;
		--gelb: #ffd15a;
		--mass: min(4.5vmin, 3.35vw);
		--rand: 5vmin;
		position: fixed;
		inset: 0;
		z-index: 10;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		gap: 2.8vmin;
		width: 100%;
		height: 100%;
		box-sizing: border-box;
		max-width: none;
		margin: 0;
		padding: max(var(--rand), env(safe-area-inset-top)) max(var(--rand), env(safe-area-inset-right)) max(var(--rand), env(safe-area-inset-bottom)) max(var(--rand), env(safe-area-inset-left));
		overflow: auto;
		background: black;
		color: var(--text);
		font: 490 max(16px, var(--mass))/1.13 'Inter Wand', var(--schrift);
		font-variant-numeric: tabular-nums;
		font-feature-settings: 'cv11', 'ss03';
		letter-spacing: -.032em;
		overflow-wrap: anywhere;
	}

	header, .grade, .meldung > div, footer, .strom, .auto, .tor, .fort, .fort > div, .tablet span, i {
		display: flex;
		align-items: center;
		gap: .4em;
	}
	header, footer, .strom, .tor { justify-content: space-between; }
	footer, .strom, .auto { flex-wrap: wrap; }
	.grade { gap: .85em; font-size: 1.48em; }
	.grade span { gap: .18em; }
	.tablet i { color: #7bacf0; font-style: normal; }
	.tablet .innen { color: #be92d7; }
	.tablet .gelb { color: var(--gelb); }
	time { font-size: 2.85em; line-height: 1; letter-spacing: -.067em; font-weight: 610; }
	.detail, small { color: var(--text-zweit); font-size: .79em; font-weight: 440; letter-spacing: -.015em; }
	.detail { margin-top: .32em; }
	.meldung { font-size: 1.15em; font-weight: 585; }
	.meldung .detail { font-size: .68em; }
	.meldung span { display: inline; }
	.meldung :global(svg) { flex-shrink: 0; }
	.offen, .wartet, .raus { color: #ec9546; }
	.zu :global(svg), .gut { color: #79b47c; }
	.alarm, .klingel { color: #ff736e; }
	.meldung.wichtig { font-size: 1.32em; }
	.flurplan { flex: 1; min-height: 29vmin; display: grid; grid-template-rows: 100%; gap: 3vmin; }
	.mit_plan { grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); }
	.flurplan .meldung { align-self: center; font-size: 1.42em; }
	.flurplan .meldung .detail { font-size: .6em; }
	.platz { container-type: size; display: grid; place-items: center; }
	.maschinen { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12em), 1fr)); gap: 1em; }
	.maschinen b, .garage .auto b { display: block; font-size: 2.04em; font-weight: 580; letter-spacing: -.05em; margin: .14em 0; }
	.maschinen span { color: var(--text-zweit); }
	.maschinen.viele { font-size: .82em; }
	.linie { background: #45464c; height: max(4px, .19em); }
	.linie > div { background: #a9bdd6; height: 100%; }
	.fahrzeuge { display: grid; gap: .7em; }
	.auto { gap: .62em; }
	.blass { color: var(--text-zweit); }
	.fort { justify-content: space-evenly; font-size: .8em; }
	.fort span { display: block; }
	.fort .bild { position: relative; flex: none; display: grid; place-items: center; background: #34343b; width: 2.5em; aspect-ratio: 1; border-radius: 50%; overflow: hidden; }
	.fort small { display: block; }
	.tippen { justify-content: start; }
	.tippen .meldung { font-size: .92em; }
	.tippen .wichtig { font-size: 1.22em; }
	.nacht, .weg { justify-content: center; align-items: center; gap: 7vmin; }
	.nacht header { flex-direction: column; gap: 4vmin; color: #878891; }
	.stopp { font: inherit; background: transparent; color: #a9c8f2; min-height: 48px; }
	.nacht time { font-size: min(30vw, 42vh); }
	.nacht .grade { font-size: 2em; }
	.weg:not(.nacht) time { font-size: 5em; }
	@media (orientation: portrait) {
		.tablet { --mass: 4.65vw; --rand: 5.7vw; }
		.mit_plan { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
		.flurplan:not(.mit_plan) { grid-auto-rows: minmax(0, 1fr); }
		time { font-size: 3.2em; }
		.grade { font-size: 1.4em; }
		.meldung { font-size: 1.23em; }
		.maschinen.viele { grid-template-columns: 1fr 1fr; }
		footer { flex-direction: column; align-items: start; }
	}
</style>
