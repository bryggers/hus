<script lang="ts">
	/** Das eigene Passwort: ändern, oder eins festlegen, wenn das Konto bisher nur über einen Anbieter oder Home Assistant hereinkommt. */
	import Formblatt from './Formblatt.svelte';
	import { aktion, aktion_bestaetigt } from '#lib/aktion';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { oeffnungen } from '#lib/oeffnung';
	import { fest } from '#lib/umbruch';

	let {
		offen,
		neues = false,
		im_ingress = false,
		benutzername,
		onschliessen,
		ongeaendert
	}: { offen: boolean; /** Es gibt noch keins. */ neues?: boolean; /** In Home Assistant geöffnet. */ im_ingress?: boolean; benutzername: string; onschliessen: () => void; ongeaendert?: () => Promise<unknown> } = $props();
	const formular = $props.id();

	let name = $state('');
	let alt = $state('');
	let neu = $state('');
	let fehler = $state<string | null>(null);
	let sendet = $state(false);

	/** Eine späte Antwort gehört zu der Öffnung, aus der sie kam (lib/oeffnung.ts). */
	const blatt = oeffnungen();
	$effect(() => blatt.jetzt(offen));
	/** Ist das Blatt inzwischen zu oder ein anderes, steht es unten als Hinweis. */
	const melden = (text: string, noch_hier: boolean) => (noch_hier ? (fehler = text || null) : text && hinweis_zeigen({ text }, 5000));

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen) {
			name = benutzername;
			alt = '';
			neu = '';
			fehler = null;
		}
		war_offen = offen;
	});

	async function sichern(e: SubmitEvent) {
		e.preventDefault();
		if (sendet) return;
		const noch_hier = blatt.diese();
		sendet = true;
		const r = neues ? await aktion_bestaetigt('/einstellungen?/passwort_neu', { benutzername: name, neu }) : await aktion('/einstellungen?/passwort', { alt, neu });
		sendet = false;
		if (!r.ok) return void melden(r.fehler, noch_hier());
		if (noch_hier()) onschliessen();
		hinweis_zeigen({ text: neues ? 'Passwort festgelegt.' : 'Passwort geändert. Andere Geräte sind abgemeldet.' });
		await ongeaendert?.();
	}
</script>

<Formblatt {offen} ruht={!neu || (neues ? !name.trim() : !alt)} tippen={!neues} titel="Passwort" klein {onschliessen}>
	{#snippet links()}
		<button type="button" class="kopfknopf" onclick={onschliessen}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form={formular} class="kopfknopf fett" aria-disabled={sendet}>Sichern</button>
	{/snippet}

	<form id={formular} onsubmit={sichern} oninput={() => (fehler = null)} novalidate>
		<!-- Für Passwortmanager: Das neue Passwort gehört zu diesem Konto. -->
		{#if !neues}<input type="text" value={benutzername} autocomplete="username" hidden readonly />{/if}
		<div class="blatt-karte">
			{#if neues}
				<label class="blatt-zeile">
					<span>Benutzername</span>
					<input class="blatt-feld" type="text" bind:value={name} autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" />
				</label>
			{:else}
				<label class="blatt-zeile">
					<span>Bisher</span>
					<input class="blatt-feld" type="password" bind:value={alt} autocomplete="current-password" />
				</label>
			{/if}
			<label class="blatt-zeile">
				<span>Neu</span>
				<input class="blatt-feld" type="password" bind:value={neu} autocomplete="new-password" minlength="10" />
			</label>
		</div>
		{#if fehler}
			<p class="blatt-fussnote blatt-fehler" role="alert">{fest(fehler)}</p>
		{:else}
			<p class="blatt-fussnote">{neues ? `Mindestens 10\u00a0Zeichen. Damit kommst du auch ${im_ingress ? 'direkt herein, an Home Assistant vorbei' : 'herein, wenn der Anbieter nicht antwortet'}.` : 'Mindestens 10\u00a0Zeichen. Alle anderen Geräte werden dabei abgemeldet.'}</p>
		{/if}
	</form>
</Formblatt>
