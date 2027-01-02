<script lang="ts">
	/**
	 * Die Zonen der Beregnung in einem Raum. „Starten“ fragt nach den Minuten: Das Ventil geht danach von selbst zu, auch wenn Hus
	 * inzwischen aus ist. Wo Hus keine Dauer mitgeben kann, lässt sich nur schließen, was offen ist.
	 */
	import Aktionsblatt from './Aktionsblatt.svelte';
	import Zeile from './Zeile.svelte';
	import { MINUTEN, zone_text } from '#lib/beregnung';
	import { griff, RUHE_MS } from '#lib/griff';
	import { spuerbar } from '#lib/haptik';
	import type { Geraet } from '#lib/haus';
	import type { Live } from '#lib/live.svelte';
	import { darf_schalten, type Rolle } from '#lib/rollen';

	let { l, live, rolle }: { l: Geraet[]; live: Live; rolle: Rolle } = $props();
	const darf = $derived(darf_schalten(rolle, 'ventil', live.haus.nur_zeigen));
	let gefragt = $state.raw<Geraet | null>(null);

	function starten(wert: number) {
		const g = gefragt;
		gefragt = null;
		if (g) void live.tun({ id: g.id, was: 'giessen', wert });
	}
	const druecken = (g: Geraet) => (g.an ? void live.tun({ id: g.id, was: 'stopp' }) : void (gefragt = g));
</script>

<section class="gruppe">
	<h2 class="kopf">Beregnung</h2>
	<ul class="liste">
		{#each l as g (g.id)}
			<Zeile symbol={g.symbol} gefuellt={!!g.an && !g.weg} ton={g.weg ? 'ruhig' : g.stoerung ? 'warnung' : g.an ? 'akzent' : 'ruhig'} titel={g.name} neben={zone_text(g, live.jetzt)}>
				{#snippet rechts()}
					{#if darf && !g.weg && (g.an || g.dosiert)}
						<button type="button" class="kapselknopf" use:spuerbar use:griff={{ was: g.an ? 'stopp' : 'an', ruhe: g.an ? 0 : RUHE_MS }} aria-label="{g.an ? 'Stopp' : 'Starten'}: {g.lang}" onclick={() => druecken(g)}>{g.an ? 'Stopp' : 'Starten'}</button>
					{/if}
				{/snippet}
			</Zeile>
		{/each}
	</ul>
</section>
<Aktionsblatt offen={!!gefragt} nachricht={gefragt ? `${gefragt.lang} bewässern` : undefined} aktionen={MINUTEN.map((n) => ({ text: `${n} Minuten`, tun: () => starten(n) }))} onabbrechen={() => (gefragt = null)} />
