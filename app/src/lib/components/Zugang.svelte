<script lang="ts">
	/**
	 * Eine Aussage über Tor, Schloss, Türen oder Fenster. Lag die App im Hintergrund, ist sie womöglich überholt
	 * (lib/live.svelte.ts › geprueft). Bis das ganze Haus wieder da ist, steht dann „wird geprüft …“ an ihrer Stelle.
	 *
	 * Das Alte hält dabei unsichtbar seinen Platz, damit nichts verrutscht, wenn die Antwort kommt, meist einen
	 * Augenblick später. Vorgelesen wird es nicht. Dauert es länger, sagt Hus, dass es prüft, und danach, was gilt.
	 */
	import type { Snippet } from 'svelte';
	import { live_holen } from '#lib/live.svelte';
	import { wird_geprueft } from '#lib/zugang_ansage.svelte';

	let {
		children,
		kurz = false,
		satz = false
	}: {
		children: Snippet;
		/** Wo dafür kein Platz ist: nur „…“, in der Mitte. */
		kurz?: boolean;
		/** Steht für einen ganzen Satz und beginnt groß. */
		satz?: boolean;
	} = $props();
	const live = live_holen();
	$effect(() => {
		if (!live.geprueft) return wird_geprueft(live);
	});
</script>

{#if live.geprueft}{@render children()}{:else}<span class="zugang"><span class="davor">{@render children()}</span><span class="nun" class:kurz>{kurz ? '…' : `${satz ? 'W' : 'w'}ird geprüft …`}</span></span>{/if}

<style>
	.zugang {
		position: relative;
	}

	.davor {
		visibility: hidden;
	}

	/* Mit schnellem Netz ist die Antwort schon da, bevor man es lesen könnte. Dann soll nichts aufblitzen. */
	.nun {
		position: absolute;
		top: 0;
		left: 0;
		/* Sonst säße der Text um den halben Zeilenabstand tiefer als der, den er vertritt. */
		line-height: normal;
		white-space: nowrap;
		font-weight: 400;
		color: var(--text-zweit);
		animation: erscheinen 0.2s 0.1s both;
	}

	.kurz {
		left: 50%;
		translate: -50%;
	}

	@keyframes erscheinen {
		from {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.nun {
			animation: none;
		}
	}
</style>
