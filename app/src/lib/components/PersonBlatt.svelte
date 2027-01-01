<script lang="ts">
	/**
	 * Eine Person: ob sie auf „Jetzt“ steht, und was sie in Hus darf. Das erste kommt aus
	 * Home Assistant (`person.…`), das zweite ist ihr Konto hier. Für den, der es einstellt, ist
	 * es derselbe Mensch. Regeln: lib/server/personen.ts.
	 */
	import { page } from '$app/state';
	import Formblatt from './Formblatt.svelte';
	import Schalter from './Schalter.svelte';
	import { geraet_sichern } from '#lib/geraet_sichern';
	import { griff, RUHE_MS } from '#lib/griff';
	import { letzter_wunsch } from '#lib/letzter_wunsch';
	import type { Mensch } from '#lib/einstellungen';
	import { oeffnungen } from '#lib/oeffnung';
	import { pfad } from '#lib/pfad';
	import { ROLLEN, type Rolle } from '#lib/rollen';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { zuletzt } from '#lib/zuletzt.svelte';

	let {
		mensch,
		fehler,
		sendet,
		onschliessen,
		onzeigen,
		ontun,
		oneinladen
	}: {
		/** `null`: zu. */ mensch: Mensch | null;
		fehler: string | null;
		sendet: boolean;
		onschliessen: () => void;
		onzeigen: (felder: Record<string, string>) => Promise<boolean>;
		ontun: (was: 'person_rolle' | 'person_passwort' | 'person_passkeys' | 'person_entfernen', felder?: Record<string, string>) => Promise<boolean>;
		oneinladen: (rolle: Rolle) => void;
	} = $props();
	const m = zuletzt(() => mensch);
	const passkey_wort = $derived(page.data.passkey_wort as string);

	/** Erst nachfragen, beim zweiten Tipp tun. Dann heißt der Knopf wieder wie zuvor, und das liest `aria-live` nicht noch einmal vor. */
	let sicher = $state<string | null>(null);
	let vorher: string | null = null;
	$effect(() => {
		if ((mensch?.id ?? null) !== vorher) sicher = null;
		vorher = mensch?.id ?? null;
	});
	/**
	 * Wie sie auf „Jetzt“ heißt. Gesichert wird, wenn man das Feld verlässt, und beim Schließen: Auf dem Weg
	 * hinaus ist das Blatt schon gesperrt, und der Browser meldet das Feld nicht mehr.
	 */
	let name = $state('');
	/** Im Feld steht etwas, das noch nicht gesichert ist. Dann überschreibt es keine Antwort. */
	let getippt = false;
	const namen = letzter_wunsch((dieser, neu) => geraet_sichern(dieser, { name: neu }));
	/** Eine späte Antwort gehört zu der Öffnung, aus der sie kam (lib/oeffnung.ts). */
	const blatt = oeffnungen();
	const wer = $derived(mensch?.id ?? null);
	const heisst = $derived(mensch?.da?.name ?? '');
	$effect(() => {
		blatt.jetzt(wer);
		getippt = false;
	});
	$effect(() => {
		// Nach dem davor: Bei der nächsten Person fängt das Feld von vorn an. Beim Zugehen bleibt stehen, was dastand.
		if (wer && !getippt) name = heisst;
	});
	async function umbenennen() {
		const da = mensch?.da;
		if (!da) return;
		const neu = name.trim() || da.ha_name;
		getippt = false;
		// Ist schon ein anderer unterwegs, heißt sie gleich so, auch wenn hier noch der alte steht.
		if (neu === da.name && !namen.laeuft(da.id)) return void (name = da.name);
		const noch_hier = blatt.diese();
		// Heißt sie wie dort, gibt es in Hus keinen eigenen Namen.
		await namen.sichern(da.id, neu === da.ha_name ? '' : neu);
		if (noch_hier() && !getippt) name = heisst;
	}
	function zu() {
		void umbenennen();
		onschliessen();
	}

	const mit_nachfrage = (was: 'person_passkeys' | 'person_entfernen') => (sicher === was ? ((sicher = null), void ontun(was)) : (sicher = was));
	const an = (w: boolean) => (w ? 'an' : 'aus');
	/** Mit der Person enden die Schlüssel, die sie angelegt hat, und ohne einen neuen verstummt die Integration in Home Assistant. Wird sie zum Kind, auch. */
	const schluessel = $derived.by(() => {
		const l = m.wert?.konto?.programme.map((n) => `„${n}“`) ?? [];
		return l.length > 1 ? { einer: false, namen: `die Schlüssel ${l.slice(0, -1).join(', ')} und ${l.at(-1)}` } : l.length ? { einer: true, namen: `der Schlüssel ${l[0]}` } : null;
	});
	const verliert = $derived(sicher === 'person_entfernen' ? schluessel : null);
	/** Abgebrochen: Die Auswahl springt zurück auf das, was gilt. */
	let neu_gezeichnet = $state(0);
	const rolle = async (r: string) => {
		await ontun('person_rolle', { rolle: r });
		neu_gezeichnet++;
	};
</script>

