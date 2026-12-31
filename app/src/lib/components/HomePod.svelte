<script lang="ts">
	/** Auf „Jetzt“ reicht die Pause. Im Zimmer stehen auch Titelwechsel und Lautstärke. */
	import { griff, RUHE_MS } from '#lib/griff';
	import { spuerbar } from '#lib/haptik';
	import type { Geraet } from '#lib/haus';
	import type { Live } from '#lib/live.svelte';
	import type { Musiktaste } from '#lib/musik';
	import { darf_schalten, type Rolle } from '#lib/rollen';
	import Symbol from './Symbol.svelte';
	import Zeile from './Zeile.svelte';

	let { g, live, rolle, im_raum = false }: { g: Geraet; live: Live; rolle: Rolle; im_raum?: boolean } = $props();

	const m = $derived(g.musik);
	const verbunden = $derived(live.haus.leitung === 'ja' && live.sicher);
	const bedienen = $derived(verbunden && !g.weg && darf_schalten(rolle, 'homepod', live.haus.nur_zeigen));
	const wartet = $derived(!!g.vorab || live.wartet(g.id));
	const mehr = $derived(im_raum || !g.raum);
	const name = $derived(im_raum ? g.name : g.lang);
	const stand = $derived(!verbunden ? 'Stand unbekannt' : g.weg ? 'meldet sich nicht' : m?.aus ? 'Aus' : m?.laedt ? 'lädt …' : m?.pause ? 'Pausiert' : g.an ? (g.text ? '' : 'Musik läuft') : 'Bereit');
	const neben = $derived([stand, verbunden && g.text, verbunden && m?.stumm && 'Stumm'].filter(Boolean).join(' · '));
	const kann = (was: Musiktaste) => bedienen && m?.tasten.includes(was);
	const namen: Record<Musiktaste, string> = { pause: 'Pause', fortsetzen: 'Fortsetzen', voriger: 'Voriger Titel', naechster: 'Nächster Titel', leiser: 'Leiser', lauter: 'Lauter' };

	function druecken(was: Musiktaste) {
		if (!wartet && kann(was)) void live.tun({ id: g.id, was });
	}
</script>

{#snippet taste(was: Musiktaste, symbol: string, gross = false)}
	<button
		type="button"
		use:spuerbar
		use:griff={{ was, ruhe: gross ? RUHE_MS : 0 }}
		class:gross
		aria-label="{namen[was]} · {g.lang}"
		aria-disabled={wartet || !kann(was)}
		onclick={() => druecken(was)}
	>
		<Symbol name={symbol} gefuellt groesse={gross ? '23px' : '20px'} />
	</button>
{/snippet}

<Zeile symbol={g.symbol} ton={verbunden && g.an ? 'akzent' : 'ruhig'} titel={name} {neben} href={!mehr ? `/raeume/${g.raum}#musik` : undefined} winkel="name" gesagt={verbunden && g.an && g.text ? 'Musik läuft' : undefined}>
	{#snippet rechts()}
		{#if kann('pause') || kann('fortsetzen')}
			{#if g.an}{@render taste('pause', 'pause', true)}{:else}{@render taste('fortsetzen', 'abspielen', true)}{/if}
		{/if}
	{/snippet}
</Zeile>
{#if mehr && verbunden && m && (m.lautstaerke !== undefined || kann('voriger') || kann('naechster'))}
	<li class="bedienung">
		{#if m.lautstaerke !== undefined}
			<div class="pegel">
				{#if kann('lauter') || kann('leiser')}{@render taste('leiser', 'leiser')}{:else}<Symbol name="leiser" groesse="20px" />{/if}
				<span aria-live="polite"><span class="nur-vorlesen">Lautstärke </span>{m.lautstaerke} %</span>
				{#if kann('lauter') || kann('leiser')}{@render taste('lauter', 'lauter')}{/if}
			</div>
		{/if}
		{#if kann('voriger') || kann('naechster')}
			<div>
				{#if kann('voriger')}{@render taste('voriger', 'voriger')}{/if}
				{#if kann('naechster')}{@render taste('naechster', 'naechster')}{/if}
			</div>
		{/if}
	</li>
{/if}

<style>
	button {
		flex: none;
		display: grid;
		place-items: center;
		min-width: var(--treffflaeche);
		min-height: var(--treffflaeche);
		padding: 0;
		border: 0;
		color: var(--akzent);
		background: transparent;
		cursor: pointer;
	}

	button[aria-disabled='true'] {
		color: var(--text-dritt);
		cursor: default;
	}

	.gross {
		margin-right: calc(-1 * var(--raum-2));
	}

	.bedienung,
	.bedienung div {
		display: flex;
		align-items: center;
	}

	.bedienung {
		flex-wrap: wrap;
		justify-content: space-between;
		padding: 0 var(--raum-2) var(--raum-1);
	}

	.pegel {
		color: var(--text-zweit);
		font-size: var(--unterzeile);
		font-variant-numeric: tabular-nums;
	}

	.pegel span {
		min-width: 4em;
		text-align: center;
	}

	.pegel > :global(svg) {
		margin-left: var(--raum-3);
	}
</style>
