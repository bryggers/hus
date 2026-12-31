<script lang="ts">
	/** Eine Kamera in der Liste unter „Türen“: kleines Bild, Name, wie alt es ist. */
	import Kamerabild from './Kamerabild.svelte';
	import Symbol from './Symbol.svelte';
	import type { Geraet } from '#lib/haus';
	import { pfad } from '#lib/pfad';

	let { g }: { g: Geraet } = $props();
	let stand = $state('');
	const an = $derived(g.an && !g.weg);
</script>

<li style:--trenner-links="114px">
	<a class="zeile" href={pfad(`/kameras/${g.id}`)}>
		<span class="klein" data-bild={an ? `kamera:${g.id}` : undefined}>
			{#if an}<Kamerabild id={g.id} groesse="klein" takt={5000} bind:stand />{:else}<span class="aus"><Symbol name="kamera-aus" groesse="22px" /></span>{/if}
		</span>
		<span class="worte"><span>{g.name}</span><span class="neben">{g.weg ? 'meldet sich nicht' : an ? stand : 'aus'}</span></span>
		<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
	</a>
</li>

<style>
	.zeile {
		min-height: 68px;
		padding: var(--raum-2) var(--raum-4);
	}

	.klein {
		flex: none;
		width: 86px;
		aspect-ratio: 16 / 9;
		border-radius: var(--radius-klein);
		overflow: hidden;
	}

	.aus {
		display: grid;
		place-items: center;
		height: 100%;
		background: var(--ruhend);
		color: var(--text-zweit);
	}

	.worte {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		line-height: 1.3;
	}

	.neben {
		font-size: var(--unterzeile);
		font-variant-numeric: tabular-nums;
	}

	.winkel {
		display: inline-flex;
	}
</style>
