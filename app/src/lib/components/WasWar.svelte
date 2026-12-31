<script lang="ts" module>
	/**
	 * Wo es gerade aufgeklappt ist. Im Modul, damit es beim Zurückkommen von einem Gerät schon im
	 * ersten Bild offen ist. Klappte es erst danach auf, wäre die Seite beim Scrollen noch zu
	 * kurz, und man stünde woanders. Geschrieben wird nur im Browser.
	 */
	let offen_in = $state<string | null>(null);
</script>

<script lang="ts">
	/**
	 * „Was war?“ als letzte Zeile einer Liste. Lampen und Rollläden sind selbst der
	 * Knopf, ein Tipp auf ihren Namen schaltet. Deshalb stehen hier alle Geräte noch einmal,
	 * eingeklappt, und jede Zeile führt zu ihrer Seite (routes/geraet/[id]). Ist es nur eins, geht es gleich dorthin.
	 */
	import { beforeNavigate } from '$app/navigation';
	import Symbol from './Symbol.svelte';
	import Zeile from './Zeile.svelte';
	import type { Geraet } from '#lib/haus';
	import { ohne_basis } from '#lib/pfad';
	import { geraet_pfad } from '#lib/was_war';

	let { l, wo }: { l: Geraet[]; /** Der Raum, oder was die Liste sonst ausmacht. */ wo: string } = $props();
	const offen = $derived(offen_in === wo);
	const ruhig = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	/* Wer woanders hingeht als zu einem Gerät, ist hier fertig. */
	beforeNavigate(({ to }) => {
		if (to && !ohne_basis(to.url.pathname).startsWith('/geraet/')) offen_in = null;
	});
</script>

{#if l.length === 1}
	<Zeile symbol="uhr" titel="Was war?" href={geraet_pfad(l[0].id)} vorladen={false} />
{:else if l.length}
	<li style:--trenner-links="56px">
		<button type="button" class="zeile" class:offen aria-expanded={offen} onclick={() => (offen_in = offen ? null : wo)}>
			<span class="sy"><Symbol name="uhr" groesse="26px" /></span>
			<span class="haupt">Was war?</span>
			<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
		</button>
	</li>
	{#if offen}
		{#each l as g (g.id)}
			<Zeile symbol={g.symbol} titel={g.name} href={geraet_pfad(g.id)} vorladen={false} gleiten={{ duration: ruhig ? 0 : 200 }} />
		{/each}
	{/if}
{/if}

<style>
	button {
		min-height: 60px;
		padding: var(--raum-2) var(--raum-4) var(--raum-2) 14px;
		cursor: pointer;
	}

	.sy {
		flex: none;
		display: grid;
		place-items: center;
		width: 30px;
		color: var(--text-zweit);
	}

	.winkel {
		display: inline-flex;
		transition: transform 0.2s ease-out;
	}

	.offen .winkel {
		transform: rotate(90deg);
	}

	@media (prefers-reduced-motion: reduce) {
		.winkel {
			transition: none;
		}
	}
</style>
