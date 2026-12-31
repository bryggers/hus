<script lang="ts">
	/** Am iPhone die Übersicht. Daneben, am iPad und Mac, steht sie schon links: Dort gehört hierher das eigene Konto. Kinder haben nur das. */
	import EinstellungenListe from '#lib/components/EinstellungenListe.svelte';
	import Konto from '#lib/components/Konto.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Unterseite from '#lib/components/Unterseite.svelte';
	import { zurueck_nach } from '#lib/einstellungen';
	import { live_holen } from '#lib/live.svelte';
	import { verlauf } from '#lib/verlauf.svelte';

	let { data } = $props();
	const live = live_holen();
	const zurueck = $derived(zurueck_nach(verlauf.davor?.startsWith('/einstellungen') ? null : verlauf.davor, live.haus, { href: '/jetzt', text: 'Jetzt' }));
</script>

{#if data.ich.rolle === 'alles'}
	<div class="schmal"><Seite titel="Einstellungen" {zurueck}><EinstellungenListe {data} /></Seite></div>
	<div class="weit"><Unterseite titel="Konto" ohne_namen><Konto {data} /></Unterseite></div>
{:else}
	<Seite titel="Einstellungen" {zurueck}><Konto {data} /></Seite>
{/if}

<svelte:head><title>Einstellungen – Hus</title></svelte:head>

<style>
	.weit {
		display: none;
	}

	@media (min-width: 768px) and (min-height: 500px) {
		.schmal {
			display: none;
		}

		.weit {
			display: block;
		}
	}
</style>
