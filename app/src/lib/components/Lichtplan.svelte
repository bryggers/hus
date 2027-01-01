<script lang="ts">
	import { lichtgruppen, lichtziel, type Wandprofil } from '#lib/anzeige';
	import { griff, RUHE_MS } from '#lib/griff';
	import type { Blatt as Plan } from '#lib/grundriss';
	import type { Haus } from '#lib/haus';
	import { live_holen } from '#lib/live.svelte';
	import { zaehlt } from '#lib/wand';
	import Blatt from './Blatt.svelte';
	import Symbol from './Symbol.svelte';

	let { haus, profil, jetzt, blatt }: { haus: Haus; profil: Wandprofil; jetzt: Date; blatt?: Plan } = $props();
	const live = live_holen();
	const gruppen = $derived(lichtgruppen(haus, profil));
	const rolllaeden = $derived(Object.values(haus.geraete).filter((g) => g.art === 'rollladen' && profil.bedienen.includes(g.id)));
	const brennen = $derived(gruppen.filter((g) => g.an).length);
	function lichttaste(id: string) {
		const g = gruppen.find((g) => g.raum.id === id);
		if (!g?.bedienbar || g.unklar) return;
		return {
			text: `Licht in ${g.raum.name} ${g.an ? 'ausschalten' : 'einschalten'}`,
			tippen: () => void live.tun(lichtziel(id, g.lampen, g.an))
		};
	}
</script>

{#snippet licht(g: (typeof gruppen)[number])}
	{@const taste = lichttaste(g.raum.id)}
	{@const dimmbar = g.lampen.filter((l) => l.dimmbar)}
	<div class="raum">
		<svelte:element this={taste ? 'button' : 'div'} class="licht" class:an={g.an} use:griff={{ was: taste?.text ?? '', ruhe: RUHE_MS }} role={taste ? 'button' : undefined} onclick={taste?.tippen} aria-label={taste?.text}>
			<Symbol name="licht" gefuellt={g.an} groesse="1em" />
			<span>{g.raum.name}</span>
			<span class="zustand">{g.unklar ? 'Unklar' : g.an ? 'An' : 'Aus'}</span>
		</svelte:element>
		{#if taste && profil.ansicht === 'wohnen' && dimmbar.length}
			<div class="tasten">
				{#each [30, 100] as wert}
					<button use:griff={String(wert)} aria-label="{g.raum.name} auf {wert} Prozent" onclick={() => void live.tun({ ...lichtziel(g.raum.id, dimmbar, false), was: 'hell', wert })}>{wert === 30 ? 'Gedimmt' : 'Hell'}</button>
				{/each}
			</div>
		{/if}
	</div>
{/snippet}

<div class="kopf">
	<b>{haus.etagen[0]?.name ?? 'Licht'}</b>
	{#if brennen}<span>Licht in {brennen === 1 ? 'einem Raum' : brennen + ' Räumen'}</span>{/if}
</div>
<div class="aufteilung" class:mit_plan={blatt}>
	{#if blatt}
		<div class="platz">
			<div style:width="min(100cqw, {100 * blatt.rahmen[2] / blatt.rahmen[3]}cqh)">
				<Blatt {blatt} {haus} ohne_ziel an_der_wand {lichttaste} zaehlt={(g) => zaehlt(g, jetzt)} />
			</div>
		</div>
	{/if}
	<div class="auswahl">
		{#each gruppen.filter((g) => g.bedienbar) as g (g.raum.id)}{@render licht(g)}{/each}
		{#each rolllaeden as g (g.id)}
			<div class="raum">
				<div class="licht">
					<Symbol name="rollladen-halb" groesse="1em" />
					<span>{g.lang}</span>
					<span class="zustand">{g.weg ? 'Unklar' : g.faehrt ? 'fährt ' + g.faehrt : g.pos != null ? g.pos + ' %' : ''}</span>
				</div>
				<div class="tasten">
					<button use:griff={'auf'} disabled={g.weg} aria-label="{g.lang} öffnen" onclick={() => void live.tun({ id: g.id, was: 'pos', wert: 100 })}>Auf</button>
					{#if !g.ohne_stopp}<button use:griff={'stopp'} aria-label="{g.lang} stoppen" onclick={() => void live.tun({ id: g.id, was: 'stopp' })}>Stopp</button>{/if}
					<button use:griff={'zu'} disabled={g.weg} aria-label="{g.lang} schließen" onclick={() => void live.tun({ id: g.id, was: 'pos', wert: 0 })}>Zu</button>
				</div>
			</div>
		{/each}
		{#each gruppen.filter((g) => !g.bedienbar) as g (g.raum.id)}{@render licht(g)}{/each}
		{#if !gruppen.length && !rolllaeden.length}<p>Auf dieser Etage gibt es gerade keine Lampen oder freigegebenen Rollläden.</p>{/if}
	</div>
</div>

<style>
	.kopf, .licht, .tasten {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: .5em;
	}

	.kopf b { font-size: 1.4em; }
	.kopf span, .an :is(.zustand, :global(svg)) { color: var(--gelb); }
	.aufteilung { flex: 1; display: grid; min-height: 0; gap: 3vmin; }
	.mit_plan { grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr); grid-template-rows: 100%; }
	.platz { container-type: size; display: grid; place-items: center; }
	.auswahl { display: flex; flex-direction: column; min-height: 0; overflow-y: auto; }
	.raum { display: grid; flex: 1 0 auto; align-content: center; border-top: 1px solid #45464c; }
	.raum:first-child { border-top: 0; }
	.licht { width: 100%; text-align: left; min-height: 48px; padding: .3em 0; color: var(--text-zweit); }
	button.licht { color: var(--text); }
	.zustand { margin-left: auto; white-space: nowrap; color: var(--text-zweit); }
	.tasten { font-size: max(.78em, 17px); margin-bottom: .3em; }
	button { background: transparent; color: #a9c8f2; font: inherit; border: 0; touch-action: manipulation; }
	.tasten button { flex: 1; min-height: 48px; }
	button:disabled { color: var(--text-zweit); }
	@media (orientation: portrait) {
		.mit_plan { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1.2fr) minmax(0, 1fr); }
	}
</style>
