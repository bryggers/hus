<script lang="ts">
	/**
	 * Rahmen der Einstellungen. Am iPhone eine Seite nach der anderen. Ab 768 px bleibt links
	 * die Übersicht stehen, mit ihrer eigenen Rollstelle, und rechts wechselt der Inhalt, wie in
	 * den Systemeinstellungen. Nur „Grundriss“, „Leuchten“ und „Regner“ bekommen die ganze Breite: Dort wird gearbeitet.
	 */
	import { onDestroy } from 'svelte';
	import { afterNavigate, preloadCode } from '$app/navigation';
	import { page } from '$app/state';
	import EinstellungenListe from '#lib/components/EinstellungenListe.svelte';
	import { suche } from '#lib/einstellungen_suche.svelte';
	import { neu_laden } from '#lib/netz';
	import { ohne_basis } from '#lib/pfad';

	let { data, children } = $props();
	const mit_liste = $derived(data.ich.rolle === 'alles' && !/^\/einstellungen\/(leuchten|grundriss|regner)/.test(ohne_basis(page.url.pathname)));
	onDestroy(() => (suche.begriff = ''));

	/*
	 * Die Daten kommen beim Betreten und gelten für alle Unterseiten. Wer länger bleibt, sähe sonst nicht, dass
	 * jemand herein möchte oder am anderen Gerät etwas umbenannt hat.
	 */
	let geholt = 0;
	$effect(() => {
		void data.geraete;
		geholt = Date.now();
	});
	afterNavigate(({ from }) => {
		if (from && geholt && Date.now() - geholt > 20_000) void neu_laden('app:einstellungen');
		if (mit_liste) for (const p of ['/einstellungen/raeume/[id]', '/einstellungen/personen', '/einstellungen/technik', '/einstellungen/ablaeufe', '/einstellungen/leuchten', '/einstellungen/konto'] as const) void preloadCode(p).catch(() => {});
	});
</script>

<div class="rahmen" class:mit-liste={mit_liste}>
	{#if mit_liste}
		<aside aria-label="Einstellungen">
			<h2 class="titel">Einstellungen</h2>
			<EinstellungenListe {data} daneben />
		</aside>
	{/if}
	<div class="daneben">{@render children()}</div>
</div>

<style>
	aside {
		display: none;
	}

	.daneben {
		min-width: 0;
		/* Der Grund der Titelleiste reicht über die Spalte hinaus, siehe +layout.svelte darüber. */
		overflow-x: clip;
	}

	@media (min-width: 768px) and (min-height: 500px) {
		.mit-liste {
			display: grid;
			grid-template-columns: clamp(280px, 34%, 340px) minmax(0, 1fr);
		}

		aside {
			position: sticky;
			top: 0;
			align-self: start;
			display: block;
			container-type: inline-size;
			height: 100dvh;
			overflow-y: auto;
			overscroll-behavior: contain;
			padding: max(var(--raum-4), env(safe-area-inset-top)) var(--raum-4) var(--raum-5);
			border-right: 0.5px solid var(--linie);
		}

		.titel {
			margin: 0 0 var(--raum-3);
			font-size: min(var(--titel-1), 13.5cqi);
			font-weight: 700;
			line-height: var(--treffflaeche);
		}
	}
</style>
