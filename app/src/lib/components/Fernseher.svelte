<script lang="ts">
	/** Ein Fernseher in einer Liste: was läuft, an oder aus, und beim Apple TV der Weg zur Fernbedienung. Manche lassen sich in Home Assistant nur aus-, nicht einschalten. */
	import Symbol from './Symbol.svelte';
	import Zeile from './Zeile.svelte';
	import { griff } from '#lib/griff';
	import { spuerbar } from '#lib/haptik';
	import type { Geraet } from '#lib/haus';
	import type { Live } from '#lib/live.svelte';

	let { g, live, name = g.lang, bedienbar = true, neben_apple = false }: { g: Geraet; live: Live; name?: string; bedienbar?: boolean; /** In derselben Liste steht ein Apple TV. Dessen Winkel bleibt hier frei, sonst stünden die Knöpfe versetzt. */ neben_apple?: boolean } = $props();
	const neben = $derived(g.weg ? 'meldet sich nicht' : g.an ? (g.text ?? 'an') : 'aus');
	const schaltbar = $derived(bedienbar && !g.weg && !(g.an ? g.ohne_aus : g.ohne_an));

	function umschalten() {
		void live.tun({ id: g.id, was: g.an ? 'aus' : 'an' });
	}
</script>

<Zeile symbol={g.ohne_fernbedienung ? 'fernseher' : 'appletv'} ton={g.an ? 'akzent' : 'ruhig'} titel={name} {neben} href={bedienbar && !g.weg && !g.ohne_fernbedienung ? `/fernbedienung/${g.id}` : undefined}>
	{#snippet rechts()}
		{#if schaltbar}
			<button type="button" use:spuerbar use:griff={g.an ? 'aus' : 'an'} class="ein-aus" class:an={g.an} class:eingerueckt={neben_apple && g.ohne_fernbedienung} aria-pressed={g.an} aria-label={name} onclick={umschalten}>
				<Symbol name="aus" groesse="20px" />
			</button>
		{/if}
	{/snippet}
</Zeile>

<style>
	.ein-aus {
		position: relative;
		flex: none;
		display: grid;
		place-items: center;
		width: var(--treffflaeche);
		height: 34px;
		padding: 0;
		border: 0;
		border-radius: var(--radius-rund);
		background: var(--ruhend);
		color: var(--akzent);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	/* Treffbar 44 px hoch: Knapp daneben ginge sonst die Fernbedienung auf. */
	.ein-aus {
		--spuerbar-rand: -4px 0px;
	}

	.ein-aus::after {
		content: '';
		position: absolute;
		inset: -4px 0;
	}

	/* So breit wie der Winkel (components/Zeile.svelte), samt dem Abstand davor. */
	.eingerueckt {
		margin-right: calc(1em + var(--raum-3) - 4px);
	}

	.ein-aus.an {
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
	}

	.ein-aus::after {
		content: '';
		position: absolute;
		inset: -5px 0;
	}
</style>
