<script lang="ts">
	/**
	 * Szenen als Kacheln. Home Assistant sagt nicht, ob eine Szene „an“ ist;
	 * deshalb zeigt die Kachel nach dem Tipp kurz einen Haken, und Hus sagt es an. Mehr als vier
	 * klappen mit „Alle“ auf. Abläufe stehen mit darin und führen auf ihre Seite.
	 */
	import { goto } from '$app/navigation';
	import Symbol from './Symbol.svelte';
	import { ansagen } from '#lib/ansage';
	import { griff } from '#lib/griff';
	import { spuerbar } from '#lib/haptik';
	import type { AblaufKurz, Geraet } from '#lib/haus';
	import type { Live } from '#lib/live.svelte';
	import { pfad } from '#lib/pfad';

	let { l, ablaeufe = [], live, titel = 'Szenen', kurz = 4 }: { l: Geraet[]; ablaeufe?: AblaufKurz[]; live: Live; titel?: string; kurz?: number } = $props();

	let alle = $state(false);
	let gerade = $state<string | null>(null);
	let uhr: ReturnType<typeof setTimeout> | undefined;

	type Kachel = { id: string; name: string; symbol: string; tun: () => Promise<boolean> };
	const kacheln = $derived<Kachel[]>([
		...l.map((g) => ({ id: g.id, name: g.name, symbol: g.symbol, tun: () => live.tun({ id: g.id, was: 'an' }) })),
		...ablaeufe.map((a) => ({
			id: `ablauf:${a.id}`,
			name: a.name,
			symbol: a.symbol,
			// Nicht gleich starten: Außerhalb seiner Zeit wäre es meist ein Fehltipp. Die Seite hat den Knopf dafür.
			tun: async () => {
				await goto(pfad(`/ablauf/${a.id}`));
				return false;
			}
		}))
	]);
	/* Zugeklappt steht ein Ablauf immer mit da, sonst suchte man „Ins Bett gehen“. */
	const sichtbar = $derived(alle || kacheln.length <= kurz ? kacheln : [...kacheln.slice(0, kurz - ablaeufe.length), ...kacheln.slice(kacheln.length - ablaeufe.length)]);

	async function tippen(k: Kachel) {
		if (!(await k.tun())) return;
		gerade = k.id;
		ansagen(`${k.name} geschaltet.`);
		clearTimeout(uhr);
		uhr = setTimeout(() => (gerade = null), 1600);
	}
</script>

{#if kacheln.length}
	<section class="gruppe">
		<div class="kopf">
			<h2>{titel}</h2>
			{#if kacheln.length > kurz}<button type="button" class="mehr" aria-expanded={alle} aria-label="{alle ? 'Weniger' : 'Alle'} {titel}" onclick={() => (alle = !alle)}>{alle ? 'Weniger' : 'Alle'}</button>{/if}
		</div>
		<ul class="kacheln">
			{#each sichtbar as k (k.id)}
				<li>
					<button type="button" use:spuerbar use:griff={k.id} class="szene" class:wartet={live.wartet(k.id)} onclick={() => void tippen(k)}>
						<Symbol name={gerade === k.id ? 'haken' : k.symbol} groesse="22px" />
						<span>{k.name}</span>
					</button>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<style>
	.szene {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-height: var(--zeile);
		padding: var(--raum-2) var(--raum-4);
		border: 0;
		border-radius: var(--radius);
		background: var(--flaeche);
		font-size: var(--unterzeile);
		font-weight: 500;
		line-height: 1.2;
		text-align: left;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
		transition: background-color 0.15s ease;
	}

	.szene > :global(svg) {
		flex: none;
		color: var(--akzent);
	}

	.szene > span {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.szene:active,
	.szene.wartet {
		background: var(--flaeche-gedrueckt);
	}

	@media (hover: hover) and (pointer: fine) {
		.szene:hover:not(:active) {
			background: color-mix(in srgb, var(--text) 4%, var(--flaeche));
		}
	}
</style>
