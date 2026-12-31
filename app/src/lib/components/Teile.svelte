<script lang="ts">
	/**
	 * Ein Satz aus Teilen (lib/jetzt.ts): Was offen steht oder ein Melder meldet, ist hervorgehoben. Trennt mit Komma, wenn `liste`.
	 * `zugang`: Das Hervorgehobene handelt von Türen und Fenstern und gilt nach einer Pause erst wieder, wenn es geprüft ist.
	 */
	import Zugang from './Zugang.svelte';
	import type { Teil } from '#lib/jetzt';
	import { fest } from '#lib/umbruch';
	let { teile, liste = false, zugang = false }: { teile: Teil[]; liste?: boolean; zugang?: boolean } = $props();
</script>

{#snippet hervor(t: Teil)}<b class:ist-offen={t.art === 'offen'} class:ist-alarm={t.art === 'alarm'} class:leicht={liste}>{fest(t.text)}</b>{/snippet}
{#each teile as t, i (i)}{#if t.art && t.art !== 'alarm' && zugang}<Zugang satz={!liste}>{@render hervor(t)}</Zugang>{:else if t.art}{@render hervor(t)}{:else}{fest(t.text)}{/if}{#if liste && i < teile.length - 1}{', '}{/if}{/each}

<style>
	.leicht {
		font-weight: 400;
	}
</style>
