<script lang="ts">
	/**
	 * Überschrift einer Gruppe mit der Zahl daneben (`.kopf` in app.css).
	 *
	 * iOS gibt die Teile einer Überschrift einzeln frei, und VoiceOver läse „Überfällig,
	 * Überschrift“ und dann „3, Überschrift“. Trägt sie dagegen selbst einen Namen und sind
	 * die Teile still, ist sie ein Halt: „Überfällig, 3 Aufgaben“.
	 */
	let {
		titel,
		zahl = null,
		worte,
		leise = false
	}: {
		titel: string;
		/** Oder was sonst daneben steht, etwa ein Betrag. Leer: nur der Titel. */
		zahl?: string | number | null;
		/** Einzahl und Mehrzahl, nur zum Vorlesen. */
		worte?: [string, string];
		/** Grau, über Einstellungen und Angaben. Über Inhalten in der Farbe des Textes. */
		leise?: boolean;
	} = $props();

	const gesagt = $derived(worte && zahl !== null ? `${zahl} ${worte[zahl === 1 ? 0 : 1]}` : zahl);
</script>

<h2 class={leise ? undefined : 'kopf'} aria-label={gesagt ? `${titel}, ${gesagt}` : titel}>
	<span aria-hidden="true">{titel}</span>
	{#if zahl}<span class="anzahl" aria-hidden="true">{zahl}</span>{/if}
</h2>

<style>
	/* Fürs Layout nur Text: Als eigener Kasten bräche ein langer Titel bei großer Schrift anders um. */
	span:not(.anzahl) {
		display: contents;
	}
</style>
