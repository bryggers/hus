<script lang="ts">
	/**
	 * Die Kameras eines Raums. Was an ist, zeigt sein Bild. Was aus ist, braucht nur eine Zeile:
	 * Die Lichtschalter sollen nicht nach unten rutschen.
	 */
	import Kamerakarte from './Kamerakarte.svelte';
	import Zeile from './Zeile.svelte';
	import type { Geraet } from '#lib/haus';
	import { seit_text } from '#lib/jetzt';
	import type { Live } from '#lib/live.svelte';
	import { darf_schalten, type Rolle } from '#lib/rollen';

	let { l, live, rolle }: { l: Geraet[]; live: Live; rolle: Rolle } = $props();

	const schalter_von = (g: Geraet) => live.haus.geraete[g.schalter ?? ''];
	const an = $derived(l.filter((g) => g.an && !g.weg));
	/** Gehen zwei mit demselben Schalter aus, steht er einmal da. */
	const aus = $derived.by(() => {
		const da = new Set<string>();
		return l.filter((g) => (!g.an || g.weg) && !da.has((g.weg ? g.id : g.schalter) ?? g.id) && da.add((g.weg ? g.id : g.schalter) ?? g.id));
	});
	const darf = $derived(darf_schalten(rolle, 'schalter', live.haus.nur_zeigen));
</script>

<section class="gruppe">
	<h2 class="kopf">{l.length === 1 ? 'Kamera' : 'Kameras'}</h2>
	{#each an as g (g.id)}<Kamerakarte {g} />{/each}
	{#if aus.length}
		<ul class="liste" class:darunter={an.length}>
			{#each aus as g (g.id)}
				{@const s = g.weg ? undefined : schalter_von(g)}
				<Zeile symbol="kamera-aus" titel={s?.lang ?? g.name} neben={g.weg ? 'meldet sich nicht' : s?.an ? 'geht an …' : s ? `aus ${seit_text(s, live.jetzt)}`.trim() : 'aus'}>
					{#snippet rechts()}
						{#if s && !s.weg && darf}<button type="button" class="kapselknopf" aria-disabled={s.an} aria-label="Einschalten: {s.lang}" onclick={() => s.an || void live.tun({ id: s.id, was: 'an' })}>Einschalten</button>{/if}
					{/snippet}
				</Zeile>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.darunter {
		margin-top: var(--raum-3);
	}
</style>
