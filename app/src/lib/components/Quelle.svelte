<script lang="ts">
	type Eintrag = { id: string; name: string };
	let { titel, liste, wert = $bindable(''), optional = false, passend, onwechsel, leer = 'kein Sensor' }: {
		titel: string; liste: Eintrag[]; wert: string; optional?: boolean; passend?: RegExp; onwechsel?: (id: string) => void; leer?: string;
	} = $props();

	const passt = (q: Eintrag) => passend?.test(q.name + ' ' + q.id);
	const zuerst = $derived(liste.filter(passt));
	const andere = $derived(liste.filter((q) => !passt(q)));
	const doppelt = $derived.by(() => {
		const gesehen = new Set<string>(), doppelt = new Set<string>();
		for (const q of liste) {
			if (gesehen.has(q.name)) doppelt.add(q.name);
			gesehen.add(q.name);
		}
		return doppelt;
	});
</script>

{#snippet optionen(l: Eintrag[])}
	{#each l as q (q.id)}
		<option value={q.id}>{q.name}{doppelt.has(q.name) ? ` (${q.id})` : ''}</option>
	{/each}
{/snippet}

<label class="blatt-zeile">
	<span>{titel}</span>
	<select onchange={(e) => onwechsel?.(e.currentTarget.value)} bind:value={wert} disabled={!liste.length && !wert}>
		<option value="" disabled={!optional}>{!liste.length && !wert ? leer : optional ? 'ohne' : 'bitte wählen'}</option>
		{#if wert && !liste.some((q) => q.id === wert)}<option value={wert} disabled>{wert} (fehlt)</option>{/if}
		{#if zuerst.length && andere.length}
			<optgroup label="Passt dem Namen nach">{@render optionen(zuerst)}</optgroup>
			<optgroup label="Weitere aus Home Assistant">{@render optionen(andere)}</optgroup>
		{:else}
			{@render optionen(liste)}
		{/if}
	</select>
</label>

<style>
	/* Auf schmalen Geräten bekommt ein langer Gerätename die ganze Zeile. */
	@container formblatt (max-width: 21em) {
		label.blatt-zeile {
			flex-wrap: wrap;
			row-gap: var(--raum-1);
		}
		label.blatt-zeile select {
			margin-left: auto;
			max-width: 100%;
		}
	}
</style>
