<script lang="ts">
	/**
	 * Ein Ablauf, während er läuft: Home Assistant führt das Skript aus, Hus prüft auf dem Server
	 * nach (lib/server/lauf.ts), und hier sieht man zu. Oben die Schritte, darunter das Haus, in
	 * dem ein Licht nach dem anderen ausgeht. Was hängt, bekommt „Erneut versuchen“; was sonst noch offen
	 * steht, kann man bewusst lassen. Was erledigt war und danach wieder anders ist, steht für sich.
	 *
	 * Ob ein Schritt erledigt ist, sagt nur der Server, und die Listen lesen das bestätigte Haus.
	 * `live.haus` nimmt vorweg, was man gerade geschaltet hat, und daraus würde sonst ein Haken,
	 * bevor es stimmt. Es malt nur den Grundriss.
	 *
	 * Wer erst später herkommt, sieht, wie es ausging und was davon jetzt noch nicht stimmt.
	 */
	import { onMount } from 'svelte';
	import Bearbeiten from '#lib/components/Bearbeiten.svelte';
	import Hausbild from '#lib/components/Hausbild.svelte';
	import Leitungsband from '#lib/components/Leitungsband.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import Teile from '#lib/components/Teile.svelte';
	import Zeile from '#lib/components/Zeile.svelte';
	import Zugang from '#lib/components/Zugang.svelte';
	import { abweichungen, nachholbar, nachholen, stichworte, was_ist, zeichen, type Abweichung } from '#lib/ablauf';
	import { fokus_beiseite } from '#lib/fokus';
	import { griff, RUHE_MS } from '#lib/griff';
	import { spuerbar } from '#lib/haptik';
	import { oeffnung_symbol, offene, sagt_nichts, von_art, type Geraet } from '#lib/haus';
	import { seit_text, type Teil } from '#lib/jetzt';
	import { live_holen } from '#lib/live.svelte';
	import { darf_schalten } from '#lib/rollen';
	import { fest } from '#lib/umbruch';
	import { stunde_jetzt, tag_plus, tag_schluessel, zeitpunkt } from '#lib/zeit';

	let { data } = $props();
	const live = live_holen();
	const h = $derived(live.haus);
	const lauf = $derived(h.ablaeufe.find((a) => a.id === data.id));
	const punkte = $derived(lauf?.punkte ?? []);
	const seit = $derived(lauf?.seit ?? null);

	/** Weiß Hus gerade, was im Haus los ist? */
	const weiss = $derived(h.leitung === 'ja' && live.steht);
	/** Eigene Uhr: „in 4:12“ zählt sekündlich. Ohne Leitung prüft der Server nicht, dann steht sie auch hier. */
	let s_jetzt = $state(Date.now() / 1000);
	onMount(() => {
		const t = setInterval(() => weiss && (s_jetzt = Date.now() / 1000), 1000);
		return () => clearInterval(t);
	});

	/** Was schon einmal gestimmt hat, bleibt erledigt: Wer danach Licht macht, hat den Ablauf nicht kaputt gemacht. */
	const geschafft = $derived(new Set(lauf?.geschafft));
	const haengt = $derived(new Set(lauf?.haengt));
	const vergangen = $derived(seit === null ? 0 : s_jetzt - seit);
	type Schritt = 'gut' | 'haengt' | 'wartet';
	/** `i` ist der Schlüssel in den Listen: Zwei Punkte dürfen gleich heißen. */
	const schritte = $derived(punkte.map((p, i) => ({ i, p, stand: (lauf?.stand === 'fertig' || geschafft.has(i) ? 'gut' : haengt.has(i) ? 'haengt' : 'wartet') as Schritt, noch: Math.max(0, (p.nach ?? 0) - vergangen) })));
	const gut = $derived(schritte.filter((x) => x.stand === 'gut').length);
	const worte = $derived(stichworte(punkte, h));
	/** Gehören mehrere zu einem Punkt, nennt sein Wort nur das erste. Hat er nicht geklappt, steht dort, woran es liegt. */
	const wort_bei = (i: number, stand: Schritt) => {
		const l = stand === 'haengt' && (punkte[i].ids?.length ?? 0) > 1 ? offen.filter((x) => x.i === i) : [];
		return !l.length ? worte[i] : l.length === 1 ? l[0].g.lang : `${l[0].g.lang} und ${l.length - 1}\u00a0mehr`;
	};
	const wartet = $derived(schritte.filter((x) => x.stand === 'wartet'));
	/** Der nächste Punkt, auf den der Ablauf selbst wartet, mit dem Grund aus der Einrichtung. */
	const spaeter = $derived(wartet.filter((x) => x.noch > 0).sort((a, b) => a.noch - b.noch));

	const echt = $derived(live.bestaetigt);
	const offen = $derived(abweichungen(punkte, haengt, echt, vergangen));
	const danach = $derived(abweichungen(punkte, geschafft, echt, vergangen).filter((x) => !sagt_nichts(x.g) && !offen.some((y) => y.g.id === x.g.id)));
	/** Offen, ohne dass der Ablauf dafür zuständig wäre: ein gekipptes Fenster etwa. „Lassen“ gilt für diesen Lauf und solange sich daran nichts ändert: Morgen Abend und wenn es wieder aufgeht, steht es da. */
	let gelassen = $state<string[]>([]);
	const so = (g: Geraet) => `${seit} ${g.id} ${g.stand} ${g.seit}`;
	/** Auch die Tür zu einem Schloss: Steht sie offen, steht das schon bei ihm. */
	const zustaendig = $derived(new Set(punkte.flatMap((p) => (p.ids ?? []).flatMap((id) => [id, p.soll === 'ab' ? h.geraete[id]?.tuer : undefined]))));
	const auf = $derived(seit === null ? [] : offene(h).filter((g) => !zustaendig.has(g.id) && !gelassen.includes(so(g))));
	const raeume = $derived(punkte.flatMap((p) => [...(p.raeume ?? []), ...(p.ids ?? []).flatMap((id) => h.geraete[id]?.raum ?? [])]));

	/** Von zuletzt: nur, solange es noch jemanden angeht. */
	const HEUTE_NACHT_S = 14 * 3600;
	const davor = $derived(seit === null && lauf?.davor && s_jetzt - lauf.davor.seit < HEUTE_NACHT_S ? lauf.davor : null);
	/** Woran es damals lag und was davon jetzt noch nicht stimmt. Eine Lampe, die erst heute früh angeht, gehört nicht dazu. */
	const noch = $derived(davor ? abweichungen(punkte, davor.haengt.map((x) => x.punkt), echt).filter((x) => davor.haengt.some((y) => y.punkt === x.i && y.ids.includes(x.g.id))) : []);

	const mond = $derived(lauf?.symbol === 'mond');
	const zahl = (n: number, eins: string, viele: string) => (n === 1 ? eins : `${n}\u00a0${viele}`);
	const satz = $derived.by<Teil[]>(() => {
		if (davor) {
			const wann = zeitpunkt(new Date(davor.seit * 1000), live.jetzt).replace(/^Gestern/, 'gestern');
			if (davor.stand === 'fertig') return [{ text: punkte.length ? `Zuletzt ${wann}: alles erledigt.` : `Zuletzt ${wann} gestartet.` }];
			const l: Teil[] = [{ text: `Zuletzt ${wann}: ${zahl(davor.haengt.length, 'Eins hat', 'Dinge haben')} nicht geklappt. ` }];
			// Ohne Leitung weiß Hus nicht, wie es inzwischen steht. Das sagt das Band darüber.
			if (!weiss) return l;
			if (!noch.length) return [...l, { text: 'Inzwischen stimmt alles.', art: 'gut' }];
			const n = new Set(noch.map((x) => x.i)).size;
			const [einer, mehrere] = noch.every((x) => sagt_nichts(x.g)) ? ['meldet sich nicht', 'melden sich nicht'] : ['stimmt noch nicht', 'stimmen noch nicht'];
			return [...l, { text: `${davor.haengt.length === 1 ? `Es ${einer}` : zahl(n, `Eins davon ${einer}`, `davon ${mehrere}`)}.`, art: 'offen' }];
		}
		if (seit === null) return [{ text: punkte.length ? 'Läuft gerade nicht. Das gehört dazu:' : 'Läuft gerade nicht.' }];
		if (!punkte.length) return [{ text: 'Gestartet. Was daraus wird, prüft Hus hier nicht.' }];
		const rest = [haengt.size ? `${zahl(haengt.size, 'Eins hat', 'Dinge haben')} nicht geklappt` : '', auf.length ? (auf.length === 1 ? `${auf[0].lang} ist ${auf[0].stand}` : `${auf.length}\u00a0Türen und Fenster stehen offen`) : ''].filter(Boolean).join(', ');
		// Steht nur noch aus, was der Ablauf selbst erst später macht, ist man fertig und darf gehen.
		const gezaehlt = `${gut} von ${punkte.length} erledigt.`;
		if (wartet.some((x) => !x.p.nach)) return [{ text: `Läuft, ${gezaehlt} ` }, ...(rest ? [{ text: `${rest}.`, art: 'offen' as const }] : [])];
		if (rest) return [{ text: `${gut === punkte.length ? 'Alles erledigt.' : gut * 2 >= punkte.length ? 'Fast alles erledigt.' : gezaehlt} ` }, { text: `${rest}.`, art: 'offen' }];
		const ruhe = wartet.length ? 'Alles Weitere läuft von selbst.' : 'Alles erledigt.';
		if (danach.length) return [{ text: `${ruhe} ` }, { text: danach.length === 1 ? `${danach[0].g.lang} ${was_ist(danach[0].p, danach[0].g, 'wieder')}.` : `${danach.length}\u00a0Dinge sind seitdem wieder anders.`, art: 'offen' }];
		return [{ text: ruhe, art: 'gut' }, ...(mond ? [{ text: ' Schlaft gut.', art: 'gut' as const }] : [])];
	});

	const startet = $derived(live.unterwegs.has(`ablauf:${data.id}`));
	/* Läuft er, geht der Knopf, und die Seite zeigt etwas anderes: VoiceOver liest dann von oben und nicht dort weiter, wo der Knopf war. */
	let los = $state<HTMLButtonElement>();
	$effect.pre(() => {
		if (seit !== null) fokus_beiseite(los);
	});

	/** So viele nebeneinander, höchstens sechs, und jede Reihe gleich voll: sieben als vier und drei. */
	const breit = $derived(Math.ceil(punkte.length / Math.ceil(punkte.length / 6)) || 1);
	const mss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
	const vorlesen = { gut: 'erledigt', haengt: 'hat nicht geklappt', wartet: 'steht noch aus' };

	/* Was ansteht, wenn man aufsteht. Nach Mitternacht ist das schon heute. */
	const nacht = $derived(stunde_jetzt(live.jetzt) < 12);
	const tag = $derived(tag_plus(tag_schluessel(live.jetzt), nacht ? 0 : 1));
	const termine = $derived(von_art(h, 'kalender').flatMap((k) => (k.tag === tag ? [k] : k.danach?.tag === tag ? [{ ...k, text: k.danach.text }] : [])));
	const sonne = $derived(h.vorhersage?.[tag] ?? null);

	/** Die Seite bleibt abends gern offen liegen. Morgens gilt „Alles erledigt“ erst wieder, wenn es geprüft ist. */
	const zugang = (g: Geraet) => ['tor', 'schloss', 'oeffnung'].includes(g.art);

	function nochmal({ p, g }: Abweichung) {
		void live.tun({ id: g.id, was: nachholen(p) });
	}
