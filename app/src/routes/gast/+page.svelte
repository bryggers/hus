<script lang="ts">
	/** Für Gäste, solange der Gäste-Modus aus ist (lib/server/gaeste.ts). Geht er an, geht es von selbst weiter. */
	import { onMount } from 'svelte';
	import Seite from '#lib/components/Seite.svelte';
	import { pfad } from '#lib/pfad';

	let { data } = $props();
	const wer = $derived(new Intl.ListFormat('de', { type: 'disjunction' }).format(data.wer) || 'jemand aus dem Haus');

	const FRAGEN_MS = 4000;
	onMount(() => {
		const fragen = async () => {
			if (document.visibilityState !== 'visible') return;
			const frei = await fetch(pfad('/gast/frei'), { cache: 'no-store' }).then(async (r) => r.status === 401 || (r.ok && (await r.json()).frei), () => false);
			// Ganz neu laden: Der Rahmen kennt das Haus noch nicht.
			if (frei) location.replace(pfad('/jetzt'));
		};
		const takt = setInterval(fragen, FRAGEN_MS);
		document.addEventListener('visibilitychange', fragen);
		return () => {
			clearInterval(takt);
			document.removeEventListener('visibilitychange', fragen);
		};
	});
</script>

<svelte:head><title>Gerade zu – Hus</title></svelte:head>

<Seite>
	<div class="mitte">
		<img src={pfad('/symbol.svg')} alt="" width="88" height="88" />
		<h1>Hallo {data.name}</h1>
		<p>Hus ist gerade zu. Wenn du zu Besuch bist, macht {wer} dir auf.</p>
		<p>Lass die Seite ruhig offen, dann geht es von selbst weiter.</p>
	</div>
</Seite>

<style>
	.mitte {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: var(--raum-3);
		padding: var(--raum-6) 0 var(--raum-7);
	}

	img {
		border-radius: 22.5%;
	}

	h1 {
		margin-top: var(--raum-3);
		font-size: var(--titel-1);
		font-weight: 700;
		color: var(--text);
	}

	p {
		max-width: 20rem;
		font-size: var(--koerper);
		color: var(--text-zweit);
		text-wrap: balance;
	}
</style>
