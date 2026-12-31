<script lang="ts">
	/**
	 * Was an diesem Gerät zu pflegen ist, aus Pleje (lib/pflege.ts), und das Abhaken. Weiß Hus noch nicht, welches Gerät dort dasselbe
	 * ist, fragt es einmal. Die Aktionen stehen bei der Seite des Geräts, auch für den Mähroboter, der eine eigene hat.
	 *
	 * Abhaken lässt sich, was gerade dran ist, jede Aufgabe mit eigenem Knopf wie in Pleje. Für alles andere ist Pleje da.
	 *
	 * „Rückgängig“ steht noch da, wenn man längst auf einer anderen Seite ist. Welches Gerät gemeint war, steht deshalb beim Tippen fest.
	 */
	import { onMount } from 'svelte';
	import Zeile from './Zeile.svelte';
	import { aktion } from '#lib/aktion';
	import { ansagen } from '#lib/ansage';
	import { griff, RUHE_MS } from '#lib/griff';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { neu_laden } from '#lib/netz';
	import { pfad } from '#lib/pfad';
	import type { Aufgabe, Pflege } from '#lib/pflege';
	import { fest } from '#lib/umbruch';
	import { geraet_pfad } from '#lib/was_war';

	let { id, pflege }: { id: string; pflege: Pflege | null } = $props();
	let arbeitet = $state(false);
	const dran = $derived(pflege?.art === 'da' ? pflege.aufgaben.filter((a) => a.dran) : []);
	/** Rückt nach dem Abhaken der nächste Knopf nach oder steht nach dem „Ja“ einer dort, träfe ihn der zweite Tipp eines Doppeltipps. Deshalb ruhen alle, sobald sich ihre Reihe ändert. */
	const reihe = $derived(dran.map((a) => a.id).join());
	const leer = $derived(pflege?.art === 'da' && !pflege.aufgaben.length && !pflege.material?.length);

	const lesen = () => neu_laden('app:pflege');
	/** Danach steht immer da, was Pleje sagt, auch wenn es nicht ging. */
	async function tun<T>(geraet: string, was: string, felder: Record<string, string>) {
		arbeitet = true;
		const r = await aktion<T>(`${geraet_pfad(geraet)}?/pflege_${was}`, felder);
		await lesen();
		arbeitet = false;
		if (!r.ok && was !== 'zurueck') hinweis_zeigen({ text: r.fehler }, 5000);
		return r;
	}

	async function erledigt(a: Aufgabe) {
		if (arbeitet) return;
		const hier = id;
		const r = await tun<{ text: string; nr: number | null }>(hier, 'erledigt', { aufgabe: String(a.id) });
		if (!r.ok) return;
		const { text, nr } = r.daten;
		hinweis_zeigen({ text, ...(nr ? { rueckgaengig: () => zuruecknehmen(hier, nr) } : {}) });
	}
	async function zuruecknehmen(geraet: string, nr: number): Promise<boolean> {
		const r = await tun<{ nochmal?: string }>(geraet, 'zurueck', { nr: String(nr) });
		// Kam es nicht durch oder keine Antwort zurück, steht „Rückgängig“ wieder da. Zweimal gilt es trotzdem nur einmal.
		const [text, nochmal] = r.ok ? [r.daten.nochmal, true] : [r.fehler, r.unklar];
		if (text) hinweis_zeigen({ text, ...(nochmal ? { rueckgaengig: () => zuruecknehmen(geraet, nr) } : {}) }, 8000);
		return r.ok && !r.daten.nochmal;
	}
	async function zuordnen(antwort: string) {
		if (arbeitet) return;
		const hier = id;
		if (!(await tun(hier, 'zuordnen', { antwort })).ok) return;
		if (antwort === 'nein') hinweis_zeigen({ text: 'Hus fragt hier nicht mehr.', rueckgaengig: async () => (await tun(hier, 'zuordnen', { antwort: 'offen' })).ok });
		else ansagen('Die Pflege steht jetzt hier.');
	}

	/* Vielleicht hat inzwischen jemand in Pleje abgehakt. */
	onMount(() => {
		const sicht = () => void (document.visibilityState === 'visible' && !arbeitet && lesen());
		document.addEventListener('visibilitychange', sicht);
		return () => document.removeEventListener('visibilitychange', sicht);
	});
</script>

{#if pflege && !leer}
	<section class="gruppe">
		<h2 class="kopf"><img src={pfad('/apps/pleje.svg')} alt="" width="20" height="20" />Pflege</h2>
		{#if pflege.art === 'stumm'}
			<p class="band">Was zu pflegen ist, lässt sich gerade nicht lesen.</p>
		{:else if pflege.art === 'frage'}
			<ul class="liste">
				<Zeile titel="„{pflege.name}“ aus Pleje" neben="{pflege.raum ? `Dort unter „${pflege.raum}“. ` : ''}Ist das dieses Gerät? Dann steht hier, was daran zu pflegen ist." />
				<li><button type="button" class="zeile knopf" use:griff={{ was: `ja ${pflege.id}`, ruhe: RUHE_MS }} aria-disabled={arbeitet} onclick={() => pflege.art === 'frage' && void zuordnen(String(pflege.id))}>Ja</button></li>
				<li><button type="button" class="zeile knopf" use:griff={{ was: 'nein', ruhe: RUHE_MS }} aria-disabled={arbeitet} onclick={() => void zuordnen('nein')}>Nein</button></li>
			</ul>
		{:else}
			<ul class="liste">
				{#each pflege.aufgaben as a (a.id)}<Zeile titel={a.titel} neben={a.neben ?? undefined} wert={a.wann} betont={a.ueberfaellig} />{/each}
				{#each pflege.material ?? [] as m (m.id)}<Zeile titel={m.name} neben={m.neben ?? undefined} wert={m.da} betont={m.knapp && !m.neben} />{/each}
			</ul>
			{#if dran.length}
				<ul class="liste abhaken">
					{#each dran as a (a.id)}
						<li><button type="button" class="zeile knopf" use:griff={{ was: `erledigt ${a.id} von ${reihe}`, ruhe: RUHE_MS, neu: true }} aria-disabled={arbeitet} onclick={() => void erledigt(a)}>„{fest(a.titel)}“ erledigt</button></li>
					{/each}
				</ul>
			{/if}
			<p class="fuss">Aus Pleje. {pflege.material ? '' : 'Was an Material da ist, lässt sich gerade nicht lesen. '}{dran.length ? 'Was du hier abhakst, ist dort auch erledigt.' : 'Abhaken lässt es sich hier, sobald etwas dran ist.'}</p>
		{/if}
	</section>
{/if}

<style>
	h2 img {
		align-self: center;
		border-radius: 23%;
	}

	.abhaken {
		margin-top: var(--raum-3);
	}

	/* Das ist der Grund, warum jemand hier ist. */
	.abhaken button {
		font-weight: 600;
		overflow-wrap: anywhere;
	}
</style>
