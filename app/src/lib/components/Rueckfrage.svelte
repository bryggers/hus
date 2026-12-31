<script lang="ts">
	/** Bist du es? Mit dem Passwort oder noch einmal beim Anbieter, bevor jemand Zugang bekommt (lib/bestaetigung.svelte.ts). */
	import { page } from '$app/state';
	import Formblatt from './Formblatt.svelte';
	import { frage } from '#lib/bestaetigung.svelte';
	import { kann_face_id } from '#lib/passkey_holen';
	import { pfad } from '#lib/pfad';
	import { fest } from '#lib/umbruch';
	import { zuletzt } from '#lib/zuletzt.svelte';

	const formular = $props.id();
	let passwort = $state('');
	const offen = $derived(frage.offen !== null);
	/** Beim Zugehen bleibt stehen, was dastand. */
	const f = zuletzt(() => frage.offen);
	const fehler = $derived(f.wert?.fehler ?? null);
	const prueft = $derived(frage.offen?.prueft ?? false);
	const anbieter = $derived(f.wert?.anbieter ?? null);
	/** Ließe sich hier ein Passkey einrichten, wie unter „Konto“? Erst fragen, wenn das Blatt aufgeht: Der Server weiß nicht, was der Browser kann. */
	const schneller = $derived(!!f.wert && kann_face_id() && page.data.passkey_geht && page.data.benutzer?.rolle === 'alles');

	$effect(() => {
		// Neu gefragt, beim ersten Mal oder nach einem falschen.
		if (frage.offen && !frage.offen.prueft) passwort = '';
	});

	function senden(e: SubmitEvent) {
		e.preventDefault();
		if (passwort && !prueft) frage.offen?.antworten(passwort);
	}
	const abbrechen = () => frage.offen?.antworten(null);
	/* Danach ist „Weiter“ gesperrt. Wer mit VoiceOver oder Tastatur darauf stand, soll nicht oben von vorn beginnen, sondern im Feld. */
	let [feld, weiter]: (HTMLElement | undefined)[] = $state([]);
	$effect(() => {
		if (frage.offen?.fehler && document.activeElement === weiter) feld?.focus();
	});
	const zum_anbieter = () => (location.href = pfad(`/anmelden/oidc?bestaetigen&weiter=${encodeURIComponent(page.url.pathname)}`));
</script>

<Formblatt {offen} tippen={!anbieter} titel="Bist du es?" klein onschliessen={abbrechen}>
	{#snippet links()}<button type="button" class="kopfknopf" onclick={abbrechen}>Abbrechen</button>{/snippet}
	{#snippet rechts()}{#if !anbieter}<button type="submit" form={formular} class="kopfknopf fett" disabled={!passwort && !prueft} aria-disabled={prueft} bind:this={weiter}>{prueft ? 'Prüft …' : 'Weiter'}</button>{/if}{/snippet}

	{#if anbieter}
		<div class="blatt-karte"><button type="button" class="blatt-knopfzeile" onclick={zum_anbieter}>Bei {anbieter} anmelden</button></div>
		<p class="blatt-fussnote">Dafür meldest du dich noch einmal bei {anbieter} an. Danach bist du wieder auf dieser Seite und hast zehn Minuten Zeit, ohne dass Hus noch einmal fragt. Was gerade im Formular steht, geht dabei verloren.</p>
	{:else}
		<form id={formular} onsubmit={senden} novalidate>
			<input type="text" value={page.data.benutzer?.benutzername ?? ''} autocomplete="username" hidden readonly />
			<div class="blatt-karte">
				<label class="blatt-zeile">
					<span>Dein Passwort</span>
					<input class="blatt-feld" type="password" bind:value={passwort} autocomplete="current-password" bind:this={feld} />
				</label>
			</div>
			{#if fehler}
				<p class="blatt-fussnote blatt-fehler" role="alert">{fest(fehler)}</p>
			{:else}
				<p class="blatt-fussnote">Das ändert, wer hineinkommt oder was Hus darf.{#if schneller}{' '}Mit {page.data.passkey_wort} geht die Rückfrage schneller, einrichten kannst du das unter Einstellungen.{/if}</p>
			{/if}
		</form>
	{/if}
</Formblatt>
