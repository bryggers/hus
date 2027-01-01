<script lang="ts">
	import { tick, untrack } from 'svelte';
	import Formblatt from '#lib/components/Formblatt.svelte';
	import Schalter from '#lib/components/Schalter.svelte';
	import { aktion_bestaetigt } from '#lib/aktion';
	import { ANSICHTEN, NEUE_ANZEIGE, mit_auto, mit_maschinen, mit_muell, mit_personen, mit_plan, mit_strom, mit_tipp, type Anzeige, type Ansicht } from '#lib/anzeige';
	import { etagen_folge } from '#lib/etagen';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { live_holen } from '#lib/live.svelte';
	import { neu_laden } from '#lib/netz';
	import { oeffnungen } from '#lib/oeffnung';
	import type { PageData } from './$types';

	let { data, id, onschliessen }: { data: PageData; id: string; onschliessen: () => void } = $props();
	const live = live_holen();
	const formular = $props.id();
	const offen = oeffnungen();
	const etagen = $derived([...data.etagen].sort(etagen_folge));
	const personen = $derived(data.bisher.unterwegs?.personen ?? []);
	const raeume = $derived(live.haus.raeume);
	let a = $state<Anzeige>({ ...NEUE_ANZEIGE });
	let name = $state('');
	let vorher = $state('');
	let fehler = $state('');
	let sendet = $state(false);
	const etage = $derived(a.etage || etagen[0]?.id || '');
	const geraete = $derived(data.bedienbar.map((k) => live.haus.geraete[k]).filter((g) => g && raeume.some((r) => r.id === g.raum && r.etage === etage)));
	const personenwahl = $derived(a.personen.filter((k) => personen.some((p) => p.entity === k)));
	const bereit = $derived(!sendet && !!name.trim() && (!a.nacht || a.nacht.von !== a.nacht.bis));

	$effect(() => {
		const ziel = id;
		offen.jetzt(ziel);
		if (!ziel) return;
		untrack(() => {
			const alt = data.anzeigen[ziel];
			name = data.personen.find((p) => p.id === ziel)?.anzeigename ?? '';
			vorher = JSON.stringify([name, alt ?? null]);
			a = alt ? $state.snapshot(alt) : { ...NEUE_ANZEIGE, ansicht: 'klassisch', personen: personen.map((p) => p.entity) };
			fehler = '';
		});
	});

	function wechseln(neu: Ansicht) {
		if (!mit_tipp(neu)) a.bedienen = [];
		if (!mit_personen(neu)) a.personen = [];
		if (neu === 'nacht') a.nacht = null;
		a.ansicht = neu;
	}

	function waehlen(liste: string[], k: string, an: boolean) {
		return an ? [...liste, k] : liste.filter((x) => x !== k);
	}

	async function sichern() {
		if (!bereit) return;
		const hier = offen.diese();
		fehler = '';
		sendet = true;
		const anzeige = JSON.stringify({ ...a, personen: personenwahl });
		const r = await aktion_bestaetigt('/einstellungen/bildschirme?/anzeige', { id, vorher, name, anzeige });
		if (r.ok || r.fehler) await neu_laden('app:einstellungen');
		sendet = false;
		if (r.ok) {
			if (hier()) onschliessen();
		} else if (hier()) {
			fehler = r.fehler;
			await tick();
			if (hier()) document.getElementById(formular)?.querySelector('[role=alert]')?.scrollIntoView({ block: 'nearest' });
		}
		else if (r.fehler) hinweis_zeigen({ text: r.fehler });
	}
</script>

