<script lang="ts">
	/**
	 * Tor, Schloss, Tür oder Fenster als Zeile, mit dem Handgriff dazu.
	 * Schließen und Abschließen gehen gleich, Öffnen und Aufschließen fragen
	 * nach Face ID (lib/live.svelte.ts › #senden). Der Name führt Erwachsene
	 * zu dem, was zuletzt damit war (routes/geraet/[id]).
	 */
	import type { SlideParams } from 'svelte/transition';
	import Handgriffe from './Handgriffe.svelte';
	import Zeile from './Zeile.svelte';
	import Zugang from './Zugang.svelte';
	import { handgriffe } from '#lib/handgriffe';
	import { darf_offen, oeffnung_symbol, type Geraet } from '#lib/haus';
	import { kontakt_hinweis, seit_text, tor_tut, vermutet_text, weg_text } from '#lib/jetzt';
	import type { Live } from '#lib/live.svelte';
	import { NIEMAND_MELDET, tuer_auf, tuer_unklar, tuer_von, tuername } from '#lib/riegel';
	import { darf_oeffnen, darf_schalten, darf_was_war, type Rolle } from '#lib/rollen';
	import { geraet_pfad } from '#lib/was_war';
	import { tag_schluessel, uhrzeit } from '#lib/zeit';

	let { g, live, rolle, name = g.lang, gleiten }: { g: Geraet; live: Live; rolle: Rolle; name?: string; /** Klappt auf und zu, wo Zeilen kommen und gehen. */ gleiten?: SlideParams } = $props();

	/** Am Schloss: die Tür dazu, und ob sie offen steht. Meldet einer ihrer Kontakte das, ist nichts abgeschlossen. */
	const tuer = $derived(g.art === 'schloss' ? tuer_von(live.haus, g) : undefined);
	const tuer_offen = $derived(g.art === 'schloss' ? tuer_auf(g) : null);
	/** Heißt die Zeile „Haustürschloss“, steht dabei, dass die Tür offen ist und nicht das Schloss. */
	const wer_offen = $derived(tuer_offen && tuername(name) !== name ? 'Tür ' : '');
	const seit = $derived(seit_text(g, live.jetzt));
	const heute = $derived(g.seit > 0 && tag_schluessel(new Date(g.seit * 1000)) === tag_schluessel(live.jetzt));
	const auf = $derived(g.stand === 'offen' || g.stand === 'gekippt');

	const zeichen = $derived(g.art === 'schloss' ? (g.zu === false ? 'schloss-offen' : 'schloss') : oeffnung_symbol(g));
	/* Orange heißt: Das Haus steht offen. Eine Innentür tut das nicht, und die Tür zum Garten darf es, solange jemand da ist. Blass ist, wovon niemand weiß, wie es steht. */
	const ton = $derived(g.stoerung && !g.weg ? 'warnung' : (auf && !g.innen && !darf_offen(live.haus, g)) || (tuer_offen && !darf_offen(live.haus, tuer!)) ? 'offen' : g.vermutet && !g.weg ? 'ungewiss' : 'ruhig');

	/** Was hinter „offen“ steht. Ist die Tür zu einem Schloss offen, gehört dazu, dass der Riegel ins Leere fuhr. */
	const seit_offen = $derived.by(() => {
		const wann = tuer_offen ? seit_text(tuer!, live.jetzt) : seit;
		return (wann && ` ${wann}`) + (tuer_offen && g.zu ? ', der Riegel ist ausgefahren' : '');
	});
	const um = $derived(g.ueberfaellig ?? g.kontakt?.ueberfaellig);
	const hinweis = $derived(um ? kontakt_hinweis(um, live.jetzt, g.fehlt ?? tuer?.fehlt) : '');
	const text = $derived.by(() => {
		if (g.ueberfaellig && g.weg) return '';
		if (g.weg) return weg_text(g);
		if (g.art === 'schloss') {
			if (g.faehrt && g.vorab && g.vermutet) return g.faehrt === 'zu' ? 'soll abschließen …' : 'soll aufschließen …';
			if (g.faehrt) return g.faehrt === 'zu' ? 'schließt ab …' : 'schließt auf …';
			// Ob abgeschlossen ist, weiß dann niemand.
			if (g.stoerung) return 'klemmt';
			if (tuer_offen) return `${wer_offen}${tuer_offen}${seit_offen}`;
			if (g.vermutet) return vermutet_text(g);
			if (hinweis) return g.zu ? 'Riegel ausgefahren' : g.zu === false ? 'nicht abgeschlossen' : 'Stand unbekannt';
			if (g.zu && tuer_unklar(g)) return `abgeschlossen, ${NIEMAND_MELDET}`;
			return g.zu ? `abgeschlossen ${seit}` : g.zu === false ? 'nicht abgeschlossen' : 'unbekannt';
		}
		if (g.art === 'tor' && g.faehrt) return tor_tut(g);
		if (g.tuer && g.vermutet) return hinweis ? 'Stand unbekannt' : 'Stand unbekannt. Prüfe den Torkontakt.';
		if (g.vermutet) return vermutet_text(g);
		if (auf) return `${g.stand} ${seit}`;
		return g.form === 'tuer' && heute ? `zuletzt offen ${uhrzeit(new Date(g.seit * 1000))}` : '';
	});

	const knoepfe = $derived(handgriffe(g, { darf: darf_schalten(rolle, g.art, live.haus.nur_zeigen), darf_auf: darf_oeffnen(rolle, live.haus.nur_zeigen) }));
	const knopf = $derived(knoepfe.length > 0);
</script>

{#snippet neben()}
	<Zugang>
		{#if hinweis && (auf || tuer_offen) && !(g.fehlt || tuer?.fehlt)}zuletzt {/if}
		{#if ton === 'offen' && !g.faehrt && !(g.vermutet && !tuer_offen)}<span class="ist-offen">{wer_offen}{g.stand ?? tuer_offen}</span>{seit_offen}{:else}{text}{/if}
		{#if g.antrieb_weg && !g.weg}{text ? ". " : ""}Der Antrieb meldet sich nicht{hinweis ? "" : "."}{/if}
		{#if hinweis}{text ? '. ' : ''}{hinweis}{/if}
	</Zugang>
{/snippet}

<Zeile symbol={zeichen} ton={live.geprueft ? ton : 'ungewiss'} titel={name} neben={text || hinweis || g.antrieb_weg ? neben : undefined} wert={!knopf && !auf && !g.weg && g.art !== 'schloss' && g.stand ? (live.geprueft ? g.stand : '…') : undefined} gesagt={knopf && !text && g.stand ? (live.geprueft ? g.stand : 'wird geprüft') : undefined} href={darf_was_war(rolle) ? geraet_pfad(g.id) : undefined} winkel={false} vorladen={false} {gleiten}>
	{#snippet rechts()}<Handgriffe {g} l={knoepfe} {live} />{/snippet}
</Zeile>
