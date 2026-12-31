<script lang="ts">
	import { BEHAENGE } from '#lib/behang';
	import { antrieb_wahl, type Eintrag } from '#lib/einstellungen';

	let { g }: { g: Eintrag } = $props();
</script>

{#each antrieb_wahl(g) as [ist, wort] (ist)}
	{#if ist === 'rollladen'}
		<optgroup label="Sonnenschutz">
			<option value={ist}>Automatisch ({wort})</option>
			{#each Object.entries(BEHAENGE) as [art, namen] (art)}
				<option value="behang:{art}">{namen.eins}</option>
			{/each}
		</optgroup>
	{:else}
		<option value={ist}>{wort}</option>
	{/if}
{/each}
