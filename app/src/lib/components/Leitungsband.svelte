<script lang="ts">
	/** Sagt, wenn das, was da steht, nicht mehr stimmen muss. */
	import { page } from '$app/state';
	import { ansagen } from '#lib/ansage';
	import { band } from '#lib/leitungssatz';
	import type { Live } from '#lib/live.svelte';
	import { pfad } from '#lib/pfad';

	let { live, neu = false }: { live: Live; /** Frisch angelegt: Was zu tun ist, steht schon darüber (components/ErsteSchritte.svelte). */ neu?: boolean } = $props();
	const leitung = $derived(live.haus.leitung);
	const erwachsen = $derived(page.data.benutzer?.rolle === 'alles');

	const sagt = $derived(live.steht ? band(live.haus, erwachsen) : { text: 'Keine Verbindung zu Hus. Was hier steht, kann alt sein.', technik: undefined });
	const warnung = $derived(sagt?.text ?? '');
	/* Zu hören ist, was sich ändert, während man hier ist. Was beim Öffnen schon dasteht, liest VoiceOver der Reihe nach. */
	let davor: string | null = null;
	$effect(() => {
		const neu = warnung || (leitung === 'ja' ? 'Die Verbindung steht wieder.' : '');
		if (davor !== null && davor !== warnung && neu) ansagen(neu);
		davor = warnung;
	});
</script>

{#if warnung}
	<p class="band warnung"><span>{warnung} {#if sagt?.technik}<a href={pfad('/einstellungen/technik')}>{sagt.technik}</a>{/if}</span></p>
{:else if leitung === 'aus' && !neu}
	<p class="band">
		<span>Hus kennt dein Haus noch nicht. {#if erwachsen}<a href={pfad('/einstellungen/technik?verbinden')}>Mit Home Assistant verbinden</a>{:else}Das richtet jemand Erwachsenes unter Einstellungen ein.{/if}</span>
	</p>
{/if}
