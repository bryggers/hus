<script lang="ts">
	/** Ein Raum: oben sein Stück vom Grundriss, darunter das Licht als Schieber, seine Kamera, Rollläden als Front, Markisen, dann Heizung, Fernseher, Fenster und Türen. */
	import Beregnung from '#lib/components/Beregnung.svelte';
	import Bearbeiten from '#lib/components/Bearbeiten.svelte';
	import HomePod from '#lib/components/HomePod.svelte';
	import Fernseher from '#lib/components/Fernseher.svelte';
	import Eckenblatt from '#lib/components/Eckenblatt.svelte';
	import Eckkachel from '#lib/components/Eckkachel.svelte';
	import Farbpunkt from '#lib/components/Farbpunkt.svelte';
	import Handgriffe from '#lib/components/Handgriffe.svelte';
	import Leitungsband from '#lib/components/Leitungsband.svelte';
	import Nebenan from '#lib/components/Nebenan.svelte';
	import Oeffnung from '#lib/components/Oeffnung.svelte';
	import Raumkameras from '#lib/components/Raumkameras.svelte';
	import Raumplan from '#lib/components/Raumplan.svelte';
	import Reglerkachel from '#lib/components/Reglerkachel.svelte';
	import { ueberschrift } from '#lib/behang';
	import Rolllaeden from '#lib/components/Rolllaeden.svelte';
	import Schalterzeile from '#lib/components/Schalterzeile.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Szenen from '#lib/components/Szenen.svelte';
	import Teile from '#lib/components/Teile.svelte';
	import Thermostat from '#lib/components/Thermostat.svelte';
	import WasWar from '#lib/components/WasWar.svelte';
	import Zeile from '#lib/components/Zeile.svelte';
	import { ansagen } from '#lib/ansage';
	import { griff, RUHE_MS } from '#lib/griff';
	import { handgriffe, heizkoerper_an } from '#lib/handgriffe';
	import { spuerbar } from '#lib/haptik';
	import { auffaellig, im_raum, licht_text, lichter_an } from '#lib/haus';
	import { grad } from '#lib/hausbild';
	import { markise_text, maschine_text, mit_stand, type Teil } from '#lib/jetzt';
	import { lichtgriff } from '#lib/lichtgriff';
	import { live_holen } from '#lib/live.svelte';
	import { im_raum_text, maeher_pfad } from '#lib/maeher';
	import { anschlagende, im_raum_text as melder_text, mit_seit } from '#lib/melder';
	import { gruppen, kann_farbe, lampen_der_ecke, punkt_css, raumlicht, stand, weissbereich, type Ecke, type Regler } from '#lib/raumlicht';
	import { darf_kameras, darf_schalten, darf_was_war } from '#lib/rollen';
	import { im_raum_text as sauger_text, sauger_pfad } from '#lib/sauger';
	import { ohne_doppelte, sortiert } from '#lib/tueren';
	import { verlauf } from '#lib/verlauf.svelte';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { geraet_pfad } from '#lib/was_war';

	let { data } = $props();
	const live = live_holen();
	const h = $derived(live.haus);
	const raum = $derived(h.raeume.find((r) => r.id === data.id));
	const rolle = $derived(data.benutzer?.rolle ?? 'kind');
	const da = (...arten: Parameters<typeof im_raum>[2][]) => im_raum(h, data.id, ...arten);

	const lampen = $derived(da('licht'));
	const an = $derived(lichter_an(h, data.id).length);
	const licht = $derived(raumlicht(h, data.id));
	const kacheln = $derived(licht.ecken.length + licht.regler.length);
	/** „Alle aus“ meint alles in diesem Raum. Steht hier auch eine Lampe von nebenan, stimmte das nicht. */
	const nur_hier = $derived([...licht.ecken.flatMap(lampen_der_ecke), ...licht.regler.flatMap((r) => r.lampen)].every((g) => g.raum === data.id));
	const rolllaeden = $derived(da('rollladen'));
	const markisen = $derived(da('markise'));
	const klima = $derived(da('klima'));
	const heizt_nur = $derived(!klima.some((g) => g.kann_kuehlen));
	/** Heizkörper schaltet man selten aus, und dann alle im Raum. Der Knopf dafür steht über ihnen wie „Alle aus“ über dem Licht. */
	const heizkoerper = $derived(darf_schalten(rolle, 'klima', h.nur_zeigen) ? heizkoerper_an(klima) : []);
	const heizung_aus = $derived(!heizt_nur ? 'Heizung ausschalten' : heizkoerper.length > 1 ? 'Alle ausschalten' : 'Ausschalten');
	const musik = $derived(da('homepod'));
	const tv = $derived(da('tv'));
	const szenen = $derived(da('szene'));
	const zugaenge = $derived(sortiert(ohne_doppelte(h, da('tor', 'schloss', 'oeffnung'))));
	const schalter = $derived(da('schalter').filter((g) => !g.zweck));
	const maschinen = $derived(da('maschine'));
	const maeher = $derived(da('maeher'));
	const sauger = $derived(da('sauger'));
	const ventile = $derived(da('ventil'));
	const kameras = $derived(darf_kameras(rolle) ? da('kamera') : []);

	/** Unter „Was war?“ steht jedes Gerät, in der Reihenfolge der Seite. */
	const nachzusehen = $derived(darf_was_war(rolle) ? [...rolllaeden, ...markisen, ...lampen, ...zugaenge, ...maschinen, ...schalter] : []);

	const satz = $derived.by<Teil[]>(() => {
		if (!raum) return [];
		const l: Teil[] = anschlagende(h).filter((g) => g.raum === data.id).map((g) => ({ text: `${mit_seit(g, live.jetzt, melder_text(g))}. `, art: 'alarm' }));
		const klar = [raum.temperatur !== null ? grad(raum.temperatur) : '', raum.feuchte !== null ? `${Math.round(raum.feuchte)}\u00a0% Feuchte` : '', licht_text(lampen)].filter(Boolean).join(', ');
		if (klar) l.push({ text: `${klar.charAt(0).toUpperCase()}${klar.slice(1)}. ` });
		const auf = auffaellig(h).filter((g) => g.raum === data.id);
		if (auf.length) l.push({ text: auf.length <= 2 ? `${auf.map((g) => (g.lang === g.name ? mit_stand(g) : `${g.name} ${g.stand}`)).join(', ')}.` : `${auf.length} offen.`, art: 'offen' });
		return l;
	});

	/* ---------- Das Blatt einer Ecke ---------- */
	let offen = $state<string | null>(null);
	let wahl = $state<string | null>(null);
	const bunt = (r: Regler) => kann_farbe(r) || !!weissbereich(r);
	/** Was in keiner Ecke steht, hat zusammen auch ein Blatt, wenn sich davon etwas färben lässt: So färbt man eine Lampe nach der anderen. */
	const uebrige = $derived<Ecke[]>(licht.regler.some(bunt) ? [{ id: `ecke:${data.id}`, name: 'Licht', regler: licht.regler }] : []);
	const blaetter = $derived([...licht.ecken, ...uebrige]);
	const ecke = $derived(blaetter.find((e) => e.id === offen) ?? null);
	const gewaehlt = $derived(ecke?.regler.find((r) => r.id === wahl));
	let plan: ReturnType<typeof Raumplan> | undefined = $state();
	/** Mit einer Lampe, an der sich etwas färben lässt, am liebsten einer, die brennt: So stehen die Bänder gleich da. */
	function oeffnen(e: Ecke) {
		const l = e.regler.filter((r) => !r.weg && bunt(r));
		wahl = (l.find((r) => stand([r.lampen])) ?? l[0] ?? e.regler[0]).id;
		offen = e.id;
	}
	/** Mit genau dieser, vom Punkt in ihrer Kachel aus. */
	const faerben = (r: Regler) => ((wahl = r.id), (offen = uebrige[0].id));
	/** Ein Tipp auf eine Lampe im Plan wählt sie aus, auch wenn sie in einer anderen Ecke hängt. Gehört sie zu keiner, bleibt alles, wie es ist. */
	function im_plan(tipp: MouseEvent): boolean {
		const id = plan?.lampe_bei(tipp);
		if (!id) return false;
		const e = blaetter.find((x) => lampen_der_ecke(x).some((g) => g.id === id));
		if (!e) return true;
		offen = e.id;
		wahl = e.regler.find((r) => r.lampen.some((g) => g.id === id))!.id;
		return true;
	}

	async function alle_lampen() {
		const [name, zu] = [raum?.name, an > 0];
		// Ein Tipp auf eine Ecke bringt danach nur, was dort brannte.
		if (zu) for (const { id, l } of [...licht.ecken.map((e) => ({ id: e.id, l: gruppen(e) })), ...licht.regler.map((r) => ({ id: r.id, l: [r.lampen] }))]) lichtgriff(() => id, () => l, live).merken();
		// Nach „Alle aus“ sagt es der Hinweis unten, mit „Rückgängig“.
		if ((await live.tun({ id: `raum:${data.id}`, was: zu ? 'licht_aus' : 'licht_an' })) && !zu) ansagen(`Licht an: ${name}`);
	}

	/** Zurück dorthin, wo man herkam: Grundriss, Türen oder die Liste. */
	const zurueck = $derived(verlauf.davor?.startsWith('/raeume') === false && /^\/(jetzt|tueren)/.test(verlauf.davor) ? (verlauf.davor.startsWith('/jetzt') ? { href: '/jetzt', text: 'Jetzt' } : { href: '/tueren', text: 'Türen' }) : { href: '/raeume', text: 'Räume' });
