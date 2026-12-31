<script lang="ts">
	/**
	 * `/wand`: Hus für einen Bildschirm, den niemand anfasst. Was darauf steht, zeichnet components/Wand.svelte. Hier hält
	 * sich die Seite selbst am Laufen: Das Haus kommt über die Leitung, der Rest jede Minute neu. Endet die Sitzung, gibt es
	 * eine neue Fassung von Hus oder bleibt etwas stecken, lädt sie sich neu, denn niemand sonst täte es. Ein stehen
	 * gebliebenes „Alles zu“ wäre schlimmer als gar keins.
	 */
	import { onMount, untrack } from 'svelte';
	import { updated } from '$app/state';
	import type { PageProps } from './$types';
	import Wand from '#lib/components/Wand.svelte';
	import { live_holen } from '#lib/live.svelte';
	import { pfad } from '#lib/pfad';
	import { was_noch_gilt, type Wanddaten } from '#lib/wand';
	import { uhrzeit } from '#lib/zeit';

	let { data }: PageProps = $props();
	const live = live_holen();

	/* ---------- Uhr ---------- */
	let jetzt = $state.raw(new Date(untrack(() => data.jetzt)));
	/** Auf die Minute genau, dazwischen alle zehn Sekunden: So lange dauert es höchstens, bis etwas Offenes zählt. */
	function ticken() {
		jetzt = live.uhrzeit();
		uhr = setTimeout(ticken, Math.min(10_000, 60_020 - (jetzt.getTime() % 60_000)));
	}
	let uhr: ReturnType<typeof setTimeout>;

	/* ---------- Was nicht über die Leitung kommt ---------- */
	let daten = $state.raw<Wanddaten>(untrack(() => data.wand));
	let geholt = $state.raw(untrack(() => data.jetzt));
	$effect(() => {
		daten = data.wand;
		geholt = data.jetzt;
	});
	async function holen() {
		const a = await fetch(pfad('/wand/daten'), { cache: 'no-store', signal: AbortSignal.timeout(45_000) }).catch(() => null);
		// Die Sitzung ist vorbei: Der Weg zur Anmeldung führt über die Seite selbst.
		if (a?.status === 401) return location.reload();
		if (!a?.ok) return;
		const neu = (await a.json().catch(() => null)) as Wanddaten | null;
		// Antwortet nur die Messwertdatenbank nicht, bleibt die Kurve stehen und wandert nach links.
		if (!neu) return;
		daten = { ...neu, kurve: neu.kurve ?? daten.kurve };
		geholt = live.uhrzeit().getTime();
	}

	/** Lädt nur neu, wenn es wirklich eine andere Fassung gibt. Fände sich danach wieder dieselbe, wäre es in fünf Minuten noch einmal. */
	const nachsehen = async () => (await updated.check().catch(() => false)) && location.reload();

	onMount(() => {
		clearTimeout(window.wand_neu);
		ticken();
		const takte = [setInterval(holen, 60_000), setInterval(nachsehen, 300_000)];
		return () => {
			clearTimeout(uhr);
			takte.forEach(clearInterval);
		};
	});

	function gescheitert(x: unknown) {
		console.error('Hus: Die Ansicht für die Wand ist gescheitert:', x);
		setTimeout(() => location.reload(), 30_000);
	}

	/* ---------- Leitung ---------- */
	const da = $derived(live.steht && live.haus.leitung === 'ja');
	/** `undefined`, solange sie noch nie stand: Dann weiß auch niemand, seit wann sie weg ist. */
	let weg_seit = $state.raw<Date | null | undefined>(undefined);
	$effect(() => {
		const steht = da;
		untrack(() => (weg_seit = steht ? null : weg_seit === null ? live.uhrzeit() : weg_seit));
	});
</script>

<svelte:head>
	<!-- Daran sieht ein Programm auf dem Rechner dahinter, ob die Ansicht steht und noch läuft (docs/installation.md). -->
	<title>Hus an der Wand, {uhrzeit(jetzt)}</title>
	<!-- Kommen die Skripte nicht an, etwa weil Hus gerade neu startet, stünde sonst die Uhr. Oder der Browser ist zu alt für sie, deshalb in alter Schreibweise. -->
	{@html '<script>window.wand_neu = setTimeout(function () { location.reload(); }, 60000)</' + 'script>'}
</svelte:head>

<div class:bildschirm={data.benutzer?.rolle === 'anzeige'}>
	<svelte:boundary onerror={gescheitert}>
		<Wand haus={live.haus} daten={was_noch_gilt(daten, geholt, jetzt)} {jetzt} weg={da ? null : { seit: weg_seit ?? null }} />
		{#snippet failed()}<p>Hus kann das Haus gerade nicht zeichnen und versucht es gleich noch einmal.</p>{/snippet}
	</svelte:boundary>
</div>

<style>
	.bildschirm {
		cursor: none;
	}

	p {
		position: fixed;
		inset: 0;
		z-index: 10;
		margin: 0;
		padding: 3rem;
		background: #000;
		color: #bdbec7;
		font-size: 2rem;
	}
</style>
