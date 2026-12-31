<script lang="ts">
	/**
	 * Jetzt: ein Satz über das Haus, der Grundriss, dann was offen oder am
	 * Laufen ist, jeweils mit dem Handgriff dazu. Ist keiner da, steht statt
	 * der Szenen, wer wo ist und ob die Kameras laufen, und auch, wo noch
	 * Licht brennt.
	 */
	import { onMount } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { slide } from 'svelte/transition';
	import { goto } from '$app/navigation';
	import { navigating } from '$app/state';
	import EinstellungenKnopf from '#lib/components/EinstellungenKnopf.svelte';
	import ErsteSchritte from '#lib/components/ErsteSchritte.svelte';
	import HomePod from '#lib/components/HomePod.svelte';
	import Fernseher from '#lib/components/Fernseher.svelte';
	import Fernsehkacheln from '#lib/components/Fernsehkacheln.svelte';
	import Hausbild from '#lib/components/Hausbild.svelte';
	import Leitungsband from '#lib/components/Leitungsband.svelte';
	import Plakette from '#lib/components/Plakette.svelte';
	import Schalter from '#lib/components/Schalter.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import Szenen from '#lib/components/Szenen.svelte';
	import Teile from '#lib/components/Teile.svelte';
	import Zeile from '#lib/components/Zeile.svelte';
	import Zugang from '#lib/components/Zugang.svelte';
	import { ist_dran } from '#lib/ablauf';
	import { beiseite } from '#lib/fokus';
	import { griff, RUHE_MS } from '#lib/griff';
	import { spuerbar } from '#lib/haptik';
	import { von_art, type AblaufKurz, type Geraet } from '#lib/haus';
	import { abgeschlossene, alle_weg, fernseher_oben, meldungen, seit_text, standsatz, tag_in_worten, wer_ist_da, type Meldung } from '#lib/jetzt';
	import { live_holen } from '#lib/live.svelte';
	import { anschlagende } from '#lib/melder';
	import { NIEMAND_MELDET } from '#lib/riegel';
	import { darf_oeffnen, darf_schalten, darf_was_war } from '#lib/rollen';
	import { faellt_auf, im_raum_text as sauger_text, sauger_pfad } from '#lib/sauger';
	import { fragt_nach } from '#lib/vorab';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { geraet_pfad } from '#lib/was_war';
	import { stunde_jetzt, tag_plus, tag_schluessel, uhrzeit } from '#lib/zeit';
	import { pfad } from '#lib/pfad';

	let { data } = $props();
	const live = live_holen();

	const h = $derived(live.haus);
	const ruhig = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const gleiten = { duration: ruhig ? 0 : 280, easing: cubicOut };
	const rolle = $derived(data.benutzer?.rolle ?? 'kind');
	const stunde = $derived(stunde_jetzt(live.jetzt));
	const weg = $derived(alle_weg(h));
	const liste = $derived(meldungen(h, live.jetzt, stunde));
	/** Auf Wunsch steht jemand nur da, wenn er unterwegs ist. */
	const personen = $derived(von_art(h, 'person').filter((p) => !p.nur_weg || !p.da || p.weg));
	/** Gäste-Modus, Abwesenheit und Kameras hängen daran, wer da ist; der Rest ohne Raum steht für sich. */
	const schalter = $derived(von_art(h, 'schalter').filter((g) => g.zweck));
	const sonstige = $derived(von_art(h, 'schalter').filter((g) => !g.zweck && !g.raum));
	/** Hat er keinen Raum, wäre er sonst nirgends. Saugt er gerade, steht er schon oben. */
	const sauger = $derived(von_art(h, 'sauger').filter((g) => !g.raum && !faellt_auf(g)));
	const musik = $derived(von_art(h, 'homepod').filter((g) => !g.raum || (live.sicher && h.leitung === 'ja' && !g.weg && (g.an || g.musik?.pause || g.musik?.laedt))));
	const tv = $derived(von_art(h, 'tv'));
	/** Nur am iPhone. Am iPad und am Mac bleibt es bei der Liste. */
	const tv_oben = $derived(fernseher_oben(h, { rolle, ich: data.selbst ?? null }, live.jetzt));
	const abgeschlossen = $derived(abgeschlossene(h));
	/** Mit eigenem Rang oder ohne Raum; die übrigen stehen in ihrem Raum. */
	const szenen = $derived(von_art(h, 'szene').filter((g) => !g.raum || g.rang < 100));
	const ablaeufe = $derived(rolle === 'alles' ? h.ablaeufe : []);
	const dran = $derived(ablaeufe.filter((a) => a.seit || ist_dran(a, stunde)));
	const kalender = $derived(von_art(h, 'kalender').filter((g) => g.tag));
	const heute = $derived(tag_schluessel(live.jetzt));
	const sonne = $derived({ heute: h.vorhersage?.[heute] ?? null, morgen: h.vorhersage?.[tag_plus(heute, 1)] ?? null });

	/** Nur in einem neuen Haushalt. Ist Hus noch gar nicht verbunden, gibt es nichts anderes zu sehen. */
	const schritte = $derived(data.schritte ?? []);
	const leer = $derived(schritte[0]?.art === 'verbinden' && !h.raeume.length);
	/** Dann ist jetzt nicht die Zeit für den Grundriss. */
	const alarm = $derived(anschlagende(h).length > 0);
	/** Etwas klemmt oder hat sich abgeschaltet: Das geht vor dem, was noch einzurichten ist. */
	const eilig = $derived(liste.some((m) => m.art === 'warnung'));
	const vorname = $derived((data.benutzer?.anzeigename ?? '').split(' ')[0]);

	const seit = (g: Geraet) => seit_text(g, live.jetzt);
	const kwh = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: n < 10 ? 1 : 0 });

	const ruht = (m: Meldung) => m.tun!.was !== 'stopp' && (!!m.tun!.laeuft || live.unterwegs.has(m.tun!.id));
	function tun(m: Meldung) {
		if (!ruht(m)) void live.tun({ id: m.tun!.id, was: m.tun!.was });
	}
	let noch_hier = true;
	onMount(() => () => (noch_hier = false));
	const startet = (a: AblaufKurz) => live.unterwegs.has(`ablauf:${a.id}`);
	async function starten(a: AblaufKurz) {
		if (startet(a)) return;
		// Wer inzwischen weitergeblättert hat, wird nicht zurückgeholt.
		if ((await live.ablauf(a.id)) && noch_hier && !navigating.to) await goto(pfad(`/ablauf/${a.id}`));
	}
	/** Hus prüft auf dem Server nach, hier steht nur das Ergebnis. */
	const lauf_text = (a: AblaufKurz) =>
		a.stand === 'haengt'
			? `${a.haengt.length === 1 ? 'Eins hat' : `${a.haengt.length}\u00a0Dinge haben`} nicht geklappt: ${a.haengt.map((i) => a.punkte[i].text).join(', ')}`
			: a.stand === 'fertig' && a.punkte.length
				? 'Alles erledigt'
				: `gestartet ${uhrzeit(new Date(a.seit! * 1000))}${a.punkte.length ? ', Hus sieht nach' : ''}`;
	/** Wohin eine Zeile führt: wie bisher, sonst zu dem, was mit dem Gerät war. Das sehen nur Erwachsene. */
	const wohin = (m: Meldung) => m.href ?? (m.geraet && darf_was_war(rolle) ? geraet_pfad(m.geraet) : undefined);
	/** Kinder sehen alles, schalten aber nur, was sie dürfen. */
	const erlaubt = (m: Meldung) => m.tun && (m.tun.id === 'haus' || (darf_schalten(rolle, h.geraete[m.tun.id]?.art ?? 'schloss', h.nur_zeigen) && (!fragt_nach(h.geraete[m.tun.id], m.tun.was) || darf_oeffnen(rolle, h.nur_zeigen))));
