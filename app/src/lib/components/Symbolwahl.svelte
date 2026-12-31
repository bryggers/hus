<script lang="ts">
	import { zeichen_name } from '#lib/ablauf_form';
	import Symbol from './Symbol.svelte';

	let { zeichen, symbol = $bindable(), titel, automatisch }: { zeichen: string[]; symbol: string; titel: string; automatisch?: string } = $props();
	const gruppe = $props.id();
</script>

<div class="blatt-karte raster" role="radiogroup" aria-label={titel}>
	{#if automatisch}
		<label class="selbst" class:gewaehlt={!symbol}>
			<input type="radio" name={gruppe} value="" bind:group={symbol} />
			<Symbol name={automatisch} groesse="24px" />
			<span>Von selbst</span>
		</label>
	{/if}
	{#each zeichen as z (z)}
		<label class:gewaehlt={symbol === z} title={zeichen_name(z)}>
			<input type="radio" name={gruppe} value={z} bind:group={symbol} />
			<Symbol name={z} gefuellt={symbol === z} groesse="26px" />
			<span class="nur-vorlesen">{zeichen_name(z)}</span>
		</label>
	{/each}
</div>

<style>
	.raster > label.selbst {
		grid-column: 1 / -1;
		display: flex;
		gap: var(--raum-3);
		padding-inline: var(--raum-3);
	}

	.raster {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(48px, 1fr));
		gap: var(--raum-1);
		padding: var(--raum-2);
	}

	.raster > label {
		display: grid;
		place-items: center;
		min-height: 48px;
		border-radius: var(--radius-innen);
		color: var(--text-zweit);
		cursor: pointer;
	}

	.raster > label.gewaehlt {
		background: var(--akzent-leise);
		color: var(--akzent);
	}

	.raster > label:has(input:focus-visible) {
		outline: 3px solid var(--akzent);
		outline-offset: -2px;
	}

	.raster input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}
</style>