</script>

<svelte:head><title>{raum?.name ?? 'Raum'} – Hus</title></svelte:head>

<Seite titel={raum?.name ?? 'Raum'} {zurueck}>
	{#snippet rechts()}{#if rolle === 'alles' && raum}<Bearbeiten href="/einstellungen/raeume/{encodeURIComponent(data.id)}" was={raum.name} />{/if}{/snippet}
	<Leitungsband {live} />
	{#if satz.length}<p class="stand" {...EIN_SATZ}><Teile teile={satz} zugang /></p>{/if}
	<Raumplan bind:this={plan} raum={data.id} {live} mit_kameras={darf_kameras(rolle)} wahl={gewaehlt && { ids: gewaehlt.lampen.map((g) => g.id), farbe: punkt_css(gewaehlt) ?? '' }} />

	{#if kacheln}
		<section class="gruppe" class:dicht={licht.nebenan.length}>
			<div class="kopf">
				<h2>Licht</h2>
				{#if licht.ecken.length || licht.regler.some((r) => r.dimmbar)}<span class="anzahl" aria-hidden="true">zum Dimmen wischen</span>{/if}
				{#if kacheln > 1 && nur_hier}
					<button type="button" use:spuerbar use:griff={{ was: an ? 'aus' : 'an', ruhe: RUHE_MS }} class="mehr" aria-label={an ? 'Alle aus' : 'Alle an'} onclick={() => void alle_lampen()}>{an ? 'Alle aus' : 'An'}</button>
				{/if}
			</div>
			{#if licht.ecken.length}<div class="ecken">{#each licht.ecken as e (e.id)}<Eckkachel {e} {live} oeffnen={() => oeffnen(e)} />{/each}</div>{/if}
			{#if licht.regler.length}<div class="kacheln" class:allein={kacheln === 1}>{#each licht.regler as r (r.id)}
					{@const punkt = punkt_css(r)}
					{#if punkt === null}<Reglerkachel {r} {live} />
					{:else}<div class="mit-punkt"><Reglerkachel {r} {live}>{#snippet rechts()}<Farbpunkt css={punkt} name={r.name} onclick={() => faerben(r)} />{/snippet}</Reglerkachel></div>{/if}
				{/each}</div>{/if}
		</section>
	{/if}
	{#if blaetter.length}<Eckenblatt {ecke} bind:wahl {live} daneben={im_plan} frei={() => plan?.platz_da()} onschliessen={() => (offen = null)} />{/if}
	{#if licht.nebenan.length}<Nebenan {h} hier={data.id} l={licht.nebenan} {live} />{/if}

	{#if musik.length}
		<section class="gruppe" id="musik">
			<h2 class="kopf">Musik</h2>
			<ul class="liste">
				{#each musik as g (g.id)}<HomePod {g} {live} {rolle} im_raum />{/each}
			</ul>
		</section>
	{/if}

	{#if kameras.length}<Raumkameras l={kameras} {live} {rolle} />{/if}

	{#if rolllaeden.length}
		<section class="gruppe">
			<h2 class="kopf">{ueberschrift(rolllaeden)}</h2>
			<Rolllaeden l={rolllaeden} raum={data.id} {live} />
		</section>
	{/if}

	{#if markisen.length}
		<section class="gruppe">
			<h2 class="kopf">{markisen.length === 1 ? 'Markise' : 'Markisen'}</h2>
			<ul class="liste">
				{#each markisen as g (g.id)}
					<Zeile symbol="markise" titel={g.name} neben={markise_text(g)} href={darf_was_war(rolle) ? geraet_pfad(g.id) : undefined} winkel={false} vorladen={false}>
						{#snippet rechts()}<Handgriffe {g} l={handgriffe(g, { darf: darf_schalten(rolle, 'markise', h.nur_zeigen), darf_auf: false })} {live} />{/snippet}
					</Zeile>
				{/each}
			</ul>
		</section>
	{/if}

	<Szenen l={szenen} {live} />

	{#if tv.length}
		<section class="gruppe">
			<h2 class="kopf">Fernseher</h2>
			<ul class="liste">
				{#each tv as g (g.id)}<Fernseher {g} {live} name={g.name} bedienbar={darf_schalten(rolle, 'tv', h.nur_zeigen)} neben_apple={tv.some((x) => !x.ohne_fernbedienung)} />{/each}
			</ul>
		</section>
	{/if}

	{#if klima.length}
		<section class="gruppe">
			<div class="kopf">
				<h2>{heizt_nur ? 'Heizung' : 'Klima'}</h2>
				{#if heizkoerper.length}
					<button type="button" use:spuerbar use:griff={'aus'} class="mehr" aria-label={heizt_nur ? `${heizung_aus}: Heizung` : undefined} onclick={() => heizkoerper.forEach((g) => void live.tun({ id: g.id, was: 'aus' }))}>{heizung_aus}</button>
				{/if}
			</div>
			<ul class="liste">
				{#each klima as g (g.id)}<Thermostat {g} {live} fest={!darf_schalten(rolle, 'klima', h.nur_zeigen)} />{/each}
			</ul>
		</section>
	{/if}

	{#if zugaenge.length}
		<section class="gruppe">
			<h2 class="kopf">Fenster und Türen</h2>
			<ul class="liste">
				{#each zugaenge as g (g.id)}<Oeffnung {g} {live} {rolle} name={g.name} />{/each}
			</ul>
		</section>
	{/if}

	{#if ventile.length}<Beregnung l={ventile} {live} {rolle} />{/if}

	{#if schalter.length || maschinen.length || maeher.length || sauger.length}
		<section class="gruppe">
			<h2 class="kopf">Geräte</h2>
			<ul class="liste">
				{#each maschinen as g (g.id)}
					<Zeile symbol={g.symbol} ton={!g.an ? 'ruhig' : g.symbol === 'usv' ? 'warnung' : 'akzent'} titel={g.name} neben={maschine_text(g, live.jetzt)} href={darf_was_war(rolle) ? geraet_pfad(g.id) : undefined} vorladen={false} />
				{/each}
				{#each maeher as g (g.id)}
					<Zeile symbol={g.symbol} ton={g.stoerung ? 'offen' : g.macht === 'maeht' && !g.weg ? 'akzent' : 'ruhig'} titel={g.name} neben={im_raum_text(g, live.jetzt)} href={maeher_pfad(g.id)} />
				{/each}
				{#each sauger as g (g.id)}
					<Zeile symbol={g.symbol} ton={g.weg ? 'ruhig' : g.stoerung ? 'offen' : g.macht === 'saugt' ? 'akzent' : 'ruhig'} titel={g.name} neben={sauger_text(g, live.jetzt)} href={sauger_pfad(g.id)} />
				{/each}
				{#each schalter as g (g.id)}<Schalterzeile {g} {live} {rolle} />{/each}
			</ul>
		</section>
	{/if}

	{#if nachzusehen.length}
		<section class="gruppe">
			<ul class="liste"><WasWar l={nachzusehen} wo={data.id} /></ul>
		</section>
	{/if}

	{#if raum && !lampen.length && !rolllaeden.length && !markisen.length && !klima.length && !zugaenge.length && !tv.length && !schalter.length && !maschinen.length && !maeher.length && !sauger.length && !musik.length && !ventile.length && !kameras.length}
		<p class="band">Hier gibt es nichts zu schalten.</p>
	{/if}
</Seite>

<style>
	/* Immer zwei nebeneinander, wie die Ecken im Raum liegen. */
	.ecken {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--raum-2);
	}

	/* Bei sehr großer Schrift passt kein Name mehr daneben. */
	@container style(--ab-ax1: 1px) {
		.ecken {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	.ecken + .kacheln {
		margin-top: var(--raum-2);
	}

	.mit-punkt {
		--schieber-rechts: 36px;
		position: relative;
		display: grid;
	}

	/* Darunter steht, was nebenan brennt. Am iPhone passt es so gerade noch über die Leiste und ihren unscharfen Rand. */
	.dicht {
		margin-top: -6px;
		margin-bottom: var(--raum-3);
	}

	/* Solange das Blatt offen ist, gilt ein Tipp nur ihm und dem Plan. Was daneben noch zu sehen ist, sieht deshalb auch so aus. */
	:global(main:has(> .raumplan) > .gruppe) {
		transition: opacity 0.25s ease;
	}

	:global(main:has(> dialog[data-offen]) > .gruppe) {
		opacity: 0.35;
	}

	/* Ein einziger Regler für den ganzen Raum darf so breit sein wie der Plan. */
	.allein {
		grid-template-columns: 1fr;
	}
</style>
