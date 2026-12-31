<script lang="ts">
	/**
	 * Was eine Einrichtungsdatei ändert, bevor sie gilt (lib/geladen.ts): was neu oder anders wird, was dabei wegfällt, und was sie
	 * nennt, obwohl es das hier nicht gibt. Geladen wird erst mit dem Knopf, und danach steht unten „Rückgängig“.
	 */
	import Formblatt from './Formblatt.svelte';
	import Zeile from './Zeile.svelte';
	import { aktion_bestaetigt } from '#lib/aktion';
	import { fremd_text, fremd_zeile, geladen_text, HOECHSTENS, type Geladen, type Posten, type Vorschau } from '#lib/geladen';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { neu_laden } from '#lib/netz';
	import { oeffnungen } from '#lib/oeffnung';
	import { fest } from '#lib/umbruch';
	import { zuletzt } from '#lib/zuletzt.svelte';

	let { ansicht, onschliessen }: { /** `null`: zu. */ ansicht: { datei: File; v: Vorschau } | null; onschliessen: () => void } = $props();
	const b = zuletzt(() => ansicht);
	const v = $derived(b.wert?.v);
	const aendert_etwas = $derived(!!v && v.anders.length + v.weg.length > 0);

	/** Eine späte Antwort gehört zu der Öffnung, aus der sie kam (lib/oeffnung.ts). */
	const blatt = oeffnungen();
	$effect(() => blatt.jetzt(ansicht));
	let fehler = $state<string | null>(null);
	let sendet = $state(false);
	$effect(() => {
		if (ansicht) fehler = null;
	});
	/** Ist das Blatt inzwischen zu oder ein anderes, steht es unten als Hinweis. */
	const melden = (text: string, noch_hier: boolean) => (noch_hier ? (fehler = text || null) : text && hinweis_zeigen({ text }, 5000));

	async function laden() {
		if (!ansicht || sendet) return;
		const noch_hier = blatt.diese();
		sendet = true;
		fehler = null;
		const r = await aktion_bestaetigt<Geladen>('/einstellungen/geraete?/laden', { datei: ansicht.datei });
		sendet = false;
		if (!r.ok) return void melden(r.fehler, noch_hier());
		if (noch_hier()) onschliessen();
		const { nr } = r.daten;
		const text = geladen_text(r.daten);
		hinweis_zeigen({ text, ...(nr ? { rueckgaengig: () => zurueck(nr, text) } : {}) }, 10_000);
		await neu_laden();
	}
	/** Was daraus wurde, sagt der Hinweis selbst: Auf dieser Seite ist nichts davon zu sehen. */
	async function zurueck(nr: string, text: string): Promise<false> {
		const r = await aktion_bestaetigt<{ blieb: number }>('/einstellungen/geraete?/zuruecknehmen', { nr });
		// Kam keine Antwort oder hat jemand die Rückfrage abgebrochen, steht „Rückgängig“ wieder da. Zweimal gilt es trotzdem nur einmal.
		if (!r.ok) hinweis_zeigen({ text: r.fehler || text, ...(r.unklar || !r.fehler ? { rueckgaengig: () => zurueck(nr, text) } : {}) }, 10_000);
		else hinweis_zeigen({ text: r.daten.blieb ? 'Zurückgenommen, bis auf das, woran inzwischen jemand etwas geändert hat.' : 'Zurückgenommen. Es gilt wieder, was vorher da war.' }, 5000);
		await neu_laden();
		return false;
	}
</script>

<!-- Beides ganz: Was sich ändert, ist schon gezählt, und unter dem, was wegfällt, kann ein Schutz sein. -->
{#snippet posten(titel: string, l: Posten[])}
	{#if l.length}
		<h3 class="blatt-kopf">{titel}</h3>
		<ul class="liste">
			{#each l as p, i (i)}<Zeile titel={p.titel} neben={p.neben} />{/each}
		</ul>
	{/if}
{/snippet}

<Formblatt offen={ansicht !== null} titel="Einrichtung" klein {onschliessen} onweg={b.leeren}>
	{#snippet links()}{#if aendert_etwas}<button type="button" class="kopfknopf" onclick={onschliessen}>Abbrechen</button>{/if}{/snippet}
	{#snippet rechts()}
		{#if aendert_etwas}<button type="button" class="kopfknopf fett" aria-disabled={sendet} onclick={() => void laden()}>{sendet ? 'Lädt …' : 'Laden'}</button>
		{:else}<button type="button" class="kopfknopf fett" onclick={onschliessen}>Fertig</button>{/if}
	{/snippet}
	{#if v}
		{#if fehler}<p class="blatt-fussnote blatt-fehler" role="alert">{fest(fehler)}</p>{/if}
		{@render posten('Ändert sich', v.anders)}
		{@render posten('Fällt weg', v.weg)}
		{#if v.fremd?.length}
			<h3 class="blatt-kopf">Gibt es hier nicht</h3>
			<ul class="liste">
				{#each v.fremd.slice(0, HOECHSTENS) as f (f.was + f.id)}<Zeile titel={f.id} neben={fremd_zeile(f)} />{/each}
			</ul>
			<p class="blatt-fussnote">{fremd_text(v.fremd, v.gibt)}</p>
		{/if}
		<p class="blatt-fussnote unten">
			{aendert_etwas ? 'Alles andere bleibt, wie es ist. Gleich danach lässt es sich noch zurücknehmen.' : 'Damit ändert sich nichts.'}
			{#if !v.fremd}Ob alles zum Haus passt, weiß Hus erst mit Home Assistant.{/if}
		</p>
	{/if}
</Formblatt>

<style>
	.unten {
		margin-top: var(--raum-3);
	}
</style>
