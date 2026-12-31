<script lang="ts">
	/**
	 * Verbindung zu Home Assistant: Adresse und Token. „Verbinden“ prüft und
	 * sichert nur, wenn Home Assistant antwortet. Der gesicherte Token kommt
	 * nie zurück in den Browser. Darunter die Anleitung, zuerst der kurze Weg
	 * über die Integration; die Namen der Menüs
	 * sind wörtlich aus der deutschen Oberfläche (2026-12).
	 */
	import { goto } from '$app/navigation';
	import { navigating } from '$app/state';
	import Formblatt from './Formblatt.svelte';
	import { aktion_bestaetigt } from '#lib/aktion';
	import { griff, RUHE_MS } from '#lib/griff';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { nach_safari } from '#lib/nach_safari';
	import { oeffnungen } from '#lib/oeffnung';
	import { pfad } from '#lib/pfad';
	import { adresse_glatt } from '#lib/zugang';

	let { offen, url, abgelehnt = false, onschliessen, ongeaendert }: { offen: boolean; url: string | null; /** Den gesicherten Token kennt Home Assistant nicht mehr. */ abgelehnt?: boolean; onschliessen: () => void; ongeaendert: () => Promise<unknown> } = $props();
	const formular = $props.id();

	let adresse = $state('');
	let schluessel = $state('');
	let fehler = $state<string | null>(null);
	let sendet = $state(false);
	let sicher = $state(false);

	/** Führt direkt auf die richtige Seite drüben, sobald die Adresse steht. */
	const ziel = $derived.by(() => {
		const a = adresse_glatt(adresse);
		return a ? `${a}/profile/security` : null;
	});

	/** Eine späte Antwort gehört zu der Öffnung, aus der sie kam (lib/oeffnung.ts). */
	const blatt = oeffnungen();
	$effect(() => {
		blatt.jetzt(offen);
		return () => blatt.jetzt(false);
	});
	/** Ist das Blatt inzwischen zu oder ein anderes, steht es unten als Hinweis. */
	const melden = (text: string, noch_hier: boolean) => (noch_hier ? (fehler = text || null) : text && hinweis_zeigen({ text }, 5000));

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen) {
			adresse = url ?? '';
			schluessel = '';
			fehler = null;
			sicher = false;
		}
		war_offen = offen;
	});

	async function senden(was: 'verbinden' | 'trennen', felder: Record<string, string>) {
		if (sendet) return;
		const noch_hier = blatt.diese();
		sendet = true;
		fehler = null;
		const r = await aktion_bestaetigt<{ erstmals?: boolean }>(`/einstellungen/home-assistant?/${was}`, felder);
		if (r.ok) {
			hinweis_zeigen({ text: was === 'verbinden' ? 'Verbunden. Dein Haus wird eingelesen.' : 'Getrennt.' });
			if (r.daten.erstmals && noch_hier() && !navigating.to) {
				onschliessen();
				await goto(pfad('/jetzt'), { replace: true, refreshAll: true });
			} else {
				await ongeaendert();
				if (noch_hier()) onschliessen();
			}
		} else melden(r.fehler, noch_hier());
		sendet = false;
	}

	function verbinden(e: SubmitEvent) {
		e.preventDefault();
		void senden('verbinden', { url: adresse, schluessel });
	}
	function trennen() {
		if (!sicher) sicher = true;
		else void senden('trennen', {});
	}
</script>

<Formblatt fragt {offen} ruht={!adresse.trim() || (abgelehnt && !schluessel)} titel="Home Assistant" {onschliessen}>
	{#snippet links(weg)}<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>{/snippet}
	{#snippet rechts()}<button type="submit" form={formular} class="kopfknopf fett" aria-disabled={sendet}>{sendet ? 'Prüft …' : 'Verbinden'}</button>{/snippet}

	<form id={formular} onsubmit={verbinden} oninput={() => (fehler = null)} novalidate>
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Server</span>
				<input
					class="blatt-feld"
					type="url"
					inputmode="url"
					bind:value={adresse}
					placeholder="192.168.1.10"
					autocapitalize="none"
					autocorrect="off"
					spellcheck="false"
					autocomplete="off"
				/>
			</label>
			<label class="blatt-zeile">
				<span>Token</span>
				<input class="blatt-feld" type="password" bind:value={schluessel} placeholder={url && !abgelehnt ? 'unverändert' : 'eyJ…'} autocomplete="off" />
			</label>
		</div>
		{#if fehler}
			<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>
		{:else}
			<p class="blatt-fussnote">„Verbinden“ prüft beides und sichert erst, wenn es passt.</p>
		{/if}

		<h3 class="blatt-kopf">Mit der Integration</h3>
		<p class="blatt-text">Hast du in Home Assistant die Integration „Hus“, legt sie Benutzer und Token selbst an. Sie braucht dafür einen Schlüssel von Hus, den gibt es auf derselben Seite unter „Schlüssel für Programme“.</p>

		<h3 class="blatt-kopf">Von Hand</h3>
		<div class="blatt-karte">
			<ol class="anleitung">
				<li>In Home Assistant unter <strong>Einstellungen › Personen › Benutzer</strong> einen Benutzer „Hus“ anlegen, ohne Administratorrechte.</li>
				<li>Als dieser Benutzer anmelden, unten auf den Namen tippen, dann oben auf <strong>Sicherheit</strong>.</li>
				<li>Ganz unten bei <strong>Langlebige Zugriffstoken</strong> auf <strong>Token erstellen</strong>.</li>
				<li>Den Token kopieren und oben einsetzen. Home Assistant zeigt ihn nur dieses eine Mal.</li>
			</ol>
			{#if ziel}
				<a class="blatt-zeile" href={ziel} target="_blank" rel="noopener noreferrer external" onclick={nach_safari}><span>Seite „Sicherheit“</span><span class="auf">Öffnen <span aria-hidden="true">↗</span></span></a>
			{/if}
		</div>
		<p class="blatt-fussnote">Der Token bleibt auf dem Server von Hus. Räume, Etagen und Geräte liest Hus aus Home Assistant; was hier anders heißen soll, änderst du im Raum.</p>

		{#if url}
			<div class="blatt-karte">
				<button type="button" use:griff={{ was: String(sicher), ruhe: RUHE_MS }} class="blatt-knopfzeile blatt-rot" aria-live="polite" aria-disabled={sendet} onclick={() => sendet || trennen()}>
					{sicher ? 'Wirklich trennen?' : 'Verbindung trennen'}
				</button>
			</div>
		{/if}
	</form>
</Formblatt>

<style>
	.blatt-text {
		margin: 0 var(--raum-4);
		font-size: var(--unterzeile);
		color: var(--text-zweit);
	}

	.anleitung {
		margin: 0;
		padding: var(--raum-3) var(--raum-4) var(--raum-3) calc(var(--raum-4) + 1.4em);
		display: grid;
		gap: var(--raum-2);
	}

	/* Die Namen der Menüs drüben sind lang. */
	.anleitung li {
		overflow-wrap: anywhere;
	}

	.anleitung li::marker {
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	a.blatt-zeile {
		color: var(--text);
		text-decoration: none;
	}

	.auf {
		flex: none;
		white-space: nowrap;
		color: var(--akzent);
	}
</style>
