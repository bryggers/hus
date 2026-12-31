<script lang="ts">
	/** Oben rechts auf einer Seite: führt zu dem, was sich an ihr einstellen lässt, und von dort zurück an dieselbe Stelle. */
	import { pfad } from '#lib/pfad';

	let { href, was }: { href: string; /** Was man bearbeitet, für VoiceOver: „Küche bearbeiten“. */ was: string } = $props();
</script>

<!-- Der Text in einem `span`: Steckt im Verweis genau ein Text, liest WebKit den statt des Namens. -->
<a href={pfad(href)} aria-label="{was} bearbeiten"><span aria-hidden="true">Bearbeiten</span></a>

<style>
	a {
		display: inline-flex;
		align-items: center;
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-2);
		text-decoration: none;
	}

	a:active {
		opacity: 0.6;
	}
</style>
