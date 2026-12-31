<script lang="ts">
	import { untrack } from 'svelte';
	import Formblatt from '#lib/components/Formblatt.svelte';
	import { WARTEN_S } from '#lib/abwesend';
	import { aktion_bestaetigt } from '#lib/aktion';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { neu_laden } from '#lib/netz';
	import { oeffnungen } from '#lib/oeffnung';
	import type { PageData } from './$types';

	type Art = 'klingel' | 'kamera' | 'paket';
	type Eintrag = { id: string; name: string };
	let { blatt, wahl, bisher, onschliessen }: Pick<PageData, 'wahl' | 'bisher'> & {
		blatt: { art: Art; id: string } | null;
		onschliessen: () => void;
	} = $props();
	const formular = $props.id();
	const offen = oeffnungen();
	const titel = { klingel: 'Klingel', kamera: 'Personensensor', paket: 'Paketablage' };
	let art = $state<Art>('klingel');
	let id = $state('');
	let entity = $state('');
	let bei = $state('');
	let tuer = $state('');
	let ort = $state('');
	let wort = $state('');
	let fehler = $state('');
	let sendet = $state(false);
	let vorher = $state('null');
	const felder = () => ({ art, id, entity, bei, tuer, ort, wort });

	// Eine Änderung auf einem anderen Gerät darf die offenen Felder nicht überschreiben.
	function anfangen(was: Art, ziel: string) {
		const k = was === 'klingel' ? bisher.klingel : null;
		const kamera = was === 'kamera' && ziel ? bisher.kameras.find((x) => x.id === ziel) : null;
		const ablage = was === 'paket' && ziel ? bisher.ablagen.find((x) => x.id === ziel) : null;
		vorher = JSON.stringify(k ?? kamera ?? ablage ?? null);
		art = was;
		id = ziel;
		entity = k?.entity ?? kamera?.person ?? '';
		bei = k?.bei ?? '';
		tuer = k?.tuer ?? '';
		ort = kamera?.ort ?? ablage?.paket ?? '';
		wort = ablage?.paket_tuer ?? '';
		fehler = '';
	}
	$effect(() => {
		offen.jetzt(blatt);
		const jetzt = blatt;
		if (jetzt) untrack(() => anfangen(jetzt.art, jetzt.id));
	});

	const vorhanden = $derived(vorher !== 'null');
	const ereignis = $derived(entity.startsWith('event.'));
	const arten = $derived(wahl.quellen.find((q) => q.id === entity)?.arten ?? []);
	const kamera = $derived(wahl.kameras.find((x) => x.id === id));
	const ablagen = $derived(wahl.ablagen.filter((x) => x.id === id || !bisher.ablagen.some((a) => a.id === x.id)));
	const quellen = $derived(wahl.quellen.filter((q) => art === 'kamera'
		? /^(binary_sensor|input_boolean)\./.test(q.id) && (bisher.kameras.some((k) => k.id === id && k.person === q.id) || !bisher.kameras.some((k) => k.person === q.id))
		: q.id === bisher.klingel?.entity || !bisher.ablagen.some((a) => a.id === q.id)));
	const passend = $derived(art === 'kamera' ? /person|human|mensch/i : /klingel|gong|doorbell|chime/i);
	const passt = (q: Eintrag) => passend.test(q.name + ' ' + q.id);
	const zuerst = $derived(quellen.filter(passt));
	const andere = $derived(quellen.filter((q) => !passt(q)));
	const doppelt = $derived.by(() => {
		const gesehen = new Set<string>();
		const doppelt = new Set<string>();
		for (const q of new Map([...quellen, ...wahl.tueren].map((x) => [x.id, x])).values()) {
			if (gesehen.has(q.name)) doppelt.add(q.name);
			gesehen.add(q.name);
		}
		return doppelt;
	});
	const bereit = $derived(!sendet && (art === 'paket' ? !!id && !!ort.trim() && !!bisher.klingel : !!entity));

	const schreiben = (felder: Record<string, string>) => aktion_bestaetigt<{ nr?: string }>('/einstellungen/klingel?/sichern', felder);
	async function sichern(weg = false) {
		if (sendet || (!weg && !bereit)) return;
		const hier = offen.diese();
		fehler = '';
		sendet = true;
		const r = await schreiben({ ...felder(), vorher, entfernen: weg ? 'ja' : 'nein' });
		if (r.ok || r.fehler) await neu_laden('app:einstellungen');
		sendet = false;
		if (!r.ok) {
			if (hier()) fehler = r.fehler;
			else if (r.fehler) hinweis_zeigen({ text: r.fehler });
			return;
		}
		if (hier()) onschliessen();
		const nr = r.daten.nr;
		if (nr) hinweis_zeigen({ text: 'Zuordnung entfernt.', rueckgaengig: async () => {
			const r = await schreiben({ zurueck: nr });
			if (!r.ok && r.fehler) hinweis_zeigen({ text: r.fehler });
			await neu_laden();
		} });
	}
</script>

