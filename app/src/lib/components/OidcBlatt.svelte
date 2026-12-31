<script lang="ts">
	/**
	 * OpenID Connect eintragen. „Sichern“ fragt den Anbieter und übernimmt es nur,
	 * wenn er antwortet. Das gesicherte Secret kommt nie zurück in den Browser.
	 */
	import Formblatt from './Formblatt.svelte';
	import Schalter from './Schalter.svelte';
	import { aktion_bestaetigt } from '#lib/aktion';
	import { griff, RUHE_MS } from '#lib/griff';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { kopieren } from '#lib/kopieren';
	import { oeffnungen } from '#lib/oeffnung';
	import { zuletzt } from '#lib/zuletzt.svelte';

	type Oidc = { issuer: string; client_id: string; mit_secret: boolean; name: string; scopes: string; anmeldung: 'eingeladen' | 'alle'; gruppen: string[]; emails: string[]; gruppen_kind: string[] };
	let {
		offen,
		oidc,
		rueckruf,
		onschliessen,
		ongeaendert
	}: { offen: boolean; oidc: Oidc | null; rueckruf: string | null; onschliessen: () => void; ongeaendert: () => Promise<unknown> } = $props();
	const formular = $props.id();
	/** Erst beim Öffnen, sonst sähe VoiceOver in der Rückfrage darüber nichts (components/AblaufBlatt.svelte). */
	const da = zuletzt(() => offen || null);

	const SEITE = '/einstellungen/anmeldung';
	let issuer = $state('');
	let client_id = $state('');
	let mit_secret = $state(true);
	let client_secret = $state('');
	let name = $state('');
	let scopes = $state('');
	/** Wer ohne Einladung ein Konto bekommt. */
	let neue = $state<'niemand' | 'bestimmte' | 'alle'>('niemand');
	let gruppen = $state('');
	let emails = $state('');
	let gruppen_kind = $state('');
	let fehler = $state<string | null>(null);
	let sendet = $state(false);
	let sicher = $state(false);

	/** Eine späte Antwort gehört zu der Öffnung, aus der sie kam (lib/oeffnung.ts). */
	const blatt = oeffnungen();
	$effect(() => blatt.jetzt(offen));
	/** Ist das Blatt inzwischen zu oder ein anderes, steht es unten als Hinweis. */
	const melden = (text: string, noch_hier: boolean) => (noch_hier ? (fehler = text || null) : text && hinweis_zeigen({ text }, 5000));

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen) {
			issuer = oidc?.issuer ?? '';
			client_id = oidc?.client_id ?? '';
			mit_secret = oidc ? oidc.mit_secret : true;
			client_secret = '';
			name = oidc && oidc.name !== 'SSO' ? oidc.name : '';
			scopes = oidc?.scopes ?? '';
			gruppen = oidc?.gruppen.join(', ') ?? '';
			emails = oidc?.emails.join(', ') ?? '';
			gruppen_kind = oidc?.gruppen_kind.join(', ') ?? '';
			neue = gruppen || emails ? 'bestimmte' : oidc?.anmeldung === 'alle' ? 'alle' : 'niemand';
			fehler = null;
			sicher = false;
		}
		war_offen = offen;
	});

	async function sichern(e: SubmitEvent) {
		e.preventDefault();
		if (sendet) return;
		const noch_hier = blatt.diese();
		sendet = true;
		fehler = null;
		const r = await aktion_bestaetigt(`${SEITE}?/oidc`, {
			issuer,
			client_id,
			// Leer gelassen, obwohl eins da ist: Das alte bleibt, also gar nicht erst schicken.
			...(!mit_secret ? { client_secret: '' } : client_secret || !oidc?.mit_secret ? { client_secret } : {}),
			name,
			scopes,
			anmeldung: neue === 'alle' ? 'alle' : 'eingeladen',
			gruppen: neue === 'bestimmte' ? gruppen : '',
			emails: neue === 'bestimmte' ? emails : '',
			gruppen_kind
		});
		sendet = false;
		if (!r.ok) return void melden(r.fehler, noch_hier());
		await ongeaendert();
		if (noch_hier()) onschliessen();
		hinweis_zeigen({ text: 'Der Anbieter antwortet, gesichert.' });
	}

	async function ausschalten() {
		if (!sicher) {
			sicher = true;
			return;
		}
		const noch_hier = blatt.diese();
		sendet = true;
		const r = await aktion_bestaetigt(`${SEITE}?/oidc_weg`);
		sendet = false;
		if (noch_hier()) sicher = false;
		if (!r.ok) return void melden(r.fehler, noch_hier());
		await ongeaendert();
		if (noch_hier()) onschliessen();
	}
</script>

