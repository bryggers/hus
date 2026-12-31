<script lang="ts" module>
	/** Welches Blatt zuletzt vorn war: Wer aus einem Zimmer zurückkommt, steht wieder auf derselben Etage. */
	let zuletzt = 0;
</script>

<script lang="ts">
	/**
	 * Das Haus als Grundriss: je Etage ein Blatt, dazu eins für draußen. Zu sehen ist eins
	 * zurzeit. Am iPhone wischt man zum nächsten, sonst wechselt es die Leiste darüber.
	 * Vergrößern lässt es sich nicht. Ist der Schirm hoch, stehen alle untereinander
	 * (components/Blatt.svelte zeichnet, lib/grundriss.ts teilt auf).
	 *
	 * Beim Wischen rollt der Browser selbst (`scroll-snap`), mit dem Schwung und dem Gummiband
	 * von iOS. Hoch und runter rollt dabei weiter die Seite, und ein Tipp öffnet den Raum.
	 */
	import { untrack } from 'svelte';
	import { on } from 'svelte/events';
	import Blatt from './Blatt.svelte';
	import Symbol from './Symbol.svelte';
	import Zugang from './Zugang.svelte';
	import { liegen_nebeneinander, liegt_vorn, will_wischen } from '#lib/blaettern';
	import { etage_kurz } from '#lib/etagen';
	import { blaetter, type Blatt as Seite } from '#lib/grundriss';
	import { auffaellig, licht_text, von_art, type Haus } from '#lib/haus';
	import { spielt } from '#lib/musik';
	import { live_holen } from '#lib/live.svelte';

	let {
		haus,
		raeume,
		von_damals = false
	}: {
		haus: Haus;
		/** Um diese Räume geht es: Dann liegt die Etage mit den meisten davon vorn, und „Jetzt“ behält seine. */
		raeume?: string[];
		/** Ein vergangener Stand (lib/rueckblick.ts): nur zum Ansehen. Ein Tipp führte zum Raum, wie er jetzt ist. */
		von_damals?: boolean;
	} = $props();

	const live = live_holen();
	const alle = $derived(blaetter(haus));
	const meiste = (l: Seite[], ids: string[]) => {
		const zahl = l.map((b) => b.zimmer.filter((x) => x.raum && ids.includes(x.raum.id)).length);
		return Math.max(0, zahl.indexOf(Math.max(...zahl)));
	};
	let gewaehlt = $state(untrack(() => (raeume ? meiste(alle, raeume) : zuletzt)));
	/** Inzwischen kann ein Blatt fehlen. */
	const vorn = $derived(Math.max(0, Math.min(gewaehlt, alle.length - 1)));
	function merken(i: number) {
		if (i === gewaehlt) return;
		gewaehlt = i;
		if (!raeume) zuletzt = i;
	}
	function zeigen(i: number) {
		if (!nebeneinander()) return merken(i);
		// Welches vorn liegt, sagt dann `gerollt`.
		const ruhig = matchMedia('(prefers-reduced-motion: reduce)').matches;
		bahn!.scrollTo({ left: stellen()[i], behavior: ruhig ? 'instant' : 'smooth' });
	}

	/* ---------- Wischen ---------- */
	let bahn: HTMLDivElement | undefined = $state();
	/** Wie weit rechts vom ersten jedes Blatt liegt. */
	const stellen = () => Array.from(bahn?.children ?? [], (b) => (b as HTMLElement).offsetLeft - (bahn!.children[0] as HTMLElement).offsetLeft);
	/** Ob man hier wischt, entscheidet das CSS unten. */
	const nebeneinander = () => liegen_nebeneinander(stellen());
	/** So breit war der Schirm, als das Blatt zuletzt an seinen Platz kam. */
	let breit = 0;
	function gerollt() {
		// Dreht jemand das Telefon, rollt der Browser von selbst, ehe das richtige Blatt wieder vorn liegt.
		if (bahn!.clientWidth === breit && nebeneinander()) merken(liegt_vorn(stellen(), bahn!.scrollLeft));
	}
	let finger = { x: 0, y: 0 };
	const aufgesetzt = ({ touches: [t] }: TouchEvent) => void (finger = { x: t.clientX, y: t.clientY });
	/** Solange er wischt, erfährt das Herunterziehen nichts von ihm. */
	function wischt(e: TouchEvent) {
		if (nebeneinander() && will_wischen(e.touches[0].clientX - finger.x, e.touches[0].clientY - finger.y)) e.stopPropagation();
	}
	/** Wer aus einem Zimmer kommt, steht wieder auf derselben Etage. Dreht jemand das Telefon oder kommt ein Blatt dazu, bleibt sie auch. */
	function anlegen(hier: HTMLDivElement) {
		// Schon gewischt oder getippt, ehe Svelte da war: Dann gilt, was vorn liegt, und der Finger liegt vielleicht noch auf.
		const schon = nebeneinander() && (getippt || hier.scrollLeft > 0);
		getippt = false;
		breit = schon ? hier.clientWidth : 0;
		if (schon) gerollt();
		function hin() {
			// Nur, wenn der Schirm anders ist. Sonst risse es dem Finger das Blatt weg.
			if (hier.clientWidth === breit) return;
			breit = hier.clientWidth;
			if (nebeneinander()) hier.scrollLeft = stellen()[vorn];
		}
		const beobachter = new ResizeObserver(hin);
		hin();
		beobachter.observe(hier);
		const ab = [on(hier, 'touchstart', aufgesetzt, { passive: true }), on(hier, 'touchmove', wischt, { passive: true })];
		return () => (beobachter.disconnect(), ab.forEach((f) => f()));
	}
	/** Für sich: Wird der Plan neu gebaut, etwa weil die Solaranlage ausfällt, sind es andere Blätter, aber gleich viele, und das unter dem Finger bleibt. */
	const wie_viele = $derived(alle.length);
	$effect(() => {
		void wie_viele;
		if (bahn) return untrack(() => anlegen(bahn!));
	});
	let getippt = false;
	/** Ab hier übernimmt Svelte die Klicks aus app.html. Die Etage kann inzwischen fehlen. */
	function wunsch_uebernehmen(leiste: HTMLDivElement) {
		leiste.onclick = null;
		const i = alle.findIndex((b) => b.id === leiste.dataset.wunsch);
		delete leiste.dataset.wunsch;
		if (i < 0) return;
		merken(i);
		getippt = true;
	}
	/** Blätter, auf denen das Licht schon gerechnet ist: erst das vorn, dann eins nach dem anderen, damit nichts stockt. Manche kommen später, etwa wenn Home Assistant erst jetzt da ist. */
	let beleuchtet = $state.raw<string[]>([]);
	$effect(() => {
		const dunkel = alle.map((b) => b.id).filter((id) => !beleuchtet.includes(id));
		if (!dunkel.length) return;
		const vorne = alle[vorn].id;
		if (dunkel.includes(vorne)) return void (beleuchtet = [...beleuchtet, vorne]);
		const uhr = setTimeout(() => (beleuchtet = [...beleuchtet, dunkel[0]]), 120);
		return () => clearTimeout(uhr);
	});

	/** Was auf einem Blatt los ist: Offenes zuerst, dann, ob Licht brennt. Wie viele es sind, sieht man, sobald es vorn liegt. */
	function kurz(b: Seite) {
		const da = new Set(b.zimmer.map((x) => x.raum?.id));
		const auf = auffaellig(haus).filter((g) => da.has(g.raum ?? ''));
		const lampen = von_art(haus, 'licht').filter((g) => da.has(g.raum ?? ''));
		return { musik: live.sicher && !von_damals && von_art(haus, 'homepod').some((g) => da.has(g.raum ?? '') && spielt(haus, g)), offen: auf.length, licht: licht_text(lampen) };
	}
	/** Dasselbe für VoiceOver, in einem Zug. Neben Offenem ist das Licht sonst nur eine Birne. */
	function satz(b: Seite) {
		const k = kurz(b);
		return [b.name, k.offen && (von_damals || live.geprueft ? `${k.offen} offen` : 'wird geprüft'), k.licht, k.musik && 'Musik läuft'].filter(Boolean).join(', ');
	}
