<script lang="ts">
	/**
	 * Heizung oder Klimaanlage eines Raums: links, wie warm es ist und was sie tut, rechts das Ziel mit − und +. Hält sie den Raum
	 * zwischen zwei Grenzen, hat jede ihre eigene Zeile. Geschickt wird, wenn der Finger kurz ruht.
	 *
	 * Ist sie aus, steht „Einschalten“ statt − und + da: Ein neues Ziel schaltet sie nicht ein, und wer es nur stellt, friert. Eine
	 * Klimaanlage schaltet man auch aus, dann steht ihr Ziel darunter. Bei Heizkörpern steht das über allen im Raum (routes/raeume/[id]).
	 */
	import { onDestroy } from 'svelte';
	import Symbol from './Symbol.svelte';
	import Zeile from './Zeile.svelte';
	import { beiseite } from '#lib/fokus';
	import { griff, RUHE_MS } from '#lib/griff';
	import { spuerbar } from '#lib/haptik';
	import { grad, ziel } from '#lib/hausbild';
	import type { Geraet } from '#lib/haus';
	import type { Live } from '#lib/live.svelte';
	import { nachlauf } from '#lib/nachlauf';
	import type { Auftrag } from '#lib/vorab';

	let { g, live, fest = false }: { g: Geraet; live: Live; /** Nur ansehen. */ fest?: boolean } = $props();

	type Spanne = NonNullable<Geraet['spanne']>;
	let wunsch = $state<{ soll?: number; spanne?: Spanne }>({});
	const { spaeter, jetzt } = nachlauf(700);
	onDestroy(jetzt);
	const soll = $derived(wunsch.soll ?? g.soll ?? null);
	const spanne = $derived(wunsch.spanne ?? g.spanne ?? null);
	const [min, max] = $derived([g.min ?? 5, g.max ?? 30]);
	/** Was der Knopf neben dem Namen täte. */
	const knopf = $derived(fest || g.weg ? null : !g.an ? (g.ohne_an ? null : 'an') : !g.ohne_aus && (g.kann_kuehlen || soll === null) ? 'aus' : null);

	type Richtung = 1 | -1;
	function weiter(t: number, richtung: Richtung, von: number, bis: number) {
		const s = g.schritt ?? 0.5;
		return Math.min(bis, Math.max(von, Math.round((t + richtung * s) / s) * s));
	}
	function schieben(richtung: Richtung) {
		if (soll === null) return;
		const wert = weiter(soll, richtung, min, max);
		if (wert === soll) return;
		wunsch = { soll: wert };
		schicken({ id: g.id, was: 'soll', wert }, (da) => da?.soll === wert);
	}
	/** Beide gehen zusammen hinaus: Sonst nähme die zweite die erste zurück, solange Home Assistant sie noch nicht bestätigt hat. */
	function grenze_schieben(welche: 0 | 1, richtung: Richtung) {
		if (!spanne) return;
		const [von, bis] = welche ? [spanne[0], weiter(spanne[1], richtung, spanne[0], max)] : [weiter(spanne[0], richtung, min, spanne[1]), spanne[1]];
		if (von === spanne[0] && bis === spanne[1]) return;
		wunsch = { spanne: [von, bis] };
		schicken({ id: g.id, was: 'spanne', werte: { von, bis } }, (da) => da?.spanne?.[0] === von && da.spanne[1] === bis);
	}
	function schicken(a: Auftrag, gilt_schon: (da: Geraet | undefined) => boolean) {
		const tipp = live.tipp();
		spaeter(() => {
			if (!gilt_schon(live.haus.geraete[a.id])) void live.tun(a, tipp);
			wunsch = {};
		});
	}
	const neben = $derived(g.weg ? 'meldet sich nicht' : [typeof g.ist === 'number' ? grad(g.ist, g.fahrenheit ? 0 : 1) : '', g.text ?? (g.an ? '' : 'aus')].filter(Boolean).join(', '));
</script>

<svelte:document onvisibilitychange={() => document.visibilityState === 'hidden' && jetzt()} />

{#snippet stellen(name: string, t: number, von: number, bis: number, tippen: (richtung: Richtung) => void)}
	<div class="ziel" role="group" aria-label={name}>
		{#if !fest}<button type="button" use:spuerbar aria-label="Kälter" aria-disabled={t <= von} onclick={() => tippen(-1)}><Symbol name="minus" groesse="18px" /></button>{/if}
		<output aria-live="polite">{ziel(t)}</output>
		{#if !fest}<button type="button" use:spuerbar aria-label="Wärmer" aria-disabled={t >= bis} onclick={() => tippen(1)}><Symbol name="plus" groesse="18px" /></button>{/if}
	</div>
{/snippet}

<Zeile symbol={g.symbol} titel={g.name} {neben}>
	{#snippet rechts()}
		{#if knopf}
			<button type="button" use:spuerbar use:griff={{ was: knopf, ruhe: RUHE_MS }} use:beiseite={knopf} class="kapselknopf" aria-label="{knopf === 'an' ? 'Einschalten' : 'Ausschalten'}: {g.name}" onclick={() => void live.tun({ id: g.id, was: knopf })}>{knopf === 'an' ? 'Einschalten' : 'Ausschalten'}</button>
		{:else if !g.weg && soll !== null}{@render stellen(`Ziel für ${g.name}`, soll, min, max, schieben)}{/if}
	{/snippet}
</Zeile>
{#if knopf === 'aus' && soll !== null}
	<li class="grenze">
		<div class="zeile"><span class="haupt">Ziel</span>{@render stellen(`Ziel für ${g.name}`, soll, min, max, schieben)}</div>
	</li>
{:else if !g.weg && knopf !== 'an' && soll === null && spanne}
	{#each [{ text: 'Nicht kälter als', t: spanne[0], von: min, bis: spanne[1] }, { text: 'Nicht wärmer als', t: spanne[1], von: spanne[0], bis: max }] as x, i (x.text)}
		<li class="grenze">
			<div class="zeile"><span class="haupt">{x.text}</span>{@render stellen(`${x.text}, ${g.name}`, x.t, x.von, x.bis, (richtung) => grenze_schieben(i ? 1 : 0, richtung))}</div>
		</li>
	{/each}
{/if}

<style>
	/* Eingerückt wie der Text der Zeile darüber: Sie gehören zu ihr. */
	.grenze {
		--trenner-links: var(--text-nach-zeichen);
	}

	.grenze .zeile {
		padding-left: var(--text-nach-zeichen);
	}

	.ziel {
		display: flex;
		align-items: center;
		flex: none;
	}

	output {
		min-width: 3.1em;
		text-align: center;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.ziel button {
		display: grid;
		place-items: center;
		width: var(--treffflaeche);
		height: var(--treffflaeche);
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: radial-gradient(circle, var(--ruhend) 17px, transparent 17.5px);
		color: var(--akzent);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.ziel button:active {
		opacity: 0.6;
	}

	/* `aria-disabled`: Mit `disabled` verlöre der Knopf beim letzten Schritt den Fokus. */
	.ziel button[aria-disabled='true'] {
		color: var(--ruhend-inhalt);
		cursor: default;
	}
</style>
