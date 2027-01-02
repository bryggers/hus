<script lang="ts">
	/**
	 * Die Knöpfe zu einem Tor, einem Schloss oder einer Markise (lib/handgriffe.ts), in einer Zeile. Einer steht rechts. Zwei oder drei
	 * liegen am iPhone gleich breit unter dem Text: Weiß niemand, wie es steht, braucht der den Platz.
	 */
	import { beiseite } from '#lib/fokus';
	import { griff, RUHE_MS } from '#lib/griff';
	import type { Handgriff } from '#lib/handgriffe';
	import { spuerbar } from '#lib/haptik';
	import type { Geraet } from '#lib/haus';
	import type { Live } from '#lib/live.svelte';

	let { g, l, live }: { g: Geraet; l: Handgriff[]; live: Live } = $props();

	/** `was`: alles, wovon abhängt, was der Knopf tut. */
	const knoepfe = $derived(l.map((x) => ({ x, was: x.wert === undefined ? x.was : `${x.was} ${x.wert}` })));
	type Knopf = (typeof knoepfe)[number];
	const ruht = (k: Knopf) => k.was !== 'stopp' && live.unterwegs.has(g.id);
	const druecken = (k: Knopf) => void (!ruht(k) && live.tun({ id: g.id, was: k.x.was, ...(k.x.wert === undefined ? {} : { wert: k.x.wert }) }));
</script>

{#snippet knopf(k: Knopf)}
	<!-- „Stopp“ geht immer. Bei allem anderen soll weder der Finger, der noch „Stopp“ meinte, das Tor in Bewegung setzen noch ein Doppeltipp zweimal. -->
	<button
		type="button"
		use:spuerbar
		use:griff={{ was: k.was, ruhe: k.was === 'stopp' ? 0 : RUHE_MS }}
		use:beiseite={k.was}
		class="kapselknopf"
		class:wartet={k.was === 'stopp' && live.haelt.has(g.id)}
		aria-disabled={ruht(k)}
		aria-label="{k.x.text}: {g.lang}"
		onclick={() => druecken(k)}>{k.x.text}</button
	>
{/snippet}

{#if g.vermutet || l.length > 1}
	<!-- Auch, solange dort nur „Stopp“ steht: Sonst spränge die Zeile. -->
	{#if knoepfe.length}<div class="paar">{#each knoepfe as k}{@render knopf(k)}{/each}</div>{/if}
{:else if knoepfe.length}
	{@render knopf(knoepfe[0])}
{/if}

<style>
	/* Unter dem Text, in seiner Flucht. */
	.paar {
		flex: 1 1 100%;
		display: flex;
		flex-wrap: wrap;
		gap: var(--raum-3) var(--raum-2);
		margin-top: 0 !important;
		padding-left: calc(var(--text-nach-zeichen) - var(--raum-4));
	}

	/* Gleich breit. Zu dritt wird der Rand schmaler, und erst wo auch das nicht reicht, bricht die Reihe um. */
	.paar > .kapselknopf {
		flex: 1 1 0;
		min-width: max-content;
		padding-inline: var(--raum-2);
		z-index: 1;
	}

	/* Am iPad und am Mac ist rechts genug Platz. */
	@media (min-width: 768px) and (min-height: 500px) {
		.paar {
			flex: none;
			margin-top: var(--raum-2) !important;
			padding-left: 0;
		}

		.paar > .kapselknopf {
			flex: none;
			min-width: 74px;
			padding-inline: var(--raum-4);
		}
	}

	@container style(--ab-ax1: 1px) {
		.paar {
			flex: 1 1 100%;
			flex-direction: column;
			padding-left: 0;
		}

		.paar > .kapselknopf {
			flex: none;
		}
	}
</style>
