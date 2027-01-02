<script lang="ts">
	/**
	 * Die Übersicht der Einstellungen: Suche, Konto, vier Bereiche, darunter die Räume in
	 * der Reihenfolge, in der man sie kennt. Am iPhone ist sie die Seite, ab 768 px steht sie
	 * links neben dem Inhalt (routes/einstellungen/+layout.svelte).
	 *
	 * Die Suche geht über alles, auch über das, was Hus nicht zeigt. Ein Gerät öffnet sich
	 * gleich hier: Wer es schließt, steht wieder in seinen Treffern.
	 */
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import GeraetBlatt from './GeraetBlatt.svelte';
	import GeraetZeile from './GeraetZeile.svelte';
	import Gruppenkopf from './Gruppenkopf.svelte';
	import Plakette from './Plakette.svelte';
	import Symbol from './Symbol.svelte';
	import Sortieren from './Sortieren.svelte';
	import { kreuz, suchfeld } from '#lib/eingabe';
	import { eintrag_art, finden, gehoert_dazu, menschen, nach_etage, ohne_art_text, type EinstellungenDaten, type Eintrag } from '#lib/einstellungen';
	import { suche } from '#lib/einstellungen_suche.svelte';
	import { face_id_einrichten } from '#lib/face_id';
	import { geraet_sichern } from '#lib/geraet_sichern';
	import { blaetter } from '#lib/grundriss';
	import { etwas_zu_oeffnen, mit_fernbedienung } from '#lib/haus';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { kurz as leitung_kurz } from '#lib/leitungssatz';
	import { live_holen } from '#lib/live.svelte';
	import { kann_face_id } from '#lib/passkey_holen';
	import { ohne_basis, pfad } from '#lib/pfad';
	import { aenderbar } from '#lib/planer';
	import { darf_oeffnen } from '#lib/rollen';
	import { EIN_SATZ } from '#lib/vorlesen';

	let { data, daneben = false }: { data: EinstellungenDaten; /** Steht links neben dem Inhalt und zeigt, was dort offen ist. */ daneben?: boolean } = $props();

	const live = live_holen();
	const benutzer = $derived(page.data.benutzer as { anzeigename: string; bild: string | null } | null);
	const passkey_wort = $derived(page.data.passkey_wort as string);
	const ort = $derived(decodeURIComponent(ohne_basis(page.url.pathname)));
	const hier = (href: string) => (daneben && (ort === href || (href === '/einstellungen/konto' && ort === '/einstellungen')) ? 'page' : undefined);

	const etagen = $derived(nach_etage(live.haus));
	/** Räume, die Hus nicht zeigt, und was in keinem steht. */
	const abseits = $derived([...data.bereiche.filter((b) => !live.haus.raeume.some((r) => r.id === b.id)).sort((a, b) => a.name.localeCompare(b.name, 'de')), { id: 'ohne', name: 'Ohne Raum' }]);
	const zahl = $derived.by(() => {
		const m = new Map<string, number>();
		for (const g of data.geraete) if (g.sichtbar && g.art !== 'person') m.set(g.raum ?? 'ohne', (m.get(g.raum ?? 'ohne') ?? 0) + 1);
		return m;
	});

	/** Face ID fehlt hier noch, und es gibt etwas zu öffnen: Dann steht es gleich in der Übersicht, danach nie wieder. */
	const face_id_fehlt = $derived(!data.passkeys.some((p) => p.hier) && darf_oeffnen(data.ich.rolle, live.haus.nur_zeigen) && etwas_zu_oeffnen(live.haus));
	let kann = $state(true);
	let laeuft = $state(false);
	onMount(() => void (kann = kann_face_id()));
	async function einrichten() {
		if (laeuft) return;
		laeuft = true;
		const fehler = await face_id_einrichten();
		laeuft = false;
		if (fehler) hinweis_zeigen({ text: fehler }, 5000);
	}
	const personen = $derived(menschen(data).filter((m) => gehoert_dazu(m) && m.konto?.rolle !== 'anzeige').map((m) => m.name));
	/** Steht das ganze Haus in der Einrichtungsdatei, lässt sich hier nur noch an den Leuchten etwas stellen. */
	const plaene = $derived(blaetter(live.haus));
	const im_plan = $derived(plaene.some((b) => aenderbar(live.haus.grundriss, b)));
	const kacheln = $derived([
		im_plan || !plaene.length ? { href: '/einstellungen/grundriss', symbol: 'raeume', text: 'Grundriss', neben: im_plan ? 'Zimmer und Leuchten' : 'noch keiner' } : { href: '/einstellungen/leuchten', symbol: 'licht', text: 'Leuchten', neben: 'im Grundriss' },
		{ href: '/einstellungen/ablaeufe', symbol: data.ablaeufe[0]?.symbol ?? 'mond', text: 'Abläufe', neben: data.ablaeufe.length > 1 ? `${data.ablaeufe.length}\u00a0Abläufe` : (data.ablaeufe[0]?.name ?? 'noch keiner') },
		{ href: '/einstellungen/personen', symbol: 'personen', text: 'Personen', neben: data.wartend.length ? `${data.wartend.length}\u00a0${data.wartend.length === 1 ? 'möchte' : 'möchten'} herein` : personen.length > 2 ? `${personen.length}\u00a0Personen` : personen.join(' und '), wichtig: data.wartend.length > 0 },
		{ href: '/einstellungen/technik', symbol: live.haus.leitung === 'getrennt' ? 'warnung' : 'zahnrad', text: 'Technik', neben: leitung_kurz(live.haus), gestoert: live.haus.leitung === 'getrennt' }
	]);

	/* ---------- Suche ---------- */
	/** Zu welchem Begriff auch steht, was Hus nicht zeigt. */
	let alle_zu = $state<string | null>(null);
	/** Was zu sehen war, als jemand den Begriff eintippte: Nimmt er danach einen Haken weg, bleibt die Zeile unter dem Finger stehen. */
	const zu_sehen = $derived.by(() => {
		void suche.begriff;
		return untrack(() => new Set(data.geraete.filter((g) => g.sichtbar).map((g) => g.id)));
	});
	const fernseher = $derived(live.haus.nur_zeigen.includes('fernseher') ? null : (mit_fernbedienung(live.haus).find((g) => !g.weg)?.id ?? null));
	const treffer = $derived(finden(suche.begriff, data, zu_sehen, { fernseher, im_plan, passkey_wort }));
	const nichts = $derived(!!treffer && !treffer.raeume.length && !treffer.ziele.length && !treffer.geraete.length);
	const alle = $derived(nichts || alle_zu === suche.begriff);
	/** Zeigt Hus etwas, das passt, ist es wohl das. */
	const ohne_art = $derived(treffer && !treffer.geraete.length && treffer.ohne_art.length ? ohne_art_text(treffer.ohne_art) : null);
	/** Für VoiceOver: was unter dem Suchfeld steht. */
	const ansage = $derived.by(() => {
		if (!treffer) return '';
		const n = treffer.raeume.length + treffer.ziele.length + treffer.geraete.length;
		const m = treffer.uebrig.length;
		if (!n && !m) return ohne_art ?? 'Nichts gefunden';
		return [[n ? `${n} Treffer` : '', m ? (m === 1 ? 'ein Gerät, das Hus nicht zeigt' : `${m} Geräte, die Hus nicht zeigt`) : ''].filter(Boolean).join(', dazu '), ohne_art].filter(Boolean).join('. ');
	});
	const symbol_von = (g: Eintrag) => g.eigenes_symbol ?? live.haus.geraete[g.id]?.symbol ?? eintrag_art(g).symbol;
	const raumname = $derived(new Map(data.bereiche.map((b) => [b.id, b.name])));
	let offen = $state.raw<Eintrag | null>(null);
