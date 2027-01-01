<script lang="ts">
	/**
	 * Schlüssel für die Integration in Home Assistant und eigene Skripte
	 * (docs/api.md, aus Pleje). Neu angelegt steht er genau einmal da, danach
	 * nur noch sein Anfang.
	 */
	import { onDestroy } from 'svelte';
	import Formblatt from './Formblatt.svelte';
	import { aktion, aktion_bestaetigt } from '#lib/aktion';
	import { ansagen } from '#lib/ansage';
	import { griff, RUHE_MS } from '#lib/griff';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { kopieren } from '#lib/kopieren';
	import { klaeren } from '#lib/netz';
	import { oeffnungen } from '#lib/oeffnung';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { datum } from '#lib/zeit';
	import { zuletzt } from '#lib/zuletzt.svelte';

	type Schluessel = { id: string; name: string; anfang: string; bereich: string; freigaben: object | null; von: string | null; zuletztBenutztAm: string | null };
	let {
		offen,
		schluessel,
		adresse,
		onschliessen,
		ongeaendert
	}: { offen: boolean; schluessel: Schluessel[]; adresse: string | null; onschliessen: () => void; ongeaendert: () => Promise<unknown> } = $props();
	const formular = $props.id();
	/** Erst beim Öffnen, sonst sähe VoiceOver in der Rückfrage darüber nichts (components/AblaufBlatt.svelte). */
	const da = zuletzt(() => offen || null);

	const SEITE = '/einstellungen/home-assistant';
	let name = $state('');
	let bereich = $state('integration');
	let neu = $state<{ name: string; klartext: string } | null>(null);
	let fehler = $state<string | null>(null);
	let sendet = $state(false);
	let sicher = $state<string | null>(null);

	/** Es gibt ihn nur einmal zu sehen. Vergessen darf das Blatt ihn erst, wenn er dastand: Er kann auch ankommen, während es zugeht. */
	let gezeigt = false;
	$effect(() => {
		if (offen && neu) gezeigt = true;
	});
	function vergessen() {
		if (gezeigt) neu = null;
		gezeigt = false;
	}

	/** Eine späte Antwort gehört zu der Öffnung, aus der sie kam (lib/oeffnung.ts). */
	const blatt = oeffnungen();
	$effect(() => blatt.jetzt(offen));
	/** Ist das Blatt inzwischen zu oder ein anderes, steht es unten als Hinweis. */
	const melden = (text: string, noch_hier: boolean) => (noch_hier ? (fehler = text || null) : text && hinweis_zeigen({ text }, 5000));

	/** Solange nicht klar ist, ob einer angelegt wurde, ruht der Knopf. Warum, steht so lange da, auch wenn jemand weitertippt oder das Blatt inzwischen zu war. */
	let unklar = $state<string | null>(null);
	let hier = true;
	onDestroy(() => (hier = false));

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen) {
			name = schluessel.some((s) => s.name === 'Home Assistant') ? '' : 'Home Assistant';
			bereich = name ? 'integration' : 'lesen';
			fehler = null;
			sicher = null;
		}
		war_offen = offen;
	});

	function benutzt(iso: string | null): string {
		if (!iso) return 'noch nie benutzt';
		const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
		return min < 3 ? 'gerade benutzt' : min < 90 ? `vor ${min}\u00a0Min. benutzt` : `zuletzt am ${datum(iso, { day: 'numeric', month: 'short', year: 'numeric' })}`;
	}

	async function anlegen(e: SubmitEvent) {
		e.preventDefault();
		if (sendet) return;
		const noch_hier = blatt.diese();
		sendet = true;
		fehler = null;
		const r = await aktion_bestaetigt<{ name: string; klartext: string }>(`${SEITE}?/schluessel_neu`, { name, bereich });
		if (!r.ok) {
			melden(r.fehler, noch_hier());
			if (r.unklar) {
				unklar = r.fehler;
				await klaeren(() => hier);
				unklar = null;
			}
			sendet = false;
			return;
		}
		sendet = false;
		// Es gibt ihn nur einmal zu sehen: Ist das Blatt inzwischen zu, steht er beim nächsten Öffnen da. Was dort schon getippt ist, bleibt.
		neu = r.daten;
		if (noch_hier()) {
			name = '';
			ansagen(`Schlüssel „${neu.name}“ angelegt. Er steht oben, nur dieses eine Mal.`);
		}
		await ongeaendert();
	}

	/** Dann heißt der Knopf schon wieder wie zuvor, und das liest `aria-live` nicht noch einmal vor. */
	let geht = $state<string | null>(null);
	async function widerrufen(id: string) {
		if (sicher !== id) {
			sicher = id;
			return;
		}
		sicher = null;
		geht = id;
		const noch_hier = blatt.diese();
		const r = await aktion(`${SEITE}?/schluessel_weg`, { id });
		if (r.ok) ansagen('Schlüssel widerrufen.');
		else melden(r.fehler, noch_hier());
		await ongeaendert();
		geht = null;
	}
