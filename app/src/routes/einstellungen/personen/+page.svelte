<script lang="ts">
	/** Wer hier wohnt und wer hereindarf, in einer Liste. Einladen steht gleich darunter, mit dem, was die Person dann darf. */
	import { onDestroy } from 'svelte';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import LinkBlatt, { type Link } from '#lib/components/LinkBlatt.svelte';
	import PersonBlatt from '#lib/components/PersonBlatt.svelte';
	import Plakette from '#lib/components/Plakette.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import Unterseite from '#lib/components/Unterseite.svelte';
	import { aktion_bestaetigt } from '#lib/aktion';
	import { ansagen } from '#lib/ansage';
	import { gehoert_dazu, menschen, type Mensch } from '#lib/einstellungen';
	import { geraet_sichern } from '#lib/geraet_sichern';
	import { griff, RUHE_MS } from '#lib/griff';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { live_holen } from '#lib/live.svelte';
	import { klaeren, neu_laden } from '#lib/netz';
	import { oeffnungen } from '#lib/oeffnung';
	import { pfad } from '#lib/pfad';
	import { ROLLEN, type Rolle } from '#lib/rollen';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { datum } from '#lib/zeit';

	let { data } = $props();
	const live = live_holen();

	const alle = $derived(menschen(data));
	const dabei = $derived(alle.filter(gehoert_dazu));
	const andere = $derived(alle.filter((m) => !gehoert_dazu(m)));

	const DARF: Record<Rolle, string> = { alles: 'darf alles', kind: 'Kind', anzeige: 'Bildschirm an der Wand' };
	const neben = (m: Mensch) => {
		const p = m.da && live.haus.geraete[m.da.id];
		return [m.konto ? `${m.ich ? 'Du, ' : ''}${DARF[m.konto.rolle]}` : 'ohne Zugang zu Hus', m.da?.nur_weg ? 'zu Hause nicht gezeigt' : p && !p.weg && p.text].filter(Boolean).join('\u00a0· ');
	};

	let offen_id = $state<string | null>(null);
	const offen = $derived(alle.find((m) => m.id === offen_id) ?? null);
	let link = $state.raw<Link | null>(null);
	let fehler = $state<string | null>(null);
	let sendet = $state(false);
	/** Erst nachfragen, beim zweiten Tipp tun. */
	let sicher = $state<string | null>(null);

	/** Aus der Suche: gleich diese Person. Danach steht nur noch die Seite in der Adresse, sonst ginge das Blatt beim Neuladen wieder auf. Bei „Zurück“ und „Vor“ nennt SvelteKit trotzdem die alte. */
	afterNavigate(({ type }) => {
		if (type === 'popstate') return;
		const id = page.url.searchParams.get('person');
		if (!id) return;
		oeffnen(id);
		replaceState(pfad('/einstellungen/personen'), {});
	});
	const oeffnen = (id: string | null) => ((offen_id = id), (fehler = null));

	const tag = (d: string) => datum(d, { day: 'numeric', month: 'long' });

	/** Eine späte Antwort gehört zu der Person, bei der sie begann (lib/oeffnung.ts). */
	const blatt = oeffnungen();
	$effect(() => blatt.jetzt(offen_id));

	async function tun<T>(was: string, felder: Record<string, string>, danach?: (d: T) => void): Promise<boolean> {
		if (sendet) return false;
		const noch_hier = blatt.diese();
		sendet = true;
		fehler = null;
		sicher = null;
		const r = await aktion_bestaetigt<T>(`/einstellungen?/${was}`, felder);
		unklar = !r.ok && r.unklar ? r.fehler : null;
		sendet = !!unklar;
		if (r.ok) {
			if (noch_hier() && ZU_DANACH.includes(was)) oeffnen(null);
			danach?.(r.daten);
		} else if (offen_id && noch_hier()) fehler = r.fehler || null;
		else if (r.fehler) hinweis_zeigen({ text: r.fehler }, 5000);
		if (unklar) {
			// Vielleicht steht es trotzdem schon in der Liste. Bis die da ist, legt kein zweiter Tipp es noch einmal an.
			await klaeren(() => hier);
			unklar = null;
			sendet = false;
		} else await neu_laden();
		return r.ok;
	}
	/** Warum die Knöpfe ruhen, steht so lange da, auch bei der nächsten Person. */
	let unklar = $state<string | null>(null);
	let hier = true;
	onDestroy(() => (hier = false));

	/** Danach geht das Blatt der Person zu: Sie ist weg, oder es kommt ein Link. Ist inzwischen ein anderes offen, bleibt es, und der Link wartet, bis es zu ist. */
	const ZU_DANACH = ['person_einladen', 'person_passwort', 'person_entfernen'];
	const einladen = (rolle: Rolle) =>
		tun<{ adresse: string; bis: string }>('person_einladen', { rolle }, (d) => {
			if (rolle === 'anzeige') {
				link = { titel: 'Bildschirm an der Wand', adresse: d.adresse, text: `Öffne den Link auf dem Bildschirm und lege dort ein eigenes Konto an. Der Link gilt einmal und bis ${tag(d.bis)}.` };
				return;
			}
			link = { titel: rolle === 'kind' ? 'Einladung für ein Kind' : 'Einladung', adresse: d.adresse, text: `Gilt einmal und bis ${tag(d.bis)}. Wer den Link öffnet, legt damit ein Konto an. Er steht nur jetzt da.` };
		});
	function an_person(was: 'person_rolle' | 'person_passwort' | 'person_passkeys' | 'person_entfernen', felder: Record<string, string> = {}) {
		const m = offen!;
		return tun<{ adresse: string; bis: string; name: string }>(was, { id: m.konto!.id, ...felder }, (d) => {
			if (was === 'person_passwort') link = { titel: 'Neues Passwort', adresse: d.adresse, text: `Für ${d.name}. Gilt einmal und bis ${datum(d.bis, { weekday: 'long', hour: '2-digit', minute: '2-digit' })}\u00a0Uhr. Danach ist ${d.name} auf allen Geräten abgemeldet.` };
			else if (was === 'person_entfernen') ansagen(`${m.name} ist aus Hus entfernt.`);
			else if (was === 'person_passkeys') hinweis_zeigen({ text: `${m.name} ist überall abgemeldet und richtet das Aufschließen neu ein.` }, 5000);
		});
	}
	const mit_nachfrage = (was: string, f: () => unknown) => (sicher === was ? void f() : (sicher = was));
