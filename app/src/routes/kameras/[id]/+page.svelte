<script lang="ts">
	/**
	 * Eine Kamera auf dem ganzen Schirm. Bis das Livebild da ist, kommt jede Sekunde ein
	 * Standbild: Home Assistant braucht zum Anfangen bis zu zehn Sekunden. Kann der Browser den
	 * Film nicht oder kommt er nicht, geht es mit Standbildern weiter. Unten die anderen Kameras.
	 * Wer aus der Mitteilung „Person im Garten“ kommt, sieht zuerst die Bilder von diesem Moment: Live ist sie meist schon weg.
	 */
	import { onMount, untrack } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { afterNavigate, goto } from '$app/navigation';
	import Kameraaus from '#lib/components/Kameraaus.svelte';
	import Kamerabild from '#lib/components/Kamerabild.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { film_zeigen } from '#lib/film';
	import { von_art } from '#lib/haus';
	import { live_holen } from '#lib/live.svelte';
	import { ohne_basis, pfad } from '#lib/pfad';
	import { zurueck_per_knopf } from '#lib/uebergang';
	import { um_uhrzeit, uhrzeit } from '#lib/zeit';

	let { data } = $props();
	const live = live_holen();
	const rolle = $derived(data.benutzer?.rolle ?? 'kind');
	const g = $derived(live.haus.geraete[data.id]);
	const an = $derived(!!g?.an && !g.weg);
	/** Als eigener Wert: Das Haus ändert sich jede Sekunde irgendwo, und jedes Mal finge der Film neu an. */
	const verbunden = $derived(live.haus.leitung === 'ja');
	const alle = $derived(von_art(live.haus, 'kamera'));

	let stand = $state('');
	/** Was über dem Film steht, „live“ oder „vor 9 s“. `null`: Zu sehen sind Standbilder. */
	let film = $state<string | null>(null);

	/* ---------- Der Moment aus der Mitteilung ---------- */
	/** Die Bilder davon, `null`, solange sie unterwegs sind. Ist keins mehr da, gibt es nur das von jetzt. */
	let bilder = $state.raw<string[] | null>([]);
	let live_gewaehlt = $state(false);
	const moment = $derived(data.um !== null && !live_gewaehlt && bilder?.length !== 0);
	let nr = $state(0);
	$effect(() => {
		const { id, um } = data;
		live_gewaehlt = false;
		nr = 0;
		bilder = um === null ? [] : null;
		if (um === null) return;
		const ende = new AbortController();
		let adressen: string[] = [];
		const holen = async (i: number) => {
			const r = await fetch(pfad(`/kameras/${encodeURIComponent(id)}/moment/${um}/${i}`), { signal: ende.signal });
			return r.ok ? URL.createObjectURL(await r.blob()) : null;
		};
		void Promise.all([0, 1, 2].map((i) => holen(i).catch(() => null))).then((l) => {
			adressen = l.flatMap((x) => x ?? []);
			if (!ende.signal.aborted) bilder = adressen;
			else adressen.forEach(URL.revokeObjectURL);
		});
		return () => {
			ende.abort();
			adressen.forEach(URL.revokeObjectURL);
		};
	});
	/** Nacheinander, immer wieder: So sieht man auch, wohin sie geht. */
	$effect(() => {
		if (!moment || !vorn || (bilder?.length ?? 0) < 2 || prefersReducedMotion.current) return;
		const takt = setInterval(() => (nr = (nr + 1) % bilder!.length), 1200);
		return () => clearInterval(takt);
	});

	/* ---------- Schließen und blättern ---------- */
	/** Kam man aus Hus? Beim Blättern zwischen Kameras bleibt die Seite davor dieselbe, denn das ersetzt nur die Adresse. Zur Anmeldung führt kein Weg zurück. */
	let von_hus = false;
	afterNavigate(({ from }) => {
		const davor = from && ohne_basis(from.url.pathname);
		if (!davor?.startsWith('/kameras/')) von_hus = !!davor && !davor.startsWith('/anmelden');
	});
	function schliessen(e?: MouseEvent) {
		if (e && (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0)) return;
		e?.preventDefault();
		if (!von_hus) return void goto(pfad('/tueren'), { replaceState: true });
		zurueck_per_knopf();
		history.back();
	}
	function taste(e: KeyboardEvent) {
		if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
		if (e.key === 'Escape') return schliessen();
		const schritt = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
		if (!schritt || alle.length < 2) return;
		const i = alle.findIndex((k) => k.id === data.id);
		void goto(pfad(`/kameras/${alle[(i + schritt + alle.length) % alle.length].id}`), { replaceState: true });
	}

	/* ---------- Livebild ---------- */
	let video: HTMLVideoElement | undefined = $state();
	let vorn = $state(true);
	/** Gilt für diese Kamera, bis es einen Grund gibt, es neu zu versuchen. */
	let anlaeufe = { zahl: 0, fuer: '' };
	let anstoss = $state(0);
	function von_vorn() {
		anlaeufe = { zahl: 0, fuer: data.id };
		anstoss++;
	}
	onMount(() => {
		const sicht = () => {
			vorn = document.visibilityState === 'visible';
			if (vorn) von_vorn();
		};
		sicht();
		document.addEventListener('visibilitychange', sicht);
		return () => document.removeEventListener('visibilitychange', sicht);
	});
	$effect(() => {
		void anstoss;
		// Ohne Home Assistant gibt es keinen Film. Ist es wieder da, zählt nicht mehr, was vorher misslang.
		if (anlaeufe.fuer !== data.id || !verbunden) anlaeufe = { zahl: 0, fuer: data.id };
		if (!video || !an || !vorn || !verbunden || moment) return;
		return film_zeigen(video, pfad(`/kameras/${encodeURIComponent(data.id)}/live`), anlaeufe, (steht) => (film = steht));
	});
	/** War Hus weg und ist wieder da, versucht es der Film auch wieder. */
	let war_weg = false;
	$effect(() => {
		if (!live.steht) war_weg = true;
		else if (war_weg) {
			war_weg = false;
			if (!untrack(() => film)) untrack(von_vorn);
		}
	});
	/** Wer zusieht, tippt nicht. Der Schirm soll trotzdem nicht ausgehen. */
	$effect(() => {
		if (!an || !vorn || !('wakeLock' in navigator)) return;
		let sperre: WakeLockSentinel | undefined;
		let ende = false;
		navigator.wakeLock.request('screen').then(
			(w) => (ende ? void w.release() : (sperre = w)),
			() => undefined
		);
		return () => {
			ende = true;
			void sperre?.release().catch(() => undefined);
		};
	});
	function antippen() {
		if (film || !video) return;
		// Der Tipp selbst muss es anstoßen, sonst zählt er nicht.
		video.play().catch(() => undefined);
		von_vorn();
	}