</script>

<svelte:head><title>{data.titel} – Hus</title></svelte:head>

{#snippet liste(l: Abweichung[], wort: 'noch' | 'wieder' | '')}
	{#each l as x (x.g.id)}
		<!-- Gerade geschaltet und noch nicht bestätigt: kein zweiter Auftrag, manches Tor bliebe davon stehen. -->
		{@const vorab = h.geraete[x.g.id]?.vorab ? h.geraete[x.g.id] : null}
		{@const faehrt = h.geraete[x.g.id]?.art === 'tor' && h.geraete[x.g.id].faehrt && !h.geraete[x.g.id].ohne_stopp}
		{@const steht = vorab && vorab.faehrt !== 'zu' ? 'Hus versucht es' : was_ist(x.p, vorab ?? x.g, wort)}
		<Zeile symbol={x.g.symbol || 'warnung'} ton={zugang(x.g) && !live.geprueft ? 'ungewiss' : 'warnung'} titel={x.g.lang}>
			{#snippet neben()}{#if zugang(x.g)}<Zugang>{steht}</Zugang>{:else}{steht}{/if}{/snippet}
			{#snippet rechts()}
				{#if faehrt && darf_schalten('alles', x.g.art, h.nur_zeigen)}<button type="button" use:spuerbar use:griff={{ was: `${x.g.id} stopp`, ruhe: 0 }} class="kapselknopf" class:wartet={live.haelt.has(x.g.id)} aria-label="Stopp: {x.g.lang}" onclick={() => void live.tun({ id: x.g.id, was: 'stopp' })}>Stopp</button>
				{:else if !vorab && !live.unterwegs.has(x.g.id) && nachholbar(x.p, x.g) && darf_schalten('alles', x.g.art, h.nur_zeigen)}<button type="button" use:spuerbar use:griff={{ was: `${x.g.id} ${nachholen(x.p)}`, ruhe: RUHE_MS }} class="kapselknopf" aria-label="{x.g.lang}: erneut versuchen" onclick={() => nochmal(x)}>Erneut versuchen</button>{/if}
			{/snippet}
		</Zeile>
	{/each}
{/snippet}

<Seite titel={data.titel} zurueck={{ href: '/jetzt', text: 'Jetzt' }} breit>
	{#snippet rechts()}<Bearbeiten href="/einstellungen/ablaeufe?ablauf={encodeURIComponent(data.id)}" was={data.name} />{/snippet}
	<Leitungsband {live} />
	<!-- Dass gerade geprüft wird, sagt Zugang.svelte selbst, und erst, wenn es dauert. -->
	<p class="stand" role="status" aria-live={live.geprueft ? undefined : 'off'}><Zugang satz><Teile teile={satz} /></Zugang></p>

	{#if seit === null && !davor}
		{#if punkte.length}
			<section class="gruppe">
				<ul class="liste">
					{#each punkte as p, i (i)}<Zeile symbol={zeichen(p, h)} titel={p.text} neben={p.neben} />{/each}
				</ul>
			</section>
		{/if}
	{:else}
		{#if seit !== null && punkte.length}
			<ul class="schritte" class:ungewiss={!live.geprueft} style:--breit={breit} style:--schmal={Math.ceil(breit / 2)}>
				{#each schritte as { i, p, stand, noch } (i)}
					<li class={stand}>
						<Symbol name={stand === 'gut' ? 'erledigt' : stand === 'haengt' ? 'warnung' : zeichen(p, h)} gefuellt groesse="24px" />
						<span class="wort" aria-hidden="true">{wort_bei(i, stand)}</span>
						{#if spaeter.length}<span class="wann" aria-hidden="true">{stand === 'wartet' && noch > 0 ? `in ${mss(noch)}` : ''}</span>{/if}
						<span class="nur-vorlesen">{p.text}: {live.geprueft ? vorlesen[stand] : 'wird geprüft'}</span>
					</li>
				{/each}
			</ul>
		{/if}

		<div class="platz">
			<div class="zwei-spalten">
				<div><Hausbild haus={h} {raeume} /></div>
				<div>
					{#if offen.length || auf.length || noch.length}
						<section class="gruppe">
							<h2 class="kopf">Noch offen</h2>
							<ul class="liste">
								{@render liste(offen, 'noch')}
								{@render liste(noch, '')}
								{#each auf as g (g.id)}
									<Zeile symbol={oeffnung_symbol(g)} ton={live.geprueft ? 'offen' : 'ungewiss'} titel={g.lang}>
										{#snippet neben()}<Zugang>{g.stand} {seit_text(g, live.jetzt)}</Zugang>{/snippet}
										{#snippet rechts()}<button type="button" class="kapselknopf" aria-label="{g.lang} so lassen" onclick={() => (gelassen = [...gelassen, so(g)])}>Lassen</button>{/snippet}
									</Zeile>
								{/each}
							</ul>
						</section>
					{/if}
					{#if danach.length}
						<section class="gruppe">
							<h2 class="kopf">Danach wieder anders</h2>
							<ul class="liste">{@render liste(danach, 'wieder')}</ul>
						</section>
					{/if}
					{#if spaeter.length}
						<p class="spaeter">{#each spaeter as x, n (x.i)}{n ? ' ' : ''}{fest(x.p.text)} in {mss(x.noch)}{x.p.neben ? `, ${x.p.neben}` : ''}.{/each}</p>
					{/if}
					{#if mond && (termine.length || sonne !== null)}
						<section class="gruppe">
							<h2 class="kopf">{nacht ? 'Heute' : 'Morgen'}</h2>
							<ul class="liste">
								{#each termine as k (k.id)}<Zeile symbol={k.symbol} titel={k.text ?? k.name} neben={k.name} />{/each}
								{#if sonne !== null}<Zeile symbol="sonne" titel="{sonne.toLocaleString('de-DE', { maximumFractionDigits: sonne < 10 ? 1 : 0 })}&nbsp;kWh Sonne" neben="laut Vorhersage" />{/if}
							</ul>
						</section>
					{/if}
				</div>
			</div>
		</div>
	{/if}

	{#if seit === null}
		<button type="button" bind:this={los} use:spuerbar use:griff={data.id} class="los" disabled={!lauf || h.nur_lesen} aria-disabled={startet} onclick={() => startet || void live.ablauf(data.id)}>{davor ? `${data.name}, noch einmal` : data.name}</button>
	{/if}
</Seite>

<style>
	/* Passen sie nicht nebeneinander, stehen sie in zwei gleichen Reihen: Der mittlere Wert ist dann riesig,
	   sonst negativ. In em, damit es sich nach der Schrift richtet. */
	.schritte {
		--fuge: 4px;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(clamp(100% / var(--breit) - var(--fuge), (var(--breit) * (4.2em + var(--fuge)) - 100%) * 999, 100% / var(--schmal) - var(--fuge)), 1fr));
		gap: var(--raum-2) var(--fuge);
		margin: 0 0 var(--raum-4);
		padding: var(--raum-3) 6px var(--raum-2);
		list-style: none;
		border-radius: var(--radius);
		background: var(--flaeche);
		font-size: 0.7rem;
	}

	.schritte li {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 3px;
		min-width: 0;
		text-align: center;
		line-height: 1.25;
		color: var(--text-zweit);
	}

	.wort {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.wann {
		min-height: 1.25em;
		font-variant-numeric: tabular-nums;
	}

	.gut > :global(svg) {
		color: var(--schwere-behoben);
	}

	.haengt > :global(svg) {
		color: var(--schwere-kritisch);
	}

	.ungewiss > li > :global(svg) {
		color: inherit;
		opacity: 0.35;
	}

	.spaeter {
		margin: 0 0 var(--raum-4);
		padding: 0 var(--raum-4);
		font-size: var(--fussnote);
		line-height: 1.4;
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	.platz {
		container: platz / inline-size;
	}

	@container platz (min-width: 640px) {
		.zwei-spalten {
			display: grid;
			grid-template-columns: min(560px, 59%, 100% - 300px - var(--raum-5)) minmax(0, 1fr);
			gap: var(--raum-5);
			align-items: start;
		}
	}

	.los {
		align-self: stretch;
		min-height: var(--zeile);
		border: 0;
		border-radius: var(--radius-rund);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font-weight: 600;
		cursor: pointer;
	}

	.los:is(:disabled, [aria-disabled='true']) {
		background: var(--ruhend);
		color: var(--text-zweit);
		cursor: default;
	}
</style>
