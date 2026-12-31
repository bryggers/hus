<script lang="ts">
	/** Eine Seite der Einstellungen. Zurück führt dorthin, wo man herkam: zur Übersicht oder in den Raum. Steht die Übersicht daneben, braucht es den Knopf nicht. */
	import type { Snippet } from 'svelte';
	import Seite from './Seite.svelte';
	import { zurueck_nach } from '#lib/einstellungen';
	import { live_holen } from '#lib/live.svelte';
	import { verlauf } from '#lib/verlauf.svelte';

	let { titel, rechts, ohne_namen = false, children }: { titel: string; rechts?: Snippet; /** Die Seite heißt schon anders, das hier ist nur ein Teil von ihr. */ ohne_namen?: boolean; children: Snippet } = $props();
	const live = live_holen();
	const zurueck = $derived(zurueck_nach(verlauf.davor, live.haus));
	/** Aus einem Raum gekommen: Der Rückweg steht auch am iPad da. */
	const von_draussen = $derived(!zurueck.href.startsWith('/einstellungen'));
</script>

<svelte:head>{#if !ohne_namen}<title>{titel} – Hus</title>{/if}</svelte:head>

<div class:daneben={!von_draussen}><Seite {titel} {zurueck} {rechts}>{@render children()}</Seite></div>

<style>
	@media (min-width: 768px) and (min-height: 500px) {
		.daneben :global(.zurueck) {
			visibility: hidden;
		}

		/* Ohne ihn rückt der Titel hoch, auf eine Linie mit „Einstellungen“ links. */
		.daneben :global(h1) {
			margin-top: calc(-1 * var(--treffflaeche) + 2px);
		}
	}
</style>
