<script lang="ts">
	import Anmeldeseite from '#lib/components/Anmeldeseite.svelte';
	import type { PageData } from './$types';
	import { pfad } from '#lib/pfad';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head>{#if data.wand}<meta http-equiv="refresh" content="30;url={pfad('/wand')}" />{/if}</svelte:head>

<Anmeldeseite titel={data.titel} text={data.text}>
	{#if data.hilfe}
		<p class="hilfe">{data.hilfe}</p>
	{/if}
	{#if data.wand}<p class="hilfe">Hus versucht es alle halbe Minute von selbst.</p>{/if}
	<a class="haupt" href={pfad(data.wand ? '/wand' : data.nochmal)} data-sveltekit-reload>Erneut versuchen</a>
</Anmeldeseite>

<style>
	.hilfe {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		overflow-wrap: anywhere;
	}
</style>
