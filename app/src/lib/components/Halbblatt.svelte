<script lang="ts">
	/**
	 * Ein kleines Blatt, das frei lässt, worum es geht: Es bleibt unten, auch am iPad und am Mac, und dunkelt nichts ab. So sieht man auf
	 * dem Plan darüber, was sich ändert. Bewegung, Zug mit dem Finger, Escape und Zurückwischen kommen aus denselben Bausteinen wie bei
	 * Formblatt.svelte. Zu sichern gibt es hier nichts, alles gilt sofort.
	 */
	import { onMount, tick, untrack, type Snippet } from 'svelte';
	import { blattzug } from '#lib/blattzug';
	import { Auftritt, BLATT, schliessbar } from '#lib/dialog';

	let {
		offen,
		titel,
		children,
		daneben,
		frei,
		onschliessen,
		onweg
	}: {
		offen: boolean;
		titel: string;
		children: Snippet;
		/** Ein Tipp neben das Blatt. `true`: Er galt etwas dort, und es bleibt offen. */
		daneben?: (e: MouseEvent) => boolean;
		/** Was darüber zu sehen bleiben soll. Verdeckt es die Leiste oben oder das Blatt, rückt die Seite. */
		frei?: () => DOMRect | null | undefined;
		onschliessen: () => void;
		/** Ist hinausgefahren und zu. */
		onweg?: () => void;
	} = $props();

	let dialog: HTMLDialogElement | undefined = $state();
	let grund: HTMLDivElement | undefined = $state();
	let blatt: HTMLDivElement | undefined = $state();
	let inhalt: HTMLDivElement | undefined = $state();

	let a: Auftritt | undefined;
	const auftritt = () => (a ??= new Auftritt(dialog!, blatt!, grund!));

	$effect(() => {
		if (!dialog || !blatt || !grund) return;
		if (offen) untrack(herein);
		else if (dialog.open) untrack(() => void hinaus());
	});

	function herein() {
		const neu = !dialog!.open;
		auftritt().herein();
		if (!neu) return;
		inhalt?.scrollTo(0, 0);
		freihalten();
	}
	/** Steht jetzt etwas anderes darin, ist es vielleicht höher und verdeckt es wieder. */
	$effect(() => {
		void titel;
		if (untrack(() => offen && !!dialog?.open)) void tick().then(freihalten);
	});
	/** So viel Luft bleibt zwischen dem, was frei bleiben soll, und dem Blatt. */
	const LUFT = 10;
	function freihalten() {
		const r = frei?.();
		if (!r) return;
		const oben = document.querySelector('main > .leiste')?.getBoundingClientRect().bottom ?? 0;
		const unten = blatt!.getBoundingClientRect().top - auftritt().lauf.lage - LUFT;
		// Passt nicht beides, geht der obere Rand vor.
		const weg = r.top < oben ? r.top - oben : Math.min(Math.max(0, r.bottom - unten), r.top - oben);
		if (Math.abs(weg) > 1) window.scrollBy({ top: weg, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
	}
	async function hinaus() {
		if (await auftritt().hinaus()) onweg?.();
	}
	const weg = () => void (offen && onschliessen());
	function zu() {
		if (!blatt || dialog?.open) return;
		auftritt().aufraeumen();
		if (offen) onschliessen();
	}

	/** „Rückgängig“ von eben ist neben einem kurzen Blatt noch zu sehen, nimmt dort aber selbst keinen Finger an. */
	function zurueckgenommen({ clientX: x, clientY: y }: MouseEvent): boolean {
		const knopf = [...document.querySelectorAll<HTMLElement>('.hinweis button')].find((k) => {
			const r = k.getBoundingClientRect();
			return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
		});
		knopf?.click();
		return !!knopf;
	}
	/** Vor `schliessbar`: Gilt der Tipp etwas auf der Seite dahinter, schließt er nicht. Fährt es schon hinaus, holte er es sonst wieder herein. */
	function klick(e: MouseEvent) {
		if (e.target === dialog && (!offen || zurueckgenommen(e) || daneben?.(e))) e.stopImmediatePropagation();
	}

	function zurueck(tempo: number) {
		auftritt().geht = false;
		blatt!.inert = false;
		void auftritt().lauf.fahren(0, { feder: BLATT, tempo });
	}
	async function hinausziehen(tempo: number) {
		if (await auftritt().raus(tempo)) weg();
	}
	onMount(() => {
		dialog!.addEventListener('click', klick, true);
		const loesen = blattzug({
			knoten: dialog!,
			blatt: blatt!,
			inhalt: inhalt!,
			lauf: auftritt().lauf,
			zu: 1,
			platz: () => 24,
			weit: () => auftritt().aus(),
			zaeh: () => false,
			offen: () => offen,
			hinausziehen: (tempo) => void hinausziehen(tempo),
			zurueck,
			weiter_hinaus: () => void hinaus()
		});
		return () => {
			loesen();
			a?.lauf.halt();
		};
	});
</script>

<dialog bind:this={dialog} data-offen={offen || undefined} use:schliessbar={weg} onclose={zu} aria-label={titel}>
	<div class="grund" bind:this={grund} aria-hidden="true"></div>
	<div class="blatt" bind:this={blatt}>
		<header>
			<span class="griff" aria-hidden="true"></span>
			<h2>{titel}</h2>
			<button type="button" class="fertig" onclick={weg}>Fertig</button>
		</header>
		<div class="inhalt" bind:this={inhalt}>{@render children()}</div>
	</div>
</dialog>

<style>
	dialog {
		position: fixed;
		inset: 0;
		width: 100%;
		height: 100%;
		max-width: none;
		max-height: none;
		margin: 0;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--text);
		overflow: clip;
		touch-action: pinch-zoom;
	}

	dialog::backdrop {
		background: transparent;
	}

	/* Nur ein Verlauf unter dem Blatt, damit es sich von der Seite abhebt. */
	.grund {
		position: absolute;
		inset: auto 0 0;
		height: 60%;
		background: linear-gradient(to bottom, transparent, rgb(0 0 0 / 0.28));
		pointer-events: none;
	}

	/* Schwebt wie die kleinen Formblätter 8 px vom Rand, aber deckend: Die Seite dahinter ist nicht abgedunkelt, und ihre Schrift schiene durch. */
	.blatt {
		--unten: var(--raum-2);
		position: absolute;
		left: max(var(--raum-2), env(safe-area-inset-left));
		right: max(var(--raum-2), env(safe-area-inset-right));
		bottom: var(--unten);
		display: flex;
		flex-direction: column;
		max-height: calc(100dvh - max(10px, env(safe-area-inset-top)) - var(--unten));
		border-radius: var(--radius-gross);
		background: var(--flaeche-tief);
		box-shadow: 0 0 0 0.5px var(--glas-kante), 0 6px 30px rgb(0 0 0 / 0.22);
		overflow: hidden;
		will-change: transform;
	}

	header {
		position: relative;
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-3);
		min-height: 56px;
		padding: var(--raum-3) var(--raum-3) var(--raum-1) calc(var(--raum-4) + var(--raum-4));
		font-size: clamp(17px, 1em - 2px, 20px);
		touch-action: pinch-zoom;
		user-select: none;
		-webkit-user-select: none;
	}

	.griff {
		position: absolute;
		top: 5px;
		left: 50%;
		width: 36px;
		height: 5px;
		margin-left: -18px;
		border-radius: var(--radius-rund);
		background: var(--linie-stark);
	}

	h2 {
		min-width: 0;
		margin: 0;
		font-size: calc(1em + 5px);
		font-weight: 700;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.fertig {
		flex: none;
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-4);
		border: 0;
		border-radius: var(--radius-rund);
		background: var(--linse);
		color: var(--text);
		font-size: 1em;
		font-weight: 500;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.fertig:active {
		opacity: 0.6;
	}

	.inhalt {
		flex: 0 1 auto;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: var(--raum-2) var(--raum-4) calc(var(--raum-5) + max(0px, env(safe-area-inset-bottom) - var(--raum-2)));
	}

	.blatt:global(.kommt) > .inhalt {
		overflow-y: hidden;
	}

	@media (min-width: 768px) {
		.blatt {
			left: calc(50% + var(--seitenleiste-platz, 0px) / 2);
			right: auto;
			--unten: var(--raum-5);
			width: min(30rem, calc(100% - var(--seitenleiste-platz, 0px) - 48px));
			transform: translateX(-50%);
		}

		.inhalt {
			padding-bottom: var(--raum-5);
		}

		.griff {
			display: none;
		}
	}

	/* Dunkel liegt die Seite auf Schwarz: Das Blatt liegt eine Stufe höher, die Karten darin noch eine. */
	@media (prefers-color-scheme: dark) {
		.blatt {
			--flaeche-tief: #1c1c1e;
			--flaeche: #2c2c2e;
			--flaeche-hoch: #3a3a3c;
			--linie-stark: #48484a;
		}

		.grund {
			background: linear-gradient(to bottom, transparent, rgb(0 0 0 / 0.5));
		}
	}
</style>
