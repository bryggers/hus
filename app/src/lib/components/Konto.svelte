<script lang="ts">
	/** Das eigene Konto: Face ID auf diesem Gerät, Passwort, Abmelden. */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { griff, RUHE_MS } from '#lib/griff';
	import { abmelden } from '#lib/abmelden';
	import { aktion_bestaetigt } from '#lib/aktion';
	import { ansagen } from '#lib/ansage';
	import { meldet_sich_etwas, type EinstellungenDaten } from '#lib/einstellungen';
	import { face_id_einrichten } from '#lib/face_id';
	import { neu_laden } from '#lib/netz';
	import { kann_face_id, passkey_holen } from '#lib/passkey_holen';
	import { pfad } from '#lib/pfad';
	import { ROLLEN } from '#lib/rollen';
	import { fest } from '#lib/umbruch';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { datum } from '#lib/zeit';
	import Mitteilungen from './Mitteilungen.svelte';
	import PasswortBlatt from './PasswortBlatt.svelte';
	import Plakette from './Plakette.svelte';
	import Symbol from './Symbol.svelte';

	let { data }: { data: EinstellungenDaten } = $props();

	const benutzer = $derived(page.data.benutzer as { anzeigename: string; benutzername: string; bild: string | null } | null);
	const passkey_wort = $derived(page.data.passkey_wort as string);
	const erwachsen = $derived(data.ich.rolle === 'alles');
	let passwort_offen = $state(false);

	/* ---------- Face ID ---------- */
	let browser_kann = $state(true);
	const kann = $derived(browser_kann && data.passkey_geht);
	let laeuft = $state(false);
	let fehler = $state<string | null>(null);
	let sicher = $state<string | null>(null);
	onMount(() => void (browser_kann = kann_face_id()));
	const hier = $derived(data.passkeys.filter((p) => p.hier));
	/* Ob es geklappt hat, sagt nur die Liste: Wer abbricht, bekommt keine Meldung. */
	let waren: number | null = null;
	$effect(() => {
		const n = data.passkeys.length;
		if (waren !== null && n !== waren) ansagen(n > waren ? `${passkey_wort} eingerichtet.` : `${passkey_wort} entfernt.`);
		waren = n;
	});

	/** `f` gibt zurück, was schiefging. */
	async function mit_passkey(f: () => Promise<string | null>) {
		if (laeuft) return;
		laeuft = true;
		fehler = await f();
		laeuft = false;
		sicher = null;
	}
	const einrichten = () => mit_passkey(face_id_einrichten);
	async function weg(id: string): Promise<string | null> {
		try {
			await (await passkey_holen()).entfernen(id);
			await neu_laden();
			return null;
		} catch (e) {
			return (e as Error).message || null;
		}
	}
	const entfernen = (id: string) => (sicher === id ? mit_passkey(() => weg(id)) : (sicher = id));

	/* ---------- Konto verbinden ---------- */
	let konto_fehler = $state<string | null>(null);
	async function verbinden() {
		const r = await aktion_bestaetigt('/einstellungen?/konto_verbinden');
		if (r.ok) location.href = pfad('/anmelden/oidc?verbinden');
		else konto_fehler = r.fehler || null;
	}

	const tag = (d: Date | string) => datum(d, { day: 'numeric', month: 'long', year: 'numeric' });
</script>

