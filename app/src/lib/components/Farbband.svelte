<script lang="ts">
	/**
	 * Ein Band, auf dem man eine Farbe oder einen Weißton aussucht oder Lamellen stellt: Ein Tipp wählt, und wer seitlich zieht, dem folgt
	 * der Griff. Nach unten zieht der Finger auch hier das Blatt zu. Die Lage zählt von 0 (links) bis 1. `null`: Hier gilt gerade keine,
	 * etwa der Weißton, solange die Lampe bunt leuchtet.
	 */
	import { onMount } from 'svelte';
	import { am_band } from '#lib/band';
	import { zug as ziehen } from '#lib/zug';

	let {
		name,
		lage,
		sagt,
		verlauf,
		farbe,
		ohne = 'nicht gewählt',
		takt = 450,
		zug = $bindable(null),
		frei = () => true,
		beginnen,
		stellen,
		abbrechen
	}: {
		name: string;
		lage: number | null;
		/** Für VoiceOver, was an dieser Lage steht. */
		sagt: (lage: number) => string;
		verlauf: string;
		farbe: (lage: number) => string;
		/** Für VoiceOver, wenn gerade keine gilt. */
		ohne?: string;
		/** So oft geht beim Ziehen etwas hinaus, Millisekunden. `Infinity`: erst beim Loslassen. */
		takt?: number;
		/** Solange der Finger zieht: die Lage darunter. */
		zug?: number | null;
		/** Meint der Finger, der hier aufsetzt, das Band? */
		frei?: (e: PointerEvent) => boolean;
		stellen: (lage: number) => void;
		/** Der Finger zieht jetzt, und: Mitten darin abgebrochen, es soll wieder sein wie davor. */
		beginnen?: () => void;
		abbrechen?: () => void;
	} = $props();

	let el: HTMLDivElement | undefined = $state();
	const jetzt = $derived(zug ?? lage);
	/** Halb so breit ist der Griff samt Rand: Ganz am Ende steht er noch auf dem Band. */
	const RAND = 20;
	/** Wo der Finger ist. Der Zug (lib/zug.ts) zählt erst, sobald er greift, der Griff soll aber genau unter dem Finger sein. */
	let x = 0;
	const merken = (e: PointerEvent) => void (x = e.clientX);
	function hier(): number {
		const r = el!.getBoundingClientRect();
		return Math.min(1, Math.max(0, (x - r.left - RAND) / (r.width - 2 * RAND)));
	}

	onMount(() =>
		ziehen(el!, {
			achse: 'x',
			abbrechbar: true,
			aufgesetzt: (e) => (frei(e) ? {} : null),
			unserer: () => true,
			...am_band({ takt, hier, zeigen: (lage) => void (zug = lage), stellen: (lage) => stellen(lage), beginnen: () => beginnen?.(), abbrechen: () => abbrechen?.() })
		})
	);

	function taste(e: KeyboardEvent) {
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		const schritt = { ArrowRight: 0.03, ArrowUp: 0.03, ArrowLeft: -0.03, ArrowDown: -0.03, PageUp: 0.15, PageDown: -0.15 }[e.key];
		const neu = e.key === 'Home' ? 0 : e.key === 'End' ? 1 : schritt !== undefined ? Math.min(1, Math.max(0, (lage ?? 0.5) + schritt)) : null;
		if (neu === null) return;
		stellen(neu);
		e.preventDefault();
	}
</script>

<div
	bind:this={el}
	class="band-farbe"
	role="slider"
	tabindex="0"
	aria-label={name}
	aria-valuemin="0"
	aria-valuemax="100"
	aria-valuenow={Math.round((jetzt ?? 0) * 100)}
	aria-valuetext={jetzt === null ? ohne : sagt(jetzt)}
	style:background-image={verlauf}
	onpointerdown={merken}
	onpointermove={merken}
	onpointerup={merken}
	onkeydown={taste}
>
	{#if jetzt !== null}<span class="griff" class:zieht={zug !== null} style:--an={jetzt} style:background-color={farbe(jetzt)}></span>{/if}
</div>

<style>
	.band-farbe {
		position: relative;
		height: 40px;
		border-radius: 20px;
		box-shadow: inset 0 0 0 0.5px rgb(0 0 0 / 0.12);
		cursor: pointer;
		/* Mit `none` gehörte ihm auch der Zug nach unten, und das Blatt ginge hier nicht zu (lib/zug.ts). */
		touch-action: pan-y;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		-webkit-tap-highlight-color: transparent;
	}

	/* Zu treffen ist es auch knapp daneben. */
	.band-farbe::before {
		content: '';
		position: absolute;
		inset: -4px 0;
	}

	.griff {
		position: absolute;
		top: 3px;
		left: calc(3px + var(--an) * (100% - 40px));
		width: 34px;
		height: 34px;
		border: 3px solid #fff;
		border-radius: 50%;
		box-shadow: 0 1px 6px rgb(0 0 0 / 0.45);
	}

	@media (prefers-reduced-motion: no-preference) {
		.griff:not(.zieht) {
			transition: left 0.2s ease-out;
		}
	}
</style>
