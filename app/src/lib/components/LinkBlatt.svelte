<script lang="ts">
	/**
	 * Ein Link, den Hus genau einmal zeigt: eine Einladung oder ein neues Passwort. Gespeichert ist nur sein Hash.
	 * Nach der Kurzanleitung heißt die Adresse noch localhost. Damit öffnet ihn kein anderes Gerät, und das steht dann hier.
	 */
	import { onMount } from 'svelte';
	import Formblatt from './Formblatt.svelte';
	import { kopieren } from '#lib/kopieren';
	import { nur_hier } from '#lib/zugang';
	import { zuletzt } from '#lib/zuletzt.svelte';

	export type Link = { titel: string; adresse: string; text: string };
	let { link, onschliessen }: { /** `null`: zu. */ link: Link | null; onschliessen: () => void } = $props();
	const l = zuletzt(() => link);
	const allein = $derived(!!l.wert && nur_hier(l.wert.adresse));
	const port = $derived(allein ? new URL(l.wert!.adresse).port : '');
	let teilbar = $state(false);
	onMount(() => (teilbar = typeof navigator.share === 'function'));
	/** Abgebrochen ist keine Meldung wert. */
	const teilen = () => void navigator.share({ url: l.wert!.adresse }).catch(() => undefined);
</script>

<Formblatt offen={link !== null} titel={l.wert?.titel ?? ''} klein {onschliessen} onweg={l.leeren}>
	{#snippet rechts()}<button type="button" class="kopfknopf fett" onclick={onschliessen}>Fertig</button>{/snippet}
	<div class="blatt-karte">
		<p class="blatt-zeile adresse">{l.wert?.adresse}</p>
		{#if teilbar && !allein}<button type="button" class="blatt-knopfzeile" onclick={teilen}>Link teilen …</button>{/if}
		<button type="button" class="blatt-knopfzeile" onclick={() => void kopieren(l.wert!.adresse, 'Link')}>Link kopieren</button>
	</div>
	{#if allein}
		<p class="band warnung"><span>Dieser Link geht nur auf dem Rechner, auf dem Hus läuft. Andere Geräte brauchen dessen Adresse im Heimnetz: Trag sie in die .env neben der docker-compose.yml ein, etwa <code>ORIGIN=http://192.168.1.20{port && `:${port}`}</code>, und starte Hus mit <code>docker compose up -d</code> neu. Öffne es dann dort und erzeuge den Link noch einmal.</span></p>
	{/if}
	<p class="blatt-fussnote">{l.wert?.text}</p>
</Formblatt>

<style>
	.band {
		margin: var(--raum-4) 0 0;
		overflow-wrap: anywhere;
	}

	code {
		font-family: ui-monospace, monospace;
		font-size: 0.9em;
	}

	.adresse {
		font-family: ui-monospace, monospace;
		font-size: var(--fussnote);
		word-break: break-all;
		user-select: all;
		-webkit-user-select: all;
	}
</style>
