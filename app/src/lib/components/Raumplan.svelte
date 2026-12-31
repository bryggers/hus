<script lang="ts">
	/**
	 * Das Zimmer auf dem Grundriss, oben auf seiner Seite: Ein Tipp auf eine Lampe schaltet
	 * sie, einer auf eine Kamera zeigt ihr Bild. Hängen sie enger als ein Finger, zählt das
	 * Nächste, und der Name einer Lampe steht kurz da. Für VoiceOver und zum Dimmen gibt es die
	 * Schieber darunter, für die Kamera ihr Bild. Hat das Zimmer beides nicht, etwa ein Bad, ist
	 * der Plan nur zum Ansehen.
	 */
	import { onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { griff } from '#lib/griff';
	import { spuerbar_unter } from '#lib/haptik';
	import type { Punkt } from '#lib/flaechen';
	import { abstand, getroffen, helligkeiten } from '#lib/leuchten';
	import type { Live } from '#lib/live.svelte';
	import { musikorte } from '#lib/musik';
	import Schall from './Schall.svelte';
	import { pfad } from '#lib/pfad';
	import { blatt_mit, kameras_im_plan, lampen_im_plan, sicht_auf } from '#lib/raumplan';
	import Kamerazeichen from './Kamerazeichen.svelte';
	import Leuchtpunkte from './Leuchtpunkte.svelte';
	import Planausschnitt from './Planausschnitt.svelte';

	let { raum, live, mit_kameras = false, wahl }: { raum: string; live: Live; /** Bilder sehen nur Erwachsene. */ mit_kameras?: boolean; /** Diese Lampen sind im Blatt darunter gewählt, und ihre Farbe. Ein Tipp auf eine andere wählt dann die (Eckenblatt.svelte), statt sie zu schalten. */ wahl?: { ids: string[]; farbe: string } } = $props();

	const h = $derived(live.haus);
	const blatt = $derived(blatt_mit(h, raum));
	const zimmer = $derived(blatt?.zimmer.find((x) => x.raum?.id === raum));
	const sicht = $derived(blatt && zimmer ? sicht_auf(blatt, zimmer) : null);
	const musik = $derived(zimmer && live.sicher && !wahl ? musikorte(h, zimmer) : []);
	const lampen = $derived(blatt && sicht ? lampen_im_plan(h, blatt, sicht, raum) : []);

	const kameras = $derived(mit_kameras && blatt ? kameras_im_plan(h, blatt, raum) : []);

	/** Was eben geschaltet wurde. */
	let gesagt = $state<{ text: string; x: number; y: number } | null>(null);
	/** Wie breit der Plan und das Schild sind: Es soll auch am Rand ganz zu lesen sein. */
	let [platz, schild] = $state([0, 0]);
	const mitte = $derived(gesagt ? Math.min(platz - schild / 2 - 8, Math.max(schild / 2 + 8, (gesagt.x / 100) * platz)) : 0);
	let uhr: ReturnType<typeof setTimeout> | undefined;
	onDestroy(() => clearTimeout(uhr));

	/** Mitte einer Leuchte im Ausschnitt, in Prozent. */
	const im_bild = (ort: Punkt, bis?: Punkt) => ({ x: (((bis ? (ort[0] + bis[0]) / 2 : ort[0]) - sicht![0]) / sicht![2]) * 100, y: (((bis ? (ort[1] + bis[1]) / 2 : ort[1]) - sicht![1]) / sicht![3]) * 100 });
	/** So weit daneben zählt ein Tipp noch, in Pixeln. */
	const DANEBEN = 30;
	let flaeche: HTMLElement | undefined = $state();
	let fuss: HTMLElement | undefined = $state();
	/** Wo das auf dem Blatt liegt, und wie viele Meter ein Pixel dort sind. */
	function stelle(e: MouseEvent, r: DOMRect): { p: Punkt; m: number } {
		const m = sicht![2] / r.width;
		return { p: [sicht![0] + (e.clientX - r.left) * m, sicht![1] + (e.clientY - r.top) * m], m };
	}
	/** Die Lampe unter diesem Tipp, der woanders ankam: Solange ein Blatt offen ist, nimmt die Seite dahinter keinen an. */
	export function lampe_bei(e: MouseEvent): string | null {
		const r = flaeche?.getBoundingClientRect();
		if (!sicht || !r || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return null;
		const { p, m } = stelle(e, r);
		return getroffen(lampen, p, DANEBEN * m)?.q.leuchte.lampe ?? null;
	}
	/** Der Plan mit dem Satz darunter, ohne den Rand danach: Das Blatt soll beides nicht verdecken. */
	export function platz_da(): DOMRect | null {
		const [r, satz] = [flaeche?.getBoundingClientRect(), new Range()];
		if (fuss) satz.selectNodeContents(fuss);
		return r ? new DOMRect(r.x, r.y, r.width, Math.max(r.bottom, satz.getBoundingClientRect().bottom) - r.y) : null;
	}
	function tippen(e: MouseEvent & { currentTarget: HTMLElement }) {
		if (!sicht) return;
		const { p, m } = stelle(e, e.currentTarget.getBoundingClientRect());
		const treffer = getroffen(lampen, p, DANEBEN * m);
		const bis_zur_lampe = treffer ? abstand(treffer.q.stellen[treffer.stelle], p) : DANEBEN * m;
		const kamera = kameras.map((k) => ({ k, weit: abstand(k, p) })).sort((a, b) => a.weit - b.weit)[0];
		if (kamera && kamera.weit <= bis_zur_lampe) return void goto(pfad(`/kameras/${kamera.k.id}`));
		const g = treffer && h.geraete[treffer.q.leuchte.lampe];
		if (!treffer || !g) return;
		const { ort, bis } = treffer.q.stellen[treffer.stelle];
		const [x, y] = bis ? [(ort[0] + bis[0]) / 2, (ort[1] + bis[1]) / 2] : ort;
		gesagt = { text: g.weg ? `${g.name} meldet sich nicht` : `${g.name} ${g.an ? 'aus' : 'an'}`, x: ((x - sicht[0]) / sicht[2]) * 100, y: ((y - sicht[1]) / sicht[3]) * 100 };
		clearTimeout(uhr);
		uhr = setTimeout(() => (gesagt = null), 1600);
		if (g.weg) return;
		// Nimmt es niemand an, soll es auch nicht dastehen.
		void live.tun({ id: g.id, was: g.an ? 'aus' : 'an' }).then((ok) => ok || (gesagt = null));
	}
</script>

{#snippet schall()}
	{#if sicht && zimmer}
		{#each musik as { id, ort, radius } (id)}
			{@const p = im_bild(ort)}
			<Schall {sicht} umriss={zimmer.umriss} {ort} {radius} />
			<a class="lautsprecher" href="#musik" aria-label="Zur Musik" style:left="{p.x}%" style:top="{p.y}%" onclick={(e) => e.stopPropagation()}></a>
		{/each}
	{/if}
{/snippet}

{#if blatt && sicht && (lampen.length || kameras.length)}
	<!-- Die Schieber darunter können dasselbe und mehr, auch mit Tastatur und VoiceOver. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div class="raumplan" bind:this={flaeche} style:--breit={sicht[2] / sicht[3]} bind:clientWidth={platz} onclick={tippen} use:griff={lampen.map((q) => Number(h.geraete[q.leuchte.lampe]?.an)).join()} use:spuerbar_unter={lampen.flatMap((q) => q.stellen.map(({ ort, bis }) => im_bild(ort, bis)))}>
		<Planausschnitt {blatt} haus={h} {sicht} ungewiss={!live.geprueft}>
			{@render schall()}
			<Leuchtpunkte l={lampen} {sicht} hell={helligkeiten(h)} {wahl} />
			{#if kameras.length}<Kamerazeichen l={kameras} {blatt} haus={h} {sicht} />{/if}
			{#if gesagt}<span class="gesagt" aria-hidden="true" class:drunter={gesagt.y < 18} bind:clientWidth={schild} style:left="{mitte}px" style:top="{gesagt.y}%">{gesagt.text}</span>{/if}
		</Planausschnitt>
	</div>
	<p bind:this={fuss} class="fuss" aria-hidden="true">{wahl ? 'Ein Tipp auf eine Lampe wählt sie aus.' : !lampen.length ? 'Ein Tipp auf die Kamera zeigt sie groß.' : kameras.length ? 'Ein Tipp auf eine Lampe schaltet sie, einer auf die Kamera zeigt ihr Bild.' : 'Ein Tipp auf eine Lampe schaltet sie.'}</p>
{:else if blatt && sicht}
	<div class="raumplan zum-ansehen" style:--breit={sicht[2] / sicht[3]}><Planausschnitt {blatt} haus={h} {sicht} ungewiss={!live.geprueft}>{@render schall()}</Planausschnitt></div>
{/if}

<style>
	.lautsprecher {
		position: absolute;
		/* Über der Tastfläche der Lampen. Sonst schaltet ein Tipp auf den HomePod das Lichtband dahinter. */
		z-index: 2;
		transform: translate(-50%, -50%);
		width: var(--treffflaeche);
		height: var(--treffflaeche);
		border-radius: 50%;
	}

	.raumplan {
		cursor: pointer;
		position: relative;
		/* Die Fläche um eine Lampe am Rand reicht sonst über den Plan hinaus. */
		overflow: clip;
		/* Hoch und runter rollt die Seite, vergrößern lässt sich der Plan nicht. */
		touch-action: pan-y;
		user-select: none;
		-webkit-user-select: none;
		-webkit-tap-highlight-color: transparent;
	}

	/* Darunter fehlt der Satz, was ein Tipp tut, also ist es so weit wie von Karte zu Karte. */
	.zum-ansehen {
		margin-bottom: var(--raum-5);
		cursor: auto;
	}

	/* Am iPad und am Mac nicht höher, als dass die Schieber noch zu sehen sind. */
	@media (min-width: 600px) {
		.raumplan {
			max-width: calc(340px * var(--breit));
		}
	}

	.fuss {
		margin: 0;
		padding: var(--raum-2) var(--raum-4) var(--raum-4);
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.gesagt {
		position: absolute;
		max-width: calc(100% - 16px);
		overflow: hidden;
		text-overflow: ellipsis;
		transform: translate(-50%, calc(-100% - 16px));
		padding: 4px 12px;
		border-radius: var(--radius-rund);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font-size: var(--unterzeile);
		font-weight: 600;
		white-space: nowrap;
		pointer-events: none;
	}

	.gesagt.drunter {
		transform: translate(-50%, 16px);
	}
</style>