<Formblatt fragt {offen} ruht="unveraendert" titel="Anbieter" {onschliessen} onweg={da.leeren}>
	{#snippet links(weg)}<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>{/snippet}
	{#snippet rechts()}<button type="submit" form={formular} class="kopfknopf fett" aria-disabled={sendet}>{sendet ? 'Prüft …' : 'Sichern'}</button>{/snippet}

	{#if da.wert}<form id={formular} onsubmit={sichern} oninput={() => (fehler = null)} novalidate>
		{#if fehler}<p class="blatt-fussnote blatt-fehler oben" role="alert">{fehler}</p>{/if}

		<h3 class="blatt-kopf erster">Beim Anbieter eintragen</h3>
		<div class="blatt-karte">
			<p class="blatt-zeile adresse">{rueckruf}</p>
			<button type="button" class="blatt-knopfzeile" onclick={() => void kopieren(rueckruf ?? '', 'Rückruf-Adresse')}>Rückruf-Adresse kopieren</button>
		</div>
		<p class="blatt-fussnote">Dort eine Anwendung für Hus anlegen, mit dieser Adresse als Redirect-URI. Danach steht dort alles Weitere.</p>

		<h3 class="blatt-kopf">Hier eintragen</h3>
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Adresse</span>
				<input class="blatt-feld" type="url" inputmode="url" bind:value={issuer} placeholder="https://auth.example.net/…" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off" />
			</label>
			<label class="blatt-zeile">
				<span>Client-ID</span>
				<input class="blatt-feld" type="text" bind:value={client_id} placeholder="hus" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off" />
			</label>
			<Schalter text="Mit Client-Secret" bind:checked={mit_secret} />
			{#if mit_secret}
				<label class="blatt-zeile">
					<span>Secret</span>
					<input class="blatt-feld" type="password" bind:value={client_secret} placeholder={oidc?.mit_secret ? 'unverändert' : ''} autocomplete="off" />
				</label>
			{/if}
			<label class="blatt-zeile">
				<span>Name am Knopf</span>
				<input class="blatt-feld" type="text" bind:value={name} maxlength="40" placeholder="SSO" autocomplete="off" />
			</label>
		</div>
		<p class="blatt-fussnote">Die Adresse heißt beim Anbieter Issuer oder Aussteller. Ohne Secret ist Hus dort ein öffentlicher Client, das geht mit PKCE auch.</p>

		<h3 class="blatt-kopf">Wer ein Konto bekommt</h3>
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Ohne Einladung</span>
				<select bind:value={neue}>
					<option value="niemand">niemand</option>
					<option value="bestimmte">bestimmte Personen</option>
					<option value="alle">alle vom Anbieter</option>
				</select>
			</label>
			{#if neue === 'bestimmte'}
				<label class="blatt-zeile">
					<span>Gruppen</span>
					<input class="blatt-feld" type="text" bind:value={gruppen} placeholder="haushalt" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off" />
				</label>
				<label class="blatt-zeile">
					<span>E-Mail</span>
					<input class="blatt-feld" type="text" inputmode="email" bind:value={emails} placeholder="anna@example.net, @example.org" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off" />
				</label>
			{/if}
			<label class="blatt-zeile">
				<span>Gruppen für Kinder</span>
				<input class="blatt-feld" type="text" bind:value={gruppen_kind} placeholder="keine" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off" />
			</label>
		</div>
		<p class="blatt-fussnote">Mehrere mit Komma trennen. Wer in einer Gruppe für Kinder ist, fängt als „Kind“ an, alle anderen dürfen alles. Nennt der Anbieter keine Gruppen, fangen alle als „Kind“ an. Eingeladene kommen immer herein.</p>

		<h3 class="blatt-kopf">Selten nötig</h3>
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Scopes</span>
				<input class="blatt-feld" type="text" bind:value={scopes} placeholder="openid profile email" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off" />
			</label>
		</div>

		{#if oidc}
			<div class="blatt-karte">
				<button type="button" use:griff={{ was: String(sicher), ruhe: RUHE_MS }} class="blatt-knopfzeile blatt-rot" aria-live="polite" aria-disabled={sendet} onclick={() => sendet || void ausschalten()}>{sicher ? 'Wirklich ausschalten?' : 'OpenID Connect ausschalten'}</button>
			</div>
		{/if}
	</form>{/if}
</Formblatt>

<style>
	.erster {
		margin-top: var(--raum-2);
	}

	.oben {
		padding-bottom: var(--raum-3);
	}

	.adresse {
		font-family: ui-monospace, monospace;
		font-size: var(--fussnote);
		word-break: break-all;
		user-select: all;
		-webkit-user-select: all;
	}

	form :global(.blatt-karte + .blatt-karte) {
		margin-top: var(--raum-5);
	}
</style>
