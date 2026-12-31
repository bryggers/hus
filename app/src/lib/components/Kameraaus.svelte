<script lang="ts">
	/** Auf dem ganzen Schirm statt eines Bilds: warum es keins gibt, und der Knopf dazu. */
	import Symbol from './Symbol.svelte';
	import type { Geraet } from '#lib/haus';
	import { seit_text } from '#lib/jetzt';
	import type { Live } from '#lib/live.svelte';
	import { darf_schalten, type Rolle } from '#lib/rollen';

	let { g, live, rolle }: { g: Geraet; live: Live; rolle: Rolle } = $props();

	/** Zeigt Hus den Schalter nicht, weiß es nur, dass sie aus ist. */
	const schalter = $derived(live.haus.geraete[g.schalter ?? '']);
	const geht_an = $derived(!!schalter?.vorab && schalter.an);
	const text = $derived(g.weg ? `${g.lang} meldet sich nicht` : geht_an ? 'Geht an …' : schalter ? `${schalter.lang} aus ${seit_text(schalter, live.jetzt)}`.trim() : `${g.lang} ist aus`);
	const darf = $derived(!g.weg && !!schalter && !schalter.weg && darf_schalten(rolle, 'schalter', live.haus.nur_zeigen));
</script>

<div class="aus">
	<Symbol name="kamera-aus" groesse="34px" />
	<span>{text}</span>
	{#if darf}<button type="button" class="pille" aria-disabled={geht_an} onclick={() => geht_an || void live.tun({ id: schalter.id, was: 'an' })}>Einschalten</button>{/if}
</div>

<style>
	.aus {
		display: grid;
		place-content: center;
		justify-items: center;
		gap: var(--raum-2);
		height: 100%;
		padding: var(--raum-4);
		box-sizing: border-box;
		text-align: center;
		color: var(--text-zweit);
	}

	.pille {
		margin-top: var(--raum-1);
		background: var(--flaeche);
	}
</style>
