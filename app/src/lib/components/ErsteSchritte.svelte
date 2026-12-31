<script lang="ts">
	/**
	 * Was in einem neuen Haushalt noch zu tun ist, auf „Jetzt“ unter dem Grundriss. Erledigtes verschwindet
	 * von selbst, und wer es nicht will, blendet es für alle aus.
	 */
	import { slide, type SlideParams } from 'svelte/transition';
	import { page } from '$app/state';
	import Gruppenkopf from './Gruppenkopf.svelte';
	import Zeile from './Zeile.svelte';
	import { aktion } from '#lib/aktion';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { neu_laden } from '#lib/netz';
	import { in_worten, type Schritt } from '#lib/schritte';

	let { l, gleiten = { duration: 0 } }: { l: Schritt[]; gleiten?: SlideParams } = $props();
	/** Drei auf einmal, sonst schreckt es ab. Der nächste rückt nach. */
	const ZUGLEICH = 3;
	const vorn = $derived(l.slice(0, ZUGLEICH));
	let laeuft = $state(false);
	async function ausblenden() {
		if (laeuft) return;
		laeuft = true;
		const r = await aktion('/einstellungen/schritte?/aus', {});
		if (!r.ok) hinweis_zeigen({ text: r.fehler }, 5000);
		await neu_laden();
		laeuft = false;
	}
</script>

{#if l.length}
	<section class="gruppe" aria-label="Erste Schritte" transition:slide={gleiten}>
		<Gruppenkopf titel="Erste Schritte" zahl={l.length > ZUGLEICH ? l.length : null} worte={['Schritt', 'Schritte']} />
		<ul class="liste">
			{#each vorn as s (s.art)}
				{@const w = in_worten(s, page.data.passkey_wort)}
				<Zeile symbol={w.symbol} titel={w.titel} neben={w.neben} href={w.href} {gleiten} />
			{/each}
			<!-- Ohne Home Assistant gibt es nichts, was man sich stattdessen ansehen könnte. -->
			{#if l[0].art !== 'verbinden'}<li><button type="button" class="zeile knopf" aria-disabled={laeuft} onclick={() => void ausblenden()}>Nicht mehr zeigen</button></li>{/if}
		</ul>
	</section>
{/if}