<Formblatt offen={!!id} titel="Bildschirm" fragt ruht={!bereit} {onschliessen}>
	{#snippet links(weg)}<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>{/snippet}
	{#snippet rechts()}<button type="submit" form={formular} class="kopfknopf fett" aria-disabled={!bereit}>Sichern</button>{/snippet}
	<form id={formular} onsubmit={(e) => { e.preventDefault(); void sichern(); }}>
		<div class="blatt-karte">
			<label class="blatt-zeile"><span>Name</span><input class="blatt-feld" type="text" bind:value={name} maxlength="60" required autocomplete="off" /></label>
			<label class="blatt-zeile"><span>Ansicht</span>
				<select bind:value={() => a.ansicht, wechseln}>
					{#each Object.entries(ANSICHTEN) as [k, text]}<option value={k}>{text}</option>{/each}
				</select>
			</label>
			{#if mit_plan(a.ansicht)}
				<label class="blatt-zeile"><span>Etage</span>
					<select bind:value={() => a.etage, (k) => { a.etage = k; a.bedienen = []; }}>
						<option value="">{a.ansicht === 'klassisch' ? 'Alle' : 'Automatisch'}</option>
						{#each etagen as e}<option value={e.id}>{e.name}</option>{/each}
						{#if a.etage && !etagen.some((e) => e.id === a.etage)}<option value={a.etage}>{a.etage} (fehlt)</option>{/if}
					</select>
				</label>
			{/if}
			{#if !mit_tipp(a.ansicht) || a.nacht}
				<label class="blatt-zeile"><span>{mit_tipp(a.ansicht) ? 'Temperatur nachts' : 'Temperatur'}</span>
					<select bind:value={a.klima}>
						<option value="">Automatisch</option>
						{#each raeume.filter((r) => r.temperatur !== null || r.id === a.klima) as r}<option value={r.id}>{r.name}</option>{/each}
						{#if a.klima && !raeume.some((r) => r.id === a.klima)}<option value={a.klima}>{a.klima} (fehlt)</option>{/if}
					</select>
				</label>
			{/if}
		</div>
		{#if mit_auto(a.ansicht) || mit_strom(a.ansicht) || mit_muell(a.ansicht)}
			<div class="blatt-karte">
				{#if mit_auto(a.ansicht)}<Schalter text="Auto" neben={data.bisher.auto?.name ?? 'Unter „Bildschirme“ einrichten'} bind:checked={a.auto} />{/if}
				{#if mit_strom(a.ansicht)}<Schalter text="Strom" bind:checked={a.strom} />{/if}
				{#if mit_muell(a.ansicht)}<Schalter text="Müllabfuhr" bind:checked={a.muell} />{/if}
			</div>
		{/if}
		{#if mit_maschinen(a.ansicht)}
			<h2 class="blatt-kopf">Maschinen</h2>
			<div class="blatt-karte">
				<Schalter text={a.ansicht === 'waesche' ? 'Alle Waschmaschinen und Trockner' : 'Alle Maschinen'} neben="Auch neu hinzugefügte" checked={a.maschinen === null} onchange={(an) => { a.maschinen = an ? null : []; }} />
				{#if a.maschinen}
					{#each data.maschinen as g (g.id)}
						<Schalter text={g.name} checked={a.maschinen.includes(g.id)} onchange={(an) => { a.maschinen = waehlen(a.maschinen ?? [], g.id, an); }} />
					{/each}
				{/if}
			</div>
		{/if}
		{#if mit_personen(a.ansicht) && personen.length}
			<h2 class="blatt-kopf">Unterwegs</h2>
			<div class="blatt-karte">
				{#each personen as p (p.entity)}
					<Schalter text={data.wahl.personen.find((q) => q.id === p.entity)?.name ?? p.entity} checked={a.personen.includes(p.entity)} onchange={(an) => { a.personen = waehlen(a.personen, p.entity, an); }} />
				{/each}
			</div>
			<p class="blatt-fussnote">Jeder vor dem Bildschirm sieht Bild und Aufenthaltsort der ausgewählten Personen.</p>
		{/if}
		{#if a.ansicht !== 'nacht'}
			<div class="blatt-karte">
				<Schalter text="Nachts nur Uhr und Temperatur" checked={!!a.nacht} onchange={(an) => { a.nacht = an ? { von: 22, bis: 7 } : null; }} />
				{#if a.nacht}
					{#each ['von', 'bis'] as k}
						<label class="blatt-zeile"><span>{k === 'von' ? 'Von' : 'Bis'}</span>
							<select bind:value={a.nacht[k === 'von' ? 'von' : 'bis']}>
								{#each Array(24) as _, i}<option value={i}>{i} Uhr</option>{/each}
							</select>
						</label>
					{/each}
				{/if}
			</div>
			{#if a.nacht && a.nacht.von === a.nacht.bis}<p class="blatt-fussnote blatt-fehler" role="alert">Wähle zwei verschiedene Uhrzeiten.</p>{/if}
		{/if}
		{#if a.nacht || a.ansicht === 'nacht'}<p class="blatt-fussnote">Bei Alarm und wenn es klingelt, meldet sich Hus auch nachts.</p>{/if}
		{#if mit_tipp(a.ansicht)}
			<h2 class="blatt-kopf">Bedienung</h2>
			<p class="blatt-fussnote">Jeder am Bildschirm kann diese Lampen und Rollläden bedienen. Ein Tipp auf einen Raum schaltet die ausgewählten Lampen. Nachtlichter bleiben ausgenommen.</p>
			{#if a.bedienen.length}
				<div class="blatt-karte"><button type="button" class="blatt-knopfzeile" onclick={() => (a.bedienen = [])}>Alle Freigaben aufheben</button></div>
			{/if}
			{#each raeume as r (r.id)}
				{@const im_raum = geraete.filter((g) => g.raum === r.id)}
				{#if im_raum.length}
					<h3 class="blatt-kopf">{r.name}</h3>
					<div class="blatt-karte">
						{#each im_raum as g (g.id)}
							<Schalter text={g.name} symbol={g.symbol} checked={a.bedienen.includes(g.id)} onchange={(an) => {
								if (an) a.etage = etage;
								a.bedienen = waehlen(a.bedienen, g.id, an);
							}} />
						{/each}
					</div>
				{/if}
			{/each}
			{#if !geraete.length}<p class="blatt-fussnote">Auf dieser Etage gibt es gerade keine passenden Geräte.</p>{/if}
		{/if}
		{#if fehler}<p role="alert" class="blatt-fussnote blatt-fehler">{fehler}</p>{/if}
	</form>
</Formblatt>
