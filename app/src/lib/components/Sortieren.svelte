<script lang="ts">
	import { automatisch_sortiert } from '#lib/einstellungen';
	import type { Art } from '#lib/haus';
	import { verschoben } from '#lib/sortieren';
	import { oeffnungen } from '#lib/oeffnung';
	import { aktion } from '#lib/aktion';
	import { neu_laden } from '#lib/netz';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import Formblatt from './Formblatt.svelte';
	import Verschieben from './Verschieben.svelte';

	type Zeile = { id: string; name: string; art?: Art };
	let { id, gruppe, titel, liste }: { id: string; gruppe?: string; titel: string; liste: Zeile[] } = $props();
	let offen = $state(false);
	let vorher = $state.raw<Zeile[]>([]);
	let reihe = $state.raw<Zeile[]>([]);
	let automatisch = $state(false);
	const blatt = oeffnungen();
	$effect(() => {
		blatt.jetzt(offen);
		return () => blatt.jetzt(false);
	});
	const melden = (text: string, hier: boolean) => {
		if (hier) fehler = text;
		else hinweis_zeigen({ text }, 5000);
	};
	let sendet = $state(false);
	let fehler = $state('');
	const ids = (l: Zeile[]) => JSON.stringify(l.map((x) => x.id));
	const anders = $derived(automatisch || ids(reihe) !== ids(vorher));

	function zeigen() {
		vorher = reihe = liste.map(({ id, name, art }) => ({ id, name, art }));
		automatisch = false;
		fehler = '';
		offen = true;
	}

	function schieben(von: number, ziel: number) {
		reihe = verschoben(reihe, von, ziel);
		automatisch = false;
	}

	async function sichern() {
		if (sendet || !anders) return;
		const noch_hier = blatt.diese();
		sendet = true;
		const r = await aktion('/einstellungen/geraete?/ordnen', { id, ...(gruppe ? { gruppe } : {}), vorher: ids(vorher), neu: automatisch ? 'null' : ids(reihe) });
		if (!r.ok) melden(r.fehler, noch_hier());
		else if (noch_hier()) offen = false;
		await neu_laden();
		sendet = false;
	}
</script>

<h2>{titel}
	{#if liste.length > 1}
		<button class="ordnen" type="button" aria-label="{titel} sortieren" disabled={sendet} onclick={zeigen}>Sortieren</button>
	{/if}
</h2>
{#if vorher.length}
	<Formblatt {offen} {titel} klein fragt {anders} onschliessen={() => (offen = false)} onweg={() => (vorher = [])}>
		{#snippet links(weg)}<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>{/snippet}
		{#snippet rechts()}<button type="button" class="kopfknopf fett" disabled={!anders || sendet} onclick={sichern}>Sichern</button>{/snippet}
		<div class="blatt-karte" inert={sendet}>
			{#each reihe as z, i (z.id)}
				<div class="blatt-zeile">
					<span class="haupt">{z.name}</span>
					<Verschieben name={z.name} index={i} anzahl={reihe.length} nach={(ziel) => schieben(i, ziel)} />
				</div>
			{/each}
		</div>
		<div class="blatt-karte">
			<button class="blatt-knopfzeile" type="button" disabled={sendet || automatisch} onclick={() => {
				reihe = [...vorher].sort(automatisch_sortiert);
				automatisch = true;
			}}>Automatisch sortieren</button>
		</div>
		{#if fehler}<p role="alert" class="blatt-fussnote blatt-fehler">{fehler}</p>{/if}
	</Formblatt>
{/if}

<style>
	.ordnen {
		border: 0;
		background: none;
		padding: 0;
		font: inherit;
		cursor: pointer;
		margin: -10px 0 -10px auto;
		min-height: var(--treffflaeche);
		color: var(--akzent);
		font-weight: 500;
	}
</style>
