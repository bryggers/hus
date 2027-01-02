<script lang="ts">
	/**
	 * Die Rollläden eines Raums als Front: So hängen sie gerade, darunter, ob
	 * die Tür davor zu ist. Ziehen verstellt einen, ein Tipp wählt ihn aus;
	 * die drei Knöpfe gelten für den ausgewählten, sonst für alle.
	 *
	 * Ein Finger muss vorher kurz ruhen (lib/halten.ts): Über die Front scrollt
	 * man auch, und dabei soll sich nichts verstellen.
	 *
	 * Steht die Tür offen, fährt der Rollladen davor nicht herunter
	 * (lib/vorab.ts › bleibt_oben); der Server prüft dasselbe noch einmal.
	 *
	 * Was der Antrieb nicht kann, steht auch nicht da: Kennt er nur ganz auf
	 * und ganz zu, lässt er sich nicht ziehen, und statt der Prozente gibt es
	 * „Stopp“, wenn er wenigstens den hat. Sagt er nie, wie weit er offen ist,
	 * hängt er blass da.
	 *
	 * Hat einer Lamellen, zeichnet die Front, wie sie stehen, und darunter
	 * lassen sie sich stellen (Lamellen.svelte).
	 */
	import { onMount } from 'svelte';
	import Lamellen from './Lamellen.svelte';
	import { ausgelassen, bezeichnung, gemischt, tuer_offen, ueberschrift } from '#lib/behang';
	import { Halten } from '#lib/halten';
	import { griff, RUHE_MS } from '#lib/griff';
	import { mitte, ohne_stand, ziehbar } from '#lib/handgriffe';
	import { spuerbar, tick } from '#lib/haptik';
	import type { Geraet } from '#lib/haus';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { behang_wort, bewegt_sich, lamellen_wort, neigung_bei } from '#lib/lamellen';
	import type { Live } from '#lib/live.svelte';
	import { bleibt_oben, tuer_stumm, zahl_der_tueren } from '#lib/vorab';

	let { l, raum, live }: { l: Geraet[]; raum: string; live: Live } = $props();

	let gewaehlt = $state<string | null>(null);
	let zug = $state<{ id: string; pos: number } | null>(null);
	let start: { id: string; pos: number; weg: number } | null = null;
	let schlucken = false;
	/** Welcher gerade unter einem ruhenden Finger liegt und ihm folgt. */
	let gegriffen = $state<string | null>(null);
	const finger = new Halten({
		greift: () => {
			gegriffen = start?.id ?? null;
			tick();
		},
		abbruch: () => abbruch()
	});
	onMount(() => finger.mithoeren(window));

	const verschieden = $derived(gemischt(l));
	const vorhang = $derived(l.some((g) => g.behang === 'vorhang' && ziehbar(g)));
	const ziel = $derived(l.find((g) => g.id === gewaehlt) ?? null);
	const gemeint = $derived(ziel ? [ziel] : l.filter((g) => !g.weg));
	const faehrt = $derived(gemeint.some((g) => g.faehrt));
	const knopf = $derived(mitte(gemeint));
	const ungesagt = $derived(l.filter(ohne_stand));
	const oben = $derived(l.filter((g) => g.kontakt?.stand === 'offen' && !g.nur_lamellen));
	/** Von der Tür davor sagt niemand, ob sie zu ist. Bei „Zu“ für alle bleibt er oben, einzeln fährt er. */
	const unklar = $derived(l.filter(tuer_stumm));
	const offen = $derived(zahl_der_tueren(oben));
	const stumm = $derived(zahl_der_tueren(unklar));

	/** Hat hier einer Lamellen, die sich stellen lassen, ist dafür immer Platz, auch wenn gerade ein anderer ausgewählt ist. Gibt es nur sie und nur ganz auf und ganz zu, genügen die Knöpfe. */
	const mit_lamellen = $derived(l.some((g) => g.neigbar === 'genau' || (g.neigbar && !g.nur_lamellen)));
	const drehbar = $derived((ziel ? [ziel] : l).filter((g) => g.neigbar));
	/** Wo der Finger auf ihrem Band gerade ist. So lange folgen sie ihm auch in der Front. */
	let band = $state<number | null>(null);
	const neigung_von = (g: Geraet) => (band !== null && !g.weg && drehbar.includes(g) ? neigung_bei(band) : g.neigung);

	const pos_von = (g: Geraet) => (zug?.id === g.id ? zug.pos : (g.pos ?? null));
	/** Meldet er sich nicht zurück: was Home Assistant ihm zuletzt schickte. */
	const zuletzt = (g: Geraet) => (g.vermutet === 'zu' ? 'zuletzt zu' : g.vermutet === 'offen' ? 'zuletzt auf' : 'unbekannt');
	const stand = (g: Geraet) => (g.weg ? 'stumm' : zug?.id !== g.id && g.faehrt ? bewegt_sich(g) : typeof pos_von(g) === 'number' ? behang_wort(pos_von(g)!, neigung_von(g)) : zuletzt(g));
	/** Dasselbe für VoiceOver, am Regler: „fährt, 40 Prozent offen, Terrassentür zu“. */
	function vorlesen(g: Geraet) {
		const [p, t, n] = [pos_von(g), g.kontakt, g.neigung];
		const offen = p === null ? (g.weg ? '' : zuletzt(g).replace(/^unbekannt$/, 'Stand unbekannt')) : g.nur_lamellen ? '' : `${p} Prozent offen`;
		const lamellen = p === null || p >= 98 || typeof n !== 'number' ? '' : `Lamellen ${lamellen_wort(n).replace('%', 'Prozent offen')}`;
		return [g.weg ? 'meldet sich nicht' : zug?.id !== g.id && g.faehrt ? bewegt_sich(g) : '', offen, lamellen, t ? `${t.name} ${live.geprueft ? (t.stand ?? 'unbekannt') : 'wird geprüft'}` : ''].filter(Boolean).join(', ');
	}

	function stellen(wert: number) {
		if (ziel) {
			if (bleibt_oben(ziel, wert) === 'offen') return hinweis_zeigen({ text: tuer_offen(ziel) }, 5000);
			void live.tun({ id: ziel.id, was: 'pos', wert });
		} else void live.tun({ id: `raum:${raum}`, was: 'pos', wert });
	}
	/** Für alle zusammen: So gilt auch ein „Zu“ für den ganzen Raum nicht mehr, das noch unterwegs ist. */
	const wen = $derived(ziel?.id ?? `raum:${raum}`);
	const stopp = () => void live.tun({ id: wen, was: 'stopp' });

	function grenzen(g: Geraet, p: number) {
		const unten = bleibt_oben(g, 0) === 'offen' ? (g.pos ?? 0) : 0;
		return Math.round(Math.min(100, Math.max(unten, p)));
	}

	function runter(e: PointerEvent, g: Geraet) {
		schlucken = false;
		abbruch();
		if (g.weg || e.button !== 0 || !e.isPrimary) return;
		if (!ziehbar(g)) return;
		const feld = (e.currentTarget as HTMLElement).getBoundingClientRect();
		// Beide Hälften öffnen nach außen. Es zählt die Seite, auf der der Finger aufsetzt.
		const weg = g.behang === 'vorhang' ? (e.clientX < feld.left + feld.width / 2 ? -1 : 1) * feld.width / 2 : -feld.height;
		start = { id: g.id, pos: g.pos ?? 100, weg };
		finger.runter(e);
	}
	function bewegt(e: PointerEvent, g: Geraet) {
		if (start?.id !== g.id) return;
		// Daneben losgelassen: Das sagt dem Rollladen niemand, und sonst zöge ihn die Maus, die nur darüberfährt.
		if (e.pointerType === 'mouse' && !e.buttons) return abbruch();
		const strecke = finger.bewegt(e, g.behang === 'vorhang' ? 'waagerecht' : 'senkrecht');
		if (strecke === null) return;
		if (!zug) {
			if (Math.abs(strecke) < 6) return;
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
			schlucken = true;
		}
		zug = { id: g.id, pos: grenzen(g, start.pos + (strecke / start.weg) * 100) };
	}
	/**
	 * Hat der Rollladen den Finger, bleibt die Seite stehen. Safari lässt sich das nur bei `touchmove`
	 * sagen und nur von einem Griff, der beim Aufsetzen schon da war. Svelte meldet `ontouchmove`
	 * passiv an, damit ginge es nicht.
	 */
	function seite_halten(el: HTMLElement) {
		const halt = (e: TouchEvent) => {
			if (gegriffen && e.cancelable) e.preventDefault();
		};
		el.addEventListener('touchmove', halt, { passive: false });
		return () => el.removeEventListener('touchmove', halt);
	}
	function hoch(g: Geraet) {
		const gehalten = gegriffen === g.id;
		start = gegriffen = null;
		finger.los();
		if (zug?.id !== g.id) {
			// Gehalten und nicht gezogen: ein langsamer Tipp. Den Klick dazu lässt Safari weg, sobald die Seite festgehalten wurde.
			if (gehalten) waehlen(g);
			schlucken = gehalten;
			return;
		}
		const pos = zug.pos;
		if (Math.abs(pos - (g.pos ?? -1)) >= 2) void live.tun({ id: g.id, was: 'pos', wert: pos });
		else if (bleibt_oben(g, 0) === 'offen') hinweis_zeigen({ text: tuer_offen(g) }, 5000);
		zug = null;
	}
	function abbruch() {
		start = zug = gegriffen = null;
		finger.los();
	}
	function waehlen(g: Geraet) {
		if (l.length > 1) gewaehlt = gewaehlt === g.id ? null : g.id;
	}
	function klick(g: Geraet) {
		if (!schlucken) waehlen(g);
		schlucken = false;
	}
	function taste(e: KeyboardEvent, g: Geraet) {
		const schritt = { ArrowUp: 10, ArrowRight: 10, ArrowDown: -10, ArrowLeft: -10 }[e.key];
		if (e.key === 'Enter' || e.key === ' ') waehlen(g);
		else if (schritt && !g.weg && ziehbar(g)) {
			const p = grenzen(g, (g.ziel ?? g.pos ?? 100) + schritt);
			if (p !== g.pos) void live.tun({ id: g.id, was: 'pos', wert: p });
		} else return;
		e.preventDefault();
	}
