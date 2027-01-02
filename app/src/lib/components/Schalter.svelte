<script lang="ts">
	/**
	 * Schalter-Zeile wie in den iOS-Einstellungen, als echte Checkbox mit
	 * `role="switch"` – VoiceOver sagt "Schalter, an". toggles.md: das
	 * Systemgruen, Lage des Knopfs als zweiter Traeger neben der Farbe. Mit
	 * `symbol` so hoch und eingerueckt wie Zeile.svelte. Antwortet `onchange`
	 * am Ende mit `false`, hat es nicht geklappt, und er zeigt wieder, was gilt.
	 * Den Namen traegt der Schalter selbst: Sonst laese VoiceOver erst den Text und dann beides.
	 * Mit `allein` steht er ohne Text rechts in einer Zeile, deren Name woanders hinfuehrt
	 * (Schalterzeile.svelte).
	 */
	import Symbol from './Symbol.svelte';
	import { griff } from '#lib/griff';

	let {
		text,
		neben,
		symbol,
		allein = false,
		checked = $bindable(false),
		disabled = false,
		onchange
	}: { text: string; neben?: string; symbol?: string; allein?: boolean; checked?: boolean; disabled?: boolean; onchange?: (an: boolean) => unknown } = $props();

	/** Springt beim Tippen gleich um. Aendert sich `checked`, gilt wieder das. */
	let zeigt = $derived(checked);

	async function geaendert(an: boolean) {
		zeigt = an;
		if (!onchange) checked = an;
		else if ((await onchange(an)) === false) zeigt = checked;
	}
</script>

<label class:zeile={!allein} class:allein class:gesperrt={disabled} class:mit-symbol={symbol} use:griff={zeigt ? 'aus' : 'an'}>
	{#if !allein}
		{#if symbol}<span class="sy"><Symbol name={symbol} groesse="26px" /></span>{/if}
		<span class="worte" aria-hidden="true"><span>{text}</span>{#if neben}<span class="neben">{neben}</span>{/if}</span>
	{/if}
	<!-- `switch` (Safari 17.4+): der Systemschalter, der auf dem iPhone von
	     selbst haptisch rückmeldet (playing-haptics.md). Als Spread, weil die
	     Typen das Attribut noch nicht kennen. -->
	<input type="checkbox" role="switch" aria-label={neben ? `${text}, ${neben}` : text} {...{ switch: true }} bind:checked={() => zeigt, (an) => void geaendert(an)} {disabled} />
</label>

<style>
	/* Aus Styr; eine globale .zeile (app.css) gibt es auch hier, die Werte hier gehen vor. */
	label {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-3);
		min-height: var(--zeile);
		padding: var(--raum-2) var(--raum-4);
		font-size: var(--koerper);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	label.mit-symbol {
		min-height: 60px;
		padding-left: 14px;
	}

	/* Er liegt über dem Verweis der Zeile. Was gleich um ihn herum ist, bis an den Rand,
	   gehört noch dazu: Knapp daneben getippt, schaltet es und öffnet nicht die Seite. */
	label.allein {
		position: relative;
		z-index: 1;
		flex: none;
		min-height: 44px;
		padding: 0;
	}

	label.allein::before {
		content: '';
		position: absolute;
		inset: calc(-1 * var(--raum-2)) calc(-1 * var(--raum-4)) calc(-1 * var(--raum-2)) calc(-1 * var(--raum-3));
	}

	.sy {
		flex: none;
		display: grid;
		place-items: center;
		width: var(--kaestchen);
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
		color: var(--text-zweit);
	}

	/* Maße aus iOS 27: Spur 64 × 28, Griff 39 × 24, ringsum 2 px. Die Spur ist
	   durchscheinend wie `systemFill` und stimmt so auf jeder Karte. */
	input {
		appearance: none;
		-webkit-appearance: none;
		position: relative;
		flex: 0 0 auto;
		width: 64px;
		height: 28px;
		margin: 0;
		border-radius: var(--radius-rund);
		background: rgb(120 120 128 / 0.2);
		cursor: pointer;
	}

	input::after {
		content: '';
		position: absolute;
		top: 2px;
		left: 2px;
		width: 39px;
		height: 24px;
		border-radius: inherit;
		background: #fff;
		box-shadow: 0 1px 4px rgb(0 0 0 / 0.16);
	}

	input:checked {
		background: #34c759;
	}

	input:checked::after {
		translate: 21px 0;
	}

	@media (prefers-color-scheme: dark) {
		input {
			background: rgb(120 120 128 / 0.36);
		}
		input:checked {
			background: #30d158;
		}
	}

	/* Ohne Farbe zu erkennen: ein Rand um die Spur. */
	@media (prefers-contrast: more) {
		input {
			box-shadow: inset 0 0 0 1px var(--linie);
		}
	}

	/* Gesperrt sichtbar abgeblendet, wie in den iOS-Einstellungen. Sonst sähe er aus wie ein bedienbarer, der aus ist. */
	label.gesperrt {
		cursor: default;
		color: var(--text-zweit);
	}
	input:disabled {
		opacity: 0.4;
		cursor: default;
	}

	/* Unter dem Finger wird der Griff etwas größer, beim Umspringen gleitet er mit
	   leichter Feder. Keine `linear()`-Kurve, die läuft auf iOS nicht flüssig. */
	@media (prefers-reduced-motion: no-preference) {
		input {
			transition: background-color 0.25s ease;
		}
		input::after {
			transition:
				translate 0.4s cubic-bezier(0.3, 1.3, 0.5, 1),
				scale 0.2s ease-out;
		}
		label:not(.gesperrt):active input::after {
			scale: 1.1;
		}
	}
</style>
