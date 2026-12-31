<script lang="ts">
	import Anmeldeseite from '#lib/components/Anmeldeseite.svelte';
	import Kontoformular from '#lib/components/Kontoformular.svelte';
	import type { ActionData, PageData } from './$types';
	import { pfad } from '#lib/pfad';

	let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

{#if data.meldung}
	<Anmeldeseite titel="Einladung gilt nicht" text={data.meldung}>
		<a class="neben" href={pfad('/anmelden')} data-sveltekit-reload>Zur Anmeldung</a>
	</Anmeldeseite>
{:else if data.anzeige}
	<Anmeldeseite
		titel="Bildschirm an der Wand"
		text={data.angemeldet
			? `Du bist schon als ${data.angemeldet} angemeldet. Öffne den Link auf dem Bildschirm in einem Browser, in dem niemand angemeldet ist.`
			: 'Lege für den Bildschirm ein eigenes Konto mit Passwort an. Er zeigt nur die Wandansicht und schaltet nichts.'}
	>
		{#if data.angemeldet}
			<a class="neben" href={pfad('/')}>Zu Hus</a>
		{:else}
			<Kontoformular {form} anzeige aktion="Bildschirm einrichten" />
		{/if}
	</Anmeldeseite>
{:else if data.angemeldet}
	<Anmeldeseite
		titel="Einladung zu Hus"
		text="Du bist schon als {data.angemeldet} angemeldet. Die Einladung ist für eine neue Person: Gib den Link weiter, statt ihn hier zu öffnen."
	>
		<a class="neben" href={pfad('/')}>Zu Hus</a>
	</Anmeldeseite>
{:else}
	<Anmeldeseite
		titel="Einladung zu Hus"
		text={data.lokal
			? 'Leg dein Konto an. Mit Benutzername und Passwort meldest du dich danach an.'
			: `Melde dich mit ${data.oidc?.name ?? 'SSO'} an, um die Einladung anzunehmen.`}
	>
		{#if data.lokal}
			<Kontoformular {form} />
		{/if}
		{#if data.oidc}
			<a class={data.lokal ? 'neben' : 'haupt'} href={pfad(data.oidc.weg)} data-sveltekit-reload>
				Mit {data.oidc.name} annehmen
			</a>
		{/if}
	</Anmeldeseite>
{/if}
