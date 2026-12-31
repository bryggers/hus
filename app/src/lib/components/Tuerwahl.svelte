<script lang="ts">
	import { tuer_wert, type EinstellungenDaten, type Eintrag } from '#lib/einstellungen';

	let { g, tueren }: { g: Eintrag; tueren: EinstellungenDaten['tueren'] } = $props();
	const hier = $derived(tueren.filter((t) => g.raum && t.raum === g.raum));
	const andere = $derived(tueren.filter((t) => !g.raum || t.raum !== g.raum));
</script>

{#if tuer_wert(g) === '?'}<option value="?" disabled>wählen …</option>{/if}
{#if g.tuer && !tueren.some((t) => t.id === g.tuer)}<option value={g.tuer} disabled>Kontakt fehlt</option>{/if}
<option value="">{g.einzelnes_tor ? 'kein Kontakt' : 'keine Tür'}</option>
{#if hier.length}
	<optgroup label="Im selben Raum">{#each hier as t (t.id)}<option value={t.id}>{t.kurz}</option>{/each}</optgroup>
{/if}
{#if andere.length}
	<optgroup label={hier.length ? 'Andere' : 'Kontakte'}>{#each andere as t (t.id)}<option value={t.id}>{t.name}</option>{/each}</optgroup>
{/if}
