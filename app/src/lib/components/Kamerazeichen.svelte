<script lang="ts">
	/**
	 * Kameras auf dem Plan eines Raums: wo sie hängen und wohin sie schauen. Der Blick endet an den
	 * Wänden, draußen an den Häusern. Nur gezeichnet, getippt wird auf die Fläche darunter.
	 */
	import Symbol from './Symbol.svelte';
	import { kasten, mehr, z, type Rechteck } from '#lib/flaechen';
	import type { Blatt, PlanKamera } from '#lib/grundriss';
	import type { Haus } from '#lib/haus';

	let { l, blatt, haus, sicht }: { l: PlanKamera[]; blatt: Blatt; haus: Haus; sicht: Rechteck } = $props();
	const eigene = $props.id();

	const WEIT = 6;
	/** So weit öffnet sich der Blick, in Grad. Was die Kamera wirklich sieht, weiß Hus nicht. */
	const WINKEL = 80;
	const an = (k: PlanKamera) => !!haus.geraete[k.id]?.an && !haus.geraete[k.id].weg;
	function blick({ ort: [x, y], blick: g, weite = WEIT }: PlanKamera): string {
		const p = (w: number) => `${z(x + Math.sin((w * Math.PI) / 180) * weite)} ${z(y - Math.cos((w * Math.PI) / 180) * weite)}`;
		return `M${x} ${y}L${p(g - WINKEL / 2)}A${weite} ${weite} 0 0 1 ${p(g + WINKEL / 2)}z`;
	}
	/** Bis wohin man von hier aus sieht: im Zimmer dessen Boden, im Garten alles außer den Häusern. */
	const zimmer = (k: PlanKamera) => blatt.zimmer.find((q) => q.raum?.id === haus.geraete[k.id]?.raum);
	const haeuser = $derived(blatt.zimmer.filter((q) => q.art !== 'boden').flatMap((q) => q.feld.map((f) => kasten(mehr(f, q.art === 'zimmer' ? q.wand : 0)))).join(''));
	const links = ([x]: PlanKamera['ort']) => ((x - sicht[0]) / sicht[2]) * 100;
	const oben = ([, y]: PlanKamera['ort']) => ((y - sicht[1]) / sicht[3]) * 100;
</script>

<div class="kameras" aria-hidden="true">
	<svg viewBox={sicht.join(' ')}>
		{#each l as k, i (k.id)}
			{@const q = zimmer(k)}
			{#if an(k) && q}
				<mask id="{eigene}-{i}" maskUnits="userSpaceOnUse" x={sicht[0]} y={sicht[1]} width={sicht[2]} height={sicht[3]}>
					<path d={q.flaeche} fill="#fff" />
					{#if q.art === 'boden'}<path d={haeuser} />{/if}
				</mask>
				<radialGradient id="{eigene}-{i}-licht" gradientUnits="userSpaceOnUse" cx={k.ort[0]} cy={k.ort[1]} r={k.weite ?? WEIT}>
					<stop offset="0" class="nah" />
					<stop offset="1" class="fern" />
				</radialGradient>
				<path d={blick(k)} fill="url(#{eigene}-{i}-licht)" mask="url(#{eigene}-{i})" />
			{/if}
		{/each}
	</svg>
	{#each l as k (k.id)}<span class="marke" class:an={an(k)} style:left="{links(k.ort)}%" style:top="{oben(k.ort)}%"><Symbol name={an(k) ? 'kamera' : 'kamera-aus'} groesse="15px" /></span>{/each}
</div>

<style>
	.kameras,
	svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}

	.nah {
		stop-color: var(--akzent);
		stop-opacity: 0.42;
	}

	.fern {
		stop-color: var(--akzent);
		stop-opacity: 0;
	}

	.marke {
		position: absolute;
		display: grid;
		place-items: center;
		width: 26px;
		height: 26px;
		border-radius: 50%;
		transform: translate(-50%, -50%);
		background: var(--flaeche-hoch);
		color: var(--text-zweit);
		box-shadow: 0 0 0 1.5px var(--text-zweit);
	}

	.marke.an {
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		box-shadow: 0 0 0 2px var(--flaeche);
	}

	/* `.kameras svg` meint die Zeichnung, nicht das Symbol in der Marke. */
	.marke :global(svg) {
		position: static;
		width: 1em;
		height: 1em;
	}
</style>
