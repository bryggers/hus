<script lang="ts">
	/** Ein Regler für eine Lampe oder für mehrere, die immer zusammen gehen (lib/raumlicht.ts). */
	import { untrack, type Snippet } from 'svelte';
	import Schieber from './Schieber.svelte';
	import { lichtgriff } from '#lib/lichtgriff';
	import type { Live } from '#lib/live.svelte';
	import { dimmbar, fehlen, takt, type Regler } from '#lib/raumlicht';

	let { r, live, symbol = true, rechts }: { r: Regler; live: Live; symbol?: boolean; rechts?: Snippet } = $props();

	const hand = untrack(() => lichtgriff(() => r.id, () => [r.lampen], live, true));
	const steht = $derived(hand.steht());
</script>

<Schieber
	name={r.name}
	symbol={symbol ? r.symbol : undefined}
	wert={steht ?? 100}
	dimmbar={dimmbar([r.lampen])}
	weg={r.weg}
	sagt={steht === null ? 'an' : undefined}
	fehlen={fehlen(r.lampen)}
	takt={takt(r.lampen.length)}
	beginnen={hand.beginnen}
	fertig={hand.fertig}
	abbrechen={hand.abbrechen}
	nachher={hand.nachher}
	stellen={hand.stellen}
	schalten={hand.schalten}
	{rechts}
/>
