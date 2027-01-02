<script lang="ts" module>
	import type { Tagesfilm } from '#lib/rueckblick';

	/** Der Film von eben und wie weit er war. */
	let vorige: { film: Tagesfilm; t: number } | null = null;
</script>

<script lang="ts">
	/**
	 * Ein Tag des Hauses im Zeitraffer: der Grundriss, wie er damals aussah, mit Licht, Sonne,
	 * Rollläden und allem, was offen stand. Darunter der Tag als Leiste, zum Ziehen, und was war.
	 * Wer zu Hause war, steht hier nicht, nur ob (lib/server/rueckblick.ts).
	 *
	 * Wer von hier in einen Raum oder Bereich schaut und zurückkommt, steht wieder an derselben Minute und Stelle.
	 */
	import { onMount, untrack } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { navigating } from '$app/state';
	import Hausbild from '#lib/components/Hausbild.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { ansagen } from '#lib/ansage';
	import { anfragen, live_holen } from '#lib/live.svelte';
	import { anfang, ereignisse, haus_um, leiste, stelle_von, tage_bis, tagestitel } from '#lib/rueckblick';
	import { pfad } from '#lib/pfad';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { kehrt_zurueck } from '#lib/wo_war';
	import { tag_ausgeschrieben, tag_schluessel, uhrzeit } from '#lib/zeit';

	let { data } = $props();
	const live = live_holen();

	let tag = $state(untrack(() => data.tag));
	/** Der Film muss gleich da sein: Käme er erst vom Server, gäbe es die Stelle noch nicht, an die es zurückgeht. */
	const eben = (navigating.type === 'popstate' || kehrt_zurueck()) && vorige?.film.tag === untrack(() => data.tag) ? vorige : null;
	let film = $state.raw<Tagesfilm | null>(eben?.film ?? null);
	let fehler = $state<string | null>(null);
	/** Die Sekunde, die gerade zu sehen ist. */
	let t = $state(eben?.t ?? 0);
	let laeuft = $state(false);
	let gezogen = $state(false);

	/** Ein ganzer Tag in vierzig Sekunden. */
	const TEMPO = 86_400 / 40;
	/** So oft wird neu gezeichnet. Schneller sähe man nicht, es kostete nur Akku. */
	const BILD_MS = 80;
	const SPALTEN = 144;

	/** Das Haus von heute gibt den Rahmen: Räume, Lampen und wo sie hängen. Was sich gerade ändert, geht den Film nichts an. */
	const vorlage = $derived.by(() => (film ? untrack(() => live.haus) : null));
	const dann = $derived(film && vorlage ? haus_um(vorlage, film, t) : null);
	const war = $derived(film && vorlage ? ereignisse(vorlage, film) : []);
	const streifen = $derived(film && vorlage ? leiste(vorlage, film, SPALTEN) : null);
	/** Was gerade los ist: Etwas mit Ende, solange es dauert, sonst eine gute halbe Stunde. */
	const zuletzt = $derived(war.filter((e) => e.t <= t && t < (e.bis ?? e.t + 2400)).at(-1) ?? null);
	const leer = $derived(!!film && !Object.keys(film.geraete).length);
	const datum = $derived(tag_ausgeschrieben(tag).split(', '));
	const heute = $derived(tag_schluessel(live.jetzt));
	const tage = $derived(tage_bis(heute));
	const titel = $derived(tagestitel(tag, heute));
	const zeit = (s: number) => uhrzeit(new Date(s * 1000));

	async function holen(neu: string) {
		tag = neu;
		film = fehler = null;
		laeuft = false;
		try {
			const f = await anfragen<Tagesfilm>(`/rueckblick/film?tag=${neu}`);
			if (tag !== neu) return;
			film = f;
			t = anfang(live.haus, f);
			laeuft = Object.keys(f.geraete).length > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches;
		} catch (e) {
			if (tag === neu) fehler = (e as Error).message;
		}
	}
	const nachbar = (n: number) => tage[tage.indexOf(tag) + n];
	function blaettern(n: number) {
		if (!nachbar(n)) return;
		ansagen(tag_ausgeschrieben(nachbar(n)));
		// Wer von hier in einen Raum geht und zurückkommt, ist wieder an diesem Tag.
		replaceState(pfad(`/rueckblick?tag=${nachbar(n)}`), {});
		void holen(nachbar(n));
	}

	/** Dem Film von heute fehlt das Ende. Das kommt nach, ohne dass er von vorn beginnt. */
	function ergaenzen() {
		if (!film || film.bis >= film.ende) return;
		void anfragen<Tagesfilm>(`/rueckblick/film?tag=${film.tag}`).then((ganz) => void (ganz.tag === tag && (film = ganz)), () => undefined);
	}
	onMount(() => {
		if (eben) ergaenzen();
		else void holen(tag);
		return () => (vorige = film && { film, t });
	});
	/* Bleibt die Seite über Mitternacht offen oder wacht erst am Morgen wieder auf, ist „Heute“ jetzt „Gestern“, und seinem Film fehlt das Ende. */
	let davor = untrack(() => heute);
	$effect(() => {
		if (heute === davor) return;
		davor = heute;
		untrack(ergaenzen);
	});
	$effect(() => {
		if (!laeuft || gezogen || !film) return;
		const bis = film.bis;
		let davor = performance.now();
		const uhr = setInterval(() => {
			const jetzt = performance.now();
			const weiter = Math.min(250, jetzt - davor);
			davor = jetzt;
			if (document.visibilityState === 'hidden') return;
			t = Math.min(bis, t + (weiter / 1000) * TEMPO);
			if (t >= bis) laeuft = false;
		}, BILD_MS);
		return () => clearInterval(uhr);
	});

	function abspielen() {
		if (film && t >= film.bis - 60) t = anfang(live.haus, film);
		laeuft = !laeuft;
	}
	function springen(s: number) {
		laeuft = false;
		t = s;
	}

	/* ---------- Ziehen ---------- */
	let flaeche: HTMLDivElement | undefined = $state();
	const setzen = (s: number) => film && (t = Math.min(film.bis, Math.max(film.von, s)));
	function ziehen(e: PointerEvent) {
		if (!film || !flaeche) return;
		if (e.type === 'pointerdown') {
			if (e.button !== 0) return;
			gezogen = true;
			flaeche.setPointerCapture(e.pointerId);
		}
		// Woanders losgelassen, das sagt der Leiste niemand.
		if (e.pointerType === 'mouse' && !e.buttons) gezogen = false;
		if (!gezogen) return;
		const r = flaeche.getBoundingClientRect();
		setzen(film.von + ((e.clientX - r.left) / r.width) * (film.ende - film.von));
	}
	const loslassen = () => (gezogen = false);
	const spalte = (i: number) => (i / SPALTEN) * 100;
	/** Eine Fläche statt vieler Balken: Zwischen denen blieben feine Striche. */
	const treppe = (l: number[]) => `M0 100${l.map((w, i) => `V${(100 - w * 82).toFixed(1)}H${spalte(i + 1).toFixed(2)}`).join('')}V100z`;