{#snippet optionen(liste: Eintrag[])}
	{#each liste as q (q.id)}
		<option value={q.id}>{q.name}{doppelt.has(q.name) ? ` (${q.id})` : ''}</option>
	{/each}
{/snippet}

<Formblatt offen={!!blatt} titel={titel[art]} klein fragt ruht={!bereit} {onschliessen}>
	{#snippet links(weg)}<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>{/snippet}
	{#snippet rechts()}<button type="submit" form={formular} class="kopfknopf fett" aria-disabled={!bereit}>Sichern</button>{/snippet}
	<form id={formular} onsubmit={(e) => { e.preventDefault(); void sichern(); }}>
		<div class="blatt-karte">
			{#if art === 'kamera'}
				<div class="blatt-zeile"><span>Kamera</span><span>{kamera?.name ?? id}</span></div>
			{/if}
			{#if art !== 'paket'}
				<label class="blatt-zeile">
					<span>{art === 'klingel' ? 'Taster' : 'Sensor'}</span>
					<select bind:value={entity} onchange={(e) => {
						bei = '';
						if (tuer === e.currentTarget.value) tuer = '';
					}}>
						<option value="" disabled>bitte wählen</option>
						{#if entity && !quellen.some((q) => q.id === entity)}<option value={entity} disabled>{entity} (fehlt)</option>{/if}
						{#if zuerst.length}<optgroup label="Passt dem Namen nach">{@render optionen(zuerst)}</optgroup>{/if}
						{#if andere.length}<optgroup label="Weitere aus Home Assistant">{@render optionen(andere)}</optgroup>{/if}
					</select>
				</label>
			{/if}
			{#if art === 'klingel'}
				{#if ereignis}
					<label class="blatt-zeile"><span>Ereignis</span>
						{#if arten.length}
							<select bind:value={bei}>
								<option value="">jedes</option>
								{#if bei && !arten.includes(bei)}<option value={bei}>{bei}</option>{/if}
								{#each arten as a}<option value={a}>{a}</option>{/each}
							</select>
						{:else}
							<input class="blatt-feld" type="text" bind:value={bei} placeholder="jedes" maxlength="40" autocapitalize="none" autocorrect="off" />
						{/if}
					</label>
				{:else if entity}
					<label class="blatt-zeile"><span>Beim Klingeln</span>
						<select value={bei || 'on'} onchange={(e) => (bei = e.currentTarget.value)}><option value="on">geht an</option><option value="off">geht aus</option></select>
					</label>
				{/if}
				<label class="blatt-zeile"><span>Tür dazu</span>
					<select bind:value={tuer}>
						<option value="">keine</option>
						{#if tuer && !wahl.tueren.some((t) => t.id === tuer)}<option value={tuer}>{tuer} (fehlt)</option>{/if}
						{@render optionen(wahl.tueren.filter((t) => t.id !== entity))}
					</select>
				</label>
			{:else}
				{#if art === 'paket'}
					{#if vorhanden}
						<div class="blatt-zeile"><span>Kontakt</span><span>{ablagen.find((x) => x.id === id)?.name ?? id}</span></div>
					{:else}
						<label class="blatt-zeile"><span>Kontakt</span><select bind:value={id}><option value="" disabled>bitte wählen</option>{@render optionen(ablagen)}</select></label>
					{/if}
				{/if}
				<label class="blatt-zeile"><span>Ort</span><input class="blatt-feld" type="text" bind:value={ort} placeholder={art === 'kamera' ? 'im Garten' : 'im Schuppen'} maxlength="40" autocomplete="off" required={art === 'paket'} /></label>
				{#if art === 'paket'}
					<label class="blatt-zeile"><span>Was aufgeht</span><input class="blatt-feld" type="text" bind:value={wort} placeholder="die Tür" maxlength="40" autocomplete="off" /></label>
				{/if}
			{/if}
		</div>
		{#if fehler}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>{/if}
		<p class="blatt-fussnote">
			{#if art !== 'paket' && !quellen.length}
				{art === 'kamera' ? 'In Home Assistant fehlt ein freier Sensor, der eine Person meldet.' : 'Hus findet in Home Assistant kein Ereignis und keinen Taster.'}
			{:else if art === 'klingel'}
				{#if !entity}Wähle den Klingeltaster aus Home Assistant.
				{:else if !ereignis}Ist der Taster in Ruhe an, wähle „geht aus“.
				{:else if !arten.length}Trage die Ereignisart aus Home Assistant ein, etwa „ring“. Bleibt das Feld leer, zählt jedes Ereignis.
				{:else if !bei && arten.length > 1}Wähle das Ereignis fürs Klingeln. Bei „jedes“ kann auch Bewegung zählen.{/if}
				{#if tuer}Im Konto kannst du „nach {WARTEN_S} Sekunden“ wählen. Öffnet jemand vorher, bleibt dein Handy still.{/if}
				{#if wahl.ablagen.some((t) => t.id === entity)}Als Taster meldet dieser Kontakt keine Türöffnung mehr.{/if}
			{:else if art === 'kamera'}
				Wähle einen Sensor, der nur bei Personen angeht. Die Mitteilung heißt „Person {ort.trim() || `vor der ${kamera?.name ?? 'Kamera'}`}“. Nur Erwachsene sehen die Bilder.
			{:else}
				{#if !bisher.klingel}Ohne Klingel meldet Hus keine Pakete.
				{:else}Die Mitteilung heißt „Paket {ort.trim() || 'im Schuppen'}“. Nach dem Klingeln ging {wort.trim() || 'die Tür'} kurz auf.{/if}
			{/if}
		</p>
		{#if vorhanden}
			{#if art === 'klingel' && bisher.ablagen.length}<p class="blatt-fussnote">Ohne Klingel pausieren die Paketmeldungen. Die Ablageorte bleiben gespeichert.</p>{/if}
			<div class="blatt-karte"><button type="button" class="blatt-knopfzeile blatt-rot" disabled={sendet} onclick={() => void sichern(true)}>Zuordnung entfernen</button></div>
		{/if}
	</form>
</Formblatt>

<style>
	.blatt-zeile > span + span {
		text-align: right;
		overflow-wrap: anywhere;
	}
</style>
