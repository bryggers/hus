<script lang="ts">
	/**
	 * Ein Schalter im Raum oder auf „Jetzt“. Geschaltet wird rechts, der Name führt Erwachsene zu seiner Seite (routes/geraet/[id]): was war,
	 * und was daran zu pflegen ist. Kinder sehen nur den gesperrten Schalter.
	 */
	import Schalter from './Schalter.svelte';
	import Zeile from './Zeile.svelte';
	import type { Geraet } from '#lib/haus';
	import { arbeitet, seit_text } from '#lib/jetzt';
	import type { Live } from '#lib/live.svelte';
	import { darf_schalten, darf_was_war, type Rolle } from '#lib/rollen';
	import { geraet_pfad } from '#lib/was_war';

	let { g, live, rolle }: { g: Geraet; live: Live; rolle: Rolle } = $props();

	const symbol = $derived(g.zweck === 'kameras' ? (g.an ? 'kamera' : 'kamera-aus') : g.symbol);
	const neben = $derived.by(() => {
		if (g.weg) return 'meldet sich nicht';
		if (g.zweck === 'kameras') return `${g.an ? 'an' : 'aus'} ${seit_text(g, live.jetzt)}`.trim();
		return g.laeuft !== undefined ? arbeitet(g, live.jetzt) : undefined;
	});
	const gesperrt = $derived(g.weg || !darf_schalten(rolle, 'schalter', live.haus.nur_zeigen));
	const schalten = (ein: boolean) => live.tun({ id: g.id, was: ein ? 'an' : 'aus' });
</script>

{#if darf_was_war(rolle)}
	<Zeile {symbol} titel={g.name} {neben} href={geraet_pfad(g.id)} winkel="name" vorladen={false}>
		{#snippet rechts()}<Schalter allein text={g.name} checked={g.an} disabled={gesperrt} onchange={schalten} />{/snippet}
	</Zeile>
{:else}
	<li style:--trenner-links="56px"><Schalter text={g.name} {symbol} {neben} checked={g.an} disabled={gesperrt} onchange={schalten} /></li>
{/if}
