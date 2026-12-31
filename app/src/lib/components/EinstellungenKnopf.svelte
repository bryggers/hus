<script lang="ts">
	/** Profilbild oben rechts: führt am iPhone in die Einstellungen und von dort zurück an dieselbe Stelle. Ab 768 px steht das Profil in der Seitenleiste. */
	import { page } from '$app/state';
	import { pfad } from '#lib/pfad';
	import Plakette from './Plakette.svelte';

	const b = $derived(page.data.benutzer as { anzeigename: string; bild: string | null } | null);
</script>

<a class="knopf" href={pfad('/einstellungen')} aria-label="Angemeldet als {b?.anzeigename ?? ''}. Einstellungen">
	<Plakette anzeigename={b?.anzeigename} bildUrl={b?.bild ?? null} groesse={32} />
</a>

<style>
	.knopf {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: var(--treffflaeche);
		height: var(--treffflaeche);
		border-radius: var(--radius-rund);
		-webkit-tap-highlight-color: transparent;
		transition: transform 0.15s ease;
	}

	.knopf:active {
		transform: scale(0.9);
	}

	/* iPad und Mac: Das Profil steht unten in der Seitenleiste (Layout). */
	@media (min-width: 768px) and (min-height: 500px) {
		.knopf {
			display: none;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.knopf {
			transition: none;
		}
	}
</style>
