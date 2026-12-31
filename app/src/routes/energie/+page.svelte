<script lang="ts">
	/** Energie: der Strom gerade, die Kurve mit jedem Messwert, darunter, welches Gerät wann lief. */
	import { untrack } from 'svelte';
	import EinstellungenKnopf from '#lib/components/EinstellungenKnopf.svelte';
	import Leitungsband from '#lib/components/Leitungsband.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Stromgraph from '#lib/components/Stromgraph.svelte';
	import Wochenbalken from '#lib/components/Wochenbalken.svelte';
	import { anfragen, live_holen } from '#lib/live.svelte';
	import { neues_ansagen } from '#lib/neues.svelte';
	import { neu_laden } from '#lib/netz';
	import { BEREICHE, gesamt, kw, zahlen, type Bereich, type Kurve, type Tag, type Zahl } from '#lib/strom';
	import { EIN_SATZ } from '#lib/vorlesen';

	let { data } = $props();
	const live = live_holen();

	let bereich = $state<Bereich>('12h');
	let kurven = $state.raw<Partial<Record<Bereich, Kurve>>>(untrack(() => (data.kurve ? { '12h': data.kurve } : {})));
	let tage = $state.raw<Tag[] | null>(null);
	let fehler = $state<string | null>(null);

	const k = $derived(kurven[bereich] ?? null);
	const veraltet = $derived(fehler && (k || tage) ? `${fehler} Die Kurve ist nicht ganz neu.` : '');
	neues_ansagen(() => veraltet);
	const s = $derived(bereich === 'woche' ? tage?.length && gesamt(tage) : k?.summen);
	/** Dieselben wie in der Kurve. Was das Haus verbraucht, hat dort keine eigene, außer es kam alles aus dem Netz. */
	const FARBE: Partial<Record<Zahl['was'], string>> = { sonne: 'var(--sonne)', bezug: 'var(--netz)', einspeisung: 'var(--einspeisung)', entladen: 'var(--speicher)', geladen: 'var(--speicher)' };
	const kwh = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

	const p = $derived(live.haus.leistung);
	const satz = $derived.by(() => {
		if (!p || p.netz === null) return null;
		const speicher = p.speicher ?? 0;
		const dazu = [(p.sonne ?? 0) >= 10 ? `${kw(p.sonne!)} von der Sonne` : '', Math.abs(speicher) >= 10 ? `${kw(Math.abs(speicher))} ${speicher > 0 ? 'aus dem' : 'in den'} Speicher` : ''];
		return { vorn: kw(Math.abs(p.netz)), hinten: `${[p.netz < 0 ? 'ins Netz' : 'aus dem Netz', ...dazu].filter(Boolean).join(', ')}.` };
	});

	async function holen(b: Bereich) {
		try {
			const r = await anfragen<{ kurve?: Kurve; tage?: Tag[] }>(`/strom?bereich=${b}`);
			if (r.kurve) kurven = { ...kurven, [b]: r.kurve };
			if (r.tage) tage = r.tage;
			fehler = null;
		} catch (e) {
			fehler = (e as Error).message;
		}
	}
	function waehlen(b: Bereich) {
		bereich = b;
		void holen(b);
	}

	/* Fing Hus ohne Home Assistant an, kennt es die Zähler erst, wenn die Verbindung steht. */
	const verbunden = $derived(live.haus.leitung === 'ja');
	let davor = untrack(() => verbunden);
	$effect(() => {
		if (verbunden && !davor && !untrack(() => data.bereit)) void neu_laden();
		davor = verbunden;
	});

	const bereit = $derived(data.bereit);
	$effect(() => {
		if (!bereit) return;
		if (!untrack(() => kurven[bereich])) void untrack(() => holen(bereich));
		let zuletzt = Date.now();
		const takt = setInterval(() => {
			const alle = bereich === '1h' ? 10_000 : bereich === 'woche' ? 300_000 : 30_000;
			if (document.visibilityState !== 'visible' || Date.now() - zuletzt < alle) return;
			zuletzt = Date.now();
			void holen(bereich);
		}, 5000);
		return () => clearInterval(takt);
	});
</script>

<svelte:head><title>Energie – Hus</title></svelte:head>

