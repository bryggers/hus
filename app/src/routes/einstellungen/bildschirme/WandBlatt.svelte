<script lang="ts">
	import { untrack } from 'svelte';
	import Formblatt from '#lib/components/Formblatt.svelte';
	import { aktion_bestaetigt } from '#lib/aktion';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { neu_laden } from '#lib/netz';
	import { oeffnungen } from '#lib/oeffnung';
	import { autolaenge, ORTSLAENGE } from '#lib/wandwahl';
	import Bild from './Bild.svelte';
	import Quelle from '#lib/components/Quelle.svelte';
	import type { PageData } from './$types';

	type Art = 'auto' | 'muell' | 'unterwegs' | 'ort';
	let { blatt, wahl, bisher, onschliessen }: Pick<PageData, 'wahl' | 'bisher'> & {
		blatt: { art: Art; id: string } | null;
		onschliessen: () => void;
	} = $props();
	const formular = $props.id();
	const offen = oeffnungen();
	const titel = { auto: 'Auto', muell: 'Müllabfuhr', unterwegs: 'Unterwegs', ort: 'Ortsname' };
	const entfernen = { auto: 'Auto entfernen', muell: 'Zuordnung entfernen', unterwegs: 'Person entfernen', ort: 'Ortsnamen entfernen' };
	const gemeldet = { auto: 'Auto entfernt.', muell: 'Zuordnung entfernt.', unterwegs: 'Person entfernt.', ort: 'Ortsname entfernt.' };
	let art = $state<Art>('auto');
	let id = $state('');
	let vorher = $state('null');
	let entity = $state('');
	let name = $state('');
	let symbol = $state('');
	let reichweite = $state('');
	let stand = $state('');
	let preis = $state('');
	let bei = $state('on');
	let platz = $state(1);
	let bild = $state({ x: 0, y: 0, breit: 100 });
	let hell = $state(1);
	let zone = $state('');
	let eigene = $state('');
	let fehler = $state('');
	let sendet = $state(false);

	function anfangen(was: Art, ziel: string) {
		const a = was === 'auto' ? bisher.auto : null;
		const m = was === 'muell' ? bisher.muell : null;
		const plan = bisher.unterwegs;
		const p = was === 'unterwegs' ? plan?.personen.find((p) => p.entity === ziel) : null;
		vorher = JSON.stringify(bisher[was === 'ort' ? 'unterwegs' : was]);
		art = was;
		id = ziel;
		entity = a?.entity ?? m?.entity ?? p?.entity ?? '';
		name = was === 'ort' && ziel ? plan?.orte?.[ziel] ?? '' : a?.name ?? '';
		symbol = a?.symbol ?? (a ? '' : 'zapfsaeule');
		reichweite = a?.reichweite ?? '';
		stand = a?.stand ?? '';
		preis = a?.preis ?? '';
		bei = m?.bei ?? 'on';
		platz = (p ? plan!.personen.indexOf(p) : plan?.personen.length ?? 0) + 1;
		bild = p?.ausschnitt ? { ...p.ausschnitt } : { x: 0, y: 0, breit: 100 };
		hell = p?.hell ?? 1;
		zone = eigene = fehler = '';
	}
	$effect(() => {
		offen.jetzt(blatt);
		const jetzt = blatt;
		if (jetzt) untrack(() => anfangen(jetzt.art, jetzt.id));
	});

	const vorhanden = $derived(art === 'unterwegs' || art === 'ort' ? !!id : vorher !== 'null');
	const laenge = $derived(autolaenge(!!symbol, !!preis));
	const personen = $derived(bisher.unterwegs?.personen ?? []);
	const frei = $derived(wahl.personen.filter((q) => !personen.some((p) => p.entity === q.id)));
	const person = $derived(wahl.personen.find((p) => p.id === entity));
	const plaetze = $derived(personen.length + (id ? 0 : 1));
	const zonen = $derived(wahl.zonen.filter((z) => !Object.hasOwn(bisher.unterwegs?.orte ?? {}, z)));
	const ort = $derived(id || zone || eigene.trim());
	const bereit = $derived(!sendet && (art === 'ort' ? !!ort && !!name.trim() : !!entity && (art !== 'auto' || (!!name.trim() && name.trim().length <= laenge))));
	const schreiben = (felder: Record<string, string>) => aktion_bestaetigt<{ nr?: string }>('/einstellungen/bildschirme?/sichern', felder);

	async function sichern(weg = false) {
		if (sendet || (!weg && !bereit)) return;
		const hier = offen.diese();
		const meldung = gemeldet[art];
		fehler = '';
		sendet = true;
		const r = await schreiben({ art, id, vorher, entfernen: weg ? 'ja' : 'nein', entity, name, symbol, reichweite, stand, preis, bei,
			platz: String(platz), hell: String(hell), breit: String(bild.breit), x: String(bild.x), y: String(bild.y), zone: ort });
		if (r.ok || r.fehler) await neu_laden('app:einstellungen');
		sendet = false;
		if (!r.ok) {
			if (hier()) fehler = r.fehler;
			else if (r.fehler) hinweis_zeigen({ text: r.fehler });
			return;
		}
		if (hier()) onschliessen();
		const nr = r.daten.nr;
		if (nr) hinweis_zeigen({ text: meldung, rueckgaengig: async () => {
			const r = await schreiben({ zurueck: nr });
			if (!r.ok && r.fehler) hinweis_zeigen({ text: r.fehler });
			await neu_laden('app:einstellungen');
		} });
	}
