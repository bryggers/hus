<script lang="ts">
	/**
	 * Ein Gerät: wie es dasteht und was zuletzt mit ihm war, mit der Ursache. Hierher führt sein
	 * Name, wo er in einer Liste steht, und „Was war?“ unten in jedem Raum. Welche Person es
	 * war, steht nirgends (lib/server/ha/ursachen.ts). Dazwischen, was es sonst noch kann, was Hus dazu wissen will, und was
	 * daran zu pflegen ist, wenn es im Haus Pleje gibt.
	 */
	import { untrack } from 'svelte';
	import Bearbeiten from '#lib/components/Bearbeiten.svelte';
	import Handgriffe from '#lib/components/Handgriffe.svelte';
	import Leitungsband from '#lib/components/Leitungsband.svelte';
	import Pflege from '#lib/components/Pflege.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Teile from '#lib/components/Teile.svelte';
	import Zeile from '#lib/components/Zeile.svelte';
	import Zugang from '#lib/components/Zugang.svelte';
	import { geraet_sichern } from '#lib/geraet_sichern';
	import { griff, RUHE_MS } from '#lib/griff';
	import type { Geraet } from '#lib/haus';
	import { live_holen } from '#lib/live.svelte';
	import { neu_laden } from '#lib/netz';
	import { darf_oeffnen } from '#lib/rollen';
	import { verlauf } from '#lib/verlauf.svelte';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { farbe, fuss_text, neben_text, stand_satz, zeiten, type Liste } from '#lib/was_war';

	let { data } = $props();
	const live = live_holen();
	const h = $derived(live.haus);
	const g = $derived(h.geraete[data.id]);
	const tuer = $derived(h.geraete[g?.tuer ?? '']);

	/* Home Assistant schreibt erst nach ein paar Sekunden auf, was war. Tut sich etwas, liest die Seite danach einmal nach. Von selbst fragt sie sonst nicht. */
	const NACHLESEN_MS = 7000;
	const bewegt = $derived.by(() => {
		const e = live.bestaetigt.geraete;
		return JSON.stringify([e[data.id], e[e[data.id]?.tuer ?? '']].map((x) => x && [x.an, x.stand, x.zu, x.faehrt, x.stoerung, x.weg]));
	});
	let gesehen: string | null = null;
	$effect(() => {
		const jetzt = `${data.id} ${bewegt}`;
		const seit = untrack(() => live.bestaetigt.geraete[data.id]?.seit ?? 0);
		const eben = gesehen === null || !gesehen.startsWith(`${data.id} `) ? Date.now() - seit * 1000 < NACHLESEN_MS : gesehen !== jetzt;
		gesehen = jetzt;
		if (!eben) return;
		const t = setTimeout(() => void neu_laden('app:was_war'), NACHLESEN_MS);
		return () => clearTimeout(t);
	});

	/** „Tür öffnen“ steht nur hier: Wer bloß aufschließen will, soll es nicht mit einem Tipp daneben tun. */
	const falle = $derived(!!g?.falle && !g.weg && !g.code_fehlt && darf_oeffnen(data.benutzer?.rolle ?? 'kind', h.nur_zeigen));

	let antwortet = $state(false);
	async function antworten(innen: boolean) {
		if (antwortet) return;
		antwortet = true;
		await geraet_sichern(data.id, { innen: innen ? 'an' : 'aus' });
		antwortet = false;
	}

	/** Zurück dorthin, wo man herkam, sonst dorthin, wo das Gerät steht. */
	const zurueck = $derived.by(() => {
		const davor = verlauf.davor?.split('?')[0];
		const raum = h.raeume.find((r) => r.id === data.raum);
		const im_raum = raum && { href: `/raeume/${raum.id}`, text: raum.name };
		const [jetzt, tueren] = [{ href: '/jetzt', text: 'Jetzt' }, { href: '/tueren', text: 'Türen' }];
		return [jetzt, tueren, im_raum].find((x) => x && x.href === davor) ?? (['tor', 'schloss', 'oeffnung'].includes(data.art) ? tueren : (im_raum ?? jetzt));
	});
</script>

<svelte:head><title>{g?.lang ?? data.name} – Hus</title></svelte:head>

{#snippet liste(titel: string, x: Geraet, l: Liste)}
	{@const wann = zeiten(l.vorgaenge, live.jetzt)}
	{#if l.vorgaenge.length}
		<section class="gruppe">
			<h2 class="kopf">{titel}</h2>
			<ul class="liste">
				{#each l.vorgaenge as v, i (`${v.am} ${v.titel}`)}
					<Zeile symbol={v.symbol} ton={i ? 'ruhig' : farbe(h, x, v)} titel={v.titel} neben={neben_text(v, wann[i])} />
				{/each}
			</ul>
			<p class="fuss">{fuss_text(x, l)}</p>
		</section>
	{/if}
{/snippet}

<Seite titel={g?.lang ?? data.name} {zurueck}>
	{#snippet rechts()}<Bearbeiten href="/einstellungen/raeume/{encodeURIComponent(data.raum ?? 'ohne')}?geraet={encodeURIComponent(data.id)}" was={g?.lang ?? data.name} />{/snippet}
	<Leitungsband {live} />
	{#if g}
		{#snippet satz()}<Teile teile={stand_satz(h, g, live.jetzt, data.war?.vorgaenge[0])} />{/snippet}
		<p class="stand" {...EIN_SATZ}>{#if ['tor', 'schloss', 'oeffnung'].includes(g.art)}<Zugang satz>{@render satz()}</Zugang>{:else}{@render satz()}{/if}</p>
	{/if}

	{#if g?.code_fehlt}<p class="band">Dieses Schloss verlangt einen Code, und in Home Assistant steht keiner. Trag ihn dort in den Einstellungen der Entität als „Standardcode“ ein, dann geht es auch hier.</p>{/if}
	{#if g && falle}
		<section class="gruppe">
			<ul class="liste">
				<Zeile symbol="tuer-offen" titel="Tür öffnen" neben="Zieht auch die Falle: Danach geht sie ohne Schlüssel auf.">
					{#snippet rechts()}<Handgriffe {g} l={[{ text: 'Öffnen', was: 'oeffnen' }]} {live} />{/snippet}
				</Zeile>
			</ul>
			<p class="fuss">Geht nur mit {data.passkey_wort}.</p>
		</section>
	{/if}
	{#if g && data.wohl_innen}
		<section class="gruppe">
			<ul class="liste">
				<Zeile symbol="tuer-zu" titel="Ist das eine Innentür?" neben="Dann zählt sie nicht mit, wenn Hus sagt, ob alles zu ist." />
				<li><button type="button" class="zeile knopf" use:griff={{ was: 'ja', ruhe: RUHE_MS }} aria-disabled={antwortet} onclick={() => void antworten(true)}>Ja</button></li>
				<li><button type="button" class="zeile knopf" use:griff={{ was: 'nein', ruhe: RUHE_MS }} aria-disabled={antwortet} onclick={() => void antworten(false)}>Nein, sie führt nach draußen</button></li>
			</ul>
		</section>
	{/if}

	<Pflege id={data.id} pflege={data.pflege} />

	{#if !data.war}
		<p class="band">Was war, lässt sich gerade nicht lesen.</p>
	{:else if !data.war.vorgaenge.length && !data.war.tuer?.vorgaenge.length}
		<p class="band">In den Tagen, die sich Home Assistant merkt, war hier nichts.</p>
	{:else if g}
		{@render liste('Was war', g, data.war)}
		{#if tuer && data.war.tuer}{@render liste('An der Tür', tuer, data.war.tuer)}{/if}
	{/if}
</Seite>