</script>

{#snippet stand(b: Seite)}
	{@const k = kurz(b)}
	<span class="los" aria-hidden="true">
		{#if k.offen}{#if von_damals || live.geprueft}<span class="offen">{k.offen} offen</span>{:else}<Zugang kurz>{k.offen} offen</Zugang>{/if}{/if}
		{#if !k.offen}{#if k.licht}<span>{k.licht}</span>{/if}{:else if k.licht === 'Licht an'}<Symbol name="licht" gefuellt groesse="1.15em" />{/if}
	</span>
{/snippet}

{#if alle.length}
	<nav class="haus" aria-label="Grundriss">
		{#if alle.length > 1}
			<div class="etagen">
				<div class="segmente" data-etagen use:wunsch_uebernehmen role="group" aria-label="Etage" style:--anzahl={alle.length}>
					{#each alle as b, i (b.id)}
						<button type="button" value={b.id} aria-pressed={vorn === i} aria-label={satz(b)} onclick={() => zeigen(i)}><b aria-hidden="true">{etage_kurz(b.name, alle.length)}</b>{@render stand(b)}</button>
					{/each}
				</div>
			</div>
		{/if}
		<div class="blaetter" bind:this={bahn} onscroll={gerollt}>
			{#each alle as b, i (b.id)}
				<section aria-label={b.name} class:vorn={vorn === i}>
					<h2 aria-label={satz(b)}><b aria-hidden="true">{b.name}</b>{@render stand(b)}</h2>
					<Blatt blatt={b} {haus} mit_licht={beleuchtet.includes(b.id)} ohne_ziel={von_damals} musik_aktuell={live.sicher && !von_damals} ungewiss={!von_damals && !live.geprueft} />
				</section>
			{/each}
		</div>
		{#if alle.length > 1}
			<!-- Bei drei Blättern weiß man, wo man ist. Danach nicht mehr. -->
			{#if alle.length > 3}<p class="wo" aria-hidden="true">{alle[vorn].name}</p>{/if}
			<div class="punkte" data-etagen use:wunsch_uebernehmen role="group" aria-label="Etage">
				{#each alle as b, i (b.id)}<button type="button" value={b.id} aria-pressed={vorn === i} aria-label={satz(b)} onclick={() => zeigen(i)}></button>{/each}
			</div>
		{/if}
	</nav>
{/if}

<style>
	.haus {
		width: 100%;
		margin: 0 0 var(--raum-4);
		/* Hoch und runter rollt die Seite, sonst bewegt ein Finger hier nichts. */
		touch-action: pan-y;
	}

	.segmente {
		margin: 0 0 var(--raum-3);
	}

	.etagen {
		container: etagen / inline-size;
	}

	/* Mit großer Systemschrift wächst die Leiste nur, bis „Obergeschoss“ gerade noch hineinpasst. */
	.segmente button {
		--je: calc(100cqi / var(--anzahl));
		flex-direction: column;
		min-height: 44px;
		padding: 0 2px;
		font-size: min(var(--unterzeile), calc((var(--je) - 10px) / 6.9));
		line-height: 1.2;
	}

	.segmente b {
		max-width: 100%;
		overflow: hidden;
		font-weight: inherit;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.segmente .los {
		/* `rem`: Das Feld ist selbst schon kleiner, sonst wären es 10,5 px. */
		font-size: min(0.7rem, calc(var(--je) / 8));
	}

	h2 b {
		font-weight: 600;
	}

	.los {
		display: inline-flex;
		align-items: center;
		gap: 0.4em;
		min-height: 1.3em;
		font-size: var(--bildunterschrift);
		font-weight: 400;
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	.offen {
		font-weight: 600;
		color: var(--offen);
	}

	/* Alle an derselben Stelle, zu sehen ist eins. Verborgen heißt auch: nicht antippbar, nicht im Fokus, nicht vorgelesen.
	   Und zwar sofort: Blendet die alte Etage noch aus, gehört der Tipp schon der neuen. */
	.blaetter {
		display: grid;
	}

	section {
		grid-area: 1 / 1;
		min-width: 0;
		opacity: 0;
		visibility: hidden;
		--bewegung: paused;
		pointer-events: none;
		transition:
			opacity 0.2s ease,
			visibility 0s 0.2s;
	}

	section.vorn {
		opacity: 1;
		visibility: visible;
		--bewegung: running;
		pointer-events: auto;
		transition-delay: 0s;
	}

	@media (prefers-reduced-motion: reduce) {
		section {
			transition: none;
		}
	}

	.punkte,
	.wo {
		display: none;
	}

	/* iPhone, auch quer: Die Blätter liegen nebeneinander, und man wischt. Mit einer Maus geht das nicht, dort bleibt die Leiste, am iPad auch. Hochkant ist kein iPhone breiter als 440 px. */
	@media (pointer: coarse) and (max-width: 499.98px), (pointer: coarse) and (max-height: 499.98px) {
		.haus {
			margin-bottom: var(--raum-2);
			touch-action: pan-x pan-y;
		}

		.etagen {
			display: none;
		}

		.blaetter {
			display: flex;
			gap: var(--raum-4);
			/* Was etwas über den Plan ragt, soll nicht abgeschnitten sein. */
			margin-block: calc(-1 * var(--raum-2));
			padding-block: var(--raum-2);
			overflow: auto hidden;
			scroll-snap-type: x mandatory;
			overscroll-behavior-x: contain;
			scrollbar-width: none;
		}

		.blaetter::-webkit-scrollbar {
			display: none;
		}

		section {
			flex: 0 0 100%;
			opacity: 1;
			visibility: visible;
			pointer-events: auto;
			scroll-snap-align: center;
			/* Mit Schwung geht es auch nur eins weiter. */
			scroll-snap-stop: always;
			transition: none;
		}

		/* Wie der Seitenanzeiger von iOS, nah am Plan: Abends liegt gleich darunter die Leiste. Zwei negative Ränder zählen nicht zusammen, der größere gilt, also steckt die Luft der Blätter mit darin. */
		.punkte {
			display: flex;
			justify-content: center;
			margin-top: calc(-1 * var(--raum-2) - 4px);
		}

		.wo {
			display: block;
			margin: 0 0 var(--raum-1);
			font-size: var(--fussnote);
			text-align: center;
			color: var(--text-zweit);
		}

		.punkte button {
			display: grid;
			place-items: center;
			width: 24px;
			height: 24px;
			padding: 0;
			border: 0;
			background: none;
			-webkit-tap-highlight-color: transparent;
		}

		.punkte button::before {
			content: '';
			width: 7px;
			height: 7px;
			border-radius: 50%;
			background: var(--text);
			opacity: 0.3;
			transition: opacity 0.2s ease;
		}

		.punkte button[aria-pressed='true']::before {
			opacity: 1;
		}
	}

	/* Hochkant kommt das nächste vom Rand des Schirms und nicht aus dem Nichts davor. */
	@media (pointer: coarse) and (max-width: 499.98px) {
		.blaetter {
			/* So breit wie der Schirm: Vom Nachbarn ragte sonst ein Rollladen herein. */
			gap: calc(var(--links) + var(--rechts));
			margin-inline: calc(-1 * var(--links)) calc(-1 * var(--rechts));
			padding-inline: var(--links) var(--rechts);
		}
	}

	h2 {
		display: none;
		align-items: baseline;
		justify-content: space-between;
		padding: 0 0 var(--raum-2);
		font-size: var(--kopfzeile);
	}

	/* Hoher Schirm mit zwei Spalten, etwa ein iPad hochkant: alle untereinander, da ist der Platz. */
	@media (min-width: 768px) and (min-height: 1000px) {
		.etagen {
			display: none;
		}

		h2 {
			display: flex;
		}

		.blaetter {
			gap: var(--raum-5);
		}

		section {
			grid-area: auto;
			opacity: 1;
			visibility: visible;
			--bewegung: running;
			pointer-events: auto;
		}
	}
</style>
