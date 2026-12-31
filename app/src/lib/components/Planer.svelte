<script lang="ts">
	/**
	 * Eine Etage zum Anfassen. Ein Tipp wählt ein Zimmer. Ziehen setzt es woandershin, an den Griffen
	 * gehen die Wände mit. Was beim Loslassen herauskäme, steht schon beim Ziehen da, die anderen
	 * Zimmer rücken sichtbar zur Seite. Gerechnet wird in lib/planer.ts.
	 */
	import { untrack } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion, Tween } from 'svelte/motion';
	import Planausschnitt from './Planausschnitt.svelte';
	import { huelle, mehr, RICHTUNG, verschoben, type Himmel, type Punkt, type Rechteck } from '#lib/flaechen';
	import { lage, mit_aussentueren, type Blatt } from '#lib/grundriss';
	import type { Haus } from '#lib/haus';
	import { tick } from '#lib/haptik';
	import { absetzen, gerutscht, in_ruhe, LEERER_PLATZ, wand_ziehen, ziel_bei, zimmer_bei, type Anordnung } from '#lib/planer';

	let {
		blatt,
		haus,
		p,
		stand,
		gewaehlt,
		fest = false,
		onwaehlen,
		onaendern
	}: {
		blatt: Blatt;
		haus: Haus;
		/** Wo die Zimmer liegen. `null`: Hier lässt sich nichts verschieben. */
		p: Anordnung | null;
		/** Welcher gesicherte Stand das ist (lib/planentwurf.svelte.ts). */
		stand: string;
		gewaehlt: string | null;
		/** Nur ansehen. */
		fest?: boolean;
		onwaehlen: (id: string | null) => void;
		/** `stand`: wovon aus jemand gezogen hat. Vielleicht kam seitdem etwas von einem anderen Gerät. */
		onaendern: (neu: Anordnung, stand: string) => void;
	} = $props();

	const WAND = 0.3;
	/** So viel ist um das Haus herum frei: Dorthin zieht man die Außenwand oder setzt etwas an. */
	const RAND = 0.8;
	const SEITEN: Himmel[] = ['n', 'o', 's', 'w'];

	/** `p` und `stand`: der Plan beim Aufsetzen. */
	type Zug = { nr: number; id: string; was: 'zimmer' | Himmel; p: Anordnung; stand: string; von: Punkt; start: Punkt; bei: Punkt; bewegt: boolean; wohin: string; neu: Anordnung };
	let zug = $state.raw<Zug | null>(null);

	const namen = $derived(new Map(haus.raeume.map((r) => [r.id, r.name])));
	const texte = $derived(new Map(blatt.zimmer.map((x) => [x.id, x.text])));
	const mit_treppe = $derived(new Set(blatt.zimmer.filter((x) => x.treppen.length).map((x) => x.id)));
	let breite = $state(0);
	const gemessen = new Map<string, number>();
	/** Wie breit ein Name ist, in em, mit etwas Luft. Gemessen: „Wohnzimmer“ braucht viel mehr Platz als „Flur unten“, und fehlt ein Pixel, endet er mit „…“. In dieser Größe, denn kleine Schrift läuft bei Apple weiter. */
	function lang(name: string): number {
		const stift = breite && !gemessen.has(name) ? document.createElement('canvas').getContext('2d') : null;
		if (stift) {
			stift.font = `600 11px ${getComputedStyle(document.documentElement).fontFamily}`;
			gemessen.set(name, stift.measureText(name).width / 11 + 0.4);
		}
		return gemessen.get(name) ?? name.length * 0.56 + 0.9;
	}
	/** Kleiner steht hier nichts, in Pixeln. */
	const KLEIN = 10;
	/** Wo der Name steht: zwischen den Möbeln, und ist es dort zu eng für ihn, auf derselben Höhe über das ganze Zimmer. Solange jemand eins gewählt hat, sind sie weg, nur die Treppe bleibt. */
	function platz_fuer_namen(id: string, r: Rechteck, name: string): Rechteck {
		const frei = zieht || (gewaehlt && (gewaehlt === id || !mit_treppe.has(id))) ? null : texte.get(id);
		if (!frei) return r;
		return breite && (frei[2] / sicht[2]) * breite < lang(name) * KLEIN ? [r[0], frei[1], r[2], frei[3]] : frei;
	}
	/** Solange jemand zieht, bleibt darunter alles stehen, auch wenn von woanders etwas kommt. */
	const da = $derived<Anordnung>(zug?.p ?? p ?? Object.fromEntries(blatt.zimmer.filter((x) => x.raum).map((x) => [x.id, x.bezug])));

	/* ---------- Der Ausschnitt ---------- */
	const ziel = $derived(mit_aussentueren(mehr(huelle(Object.values(da)), WAND + RAND), blatt.zimmer));
	const fahrt = new Tween(untrack(() => ziel), { duration: () => (prefersReducedMotion.current ? 0 : 320), easing: cubicOut });
	const sicht = $derived(fahrt.current);
	let zuletzt = untrack(() => da);
	$effect.pre(() => {
		const [neu, hin] = [da, ziel];
		untrack(() => {
			// Rutscht das ganze Haus auf dem Blatt, etwa weil links etwas angebaut ist, rutscht der Ausschnitt mit. Sonst spränge es erst zur Seite.
			const weit = gerutscht(zuletzt, neu);
			zuletzt = neu;
			if (weit[0] || weit[1]) void fahrt.set(verschoben(fahrt.current, weit), { duration: 0 });
			void fahrt.set(hin);
		});
	});

	/* ---------- Ziehen ---------- */
	let flaeche: HTMLElement | undefined = $state();
	/** Was gerade dasteht: beim Ziehen schon das Ergebnis. */
	const steht = $derived(zug?.bewegt ? zug.neu : da);
	const zieht = $derived(!!zug?.bewegt);
	const meter = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	/** Bei wem gerade eine Zahl hilft: beim gewählten, und beim Ziehen an einer Wand bei allen, die sich ändern. */
	const mit_mass = (id: string) => id === gewaehlt || (zieht && zug!.was !== 'zimmer' && steht[id].join() !== da[id].join());

	const punkt = ([x, y]: Punkt): Punkt => {
		const r = flaeche!.getBoundingClientRect();
		return [sicht[0] + ((x - r.left) / r.width) * sicht[2], sicht[1] + ((y - r.top) / r.height) * sicht[3]];
	};
	/** Mit der Maus lässt sich jedes Zimmer gleich ziehen. Mit dem Finger erst, wenn es gewählt ist: Sonst rollte die Seite nicht mehr, sobald er auf dem Plan liegt. */
	function runter(e: PointerEvent, id: string, was: Zug['was']) {
		if (!p || fest || zug || e.button !== 0 || !e.isPrimary || (was === 'zimmer' && e.pointerType !== 'mouse' && id !== gewaehlt)) return;
		const start: Punkt = [e.clientX, e.clientY];
		const von = punkt(start);
		zug = { nr: e.pointerId, id, was, p, stand, von, start, bei: von, bewegt: false, wohin: '', neu: p };
	}
	function bewegt(e: PointerEvent) {
		if (!zug || e.pointerId !== zug.nr) return;
		if (e.pointerType === 'mouse' && !e.buttons) return abbruch();
		if (!zug.bewegt) {
			if (Math.hypot(e.clientX - zug.start[0], e.clientY - zug.start[1]) < 5) return;
			// Auch wer ruckartig aus dem Plan zieht, lässt hier los.
			flaeche!.setPointerCapture(e.pointerId);
			if (gewaehlt !== zug.id) onwaehlen(zug.id);
		}
		finger = [e.clientX, e.clientY];
		folgen();
	}
	/** Wo der Finger auf dem Schirm ist. */
	let finger: Punkt = [0, 0];
	/** Gemessen wird immer am Plan von vorher. Sonst liefe das Ziel unter dem Finger davon. */
	function folgen() {
		if (!zug) return;
		const { p, id, was, von } = zug;
		const bei = punkt(finger);
		if (was !== 'zimmer') {
			const quer = was === 'n' || was === 's' ? 1 : 0;
			return void (zug = { ...zug, bei, bewegt: true, neu: wand_ziehen(p, id, was, bei[quer] - von[quer]) });
		}
		const z = ziel_bei(p, id, bei);
		const wohin = z ? JSON.stringify(z) : '';
		if (wohin !== zug.wohin) tick();
		zug = { ...zug, bei, bewegt: true, wohin, neu: wohin === zug.wohin && z?.art !== 'anbau' ? zug.neu : ((z && absetzen(p, id, z, bei)) ?? p) };
	}
	/** So nah am Rand des Schirms rollt die Seite nach, solange dort noch Plan ist: Sonst ließe sich nichts auf ein Zimmer ziehen, das gerade nicht zu sehen ist. */
	const AM_RAND = 90;
	$effect(() => {
		if (!zieht) return;
		let bild = requestAnimationFrame(function rollen() {
			bild = requestAnimationFrame(rollen);
			const { top, bottom } = flaeche!.getBoundingClientRect();
			const [oben, unten] = [AM_RAND - finger[1], finger[1] - innerHeight + AM_RAND];
			const um = oben > 0 && top < AM_RAND ? -oben : unten > 0 && bottom > innerHeight - AM_RAND ? unten : 0;
			if (!um) return;
			const davor = scrollY;
			scrollBy({ top: um / 8, behavior: 'instant' });
			if (scrollY !== davor) folgen();
		});
		return () => cancelAnimationFrame(bild);
	});
	function hoch(e: PointerEvent) {
		if (!zug || e.pointerId !== zug.nr) return;
		const { bewegt: ja, neu, p: davor, stand: seit } = zug;
		zug = null;
		if (ja) losgelassen = performance.now();
		if (ja && neu !== davor) onaendern(neu, seit);
	}
	/** Ein Tipp neben das Haus lässt los. Einer auf einen Griff meint das Zimmer darunter: Beim schmalen Nachbarn liegt der Griff über der Mitte. Der Klick nach dem Ziehen kommt auch hier an, er meint nichts. */
	function daneben(e: MouseEvent) {
		const auf = (e.target as HTMLElement).closest('.raum, .griff');
		if (!gewaehlt || auf?.matches('.raum') || performance.now() - losgelassen <= 100) return;
		const id = auf && zimmer_bei(da, punkt([e.clientX, e.clientY]));
		if (!auf || id) onwaehlen(id);
	}
	let losgelassen = 0;
	/** Zurück-Geste, Anruf: Das ist kein Loslassen. */
	const abbruch = () => void (zug = null);

	/** Wo der Griff sitzt: in der Mitte der Wand, innen auf der dünnen, außen auf der dicken. Ins Zimmer reicht er höchstens ein Viertel, damit in der Mitte immer das Zimmer zu greifen ist. */
	function griff(r: Rechteck, s: Himmel): string {
		const [vx, vy] = RICHTUNG[s];
		const [x, y] = [r[0] + r[2] / 2 + vx * (r[2] / 2 + 0.075), r[1] + r[3] / 2 + vy * (r[3] / 2 + 0.075)];
		return `left:${((x - sicht[0]) / sicht[2]) * 100}%;top:${((y - sicht[1]) / sicht[3]) * 100}%;--viertel:${((vx ? r[2] : r[3]) / 4 / sicht[2]) * 100}cqi`;
	}
	const schwebt = $derived(zug && zieht && zug.was === 'zimmer' ? `left:${((zug.bei[0] - sicht[0]) / sicht[2]) * 100}%;top:${((zug.bei[1] - sicht[1]) / sicht[3]) * 100}%` : null);
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && zug && abbruch()} />

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div class="planer" style:--verhaeltnis={sicht[2] / sicht[3]} class:waehlt={!!gewaehlt} class:zieht class:wand={zieht && zug?.was !== 'zimmer'} bind:this={flaeche} bind:clientWidth={breite} onpointermove={bewegt} onpointerup={hoch} onpointercancel={abbruch} onclick={daneben}>
	<Planausschnitt {blatt} haus={in_ruhe(haus)} {sicht} mit_licht={false}>
		{#if zieht}
			<div class="umbau" aria-hidden="true">
				{#each Object.entries(steht) as [id, r] (id)}<i class="mauer" style={lage(mehr(r, WAND), sicht)}></i>{/each}
				{#each Object.entries(steht) as [id, r] (id)}<i class="boden" class:hier={id === zug?.id} style={lage(r, sicht)}></i>{/each}
			</div>
		{/if}
		{#each Object.entries(steht) as [id, r] (id)}
			{@const name = namen.get(id) ?? ''}
			{@const platz = platz_fuer_namen(id, r, name)}
			<button
				type="button"
				class="raum"
				class:gewaehlt={id === gewaehlt}
				disabled={fest || !p}
				aria-pressed={id === gewaehlt}
				aria-label="{name || LEERER_PLATZ}, {meter(r[2])} mal {meter(r[3])} Meter"
				style={lage(r, sicht)}
				onpointerdown={(e) => runter(e, id, 'zimmer')}
				onclick={() => onwaehlen(id)}
			>
				<span class="schild" style="{lage(platz, r)};--breit:{(platz[2] / sicht[2]) * 100}cqi;--lang:{lang(name)}">
					{#if name && !(schwebt && id === zug!.id)}<b>{name}</b>{/if}
					{#if mit_mass(id)}<span class="mass"><span>{meter(r[2])} × {meter(r[3])}</span></span>{/if}
				</span>
			</button>
		{/each}
		{#if p && !fest && gewaehlt && da[gewaehlt] && !schwebt}
			{#each SEITEN as s (s)}
				<i class="griff {s}" class:hier={zug?.was === s} role="presentation" style={griff(steht[gewaehlt], s)} onpointerdown={(e) => runter(e, gewaehlt!, s)}></i>
			{/each}
		{/if}
		{#if schwebt}<span class="schwebt" style={schwebt} aria-hidden="true">{namen.get(zug!.id) ?? LEERER_PLATZ}</span>{/if}
	</Planausschnitt>
</div>

<style>
	.planer {
		--plan-wand: #4a5f7c;
		--plan-boden: #ffffff;
		container: planer / inline-size;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		-webkit-tap-highlight-color: transparent;
	}

	@media (prefers-color-scheme: dark) {
		.planer {
			--plan-wand: #435873;
			--plan-boden: #1c1c1e;
		}
	}

	/* Wer Wände verschiebt, braucht keine Möbel: Sie stehen danach ohnehin anders. */
	.planer :global(.stueck) {
		transition: opacity 0.2s ease;
	}

	.waehlt :global(.stueck) {
		opacity: 0;
	}

	.waehlt :global(.treppe),
	.waehlt :global(.fein) {
		opacity: 0.4;
	}

	.zieht {
		cursor: grabbing;
	}

	.zieht :global(.ganz) {
		visibility: hidden;
	}

	/* Er bleibt so hoch wie gerechnet, auch wenn das Blatt höher ist, weil eine andere Etage tiefer ist, und rollt nie in sich: Sonst träfe der Finger daneben. */
	.planer :global(.ausschnitt) {
		min-height: 0;
		overflow: clip;
	}

	/* Was außen angesetzt wird, darf über den Rand hinausragen, bis der Plan nachrückt. */
	.zieht {
		position: relative;
		z-index: 1;
	}

	.zieht :global(.ausschnitt) {
		overflow: visible;
	}

	.umbau i {
		position: absolute;
		transition: left 0.18s ease, top 0.18s ease, width 0.18s ease, height 0.18s ease;
	}

	.mauer {
		background: var(--plan-wand);
	}

	.boden {
		background: var(--plan-boden);
	}

	.boden.hier {
		background: color-mix(in srgb, var(--akzent) 16%, var(--plan-boden));
		box-shadow: inset 0 0 0 2px var(--akzent);
	}

	.raum {
		position: absolute;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: none;
		color: var(--text);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.raum:disabled {
		color: var(--text);
		cursor: default;
	}

	.raum:active:active {
		opacity: 1;
	}

	.zieht .raum {
		cursor: inherit;
		transition: left 0.18s ease, top 0.18s ease, width 0.18s ease, height 0.18s ease;
	}

	/* An einer Wand folgt alles dem Finger, ohne Verzug. */
	.wand .raum,
	.wand .umbau i {
		transition: none;
	}

	.raum.gewaehlt {
		background: color-mix(in srgb, var(--akzent) 12%, transparent);
		box-shadow: inset 0 0 0 2px var(--akzent);
		cursor: grab;
		touch-action: none;
	}

	.zieht .raum.gewaehlt {
		background: none;
		box-shadow: none;
	}

	/* Ein langer Name beginnt links und endet mit „…“. Das Maß steht nur da, wenn es ganz hineinpasst: Halb zu lesen wäre es ein anderes. Was nicht passt, bricht um und liegt damit außerhalb (wie in Blatt.svelte). */
	.schild {
		position: absolute;
		display: flex;
		flex-flow: column wrap;
		justify-content: center;
		align-content: flex-start;
		overflow: hidden;
		font-size: max(10px, min(calc(0.49em + 1cqi), calc(var(--breit, 100cqi) / var(--lang, 1))));
		line-height: 1.2;
		white-space: nowrap;
		pointer-events: none;
	}

	.schild > * {
		box-sizing: border-box;
		width: 100%;
		height: 1.2em;
		overflow: hidden;
	}

	.schild b {
		padding-inline: 1px;
		font-weight: 600;
		letter-spacing: -0.01em;
		text-align: center;
		text-overflow: ellipsis;
	}

	.mass {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		font-size: 0.92em;
		font-variant-numeric: tabular-nums;
		color: color-mix(in srgb, var(--text) 35%, var(--text-zweit));
	}

	.mass::before {
		content: '';
		width: 0.5px;
		height: 1.2em;
	}

	/* Zu sehen ist ein kurzer Balken, zu treffen eine ganze Fingerkuppe. Sie liegt mehr außen, innen greift man das Zimmer. */
	.griff {
		--innen: calc(-1 * clamp(0px, var(--viertel) - 4px, 14px));
		position: absolute;
		width: 26px;
		height: 8px;
		margin: -4px 0 0 -13px;
		border-radius: 4px;
		background: #fff;
		box-shadow: 0 0 0 1.5px var(--akzent-voll), 0 1px 4px rgb(0 0 0 / 0.3);
		touch-action: none;
		cursor: ns-resize;
	}

	.griff.o,
	.griff.w {
		width: 8px;
		height: 26px;
		margin: -13px 0 0 -4px;
		cursor: ew-resize;
	}

	.griff.hier {
		background: var(--akzent-voll);
	}

	.griff::after {
		content: '';
		position: absolute;
		inset: -22px -12px var(--innen);
	}

	.griff.s::after {
		inset: var(--innen) -12px -22px;
	}

	.griff.o::after {
		inset: -12px -22px -12px var(--innen);
	}

	.griff.w::after {
		inset: -12px var(--innen) -12px -22px;
	}

	/* Über dem Finger, sonst verdeckt er ihn. */
	.schwebt {
		position: absolute;
		padding: 7px 14px;
		border-radius: var(--radius-rund);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font-size: var(--unterzeile);
		font-weight: 600;
		white-space: nowrap;
		box-shadow: var(--schatten-schwebend);
		transform: translate(-50%, calc(-100% - 26px));
		pointer-events: none;
	}

	@media (prefers-reduced-motion: reduce) {
		.umbau i,
		.zieht .raum,
		.planer :global(.stueck) {
			transition: none;
		}
	}
</style>
