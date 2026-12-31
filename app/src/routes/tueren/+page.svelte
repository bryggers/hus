<script lang="ts">
	/** Tore, Schlösser, Türen und Fenster nach Etage, die Kameras und wer zuletzt etwas geöffnet hat. */
	import { cubicOut } from 'svelte/easing';
	import EinstellungenKnopf from '#lib/components/EinstellungenKnopf.svelte';
	import Kamerazeile from '#lib/components/Kamerazeile.svelte';
	import Leitungsband from '#lib/components/Leitungsband.svelte';
	import Oeffnung from '#lib/components/Oeffnung.svelte';
	import Schalter from '#lib/components/Schalter.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Teile from '#lib/components/Teile.svelte';
	import WasWar from '#lib/components/WasWar.svelte';
	import Zeile from '#lib/components/Zeile.svelte';
	import Zugang from '#lib/components/Zugang.svelte';
	import { und } from '#lib/ablauf_form';
	import { von_art } from '#lib/haus';
	import { seit_text } from '#lib/jetzt';
	import { live_holen } from '#lib/live.svelte';
	import { neu_laden } from '#lib/netz';
	import { darf_kameras, darf_oeffnen, darf_schalten, darf_was_war } from '#lib/rollen';
	import { gruppen, tueren_satz, type Eintrag } from '#lib/tueren';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { zeitpunkt } from '#lib/zeit';
	import { pfad } from '#lib/pfad';

	let { data } = $props();
	const live = live_holen();
	const h = $derived(live.haus);
	const ruhig = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const gleiten = { duration: ruhig ? 0 : 280, easing: cubicOut };
	/**
	 * Was offen ist, steht oben. Geht ein Fenster auf, gleitet seine Zeile deshalb unten hinaus und oben
	 * hinein. Tor und Schloss behalten ihre: Ihr Knopf merkt sich, wann zuletzt jemand getippt hat.
	 */
	const schluessel = (e: Eintrag) => (e.art === 'viele' ? e.id : e.g.art === 'oeffnung' ? `${e.g.id} ${e.g.stand === 'zu' ? 'zu' : 'auf'}` : e.g.id);
	const rolle = $derived(data.benutzer?.rolle ?? 'kind');
	const l = $derived(gruppen(h));
	const kameraschalter = $derived(von_art(h, 'schalter').filter((g) => g.zweck === 'kameras'));
	const kameras = $derived(darf_kameras(rolle) ? von_art(h, 'kamera') : []);
	/** Schloss und Tor stehen nur in Gruppen, die Face ID brauchen, Fenster mit Antrieb bei den anderen Fenstern. */
	const mit_zugang = (g: (typeof l)[number]) => g.eintraege.some((e) => e.art === 'einzeln' && ['tor', 'schloss'].includes(e.g.art) && !e.g.weg);
	/** Womit man öffnet, steht einmal, unter dem ersten Abschnitt, für den es gilt. */
	const erster = $derived(l.find(mit_zugang)?.id);

	/* Nach jedem Handgriff das Protokoll neu lesen, wenn die Antwort da ist, und wenn ein Tor oder Schloss zur Ruhe kommt: „geschlossen“ und „angehalten“ stehen erst dann darin. */
	const ruhen = $derived(von_art(live.bestaetigt, 'tor', 'schloss').filter((g) => !g.faehrt).map((g) => `${g.id} ${g.stand ?? g.zu}`));
	let vorher: { offen: number; ruhen: string[] } | undefined;
	$effect(() => {
		const jetzt = { offen: live.unterwegs.size, ruhen };
		if (vorher && (jetzt.offen < vorher.offen || ruhen.some((x) => !vorher!.ruhen.includes(x)))) void neu_laden('app:protokoll');
		vorher = jetzt;
	});
</script>

<svelte:head><title>Türen – Hus</title></svelte:head>