<section class="gruppe">
	<div class="liste">
		<div class="zeile wer">
			<Plakette anzeigename={benutzer?.anzeigename} bildUrl={benutzer?.bild ?? null} groesse={60} />
			<span class="inhalt" {...EIN_SATZ}><span class="gross">{benutzer?.anzeigename}</span><span class="neben">{[data.ich.art, benutzer?.benutzername].filter(Boolean).join('\u00a0· ')}</span></span>
		</div>
	</div>
	{#if !erwachsen}<p class="fuss">Du schaltest {ROLLEN.kind.text}. Den Rest siehst du.</p>{/if}
</section>

{#if erwachsen}
	<section class="gruppe">
		<h2>{passkey_wort} für Schloss und Tor</h2>
		<ul class="liste">
			{#each data.passkeys as p (p.id)}
				<li>
					<div class="zeile">
						<span class="inhalt" {...EIN_SATZ}>
							<span class="haupt">{p.name}</span>
							<span class="neben">{p.hier ? (p.zuletztAm ? `zuletzt benutzt ${tag(p.zuletztAm)}` : `eingerichtet ${tag(p.angelegtAm)}`) : `gilt nur unter ${p.seite}`}</span>
						</span>
						{#if hier.length}<button type="button" use:griff={{ was: String(sicher === p.id), ruhe: RUHE_MS }} class="weg" aria-live="polite" aria-disabled={laeuft} onclick={() => laeuft || void entfernen(p.id)}>{sicher === p.id ? 'Wirklich?' : 'Entfernen'}</button>{/if}
					</div>
				</li>
			{/each}
			<li>
				<button class="zeile knopf" type="button" disabled={!kann} aria-disabled={laeuft} onclick={() => void einrichten()}>{laeuft ? 'Einen Moment …' : hier.length ? 'Weiteres Gerät einrichten' : 'Auf diesem Gerät einrichten'}</button>
			</li>
		</ul>
		{#if fehler}<p class="fuss fehler" role="alert">{fest(fehler)}</p>{:else}<p class="fuss">
			{#if !kann}Hier geht kein {passkey_wort}. {data.im_ingress ? 'Öffne Hus dafür direkt über seine eigene https-Adresse.' : 'Das braucht einen Browser, der Passkeys kann, und eine https-Adresse mit einem Namen. Wie Hus eine bekommt, steht in der Anleitung unter „HTTPS“.'}{:else}Aufschließen und Tor öffnen gehen nur damit. Einmal eingerichtet gilt das auf allen deinen Geräten mit demselben Schlüsselbund oder Passwortmanager.{/if}
		</p>{/if}
	</section>
{/if}

{#if meldet_sich_etwas(data.mitteilungen) || erwachsen}<Mitteilungen {data} {erwachsen} />{/if}

{#if data.ich.verbinden || data.ich.lokal || data.ich.passwort_moeglich}
	<section class="gruppe">
		<h2>Anmelden</h2>
		<ul class="liste">
			{#if data.ich.lokal || data.ich.passwort_moeglich}
				<li><button class="zeile" type="button" onclick={() => (passwort_offen = true)}><span class="haupt">{data.ich.lokal ? 'Passwort ändern' : 'Passwort festlegen'}</span><span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span></button></li>
			{/if}
			{#if data.ich.verbinden}
				<li><button class="zeile" type="button" onclick={() => void verbinden()}><span class="haupt">Auch mit {data.ich.verbinden} anmelden</span><span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span></button></li>
			{/if}
		</ul>
		{#if konto_fehler}<p class="fuss fehler" role="alert">{konto_fehler}</p>{:else if data.ich.anbieter}<p class="fuss">Name und Bild kommen von {data.ich.anbieter}.</p>{/if}
	</section>
{/if}

<section class="gruppe">
	{#if !data.im_ingress}
		<ul class="liste"><li><button class="zeile knopf zerstoerend" type="button" onclick={() => void abmelden()}>Abmelden</button></li></ul>
	{/if}
	<p class="fuss">Hus {data.fassung}&nbsp;· <a class="quelltext" href={data.quelltext} target="_blank" rel="noreferrer">Quelltext</a></p>
</section>

<PasswortBlatt offen={passwort_offen} neues={!data.ich.lokal} im_ingress={data.im_ingress} benutzername={benutzer?.benutzername ?? ''} onschliessen={() => (passwort_offen = false)} ongeaendert={neu_laden} />

<style>
	.zeile .inhalt {
		display: flex;
		flex-direction: column;
		line-height: 1.3;
	}

	.gross {
		font-size: var(--titel-3);
		font-weight: 600;
	}

	button.zeile {
		cursor: pointer;
	}

	.winkel {
		display: inline-flex;
	}

	.gruppe > .fehler {
		color: var(--schwere-kritisch);
	}

	/* 44 px zu treffen, ohne dass die Zeile höher wird. Nach oben nur bis zum Knopf darüber. */
	.quelltext {
		display: inline-block;
		margin-block: -8px -18px;
		padding-block: 8px 18px;
	}

	.weg {
		flex: none;
		min-height: var(--treffflaeche);
		padding: 0;
		border: 0;
		background: none;
		color: var(--schwere-kritisch);
		cursor: pointer;
	}
</style>
