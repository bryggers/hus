<script lang="ts">
	import Wandbild from '#lib/components/Wandbild.svelte';
	import type { Bildausschnitt } from '#lib/wand';

	let { entity, name, vorhanden, bild = $bindable(), hell = $bindable() }: {
		entity: string; name: string; vorhanden: boolean; bild: Bildausschnitt; hell: number;
	} = $props();
	let fehlt = $state(false);
	const spielraum = $derived(100 - bild.breit);

	/** Beim Zoomen bleibt die Bildmitte auf derselben Stelle, bis der Ausschnitt an den Rand stößt. */
	function zoomen(breit: number) {
		const rand = (wert: number) => Math.max(0, Math.min(100 - breit, wert + (bild.breit - breit) / 2));
		bild = { x: rand(bild.x), y: rand(bild.y), breit };
	}
</script>

<div class="vorschau">
	{#if !vorhanden || fehlt}
		{[...name.trim()][0]?.toUpperCase()}
	{:else}
		<Wandbild weg={`/einstellungen/bildschirme/bild/${entity}`} alt="Vorschau an der Wand" onfehler={() => (fehlt = true)} ausschnitt={bild} {hell} />
	{/if}
</div>
{#if !vorhanden || fehlt}
	<p class="blatt-fussnote">{vorhanden ? 'Hus kann das Bild gerade nicht laden.' : 'In Home Assistant ist kein lokales Bild hinterlegt.'} An der Wand steht der Anfangsbuchstabe.</p>
{:else}
	<div class="blatt-karte">
		<label class="blatt-zeile"><span>Zoom</span><input type="range" min="0" max="90" value={spielraum} oninput={(e) => zoomen(100 - e.currentTarget.valueAsNumber)} /></label>
		{#if spielraum}
			<label class="blatt-zeile"><span>Waagerecht</span><input type="range" min="0" max={spielraum} step="0.5" bind:value={bild.x} /></label>
			<label class="blatt-zeile"><span>Senkrecht</span><input type="range" min="0" max={spielraum} step="0.5" bind:value={bild.y} /></label>
		{/if}
		<label class="blatt-zeile"><span>Helligkeit</span><input type="range" min="0.5" max="3" step="0.05" bind:value={hell} /></label>
		{#if spielraum || hell !== 1}
			<button type="button" class="blatt-knopfzeile" onclick={() => { bild = { x: 0, y: 0, breit: 100 }; hell = 1; }}>Bild zurücksetzen</button>
		{/if}
	</div>
{/if}

<style>
	.vorschau {
		position: relative;
		display: grid;
		place-items: center;
		width: 112px;
		height: 112px;
		margin: var(--raum-4) auto;
		overflow: hidden;
		border-radius: 50%;
		background: var(--flaeche);
		font-size: 50px;
		font-weight: 550;
	}
	input {
		width: 54%;
		min-width: 0;
		accent-color: var(--akzent);
	}
</style>