{#snippet eine(e: Extract<Eintrag, { art: 'einzeln' }>)}<Oeffnung g={e.g} {live} {rolle} {gleiten} />{/snippet}
{#snippet viele(e: Extract<Eintrag, { art: 'viele' }>)}<Zeile symbol={e.symbol} titel={e.titel} neben={e.neben} wert={live.geprueft ? 'zu' : '…'} {gleiten} />{/snippet}

<Seite titel="Türen">
	{#snippet rechts()}<EinstellungenKnopf />{/snippet}
	<Leitungsband {live} />
	{#if tueren_satz(h).length}<p class="stand" {...EIN_SATZ}><Zugang satz><Teile teile={tueren_satz(h)} /></Zugang></p>{/if}

	{#each l as g (g.id)}
		{@const ungewiss = g.eintraege.flatMap((e) => (e.art === 'einzeln' && (e.g.vermutet || e.g.impuls) && !e.g.weg && !e.g.antrieb_weg ? [e.g.lang] : []))}
		{@const stumm = ungewiss.length ? `${und(ungewiss)} ${ungewiss.length > 1 ? 'melden' : 'meldet'} sich nicht zurück` : ''}
		<section class="gruppe">
			<h2 class="kopf">{g.name}</h2>
			<ul class="liste">
				{#each g.eintraege as e (schluessel(e))}
					<!-- Kein `{#if}`: Svelte ließe den Übergang aus, weil für es dann nicht die Zeile dazukommt, sondern der Block um sie. -->
					{@render (e.art === 'einzeln' ? eine : viele)(e as never)}
				{/each}
			</ul>
			{#if darf_oeffnen(rolle, h.nur_zeigen) && mit_zugang(g)}
				{#if g.id === erster || stumm}
					<p class="fuss">
						Aufschließen und Öffnen gehen nur mit {data.passkey_wort}.
						{#if stumm}{stumm}, dort gilt das auch fürs Schließen.{/if}
						{#if !data.face_id}{#if data.passkey_geht}<a href={pfad('/einstellungen')}>Einrichten</a>{:else}Dafür muss Hus über https geöffnet sein.{/if}{/if}
					</p>
				{/if}
			{:else if stumm && rolle === 'alles'}
				<p class="fuss">{stumm}. Auch das Schließen könnte dort öffnen, und Öffnen ist in Hus ausgeschaltet. <a href={pfad('/einstellungen/technik')}>Technik</a></p>
			{:else if g.innen}
				<p class="fuss">Zählt nicht mit, wenn Hus sagt, ob alles zu ist.</p>
			{/if}
		</section>
	{/each}

	{#if kameraschalter.length || kameras.length}
		<section class="gruppe">
			<h2 class="kopf">Kameras</h2>
			<ul class="liste">
				{#each kameraschalter as g (g.id)}
					<li style:--trenner-links="56px">
						<Schalter
							text={g.name}
							symbol={g.an ? 'kamera' : 'kamera-aus'}
							neben={g.weg ? 'meldet sich nicht' : `${g.an ? 'an' : 'aus'} ${seit_text(g, live.jetzt)}`}
							checked={g.an}
							disabled={g.weg || !darf_schalten(rolle, 'schalter', h.nur_zeigen)}
							onchange={(an) => live.tun({ id: g.id, was: an ? 'an' : 'aus' })}
						/>
					</li>
				{/each}
				{#each kameras as g (g.id)}<Kamerazeile {g} />{/each}
				{#if darf_was_war(rolle)}<WasWar l={kameraschalter} wo="kameras" />{/if}
			</ul>
		</section>
	{/if}

	{#if data.protokoll.length}
		<section class="gruppe">
			<h2 class="kopf">Zuletzt</h2>
			<ul class="liste">
				{#each data.protokoll as p (p.id)}
					<Zeile titel={p.text} neben="{zeitpunkt(p.am, live.jetzt)}{p.wer ? `, ${p.wer}` : ''}" {gleiten} />
				{/each}
			</ul>
			<p class="fuss">Was über Hus lief. Was sonst war, zeigt ein Tipp auf den Namen des Geräts.</p>
		</section>
	{/if}

	{#if !l.length && !kameraschalter.length && !kameras.length}
		<p class="band">Home Assistant meldet keine Türen, Fenster oder Schlösser.</p>
	{/if}
</Seite>
