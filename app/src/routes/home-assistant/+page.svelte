<script lang="ts">
	import { untrack } from 'svelte';
	import { NUR_LESEN, rechte } from '#lib/ha_freigaben';
	import Schalter from '#lib/components/Schalter.svelte';
	import { aktion_bestaetigt } from '#lib/aktion';
	import Anmeldeseite from '#lib/components/Anmeldeseite.svelte';
	import { pfad } from '#lib/pfad';
	import { nach_safari } from '#lib/nach_safari';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	type Antwort = { erlaubt?: boolean; gespeichert?: boolean; fehler?: string };
	let form = $state<Antwort>({});
	let f = $state(untrack(() => ({ ...(data.zugang?.freigaben ?? NUR_LESEN) })));
	$effect.pre(() => {
		const anfrage = data.zugang ?? data.anfrage;
		if (anfrage) {
			f = { ...(data.zugang?.freigaben ?? NUR_LESEN) };
			form = {};
		}
	});

	async function antworten(wahl: string) {
		const anfrage = data.zugang ?? data.anfrage;
		if (sendet || !anfrage) return;
		sendet = true;
		try {
			const auswahl = Object.fromEntries(rechte.map((k) => [k, f[k] ? 'an' : 'aus']));
			const r = await aktion_bestaetigt<Antwort>('/home-assistant', { id: anfrage.id, zahl: data.anfrage?.zahl ?? '', wahl, ...auswahl });
			if ((data.zugang ?? data.anfrage)?.id === anfrage.id) form = r.ok ? r.daten : { fehler: r.fehler };
		} finally {
			sendet = false;
		}
	}
	let sendet = $state(false);
	let kopiert = $state('');
	const marketplace = 'https://my.home-assistant.io/redirect/marketplace_repository/?owner=bryggers&repository=hus-homeassistant&category=integration';

	async function kopieren() {
		if (!data.adresse) return;
		try {
			await navigator.clipboard.writeText(data.adresse);
			kopiert = 'Adresse kopiert';
		} catch {
			kopiert = 'Zum Kopieren die Adresse lange drücken und markieren.';
		}
	}
</script>

{#if form?.erlaubt !== undefined}
	<Anmeldeseite titel={form.erlaubt ? 'Zugriff erlaubt' : 'Anfrage abgelehnt'} symbol={form.erlaubt ? 'haken' : 'kreuz'}
		text={form.erlaubt ? 'Kehre zu Home Assistant zurück und bestätige dort, um Hus zu verbinden.' : 'Home Assistant hat keinen Zugriff erhalten.'}>
		<a class="neben" href={pfad('/')}>Zurück zu Hus</a>
	</Anmeldeseite>
{:else if form.gespeichert}
	<Anmeldeseite titel="Freigaben gespeichert" symbol="haken">
		<a class="haupt" href={pfad('/einstellungen/technik')}>Zurück zu Technik</a>
	</Anmeldeseite>
{:else if data.anfrage || data.zugang}
	<Anmeldeseite titel={data.zugang ? 'Freigaben' : 'Home Assistant verbinden?'}>
		{#if data.zugang}
			<p>{data.zugang.name} · {data.zugang.anfang}…</p>
		{:else if data.anfrage}
			<strong class="zahl">{data.anfrage.zahl}</strong>
			<p>Erlaube den Zugriff nur, wenn du die Einrichtung selbst gestartet hast und Home Assistant dieselbe Zahl zeigt.</p>
		{/if}
		<div class="rechte">
			<Schalter text="Hauszustand lesen" neben="Geräte, Räume, Maschinen und Abläufe" bind:checked={f.lesen} disabled={sendet} />
			{#if f.lesen}
				<Schalter text="Abläufe starten und nachholen" neben="Geschützte Abläufe bleiben gesperrt." bind:checked={f.ablaeufe} disabled={sendet} />
				<Schalter text="Rollläden bewegen" neben="Im Haus oder pro Raum" bind:checked={f.rolllaeden} disabled={sendet} />
				<Schalter text="Sicherheitsereignisse teilen" neben="Aktionen aus dem Protokoll, etwa an Türen und Toren" bind:checked={f.sicherheit} disabled={sendet} />
				<Schalter text="Passkey-Änderungen teilen" neben="Einrichten, Entfernen und Zurücksetzen" bind:checked={f.passkeys} disabled={sendet} />
				<Schalter text="Personennamen teilen" neben="Bei Abläufen und freigegebenen Ereignissen" bind:checked={f.namen} disabled={sendet} />
			{/if}
			<Schalter text="Rückverbindung erlauben" neben="Hus darf Zugang zu Home Assistant erhalten. Dort wählst du, was Hus darf. Bestehende Verbindungen bleiben erhalten." bind:checked={f.verbinden} disabled={sendet} />
		</div>
		{#if form.fehler}<p role="alert">{form.fehler}</p>{/if}
		{#if data.zugang}
			<button type="button" class="haupt" onclick={() => antworten('speichern')} disabled={sendet}>Speichern</button>
			<a class="neben" href={pfad('/einstellungen/technik')}>Abbrechen</a>
		{:else}
			<button type="button" class="haupt" onclick={() => antworten('ja')} disabled={sendet || (!f.lesen && !f.verbinden)}>Erlauben</button>
			<button type="button" class="neben" onclick={() => antworten('nein')} disabled={sendet}>Ablehnen</button>
		{/if}
	</Anmeldeseite>
{:else}
	<Anmeldeseite titel="Home Assistant verbinden" text="Installiere die Integration für Hus im Marketplace. Deine Daten bleiben hier.">
		<a class="haupt" href={marketplace} target="_blank" rel="noopener noreferrer external" onclick={nach_safari}>Im Marketplace öffnen</a>
		{#if data.adresse}
			<p>Gib in Home Assistant die Adresse von Hus ein und lass den API-Schlüssel leer.</p>
			<strong class="adresse">{data.adresse}</strong>
			<button class="neben" type="button" onclick={kopieren}>Adresse kopieren</button>
			{#if kopiert}<p class="klein" role="status">{kopiert}</p>{/if}
		{:else}
			<p>Gib in Home Assistant die IP-Adresse deines Servers samt Port ein. Die Adresse dieses Geräts funktioniert nur hier. Lass den API-Schlüssel leer.</p>
		{/if}
		<p>Öffne den Link in Home Assistant oder gib hier die sechsstellige Zahl ein.</p>
		{#if data.mitCode || form?.fehler}<p role="alert">{form?.fehler ?? 'Diese Zahl gilt nicht mehr. Prüfe sie oder beginne in Home Assistant erneut.'}</p>{/if}
		<form method="GET">
			<input aria-label="Zahl aus Home Assistant" name="code" inputmode="numeric" pattern={'[0-9]{6}'} maxlength="6" required placeholder="123456" autocomplete="off" />
			<button class="neben">Zahl prüfen</button>
		</form>
	</Anmeldeseite>
{/if}

<style>
	p { font-size: var(--unterzeile); }
	.rechte { text-align: start; }
	.zahl { font-size: 2rem; font-variant-numeric: tabular-nums; letter-spacing: 0.1em; }
	.adresse { overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
	input[name="code"] {
		width: 100%; min-height: var(--zeile); border: 1px solid var(--text-dritt);
		border-radius: var(--raum-2); color: var(--text); background: var(--flaeche);
		text-align: center; font: inherit; letter-spacing: 0.12em;
	}
</style>
