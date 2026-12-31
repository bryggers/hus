<script lang="ts">
	import Unterseite from '#lib/components/Unterseite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { live_holen } from '#lib/live.svelte';
	import { pfad } from '#lib/pfad';
	import { ORTE_HOECHSTENS, PERSONEN_HOECHSTENS } from '#lib/wandwahl';
	import WandBlatt from './WandBlatt.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const live = live_holen();
	const { bisher, wahl } = $derived(data);
	const { auto, muell, unterwegs } = $derived(bisher);
	const personen = $derived(unterwegs?.personen ?? []);
	const orte = $derived(Object.entries(unterwegs?.orte ?? {}));
	const frei = $derived(wahl.personen.some((q) => !personen.some((p) => p.entity === q.id)));
	const name = (liste: { id: string; name: string }[], id: string) => liste.find((q) => q.id === id)?.name ?? `${id} (fehlt)`;
	type Blatt = { art: 'auto' | 'muell' | 'unterwegs' | 'ort'; id: string };
	let blatt = $state.raw<Blatt | null>(null);
</script>

{#snippet zeile(art: Blatt['art'], id: string, text: string, neben?: string)}
	<li><button type="button" class="zeile" class:knopf={!neben && !id} onclick={() => (blatt = { art, id })}>
		{#if neben || id}
			<span class="inhalt"><span class="haupt">{text}</span>{#if neben}<span class="neben">{neben}</span>{/if}</span>
			<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
		{:else}{text}{/if}
	</button></li>
{/snippet}

<Unterseite titel="Bildschirme">
	{#if live.haus.leitung !== 'ja'}<p class="band" role="status">Die Verbindung zu Home Assistant fehlt. Du kannst Einträge weiterhin entfernen.</p>{/if}
	<section class="gruppe">
		<h2>An der Wand</h2>
		<ul class="liste">
			{@render zeile('auto', '', 'Auto', auto ? (wahl.tank.some((q) => q.id === auto.entity) ? auto.name : `${auto.name} · Sensor fehlt`) : 'Tank oder Akku, Reichweite und Kraftstoffpreis')}
			{@render zeile('muell', '', 'Müllabfuhr', muell ? `Wenn „${name(wahl.muell, muell.entity)}“ ${muell.bei === 'off' ? 'aus' : 'an'} ist` : 'Wann die Erinnerung verschwindet')}
		</ul>
		{#if !wahl.kalender && live.haus.leitung === 'ja'}
			<p class="fuss">Für die Abfuhrtermine blende den Kalender in seinem <a href={pfad('/einstellungen')}>Raum</a> ein und wähle das Symbol „Müll“.</p>
		{/if}
	</section>
	<section class="gruppe">
		<h2>Unterwegs</h2>
		{#if personen.length || frei}
			<ul class="liste">
				{#each personen as p (p.entity)}
					{@render zeile('unterwegs', p.entity, name(wahl.personen, p.entity))}
				{/each}
				{#if frei && personen.length < PERSONEN_HOECHSTENS}{@render zeile('unterwegs', '', 'Person hinzufügen')}{/if}
			</ul>
		{:else if live.haus.leitung === 'ja'}
			<p class="fuss">Lege zuerst in Home Assistant eine Person an und ordne ihr ein Gerät für den Standort zu.</p>
		{/if}
		<p class="fuss">Jeder vor dem Bildschirm sieht, wer wo und seit wann unterwegs ist. Frag die Personen vorher.</p>
	</section>
	{#if unterwegs}
		<section class="gruppe">
			<h2>Ortsnamen</h2>
			<ul class="liste">
				{#each orte as [zone, wort] (zone)}
					{@render zeile('ort', zone, wort, zone)}
				{/each}
				{#if orte.length < ORTE_HOECHSTENS}{@render zeile('ort', '', 'Ort umbenennen')}{/if}
			</ul>
			<p class="fuss">Ohne eigenen Namen steht an der Wand der volle Name der Zone aus Home Assistant.</p>
		</section>
	{/if}
	{#if data.lokale_anzeige}
		<div class="gruppe"><p class="fuss"><a href={pfad('/einstellungen/personen#einladen')}>Konto für den Bildschirm einrichten</a></p></div>
	{/if}
</Unterseite>

<WandBlatt {blatt} {wahl} {bisher} onschliessen={() => (blatt = null)} />

<style>
	.inhalt {
		display: flex;
		flex-direction: column;
		overflow-wrap: anywhere;
	}
</style>
