<script lang="ts">
	/**
	 * Nach dem Abmelden: eine Seite mit einem Knopf, statt gleich wieder zur
	 * Anmeldung (wie Styr). In Home Assistant steht hier, warum jemand nicht
	 * hineinkommt.
	 */
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { pfad } from '#lib/pfad';

	let { data } = $props();
	const titel = $derived(data.ha ? 'Noch kein Zugang' : 'Abgemeldet');
</script>

<svelte:head><title>{titel} – Hus</title></svelte:head>

<Seite>
	<div class="mitte">
		<Symbol name="person" groesse="2.6em" />
		<h1>{titel}</h1>
		{#if data.ha === 'lesen'}
			<p>In Home Assistant darfst du nur zusehen. Hus schaltet, deshalb kommst du hier nicht hinein.</p>
		{:else if data.ha}
			<p>Hus weiß jetzt, dass du hineinmöchtest. Wer es schon benutzt, lässt dich unter Einstellungen › Personen zu.</p>
			<a class="haupt" href={pfad('/jetzt')} data-sveltekit-reload>Erneut versuchen</a>
		{:else}
			<p>Hus ist auf diesem Gerät abgemeldet.</p>
			<a class="haupt" href={pfad('/anmelden')} data-sveltekit-reload>Wieder anmelden</a>
		{/if}
	</div>
</Seite>

<style>
	.mitte {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: var(--raum-2);
		color: var(--text-dritt);
	}

	h1 {
		font-size: var(--titel-2);
		font-weight: 700;
		color: var(--text);
	}

	p {
		font-size: var(--hinweis);
		color: var(--text-zweit);
		max-width: 24rem;
	}

	.haupt {
		margin-top: var(--raum-3);
		display: inline-flex;
		align-items: center;
		min-height: var(--zeile);
		padding: 0 var(--raum-5);
		border-radius: var(--radius-rund);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font-weight: 600;
		text-decoration: none;
	}
</style>
