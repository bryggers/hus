<script lang="ts">
	import { afterNavigate, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import Symbol from '#lib/components/Symbol.svelte';
	import Unterseite from '#lib/components/Unterseite.svelte';
	import { live_holen } from '#lib/live.svelte';
	import { mit_durchgang, quelle_fuer, type Eintrag, type Sensorfeld } from '#lib/maschinen';
	import { pfad } from '#lib/pfad';
	import MaschineBlatt from './MaschineBlatt.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const live = live_holen();
	let blatt = $state.raw<Eintrag | 'neu' | null>(null);
	afterNavigate(({ type }) => {
		const p = page.url.searchParams;
		if (type === 'popstate' || !(p.has('neu') || p.has('maschine'))) return;
		blatt = p.has('neu') ? 'neu' : data.maschinen.find((m) => m.id === p.get('maschine')) ?? null;
		replaceState(pfad('/einstellungen/maschinen'), {});
	});

	function beschreibung(m: Eintrag) {
		const w = data.wahl;
		const liste = m.schalter ? w.schalter : m.sorte === 'usv' ? w.binaer : m.id === m.sensoren.leistung ? w.leistung : w.status;
		const q = liste.find((q) => q.id === m.id);
		const raum = data.bereiche.find((b) => b.id === (m.raum ?? q?.raum))?.name;
		const fehlt = !q || Object.entries(m.sensoren).some(([k, id]) => !w[quelle_fuer[k as Sensorfeld]].some((s) => s.id === id));
		const wie = mit_durchgang(m.sorte) ? (m.sensoren.leistung ? 'Messsteckdose' : 'Status der Maschine') : '';
		const hinweis = fehlt && live.haus.leitung === 'ja' ? (!q && m.schalter ? 'Schalter fehlt' : 'Sensor fehlt') : !m.sichtbar ? 'Ausgeblendet' : wie;
		return [raum, hinweis].filter(Boolean).join(' · ');
	}
</script>

<Unterseite titel="Maschinen">
	{#if live.haus.leitung !== 'ja'}<p class="band" role="status">Die Verbindung zu Home Assistant fehlt. Du kannst Maschinen weiterhin entfernen.</p>{/if}
	<section class="gruppe">
		<ul class="liste">
			{#each data.maschinen as m (m.id)}
				{@const neben = beschreibung(m)}
				<li><button type="button" class="zeile" onclick={() => (blatt = m)}>
					<Symbol name={m.sorte} groesse="24px" />
					<span class="inhalt"><span class="haupt">{m.name}</span>{#if neben}<span class="neben">{neben}</span>{/if}</span>
					<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
				</button></li>
			{/each}
			<li><button type="button" class="zeile knopf" onclick={() => (blatt = 'neu')}>Maschine hinzufügen</button></li>
		</ul>
		{#if !data.maschinen.length}
			<p class="fuss">Wähle die Waschmaschine, den Trockner oder die Spülmaschine und den Sensor, der meldet, wann sie läuft. Hier kannst du auch Backofen, Dampfgarer, Kaffeemaschine, Gartenpumpe und USV einrichten.</p>
		{/if}
	</section>
	{#if data.mitteilungen.maschinen.length || data.mitteilungen.stoerung.length}
		<div class="gruppe"><ul class="liste"><li><a class="zeile knopf" href={pfad('/einstellungen/konto#mitteilungen')}>Meine Mitteilungen</a></li></ul></div>
	{/if}
</Unterseite>

<MaschineBlatt {blatt} {data} onschliessen={() => (blatt = null)} />

<style>
	.inhalt {
		display: flex;
		flex-direction: column;
		overflow-wrap: anywhere;
	}
</style>
