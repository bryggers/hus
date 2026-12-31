<script lang="ts">
	/**
	 * Eine Zeile in einer Liste, in der man eins von mehreren wählt. Ganz oben steht, was Hus von selbst nimmt. Lehnt der
	 * Server es ab, steht wieder da, was gilt. Wer gleich noch einmal wählt, meint das Letzte.
	 */
	import { letzter_wunsch } from '#lib/letzter_wunsch';

	type Eintrag = { id: string; name: string };
	let {
		text,
		wert,
		von_selbst,
		gruppen,
		onwaehlen
	}: { text: string; /** Leer: von selbst. */ wert: string; /** Was Hus dann nimmt, leer: ohne eigenen Namen. `null`: nichts. */ von_selbst: string | null; /** Ohne Namen steht keine Überschrift darüber. */ gruppen: { name?: string; l: Eintrag[] }[]; onwaehlen: (id: string) => Promise<unknown> } = $props();

	const wunsch = letzter_wunsch((_, id) => onwaehlen(id));
	async function waehlen(feld: HTMLSelectElement) {
		await wunsch.sichern(text, feld.value);
		feld.value = wert;
	}
</script>

<li>
	<label class="zeile">
		<span aria-hidden="true">{text}</span>
		<select value={wert} aria-label={text} onchange={(e) => void waehlen(e.currentTarget)}>
			<option value="">{von_selbst === null ? 'keine' : von_selbst ? `von selbst (${von_selbst})` : 'von selbst'}</option>
			{#each gruppen.filter((g) => g.l.length) as g (g.name)}
				{#if g.name}<optgroup label={g.name}>{#each g.l as e (e.id)}<option value={e.id}>{e.name}</option>{/each}</optgroup>
				{:else}{#each g.l as e (e.id)}<option value={e.id}>{e.name}</option>{/each}{/if}
			{/each}
		</select>
	</label>
</li>

<style>
	select {
		appearance: none;
		-webkit-appearance: none;
		flex: 1;
		min-width: 0;
		height: max(44px, 1.5em);
		margin-block: -10px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-size: max(16px, 1em);
		text-align: right;
		text-align-last: right;
		text-overflow: ellipsis;
		cursor: pointer;
	}

	select:focus {
		outline: none;
	}

	.zeile:has(select:focus-visible) {
		box-shadow: inset 0 0 0 2px var(--akzent);
		border-radius: inherit;
	}
</style>
