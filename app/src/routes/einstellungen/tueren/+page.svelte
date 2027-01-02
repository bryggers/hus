<script lang="ts">
	/**
	 * Türen durchgehen: alles, woran „Alles zu“ hängt, auf einer Seite. Was nach draußen führt, was innen ist, welcher Antrieb ein
	 * Tor ist und welche Tür zu welchem Schloss gehört. Das meiste sieht Hus selbst (lib/server/ha/erkennen.ts), hier steht es
	 * beieinander und lässt sich richtigstellen. Was schützt, geht ohne Nachfrage, alles andere fragt „Bist du es?“.
	 */
	import { page } from '$app/state';
	import Gruppenkopf from '#lib/components/Gruppenkopf.svelte';
	import Leitungsband from '#lib/components/Leitungsband.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import Antriebswahl from '#lib/components/Antriebswahl.svelte';
	import Tuerwahl from '#lib/components/Tuerwahl.svelte';
	import Unterseite from '#lib/components/Unterseite.svelte';
	import { aktion } from '#lib/aktion';
	import { durchgehen } from '#lib/durchgehen';
	import { ueberschrift } from '#lib/behang';
	import { antrieb_wert, antrieb_felder, TORKONTAKT, eintrag_art, tuer_wert, type Eintrag } from '#lib/einstellungen';
	import { geraet_sichern } from '#lib/geraet_sichern';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { live_holen } from '#lib/live.svelte';
	import { neu_laden } from '#lib/netz';
	import type { Schritt } from '#lib/schritte';
	import { EIN_SATZ } from '#lib/vorlesen';

	let { data } = $props();
	const live = live_holen();
	const raum = $derived(new Map(data.bereiche.map((b) => [b.id, b.name])));
	const { unklar, stumm, wohl_innen, antriebe, sicher, rolllaeden, tore, schloesser, tueren, fenster, innen, an_geraeten, verborgen } = $derived(durchgehen(data));
	const leer = $derived(![unklar, wohl_innen, antriebe, rolllaeden, tore, schloesser, tueren, innen, an_geraeten, verborgen].some((l) => l.length) && !fenster);

	/* Auf die Kontakte unter „Fehlen in Hus“ hört nur der Server. Solange jemand hier durchs Haus geht, fragt die Seite nach. */
	const FRAGEN_MS = 2000;
	const fragt_nach = $derived(unklar.length > 0);
	$effect(() => {
		if (!fragt_nach) return;
		const uhr = setInterval(() => void (document.visibilityState === 'visible' && neu_laden('app:tueren', Infinity)), FRAGEN_MS);
		return () => clearInterval(uhr);
	});

	const WEIL: Record<string, string> = { klasse: 'sagt Home Assistant', name: 'nach dem Namen', garage: 'hängt in der Garage', frueher: 'hieß früher so', gesagt: 'so eingestellt', gruppe: 'gehört zu einem Tor', schalter: 'der Schalter dahinter ist geschützt' };
	const symbol_von = (g: Eintrag) => live.haus.geraete[g.id]?.symbol ?? eintrag_art(g).symbol;
	/** Was es gerade meldet: So findet man heraus, welche Tür das ist. */
	const stand = (g: Eintrag) => ((x) => (x ? (!x.weg && x.stand) || null : (data.stand[g.id] ?? null)))(live.haus.geraete[g.id]);
	const tuer_name = (id: string) => data.tueren.find((t) => t.id === id)?.name ?? id;

	/** Lehnt der Server es ab, steht wieder da, was gilt. */
	async function waehlen(feld: HTMLSelectElement, vorher: string, id: string, felder: Record<string, string>) {
		if (!(await geraet_sichern(id, felder))) feld.value = vorher;
	}
	type Ort = 'aussen' | 'innen' | 'weg';
	const ORTE: Record<Ort, string> = { aussen: 'nach draußen', innen: 'innen', weg: 'nicht zeigen' };
	const ort = (g: Eintrag, wo: Ort): Record<string, string> => (wo === 'weg' ? { sichtbar: 'aus' } : { ...(g.sichtbar ? {} : { sichtbar: 'an' }), innen: wo === 'innen' ? 'an' : 'aus' });

	const offen = $derived((page.data.schritte as Schritt[] | null | undefined)?.some((s) => s.art === 'tueren') ?? false);
	let sendet = $state(false);
	async function stimmt() {
		if (sendet) return;
		sendet = true;
		const r = await aktion('/einstellungen/schritte?/erledigt', { art: 'tueren' });
		if (!r.ok) hinweis_zeigen({ text: r.fehler }, 5000);
		await neu_laden();
		sendet = false;
	}
