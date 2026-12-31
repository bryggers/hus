<script lang="ts">
	import { z, type Punkt } from '#lib/flaechen';
	import type { Haus } from '#lib/haus';
	import { musikplatz, passt, RADIUS } from '#lib/musik';
	import { blatt_mit, sicht_auf } from '#lib/raumplan';
	import Planausschnitt from './Planausschnitt.svelte';
	import Schall from './Schall.svelte';

	let { haus, raum, platz, radius = $bindable(), setzen }: { haus: Haus; raum: string; platz: Punkt | null; radius: number; setzen: (p: Punkt | null) => void } = $props();
	const blatt = $derived(blatt_mit(haus, raum));
	const x = $derived(blatt?.zimmer.find((y) => y.raum?.id === raum));
	const sicht = $derived(blatt && x && sicht_auf(blatt, x));
	const ort = $derived(x && musikplatz(x, platz));
	const meter = (n: number) => `${n.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}\u00a0m`;
	let daneben = $state(false);

	function hin(p: Punkt) {
		daneben = !x || !passt(x, p);
		if (!daneben) setzen(p);
	}
	function tippen(e: MouseEvent & { currentTarget: HTMLButtonElement }) {
		if (!sicht || !e.detail) return;
		const r = e.currentTarget.getBoundingClientRect();
		hin([z(sicht[0] + (e.clientX - r.left) * sicht[2] / r.width), z(sicht[1] + (e.clientY - r.top) * sicht[3] / r.height)]);
	}
	function schieben(e: KeyboardEvent) {
		if (!ort) return;
		const [a, b] = ort;
		const richtung: Record<string, Punkt> = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] };
		const d = richtung[e.key];
		if (!d) return;
		e.preventDefault();
		hin([z(a + d[0]), z(b + d[1])]);
	}
</script>

{#if blatt && sicht && x && ort}
	<h3 class="blatt-kopf">Platz im Grundriss</h3>
	<div class="zimmer">
		<Planausschnitt {blatt} {haus} {sicht}>
			<Schall {sicht} umriss={x.umriss} {ort} {radius} />
		</Planausschnitt>
		<button class="setzen" type="button" aria-label="Platz des HomePods. Mit den Pfeiltasten verschieben." onclick={tippen} onkeydown={schieben}></button>
	</div>
	<p class="blatt-fussnote" aria-live="polite">
		{#if daneben}Dieser Platz liegt außerhalb des Raums.{:else}Tippe im Plan auf den Platz des HomePods.{/if}
		<span class="nur-vorlesen">{meter(ort[0] - sicht[0])} von links, {meter(ort[1] - sicht[1])} von oben.</span>
	</p>
	<div class="blatt-karte">
		<label class="regler">
			<span>Radius <span class="wert">{meter(radius)}</span></span>
			<input type="range" min={RADIUS.min} max={RADIUS.max} step="0.1" aria-label="Radius" aria-valuetext={meter(radius)} bind:value={radius} />
		</label>
	</div>
	{#if platz || radius !== RADIUS.normal}
		<button class="zurueck" type="button" onclick={() => { daneben = false; radius = RADIUS.normal; setzen(null); }}>Platz und Radius zurücksetzen</button>
	{/if}
{/if}

<style>
	.zimmer {
		position: relative;
	}
	button {
		padding: 0;
		border: none;
		background: transparent;
	}
	.setzen {
		position: absolute;
		inset: 0;
		cursor: crosshair;
	}
	.regler {
		display: grid;
		padding: var(--raum-3) var(--raum-4) var(--raum-1);
	}
	.regler > span {
		display: flex;
		justify-content: space-between;
	}
	.wert {
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}
	input {
		width: 100%;
		height: var(--treffflaeche);
		margin: 0;
		accent-color: var(--akzent);
	}
	.zurueck {
		color: var(--akzent);
		padding-inline: var(--raum-4);
		min-height: var(--treffflaeche);
		cursor: pointer;
	}
</style>