</script>

<div class="suchfeld">
	<Symbol name="suche" groesse="18px" />
	<input type="search" bind:value={suche.begriff} placeholder="Gerät, Raum, Einstellung" aria-label="In den Einstellungen suchen" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="search" use:suchfeld={() => (suche.begriff = '')} />
	{#if suche.begriff}<button type="button" class="leeren" aria-label="Suche leeren" use:kreuz onclick={() => (suche.begriff = '')}><Symbol name="kreuz" groesse="16px" /></button>{/if}
</div>

{#snippet winkel()}{#if !daneben}<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>{/if}{/snippet}

{#snippet geraete(titel: string, l: Eintrag[])}
	<section class="gruppe">
		<ul class="liste">
			{#each l as g (g.id)}
				<GeraetZeile {g} symbol={symbol_von(g)} neben={[eintrag_art(g).eins, raumname.get(g.raum ?? '')].filter(Boolean).join(', ')} onzeigen={(an) => geraet_sichern(g.id, { sichtbar: an ? 'an' : 'aus' })} onoeffnen={() => (offen = g)} />
			{/each}
		</ul>
	</section>
{/snippet}

{#snippet raumzeile(id: string, name: string, neben?: string)}
	{@const n = zahl.get(id) ?? 0}
	<li>
		<a class="zeile raum" href={pfad(`/einstellungen/raeume/${encodeURIComponent(id)}`)} aria-current={hier(`/einstellungen/raeume/${id}`)}>
			<span class="haupt">{name}</span>
			<span class="wert">{neben ?? n}{#if !neben}<span class="nur-vorlesen">{n === 1 ? ' Gerät' : ' Geräte'}</span>{/if}</span>
			{@render winkel()}
		</a>
	</li>
{/snippet}

<p class="nur-vorlesen" role="status">{ansage}</p>
{#if treffer}
	{#if treffer.raeume.length || treffer.ziele.length}
		<section class="gruppe">
			<ul class="liste">
				{#each treffer.raeume as r (r.id)}{@render raumzeile(r.id, r.name)}{/each}
				{#each treffer.ziele as z (z.href + z.text)}
					<li>
						<a class="zeile ziel" href={pfad(z.href)}>
							<span class="sy"><Symbol name={z.symbol} groesse="24px" /></span>
							<span class="inhalt"><span class="haupt">{z.text}</span><span class="neben">{z.wo}</span></span>
							{@render winkel()}
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
	{#if treffer.geraete.length}{@render geraete('Geräte', treffer.geraete)}{/if}
	{#if ohne_art}<p class="band">{ohne_art}</p>{/if}
	{#if treffer.uebrig.length && alle}
		{@render geraete('Nicht zu sehen', treffer.uebrig)}
	{:else if treffer.uebrig.length}
		<ul class="liste"><li><button type="button" class="zeile knopf" onclick={() => (alle_zu = suche.begriff)}>{treffer.uebrig.length}&nbsp;{treffer.uebrig.length === 1 ? 'weiteres' : 'weitere'} aus Home Assistant</button></li></ul>
	{:else if nichts && !ohne_art}
		<p class="band">Nichts gefunden. Hus sucht auch nach dem Namen, den ein Gerät in Home Assistant hat.</p>
	{/if}
{:else}
	<section class="gruppe">
		<ul class="liste">
			<li>
				<a class="zeile konto" href={pfad('/einstellungen/konto')} aria-current={hier('/einstellungen/konto')}>
					<Plakette anzeigename={benutzer?.anzeigename} bildUrl={benutzer?.bild ?? null} groesse={44} />
					<span class="inhalt"><span class="haupt">{benutzer?.anzeigename}</span><span class="neben">{data.mitteilungen.maschinen.length || data.mitteilungen.abwesend.length ? `${passkey_wort}, Mitteilungen, Passwort` : `Passwort, ${passkey_wort}, Abmelden`}</span></span>
					{@render winkel()}
				</a>
			</li>
			{#if face_id_fehlt && kann && data.passkey_geht}
				<li>
					<div class="zeile umbruch"><span class="inhalt" {...EIN_SATZ}><span class="haupt">{passkey_wort}</span><span class="neben">für Schloss und Tor</span></span><button type="button" class="kapselknopf" aria-disabled={laeuft} aria-label="{passkey_wort} einrichten" onclick={() => void einrichten()}>{laeuft ? 'Einen Moment …' : 'Einrichten'}</button></div>
				</li>
			{/if}
		</ul>
	</section>

	<nav class="kacheln" aria-label="Bereiche der Einstellungen">
		{#each kacheln as k (k.href)}
			<a class="kachel" href={pfad(k.href)} aria-current={hier(k.href)}>
				<span class="oben"><Symbol name={k.symbol} groesse="26px" /></span>
				<span class="titel">{k.text}</span>
				<span class="neben" class:wichtig={k.wichtig} class:gestoert={k.gestoert}>{k.neben}</span>
			</a>
		{/each}
	</nav>

	<div class="gruppe"><ul class="liste">
		<li><a class="zeile" href={pfad('/einstellungen/klingel')} aria-current={hier('/einstellungen/klingel')}><span class="haupt">Klingel und Kamera</span>{@render winkel()}</a></li>
		<li><a class="zeile" href={pfad('/einstellungen/maschinen')} aria-current={hier('/einstellungen/maschinen')}><span class="haupt">Maschinen</span>{@render winkel()}</a></li>
		<li><a class="zeile" href={pfad('/einstellungen/bildschirme')} aria-current={hier('/einstellungen/bildschirme')}><span class="haupt">Bildschirme</span>{@render winkel()}</a></li>
	</ul></div>

	{#each etagen as e (e.id)}
		<section class="gruppe">
			<Sortieren id={e.id} titel={e.name} liste={e.raeume} />
			<ul class="liste">{#each e.raeume as r (r.id)}{@render raumzeile(r.id, r.name)}{/each}</ul>
		</section>
	{/each}
	<section class="gruppe">
		<h2>Sonst noch</h2>
		<ul class="liste">{#each abseits as r (r.id)}{@render raumzeile(r.id, r.name, 'ausgeblendet' in r ? (r.ausgeblendet ? 'ausgeblendet' : 'leer') : undefined)}{/each}</ul>
	</section>
{/if}

<GeraetBlatt geraet={offen} daten={data} onschliessen={() => (offen = null)} onsichern={geraet_sichern} />

<style>
	.zeile .inhalt {
		display: flex;
		flex-direction: column;
		line-height: 1.3;
	}

	/* Wie jede Zeile (app.css): Silben erst bei großer Schrift. */
	@container style(--ab-xl: 1px) {
		.kachel {
			hyphens: auto;
		}
	}

	.winkel {
		display: inline-flex;
	}

	.konto {
		min-height: 68px;
	}

	.konto .haupt {
		font-weight: 600;
	}

	.ziel {
		min-height: var(--zeile);
		padding-block: var(--raum-2);
	}

	.sy {
		flex: none;
		display: grid;
		place-items: center;
		width: var(--kaestchen);
		margin-left: -2px;
		color: var(--text-zweit);
	}

	/* Vier gleiche, zwei je Reihe. Passt ihr Name bei großer Schrift nicht mehr hinein, stehen sie untereinander. */
	.kacheln {
		grid-template-columns: repeat(auto-fit, minmax(min(100%, max(6.4em, 50% - var(--raum-2))), 1fr));
		grid-auto-rows: 1fr;
		margin-bottom: var(--raum-5);
	}

	.kachel {
		display: flex;
		flex-direction: column;
		min-height: 92px;
		padding: var(--raum-4);
		border-radius: var(--radius);
		background: var(--flaeche);
		color: var(--text);
		line-height: 1.3;
		text-decoration: none;
		-webkit-tap-highlight-color: transparent;
	}

	.kachel .oben {
		display: flex;
		margin-bottom: auto;
		padding-bottom: var(--raum-2);
		color: var(--akzent);
	}

	.kachel .titel {
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	.kachel .neben {
		font-size: var(--fussnote);
		overflow-wrap: anywhere;
		color: var(--text-zweit);
	}

	.kachel .wichtig {
		color: var(--akzent);
		font-weight: 600;
	}

	.kachel .gestoert {
		color: var(--schwere-warnung);
		font-weight: 600;
	}

	.kachel:active {
		background: var(--flaeche-gedrueckt);
	}

	@media (hover: hover) and (pointer: fine) {
		.kachel:not([aria-current]):hover {
			background: color-mix(in srgb, var(--text) 4%, var(--flaeche));
		}
	}

	/* Was daneben offen ist. */
	[aria-current='page'] {
		background: var(--akzent-leise);
	}

	[aria-current='page'] :is(.haupt, .titel) {
		color: var(--akzent);
		font-weight: 600;
	}
</style>
