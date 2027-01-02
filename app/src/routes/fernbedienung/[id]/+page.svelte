<script lang="ts">
	/**
	 * Fernbedienung für einen Apple TV, wie in der Remote-App: Wischen bewegt,
	 * Tippen wählt, langes Drücken öffnet das Menü einer App. Die vier Ränder
	 * sind zugleich Tasten, für Maus und VoiceOver. Am Mac gehen Pfeile,
	 * Eingabe, Leertaste und Escape.
	 */
	import { onMount, untrack } from 'svelte';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import AppBlatt from '#lib/components/AppBlatt.svelte';
	import Appkachel from '#lib/components/Appkachel.svelte';
	import Leitungsband from '#lib/components/Leitungsband.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { GROSSE, PLAETZE, regal, REIHEN, sortiert } from '#lib/apps';
	import { Reihe, TASTATUR, wischen, type Taste, type Wisch } from '#lib/fernbedienung';
	import { griff, RUHE_MS } from '#lib/griff';
	import { spuerbar, tick } from '#lib/haptik';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { live_holen } from '#lib/live.svelte';
	import { pfad } from '#lib/pfad';
	import { verlauf } from '#lib/verlauf.svelte';
	import { EIN_SATZ } from '#lib/vorlesen';

	let { data } = $props();
	const live = live_holen();
	const g = $derived(live.haus.geraete[data.id]);
	const raum = $derived(live.haus.raeume.find((r) => r.id === g?.raum));
	const zurueck = $derived(verlauf.davor?.startsWith('/raeume/') && raum ? { href: `/raeume/${raum.id}`, text: raum.name } : verlauf.davor?.startsWith('/einstellungen') ? { href: '/einstellungen', text: 'Einstellungen' } : { href: '/jetzt', text: 'Jetzt' });

	/* ---------- Tasten ---------- */
	const reihe = new Reihe(() => hinweis_zeigen({ text: 'Der Fernseher kam nicht hinterher. Was noch wartete, gilt nicht mehr.' }, 5000));
	/** `mit_tick`: beim Wischen. Ein angetippter Knopf tickt selbst (`use:spuerbar`). */
	function druecken(t: Taste, mit_tick = true) {
		// Bis die Taste dran ist, kann schon eine andere Seite offen sein, und `data` gehört dann ihr.
		const [id, tipp] = [data.id, live.tipp()];
		if (reihe.taste(() => live.tun({ id, was: 'taste', text: t }, tipp)) && mit_tick) tick();
	}
	/** Was noch wartet, galt der Ansicht von eben. „OK“ wählte sonst etwas in der neuen App aus. */
	const schalten = (an: boolean) => {
		reihe.streichen();
		void live.tun({ id: data.id, was: an ? 'an' : 'aus' });
	};

	/* ---------- Wischen ---------- */
	let finger: { id: number; wisch: Wisch; bewegt: boolean } | null = null;
	let lang: ReturnType<typeof setTimeout> | undefined;
	let punkt = $state<{ x: number; y: number } | null>(null);
	let schlucken = false;
	/** Wann er zuletzt anging. Wer da noch einmal tippt, meint „Einschalten“ und nicht „Auswählen“, das jetzt an derselben Stelle liegt. */
	let geweckt = -Infinity;
	let war_an = untrack(() => g?.an);
	$effect(() => {
		if (g?.an && !war_an) geweckt = performance.now();
		war_an = g?.an;
	});

	function ort(e: PointerEvent) {
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		return { x: e.clientX - r.left, y: e.clientY - r.top };
	}
	function runter(e: PointerEvent) {
		if (!g?.an || e.button !== 0) return;
		schlucken = performance.now() - geweckt < RUHE_MS;
		if (schlucken) return;
		const p = ort(e);
		finger = { id: e.pointerId, wisch: { ...p, begonnen: false }, bewegt: false };
		punkt = p;
		clearTimeout(lang);
		if (!(e.target as HTMLElement).closest('.rand')) {
			lang = setTimeout(() => {
				if (!finger || finger.bewegt || !g?.an) return;
				schlucken = true;
				druecken('ok_lang');
			}, 550);
		}
	}
	function bewegt(e: PointerEvent) {
		if (finger?.id !== e.pointerId) return;
		const p = ort(e);
		punkt = p;
		const r = wischen(finger.wisch, p.x, p.y);
		if (!r.schritte.length) return;
		if (!finger.bewegt) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		clearTimeout(lang);
		finger = { ...finger, wisch: r.w, bewegt: true };
		schlucken = true;
		for (const t of r.schritte) druecken(t);
	}
	function hoch() {
		clearTimeout(lang);
		finger = null;
		punkt = null;
	}
	/** Mit der Maus hinausgefahren: Loslassen sagt der Fläche danach niemand mehr. Beim Wischen gehört der Zeiger ihr, da kommt das nicht. */
	const hinaus = (e: PointerEvent) => void (e.pointerType === 'mouse' && hoch());
	onMount(() => () => clearTimeout(lang));
	/** Nach einem Wischen kommt noch ein Klick, der keiner ist. */
	function klick(t: Taste) {
		if (schlucken) {
			schlucken = false;
			return;
		}
		druecken(t, false);
	}

	function taste(e: KeyboardEvent) {
		if (e.metaKey || e.ctrlKey || e.altKey || !g?.an) return;
		const ziel = e.target as HTMLElement;
		if (ziel.closest('input, textarea') || document.querySelector('dialog[open]')) return;
		// Ein Knopf mit Fokus reagiert auf Eingabe und Leertaste selbst.
		if ((e.key === 'Enter' || e.key === ' ') && ziel.closest('button, a')) return;
		const t = TASTATUR[e.key];
		if (!t) return;
		e.preventDefault();
		// Gehalten laufen nur die Pfeile weiter.
		if (e.repeat && !e.key.startsWith('Arrow')) return;
		druecken(t, false);
	}

	/* ---------- Text ---------- */
	let text = $state('');
	let uhr: ReturnType<typeof setTimeout> | undefined;
	const tippt = $derived(!!g?.tippt);
	$effect(() => {
		if (!tippt) text = '';
	});
	function getippt() {
		clearTimeout(uhr);
		const id = data.id;
		uhr = setTimeout(() => {
			// Das Feld auf dem Fernseher ist schon wieder zu.
			if (!tippt) return;
			const t = text;
			reihe.text(() => live.tun({ id, was: 'text', text: t }));
		}, 250);
	}

	/* ---------- Apps ---------- */
	const ausgesucht = $derived(regal(live.haus.apps, g?.apps ?? []));
	let waehlt = $state(false);
	/** Aus der Suche in den Einstellungen: gleich die Auswahl. Danach steht nur noch die Seite in der Adresse, sonst ginge sie beim Zurückkommen wieder auf. SvelteKit merkt sich die alte trotzdem, die neue steht unter `shallow`. */
	afterNavigate(() => {
		if (!(page.shallow?.url ?? page.url).searchParams.has('apps')) return;
		waehlt = true;
		replaceState(pfad(`/fernbedienung/${data.id}`), {});
	});
	const app_starten = (a: string) => {
		reihe.streichen();
		void live.tun({ id: data.id, was: 'app', text: a });
	};
