<script lang="ts">
	/**
	 * Einen Ablauf anlegen oder ändern: ein Skript aus Home Assistant, ob er
	 * nur mit Face ID startet, wann er oben auf „Jetzt“ steht, und was Hus
	 * danach nachprüft.
	 */
	import { page } from '$app/state';
	import Formblatt from './Formblatt.svelte';
	import PunktBlatt from './PunktBlatt.svelte';
	import Schalter from './Schalter.svelte';
	import Symbol from './Symbol.svelte';
	import type { Pruefung } from '#lib/ablauf';
	import { reichweite_text, von_selbst, wann_text, zeichen_name, zur_wahl_zeichen, type Reichweite } from '#lib/ablauf_form';
	import { aktion, aktion_bestaetigt } from '#lib/aktion';
	import { ansagen } from '#lib/ansage';
	import type { Haus } from '#lib/haus';
	import { griff, RUHE_MS } from '#lib/griff';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { oeffnungen } from '#lib/oeffnung';
	import { fest } from '#lib/umbruch';
	import { zuletzt } from '#lib/zuletzt.svelte';

	type Ablauf = { id: string; name: string; titel: string; neben: string | null; symbol: string; entity: string; von: number | null; bis: number | null; pruefungen: Pruefung[]; /** `null`: Es richtet sich nach dem Skript. */ freigabe: boolean | null; reichweite: Reichweite };
	let {
		offen,
		ablauf,
		skripte,
		haus,
		onschliessen,
		ongeaendert
	}: { offen: boolean; /** `null`: ein neuer. */ ablauf: Ablauf | null; skripte: { id: string; name: string }[]; haus: Haus; onschliessen: () => void; ongeaendert: () => Promise<unknown> } = $props();
	const formular = $props.id();
	const passkey_wort = $derived(page.data.passkey_wort as string);
	/** Der Inhalt entsteht erst beim Öffnen: Steht im unteren von zwei Blättern seit dem Laden eine Auswahl, sieht VoiceOver im oberen nichts mehr (WebKit 27). */
	const da = zuletzt(() => offen || null);

	const SEITE = '/einstellungen/ablaeufe';
	let name = $state('');
	let titel = $state('');
	let neben = $state('');
	let symbol = $state('mond');
	let entity = $state('');
	/** Woran das gewählte Skript kommt. `undefined`: Hus sieht noch nach. */
	let reichweite = $state.raw<Reichweite>();
	/** „Nur mit Face ID“, wie es jemand hier gestellt hat. `null`: noch niemand. */
	let gestellt = $state<boolean | null>(null);
	let zeiten = $state(false);
	let von = $state(20);
	let bis = $state(4);
	const KEINE: Pruefung[] = [];
	let punkte = $state.raw<Pruefung[]>(KEINE);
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
			name = ablauf?.name ?? '';
			titel = ablauf && ablauf.titel !== ablauf.name ? ablauf.titel : '';
			neben = ablauf?.neben ?? '';
			symbol = ablauf?.symbol ?? 'mond';
			entity = ablauf?.entity ?? '';
			reichweite = ablauf?.reichweite;
			gestellt = null;
			zeiten = ablauf ? ablauf.von !== null : false;
			von = ablauf?.von ?? 20;
			bis = ablauf?.bis ?? 4;
			punkte = ablauf?.pruefungen ?? KEINE;
			fehler = null;
			sicher = false;
			bearbeitet = null;
		}
		war_offen = offen;
	});

	const gruppen = $derived([
		{ name: 'Skripte', l: skripte.filter((s) => s.id.startsWith('script.')) },
		{ name: 'Szenen', l: skripte.filter((s) => s.id.startsWith('scene.')) }
	]);
	const zeichen = $derived(zur_wahl_zeichen(ablauf?.symbol));

	/* ---------- Nur mit Face ID ---------- */
	/** Was gesichert ist, gilt nur für das Skript, für das es jemand gesichert hat. */
	const freigabe = $derived(!!reichweite && (reichweite.immer || (gestellt ?? (entity === ablauf?.entity ? ablauf.freigabe : null) ?? von_selbst(reichweite))));
	/** Hinter einem anderen Skript fängt es von vorn an. */
	async function skript_gewaehlt() {
		gestellt = null;
		const dieses = entity;
		if (dieses === ablauf?.entity) return void (reichweite = ablauf.reichweite);
		reichweite = undefined;
		const r = await aktion<Reichweite>(`${SEITE}?/nachsehen`, { entity: dieses });
		if (entity === dieses) reichweite = r.ok ? r.daten : { immer: false, nahe: null };
	}
	const stunden = Array.from({ length: 24 }, (_, h) => h);

	/* ---------- Punkte ---------- */
	let bearbeitet = $state.raw<{ stelle: number; p: Pruefung } | null>(null);
	const neuer_punkt = () => (bearbeitet = { stelle: punkte.length, p: { soll: 'zu', text: '' } });
	function punkt_fertig(p: Pruefung) {
		const l = [...punkte];
		l[bearbeitet!.stelle] = p;
		punkte = l;
		bearbeitet = null;
	}
	function punkt_weg() {
		punkte = punkte.filter((_, i) => i !== bearbeitet!.stelle);
		bearbeitet = null;
	}

	async function sichern(e: SubmitEvent) {
		e.preventDefault();
		if (sendet) return;
		const noch_hier = blatt.diese();
		sendet = true;
		fehler = null;
		const r = await aktion_bestaetigt(`${SEITE}?/sichern`, {
			ablauf: JSON.stringify({ id: ablauf?.id, name, titel: titel.trim() || name, neben: neben.trim() || null, symbol, entity, ...(gestellt === null ? {} : { freigabe: gestellt }), von: zeiten ? von : null, bis: zeiten ? bis : null, pruefungen: punkte })
		});
		// Bis die Liste neu da ist, bleibt der Knopf aus: Ein zweiter Tipp legte denselben Ablauf noch einmal an.
		if (r.ok) await ongeaendert();
		sendet = false;
		if (!r.ok) return void melden(r.fehler, noch_hier());
		if (noch_hier()) onschliessen();
	}
	async function loeschen() {
		if (!sicher) {
			sicher = true;
			return;
		}
		const noch_hier = blatt.diese();
		const r = await aktion(`${SEITE}?/loeschen`, { id: ablauf!.id });
		if (!r.ok) return void melden(r.fehler, noch_hier());
		await ongeaendert();
		ansagen('Ablauf gelöscht.');
		if (noch_hier()) onschliessen();
	}
