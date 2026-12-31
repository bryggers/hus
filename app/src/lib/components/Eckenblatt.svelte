<script lang="ts">
	/**
	 * Die einzelnen Regler einer Ecke, dazu Weißton und Farbe des Reglers, den man zuletzt angefasst hat. Welcher das ist, zeigt auch der
	 * Plan darüber (Raumplan.svelte), und ein Tipp auf eine Lampe dort wählt sie hier aus. Was in keiner Ecke steht, ist hier zusammen eine.
	 */
	import Farbband from './Farbband.svelte';
	import Farbpunkt from './Farbpunkt.svelte';
	import Halbblatt from './Halbblatt.svelte';
	import Reglerkachel from './Reglerkachel.svelte';
	import type { Live } from '#lib/live.svelte';
	import { als_weiss, auftrag, farbe_css, farbe_von, farbname, hell, kann_farbe, kelvin_von, punkt_css, takt, weiss_bei, weiss_css, weiss_lage, weissbereich, weissname, type Ecke, type Regler } from '#lib/raumlicht';
	import { zuletzt } from '#lib/zuletzt.svelte';

	let {
		ecke,
		wahl = $bindable(null),
		live,
		daneben,
		frei,
		onschliessen
	}: {
		/** `null`: zu. */
		ecke: Ecke | null;
		/** Kennung des gewählten Reglers. */
		wahl?: string | null;
		live: Live;
		daneben?: (e: MouseEvent) => boolean;
		frei?: () => DOMRect | null | undefined;
		onschliessen: () => void;
	} = $props();

	/** Beim Hinausfahren steht noch da, was offen war. */
	const e = zuletzt(() => ecke);
	const r = $derived(e.wert?.regler.find((x) => x.id === wahl) ?? null);
	/** Gibt es in dieser Ecke Farben oder Weißtöne, ist dafür immer Platz: Sonst spränge das Blatt mit jeder Wahl. */
	const bunt = $derived(!!e.wert?.regler.some(kann_farbe));
	const weiss = $derived(!!e.wert?.regler.some(weissbereich));
	const bereich = $derived(r && weissbereich(r));
	const kelvin = $derived(r && kelvin_von(r));
	const farbe = $derived(r && farbe_von(r));
	const alle_ms = $derived(takt(r?.lampen.length ?? 1));

	const verlauf = (css: (t: number) => string, n: number) => `linear-gradient(90deg, ${css(0)} 20px, ${Array.from({ length: n - 1 }, (_, i) => css((i + 1) / n)).join(', ')}, ${css(1)} calc(100% - 20px))`;
	const grad = (t: number) => Math.round(t * 359);
	const ton = (t: number) => farbe_css([grad(t), 100]);
	const stellen = (was: 'weiss' | 'farbe', wert: number) => void live.tun(auftrag(r!.id, r!.lampen, { was, wert }));
	/** Der Regler, wie er war, als der Finger auf einem Band zu ziehen begann. */
	let vorher: Regler | null = null;
	const beginnen = () => void (vorher = r);
	function abbrechen() {
		// Jede für sich: Von zweien war vielleicht eine aus.
		for (const g of vorher?.lampen ?? []) {
			if (g.weg) continue;
			const weiss = g.farbe && g.weiss ? als_weiss(g.farbe) : g.kelvin;
			const was = !hell(g) ? { was: 'aus' } : weiss ? { was: 'weiss', wert: weiss } : g.farbe && { was: 'farbe', wert: g.farbe[0] };
			if (was) void live.tun({ id: g.id, ...was });
		}
	}
	/** Wer nur vorbeikommt, wählt nicht: Mit Tab ginge es sonst an jedem Regler vorbei, und an den Bändern käme man immer mit dem letzten an. */
	const bedient = (e: KeyboardEvent) => /^(Arrow|Page|Home|End|Enter| )/.test(e.key);
</script>

<Halbblatt offen={ecke !== null} titel={e.wert?.name ?? ''} {daneben} {frei} {onschliessen} onweg={e.leeren}>
	<div class="regler">
		{#each e.wert?.regler ?? [] as x (x.id)}
			{@const punkt = punkt_css(x)}
			<!-- Wer einen Regler anfasst, meint danach mit den Bändern darunter diesen. Ein zweiter Finger nicht: Der erste färbt vielleicht gerade. -->
			<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
			<div class="eins" class:gewaehlt={x.id === wahl} class:mit-punkt={punkt !== null} onpointerdowncapture={(e) => e.isPrimary && (wahl = x.id)} onclickcapture={() => (wahl = x.id)} onkeydowncapture={(e) => bedient(e) && (wahl = x.id)}>
				<Reglerkachel r={x} {live} symbol={false}>
					{#snippet rechts()}{#if punkt !== null}<Farbpunkt css={punkt} name={x.name} gewaehlt={x.id === wahl} onclick={() => (wahl = x.id)} />{/if}{/snippet}
				</Reglerkachel>
			</div>
		{/each}
	</div>
	{#if r && (bunt || weiss)}
		<div class="toene" class:beide={bunt && weiss}>
			{#if r.weg}
				<p class="ohne">{r.name} meldet sich nicht.</p>
			{:else}
				{#if bereich}
					<div class="ton"><span class="wort" aria-hidden="true">Weißton</span><Farbband name="Weißton von {r.name}" lage={kelvin ? weiss_lage(kelvin, bereich) : null} sagt={(t) => weissname(weiss_bei(t, bereich))} verlauf={verlauf((t) => weiss_css(weiss_bei(t, bereich)), 6)} farbe={(t) => weiss_css(weiss_bei(t, bereich))} takt={alle_ms} {beginnen} {abbrechen} stellen={(t) => stellen('weiss', weiss_bei(t, bereich))} /></div>
				{/if}
				{#if kann_farbe(r)}
					<div class="ton"><span class="wort" aria-hidden="true">Farbe</span><Farbband name="Farbe von {r.name}" lage={farbe ? farbe[0] / 359 : null} sagt={(t) => farbname(grad(t))} verlauf={verlauf(ton, 12)} farbe={ton} takt={alle_ms} {beginnen} {abbrechen} stellen={(t) => stellen('farbe', grad(t))} /></div>
				{/if}
				{#if !bereich && !kann_farbe(r)}<p class="ohne">{r.name} kann nur heller und dunkler.</p>{/if}
			{/if}
		</div>
	{/if}
</Halbblatt>

<style>
	.regler {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--raum-2);
	}

	@container style(--ab-ax1: 1px) {
		.regler {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	.eins {
		--schieber-links: 14px;
		position: relative;
		display: grid;
		border-radius: var(--radius);
	}

	.eins.mit-punkt {
		--schieber-rechts: 36px;
	}

	.eins.gewaehlt::after {
		content: '';
		position: absolute;
		inset: 0;
		z-index: 3;
		border: 2.5px solid var(--akzent);
		border-radius: inherit;
		pointer-events: none;
	}

	.toene {
		display: grid;
		align-content: start;
		gap: 10px;
		margin-top: var(--raum-4);
	}

	.beide {
		min-height: calc(2 * (40px + 5px + 1.3 * var(--fussnote)) + 10px);
	}

	.ton {
		display: grid;
		gap: 5px;
	}

	.wort,
	.ohne {
		margin: 0;
		padding-left: var(--raum-4);
		font-size: var(--fussnote);
		line-height: 1.3;
		color: var(--text-zweit);
	}
</style>
