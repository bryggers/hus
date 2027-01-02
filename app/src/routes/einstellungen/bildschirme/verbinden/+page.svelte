<script lang="ts">
	import { onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { aktion_bestaetigt } from '#lib/aktion';
	import Feld from '#lib/components/Feld.svelte';
	import Unterseite from '#lib/components/Unterseite.svelte';
	import { eingabe } from '#lib/eingabe';
	import { pfad } from '#lib/pfad';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let name = $state('');
	let code = $state('');
	let fehler = $state('');
	let sendet = $state(false);
	let hier = true;
	onDestroy(() => (hier = false));

	async function verbinden() {
		if (sendet) return;
		sendet = true;
		fehler = '';
		const r = await aktion_bestaetigt<{ id: string }>('/einstellungen/bildschirme/verbinden?/verbinden', { code, name });
		if (!hier) return;
		if (r.ok) {
			const ziel = pfad('/einstellungen/bildschirme?anzeige=' + encodeURIComponent(r.daten.id));
			await goto(ziel, { replace: true, invalidate: ['app:einstellungen'] }).catch(() => location.replace(ziel));
			return;
		}
		sendet = false;
		fehler = r.fehler;
	}
</script>

<Unterseite titel="Bildschirm verbinden">
	{#if data.adresse}
		<form class="gruppe" method="POST" use:eingabe onsubmit={(e) => { e.preventDefault(); void verbinden(); }}>
			<p>Öffne auf dem Bildschirm <strong>{data.adresse}</strong> in einem Browser, in dem niemand bei Hus angemeldet ist.</p>
			<Feld label="Code vom Bildschirm" name="code" bind:wert={code} inputmode="numeric" autocomplete="off" required />
			<Feld label="Name des Bildschirms" name="name" bind:wert={name} maxlength={60} placeholder="z. B. Flur" autocomplete="off" required />
			<p>Verwende nur den Code, den du selbst auf dem Bildschirm siehst. Damit bekommt er ein eigenes Konto für die Wandansicht.</p>
			{#if fehler}<p role="alert">{fehler}</p>{/if}
			<ul class="liste"><li><button type="submit" class="zeile knopf" disabled={sendet}>{sendet ? 'Verbinden …' : 'Verbinden'}</button></li></ul>
		</form>
	{:else}
		<div class="gruppe"><p>Der Bildschirm braucht die eigene Adresse von Hus. Trage sie in Home Assistant in den Optionen der Hus-App unter „origin“ ein.</p></div>
	{/if}
</Unterseite>

<style>
	form {
		display: grid;
		gap: var(--raum-4);
	}

	p {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		padding: 0 var(--raum-4);
		overflow-wrap: anywhere;
	}

	strong { color: var(--text); }
	p[role="alert"] { color: var(--schwere-kritisch); }
</style>