</script>

<Formblatt fragt {offen} ruht={ablauf ? 'unveraendert' : !name.trim() || !entity} tippen={!ablauf} anders={punkte !== (ablauf?.pruefungen ?? KEINE)} titel={ablauf ? 'Ablauf' : 'Neuer Ablauf'} {onschliessen} onweg={da.leeren}>
	{#snippet links(weg)}<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>{/snippet}
	{#snippet rechts()}<button type="submit" form={formular} class="kopfknopf fett" aria-disabled={sendet}>Sichern</button>{/snippet}

	{#if da.wert}<form id={formular} onsubmit={sichern} oninput={() => (fehler = null)} novalidate>
		{#if fehler}<p class="blatt-fussnote blatt-fehler oben" role="alert">{fehler}</p>{/if}
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Name</span>
				<input class="blatt-feld" type="text" bind:value={name} maxlength="40" placeholder="Ins Bett gehen" autocomplete="off" />
			</label>
			<label class="blatt-zeile">
				<span>Startet</span>
				<select bind:value={entity} onchange={() => void skript_gewaehlt()}>
					<option value="" disabled>Skript oder Szene</option>
					{#each gruppen as g (g.name)}
						{#if g.l.length}
							<optgroup label={g.name}>{#each g.l as s (s.id)}<option value={s.id}>{s.name}</option>{/each}</optgroup>
						{/if}
					{/each}
					{#if entity && !skripte.some((s) => s.id === entity)}<option value={entity}>{entity} (fehlt)</option>{/if}
				</select>
			</label>
		</div>
		<p class="blatt-fussnote">Was passiert, steht in Home Assistant. Hus startet es und sieht danach nach, ob es geklappt hat, auch wenn Siri oder ein Taster den Anfang gemacht hat.</p>

		{#if entity}
			<div class="blatt-karte"><Schalter text="Nur mit {passkey_wort}" checked={freigabe} disabled={!reichweite || reichweite.immer} onchange={(an) => void (gestellt = an)} /></div>
			<p class="blatt-fussnote">{reichweite ? fest(reichweite_text(reichweite, entity, freigabe, passkey_wort)) : 'Hus sieht nach, was das Skript anfasst …'}</p>
		{/if}

		<h3 class="blatt-kopf">Danach nachsehen</h3>
		<div class="blatt-karte">
			{#each punkte as p, i (i)}
				<button type="button" class="blatt-zeile punkt" onclick={() => (bearbeitet = { stelle: i, p })}>
					<span class="worte"><span>{fest(p.text)}</span>{#if p.nach}<span class="klein">{wann_text(p)}</span>{/if}</span>
					<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
				</button>
			{/each}
			<button type="button" class="blatt-knopfzeile" onclick={neuer_punkt}>Punkt hinzufügen …</button>
		</div>
		<p class="blatt-fussnote">{punkte.length ? 'Klappt etwas davon nicht, steht es auf „Jetzt“. Im Ablauf selbst steht dann, woran es liegt, und bei allem, was Hus schalten kann, „Erneut versuchen“. Mit der Integration erfährt es auch Home Assistant.' : 'Ohne Punkte ist es nur ein Knopf.'}</p>

		<h3 class="blatt-kopf">Auf „Jetzt“</h3>
		<div class="blatt-karte">
			<Schalter text="Zu seiner Zeit groß oben" bind:checked={zeiten} />
			{#if zeiten}
				<div class="blatt-zeile">
					<span aria-hidden="true">Zwischen</span>
					<span class="zeiten">
						<select bind:value={von} aria-label="Groß oben ab">{#each stunden as h (h)}<option value={h}>{h} Uhr</option>{/each}</select>
						<span aria-hidden="true">und</span>
						<select bind:value={bis} aria-label="Groß oben bis">{#each stunden as h (h)}<option value={h}>{h} Uhr</option>{/each}</select>
					</span>
				</div>
			{/if}
			<label class="blatt-zeile">
				<span>Darunter</span>
				<input class="blatt-feld" type="text" bind:value={neben} maxlength="80" placeholder="Garage zu, unten aus" autocomplete="off" />
			</label>
			<label class="blatt-zeile">
				<span>Überschrift</span>
				<input class="blatt-feld" type="text" bind:value={titel} maxlength="40" placeholder={name || 'Gute Nacht'} autocomplete="off" />
			</label>
		</div>

		<h3 class="blatt-kopf">Zeichen</h3>
		<div class="blatt-karte raster" role="radiogroup" aria-label="Zeichen">
			{#each zeichen as z (z)}
				<label class:gewaehlt={symbol === z}>
					<input type="radio" name="symbol" value={z} bind:group={symbol} />
					<Symbol name={z} gefuellt={symbol === z} groesse="26px" />
					<span class="nur-vorlesen">{zeichen_name(z)}</span>
				</label>
			{/each}
		</div>

		{#if ablauf}
			<div class="blatt-karte weg"><button type="button" use:griff={{ was: String(sicher), ruhe: RUHE_MS }} class="blatt-knopfzeile blatt-rot" aria-live="polite" onclick={() => void loeschen()}>{sicher ? 'Wirklich löschen?' : 'Ablauf löschen'}</button></div>
			<p class="blatt-fussnote">Das Skript in Home Assistant bleibt.</p>
		{/if}
	</form>{/if}
</Formblatt>

<PunktBlatt punkt={offen ? (bearbeitet?.p ?? null) : null} neu={bearbeitet?.stelle === punkte.length} {haus} onschliessen={() => (bearbeitet = null)} onfertig={punkt_fertig} onweg={punkt_weg} />

<style>
	.oben {
		padding-bottom: var(--raum-3);
	}

	.punkt {
		width: 100%;
		border: 0;
		background: none;
		text-align: left;
		cursor: pointer;
	}

	.punkt:active {
		background: var(--flaeche-gedrueckt);
	}

	.worte {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		line-height: 1.3;
	}

	.klein {
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.winkel {
		color: var(--text-dritt);
	}

	.zeiten {
		display: flex;
		align-items: center;
		gap: var(--raum-2);
	}

	/* Treffbar 44 px hoch, die Zeile bleibt, wie sie ist. `min-height` nimmt Safari an Auswahlfeldern nicht. */
	.zeiten select {
		height: max(44px, 1.5em);
		margin-block: -10px;
	}

	.raster {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(48px, 1fr));
		gap: var(--raum-1);
		padding: var(--raum-2);
	}

	.raster > label {
		display: grid;
		place-items: center;
		min-height: 48px;
		border-radius: var(--radius-innen);
		color: var(--text-zweit);
		cursor: pointer;
	}

	.raster > label.gewaehlt {
		background: var(--akzent-leise);
		color: var(--akzent);
	}

	.raster > label:has(input:focus-visible) {
		outline: 3px solid var(--akzent);
		outline-offset: -2px;
	}

	.raster input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}

	.weg {
		margin-top: var(--raum-5);
	}
</style>