</script>

<div class="front">
	<div class="fenster" style:--n={l.length} {@attach seite_halten}>
		{#each l as g (g.id)}
			{@const p = pos_von(g)}
			{@const n = neigung_von(g)}
			{@const t = g.kontakt}
			{@const seitlich = g.behang === 'vorhang'}
			{@const art = bezeichnung(g).eins}
			{@const name = (g.behang || verschieden) && !g.name.toLowerCase().includes(art.toLowerCase()) ? `${art} ${g.name}` : g.name}
			{@const zu = 100 - (p ?? (g.weg ? 100 : 0))}
			{@const regler = ziehbar(g) && !g.weg}
			<div class="platz">
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div
					class="glas-flaeche"
					class:seitlich
					class:gewaehlt={gewaehlt === g.id}
					class:greift={gegriffen === g.id}
					class:fest={!ziehbar(g)}
					class:unklar={!g.weg && p === null}
					role={regler ? 'slider' : l.length > 1 ? 'button' : 'img'}
					tabindex={regler || l.length > 1 ? 0 : -1}
					aria-orientation={regler ? (seitlich ? 'horizontal' : 'vertical') : undefined}
					aria-label={regler ? name : `${name}, ${vorlesen(g)}`}
					aria-valuemin={regler ? 0 : undefined}
					aria-valuemax={regler ? 100 : undefined}
					aria-valuenow={regler ? (p ?? 0) : undefined}
					aria-valuetext={regler ? vorlesen(g) : undefined}
					onpointerdown={(e) => runter(e, g)}
					onpointermove={(e) => bewegt(e, g)}
					onpointerup={() => hoch(g)}
					onpointercancel={abbruch}
					onclick={() => klick(g)}
					onkeydown={(e) => taste(e, g)}
				>
					{#if seitlich}
						<span class="stoff" class:folgt={zug?.id === g.id} style:--breite="{zu / 2}%"></span>
						{#if g.ziel !== undefined && g.ziel !== p}<span class="spalt" style:inset-inline="{(100 - g.ziel) / 2}%"></span>{/if}
					{:else}
						<span class="panzer" class:jalousie={g.behang === 'jalousie'} class:plissee={g.behang === 'plissee'} class:rollo={g.behang === 'rollo'} class:folgt={zug?.id === g.id} style:height="{zu}%" style:--dick={typeof n === 'number' ? `${6.5 - n * 0.045}px` : undefined}></span>
						{#if g.ziel !== undefined && g.ziel !== p}<span class="ziel" style:top="{100 - g.ziel}%"></span>{/if}
					{/if}
					<span class="kasten"></span>
				</div>
				<b aria-hidden="true" class:zwei={mit_lamellen}><span class:lang={stand(g).startsWith('Lamellen')}>{stand(g)}</span></b>
				{#if verschieden}<span class="art" aria-hidden="true">{art}</span>{/if}
				{#if t}
					<span aria-hidden="true" class:ist-offen={live.geprueft && t.stand !== 'zu' && t.stand !== null}>{!live.geprueft ? '…' : t.stand === 'zu' ? 'Tür zu' : (t.stand ?? '–')}</span>
				{:else if l.length <= 3 && (!verschieden || g.name !== art)}
					<span aria-hidden="true">{g.name}</span>
				{/if}
			</div>
		{/each}
	</div>
	<div class="stellung" role="group" aria-label={ziel ? ziel.name : verschieden ? 'Gesamter Sonnenschutz' : `Alle ${ueberschrift(l, true)}`}>
		<button type="button" use:spuerbar class="kapselknopf" onclick={() => stellen(100)}>Auf</button>
		<!-- Ein Knopf, der wechselt, und nicht zwei an derselben Stelle: Kommt der Rollladen an, während der Finger auf „Stopp“ liegt, soll er nicht wieder losfahren. -->
		{#if knopf}<button type="button" use:spuerbar use:griff={knopf.was === 'stopp' ? 'stopp' : { was: 'mitte', ruhe: RUHE_MS }} class="kapselknopf" class:wartet={faehrt && live.haelt.has(wen)} aria-disabled={knopf.was === 'stopp' && knopf.ruht} onclick={knopf.was === 'mitte' ? () => stellen(live.haus.mitte) : knopf.ruht ? undefined : stopp}>{knopf.was === 'stopp' ? 'Stopp' : `${live.haus.mitte}\u00a0%`}</button>{/if}
		<button type="button" use:spuerbar class="kapselknopf" onclick={() => stellen(0)}>Zu</button>
	</div>
	{#if mit_lamellen}<Lamellen l={drehbar} wahl={ziel} bind:zug={band} frei={(e) => e.pointerType === 'mouse' || !finger.rollt()} stellen={(wert) => void live.tun({ id: wen, was: 'neigung', wert })} />{/if}
</div>
<p class="fuss" aria-live="polite">
	{#if ziel}
		{#if unklar.includes(ziel)}Prüfe die Tür. Einzeln fährt der Antrieb auch ohne Meldung. {/if}
		{mit_lamellen && ziel.neigbar ? 'Knöpfe und Lamellen' : 'Die Knöpfe'} gelten für {ziel.name}. Noch ein Tipp darauf, und sie gelten wieder für alle.
	{:else if offen}
		{offen === 1 ? `${oben[0].kontakt!.name} steht` : `${offen} Türen stehen`} offen, „Zu“ lässt {ausgelassen(oben)} davor aus.
	{:else if stumm}
		{stumm === 1 ? `${unklar[0].kontakt!.name} meldet` : `${stumm} Türen melden`} sich nicht, „Zu“ lässt {ausgelassen(unklar)} davor aus.
	{:else}
		{#if ungesagt.length}
			{#if ungesagt.length === 1 && ungesagt[0].behang}{ungesagt[0].name} meldet keine Position.
			{:else}{l.length === 1 ? 'Er meldet' : ungesagt.length === l.length ? 'Sie melden' : ungesagt.length === 1 ? `${ungesagt[0].name} meldet` : `${ungesagt.length} melden`} nicht, wie weit {ungesagt.length === 1 ? 'er offen ist' : 'sie offen sind'}.{/if}
		{/if}
		{#if l.some(ziehbar)}
			<span class="mit-finger">{vorhang ? 'Den Vorhang kurz halten und zur Seite ziehen.' : 'Zum Verstellen kurz halten und ziehen.'}</span>
			<span class="mit-maus">{vorhang ? 'Den Vorhang zur Seite ziehen.' : 'Zum Verstellen ziehen.'}</span>{#if l.length > 1}{' '}Tippen wählt aus.{/if}
		{:else if l.length > 1}Tippen wählt aus.{/if}
	{/if}
</p>

<style>
	.front {
		--luft: #dfecf9;
		--lamelle: #b9bcc4;
		padding: var(--raum-4);
		border-radius: var(--radius);
		background: var(--flaeche);
	}

	.fenster {
		--himmel: linear-gradient(#cfe3f7, #eef5fb);
		--kasten: #8e9199;
		display: grid;
		grid-template-columns: repeat(var(--n), minmax(0, 92px));
		justify-content: space-evenly;
		gap: 9px;
	}

	.platz {
		container-type: inline-size;
		display: flex;
		flex-direction: column;
		text-align: center;
		font-size: var(--bildunterschrift);
		line-height: 1.28;
		color: var(--text-zweit);
		min-width: 0;
		/* Beim Halten soll Safari nicht die Schrift darunter markieren. */
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
	}

	/* Bis vier nebeneinander: Größer passt „offen“ nicht mehr unter einen. */
	.fenster {
		font-size: min(1em, 26px);
	}

	.platz b {
		font-weight: 600;
		color: var(--text);
		font-variant-numeric: tabular-nums;
	}

	/* „Lamellen“ soll auch neben drei anderen und bei großer Schrift ein ganzes Wort bleiben. */
	.platz .lang {
		font-size: min(1em, 23cqi);
	}

	/* Passt „Lamellen offen“ nicht in eine Zeile, ist für zwei immer Platz: Sonst rückte das Band unter dem Finger weg, sobald aus „zu“ mehr wird. */
	@container (inline-size < 7.4em) {
		.platz .zwei {
			min-height: 2.56em;
		}
	}

	.glas-flaeche {
		position: relative;
		height: 104px;
		margin-bottom: 7px;
		border-radius: 5px;
		overflow: hidden;
		background: var(--himmel);
		box-shadow: inset 0 0 0 2.5px var(--kasten);
		touch-action: pan-y;
		cursor: ns-resize;
		transition: scale 0.16s ease-out;
		-webkit-tap-highlight-color: transparent;
	}

	/* Der Finger hat ihn. `touch-action` ändert an dieser Berührung nichts mehr, daran sieht aber Aktualisieren.svelte, dass hier etwas gezogen wird. */
	.glas-flaeche.greift {
		--kasten: var(--akzent);
		scale: 1.08;
		z-index: 1;
		touch-action: none;
	}

	.glas-flaeche.seitlich {
		cursor: ew-resize;
	}

	.art {
		font-size: min(1em, 23cqi);
	}

	/* Lässt sich nicht ziehen. */
	.glas-flaeche.fest {
		cursor: pointer;
	}

	/* Wie weit er offen ist, weiß niemand: weder oben noch unten. */
	.glas-flaeche.unklar .stoff,
	.glas-flaeche.unklar .panzer {
		opacity: 0.35;
	}

	.glas-flaeche.gewaehlt {
		outline: 2.5px solid var(--akzent);
		outline-offset: 2px;
	}

	.panzer {
		position: absolute;
		top: 0;
		left: 2.5px;
		right: 2.5px;
		/* Offene Lamellen sieht man von der Kante. */
		background: repeating-linear-gradient(var(--lamelle) 0 var(--dick, 6.5px), transparent var(--dick, 6.5px) 8px);
		transition: height 0.6s ease-out;
	}

	.jalousie {
		--dick: 4px;
	}

	.jalousie::after {
		content: '';
		position: absolute;
		inset: 0 15%;
		border-inline: 1px solid var(--kasten);
	}

	.plissee {
		background: repeating-linear-gradient(var(--lamelle) 0 4px, var(--kasten) 4px 7px);
	}

	.rollo {
		background: var(--lamelle);
		box-shadow: inset 0 -3px var(--kasten);
	}

	.stoff, .spalt {
		position: absolute;
		inset: 0 2.5px 2.5px;
	}

	.stoff::before, .stoff::after {
		content: '';
		position: absolute;
		top: 0;
		bottom: 0;
		width: var(--breite);
		background: repeating-linear-gradient(to right, var(--lamelle) 0 7px, var(--kasten) 7px 10px);
		transition: width 0.6s ease-out;
	}

	.stoff::before {
		left: 0;
	}

	.stoff::after {
		right: 0;
		transform: scaleX(-1);
	}

	.spalt {
		border-inline: 2px dashed var(--akzent);
	}

	.stoff.folgt::before, .stoff.folgt::after,
	.panzer.folgt {
		transition: none;
	}

	.kasten {
		position: absolute;
		inset: 0 0 auto;
		height: 8px;
		background: var(--kasten);
	}

	.ziel {
		position: absolute;
		left: 2.5px;
		right: 2.5px;
		border-top: 2px dashed var(--akzent);
		transform: translateY(-1px);
	}

	.stellung {
		display: flex;
		gap: var(--raum-2);
		margin-top: var(--raum-3);
	}

	.stellung .kapselknopf {
		font-size: min(var(--unterzeile), 26px); /* Größer passen „Auf“, „30 %“ und „Zu“ nicht nebeneinander. */
		flex: 1;
		min-width: 0;
	}

	.fuss {
		margin: 0;
		padding: var(--raum-2) var(--raum-4) 0;
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.mit-finger {
		display: none;
	}

	@media (pointer: coarse) {
		.mit-maus {
			display: none;
		}

		.mit-finger {
			display: inline;
		}
	}

	@media (prefers-color-scheme: dark) {
		.front {
			--luft: #141b2d;
			--lamelle: #5b5e66;
		}

		.fenster {
			--himmel: linear-gradient(#0c1222, #1a2338);
			--kasten: #7b7e86;
		}
	}

	@media (min-width: 768px) and (min-height: 500px) {
		.glas-flaeche {
			height: 132px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.stoff::before, .stoff::after,
		.panzer,
		.glas-flaeche {
			transition: none;
		}
	}
</style>
