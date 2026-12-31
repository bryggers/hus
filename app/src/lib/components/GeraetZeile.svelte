<script lang="ts">
	/**
	 * Ein Gerät in den Einstellungen: vorn der Haken, ob Hus es zeigt, dahinter der Name,
	 * der die Einzelheiten öffnet. Ein Haken und kein Schalter: Neben „Esstisch“ sähe ein
	 * Schalter aus, als ginge damit die Lampe an.
	 */
	import Symbol from './Symbol.svelte';
	import type { Eintrag } from '#lib/einstellungen';
	import { griff } from '#lib/griff';

	let {
		g,
		neben,
		symbol,
		onzeigen,
		onoeffnen
	}: { g: Eintrag; neben?: string; symbol: string; /** `false`: Es blieb, wie es war. */ onzeigen: (an: boolean) => Promise<boolean>; onoeffnen: () => void } = $props();

	/** Springt beim Tippen gleich um. Ändert sich `g`, gilt wieder das. */
	let zeigt = $derived(g.sichtbar);
	async function umstellen() {
		const an = !zeigt;
		zeigt = an;
		if (!(await onzeigen(an))) zeigt = g.sichtbar;
	}
</script>

<li>
	<div class="zeile" class:fehlt={!zeigt}>
		<button type="button" class="haken" role="checkbox" use:griff={zeigt ? 'aus' : 'an'} aria-checked={zeigt} aria-label="{g.name} zeigen" onclick={() => void umstellen()}>
			<span class="kreis">{#if zeigt}<Symbol name="haken" groesse="15px" />{/if}</span>
		</button>
		<button type="button" class="name" onclick={onoeffnen}>
			<span class="sy"><Symbol name={symbol} groesse="24px" /></span>
			<span class="worte"><span class="haupt">{g.name}</span>{#if neben}<span class="neben">{neben}</span>{/if}</span>
			<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
		</button>
	</div>
</li>

<style>
	li {
		--trenner-links: 52px;
	}

	.zeile {
		gap: 0;
		min-height: var(--zeile);
		padding: 0;
		align-items: stretch;
	}

	button {
		border: 0;
		background: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.haken {
		flex: none;
		display: grid;
		place-items: center;
		width: 52px;
		padding: 0;
	}

	.kreis {
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		background: var(--akzent);
		color: var(--text-auf-akzent);
	}

	.fehlt .kreis {
		background: none;
		box-shadow: inset 0 0 0 1.5px var(--text-dritt);
	}

	.name {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		padding: var(--raum-2) var(--raum-4) var(--raum-2) 0;
		text-align: left;
	}

	.name:active {
		background: var(--flaeche-gedrueckt);
	}

	@media (hover: hover) and (pointer: fine) {
		.name:hover {
			background: color-mix(in srgb, var(--text) 4%, transparent);
		}
	}

	button:focus-visible {
		outline-offset: -3px;
	}

	.sy {
		flex: none;
		display: grid;
		place-items: center;
		width: 26px;
		color: var(--text-zweit);
	}

	.worte {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		line-height: 1.3;
	}

	.fehlt .haupt {
		color: var(--text-zweit);
	}

	.winkel {
		display: inline-flex;
		font-size: min(1em, 28px);
	}

	/* Vorn steht schon der Haken. Ab „AX1“ macht das Zeichen dem Namen Platz, die Art des Geräts steht auch darunter. */
	@container style(--ab-ax1: 1px) {
		@media (max-width: 767px) {
			.sy {
				display: none;
			}
		}
	}

	/* Der Haken nimmt 52 px weg, deshalb wird hier auch in etwas kürzeren Wörtern getrennt als in anderen Zeilen. */
	@container style(--ab-ax5: 1px) {
		.haupt {
			hyphenate-limit-chars: 8 3 3;
		}
	}
</style>
