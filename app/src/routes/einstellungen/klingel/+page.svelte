<script lang="ts">
	import Unterseite from '#lib/components/Unterseite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { live_holen } from '#lib/live.svelte';
	import { pfad } from '#lib/pfad';
	import BesuchBlatt from './BesuchBlatt.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const live = live_holen();
	const { bisher, wahl } = $derived(data);
	const k = $derived(bisher.klingel);
	const namen = $derived(new Map([...wahl.quellen, ...wahl.tueren, ...wahl.kameras].map((x) => [x.id, x.name])));
	const name = (id: string) => namen.get(id) ?? `${id} (fehlt)`;
	const kameras = $derived([...wahl.kameras.map((x) => x.id), ...bisher.kameras.filter((x) => !wahl.kameras.some((y) => y.id === x.id)).map((x) => x.id)]);
	const freie_tuer = $derived(wahl.ablagen.some((x) => !bisher.ablagen.some((a) => a.id === x.id)));
	type Blatt = { art: 'klingel' | 'kamera' | 'paket'; id: string };
	let blatt = $state.raw<Blatt | null>(null);
</script>

{#snippet zeile(art: Blatt['art'], id: string, text: string, neben?: string)}
	<li><button type="button" class="zeile" class:knopf={!neben} onclick={() => (blatt = { art, id })}>
		{#if neben}
			<span class="inhalt"><span class="haupt">{text}</span><span class="neben">{neben}</span></span>
			<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
		{:else}{text}{/if}
	</button></li>
{/snippet}

<Unterseite titel="Klingel und Kamera">
	{#if live.haus.leitung !== 'ja'}<p class="band" role="status">Hus hat keine Verbindung zu Home Assistant. Sobald sie wieder steht, kannst du Geräte zuordnen.</p>{/if}
	<section class="gruppe">
		<h2>Klingel</h2>
		<ul class="liste">
			{#if k}
				{@render zeile('klingel', '', name(k.entity), k.tuer ? name(k.tuer) : 'Ohne Türkontakt')}
			{:else}
				{@render zeile('klingel', '', 'Klingel einrichten')}
			{/if}
		</ul>
		{#if !k?.tuer}<p class="fuss">Mit einem Türkontakt erkennt Hus, ob jemand aufmacht.</p>{/if}
	</section>
	<section class="gruppe">
		<h2>Person vor der Kamera</h2>
		{#if kameras.length}
			<ul class="liste">
				{#each kameras as id (id)}
					{@const a = bisher.kameras.find((x) => x.id === id)}
					{@render zeile('kamera', id, name(id), a ? name(a.person) : 'Sensor wählen')}
				{/each}
			</ul>
		{:else}
			<p class="fuss">Blende zuerst eine Kamera in den Einstellungen ihres Raums ein.</p>
		{/if}
	</section>
	<section class="gruppe">
		<h2>Paketablage</h2>
		{#if bisher.ablagen.length || (k && freie_tuer)}
			<ul class="liste">
				{#each bisher.ablagen as a (a.id)}
					{@render zeile('paket', a.id, `Paket ${a.paket}`, wahl.ablagen.some((x) => x.id === a.id) ? name(a.id) : 'Kontakt fehlt oder führt nicht nach draußen')}
				{/each}
				{#if k && freie_tuer}{@render zeile('paket', '', 'Ablageort hinzufügen')}{/if}
			</ul>
		{/if}
		<p class="fuss">
			{#if !k}Richte zuerst die Klingel ein. Ohne sie meldet Hus keine Pakete.
			{:else if !wahl.ablagen.length}Dafür braucht Hus einen Tür- oder Fensterkontakt nach draußen. <a href={pfad('/einstellungen/tueren')}>Türen durchgehen</a>
			{:else}Wenn niemand zu Hause ist und die Tür kurz nach dem Klingeln auf- und wieder zugeht, meldet Hus ein Paket.{/if}
		</p>
	</section>
	<div class="gruppe">
		{#if !wahl.kennt_personen && live.haus.leitung === 'ja'}
			<p class="fuss">Für Meldungen bei Abwesenheit muss Hus wissen, wer zu Hause ist. <a href={pfad('/einstellungen/personen')}>Personen ansehen</a></p>
		{/if}
		<p class="fuss">Die Zuordnungen gelten für alle. Deine Mitteilungen wählst du im <a href={pfad('/einstellungen/konto')}>Konto</a>.</p>
	</div>
</Unterseite>

<BesuchBlatt {blatt} {wahl} {bisher} onschliessen={() => (blatt = null)} />

<style>
	.inhalt {
		display: flex;
		flex-direction: column;
		overflow-wrap: anywhere;
	}
</style>
