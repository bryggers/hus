<script lang="ts">
	/**
	 * Steht Hus unter einer anderen Adresse offen als der aus ORIGIN, lehnt es alles ab, was etwas ändert, schon das erste
	 * Konto. Der Server schreibt seine Adresse in <html data-adresse> (hooks.server.ts). Weicht der Browser ab, sagt dieser
	 * Hinweis, was fehlt und wohin es gehört: in die .env oder, bei der App in Home Assistant, in deren Einstellungen
	 * (`data-ha-app`). Steht auf den Seiten vor der Anmeldung und auf der Fehlerseite. Ohne Abweichung nichts.
	 */
	import { dort_oeffnen } from '#lib/adresse';
	import { adresse_eintragen } from '#lib/ha_app';

	let falsch = $state.raw<{ erwartet: string; hier: string; ha_app?: string } | null>(null);
	$effect(() => {
		const { adresse: erwartet, haApp } = document.documentElement.dataset;
		if (erwartet && !erwartet.startsWith('%') && erwartet !== location.origin) falsch = { erwartet, hier: location.origin, ha_app: haApp };
	});
</script>

{#if falsch}
	<p class="band warnung" role="alert">
		<span>
			{#if falsch.ha_app !== 'leer' && dort_oeffnen(falsch.erwartet, falsch.hier)}
				Hus ist auf {falsch.erwartet} eingestellt, du hast {falsch.hier} geöffnet. Unter dieser Adresse klappt das Anmelden nicht. Öffne stattdessen <a href={falsch.erwartet}>{falsch.erwartet}</a>.
			{:else if falsch.ha_app}
				{adresse_eintragen(falsch.hier, falsch.ha_app === 'leer' ? null : falsch.erwartet)}
			{:else}
				Hus ist auf {falsch.erwartet} eingestellt, du hast {falsch.hier} geöffnet. Unter dieser Adresse klappt das Anmelden nicht. Trag <code>ORIGIN={falsch.hier}</code> in die .env neben der docker-compose.yml ein und starte Hus mit <code>docker compose up -d</code> neu.
			{/if}
		</span>
	</p>
{/if}

<style>
	.band {
		max-width: 26rem;
		margin: var(--raum-3) 0 0;
		text-align: start;
		overflow-wrap: anywhere;
	}

	code {
		font-family: ui-monospace, monospace;
		font-size: 0.9em;
	}
</style>
