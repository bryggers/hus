<script lang="ts">
	/** Das Bild einer Kamera auf der Seite ihres Raums. Ein Tipp zeigt sie groß und live. */
	import Kamerabild from './Kamerabild.svelte';
	import type { Geraet } from '#lib/haus';
	import { pfad } from '#lib/pfad';

	let { g }: { g: Geraet } = $props();
	let stand = $state('');
</script>

<a class="kamera" data-bild="kamera:{g.id}" href={pfad(`/kameras/${g.id}`)} aria-label="{g.lang}, groß und live">
	<Kamerabild id={g.id} bind:stand />
	<span class="marke">{g.name}</span>
	<span class="marke rechts">{stand}</span>
</a>

<style>
	/* Nicht `.karte`: Die gibt es in app.css, mit Rand innen. */
	.kamera {
		position: relative;
		display: block;
		aspect-ratio: 16 / 9;
		border-radius: var(--radius);
		overflow: hidden;
		-webkit-tap-highlight-color: transparent;
	}

	/* Am iPad und am Mac so hoch wie der Plan darüber. */
	@media (min-width: 600px) {
		.kamera {
			max-width: calc(340px * 16 / 9);
		}
	}

	.kamera:active {
		opacity: 0.85;
	}

	.kamera:not(:last-child) {
		margin-bottom: var(--raum-3);
	}

	.marke {
		position: absolute;
		left: 12px;
		bottom: 12px;
		max-width: 60%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		padding: 3px 10px;
		border-radius: var(--radius-rund);
		background: rgb(0 0 0 / 0.6);
		color: #fff;
		font-size: var(--fussnote);
		font-weight: 600;
	}

	.rechts {
		left: auto;
		right: 12px;
		font-weight: 400;
		font-variant-numeric: tabular-nums;
	}
</style>