<Formblatt offen={mensch !== null} titel={m.wert?.name ?? ''} klein onschliessen={zu} onweg={m.leeren}>
	{#snippet rechts()}<button type="button" class="kopfknopf fett" onclick={zu}>Fertig</button>{/snippet}
	{@const x = m.wert}
	{#if x}
		{#if fehler}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>{/if}
		{#if x.da}
			<h3 class="blatt-kopf erster">Wer ist da</h3>
			<div class="blatt-karte">
				<Schalter text="Auf „Jetzt“ zeigen" checked={x.da.sichtbar} onchange={(w) => onzeigen({ sichtbar: an(w) })} />
				{#if x.da.sichtbar}
					<Schalter text="Zu Hause nicht zeigen" checked={x.da.nur_weg} onchange={(w) => onzeigen({ nur_weg: an(w) })} />
					<label class="blatt-zeile"><span>Name dort</span><input class="blatt-feld" type="text" bind:value={name} maxlength="60" autocomplete="off" placeholder={x.da.ha_name} enterkeyhint="done" oninput={() => (getippt = true)} onchange={() => void umbenennen()} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></label>
				{/if}
			</div>
			<p class="blatt-fussnote">{!x.da.sichtbar ? `${x.name} steht nicht auf „Jetzt“.` : x.da.nur_weg ? `${x.name} steht nur unterwegs auf „Jetzt“, zählt aber weiter mit.` : `${x.name} steht immer auf „Jetzt“, zu Hause und unterwegs.`}</p>
		{/if}

		<h3 class="blatt-kopf" class:erster={!x.da}>Zugang zu Hus</h3>
		<div class="blatt-karte">
			{#if !x.konto}
				<button type="button" class="blatt-knopfzeile" aria-disabled={sendet} onclick={() => oneinladen('alles')}>Einladen, darf alles</button>
				<button type="button" class="blatt-knopfzeile" aria-disabled={sendet} onclick={() => oneinladen('kind')}>Als Kind einladen</button>
			{:else if x.ich}
				<div class="blatt-zeile" {...EIN_SATZ}><span>Darf</span><span class="leise">{ROLLEN[x.konto.rolle].name}</span></div>
				<a class="blatt-knopfzeile" href={pfad('/einstellungen/konto')} onclick={zu}>Passwort und {passkey_wort}</a>
			{:else}
				{#if x.konto.rolle === 'anzeige'}
					<div class="blatt-zeile" {...EIN_SATZ}><span>Rolle</span><span class="leise">{ROLLEN.anzeige.name}</span></div>
				{:else}
					<label class="blatt-zeile">
						<span>Darf</span>
						{#key neu_gezeichnet}
							<select value={x.konto.rolle} disabled={sendet} onchange={(e) => void rolle(e.currentTarget.value)}>
								{#each ['alles', 'kind'] as const as id (id)}<option value={id}>{ROLLEN[id].name}</option>{/each}
							</select>
						{/key}
					</label>
				{/if}
				{#if x.konto.passwort}<button type="button" class="blatt-knopfzeile" aria-disabled={sendet} onclick={() => void ontun('person_passwort')}>Link für ein neues Passwort</button>{/if}
				{#if x.konto.passkeys}<button type="button" use:griff={{ was: String(sicher === 'person_passkeys'), ruhe: RUHE_MS }} class="blatt-knopfzeile" aria-live={sendet ? 'off' : 'polite'} aria-disabled={sendet} onclick={() => sendet || mit_nachfrage('person_passkeys')}>{sicher === 'person_passkeys' ? 'Wirklich zurücksetzen?' : `${passkey_wort} zurücksetzen`}</button>{/if}
				<button type="button" use:griff={{ was: String(sicher === 'person_entfernen'), ruhe: RUHE_MS }} class="blatt-knopfzeile blatt-rot" aria-live={sendet ? 'off' : 'polite'} aria-disabled={sendet} onclick={() => sendet || mit_nachfrage('person_entfernen')}>{sicher === 'person_entfernen' ? 'Wirklich entfernen?' : 'Aus Hus entfernen'}</button>
			{/if}
		</div>
		<!-- Der Platz ist immer da, sonst läse VoiceOver den Satz nicht vor. Er steht statt der Fußnote, damit der Knopf unter dem Finger bleibt. -->
		{@const neuer_code = sicher === 'person_entfernen' && x.konto?.nur_mit_code}
		<div role="status">
			{#if verliert}
				<p class="blatt-fussnote blatt-fehler">Damit {verliert.einer ? 'gilt' : 'gelten'} auch {verliert.namen} nicht mehr. Was {verliert.einer ? 'ihn' : 'sie'} benutzt, etwa die Integration in Home Assistant, braucht danach {verliert.einer ? 'einen neuen' : 'neue'}.</p>
			{:else if neuer_code}
				<p class="blatt-fussnote">Danach kannst du den Bildschirm unter „Bildschirme“ mit einem neuen Code verbinden.</p>
			{/if}
		</div>
		{#if !verliert && !neuer_code}
			<p class="blatt-fussnote">
				{#if !x.konto}{x.name} hat noch kein Konto in Hus. Ein Kind schaltet {ROLLEN.kind.text}.
				{:else}{x.konto.rolle === 'kind' ? `Darf ${ROLLEN.kind.text} schalten.` : x.konto.rolle === 'anzeige' ? 'Ein Bildschirm an der Wand. Die Ansicht und seine Schaltrechte legst du unter „Bildschirme“ fest.' : `Darf alles schalten, ${ROLLEN.alles.text}.`}{x.konto.art ? ` Meldet sich an mit ${x.konto.art}.` : ''}{schluessel && !x.ich ? ` Von ${x.name} ${schluessel.einer ? 'ist' : 'sind'} ${schluessel.namen}, und ${schluessel.einer ? 'er gilt' : 'sie gelten'} nur, solange ${x.name} alles darf.` : ''}{/if}
			</p>
		{/if}
	{/if}
</Formblatt>

<style>
	h3.blatt-kopf.erster {
		margin-top: var(--raum-2);
	}

	.leise {
		color: var(--text-zweit);
	}

	a.blatt-knopfzeile {
		display: flex;
		align-items: center;
		text-decoration: none;
	}
</style>