</script>

{#snippet links(g: Eintrag, dazu?: string)}
	{@const s = stand(g)}
	{@const worte = [raum.get(g.raum ?? ''), dazu].filter(Boolean).join(', ')}
	<span class="sy"><Symbol name={symbol_von(g)} groesse="24px" /></span>
	<span class="inhalt" {...EIN_SATZ}><span class="haupt">{g.name}</span><span class="neben">{worte}{#if s}{worte && ', '}<span class:ist-offen={s !== 'zu'}>{s}</span>{/if}</span></span>
{/snippet}

<!-- `''`: Dazu hat noch niemand etwas gesagt. Auch „nicht zeigen“ ist dann eine Antwort. -->
{#snippet kontakt(g: Eintrag, wert: Ort | '', dazu?: string)}
	<li><label class="zeile">
		{@render links(g, dazu)}
		<select value={wert} aria-label="{g.name}, {raum.get(g.raum ?? '') ?? 'ohne Raum'}" onchange={(e) => void waehlen(e.currentTarget, wert, g.id, g.antrieb ? { sichtbar: 'an' } : ort(g, e.currentTarget.value as Ort))}>
			{#if !wert}<option value="" disabled>wählen …</option>{/if}
			<!-- Bei einem Antrieb sagt schon seine Art, was er ist. -->
			{#if g.antrieb}<option value="an">zeigen</option><option value="weg">nicht zeigen</option>
			{:else}{#each Object.entries(ORTE) as [w, wort] (w)}<option value={w}>{wort}</option>{/each}{/if}
		</select>
	</label></li>
{/snippet}

<Unterseite titel="Türen durchgehen">
	<Leitungsband {live} />
	{#if !leer}<p class="stand">„Alles zu“ stimmt nur, wenn Hus weiß, was nach draußen führt.</p>{/if}

	{#if unklar.length}
		<section class="gruppe">
			<Gruppenkopf leise titel="Fehlen in Hus" zahl={unklar.length} worte={['Kontakt', 'Kontakte']} />
			<ul class="liste">{#each unklar as g (g.id)}{@render kontakt(g, '')}{/each}</ul>
			<p class="fuss">Sie heißen wie eine Tür oder ein Fenster, aber Home Assistant sagt nicht, was sie sind. Solange zählen sie nicht mit. Welche Tür welche ist, siehst du beim Öffnen: Der Stand hier springt mit.</p>
		</section>
	{/if}

	{#if wohl_innen.length}
		<section class="gruppe">
			<Gruppenkopf leise titel="Wohl innen" zahl={wohl_innen.length} worte={['Tür', 'Türen']} />
			<ul class="liste">{#each wohl_innen as g (g.id)}{@render frage(g)}{/each}</ul>
			<p class="fuss">Innentüren dürfen offen stehen. Bis du es sagst, zählen sie mit.</p>
		</section>
	{/if}

	{#if antriebe.length}
		<section class="gruppe">
			<Gruppenkopf leise titel="Antriebe" zahl={antriebe.length} worte={['Antrieb', 'Antriebe']} />
			<ul class="liste">
				{#each antriebe as g (g.id)}
					<li><label class="zeile">
						{@render links(g, WEIL[g.antrieb!.weil ?? ''])}
						<select value={antrieb_wert(g)} aria-label="{g.name}, {raum.get(g.raum ?? '') ?? 'ohne Raum'}" onchange={(e) => void waehlen(e.currentTarget, antrieb_wert(g), g.id, antrieb_felder(g, e.currentTarget.value))}>
							<Antriebswahl {g} />
						</select>
					</label></li>
				{/each}
			</ul>
			<p class="fuss">Tore und Fenster öffnen nur mit {data.passkey_wort}.{#if sicher}{' '}{sicher === 1 ? 'Bei einem weiteren Antrieb steht' : `Bei ${sicher} weiteren Antrieben steht`} schon fest, was am Fenster hängt.{/if}</p>
		</section>
	{/if}

	{#if tore.length}
		<section class="gruppe">
			<Gruppenkopf leise titel="Torkontakte" zahl={tore.length} worte={['Tor', 'Tore']} />
			<ul class="liste">
				{#each tore as g (g.id)}
					<li><label class="zeile">
						{@render links(g)}
						<select value={tuer_wert(g)} aria-label="{g.name}, {raum.get(g.raum ?? '') ?? 'ohne Raum'}, Kontakt am Tor" onchange={(e) => void waehlen(e.currentTarget, tuer_wert(g), g.id, { torkontakt: e.currentTarget.value })}>
							<Tuerwahl {g} tueren={data.tueren} />
						</select>
					</label></li>
				{/each}
			</ul>
			<p class="fuss">{TORKONTAKT}</p>
		</section>
	{/if}

	{#if rolllaeden.length}
		<section class="gruppe">
			<Gruppenkopf leise titel={ueberschrift(rolllaeden, true)} zahl={rolllaeden.length} worte={['Antrieb', 'Antriebe']} />
			<ul class="liste">
				{#each rolllaeden as g (g.id)}
					<li><label class="zeile">
						{@render links(g)}
						<select value={tuer_wert(g)} aria-label="{g.name}, {raum.get(g.raum ?? '') ?? 'ohne Raum'}, Tür davor" onchange={(e) => void waehlen(e.currentTarget, tuer_wert(g), g.id, { tuer: e.currentTarget.value })}>
							<Tuerwahl {g} tueren={data.tueren} />
						</select>
					</label></li>
				{/each}
			</ul>
			<p class="fuss">Wähle für jeden Antrieb die Tür davor. Solange sie offen steht, schließt Hus den Sonnenschutz dort nicht. Ohne Kontakt kannst du dich aussperren.</p>
		</section>
	{/if}

	{#if schloesser.length}
		<section class="gruppe">
			<Gruppenkopf leise titel="Schlösser" zahl={schloesser.length} worte={['Schloss', 'Schlösser']} />
			<ul class="liste">
				{#each schloesser as g (g.id)}
					{@const wohl = data.vorschlag[g.id]}
					<li><label class="zeile">
						{@render links(g, !g.tuer && wohl ? `wohl an „${tuer_name(wohl)}“` : undefined)}
						<select value={tuer_wert(g)} aria-label="{g.name}, Tür dazu" onchange={(e) => void waehlen(e.currentTarget, tuer_wert(g), g.id, { tuer: e.currentTarget.value })}>
							<option value="">keine Tür</option>
							{#if wohl}<optgroup label="Wohl"><option value={wohl}>{tuer_name(wohl)}</option></optgroup>{/if}
							<optgroup label={wohl ? 'Andere' : 'Tür dazu'}>{#each data.tueren.filter((t) => t.id !== wohl) as t (t.id)}<option value={t.id}>{t.name}</option>{/each}</optgroup>
						</select>
					</label></li>
				{/each}
			</ul>
			<p class="fuss">Mit ihrer Tür schließt Hus nur ab, wenn sie zu ist. Ohne weiß es bloß vom Riegel.</p>
		</section>
	{/if}

	{#if tueren.length || fenster}
		<section class="gruppe">
			<Gruppenkopf leise titel="Nach draußen" zahl={tueren.length + fenster} worte={['Tür oder Fenster', 'Türen und Fenster']} />
			{#if tueren.length}<ul class="liste">{#each tueren as g (g.id)}{@render kontakt(g, 'aussen')}{/each}</ul>{/if}
			<p class="fuss">{#if fenster}{tueren.length ? 'Dazu ' : ''}{fenster === 1 ? (tueren.length ? 'ein' : 'Ein') : fenster}&nbsp;Fenster.{' '}{/if}Ist {tueren.length + fenster > 1 ? 'davon etwas' : fenster ? 'es' : 'sie'} offen, sagt Hus nicht „Alles zu“.{#if tueren.length > 1 && !unklar.length}{' '}Welche Tür welche ist, siehst du beim Öffnen: Der Stand hier springt mit.{/if}</p>
		</section>
	{/if}

	{#if innen.length}
		<section class="gruppe">
			<Gruppenkopf leise titel="Innen" zahl={innen.length} worte={['Tür', 'Türen']} />
			<ul class="liste">{#each innen as g (g.id)}{@render kontakt(g, 'innen')}{/each}</ul>
		</section>
	{/if}

	{#if an_geraeten.length}
		<section class="gruppe">
			<Gruppenkopf leise titel="An Geräten und Schränken" zahl={an_geraeten.length} worte={['Tür', 'Türen']} />
			<ul class="liste">{#each an_geraeten as g (g.id)}{@render kontakt(g, 'weg')}{/each}</ul>
			<p class="fuss">Sie zählen nicht mit. Führt doch eine davon nach draußen, stell es hier um.</p>
		</section>
	{/if}

	{#if verborgen.length}
		<section class="gruppe">
			<Gruppenkopf leise titel="Nicht zu sehen" zahl={verborgen.length} worte={['Tür, Fenster oder Tor', 'Türen, Fenster und Tore']} />
			<ul class="liste">{#each verborgen as { g, warum } (g.id)}{@render kontakt(g, 'weg', warum)}{/each}</ul>
			<p class="fuss">Steht davon etwas offen, sagt Hus trotzdem „Alles zu“{#if verborgen.some((x) => x.zaehlt)}. Nur eine Tür an einem Schloss zählt immer{/if}.</p>
		</section>
	{/if}

	{#if stumm}
		<section class="gruppe"><p class="fuss">{stumm === 1 ? 'Von einem weiteren Kontakt' : `Von ${stumm} weiteren Kontakten`} sagt weder Home Assistant noch der Name, was {stumm === 1 ? 'er' : 'sie'} {stumm === 1 ? 'meldet' : 'melden'}. Ist eine Tür dabei, such sie in den Einstellungen und blende sie ein.</p></section>
	{/if}

	{#if leer && live.haus.leitung === 'ja'}
		<p class="stand">Hus findet in Home Assistant keine Türen, Fenster oder Tore. Dann sagt es auch nie, dass alles zu ist.</p>
	{:else if offen}
		<section class="gruppe"><ul class="liste"><li><button type="button" class="zeile knopf" aria-disabled={sendet} onclick={() => void stimmt()}>So stimmt es</button></li></ul></section>
	{/if}
</Unterseite>

{#snippet frage(g: Eintrag)}
	<li><div class="zeile umbruch">
		{@render links(g)}
		<span class="antwort">
			<button type="button" class="kapselknopf" aria-label="{g.name} führt nach draußen" onclick={() => void geraet_sichern(g.id, { innen: 'aus' })}>Draußen</button>
			<button type="button" class="kapselknopf" aria-label="{g.name} ist eine Innentür" onclick={() => void geraet_sichern(g.id, { innen: 'an' })}>Innen</button>
		</span>
	</div></li>
{/snippet}

<style>
	.sy {
		display: grid;
		place-items: center;
		width: var(--kaestchen);
		margin-left: -2px;
		flex: none;
		color: var(--text-zweit);
	}

	.inhalt {
		display: flex;
		flex-direction: column;
		line-height: 1.3;
	}

	.antwort {
		display: flex;
		flex-wrap: wrap;
		gap: var(--raum-3) var(--raum-2);
		margin-left: auto;
	}

	select {
		flex: none;
		min-width: 0;
		max-width: 46%;
		padding: 0;
		border: 0;
		background: none;
		color: var(--akzent);
		font: inherit;
		text-align: right;
		text-overflow: ellipsis;
	}
</style>