</script>

<svelte:head><title>Jetzt – Hus</title></svelte:head>

{#snippet erste_schritte()}{#if schritte.length && !leer && !alarm}<ErsteSchritte l={schritte} {gleiten} />{/if}{/snippet}

{#snippet demnaechst()}
	{#if kalender.length || sonne.heute !== null || sonne.morgen !== null}
		<section class="gruppe">
			<h2 class="kopf">Demnächst</h2>
			<ul class="liste">
				{#each kalender as k (k.id)}
					<Zeile symbol={k.symbol} titel={k.text ?? k.name} neben={tag_in_worten(k.tag!, heute)} />
				{/each}
				<!-- Kennt die Vorhersage morgen noch nicht, zählt heute. -->
				{#if sonne.morgen !== null}
					<Zeile symbol="sonne" titel="Morgen {kwh(sonne.morgen)}&nbsp;kWh Sonne" neben={sonne.heute !== null ? `heute ${kwh(sonne.heute)} erwartet` : undefined} />
				{:else if sonne.heute !== null}
					<Zeile symbol="sonne" titel="Heute {kwh(sonne.heute)}&nbsp;kWh Sonne" neben="laut Vorhersage" />
				{/if}
			</ul>
		</section>
	{/if}
{/snippet}

{#snippet schaltzeile(g: Geraet)}
	<li style:--trenner-links="56px">
		<Schalter
			text={g.name}
			symbol={g.zweck === 'kameras' ? (g.an ? 'kamera' : 'kamera-aus') : g.symbol}
			neben={g.weg ? 'meldet sich nicht' : g.zweck === 'kameras' ? `${g.an ? 'an' : 'aus'} ${seit(g)}` : undefined}
			checked={g.an}
			disabled={g.weg || !darf_schalten(rolle, 'schalter', h.nur_zeigen)}
			onchange={(an) => live.tun({ id: g.id, was: an ? 'an' : 'aus' })}
		/>
	</li>
{/snippet}

{#snippet fernseher(l: Geraet[])}
	{#if l.length}
		<section class="gruppe">
			<h2 class="kopf">Fernseher</h2>
			<ul class="liste">
				{#each l as g (g.id)}<Fernseher {g} {live} bedienbar={darf_schalten(rolle, 'tv', h.nur_zeigen)} neben_apple={l.some((x) => !x.ohne_fernbedienung)} />{/each}
			</ul>
		</section>
	{/if}
{/snippet}

<Seite titel="Jetzt" breit>
	{#snippet rechts()}<EinstellungenKnopf />{/snippet}

	{#if leer}
		<div class="willkommen">
			<h2>Willkommen{vorname ? `, ${vorname}` : ''}</h2>
			<p>Hus zeigt euer Haus von oben: wo Licht brennt, was offen steht, was gerade läuft. Schalten kann es auch. Was da ist, weiß Home Assistant.</p>
		</div>
		<ErsteSchritte l={schritte} />
	{/if}
	<Leitungsband {live} neu={leer} />
	{#if h.raeume.length}
		{@const satz = standsatz(h, live.jetzt)}
		<!-- Wer da ist und was ein Melder meldet, sagt nichts über Türen und muss nicht erst geprüft werden. -->
		{@const vorn = alarm || wer_ist_da(h) ? 1 : 0}
		<p class="stand" {...EIN_SATZ}><Teile teile={satz.slice(0, vorn)} />{#if satz.length > vorn}<Zugang satz><Teile teile={satz.slice(vorn)} /></Zugang>{/if}</p>
	{/if}
	{#if personen.length}
		<ul class="wer" aria-label={weg ? 'Wer ist wo' : 'Wer ist da'}>
			{#each personen as p (p.id)}
				<li>
					<Plakette anzeigename={p.name} bildUrl={data.gesichter[p.id] ?? null} groesse={28} />
					<!-- Seit wann, zählt nur bei dem, der unterwegs ist. -->
					<span {...EIN_SATZ}><b>{p.name}</b> {p.weg ? 'unbekannt' : p.da ? p.text : `${p.text} ${seit(p)}`.trim()}</span>
				</li>
			{/each}
		</ul>
	{/if}

	<div class="platz">
		<div class="zwei-spalten">
			<!-- Vor dem Grundriss, wie es dasteht: Sonst käme VoiceOver erst nach allen Räumen hierher. -->
			{#if tv_oben.length}<div class="oben am-iphone"><Fernsehkacheln l={tv_oben} /></div>{/if}
			<div class="bild">
				<Hausbild haus={h} />
			</div>

			<div class="listen">
				{#if !eilig}{@render erste_schritte()}{/if}
				{#each dran as a (a.id)}
					{#if a.seit}
						<a class="ablauf" href={pfad(`/ablauf/${a.id}`)}>
							<Symbol name={a.stand === 'haengt' ? 'warnung' : a.stand === 'fertig' ? 'erledigt' : a.symbol} gefuellt groesse="28px" />
							<span><b>{a.titel}</b><span>{lauf_text(a)}</span></span>
						</a>
					{:else}
						<button type="button" use:spuerbar use:griff={a.id} class="ablauf" aria-disabled={startet(a)} onclick={() => void starten(a)}>
							<Symbol name={a.symbol} gefuellt groesse="28px" />
							<span><b>{a.name}</b>{#if a.neben}<span>{a.neben}</span>{/if}</span>
						</button>
					{/if}
				{/each}

				{#if liste.length}
					<section class="gruppe" aria-label="Gerade" transition:slide={gleiten}>
						<ul class="liste">
							{#each liste as m (m.id)}
								{@const zugang = m.art === 'offen'}
								<Zeile symbol={m.symbol} gefuellt={m.art === 'licht'} ton={zugang && !live.geprueft ? 'ungewiss' : m.art} titel={m.titel} href={wohin(m)} winkel={!erlaubt(m)} vorladen={!!m.href} {gleiten}>
									{#snippet neben()}{#if zugang}<Zugang>{m.neben}</Zugang>{:else}{m.neben}{/if}{/snippet}
									{#snippet rechts()}
										{#if erlaubt(m)}<button type="button" use:spuerbar use:griff={{ was: m.tun!.was, ruhe: m.tun!.was === 'stopp' ? 0 : RUHE_MS }} use:beiseite={m.tun!.was} class="pille" class:wartet={m.tun!.was === 'stopp' && live.haelt.has(m.tun!.id)} aria-disabled={ruht(m)} aria-label={h.geraete[m.geraet ?? m.tun!.id] ? `${m.tun!.text}: ${h.geraete[m.geraet ?? m.tun!.id].lang}` : undefined} onclick={() => tun(m)}>{m.tun!.text}</button>{/if}
									{/snippet}
								</Zeile>
							{/each}
						</ul>
					</section>
				{/if}

				{#if eilig}{@render erste_schritte()}{/if}
				{#if musik.length}
					<section class="gruppe">
						<h2 class="kopf">Musik</h2>
						<ul class="liste">
							{#each musik as g (g.id)}<HomePod {g} {live} {rolle} />{/each}
						</ul>
					</section>
				{/if}

				{#if !weg}
					<Szenen l={szenen} ablaeufe={ablaeufe.filter((a) => !dran.includes(a))} {live} />
				{/if}

				{#if !weg}
					{#if tv_oben.length}
						<!-- Was oben steht, fehlt hier. -->
						<div class="am-iphone">{@render fernseher(tv.filter((g) => !tv_oben.includes(g)))}</div>
						<div class="sonst">{@render fernseher(tv)}</div>
					{:else}
						{@render fernseher(tv)}
					{/if}
				{/if}

				{#if !weg}{@render demnaechst()}{/if}

				{#if abgeschlossen.length || schalter.length}
					<section class="gruppe">
						<h2 class="kopf">Haus</h2>
						<ul class="liste">
							{#each abgeschlossen as { g, sicher } (g.id)}
								<Zeile symbol="schloss" gefuellt ton={!live.geprueft ? 'ungewiss' : sicher ? 'gut' : 'ruhig'} titel={live.geprueft ? `${g.lang} abgeschlossen` : g.lang} neben={!live.geprueft ? 'wird geprüft …' : sicher ? seit(g) : NIEMAND_MELDET} href={darf_was_war(rolle) ? geraet_pfad(g.id) : undefined} vorladen={false} />
							{/each}
							{#each schalter as g (g.id)}{@render schaltzeile(g)}{/each}
						</ul>
					</section>
				{/if}

				{#if sonstige.length || sauger.length}
					<section class="gruppe">
						<h2 class="kopf">Geräte</h2>
						<ul class="liste">
							{#each sauger as g (g.id)}<Zeile symbol={g.symbol} titel={g.name} neben={sauger_text(g, live.jetzt)} href={sauger_pfad(g.id)} />{/each}
							{#each sonstige as g (g.id)}{@render schaltzeile(g)}{/each}
						</ul>
					</section>
				{/if}

				{#if weg}{@render demnaechst()}{/if}

				{#if rolle === 'alles' && h.leitung === 'ja'}
					<section class="gruppe">
						<ul class="liste"><Zeile symbol="uhr" titel="Gestern im Zeitraffer" href="/rueckblick" /></ul>
					</section>
				{/if}
			</div>
		</div>
	</div>
</Seite>

<style>
	.willkommen {
		margin: var(--raum-6) 0 var(--raum-5);
		text-align: center;
		text-wrap-style: balance;
	}

	.willkommen h2 {
		margin: 0 0 var(--raum-2);
		font-size: var(--titel-1);
	}

	.willkommen p {
		margin: 0 auto;
		max-width: 34em;
		color: var(--text-zweit);
	}

	/* Gehört zum Satz darüber: wer, und wo. Eine Zeile, solange der Platz reicht. */
	.wer {
		display: flex;
		flex-wrap: wrap;
		gap: var(--raum-2) var(--raum-4);
		margin: 0 0 var(--raum-4);
		padding: 0;
		list-style: none;
	}

	.wer li {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.wer b {
		margin-right: 2px;
		font-size: 0.88em; /* der Fußnote daneben, nicht der Grundschrift */
		font-weight: 600;
		color: var(--text);
	}

	.ablauf {
		display: flex;
		align-items: center;
		gap: 14px;
		width: 100%;
		min-height: 66px;
		margin: 0 0 var(--raum-4);
		padding: var(--raum-2) var(--raum-4);
		border: 0;
		border-radius: var(--radius);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		text-align: left;
		text-decoration: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.ablauf > :global(svg) {
		flex: none;
		color: var(--licht-3);
	}

	.ablauf > span {
		display: flex;
		flex-direction: column;
		line-height: 1.3;
	}

	.ablauf b {
		font-weight: 600;
	}

	.ablauf span span {
		font-size: var(--fussnote);
		opacity: 0.9;
	}

	.ablauf:active {
		opacity: 0.75;
	}

	.ablauf[aria-disabled='true'] {
		opacity: 0.6;
	}

	@media (prefers-contrast: more) {
		.ablauf > :global(svg) {
			color: inherit;
		}
	}

	/* Eine oder zwei Spalten: Es zählt der Platz auf der Seite, nicht der Schirm. Die Seitenleiste nimmt mal mehr, mal weniger. */
	.platz {
		container: platz / inline-size;
	}

	.zwei-spalten {
		display: flex;
		flex-direction: column;
	}

	/* In einer Spalte gehört der Ablauf über den Grundriss: Abends ist er die Hauptsache. */
	.listen {
		display: contents;
	}

	.ablauf {
		order: -1;
	}

	.am-iphone {
		display: none;
	}

	/* Wie in Hausbild.svelte: Wo man wischt, ist die Leiste weg und Platz für die Kacheln. Quer steht die Liste daneben. */
	@media (pointer: coarse) and (max-width: 499.98px) {
		.am-iphone {
			display: block;
		}

		.sonst {
			display: none;
		}
	}

	@container platz (min-width: 640px) {
		.zwei-spalten {
			display: grid;
			grid-template-columns: min(560px, 59%, 100% - 300px - var(--raum-5)) minmax(0, 1fr);
			gap: var(--raum-5);
			align-items: start;
		}

		.listen {
			display: block;
		}
	}
</style>
