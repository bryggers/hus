<script lang="ts">
	/**
	 * Der Grundriss: wo die Zimmer liegen, wie groß sie sind, was für welche es sind und an welcher
	 * Wand die Fenster sitzen. Türen, Treppe und Möbel setzt Hus danach selbst. Gesichert wird bei
	 * jedem Loslassen, und jeder Schritt lässt sich zurücknehmen.
	 */
	import { tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import Gruppenkopf from '#lib/components/Gruppenkopf.svelte';
	import Leitungsband from '#lib/components/Leitungsband.svelte';
	import Planer from '#lib/components/Planer.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { aktion } from '#lib/aktion';
	import { zurueck_nach } from '#lib/einstellungen';
	import { etage_kurz, OHNE_HOEHE } from '#lib/etagen';
	import type { Himmel } from '#lib/flaechen';
	import { blaetter, type Seiten } from '#lib/grundriss';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { live_holen } from '#lib/live.svelte';
	import { neu_laden } from '#lib/netz';
	import { pfad } from '#lib/pfad';
	import { Planentwurf } from '#lib/planentwurf.svelte';
	import { aenderbar, an_der_wand, anordnung_aus, aussen, daneben, gezeichnet, herausnehmen, LEERER_PLATZ, liegt_aussen, messen, nachbarn, SCHMALSTE, tauschen, waende_aussen, zu_sichern, ZIMMERARTEN, type Anordnung } from '#lib/planer';
	import { art_von } from '#lib/moebel';
	import type { Schritt } from '#lib/schritte';
	import { verlauf } from '#lib/verlauf.svelte';
	import { HAUSTUER } from '#lib/vorschlag';

	let { data } = $props();
	const live = live_holen();

	/* ---------- Was hier gilt ---------- */
	const entwurf = new Planentwurf({
		haus: () => live.haus,
		etagen: () => data.alle_etagen,
		senden: (was, felder) => aktion(`/einstellungen/grundriss?/${was}`, felder, true),
		melden: (text) => hinweis_zeigen({ text }, 6000),
		nachladen: () => neu_laden()
	});
	$effect(() => {
		void live.haus;
		untrack(() => entwurf.nachsehen());
	});
	/** Mit allem, was hier eben geschah, auch wenn es noch unterwegs ist. */
	const haus = $derived(entwurf.haus);
	const alle = $derived(blaetter(haus).filter((b) => b.id !== 'draussen'));
	/** Aus einem Raum hierher: gleich auf dessen Etage, und er ist schon ausgewählt. */
	const verlangt = untrack(() => live.haus.raeume.find((r) => r.id === page.url.searchParams.get('raum')) ?? null);
	let etage = $state(untrack(() => verlangt?.etage ?? page.url.searchParams.get('etage')));
	const blatt = $derived(alle.find((b) => b.id === etage) ?? alle[0]);
	const frei = $derived(!!blatt && aenderbar(haus.grundriss, blatt));
	const p = $derived(blatt && frei ? anordnung_aus(blatt) : null);
	/** Der gesicherte Plan dieser Etage. Ohne rät Hus. */
	const plan = $derived(blatt?.schluessel != null ? haus.grundriss!.etagen![blatt.schluessel] : null);

	let angetippt = $state<string | null>(verlangt?.id ?? null);
	let karte = $state<HTMLElement>();
	/** Aus der Liste gewählt, verschwindet sie. Wer mit Tasten oder VoiceOver unterwegs ist, landet in der Karte, die dafür kommt, und nach „Fertig“ wieder auf der Zeile. */
	let aus_liste = false;
	async function aus_der_liste(id: string) {
		[angetippt, aus_liste] = [id, true];
		await tick();
		karte?.focus({ preventScroll: true });
	}
	async function fertig() {
		const id = gewaehlt;
		angetippt = null;
		if (!aus_liste || !id) return;
		aus_liste = false;
		await tick();
		document.querySelector<HTMLElement>(`[data-zimmer="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
	}
	/** Liegt es gerade nicht auf diesem Blatt, etwa nach „Rückgängig“ auf einer anderen Etage, ist auch keins gewählt. */
	const gewaehlt = $derived(angetippt && p?.[angetippt] ? angetippt : null);
	const raum = $derived(haus.raeume.find((r) => r.id === gewaehlt) ?? null);
	const name_von = (id: string) => haus.raeume.find((r) => r.id === id)?.name ?? LEERER_PLATZ;
	const meter = (n: number) => `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0m`;

	/* ---------- Ändern und zurücknehmen ---------- */
	/** `stand`: von wo aus jemand gezogen hat. Beim Tippen gilt, was eben dastand. */
	function aendern(neu: Anordnung, stand: string | undefined, seiten: Seiten = {}) {
		if (!blatt || !p || (neu === p && !Object.keys(seiten).length)) return;
		entwurf.setzen(blatt.id, zu_sichern(blatt, neu, seiten, plan && 'seiten' in plan ? plan.seiten : {}), stand);
	}
	const rueckgaengig = () => (etage = entwurf.zuruecknehmen() ?? etage);
	function wieder_raten() {
		if (!blatt) return;
		angetippt = null;
		entwurf.setzen(blatt.id, null);
	}

	/* ---------- Das gewählte Zimmer ---------- */
	/** Was sein Name oder sein Symbol in Home Assistant verrät. Wählt jemand genau das, gilt weiter das. */
	const erkannt = $derived(raum ? (art_von(raum.name) ?? raum.wohl ?? '') : '');
	const art = $derived(raum ? (haus.grundriss?.arten?.[raum.id] ?? erkannt) : '');
	const andere = $derived(p && gewaehlt ? Object.keys(p).filter((id) => id !== gewaehlt).map((id) => ({ id, name: name_von(id) })).sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })) : []);
	const etagen = $derived(data.alle_etagen.filter((e) => e.art !== 'draussen' || e.id === raum?.etage));
	const ohne_etage = $derived(etagen.some((e) => e.id === blatt?.id && e.rang === OHNE_HOEHE) && etagen.some((e) => e.art === 'haus' && e.id !== blatt?.id));
	async function art_stellen(art: string) {
		if (!raum) return;
		const r = await aktion('/einstellungen/grundriss?/art', { raum: raum.id, art });
		if (!r.ok) hinweis_zeigen({ text: r.fehler }, 5000);
		await neu_laden();
	}
	function auf_etage(wohin: string) {
		if (!raum) return;
		const { id } = raum;
		// Er steht jetzt auf einem anderen Blatt.
		angetippt = null;
		entwurf.umziehen(id, wohin);
	}
	function mass(was: 'breite' | 'tiefe', w: number) {
		if (p && gewaehlt && Number.isFinite(w)) aendern(messen(p, gewaehlt, was, Math.min(20, Math.max(SCHMALSTE, w))), undefined);
	}
	/** Einen leeren Platz: Die daneben rücken nach. */
	function heraus() {
		if (p && gewaehlt) aendern(herausnehmen(p, gewaehlt), undefined);
		angetippt = null;
	}
	/** Kein Bereich in Home Assistant heißt so: Ein Doppelpunkt kommt dort nicht vor. */
	const AUSSEN = ':aussen';
	/** Neben wen es soll. Ein anderes Zimmer fängt von vorn an. */
	let neben = $derived.by((): string => (void gewaehlt, ''));
	/** Je Seite: ob es dort schon liegt, und sonst, was dabei herauskäme. `null`: Dort ist kein Platz. */
	const an_seite = $derived.by(() => {
		if (!p || !gewaehlt || (neben !== AUSSEN && !p[neben])) return null;
		const [davor, id, ziel] = [p, gewaehlt, neben];
		return Object.fromEntries(WAND.map(([s]) => {
			const da = ziel === AUSSEN ? liegt_aussen(davor, id, s) : nachbarn(davor, ziel, s).includes(id);
			return [s, { da, neu: da ? null : ziel === AUSSEN ? aussen(davor, id, s) : daneben(davor, id, ziel, s) }];
		})) as Record<Himmel, { da: boolean; neu: Anordnung | null }>;
	});
	/** „3,4“, „3.40 m“ oder „340“ in Zentimetern. */
	function lesen(s: string): number {
		const n = Number(s.replace(',', '.').replace(/[^\d.]/g, ''));
		return n >= 60 ? n / 100 : n;
	}

	/* ---------- Fenster und Türen ---------- */
	const WAND: [Himmel, string, string][] = [['w', 'links', '←'], ['n', 'oben', '↑'], ['s', 'unten', '↓'], ['o', 'rechts', '→']];
	/** Was in diesem Zimmer an einer Außenwand sitzt, und an welcher es gerade steht. In der Reihenfolge der Geräte, nicht der Wände: Sonst rutschte die Zeile unter dem Finger weg. */
	const oeffnungen = $derived.by(() => {
		const x = raum && blatt?.zimmer.find((z) => z.id === raum.id);
		return (x ? an_der_wand(x) : [])
			.map(({ id, an }) => ({ id, an, rang: haus.geraete[id]?.rang ?? -1, name: id === HAUSTUER ? 'Haustür' : (haus.geraete[id]?.name ?? 'Fenster') }))
			.sort((a, b) => a.rang - b.rang || a.name.localeCompare(b.name, 'de', { numeric: true }) || a.id.localeCompare(b.id));
	});
	const moeglich = $derived(p && raum ? waende_aussen(p, raum.id) : []);
	const versetzen = (id: string, s: Himmel) => p && aendern(p, undefined, { [id]: s });

	/** Vielleicht hat Hus gut geraten. Dann soll „Erste Schritte“ nicht weiter danach fragen. */
	async function stimmt() {
		const r = await aktion('/einstellungen/schritte?/erledigt', { art: 'grundriss' });
		if (!r.ok) hinweis_zeigen({ text: r.fehler }, 5000);
		await neu_laden();
	}

	const heim = $derived(zurueck_nach(verlauf.davor, live.haus));
	const zeigen = (id: string) => {
		[etage, angetippt] = [id, null];
		replaceState(`?etage=${encodeURIComponent(id)}`, page.state);
	};
	const leuchten = $derived(live.haus.leuchten.length);
</script>

<svelte:head><title>Grundriss – Hus</title></svelte:head>

{#snippet zahl(name: string, was: 'breite' | 'tiefe', w: number)}
	<div class="reihe" role="group" aria-label={name}>
		<span class="wort">{name}</span>
		<span class="regler">
			<button type="button" class="stufe" aria-label="{name} zehn Zentimeter weniger" onclick={() => mass(was, Math.round((w - 0.1) * 100) / 100)}><Symbol name="minus" groesse="18px" /></button>
			<input class="meter" type="text" inputmode="decimal" aria-label="{name} in Metern" value={meter(w)} onfocus={(e) => e.currentTarget.select()} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} onchange={(e) => { const n = lesen(e.currentTarget.value); if (n) mass(was, n); e.currentTarget.value = meter(p?.[gewaehlt!]?.[was === 'breite' ? 2 : 3] ?? w); }} />
			<button type="button" class="stufe" aria-label="{name} zehn Zentimeter mehr" onclick={() => mass(was, Math.round((w + 0.1) * 100) / 100)}><Symbol name="plus" groesse="18px" /></button>
		</span>
	</div>
{/snippet}

<Seite titel="Grundriss" zurueck={heim} breit>
	{#snippet rechts()}{#if entwurf.schritte.length}<button type="button" class="kopfknopf" onclick={rueckgaengig}>Rückgängig</button>{/if}{/snippet}
	<Leitungsband {live} />
	{#if blatt}
		<p class="stand">{#if gezeichnet(haus.grundriss, blatt.schluessel)}Diese Etage steht in der Einrichtungsdatei, mit Türen, Fenstern und Möbeln. Ändern lässt sie sich nur dort.{:else if !frei}Hier geht ein Zimmer um die Ecke, das kann die App noch nicht. Ändern lässt sich diese Etage nur in der Einrichtungsdatei.{:else if ohne_etage}Tippe auf ein Zimmer und wähle darunter die Etage.{:else}Hus kennt nur die Namen der Zimmer. Schieb sie dorthin, wo sie sind.{/if}</p>
		<div class="spalten">
			<div class="plan">
				{#if alle.length > 1}
					<div class="etagen"><div class="segmente" role="group" aria-label="Etage" style:--anzahl={alle.length} style:--lang={Math.min(12, Math.max(...alle.map((b) => etage_kurz(b.name, alle.length).length)))}>
						{#each alle as b (b.id)}<button type="button" aria-pressed={blatt === b} onclick={() => zeigen(b.id)}><span>{etage_kurz(b.name, alle.length)}</span></button>{/each}
					</div></div>
				{/if}
				{#key blatt.id}<Planer {blatt} {haus} {p} stand={entwurf.stand(blatt.id)} {gewaehlt} fest={!frei} onwaehlen={(id) => ([angetippt, aus_liste] = [id, false])} onaendern={(neu, stand) => aendern(neu, stand)} />{/key}
				{#if frei && (!ohne_etage || gewaehlt)}
					<p class="fuss">
						{#if ohne_etage && raum}
							Wähle bei „Etage“, wo das Zimmer liegt.
						{:else}
							{gewaehlt ? 'Zieh es auf ein anderes Zimmer: In der Mitte tauschen sie, am Rand liegt es daneben. An den Griffen wandern die Wände.' : 'Tippe auf ein Zimmer, um es zu verschieben oder größer zu machen.'}
						{/if}
					</p>
				{/if}
			</div>

			<div class="rechts">
				{#if gewaehlt && p}
					{@const [, , breit, tief] = p[gewaehlt]}
					{@const name = name_von(gewaehlt)}
					<section class="karte" aria-label={name} tabindex="-1" bind:this={karte}>
						<div class="wer"><b>{name}</b><button type="button" class="kapselknopf" onclick={() => void fertig()}>Fertig</button></div>
						{#if !raum}<p class="fehlt">Im Plan liegt hier ein Raum, den Hus gerade nicht zeigt. Kommt er wieder, steht er wieder da.</p>{/if}
						{@render zahl('Breite', 'breite', breit)}
						{@render zahl('Tiefe', 'tiefe', tief)}
						{#if raum}
							<label class="reihe"><span class="wort">Zimmer</span>
								<select value={art} onchange={(e) => void art_stellen(e.currentTarget.value === erkannt ? '' : e.currentTarget.value)}>
									{#if !ZIMMERARTEN.some(([a]) => a === erkannt)}<option value={erkannt}>{erkannt ? 'wie der Name sagt' : 'was für eins?'}</option>{/if}
									{#each ZIMMERARTEN as [a, wort] (a)}<option value={a}>{wort}</option>{/each}
								</select>
							</label>
							{#if etagen.length > 1}
								<label class="reihe"><span class="wort">Etage</span>
									<select value={raum.etage} onchange={(e) => auf_etage(e.currentTarget.value)}>
										{#each etagen as e (e.id)}<option value={e.id}>{e.name}</option>{/each}
									</select>
								</label>
							{/if}
						{/if}
						{#if andere.length}
							<label class="reihe"><span class="wort">Platz tauschen</span>
								<select value="" onchange={(e) => { const mit = e.currentTarget.value; e.currentTarget.value = ''; if (mit && p && gewaehlt) aendern(tauschen(p, gewaehlt, mit), undefined); }}>
									<option value="">mit …</option>
									{#each andere as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
								</select>
							</label>
							<label class="reihe"><span class="wort">Daneben setzen</span>
								<select bind:value={neben}>
									<option value="">neben …</option>
									{#each andere as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
									<option value={AUSSEN}>außen anbauen</option>
								</select>
							</label>
							{#if an_seite}
								{@const wo = neben === AUSSEN ? 'An welche Seite des Hauses' : `An welche Seite von ${name_von(neben)}`}
								<div class="reihe" role="group" aria-label={wo}>
									<span class="wort">An welche Seite</span>
									<div class="segmente seiten">
										{#each WAND as [s, wort, pfeil] (s)}{@const { da, neu } = an_seite[s]}<button type="button" aria-pressed={da} aria-label={wort} disabled={!da && !neu} onclick={() => neu && aendern(neu, undefined)}>{pfeil}</button>{/each}
									</div>
								</div>
							{/if}
						{/if}
					</section>
					{#if !raum}
						<ul class="liste knoepfe"><li><button type="button" class="zeile knopf zerstoerend" onclick={heraus}>Aus dem Grundriss nehmen</button></li></ul>
					{/if}
					{#if oeffnungen.length}
						<section class="gruppe">
							<Gruppenkopf leise titel="An welcher Wand" />
							<ul class="liste">
								{#each oeffnungen as o (o.id)}
									<li><div class="zeile umbruch"><span class="haupt">{o.name}</span>
										<div class="segmente seiten" role="group" aria-label="{o.name}, Wand">
											{#each WAND as [s, wort, pfeil] (s)}<button type="button" aria-pressed={o.an === s} aria-label={wort} disabled={!moeglich.includes(s)} onclick={() => versetzen(o.id, s)}>{pfeil}</button>{/each}
										</div>
									</div></li>
								{/each}
							</ul>
							<p class="fuss">Oben ist hier oben auf dem Plan. Grau ist, wo ein anderes Zimmer anschließt.</p>
						</section>
					{/if}
				{:else}
					{#if p}
						{@const zimmer = blatt.zimmer.filter((x) => x.raum)}
						<section class="gruppe">
							<Gruppenkopf leise titel={blatt.name} zahl={zimmer.length} worte={['Zimmer', 'Zimmer']} />
							<ul class="liste">
								{#each zimmer as x (x.id)}
									{@const r = p[x.id]}
									<li><button type="button" class="zeile" data-zimmer={x.id} onclick={() => void aus_der_liste(x.id)}><span class="haupt">{x.raum!.name}</span><span class="wert">{meter(r[2]).replace('\u00a0m', '')} × {meter(r[3])}</span></button></li>
								{/each}
							</ul>
						</section>
					{/if}
					<section class="gruppe">
						<ul class="liste">
							{#if leuchten}<li><a class="zeile" href={pfad('/einstellungen/leuchten')}><span class="haupt">Leuchten</span><span class="wert">{leuchten}</span><span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span></a></li>{/if}
							{#if (page.data.schritte as Schritt[] | null)?.some((s) => s.art === 'grundriss')}<li><button type="button" class="zeile knopf" onclick={() => void stimmt()}>Der Grundriss stimmt so</button></li>{/if}
							{#if frei && plan}<li><button type="button" class="zeile knopf zerstoerend" onclick={wieder_raten}>{blatt.name} wieder raten lassen</button></li>{/if}
						</ul>
						{#if frei}<p class="fuss">Innentüren, Treppe und Möbel setzt Hus selbst.</p>{/if}
					</section>
				{/if}
			</div>
		</div>
	{:else}
		<p class="band">Noch gibt es keinen Grundriss. {live.haus.leitung !== 'ja' ? 'Er kommt, sobald Hus mit Home Assistant verbunden ist.' : 'Er kommt, sobald es in Home Assistant Bereiche mit Geräten gibt.'}</p>
	{/if}
</Seite>

<style>
	.segmente {
		margin: 0 0 var(--raum-3);
	}

	.etagen {
		container: etagen / inline-size;
	}

	/* So groß, dass der längste Name hineinpasst, bis zu zwölf Buchstaben wie „Obergeschoss“, aber nie kleiner, als man lesen kann. Was dann nicht passt, endet mit „…“. */
	.etagen button {
		padding-inline: 2px;
		font-size: max(11px, min(var(--unterzeile), calc((100cqi / var(--anzahl) - 10px) / max(1, var(--lang) * 0.575))));
	}

	.etagen span {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.fuss {
		margin: 0;
		padding: var(--raum-2) var(--raum-4) var(--raum-4);
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.karte {
		margin: 0 0 var(--raum-5);
		padding: var(--raum-1) var(--raum-4) 0;
		border-radius: var(--radius);
		background: var(--flaeche);
	}

	.karte:focus {
		outline: none;
	}

	/* Bei großer Schrift rutscht darunter, was nicht mehr daneben passt: erst der Knopf, dann das Maß. */
	.wer,
	.reihe {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px var(--raum-2);
	}

	.wer {
		justify-content: space-between;
		padding: 10px 0;
	}

	.wer b {
		min-width: 0;
		overflow-wrap: anywhere;
		font-size: var(--titel-3);
	}

	.fehlt {
		margin: 0;
		padding: 0 0 10px;
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.reihe {
		min-height: var(--zeile);
		border-top: 0.5px solid var(--linie);
	}

	.wort {
		flex: 1 1 min-content;
		min-width: 0;
	}

	.reihe select {
		min-width: 0;
		max-width: 62%;
		padding: 0;
		border: 0;
		background: none;
		color: var(--akzent);
		font: inherit;
		text-align: right;
		text-overflow: ellipsis;
	}

	.regler {
		display: flex;
		align-items: center;
		gap: var(--raum-2);
		max-width: 100%;
		margin-left: auto;
	}

	.stufe {
		position: relative;
		flex: none;
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: var(--ruhend);
		color: var(--akzent);
		cursor: pointer;
	}

	.stufe::after {
		content: '';
		position: absolute;
		inset: -6px;
	}

	.meter {
		flex: 0 1 5.2em;
		min-width: 0;
		width: 5.2em;
		min-height: var(--treffflaeche);
		padding: 0;
		border: 0;
		background: none;
		color: var(--text);
		font: inherit;
		font-variant-numeric: tabular-nums;
		text-align: center;
	}

	.meter:focus {
		outline: none;
	}

	.meter:focus-visible {
		border-radius: var(--radius-klein);
		box-shadow: inset 0 0 0 2px var(--akzent);
	}

	.seiten {
		flex: 0 0 auto;
		margin: 0;
	}

	.seiten button {
		width: 42px;
		padding: 0;
	}

	.seiten button:disabled {
		color: var(--ruhend-inhalt);
		opacity: 0.45;
	}

	.reihe .seiten {
		margin-left: auto;
	}

	.knoepfe {
		margin: 0 0 var(--raum-5);
	}

	@container style(--ab-ax1: 1px) {
		.reihe {
			padding-block: var(--raum-2);
		}

		.wort {
			flex-basis: 100%;
		}

		.reihe select {
			flex: 1 1 100%;
			max-width: 100%;
			text-align: left;
		}

		.regler,
		.reihe .seiten {
			margin-left: 0;
		}
	}

	.kopfknopf {
		padding: 0;
		border: 0;
		background: none;
		color: var(--akzent);
		font: inherit;
		cursor: pointer;
	}

	@media (min-width: 1000px), (min-width: 560px) and (max-height: 499.98px) {
		.spalten {
			display: grid;
			grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
			gap: var(--raum-5);
			align-items: start;
		}

		.plan {
			position: sticky;
			top: 64px;
		}
	}

	/* Das Telefon quer: Der ganze Plan passt zwischen Kopf und Leiste, unter den Etagen. Sonst ließe sich nichts nach ganz unten ziehen. */
	@media (max-height: 499.98px) {
		.plan {
			--hoechstens: max(200px, 100dvh - 108px);
			top: 52px;
		}

		.plan:has(.etagen) {
			--hoechstens: max(200px, 100dvh - 156px);
		}

		.plan :global(.planer) {
			max-width: calc(var(--hoechstens) * var(--verhaeltnis));
			margin-inline: auto;
		}
	}
</style>