<Seite titel="Energie" breit>
	{#snippet rechts()}<EinstellungenKnopf />{/snippet}
	<Leitungsband {live} />
	{#if satz}<p class="stand" {...EIN_SATZ}><b>{satz.vorn}</b> {satz.hinten}</p>{/if}

	{#if !data.bereit}
		<!-- Ohne Verbindung weiß das niemand, und dass sie fehlt, steht schon darüber. -->
		{#if verbunden}<p class="band">Hus nimmt die Quellen aus dem Energie-Dashboard von Home Assistant. Dort ist noch kein Stromzähler mit Leistung eingetragen.</p>{/if}
	{:else}
		<div class="segmente" role="group" aria-label="Zeitraum">
			{#each BEREICHE as b (b.id)}
				<button type="button" aria-pressed={bereich === b.id} onclick={() => waehlen(b.id)}>{b.name}</button>
			{/each}
		</div>

		{#if s}
			{@const l = zahlen(s)}
			<div class="zahlen" class:viele={l.filter((z) => !z.nur_breit).length > 3}>
				{#each l as z (z.was)}
					{@const farbe = z.was === 'haus' && l.length === 1 ? FARBE.bezug : FARBE[z.was]}
					<div class:nur-breit={z.nur_breit} {...EIN_SATZ}><b>{kwh(z.kwh)}&nbsp;<small>kWh</small></b><span>{#if farbe}<i style:background={farbe}></i>{/if}{z.text}</span></div>
				{/each}
			</div>
		{/if}

		<div class="karte">
			{#if bereich === 'woche'}
				{#if tage?.length}<Wochenbalken {tage} />{:else if tage}<p class="leer">Home Assistant hat dafür keine Statistik.</p>{:else}<p class="leer">{fehler ?? 'Einen Moment …'}</p>{/if}
			{:else if k}
				<Stromgraph {k} />
			{:else}
				<p class="leer">{fehler ?? 'Einen Moment …'}</p>
			{/if}
		</div>
		{#if veraltet}<p class="fuss">{veraltet}</p>{/if}
	{/if}
</Seite>

<style>
	.karte {
		padding: var(--raum-4) 0 var(--raum-4) var(--raum-4);
	}

	.karte:has(> :global(.woche)) {
		padding-right: var(--raum-4);
	}

	.leer {
		display: grid;
		place-items: center;
		min-height: 280px;
		padding-right: var(--raum-3);
		color: var(--text-zweit);
		font-size: var(--unterzeile);
		text-align: center;
	}

	.fuss {
		padding: var(--raum-2) var(--raum-4) 0;
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.segmente {
		margin-bottom: var(--raum-3);
	}

	/* Eine Karte für alle: Kleine Kacheln daneben hätten eine andere Rundung als die Kurve darunter.
	   Bei großer Schrift stehen zwei nebeneinander und die dritte darunter. */
	.zahlen {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: var(--raum-2) var(--raum-4);
		margin-bottom: var(--raum-3);
		padding: var(--raum-3) var(--raum-4);
		border-radius: var(--radius);
		background: var(--flaeche);
	}

	.zahlen > div {
		min-width: 0;
		line-height: 1.25;
		overflow: hidden;
	}

	.zahlen b {
		display: block;
		font-size: var(--titel-2);
		font-weight: 600;
		letter-spacing: -0.01em;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}

	.zahlen small {
		font-size: 0.76rem;
		font-weight: 500;
		color: var(--text-zweit);
	}

	.zahlen span {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		white-space: nowrap;
	}

	i {
		display: inline-block;
		width: 8px;
		height: 8px;
		margin-right: 5px;
		border-radius: 50%;
	}

	@media (max-width: 380px) {
		.zahlen span {
			font-size: var(--bildunterschrift);
		}
		i {
			margin-right: 3px;
		}
	}

	.nur-breit {
		display: none;
	}

	/* Mit einem Speicher sind es sechs: zwei Reihen zu dritt. */
	.zahlen.viele {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
	}

	.zahlen.viele:has(> :nth-child(4):last-child) {
		grid-template-columns: repeat(2, 1fr);
	}

	/* Über Standardgröße schon früher zwei statt drei nebeneinander: „aus dem Netz“ ist dort breiter als 6 em. */
	@container style(--ab-xl: 1px) {
		.zahlen {
			grid-template-columns: repeat(auto-fit, minmax(6.4em, 1fr));
		}
	}

	@media (min-width: 768px) and (min-height: 500px) {
		.zahlen {
			display: grid;
			grid-template-columns: repeat(4, 1fr);
			gap: var(--raum-4);
			padding: var(--raum-4);
		}
		.zahlen.viele {
			grid-template-columns: repeat(auto-fit, minmax(6.4em, 1fr));
		}
		.nur-breit {
			display: block;
		}
		.segmente {
			max-width: 26rem;
		}
	}
</style>
