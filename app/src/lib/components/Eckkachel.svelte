<script lang="ts">
	/** Eine Ecke des Raums als Schieber: Alles darin wird zusammen heller und dunkler. Der Knopf rechts öffnet die einzelnen Regler. */
	import { untrack } from 'svelte';
	import Schieber from './Schieber.svelte';
	import Symbol from './Symbol.svelte';
	import { lichtgriff } from '#lib/lichtgriff';
	import type { Live } from '#lib/live.svelte';
	import { dimmbar, fehlen, gruppen, lampen_der_ecke, takt, type Ecke } from '#lib/raumlicht';

	let { e, live, oeffnen }: { e: Ecke; live: Live; oeffnen: () => void } = $props();

	const lampen = $derived(lampen_der_ecke(e));
	const hand = untrack(() => lichtgriff(() => e.id, () => gruppen(e), live));
	const steht = $derived(hand.steht());
</script>

<Schieber
	ecke
	name={e.name}
	wert={steht ?? 100}
	sagt={steht === null ? 'an' : undefined}
	dimmbar={dimmbar(gruppen(e))}
	weg={lampen.every((g) => g.weg)}
	fehlen={fehlen(lampen)}
	takt={takt(lampen.length)}
	beginnen={hand.beginnen}
	fertig={hand.fertig}
	abbrechen={hand.abbrechen}
	nachher={hand.nachher}
	stellen={hand.stellen}
	schalten={hand.schalten}
>
	{#snippet rechts()}<button type="button" class="oeffnen" aria-label="{e.name}: einzelne Lampen" aria-haspopup="dialog" onclick={oeffnen}><span><Symbol name="winkel-rechts" groesse="17px" /></span></button>{/snippet}
</Schieber>

<style>
	/* Zu sehen ist ein Kreis von 34 px, zu treffen ist die ganze Höhe der Kachel. */
	.oeffnen {
		position: absolute;
		inset: 0 0 0 auto;
		z-index: 2;
		display: grid;
		place-items: center;
		width: 56px;
		padding: 0;
		border: 0;
		border-radius: 0 var(--radius) var(--radius) 0;
		background: none;
		color: var(--text);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.oeffnen span {
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		border-radius: 50%;
		background: rgb(0 0 0 / 0.07);
	}

	.oeffnen:active span {
		opacity: 0.55;
	}

	@media (prefers-color-scheme: dark) {
		.oeffnen span {
			background: rgb(0 0 0 / 0.3);
		}
	}
</style>