</script>

<Formblatt {offen} ruht={!name.trim()} titel="Schlüssel" klein {onschliessen} onweg={() => (vergessen(), da.leeren())}>
	{#snippet links()}<button type="button" class="kopfknopf" onclick={onschliessen}>Fertig</button>{/snippet}
	{#snippet rechts()}<button type="submit" form={formular} class="kopfknopf fett" aria-disabled={sendet}>Anlegen</button>{/snippet}

	{#if neu}
		<h3 class="blatt-kopf">Neu: {neu.name}</h3>
		<div class="blatt-karte">
			<p class="blatt-zeile klartext">{neu.klartext}</p>
			<button type="button" class="blatt-knopfzeile" onclick={() => void kopieren(neu!.klartext, 'Schlüssel')}>Schlüssel kopieren</button>
			{#if adresse}
				<button type="button" class="blatt-knopfzeile" onclick={() => void kopieren(adresse, 'Adresse')}>Adresse kopieren ({adresse.replace(/^https?:\/\//, '')})</button>
			{/if}
		</div>
		<p class="blatt-fussnote">Nur jetzt zu sehen. Hus speichert ihn nicht im Klartext und kann ihn später nicht mehr zeigen.</p>
	{/if}

	{#if da.wert}<form id={formular} onsubmit={anlegen} oninput={() => (fehler = null)} novalidate>
		<h3 class="blatt-kopf">Neuer Schlüssel</h3>
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Name</span>
				<input class="blatt-feld" type="text" bind:value={name} maxlength="60" placeholder="Wofür?" autocomplete="off" />
			</label>
			<label class="blatt-zeile">
				<span>Darf</span>
				<select bind:value={bereich}>
					<option value="integration">Home Assistant</option>
					<option value="haushalt">schalten und lesen</option>
					<option value="lesen">nur lesen</option>
				</select>
			</label>
		</div>
		{#if fehler ?? unklar}
			<p class="blatt-fussnote blatt-fehler" role="alert">{fehler ?? unklar}</p>
		{:else}
			<p class="blatt-fussnote">„Home Assistant“ gibt zunächst nur die Übersicht frei. Weitere Rechte vergibst du unter Technik › Freigaben. Für Prometheus genügt „nur lesen“. Schloss und Tor öffnet kein Schlüssel. Was er sonst schaltet, steht mit seinem Namen im Protokoll.</p>
		{/if}
	</form>{/if}

	{#if schluessel.length}
		<h3 class="blatt-kopf">Vorhanden</h3>
		<div class="blatt-karte">
			{#each schluessel as s (s.id)}
				<div class="blatt-zeile">
					<span class="wer" {...EIN_SATZ}>
						<span>{s.name}</span>
						<span class="klein">{s.anfang}…&nbsp;· {s.freigaben ? 'eigene Freigaben' : s.bereich === 'lesen' ? 'nur lesen' : 'schalten und lesen'}&nbsp;· {benutzt(s.zuletztBenutztAm)}{s.von ? `\u00a0· von ${s.von}` : ''}</span>
					</span>
					<button type="button" use:griff={{ was: String(sicher === s.id), ruhe: RUHE_MS }} class="rot" aria-live={geht === s.id ? 'off' : 'polite'} onclick={() => void widerrufen(s.id)}>{sicher === s.id ? 'Wirklich?' : 'Widerrufen'}</button>
				</div>
			{/each}
		</div>
	{/if}
</Formblatt>

<style>
	.klartext {
		font-family: ui-monospace, monospace;
		font-size: var(--unterzeile);
		word-break: break-all;
		user-select: all;
		-webkit-user-select: all;
	}

	.wer {
		display: flex;
		flex-direction: column;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.klein {
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.rot {
		flex: none;
		min-height: var(--treffflaeche);
		padding: 0;
		border: none;
		background: none;
		color: var(--schwere-kritisch);
		font: inherit;
		cursor: pointer;
	}
</style>