</script>

{#snippet winkel()}<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>{/snippet}

<Unterseite titel="Personen">
	{#if data.wartend.length}
		<section class="gruppe">
			<h2>Möchte herein</h2>
			<ul class="liste">
				{#each data.wartend as p (p.id)}
					<li><div class="zeile mensch"><Plakette anzeigename={p.anzeigename} groesse={40} /><span class="inhalt" {...EIN_SATZ}><span class="haupt">{p.anzeigename}</span><span class="neben">aus Home Assistant</span></span><button type="button" class="kapselknopf" aria-label="Zulassen: {p.anzeigename}" onclick={() => void tun('person_zurueck', { id: p.id }, () => ansagen(`${p.anzeigename} darf herein.`))}>Zulassen</button></div></li>
				{/each}
			</ul>
		</section>
	{/if}

	<section class="gruppe">
		<ul class="liste">
			{#each dabei as m (m.id)}
				<li>
					<button type="button" class="zeile mensch" onclick={() => oeffnen(m.id)}>
						<Plakette anzeigename={m.name} bildUrl={data.gesichter[m.id] ?? null} groesse={40} />
						<span class="inhalt"><span class="haupt">{m.name}</span><span class="neben">{neben(m)}</span></span>
						{@render winkel()}
					</button>
				</li>
			{/each}
		</ul>
	</section>

	<section class="gruppe" id="einladen">
		<h2>Einladen</h2>
		{#if data.link_moeglich}<ul class="liste">
			{#snippet einladung(rolle: Rolle, titel: string)}
				<li>
					<button type="button" class="zeile mensch" aria-disabled={sendet} onclick={() => void einladen(rolle)}>
						<span class="plus"><Symbol name="plus" groesse="20px" /></span>
						<span class="inhalt"><span class="haupt">{titel}</span><span class="neben">{ROLLEN[rolle].text}</span></span>
					</button>
				</li>
			{/snippet}
			{@render einladung('alles', 'Darf alles')}
			{@render einladung('kind', 'Als Kind')}
			{#if data.lokale_anzeige}{@render einladung('anzeige', 'Bildschirm an der Wand')}{/if}
		</ul>{/if}
		<p class="fuss">
			{#if data.link_moeglich}Hus macht daraus einen Link zum Weitergeben. Er gilt einmal und eine Woche lang. {/if}
			{#if data.einlass}{data.einlass}{/if}
			{#if !data.link_moeglich} Für einen Link zum Weitergeben fehlt Hus eine eigene Adresse. In den Optionen der App heißt sie „origin“.{/if}
		</p>
	</section>

	{#if data.einladungen.length}
		<section class="gruppe">
			<h2>Offene Einladungen</h2>
			<ul class="liste">
				{#each data.einladungen as e (e.id)}
					<li><div class="zeile"><span class="inhalt" {...EIN_SATZ}><span class="haupt">Gilt bis {tag(e.bis)}</span><span class="neben">{[e.rolle === 'kind' ? 'als Kind' : DARF[e.rolle], e.von ? `von ${e.von}` : ''].filter(Boolean).join(', ')}</span></span><button type="button" use:griff={{ was: String(sicher === e.id), ruhe: RUHE_MS }} class="rot" aria-live={sendet ? 'off' : 'polite'} onclick={() => mit_nachfrage(e.id, () => tun('einladung_weg', { id: e.id }, () => ansagen('Einladung zurückgezogen.')))}>{sicher === e.id ? 'Wirklich?' : 'Zurückziehen'}</button></div></li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if data.entfernt.length || andere.length}
		<section class="gruppe">
			<h2>Sonst noch</h2>
			<ul class="liste">
				{#each andere as m (m.id)}
					<li><button type="button" class="zeile" onclick={() => oeffnen(m.id)}><span class="inhalt"><span class="haupt">{m.name}</span><span class="neben">aus Home Assistant, in Hus nicht zu sehen</span></span>{@render winkel()}</button></li>
				{/each}
				{#each data.entfernt as p (p.id)}
					<li><div class="zeile"><span class="inhalt" {...EIN_SATZ}><span class="haupt">{p.anzeigename}</span><span class="neben">{p.rolle === 'anzeige' ? 'Bildschirm an der Wand, entfernt' : 'entfernt'}</span></span><button type="button" class="kapselknopf" aria-label="Zurückholen: {p.anzeigename}" onclick={() => void tun('person_zurueck', { id: p.id }, () => ansagen(`${p.anzeigename} ist wieder dabei.`))}>Zurückholen</button></div></li>
				{/each}
			</ul>
		</section>
	{/if}
</Unterseite>

<PersonBlatt mensch={offen} fehler={fehler ?? unklar} {sendet} onschliessen={() => oeffnen(null)} onzeigen={(felder) => geraet_sichern(offen!.da!.id, felder)} ontun={an_person} oneinladen={(rolle) => void einladen(rolle)} />
<LinkBlatt link={offen ? null : link} onschliessen={() => (link = null)} />

<style>
	.zeile .inhalt {
		display: flex;
		flex-direction: column;
		line-height: 1.3;
	}

	button.zeile {
		cursor: pointer;
	}

	.mensch {
		min-height: 60px;
		padding-block: var(--raum-2);
	}

	li:has(> .mensch) {
		--trenner-links: 68px;
	}

	.plus {
		flex: none;
		display: grid;
		place-items: center;
		width: 40px;
		height: 40px;
		border-radius: 50%;
		background: var(--akzent-leise);
		color: var(--akzent);
	}

	.winkel {
		display: inline-flex;
	}

	.rot {
		flex: none;
		min-height: var(--treffflaeche);
		margin-block: calc(-1 * var(--raum-2));
		padding: 0;
		border: 0;
		background: none;
		color: var(--schwere-kritisch);
		cursor: pointer;
	}
</style>
