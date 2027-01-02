<script lang="ts">
	/**
	 * Eine Zeile in einer gruppierten Liste: Symbol, Titel, darunter der Stand,
	 * rechts ein Handgriff. Mit `href` führt die ganze Zeile weiter; der Knopf
	 * rechts bleibt ein eigenes Ziel. Ohne `href` liest VoiceOver sie in einem Zug.
	 */
	import type { Snippet } from 'svelte';
	import { slide, type SlideParams } from 'svelte/transition';
	import Symbol from './Symbol.svelte';
	import { pfad } from '#lib/pfad';
	import { fest } from '#lib/umbruch';
	import { EIN_SATZ } from '#lib/vorlesen';

	let {
		symbol,
		gefuellt = false,
		ton = 'ruhig',
		titel,
		neben,
		href,
		winkel = true,
		vorladen = true,
		wert,
		betont = false,
		gesagt,
		vorn,
		rechts,
		gleiten = { duration: 0 }
	}: {
		symbol?: string;
		gefuellt?: boolean;
		/** Farbe des Symbols. `licht` ist die gelbe Fläche. `ungewiss`: verblasst, weil das, was es zeigt, gerade niemand weiß. */
		ton?: 'ruhig' | 'offen' | 'gut' | 'licht' | 'akzent' | 'warnung' | 'ungewiss';
		titel: string;
		neben?: string | Snippet;
		href?: string;
		/** Zeigt der Verweis einen Winkel? Nicht, wo jede Zeile einer Liste weiterführt und rechts etwas anderes steht. `name`: gleich hinter dem Namen, denn rechts wird geschaltet, und nur der Name führt weiter. */
		winkel?: boolean | 'name';
		/** Holt die Seite dahinter schon, wenn die Maus nur darüberfährt? Nicht, wo sie erst Home Assistant fragt. */
		vorladen?: boolean;
		/** Kurzer Wert rechts, grau. „…“ heißt, dass es gerade geprüft wird (components/Zugang.svelte). Steht ein Zugang schon in `neben`, sagt der es. */
		wert?: string;
		/** Der Wert in der Textfarbe und fett: Das ist jetzt dran. Orange heißt in Hus „offen“. */
		betont?: boolean;
		/** Steht für das Auge nur im Symbol, etwa dass das Tor zu ist. VoiceOver liest es nach dem Titel. */
		gesagt?: string;
		/** Statt des Symbols, etwa ein Profilbild. */
		vorn?: Snippet;
		rechts?: Snippet;
		/** Klappt auf und zu, wo Zeilen kommen und gehen. */
		gleiten?: SlideParams;
	} = $props();
</script>

