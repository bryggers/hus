<script lang="ts">
	/**
	 * Je Zimmer ein Feld: gelb, solange dort Licht brennt, und ein Tipp macht es aus. Auf ein dunkles getippt, geschieht nichts, sonst
	 * ginge im Kinderzimmer aus Versehen das Licht an. Es bleibt trotzdem ein Knopf: Geht es gerade aus, behielte VoiceOver sonst
	 * nicht seinen Platz.
	 */
	import { griff } from '#lib/griff';
	import { spuerbar } from '#lib/haptik';
	import { im_raum, type Haus } from '#lib/haus';
	import type { Live } from '#lib/live.svelte';
	import { nebenan_text, nebenan_titel, noch_an, schriftbreite, type Nebenan } from '#lib/raumlicht';

	let { h, hier, l, live }: { h: Haus; /** Auf der Seite dieses Raums. */ hier: string; l: Nebenan[]; live: Live } = $props();

	const stumm = (id: string) => {
		const da = im_raum(h, id, 'licht');
		return da.length > 0 && da.every((g) => g.weg);
	};
	function ausmachen(id: string) {
		const an = noch_an(h, id);
		if (an.length) void live.tun({ id: `raum:${id}`, was: 'licht_aus', ziele: an.map((g) => g.id) });
	}
</script>

<section class="gruppe">
	<div class="kopf"><h2>{nebenan_titel(h, hier, l)}</h2><span class="anzahl">{nebenan_text(h, l)}</span></div>
	<div class="reihe" style:--breit={Math.max(...l.map((x) => schriftbreite(x.name)))}>
		{#each l as { raum, name } (raum.id)}
			{@const an = noch_an(h, raum.id).length > 0}
			<button type="button" use:spuerbar use:griff={{ was: an ? 'aus' : 'nichts', frei: an }} class="feld" class:an class:stumm={stumm(raum.id)} aria-disabled={!an} aria-label="{raum.name}: {an ? 'Licht ausmachen' : stumm(raum.id) ? 'meldet sich nicht' : 'Licht ist aus'}" onclick={() => ausmachen(raum.id)}>{name}</button>
		{/each}
	</div>
</section>

<style>
	/* Alle gleich breit. Passt der längste Name nicht so oft nebeneinander, gibt es eine zweite Reihe. */
	.reihe {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--breit) * 1em + 6px)), 1fr));
		gap: var(--raum-2);
		font-size: var(--fussnote);
	}

	.feld {
		position: relative;
		min-width: 0;
		min-height: var(--treffflaeche);
		padding: 0 2px;
		border: 0;
		border-radius: var(--radius);
		background: var(--flaeche);
		color: var(--text-zweit);
		font-size: 1em;
		font-weight: 500;
		letter-spacing: -0.01em;
		white-space: nowrap;
		cursor: default;
		transition: background-color 0.2s ease;
		-webkit-tap-highlight-color: transparent;
	}

	.feld.an {
		background: var(--licht-3);
		color: var(--auf-licht-3);
		font-weight: 600;
		cursor: pointer;
	}

	.feld.an:active {
		opacity: 0.65;
	}

	.feld.stumm {
		opacity: 0.55;
	}

	@media (prefers-reduced-motion: reduce) {
		.feld {
			transition: none;
		}
	}
</style>