</script>

<svelte:head><title>{g?.lang ?? 'Kamera'} – Hus</title></svelte:head>
<svelte:window onkeydown={taste} />

<main class="buehne">
	<header>
		<h1>{g?.name ?? 'Kamera'}</h1>
		{#if moment}<p>Person {um_uhrzeit(new Date(data.um! * 1000), live.jetzt)} Uhr</p>{:else if an}<p>{film ?? (live.steht ? stand : 'Keine Verbindung zu Hus')}</p>{/if}
		<a class="zu" href={pfad('/tueren')} aria-label="Schließen" onclick={schliessen}><Symbol name="kreuz" groesse="20px" /></a>
	</header>

	<div class="mitte">
		<!-- Der Tipp ist nur ein Anstoß, wenn das iPhone Strom spart. Zu bedienen gibt es hier nichts. -->
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div class="rahmen" class:leer={!an || moment} data-bild={an ? `kamera:${data.id}` : undefined} onclick={antippen}>
			{#if g && moment}
				{#if bilder}<img class="moment" src={bilder[nr]} alt="{g.lang}, Person {um_uhrzeit(new Date(data.um! * 1000), live.jetzt)} Uhr" />{/if}
			{:else if g && an}
				{#key data.id}
					<!-- Auch unter dem Film ab und zu eins: Bricht er ab, stünde sonst das von vorhin da. -->
					<Kamerabild id={data.id} groesse="gross" takt={film ? 10_000 : 1000} ganz bind:stand />
				{/key}
				<!-- Ohne Ton: Es ist ein Blick in den Garten, kein Mithören. -->
				<video bind:this={video} class:zu-sehen={!!film} muted playsinline disablepictureinpicture aria-label="{g.lang}, live"></video>
			{:else if g}
				<Kameraaus {g} {live} {rolle} />
			{:else}
				<p class="fehlt">Hus zeigt diese Kamera nicht mehr.</p>
			{/if}
		</div>
		{#if g && data.um !== null && bilder?.length}
			<div class="segmente wahl" role="group" aria-label="Welches Bild">
				<button type="button" aria-pressed={!live_gewaehlt} onclick={() => (live_gewaehlt = false)}>{uhrzeit(new Date(data.um * 1000))} Uhr</button>
				<button type="button" aria-pressed={live_gewaehlt} onclick={() => (live_gewaehlt = true)}>Live</button>
			</div>
		{/if}
	</div>

	{#if alle.length > 1}
		<nav aria-label="Kameras" style:--anzahl={Math.max(3, alle.length)}>
			{#each alle as k (k.id)}
				<a href={pfad(`/kameras/${k.id}`)} data-sveltekit-replacestate aria-current={k.id === data.id ? 'page' : undefined}>
					{#if k.an && !k.weg}<Kamerabild id={k.id} groesse="klein" takt={5000} />{:else}<span class="aus"><Symbol name="kamera-aus" groesse="22px" /></span>{/if}
					<b>{k.name}</b>
				</a>
			{/each}
		</nav>
	{/if}
</main>

<style>
	/* Immer dunkel, wie ein Fernseher: Hell gerahmt sähe man nachts nichts. */
	.buehne {
		position: fixed;
		inset: 0;
		z-index: 25;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
		padding-top: var(--rand-oben);
		padding-bottom: max(var(--raum-5), env(safe-area-inset-bottom));
		background: #000;
		color: #fff;
		color-scheme: dark;
		--flaeche: #1c1c1e;
		--ruhend: #1c1c1e;
		--akzent: #a9bdd6;
		--text-zweit: #98989f;
	}

	header {
		position: relative;
		min-height: 52px;
		display: grid;
		align-content: center;
		justify-items: center;
		padding: 0 68px;
	}

	h1 {
		margin: 0;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--kopfzeile);
		font-weight: 600;
	}

	header p {
		margin: 0;
		font-size: var(--fussnote);
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	.zu {
		position: absolute;
		right: max(var(--seitenrand), env(safe-area-inset-right));
		top: 4px;
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		border-radius: 50%;
		background: #2c2c2e;
		color: var(--akzent);
		-webkit-tap-highlight-color: transparent;
	}

	.zu:active {
		opacity: 0.6;
	}

	.mitte {
		position: relative;
		display: grid;
		place-items: center;
		min-height: 0;
		container: mitte / size;
	}

	.rahmen {
		position: relative;
		aspect-ratio: 16 / 9;
		width: min(100cqw, calc(100cqh * 16 / 9));
	}

	.leer {
		background: #1c1c1e;
	}

	.fehlt {
		display: grid;
		place-items: center;
		height: 100%;
		margin: 0;
		color: var(--text-zweit);
	}

	.leer :global(.pille) {
		background: #2c2c2e;
	}

	video {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: contain;
		background: #000;
		opacity: 0;
		pointer-events: none;
	}

	.zu-sehen {
		opacity: 1;
	}

	.moment {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: contain;
	}

	/* Gleich unter dem Bild, das in der Mitte steht. Ist dort kein Platz, liegt sie darauf. */
	.wahl {
		position: absolute;
		left: 50%;
		top: min(50cqh + min(50cqw, 88.889cqh) * 0.5625 + 22px, 100cqh - 52px);
		width: 210px;
		margin: 0;
		translate: -50% 0;
		--ruhend: #242427;
		--flaeche-hoch: #5b5b60;
		--text: #fff;
	}

	nav {
		display: grid;
		/* Zwei stehen in der Mitte und sind so groß, wie es drei wären. */
		grid-auto-flow: column;
		grid-auto-columns: min(220px, calc((100% - (var(--anzahl) - 1) * 10px) / var(--anzahl)));
		justify-content: center;
		gap: 10px;
		padding: var(--raum-4) var(--seitenrand) 0;
	}

	nav a {
		position: relative;
		aspect-ratio: 16 / 9;
		border-radius: 10px;
		overflow: hidden;
		color: #fff;
		opacity: 0.75;
		-webkit-tap-highlight-color: transparent;
	}

	nav a:active {
		opacity: 0.5;
	}

	nav a[aria-current] {
		opacity: 1;
		box-shadow: 0 0 0 2.5px #fff;
	}

	nav b {
		position: absolute;
		left: 7px;
		right: 7px;
		bottom: 5px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: min(var(--bildunterschrift), 18px);
		font-weight: 600;
		text-shadow: 0 0 4px #000, 0 0 2px #000;
	}

	.aus {
		display: grid;
		place-items: center;
		height: 100%;
		background: #1c1c1e;
		color: var(--text-zweit);
	}

	/* iPhone quer: Das Bild bekommt alles, der Name liegt darauf. */
	@media (max-height: 499.98px) {
		.buehne {
			display: block;
			padding: 0;
		}

		.mitte {
			height: 100%;
		}

		header {
			position: absolute;
			z-index: 1;
			left: 0;
			right: 0;
			padding-top: 6px;
			background: linear-gradient(rgb(0 0 0 / 0.65), transparent);
			text-shadow: 0 0 6px rgb(0 0 0 / 0.9);
		}

		header p {
			color: #fff;
		}

		nav {
			display: none;
		}
	}
</style>