</script>

<Formblatt offen={!!blatt} titel={titel[art]} klein={art !== 'unterwegs'} fragt ruht={!bereit} {onschliessen}>
	{#snippet links(weg)}<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>{/snippet}
	{#snippet rechts()}<button type="submit" form={formular} class="kopfknopf fett" aria-disabled={!bereit}>Sichern</button>{/snippet}
	<form id={formular} onsubmit={(e) => { e.preventDefault(); void sichern(); }}>
		{#if art === 'auto'}
			<div class="blatt-karte">
				<label class="blatt-zeile"><span>Name</span><input class="blatt-feld" type="text" bind:value={name} placeholder="Kombi" autocomplete="off" /></label>
				<label class="blatt-zeile"><span>Symbol</span>
					<select bind:value={symbol}>
						<option value="zapfsaeule">Zapfsäule</option>
						<option value="energie">Akku</option>
						<option value="">keins</option>
						{#if symbol && !['zapfsaeule', 'energie'].includes(symbol)}<option value={symbol}>{symbol}</option>{/if}
					</select>
				</label>
				<Quelle titel="Tank oder Akku" liste={wahl.tank} bind:wert={entity} passend={/tank|fuel|ladung|ladezustand|charge|fahrzeug|auto/i} />
			</div>
			{#if name.trim().length > laenge}
				<p class="blatt-fussnote blatt-fehler" role="alert">Kürze den Namen auf höchstens {laenge} Zeichen.</p>
			{:else if !wahl.tank.length}
				<p class="blatt-fussnote">Hus braucht einen Sensor aus Home Assistant, der die Füllung in Prozent meldet.</p>
			{/if}
			<div class="blatt-karte">
				<Quelle titel="Reichweite" liste={wahl.reichweite} bind:wert={reichweite} optional passend={/reichweite|range/i} />
				<Quelle titel="Letzte Meldung" liste={wahl.stand} bind:wert={stand} optional />
				<Quelle titel="Kraftstoffpreis" liste={wahl.preis} bind:wert={preis} optional passend={/diesel|benzin|tank|super|e10|e5/i} />
			</div>
			<p class="blatt-fussnote">Ohne Reichweite in Kilometern zeigt Hus den Füllstand in Prozent.{stand ? ' Liegt die letzte Meldung über eine Woche zurück, wird die Anzeige blass.' : ''}</p>
			{#if wahl.preis.find((p) => p.id === preis)?.statistik === false}
				<p class="blatt-fussnote">Ohne Langzeitstatistik in Home Assistant kann Hus den Preis anzeigen, aber nicht mit anderen Tagen vergleichen.</p>
			{/if}
		{:else if art === 'muell'}
			<div class="blatt-karte">
				<Quelle titel="Meldung von" liste={wahl.muell} bind:wert={entity} passend={/müll|muell|tonne|abfuhr|abfall|trash|garbage|waste/i} />
				<label class="blatt-zeile"><span>Tonnen draußen bei</span>
					<select bind:value={bei}><option value="on">an</option><option value="off">aus</option></select>
				</label>
			</div>
			<p class="blatt-fussnote">Am Vortag ab 16 Uhr erinnert Hus ans Rausstellen. Meldet der Sensor oder Schalter „{bei === 'on' ? 'an' : 'aus'}“, verschwindet die Erinnerung. Hus schaltet nichts.</p>
			{#if !wahl.muell.length}<p class="blatt-fussnote">Lege in Home Assistant einen Schalter als Helfer an, den du beim Rausstellen antippst.</p>{/if}
		{:else if art === 'unterwegs'}
			<div class="blatt-karte">
				{#if id}
					<div class="blatt-zeile"><span>Person</span><span>{person?.name ?? `${id} (fehlt)`}</span></div>
				{:else}
					<Quelle titel="Person" liste={frei} bind:wert={entity} onwechsel={() => { bild = { x: 0, y: 0, breit: 100 }; hell = 1; }} />
				{/if}
				{#if plaetze > 1}
					<label class="blatt-zeile"><span>Platz von links</span>
						<select bind:value={platz}>{#each Array(plaetze) as _, i}<option value={i + 1}>{i + 1}</option>{/each}</select>
					</label>
				{/if}
			</div>
			<p class="blatt-fussnote">Jeder vor dem Bildschirm sieht Bild und Aufenthaltsort. Ohne eigenen Ortsnamen erscheint der volle Zonenname. Frag die Person vorher.</p>
			{#if person}
				{#key person.id}<Bild {entity} name={person.name} vorhanden={person.bild} bind:bild bind:hell />{/key}
			{/if}
		{:else}
			<div class="blatt-karte">
				{#if id}
					<div class="blatt-zeile"><span>Zone</span><span>{id}</span></div>
				{:else}
					{#if zonen.length}
						<label class="blatt-zeile"><span>Zone</span><select bind:value={zone}>
							<option value="">selbst eingeben</option>
							{#each zonen as z}<option value={z}>{z}</option>{/each}
						</select></label>
					{/if}
					{#if !zone}<label class="blatt-zeile"><span>In Home Assistant</span><input class="blatt-feld" type="text" bind:value={eigene} maxlength="255" placeholder="Zonenname" /></label>{/if}
				{/if}
				<label class="blatt-zeile"><span>An der Wand</span><input class="blatt-feld" type="text" bind:value={name} maxlength={ORTSLAENGE} placeholder="Einkaufen" autocomplete="off" /></label>
			</div>
			<p class="blatt-fussnote">Der Name gilt für alle Personen. {id ? 'Entfernst du ihn, steht wieder der volle Name der Zone an der Wand.' : 'Bis neun Zeichen bleibt die Schrift groß.'}</p>
		{/if}
		{#if fehler}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>{/if}
		{#if vorhanden}
			{#if art === 'unterwegs' && personen.length === 1 && Object.keys(bisher.unterwegs?.orte ?? {}).length}
				<p class="blatt-fussnote">Mit der letzten Person entfernst du auch die eigenen Ortsnamen.</p>
			{/if}
			<div class="blatt-karte"><button type="button" class="blatt-knopfzeile blatt-rot" disabled={sendet} onclick={() => void sichern(true)}>{entfernen[art]}</button></div>
		{/if}
	</form>
</Formblatt>

<style>
	.blatt-zeile > span + span {
		text-align: right;
		overflow-wrap: anywhere;
	}
</style>
