<script lang="ts">
	/** Ein Punkt eines Ablaufs: was danach stimmen soll, und wie lange es dauern darf. */
	import Formblatt from './Formblatt.svelte';
	import Symbol from './Symbol.svelte';
	import type { Pruefung } from '#lib/ablauf';
	import { SOLL, dauer_text, gewaehlt, punkt_text, stufen, waehlbar, type Soll } from '#lib/ablauf_form';
	import type { Haus } from '#lib/haus';

	let {
		punkt,
		neu,
		haus,
		onschliessen,
		onfertig,
		onweg
	}: { /** `null`: zu. */ punkt: Pruefung | null; neu: boolean; haus: Haus; onschliessen: () => void; onfertig: (p: Pruefung) => void; onweg: () => void } = $props();
	const formular = $props.id();

	let soll = $state<Soll>('zu');
	let wahl = $state<string[]>([]);
	/** Leer heißt: der Vorschlag gilt. */
	let text = $state('');
	let nach = $state(0);
	let frist = $state(20);
	let fehler = $state<string | null>(null);

	let vorher: Pruefung | null = null;
	$effect(() => {
		if (punkt && punkt !== vorher) {
			soll = punkt.soll;
			wahl = gewaehlt(punkt);
			nach = punkt.nach ?? 0;
			frist = punkt.frist ?? 20;
			text = punkt.text === punkt_text(punkt.soll, namen_von(punkt.soll, wahl)) ? '' : punkt.text;
			fehler = null;
		}
		vorher = punkt;
	});

	const zur_wahl = $derived(waehlbar(haus, soll));
	const namen_von = (s: Soll, ids: string[]) => {
		const l = waehlbar(haus, s);
		return ids.map((id) => l.find((w) => w.id === id)?.name ?? id);
	};
	/** Was schon ausgewählt war, es hier aber nicht mehr gibt. */
	const fremd = $derived(wahl.filter((id) => !zur_wahl.some((w) => w.id === id)));
	const vorschlag = $derived(punkt_text(soll, namen_von(soll, wahl)));

	function umstellen(s: Soll) {
		// Von „an“ nach „aus“ bleiben die Geräte dieselben, sonst passt nichts mehr.
		if (!(['an', 'aus'].includes(s) && ['an', 'aus'].includes(soll))) wahl = [];
		soll = s;
	}
	const antippen = (id: string) => (wahl = wahl.includes(id) ? wahl.filter((x) => x !== id) : [...wahl, id]);

	function fertig(e: SubmitEvent) {
		e.preventDefault();
		if (!wahl.length) {
			fehler = 'Bitte mindestens eins auswählen.';
			return;
		}
		const neben = punkt?.neben;
		onfertig({ soll, text: text.trim() || vorschlag.slice(0, 80), ...(neben ? { neben } : {}), ...(soll === 'licht_aus' ? { raeume: wahl } : { ids: wahl }), ...(nach ? { nach } : {}), ...(frist !== 20 ? { frist } : {}) });
	}
</script>

<Formblatt fragt offen={punkt !== null} ruht={!wahl.length} titel={neu ? 'Neuer Punkt' : 'Punkt'} {onschliessen}>
	{#snippet links(weg)}<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>{/snippet}
	{#snippet rechts()}<button type="submit" form={formular} class="kopfknopf fett">Fertig</button>{/snippet}

	<form id={formular} onsubmit={fertig} oninput={() => (fehler = null)} novalidate>
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Hus prüft, ob</span>
				<select value={soll} onchange={(e) => umstellen(e.currentTarget.value as Soll)}>
					{#each Object.entries(SOLL) as [id, s] (id)}<option value={id}>{s.frage}</option>{/each}
				</select>
			</label>
		</div>

		<h3 class="blatt-kopf">{SOLL[soll].was}</h3>
		<div class="blatt-karte">
			{#each zur_wahl as w (w.id)}
				<label class="blatt-zeile wahl">
					<input type="checkbox" checked={wahl.includes(w.id)} onchange={() => antippen(w.id)} />
					<span class="name">{w.name}</span>
					<span class="haken" aria-hidden="true">{#if wahl.includes(w.id)}<Symbol name="haken" groesse="20px" />{/if}</span>
				</label>
			{:else}
				<p class="blatt-zeile leer">Davon zeigt Hus gerade nichts.</p>
			{/each}
			{#each fremd as id (id)}
				<label class="blatt-zeile wahl">
					<input type="checkbox" checked onchange={() => antippen(id)} />
					<span class="name">{id}<span class="klein">zeigt Hus nicht mehr, der Punkt hängt dann immer</span></span>
					<span class="haken" aria-hidden="true"><Symbol name="haken" groesse="20px" /></span>
				</label>
			{/each}
		</div>
		{#if fehler && !wahl.length}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>{/if}

		<h3 class="blatt-kopf">Wann</h3>
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Nachsehen</span>
				<select bind:value={nach}>
					{#each stufen([0, 60, 120, 300, 600, 900, 1800], nach) as s (s)}<option value={s}>{s ? `nach ${dauer_text(s)}` : 'gleich'}</option>{/each}
				</select>
			</label>
			<label class="blatt-zeile">
				<span>Darf dauern</span>
				<select bind:value={frist}>
					{#each stufen([10, 20, 30, 45, 60, 120, 300], frist) as s (s)}<option value={s}>{dauer_text(s)}</option>{/each}
				</select>
			</label>
		</div>
		<p class="blatt-fussnote">Wartet das Skript selbst, etwa bis alle die Treppe hinauf sind, dann hier genauso lange. Ein Garagentor braucht gern 45&nbsp;Sekunden.</p>

		<h3 class="blatt-kopf">So steht es da</h3>
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span class="nur-vorlesen">Text</span>
				<input class="blatt-feld links" type="text" bind:value={text} maxlength="80" placeholder={vorschlag || 'Garagentor zu'} autocomplete="off" />
			</label>
		</div>

		{#if !neu}
			<div class="blatt-karte weg"><button type="button" class="blatt-knopfzeile blatt-rot" onclick={onweg}>Punkt löschen</button></div>
		{/if}
	</form>
</Formblatt>

<style>
	.wahl {
		cursor: pointer;
		justify-content: flex-start;
	}

	/* Der Haken rechts sagt dasselbe wie in iOS; die Checkbox bleibt für Tastatur und VoiceOver. */
	.wahl input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}

	.wahl:has(input:focus-visible) {
		outline: 3px solid var(--akzent);
		outline-offset: -3px;
	}

	.name {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		overflow-wrap: anywhere;
	}

	.klein {
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.haken {
		/* Sonst stünde er auf der Grundlinie und rutschte bei großer Schrift nach unten. */
		display: flex;
		flex: none;
		width: 20px;
		height: 20px;
		color: var(--akzent);
	}

	.leer {
		color: var(--text-zweit);
	}

	.weg {
		margin-top: var(--raum-5);
	}
</style>
