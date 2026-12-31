<script lang="ts">
	/**
	 * Die Fernseher, nach denen gerade jemand greift, am iPhone ganz oben auf „Jetzt“ (lib/jetzt.ts ›
	 * fernseher_oben). Ein Tipp öffnet die Fernbedienung, dort geht er auch an und aus: Neben zwei
	 * Namen wäre für einen Knopf kein Platz.
	 */
	import Symbol from './Symbol.svelte';
	import type { Geraet } from '#lib/haus';
	import { pfad } from '#lib/pfad';
	import { fest } from '#lib/umbruch';
	import { EIN_SATZ } from '#lib/vorlesen';

	let { l }: { l: Geraet[] } = $props();
	const stand = (g: Geraet) => (g.weg ? 'meldet sich nicht' : g.an ? (g.text ?? 'an') : 'aus');
</script>

{#snippet inhalt(g: Geraet)}
	<span class="zeichen" class:an={g.an && !g.weg}><Symbol name="appletv" groesse="26px" /></span>
	<span class="worte"><b>{fest(g.lang)}</b><span>{fest(stand(g))}</span></span>
{/snippet}

<ul class="fernseher" aria-label="Fernseher">
	{#each l as g (g.id)}
		<li>
			{#if g.weg}<div class="kachel" {...EIN_SATZ}>{@render inhalt(g)}</div>
			{:else}<a class="kachel" href={pfad(`/fernbedienung/${g.id}`)} aria-label="Fernbedienung {g.lang}, {stand(g)}">{@render inhalt(g)}</a>{/if}
		</li>
	{/each}
</ul>

<style>
	/* Alle gleich breit, einer allein über die ganze Zeile. Mit kurzen Namen bleibt sie gleich hoch, wenn der zweite dazukommt. Ist die halbe Zeile zu schmal für „Schlafzimmer“, stehen sie untereinander. */
	.fernseher {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 9.6em), 1fr));
		gap: var(--raum-2);
		margin: 0 0 var(--raum-4);
		padding: 0;
		list-style: none;
	}

	.kachel {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		height: 100%;
		min-height: 56px;
		padding: var(--raum-2) var(--raum-4);
		border-radius: var(--radius);
		background: var(--flaeche);
		color: var(--text);
		text-decoration: none;
		-webkit-tap-highlight-color: transparent;
	}

	a.kachel:active {
		background: var(--flaeche-gedrueckt);
	}

	.zeichen {
		display: grid;
		flex: none;
		color: var(--text-zweit);
	}

	.zeichen.an {
		color: var(--akzent);
	}

	.worte {
		display: flex;
		flex-direction: column;
		min-width: 0;
		line-height: 1.25;
	}

	.worte b {
		font-size: var(--unterzeile);
		font-weight: 500;
		overflow-wrap: break-word;
	}

	/* Ein langer Titel macht die Reihe nicht höher. */
	.worte span {
		overflow: hidden;
		font-size: var(--fussnote);
		color: var(--text-zweit);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