{#snippet kern()}
	{#if vorn}
		<span class="sy">{@render vorn()}</span>
	{:else if symbol}
		<span class="sy {ton}"><Symbol name={symbol} {gefuellt} groesse={ton === 'licht' ? '18px' : '26px'} /></span>
	{/if}
	<span class="haupt">
		<span class="titel">{#if href && winkel === 'name'}<span class="mit-winkel">{fest(titel)}<span class="am-namen"><Symbol name="winkel-rechts" groesse="0.8em" /></span></span>{:else}{fest(titel)}{/if}</span>
		{#if typeof neben === 'string'}
			{#if neben}<span class="neben">{fest(neben)}</span>{/if}
		{:else if neben}
			<span class="neben">{@render neben()}</span>
		{/if}
	</span>
	{#if gesagt}<span class="nur-vorlesen">{gesagt}</span>{/if}
	{#if wert === '…'}<span class="wert"><span aria-hidden="true">…</span>{#if typeof neben !== 'function'}<span class="nur-vorlesen">wird geprüft</span>{/if}</span>
	{:else if wert}<span class="wert" class:betont>{wert}</span>{/if}
{/snippet}

<li style:--trenner-links={symbol || vorn ? '56px' : null} transition:slide={gleiten}>
	<div class="zeile" class:mit-ziel={href}>
		{#if href}
			<a class="kern" href={pfad(href)} data-sveltekit-preload-data={vorladen ? undefined : 'false'}>{@render kern()}</a>
		{:else}
			<div class="kern" {...EIN_SATZ}>{@render kern()}</div>
		{/if}
		{@render rechts?.()}
		{#if href && winkel === true}<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>{/if}
	</div>
</li>

<style>
	.zeile {
		min-height: 60px;
		padding: 0 var(--raum-4);
	}

	.kern {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		min-height: 60px;
		padding: var(--raum-2) 0;
		color: inherit;
		text-decoration: none;
	}

	/* Die Fläche des Verweises reicht bis an den Rand, der Knopf rechts liegt darüber. */
	.mit-ziel .kern::after {
		content: '';
		position: absolute;
		inset: 0;
	}

	.mit-ziel > :global(button) {
		z-index: 1;
	}

	.kern:focus-visible {
		outline: none;
	}

	.zeile:has(.kern:focus-visible) {
		outline: 3px solid var(--akzent);
		outline-offset: -3px;
	}

	@media (hover: hover) and (pointer: fine) {
		.mit-ziel:has(.kern:hover) {
			background: color-mix(in srgb, var(--text) 4%, transparent);
		}
	}

	/* Das Zeichen ist 26 px breit und beginnt damit bei 16 px wie die Überschrift und der Text ohne Zeichen. */
	.sy {
		flex: none;
		display: grid;
		place-items: center;
		width: 30px;
		margin-left: -2px;
		color: var(--text-zweit);
	}

	.sy.offen {
		color: var(--offen);
	}
	.sy.gut {
		color: var(--schwere-behoben);
	}
	.sy.akzent {
		color: var(--akzent);
	}
	.sy.warnung {
		color: var(--schwere-kritisch);
	}
	.sy.ungewiss {
		opacity: 0.35;
	}
	.sy.licht {
		width: 28px;
		height: 28px;
		margin-left: 0;
		border-radius: var(--radius-klein);
		background: var(--licht-3);
		color: var(--auf-licht-3);
	}

	.haupt {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		line-height: 1.3;
	}

	.titel {
		font-size: var(--koerper);
	}

	/* Der Winkel liegt im Innenabstand hinter dem letzten Wort. Der bricht nie um, ein Zeichen im Text rutschte bei großer Schrift allein in die nächste Zeile. */
	.mit-winkel {
		position: relative;
		padding-right: 0.9em;
	}

	.am-namen {
		position: absolute;
		right: -0.2em;
		bottom: 0.2em;
		display: flex;
		color: var(--text-dritt);
	}

	.neben {
		font-size: var(--unterzeile);
	}

	.wert.betont {
		color: var(--text);
		font-weight: 600;
	}

	.winkel {
		display: inline-flex;
		margin-left: -4px;
	}

	/* Große Schrift, wie in app.css: Passt neben den Knopf nicht einmal das längste Wort, rückt er darunter. Der Winkel sitzt hier 4 px weiter innen. */
	.zeile {
		--winkel: calc(1em - 4px);
		flex-wrap: wrap;
		row-gap: 0;
	}

	.kern {
		flex-basis: min-content;
	}

	.zeile > :global(:not(.kern, .winkel)) {
		margin-block: var(--raum-2);
		margin-left: auto;
	}

	@container style(--ab-ax1: 1px) {
		.kern {
			--einzug: 0px;
			flex-wrap: wrap;
			row-gap: 2px;
			min-width: min(7.5em, 100%);
		}

		.kern:has(> .sy) {
			--einzug: calc(var(--kaestchen) + var(--raum-3));
		}

		.haupt {
			flex-basis: min-content;
			min-width: min(5em, 100%);
			max-width: calc(100% - var(--einzug));
		}

		.wert {
			flex: 1 1 100%;
			max-width: 100%;
			margin-left: var(--einzug);
			text-align: left;
		}
	}

	/* Ab „AX3“ steht das Zeichen am iPhone über dem Text. */
	@container style(--ab-ax3: 1px) {
		@media (max-width: 767px) {
			.kern:has(> .sy) {
				--einzug: 0px;
			}

			.sy ~ .haupt {
				flex-basis: 100%;
			}
		}
	}
</style>
