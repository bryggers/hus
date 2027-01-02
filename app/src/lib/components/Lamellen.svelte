<script lang="ts">
	/**
	 * Die Lamellen, unter den drei Knöpfen der Rollläden (Rolllaeden.svelte): links zu, rechts offen. Wie die Knöpfe gelten sie für den
	 * ausgewählten, sonst für alle im Raum, die es können. Hinaus geht erst, wo der Finger loslässt: Jeder Wert dazwischen ließe den Motor neu
	 * anlaufen. Kennen alle nur ganz auf und ganz zu, stehen dort zwei Knöpfe.
	 */
	import Farbband from './Farbband.svelte';
	import { spuerbar } from '#lib/haptik';
	import type { Geraet } from '#lib/haus';
	import { gemeinsam, lamellen_wort, neigung_bei } from '#lib/lamellen';

	let {
		l,
		wahl,
		zug = $bindable(null),
		frei,
		stellen
	}: {
		/** Für welche es gilt. */
		l: Geraet[];
		/** Der ausgewählte. Hat er keine Lamellen, steht das da, und darunter bleibt alles, wo es ist. */
		wahl: Geraet | null;
		/** Solange der Finger zieht: wo auf dem Band, 0 bis 1. */
		zug?: number | null;
		/** Meint der Finger, der hier aufsetzt, das Band? */
		frei: (e: PointerEvent) => boolean;
		stellen: (neigung: number) => void;
	} = $props();

	const steht = $derived(gemeinsam(l.filter((g) => !g.weg)));
	const genau = $derived(l.some((g) => g.neigbar === 'genau'));
	const wer = $derived(wahl ? `Lamellen von ${wahl.name}` : 'Lamellen');
</script>

<div class="lamellen">
	{#if !l.length}
		<p class="ohne">Bei {wahl?.name} lassen sich keine Lamellen stellen.</p>
	{:else}
		<div class="worte" aria-hidden="true"><span>Lamellen</span><b>{zug === null ? steht.wort : lamellen_wort(neigung_bei(zug))}</b></div>
		{#if genau}
			<Farbband
				name={wer}
				lage={steht.neigung === null ? null : steht.neigung / 100}
				ohne={steht.wort}
				sagt={(t) => lamellen_wort(neigung_bei(t)).replace('%', 'Prozent offen')}
				verlauf="repeating-linear-gradient(var(--lamelle) 0 4px, transparent 4px 8px), linear-gradient(90deg, var(--lamelle) 20px, var(--luft) calc(100% - 20px))"
				farbe={(t) => `color-mix(in srgb, var(--luft) ${neigung_bei(t)}%, var(--lamelle))`}
				takt={Infinity}
				bind:zug
				{frei}
				stellen={(t) => stellen(neigung_bei(t))}
			/>
		{:else}
			<div class="paar" role="group" aria-label={wer}>
				<button type="button" use:spuerbar class="kapselknopf" onclick={() => stellen(100)}>Auf</button>
				<button type="button" use:spuerbar class="kapselknopf" onclick={() => stellen(0)}>Zu</button>
			</div>
		{/if}
	{/if}
</div>

<style>
	.lamellen {
		display: grid;
		align-content: center;
		gap: 5px;
		/* So hoch wie Wort und Band. */
		min-height: calc(40px + 5px + 1.3 * var(--fussnote));
		margin-top: var(--raum-3);
	}

	.worte,
	.ohne {
		margin: 0;
		padding: 0 var(--raum-2);
		font-size: var(--fussnote);
		line-height: 1.3;
		color: var(--text-zweit);
	}

	.worte {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		column-gap: var(--raum-2);
	}

	b {
		font-weight: 600;
		color: var(--text);
		font-variant-numeric: tabular-nums;
	}

	/* „verschieden“ passt hier nicht mehr daneben. Stünde nur das darunter, spränge das Band beim Ziehen. */
	@container style(--ab-ax3: 1px) {
		.worte {
			flex-direction: column;
		}
	}

	.paar {
		display: flex;
		gap: var(--raum-2);
	}

	.paar .kapselknopf {
		flex: 1;
		min-width: 0;
		font-size: min(var(--unterzeile), 26px);
	}
</style>
