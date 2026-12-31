<script lang="ts">
	/**
	 * Der Mähroboter: was er gerade tut, wo er ist, und seine letzten Runden. Nur zum Ansehen, Knöpfe zum Fahren gibt
	 * es keine: Da läuft ein Messer, und im Garten spielen vielleicht Kinder. Darunter steht, was an ihm zu pflegen ist.
	 */
	import Blatt from '#lib/components/Blatt.svelte';
	import Leitungsband from '#lib/components/Leitungsband.svelte';
	import Maeherrunde from '#lib/components/Maeherrunde.svelte';
	import Pflege from '#lib/components/Pflege.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Teile from '#lib/components/Teile.svelte';
	import { blaetter } from '#lib/grundriss';
	import { live_holen } from '#lib/live.svelte';
	import { lage_von, maeher_satz, platz } from '#lib/maeher';
	import { verlauf } from '#lib/verlauf.svelte';
	import { EIN_SATZ } from '#lib/vorlesen';

	let { data } = $props();
	const live = live_holen();
	const h = $derived(live.haus);
	const g = $derived(h.geraete[data.id]);

	const blatt = $derived(blaetter(h).find((b) => b.maeher.some((p) => p.id === data.id)));
	const plaene = $derived(blatt?.maeher.filter((p) => p.id === data.id) ?? []);
	/** Ein leerer Garten sagte hier nichts. */
	const zu_sehen = $derived(plaene.some((p) => platz(g, p)) || (!!h.rasen[data.id] && !!lage_von(plaene, h.rasen[data.id].karte)));

	/** Zurück dorthin, wo man herkam. */
	const zurueck = $derived.by(() => {
		const raum = h.raeume.find((r) => r.id === data.raum);
		return raum && verlauf.davor?.split('?')[0] === `/raeume/${raum.id}` ? { href: `/raeume/${raum.id}`, text: raum.name } : { href: '/jetzt', text: 'Jetzt' };
	});
</script>

<svelte:head><title>{g?.name ?? data.name} – Hus</title></svelte:head>

<Seite titel={g?.name ?? data.name} {zurueck} breit>
	<Leitungsband {live} />
	{#if g}<p class="stand" {...EIN_SATZ}><Teile teile={maeher_satz(g, live.jetzt)} /></p>{/if}
	<div class="platz">
		<div class:zwei-spalten={zu_sehen && data.runden.length}>
			{#if blatt && zu_sehen}<div class="plan"><Blatt {blatt} haus={h} nur_bild /></div>{/if}

			{#if data.runden.length}
				<section class="gruppe">
					<h2 class="kopf">Zuletzt</h2>
					<ul class="runden">
						{#each data.runden as r (r.am)}<Maeherrunde id={data.id} runde={r} rasen={data.rasen} {blatt} {plaene} jetzt={live.jetzt} />{/each}
					</ul>
				</section>
			{:else if g && !zu_sehen}
				<p class="band">Mehr sagt Home Assistant über ihn nicht.</p>
			{/if}
		</div>
	</div>
	<Pflege id={data.id} pflege={data.pflege} />
</Seite>

<style>
	/* Nebeneinander, wo Platz ist, wie auf „Jetzt“. */
	.platz {
		container: platz / inline-size;
	}

	.plan {
		max-width: 560px;
		margin: 0 0 var(--raum-5);
	}

	@container platz (min-width: 640px) {
		.zwei-spalten {
			display: grid;
			grid-template-columns: min(560px, 59%, 100% - 300px - var(--raum-5)) minmax(0, 1fr);
			gap: var(--raum-5);
			align-items: start;
		}
	}

	.runden {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100px, 30%), 1fr));
		gap: 10px;
		max-width: 560px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
</style>