</script>

<svelte:head><title>{titel} – Hus</title></svelte:head>

<Seite {titel} zurueck={{ href: '/jetzt', text: 'Jetzt' }} breit>
	{#snippet rechts()}
		<button type="button" class="rund" aria-disabled={!nachbar(-1)} aria-label="Tag davor" onclick={() => blaettern(-1)}><Symbol name="winkel-links" groesse="1.2em" /></button>
		<button type="button" class="rund" aria-disabled={!nachbar(1)} aria-label="Tag danach" onclick={() => blaettern(1)}><Symbol name="winkel-rechts" groesse="1.2em" /></button>
	{/snippet}
	<p class="stand" aria-live="off" {...EIN_SATZ}>{datum[1]}, <b class="uhr">{film ? zeit(t) : '–:––'}</b> {zuletzt?.text ?? ''}</p>

	{#if fehler}
		<p class="band">{fehler}</p>
	{:else if leer}
		<p class="band">An diesen Tag erinnert sich Home Assistant nicht mehr.</p>
	{/if}

	<div class="platz">
		<div class="zwei-spalten">
			<div>
				<Hausbild haus={dann ?? { ...live.haus, geraete: {}, leuchten: [], himmel: null }} von_damals />
			</div>
			<div>
				<div class="spieler">
					<button type="button" class="abspielen" disabled={!film || leer} aria-label={laeuft ? 'Anhalten' : 'Abspielen'} onclick={abspielen}><Symbol name={laeuft ? 'pause' : 'abspielen'} gefuellt groesse="22px" /></button>
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div class="leiste" bind:this={flaeche} onpointerdown={ziehen} onpointermove={ziehen} onpointerup={loslassen} onpointercancel={loslassen}>
						{#if streifen && film}
							<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
								{#each streifen.sonne as [a, b] (a)}<rect class="sonnig" x={spalte(a)} y="0" width={spalte(b - a)} height="100" />{/each}
								<path class="licht" d={treppe(streifen.licht)} />
								{#each streifen.offen as [a, b] (a)}<rect class="offen" x={spalte(a)} y="0" width={spalte(b - a)} height="9" />{/each}
							</svg>
							<span class="zeiger" style:left="{((t - film.von) / (film.ende - film.von)) * 100}%"></span>
							<input type="range" class="nur-vorlesen" aria-label="Uhrzeit" aria-valuetext="{zeit(t)}{zuletzt ? `, ${zuletzt.text}` : ''}" min={film.von} max={film.bis} step="600" value={t} oninput={(e) => (setzen(Number(e.currentTarget.value)), (laeuft = false))} />
						{/if}
					</div>
					<div class="stunden" aria-hidden="true">{#each [0, 6, 12, 18, 24] as s (s)}<span style:left="{(film ? stelle_von(film, s) : s / 24) * 100}%">{s}</span>{/each}</div>
				</div>
				{#if war.length}
					<section class="gruppe">
						<h2 class="kopf">Was war</h2>
						<ul class="liste">
							{#each war as e, i (i)}
								<li style="--trenner-links:56px"><button type="button" class="zeile ereignis" class:da={zuletzt === e} onclick={() => springen(e.t)}><span class="sy" class:offen={e.ton === 'offen'}><Symbol name={e.symbol} groesse="24px" /></span><span class="text">{e.text}</span><span class="wann">{zeit(e.t)}{e.bis ? ` bis ${zeit(e.bis)}` : ''}</span></button></li>
							{/each}
						</ul>
						<p class="fuss">Gelb in der Leiste ist Licht, Orange heißt, draußen stand etwas offen.</p>
					</section>
				{/if}
			</div>
		</div>
	</div>
</Seite>

<style>
	.uhr {
		display: inline-block;
		min-width: 3.1em;
		font-variant-numeric: tabular-nums;
	}

	.spieler {
		display: grid;
		grid-template-columns: 44px minmax(0, 1fr);
		gap: 4px var(--raum-3);
		align-items: center;
		margin: 0 0 var(--raum-5);
	}

	.abspielen,
	.rund {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		border: 0;
		border-radius: 50%;
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		cursor: pointer;
	}

	.rund {
		background: transparent;
		color: var(--akzent);
	}

	.abspielen:disabled {
		background: var(--ruhend);
	}

	.abspielen:disabled,
	.rund[aria-disabled='true'] {
		color: var(--text-zweit);
		cursor: default;
	}

	.leiste {
		position: relative;
		height: 44px;
		border-radius: var(--radius);
		background: var(--flaeche);
		/* Hoch und runter rollt die Seite, quer zieht man durch den Tag. */
		touch-action: pan-y;
		cursor: ew-resize;
	}

	.leiste svg {
		display: block;
		width: 100%;
		height: 100%;
		border-radius: inherit;
	}

	.licht {
		fill: var(--licht-3);
	}

	.sonnig {
		fill: color-mix(in srgb, var(--text) 9%, transparent);
	}

	.offen {
		fill: var(--offen);
	}

	.zeiger {
		position: absolute;
		top: -3px;
		bottom: -3px;
		width: 3px;
		margin-left: -1.5px;
		border-radius: 2px;
		background: var(--text);
		pointer-events: none;
	}

	.leiste:has(input:focus-visible) {
		outline: 3px solid var(--akzent);
		outline-offset: 3px;
	}

	.stunden {
		grid-column: 2;
		position: relative;
		height: 1.4em;
		font-size: min(var(--bildunterschrift), 17px); /* wie an den Kurven, sonst stießen die Stunden aneinander */
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	.stunden span {
		position: absolute;
		transform: translateX(-50%);
	}

	.stunden span:first-child {
		transform: none;
	}

	.stunden span:last-child {
		transform: translateX(-100%);
	}

	.ereignis {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		width: 100%;
		min-height: var(--zeile);
		padding: var(--raum-2) var(--raum-4) var(--raum-2) 14px;
		border: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}

	.ereignis.da {
		background: color-mix(in srgb, var(--akzent) 10%, transparent);
	}

	.ereignis:active {
		background: var(--flaeche-gedrueckt);
	}

	.sy {
		flex: none;
		display: grid;
		place-items: center;
		width: 30px;
		color: var(--text-zweit);
	}

	.sy.offen {
		color: var(--offen);
	}

	/* Neben der Uhrzeit bleibt für den Text mindestens sein längstes Wort. Sonst steht sie darunter, statt aus der Liste zu laufen. */
	.ereignis {
		flex-wrap: wrap;
		row-gap: 2px;
	}

	.text {
		flex: 1 1 min-content;
		min-width: 0;
		max-width: calc(100% - var(--kaestchen) - var(--raum-3));
		overflow-wrap: break-word;
	}

	.wann {
		margin-left: auto;
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	.platz {
		container: platz / inline-size;
	}

	@container platz (min-width: 640px) {
		.zwei-spalten {
			display: grid;
			grid-template-columns: min(560px, 59%, 100% - 300px - var(--raum-5)) minmax(0, 1fr);
			gap: var(--raum-5);
			align-items: start;
		}
	}
</style>