</script>

<svelte:head><title>{g?.lang ?? 'Fernbedienung'} – Hus</title></svelte:head>
<svelte:window onkeydown={taste} />

<Seite titel={g?.lang ?? 'Fernbedienung'} {zurueck}>
	{#snippet rechts()}
		{#if g && !g.weg}
			<button type="button" use:spuerbar use:griff={g.an ? 'aus' : 'an'} class="strom" class:an={g.an} aria-pressed={g.an} aria-label={g.lang} onclick={() => schalten(!g.an)}><Symbol name="aus" groesse="21px" /></button>
		{/if}
	{/snippet}
	<Leitungsband {live} />

	{#if g}
		<p class="stand" {...EIN_SATZ}>{[raum?.name, g.weg ? 'meldet sich nicht' : g.an ? (g.text ?? 'an') : 'aus'].filter(Boolean).join(', ')}</p>

		{#if g.an}
			{#if tippt}
				<label class="tippen">
					<Symbol name="tastatur" groesse="22px" />
					<span class="nur-vorlesen">Text auf dem Fernseher</span>
					<!-- svelte-ignore a11y_autofocus -->
					<input type="text" bind:value={text} oninput={getippt} placeholder="Auf dem Fernseher schreiben" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done" onkeydown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />
				</label>
			{/if}

			<div class="pad" class:flach={ausgesucht} role="group" aria-label="Steuerfläche" onpointerdown={runter} onpointermove={bewegt} onpointerup={hoch} onpointercancel={hoch} onpointerleave={hinaus}>
				<button type="button" use:spuerbar class="ok" aria-label="Auswählen" onclick={() => klick('ok')}></button>
				<button type="button" use:spuerbar class="rand hoch" aria-label="Hoch" onclick={() => klick('hoch')}><i></i></button>
				<button type="button" use:spuerbar class="rand runter" aria-label="Runter" onclick={() => klick('runter')}><i></i></button>
				<button type="button" use:spuerbar class="rand links" aria-label="Links" onclick={() => klick('links')}><i></i></button>
				<button type="button" use:spuerbar class="rand rechts" aria-label="Rechts" onclick={() => klick('rechts')}><i></i></button>
				{#if punkt}<span class="finger" style:left="{punkt.x}px" style:top="{punkt.y}px"></span>{/if}
			</div>

			<div class="tasten">
				<button type="button" use:spuerbar onclick={() => druecken('zurueck', false)}><Symbol name="winkel-links" groesse="26px" /><span>Zurück</span></button>
				<button type="button" use:spuerbar onclick={() => druecken('tv', false)}><Symbol name="fernseher" groesse="26px" /><span>TV</span></button>
				<button type="button" use:spuerbar onclick={() => druecken('spielen', false)}><Symbol name="wiedergabe" groesse="26px" /><span>Pause</span></button>
				<button type="button" use:spuerbar onclick={() => druecken('leiser', false)}><Symbol name="leiser" groesse="26px" /><span>Leiser</span></button>
				<button type="button" use:spuerbar onclick={() => druecken('lauter', false)}><Symbol name="lauter" groesse="26px" /><span>Lauter</span></button>
			</div>

			{#if g.apps?.length}
				<section class="gruppe apps">
					<div class="kopf">
						<h2>Apps</h2>
						<button type="button" class="mehr" aria-label="Apps bearbeiten" onclick={() => (waehlt = true)}>Bearbeiten</button>
					</div>
					{#if ausgesucht}
						{#each REIHEN as r (r)}
							{#if ausgesucht[r].length}
								<ul class={r} style:--spalten={r === 'gross' ? Math.max(GROSSE, ausgesucht[r].length) : PLAETZE.klein}>
									{#each ausgesucht[r] as a (a.id)}<li><button type="button" use:spuerbar use:griff={a.id} class="app" aria-label={a.name} onclick={() => app_starten(a.name)}><Appkachel app={a} /></button></li>{/each}
								</ul>
							{/if}
						{/each}
					{:else}
						<ul class="kapselknoepfe">
							{#each sortiert(g.apps) as a (a)}<li><button type="button" use:spuerbar class="kapselknopf" onclick={() => app_starten(a)}>{a}</button></li>{/each}
						</ul>
					{/if}
				</section>
			{/if}
		{:else if !g.weg}
			<button type="button" use:spuerbar class="pad wecken" onclick={() => schalten(true)}>
				<Symbol name="aus" groesse="44px" />
				<span>Einschalten</span>
			</button>
		{/if}
	{/if}
</Seite>

<AppBlatt offen={waehlt} {live} onschliessen={() => (waehlt = false)} />

<style>
	.strom {
		display: grid;
		place-items: center;
		width: var(--treffflaeche);
		height: var(--treffflaeche);
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: var(--ruhend);
		color: var(--akzent);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.strom.an {
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
	}

	.pad {
		position: relative;
		width: 100%;
		max-width: 26rem;
		height: clamp(230px, 40dvh, 380px);
		margin: 0 auto;
		border-radius: var(--radius);
		background: var(--flaeche);
		overflow: hidden;
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
	}

	/* Etwas niedriger, dann stehen am iPhone alle ausgesuchten Apps über der Leiste. */
	.pad.flach {
		height: clamp(230px, 30dvh, 380px);
	}

	.pad button {
		position: absolute;
		padding: 0;
		border: 0;
		background: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.ok {
		inset: 0;
	}

	.rand {
		display: grid;
		place-items: center;
	}

	/* Kleine Winkel an den Rändern: Hier geht auch Tippen. */
	.rand i {
		width: 11px;
		height: 11px;
		border: solid var(--text-dritt);
		border-width: 2.5px 2.5px 0 0;
		border-radius: 1px;
	}

	.hoch,
	.runter {
		left: 28%;
		right: 28%;
		height: 56px;
	}
	.links,
	.rechts {
		top: 28%;
		bottom: 28%;
		width: 56px;
	}
	.hoch {
		top: 0;
	}
	.runter {
		bottom: 0;
	}
	.links {
		left: 0;
	}
	.rechts {
		right: 0;
	}
	.hoch i {
		transform: translateY(3px) rotate(-45deg);
	}
	.runter i {
		transform: translateY(-3px) rotate(135deg);
	}
	.links i {
		transform: translateX(3px) rotate(-135deg);
	}
	.rechts i {
		transform: translateX(-3px) rotate(45deg);
	}

	.finger {
		position: absolute;
		width: 74px;
		height: 74px;
		margin: -37px 0 0 -37px;
		border-radius: 50%;
		background: var(--linse);
		pointer-events: none;
	}

	.wecken {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--raum-3);
		border: 0;
		color: var(--akzent);
		font-weight: 600;
		touch-action: manipulation;
		cursor: pointer;
	}

	.wecken:active {
		background: var(--flaeche-gedrueckt);
	}

	.tasten {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: var(--raum-2);
		width: 100%;
		max-width: 26rem;
		margin: var(--raum-4) auto var(--raum-5);
	}

	.tasten button {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 3px;
		min-height: 64px;
		padding: 0;
		border: 0;
		border-radius: var(--radius);
		background: var(--flaeche);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.tasten button:active,
	.pad button.rand:active {
		background: var(--flaeche-gedrueckt);
	}

	.tasten span {
		font-size: var(--bildunterschrift);
		color: var(--text-zweit);
	}

	.tippen {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		width: 100%;
		max-width: 26rem;
		min-height: var(--zeile);
		margin: 0 auto var(--raum-4);
		padding: 0 var(--raum-4);
		border-radius: var(--radius-rund);
		background: var(--flaeche);
		color: var(--text-zweit);
	}

	.tippen input {
		flex: 1;
		min-width: 0;
		height: var(--zeile);
		border: 0;
		background: none;
		color: var(--text);
		font: inherit;
		font-size: max(16px, 1em);
		outline: none;
	}

	.apps {
		width: 100%;
		max-width: 26rem;
		margin-inline: auto;
	}

	.apps ul {
		gap: var(--raum-2);
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.apps .kapselknoepfe {
		display: flex;
		row-gap: var(--raum-3);
		flex-wrap: wrap;
	}

	/* Zwei große über vier kleinen: Die Fuge oben liegt genau über der mittleren unten. */
	.gross,
	.klein {
		display: grid;
		grid-template-columns: repeat(var(--spalten), minmax(0, 1fr));
	}

	.gross + .klein {
		margin-top: var(--raum-2);
	}

	.app {
		display: block;
		width: 100%;
		padding: 0;
		border: 0;
		border-radius: var(--radius);
		background: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.apps .kapselknopf:active {
		background: var(--flaeche-gedrueckt);
	}
</style>
