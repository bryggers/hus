<script lang="ts">
	/** Alle Räume nach Etage. Ein Tipp auf die Lampe schaltet das ganze Zimmer, einer auf die Zeile öffnet es. */
	import EinstellungenKnopf from '#lib/components/EinstellungenKnopf.svelte';
	import Leitungsband from '#lib/components/Leitungsband.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import Teile from '#lib/components/Teile.svelte';
	import Zeile from '#lib/components/Zeile.svelte';
	import { etagen_folge } from '#lib/etagen';
	import { griff } from '#lib/griff';
	import { spuerbar } from '#lib/haptik';
	import { im_raum, lichter_an } from '#lib/haus';
	import { raum_zeile } from '#lib/hausbild';
	import { live_holen } from '#lib/live.svelte';

	const live = live_holen();
	const h = $derived(live.haus);
	/** In der Reihenfolge der Blätter auf „Jetzt“. */
	const gruppen = $derived(
		[...h.etagen]
			.sort(etagen_folge)
			.map((etage) => ({ etage, raeume: h.raeume.filter((r) => r.etage === etage.id).sort((a, b) => a.rang - b.rang || a.name.localeCompare(b.name, 'de', { numeric: true })) }))
			.filter((g) => g.raeume.length)
	);

	function licht(id: string) {
		void live.tun({ id: `raum:${id}`, was: lichter_an(h, id).length ? 'licht_aus' : 'licht_an' });
	}
</script>

<svelte:head><title>Räume – Hus</title></svelte:head>

<Seite titel="Räume">
	{#snippet rechts()}<EinstellungenKnopf />{/snippet}
	<Leitungsband {live} />
	{#if gruppen.length}<p class="stand">Ein Tipp auf die Lampe schaltet das ganze Zimmer.</p>{:else}<p class="band">{h.leitung !== 'ja' ? 'Hier stehen eure Räume, sobald Hus mit Home Assistant verbunden ist.' : 'Hier steht jeder Raum, in dem es etwas gibt. Leg in Home Assistant unter Einstellungen › Bereiche welche an und ordne die Geräte zu.'}</p>{/if}

	{#each gruppen as g (g.etage.id)}
		<section class="gruppe">
			<h2 class="kopf">{g.etage.name}</h2>
			<ul class="liste">
				{#each g.raeume as r (r.id)}
					{@const an = lichter_an(h, r.id).length > 0}
					{@const teile = raum_zeile(h, r, live.sicher)}
					<Zeile titel={r.name} href="/raeume/{r.id}" winkel={false}>
						{#snippet neben()}{#if teile.length}<Teile {teile} liste zugang />{/if}{/snippet}
						{#snippet rechts()}
							{#if im_raum(h, r.id, 'licht').some((x) => !x.weg)}
								<button
									type="button"
									use:spuerbar
									use:griff={an ? 'aus' : 'an'}
									class="birne"
									class:an
									class:wartet={live.wartet(`raum:${r.id}`)}
									aria-pressed={an}
									aria-label="Licht {r.name}"
									onclick={() => licht(r.id)}
								>
									<Symbol name="licht" gefuellt={an} groesse="21px" />
								</button>
							{/if}
						{/snippet}
					</Zeile>
				{/each}
			</ul>
		</section>
	{/each}
</Seite>

<style>
	.birne {
		position: relative;
		flex: none;
		display: grid;
		place-items: center;
		width: 46px;
		height: 34px;
		padding: 0;
		border: 0;
		border-radius: var(--radius-rund);
		background: var(--ruhend);
		color: var(--text-zweit);
		cursor: pointer;
		transition: background-color 0.2s ease;
		-webkit-tap-highlight-color: transparent;
	}

	.birne::after {
		content: '';
		position: absolute;
		inset: -13px -10px;
	}

	.birne.an {
		background: var(--licht-3);
		color: var(--auf-licht-3);
	}

	.wartet {
		animation: pulsen 1s ease-in-out infinite alternate;
	}

	@keyframes pulsen {
		to {
			opacity: 0.55;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.wartet {
			animation: none;
		}
	}
</style>
