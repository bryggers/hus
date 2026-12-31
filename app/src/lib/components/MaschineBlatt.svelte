<script lang="ts">
	/**
	 * Eine Maschine hinzufügen: welche es ist und woran Hus sie erkennt. Passt etwas dem Namen nach, ist es schon ausgesucht.
	 * Was es gibt, holt das Blatt erst beim Öffnen (routes/einstellungen/maschinen).
	 */
	import { untrack } from 'svelte';
	import Formblatt from './Formblatt.svelte';
	import { aktion } from '#lib/aktion';
	import type { Sorte } from '#lib/durchgang';
	import type { EinstellungenDaten } from '#lib/einstellungen';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { live_holen } from '#lib/live.svelte';
	import { fuer_sorte, SORTEN, type Quelle } from '#lib/maschinenquelle';
	import { neu_laden } from '#lib/netz';
	import { oeffnungen } from '#lib/oeffnung';
	import { pfad } from '#lib/pfad';
	import { zuletzt } from '#lib/zuletzt.svelte';

	let { offen, daten, onschliessen }: { offen: boolean; daten: Pick<EinstellungenDaten, 'bereiche'>; onschliessen: () => void } = $props();
	const formular = $props.id();
	const live = live_holen();
	const da = zuletzt(() => offen || null);
	const blatt = oeffnungen();
	$effect(() => blatt.jetzt(offen));

	/** `null`: noch unterwegs. */
	let quellen = $state.raw<Quelle[] | null>(null);
	let sorte = $state<Sorte>('waschmaschine');
	let id = $state('');
	let name = $state('');
	let raum = $state('');
	let fehler = $state<string | null>(null);
	let sendet = $state(false);

	const wahl = $derived(fuer_sorte(quellen ?? [], sorte));
	const quelle = $derived(quellen?.find((q) => q.id === id));
	const bereiche = $derived([...daten.bereiche].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })));
	function vorschlagen(s: Sorte) {
		sorte = s;
		id = fuer_sorte(quellen ?? [], s).passend[0]?.id ?? '';
		raum = quellen?.find((q) => q.id === id)?.raum ?? '';
		name = SORTEN.find((x) => x.sorte === s)!.name;
		fehler = null;
	}
	const melden = (text: string, noch_hier: boolean) => (noch_hier ? (fehler = text || null) : text && hinweis_zeigen({ text }, 5000));
	async function holen() {
		const noch_hier = blatt.diese();
		const l = await fetch(pfad('/einstellungen/maschinen')).then(async (r) => (r.ok ? ((await r.json()).quellen as Quelle[]) : null)).catch(() => null);
		if (!noch_hier()) return;
		quellen = l ?? [];
		if (!l) return void (fehler = 'Hus antwortet gerade nicht.');
		// Zuerst die, von der es offenbar eine gibt und die in Hus noch fehlt.
		const schon = new Set(Object.values(live.haus.geraete).flatMap((g) => (g.art === 'maschine' ? [g.symbol] : [])));
		const gibt_es = SORTEN.filter((s) => fuer_sorte(l, s.sorte).passend.length);
		vorschlagen((gibt_es.find((s) => !schon.has(s.sorte)) ?? gibt_es[0])?.sorte ?? 'waschmaschine');
	}
	$effect(() => {
		if (offen) untrack(() => ((quellen = null), (fehler = null), void holen()));
	});
	async function sichern(e: SubmitEvent) {
		e.preventDefault();
		if (sendet || !id) return;
		const noch_hier = blatt.diese();
		sendet = true;
		const r = await aktion('/einstellungen/geraete?/maschine', { id, sorte, name, raum });
		sendet = false;
		if (!r.ok) return void melden(r.fehler, noch_hier());
		await neu_laden();
		if (noch_hier()) onschliessen();
	}
</script>

<Formblatt fragt {offen} titel="Maschine" klein {onschliessen} onweg={da.leeren}>
	{#snippet links(weg)}<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>{/snippet}
	{#snippet rechts()}<button type="submit" form={formular} class="kopfknopf fett" aria-disabled={sendet || !id}>Sichern</button>{/snippet}
	{#if da.wert}
		<form id={formular} onsubmit={sichern}>
			<div class="segmente" role="group" aria-label="Welche">
				{#each SORTEN as s (s.sorte)}<button type="button" aria-pressed={sorte === s.sorte} onclick={() => vorschlagen(s.sorte)}>{s.name}</button>{/each}
			</div>
			<div class="blatt-karte">
				<label class="blatt-zeile">
					<span>Erkennen an</span>
					<select bind:value={id} disabled={!quellen} onchange={() => (raum = quelle?.raum ?? raum)}>
						<option value="">{quellen ? 'bitte wählen' : 'einen Moment …'}</option>
						{#if wahl.passend.length}<optgroup label="Passt dem Namen nach">{#each wahl.passend as q (q.id)}<option value={q.id}>{q.name}{q.wie === 'strom' ? '' : ' (sagt es selbst)'}</option>{/each}</optgroup>{/if}
						{#if wahl.andere.length}<optgroup label="Andere Steckdosen">{#each wahl.andere as q (q.id)}<option value={q.id}>{q.name}</option>{/each}</optgroup>{/if}
					</select>
				</label>
				<label class="blatt-zeile"><span>Name</span><input class="blatt-feld" type="text" bind:value={name} maxlength="60" autocomplete="off" /></label>
				<label class="blatt-zeile">
					<span>Raum</span>
					<select bind:value={raum}>
						<option value="">{quelle?.raum ? 'wie in Home Assistant' : 'keiner'}</option>
						{#each bereiche as b (b.id)}<option value={b.id}>{b.name}</option>{/each}
					</select>
				</label>
			</div>
			{#if fehler}<p class="blatt-fussnote fehler" role="alert">{fehler}</p>{/if}
			<p class="blatt-fussnote">
				{#if live.haus.leitung !== 'ja'}Hus ist gerade nicht mit Home Assistant verbunden. Woran sich eine Maschine erkennen ließe, weiß es erst danach.
				{:else if quellen && !fehler && !wahl.passend.length && !wahl.andere.length}Hus findet in Home Assistant keine Steckdose, die Watt misst, und keine Maschine, die sagt, was sie tut. Eins von beidem braucht es. Manche Maschine erkennt es erst, während sie läuft: Dann schalte sie ein und öffne das hier noch einmal.
				{:else if quelle?.wie === 'selbst'}Die Maschine sagt selbst, wann sie fertig ist.
				{:else}Hus sieht am Strom, wann sie fertig ist. Nach fünf Durchgängen weiß es auch, bis wann sie läuft.{/if}
			</p>
		</form>
	{/if}
</Formblatt>

<style>
	.segmente {
		margin: 0 0 var(--raum-4);
	}

	.segmente button {
		padding-inline: 2px;
		font-size: min(var(--unterzeile), 3.7cqi);
	}

	form {
		container-type: inline-size;
	}

	.fehler {
		color: var(--schwere-kritisch);
	}
</style>
