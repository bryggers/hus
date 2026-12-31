<script lang="ts">
	import Symbol from './Symbol.svelte';
	import { ansagen } from '#lib/ansage';

	let { name, index, anzahl, nach }: { name: string; index: number; anzahl: number; nach: (position: number) => void } = $props();

	function schieben(um: number) {
		const ziel = index + um;
		if (ziel < 0 || ziel >= anzahl) return;
		nach(ziel);
		ansagen(() => `${name}, Platz ${ziel + 1} von ${anzahl}`);
	}
</script>

{#if anzahl > 1}
	<span class="pfeile">
		<button type="button" aria-label="{name} nach oben" aria-disabled={index === 0} onclick={() => schieben(-1)}><Symbol name="hoch" groesse="20px" /></button>
		<button type="button" aria-label="{name} nach unten" aria-disabled={index === anzahl - 1} onclick={() => schieben(1)}><Symbol name="runter" groesse="20px" /></button>
	</span>
{/if}

<style>
	.pfeile {
		flex: none;
		display: flex;
		margin: calc(-1 * var(--raum-2)) calc(-1 * var(--raum-2)) calc(-1 * var(--raum-2)) 0;
	}
	button {
		border: 0;
		background: none;
		padding: 0;
		font: inherit;
		cursor: pointer;
		display: grid;
		place-items: center;
		min-width: var(--treffflaeche);
		min-height: max(var(--zeile), var(--treffflaeche));
		color: var(--akzent);
	}
	button[aria-disabled='true'] {
		color: var(--text-zweit);
		opacity: 0.35;
	}
</style>
