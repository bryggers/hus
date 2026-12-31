<script lang="ts">
	/**
	 * Ein Schieber fürs Licht: Ein Tipp schaltet, seitlich wischen dimmt, die
	 * Füllung ist die Helligkeit. Gezählt wird vom Aufsetzpunkt aus, damit es
	 * beim Antippen nicht springt. Tastatur: Pfeile dimmen, Leertaste
	 * schaltet. VoiceOver kennt einen Regler nur zum Verstellen, dass ein
	 * Doppeltipp schaltet, sagt ihm `aria-description`.
	 *
	 * Rechts kann ein Knopf stehen. Wer auf ihm zu wischen anfängt, dimmt auch:
	 * Der Finger zieht am Ganzen, getippt wird auf das, was darin liegt.
	 */
	import { onMount, type Snippet } from 'svelte';
	import Symbol from './Symbol.svelte';
	import { griff } from '#lib/griff';
	import { spuerbar, tick } from '#lib/haptik';
	import { zug as ziehen } from '#lib/zug';

	let {
		name,
		symbol,
		wert,
		dimmbar,
		weg,
		sagt,
		fehlen = 0,
		ecke = false,
		takt = 450,
		beginnen,
		fertig,
		abbrechen,
		nachher = (w) => w,
		stellen,
		schalten,
		rechts
	}: {
		name: string;
		symbol?: string;
		/** Prozent, 0 ist aus. */
		wert: number;
		dimmbar: boolean;
		/** Meldet sich nicht. */
		weg: boolean;
		/** Statt der Prozente, etwa wenn eine Lampe nicht sagt, wie hell sie ist. */
		sagt?: string;
		/** So viele der Lampen dahinter melden sich nicht. */
		fehlen?: number;
		/** Die Kachel einer Ecke: höher, ohne Symbol, und rechts bleibt Platz für ihren Knopf. */
		ecke?: boolean;
		/** Schon beim Ziehen heller und dunkler, aber nicht öfter, als ein Funknetz verträgt. Millisekunden. */
		takt?: number;
		/** Der Finger zieht jetzt, und danach: Er hat losgelassen. */
		beginnen?: () => void;
		fertig?: () => void;
		/** Mitten darin abgebrochen, etwa vom System oder mit einem zweiten Finger: Es soll wieder sein wie davor. */
		abbrechen?: () => void;
		/** Welche Zahl dasteht, während der Finger bei `wert` ist. */
		nachher?: (wert: number) => number;
		stellen: (wert: number) => void;
		schalten: () => void;
		/** Ein Knopf darin, der etwas anderes tut. */
		rechts?: Snippet;
	} = $props();

	let el: HTMLDivElement | undefined = $state();
	/** Solange der Finger zieht: der Wert darunter. */
	let zug = $state<number | null>(null);

	const jetzt = $derived(zug ?? wert);
	const an = $derived(jetzt > 0);
	const text = $derived(weg ? 'meldet sich nicht' : !an ? 'aus' : !dimmbar ? 'an' : zug !== null ? `${nachher(zug)}\u00a0%` : (sagt ?? `${wert}\u00a0%`));
	const dazu = $derived(fehlen && !weg ? `${fehlen}\u00a0${fehlen > 1 ? 'fehlen' : 'fehlt'}` : '');

	const grenzen = (w: number) => Math.round(Math.min(100, Math.max(0, w)));

	/** Wo der Finger ist. Der Zug (lib/zug.ts) zählt erst, sobald er greift: Ein schneller Wisch verlöre so ein ganzes Stück. */
	let x = 0;
	const merken = (e: PointerEvent) => void (x = e.clientX);

	onMount(() => {
		let [x0, von, gesendet] = [0, 0, 0];
		const hier = () => grenzen(von + ((x - x0) / el!.clientWidth) * 100);
		return ziehen(el!, {
			achse: 'x',
			abbrechbar: true,
			aufgesetzt: (e) => ((x0 = e.clientX), weg ? null : { schwelle: 8 }),
			unserer: () => dimmbar,
			greift() {
				von = wert;
				// Der erste Zwischenwert wartet auch: Eine Zurück-Geste vom Rand fängt genauso an wie ein Wischen.
				gesendet = Date.now();
				beginnen?.();
				zug = hier();
			},
			bewegt() {
				zug = hier();
				if (Date.now() - gesendet <= takt || !zug) return;
				gesendet = Date.now();
				stellen(zug);
			},
			los() {
				const w = hier();
				stellen(w);
				if (w === 0 || w === 100) tick();
				zug = null;
				fertig?.();
			},
			nichts() {
				if (zug === null) return;
				zug = null;
				abbrechen?.();
			}
		});
	});

	function taste(e: KeyboardEvent) {
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		const schritt = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 20, PageDown: -20 }[e.key];
		if (e.key === 'Enter' || e.key === ' ') !weg && schalten();
		else if (weg) return;
		else if (dimmbar && schritt) stellen(grenzen(wert + schritt));
		else if (dimmbar && e.key === 'Home') stellen(1);
		else if (dimmbar && e.key === 'End') stellen(100);
		else return;
		e.preventDefault();
	}
	const gesprochen = $derived([text.replace('%', 'Prozent'), dazu && `${fehlen} ${fehlen > 1 ? 'melden' : 'meldet'} sich nicht`].filter(Boolean).join(', '));
	const rolle = $derived(
		dimmbar
			? { role: 'slider', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': jetzt, 'aria-valuetext': gesprochen, 'aria-description': weg ? undefined : `Doppeltippen schaltet ${an ? 'aus' : 'ein'}` }
			: { role: 'switch', 'aria-checked': an }
	);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div bind:this={el} class="schieber" class:ecke class:an class:weg class:zieht={zug !== null} onpointermove={merken} onpointerup={merken}>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="flaeche" use:spuerbar use:griff={wert ? 'aus' : 'an'} {...rolle} tabindex="0" aria-label={name} aria-disabled={weg} onclick={() => weg || schalten()} onkeydown={taste}>
		<span class="fuellung" style:width="{an ? (dimmbar ? jetzt : 100) : 0}%"></span>
		{#if symbol}<span class="symbol"><Symbol name={symbol} groesse="25px" /></span>{/if}
		<span class="worte"><span class="name">{name}</span><span class="text">{text}{#if dazu}<span class="dazu">, {dazu}</span>{/if}</span></span>
	</div>
	{@render rechts?.()}
</div>

<style>
	.schieber {
		position: relative;
		display: grid;
		min-width: 0;
		border-radius: var(--radius);
		touch-action: pan-y;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		-webkit-tap-highlight-color: transparent;
	}

	.flaeche {
		position: relative;
		display: flex;
		align-items: center;
		gap: 9px;
		min-width: 0;
		min-height: 56px;
		padding: 6px var(--schieber-rechts, 10px) 6px var(--schieber-links, 14px);
		border-radius: inherit;
		background: var(--flaeche);
		overflow: hidden;
		cursor: pointer;
	}

	.an .flaeche {
		background: var(--leiste-leer);
	}

	.fuellung {
		position: absolute;
		inset: 0 auto 0 0;
		background: var(--leiste);
		transition: width 0.28s ease-out;
	}

	.zieht .fuellung {
		transition: none;
	}

	.symbol,
	.worte {
		position: relative;
	}

	.symbol {
		display: inline-flex;
		flex: none;
		color: var(--text-zweit);
	}

	.an .symbol {
		color: var(--text);
	}

	.worte {
		min-width: 0;
		display: flex;
		flex-direction: column;
		line-height: 1.22;
	}

	.name {
		font-size: var(--unterzeile);
		font-weight: 600;
		letter-spacing: -0.01em;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.text {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	.an .text {
		color: var(--auf-licht-1-zweit);
	}

	/* Die Kachel einer Ecke. Die Zahl ist hier die Hauptsache. */
	.ecke .flaeche {
		min-height: 64px;
		padding: 6px 56px 6px var(--raum-4);
	}

	.ecke .name {
		font-size: var(--hinweis);
	}

	.ecke .text {
		font-size: calc(1em + 2px);
		font-weight: 600;
	}

	.ecke.an .text {
		color: var(--text);
	}

	.ecke .dazu {
		font-size: var(--fussnote);
		font-weight: 400;
	}

	/* Bei großer Schrift bricht der Name um, statt gekürzt zu werden. */
	@container style(--ab-ax1: 1px) {
		.name {
			white-space: normal;
			overflow-wrap: break-word;
		}
	}

	.weg .flaeche {
		cursor: default;
	}

	.weg .symbol,
	.weg .name {
		opacity: 0.55;
	}

	@media (prefers-color-scheme: dark) {
		/* Auf der gefüllten Leiste reicht das gedämpfte Gelb nicht. */
		.an .text {
			color: var(--text);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.fuellung {
			transition: none;
		}
	}
</style>
