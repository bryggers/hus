<script lang="ts">
	/**
	 * Der Saugroboter: was er gerade tut, losschicken und zurück zur Station. Karte, Räume und Saugstufen hat seine eigene App.
	 * Darunter steht, was an ihm zu pflegen ist.
	 */
	import Leitungsband from '#lib/components/Leitungsband.svelte';
	import Pflege from '#lib/components/Pflege.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Teile from '#lib/components/Teile.svelte';
	import { beiseite } from '#lib/fokus';
	import { griff, RUHE_MS } from '#lib/griff';
	import { handgriffe } from '#lib/handgriffe';
	import { spuerbar } from '#lib/haptik';
	import { live_holen } from '#lib/live.svelte';
	import { darf_schalten } from '#lib/rollen';
	import { sauger_satz } from '#lib/sauger';
	import { verlauf } from '#lib/verlauf.svelte';
	import { EIN_SATZ } from '#lib/vorlesen';

	let { data } = $props();
	const live = live_holen();
	const h = $derived(live.haus);
	const g = $derived(h.geraete[data.id]);
	const knoepfe = $derived(g ? handgriffe(g, { darf: darf_schalten(data.benutzer?.rolle ?? 'kind', 'sauger', h.nur_zeigen), darf_auf: false }) : []);
	const unterwegs = $derived(live.unterwegs.has(data.id));

	/** Zurück in seinen Raum, dort steht er immer. Kam man von „Jetzt“, dorthin. */
	const zurueck = $derived.by(() => {
		const raum = h.raeume.find((r) => r.id === data.raum);
		return raum && verlauf.davor?.split('?')[0] !== '/jetzt' ? { href: `/raeume/${raum.id}`, text: raum.name } : { href: '/jetzt', text: 'Jetzt' };
	});
</script>

<svelte:head><title>{g?.name ?? data.name} – Hus</title></svelte:head>

<Seite titel={g?.name ?? data.name} {zurueck}>
	<Leitungsband {live} />
	{#if g}<p class="stand" {...EIN_SATZ}><Teile teile={sauger_satz(g, live.jetzt)} /></p>{/if}
	{#if knoepfe.length}
		<section class="gruppe">
			<ul class="liste">
				<!-- Aus „Starten“ wird „Zur Station“. Der zweite Tipp eines Doppeltipps soll ihn nicht gleich zurückholen. -->
				{#each knoepfe as k}
					<li><button type="button" class="zeile knopf" use:spuerbar use:griff={{ was: k.was, ruhe: RUHE_MS }} use:beiseite={k.was} aria-disabled={unterwegs} onclick={() => void (!unterwegs && live.tun({ id: data.id, was: k.was }))}>{k.text}</button></li>
				{/each}
			</ul>
		</section>
	{/if}
	<Pflege id={data.id} pflege={data.pflege} />
</Seite>
