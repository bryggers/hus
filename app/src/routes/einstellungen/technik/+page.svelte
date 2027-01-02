<script lang="ts">
	/**
	 * Was man einmal einrichtet und dann selten braucht, auf einer Seite: die Verbindung zu
	 * Home Assistant, was Hus dort schaltet, wie man sich anmeldet, Schlüssel für Programme und
	 * die Einrichtung als Datei.
	 */
	import { onMount, untrack } from 'svelte';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { griff, RUHE_MS } from '#lib/griff';
	import DateiBlatt from '#lib/components/DateiBlatt.svelte';
	import OidcBlatt from '#lib/components/OidcBlatt.svelte';
	import Schalter from '#lib/components/Schalter.svelte';
	import SchluesselBlatt from '#lib/components/SchluesselBlatt.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import Unterseite from '#lib/components/Unterseite.svelte';
	import VerbindungBlatt from '#lib/components/VerbindungBlatt.svelte';
	import Wahlzeile from '#lib/components/Wahlzeile.svelte';
	import Zeile from '#lib/components/Zeile.svelte';
	import { aktion, aktion_bestaetigt } from '#lib/aktion';
	import { ansagen } from '#lib/ansage';
	import { eingelesen, zu_gross, type Vorschau } from '#lib/geladen';
	import { von_art } from '#lib/haus';
	import { hinweis, hinweis_zeigen } from '#lib/hinweis.svelte';
	import { getrennt, halb } from '#lib/leitungssatz';
	import { live_holen } from '#lib/live.svelte';
	import { neu_laden } from '#lib/netz';
	import { pfad } from '#lib/pfad';
	import { gruppe_text, type Gruppe } from '#lib/rollen';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { datum, zeitpunkt } from '#lib/zeit';

	let { data } = $props();
	const live = live_holen();
	const ungewiss = $derived(von_art(live.haus, 'tor', 'schloss').some((g) => g.vermutet || g.impuls));
	const v = $derived(data.verbindung);
	const z = $derived(data.zugang);
	const HA = '/einstellungen/home-assistant';
	const ANMELDUNG = '/einstellungen/anmeldung';

	let offen = $state<'verbindung' | 'anbieter' | 'schluessel' | null>(null);
	/** Nur sich selbst: Meldet sich ein Blatt erst, wenn schon das nächste offen ist, bleibt das. */
	const zu = (welches: typeof offen) => () => void (offen === welches && (offen = null));
	const ohne_https = (u: string) => u.replace(/^https?:\/\//, '').replace(/\/$/, '');

	/** Etwas ändern. Lehnt der Server es ab, steht unten, warum, und der Schalter springt zurück. */
	async function tun(ziel: string, felder: Record<string, string> = {}): Promise<boolean> {
		const r = await aktion_bestaetigt(ziel, felder);
		if (!r.ok && r.fehler) hinweis_zeigen({ text: r.fehler }, 6000);
		await neu_laden();
		return r.ok;
	}
	const an = (w: boolean) => (w ? 'an' : 'aus');

	/* ---------- Home Assistant ---------- */
	const app = $derived(v.herkunft === 'app');
	/** Von „Mit Home Assistant verbinden“: gleich das Blatt. Danach steht nur noch die Seite in der Adresse, sonst ginge es beim Neuladen wieder auf. */
	afterNavigate(({ type }) => {
		if (type === 'popstate' || !page.url.searchParams.has('verbinden')) return;
		if (!v.url && !app) offen = 'verbindung';
		replaceState(pfad('/einstellungen/technik'), {});
	});
	const leitung = $derived(live.haus.leitung);
	/** Was der Server dazu weiß. Es gehört zu dem Stand, bei dem er es sagte. */
	const grund = $derived(v.leitung === leitung ? v.fehler : null);
	/** Warum sie weg ist, und was dann zu tun ist. */
	const weg = $derived(leitung === 'getrennt' ? getrennt(live.haus.woran, v.herkunft, grund) : null);
	/* Die Leitung steht wieder oder ist weg: Dann stimmt auch der Rest nicht mehr. */
	let vorher: string | null = null;
	$effect(() => {
		const jetzt = `${leitung} ${live.haus.woran}`;
		if (vorher !== null && vorher !== jetzt) void neu_laden();
		vorher = jetzt;
	});
	const stand = $derived(
		leitung === 'ja'
			? grund
				? { symbol: 'warnung', ton: 'ruhig' as const, ...halb(grund) }
				: { symbol: 'erledigt', ton: 'gut' as const, titel: 'Verbunden', neben: v.info ? `${v.info.raeume}\u00a0Räume, ${v.info.geraete}\u00a0Geräte${v.info.seit ? `, seit ${zeitpunkt(v.info.seit, live.jetzt).replace(/^Gestern/, 'gestern')}` : ''}` : '' }
			: leitung === 'startet'
				? { symbol: 'uhr', ton: 'ruhig' as const, titel: 'Home Assistant startet gerade', neben: 'Hus wartet, bis alle Geräte da sind' }
				: weg
					? { symbol: 'warnung', ton: 'warnung' as const, titel: weg.titel, neben: weg.neben }
					: { symbol: 'ohne-netz', ton: 'ruhig' as const, titel: 'Noch nicht verbunden', neben: 'Ohne Home Assistant kennt Hus kein Haus' }
	);
	let stand_davor: string | null = null;
	$effect(() => {
		// Eben verbunden: Das sagt schon der Hinweis unten.
		if (stand_davor !== null && stand_davor !== stand.titel && !(leitung === 'ja' && untrack(() => hinweis.aktuell))) ansagen(leitung === 'startet' ? stand.titel : `Home Assistant: ${stand.titel}`);
		stand_davor = stand.titel;
	});
	let liest = $state(false);
	async function einlesen() {
		if (liest) return;
		liest = true;
		const r = await aktion<{ raeume: number; geraete: number }>(`${HA}?/einlesen`, {});
		liest = false;
		hinweis_zeigen({ text: r.ok ? `Eingelesen: ${r.daten.raeume}\u00a0Räume, ${r.daten.geraete}\u00a0Geräte.` : r.fehler });
		await neu_laden();
	}

	let versucht = $state(false);
	async function erneut() {
		if (versucht) return;
		versucht = true;
		const r = await aktion<{ text: string }>(`${HA}?/erneut`, {});
		versucht = false;
		hinweis_zeigen({ text: r.ok ? r.daten.text : r.fehler });
		await neu_laden();
	}

	/* ---------- Anmeldung ---------- */
	onMount(() => {
		if (!z.eben_verbunden) return;
		hinweis_zeigen({ text: `Dein Konto ist jetzt mit ${z.oidc?.name} verbunden.` }, 5000);
		history.replaceState(history.state, '', pfad('/einstellungen/technik'));
	});
	async function verbinden() {
		if (await tun('/einstellungen?/konto_verbinden')) location.href = pfad('/anmelden/oidc?verbinden');
	}
	let sicher = $state(false);
	/** Dann heißt der Knopf schon wieder wie zuvor, und das liest `aria-live` nicht noch einmal vor. */
	let setzt_zurueck = $state(false);
	async function zuruecksetzen() {
		if (!sicher) return void (sicher = true);
		sicher = false;
		setzt_zurueck = true;
		if (await tun(`${ANMELDUNG}?/zuruecksetzen`)) ansagen('Zurückgesetzt.');
		setzt_zurueck = false;
	}
	const wer = $derived(
		!z.oidc ? '' : z.oidc.gruppen.length || z.oidc.emails.length ? `Neue Konten: ${[...z.oidc.gruppen, ...z.oidc.emails].join(', ')} und Eingeladene.` : z.oidc.anmeldung === 'alle' ? `Neue Konten: alle, die ${z.oidc.name} durchlässt.` : 'Neue Konten nur mit Einladung.'
	);

	/* ---------- Schlüssel ---------- */
	const benutzt = (iso: string | null) => (!iso ? 'noch nie benutzt' : Date.now() - new Date(iso).getTime() < 90 * 60_000 ? 'gerade benutzt' : `zuletzt am ${datum(iso, { day: 'numeric', month: 'long' })}`);

	/* ---------- Als Datei ---------- */
	let datei_feld: HTMLInputElement | undefined = $state();
	let liest_datei = $state(false);
	/** Was die gewählte Datei ändern würde. Geladen wird sie erst im Blatt. */
	let ansicht = $state.raw<{ datei: File; v: Vorschau } | null>(null);
	async function ansehen(e: Event & { currentTarget: HTMLInputElement }) {
		const gewaehlt = e.currentTarget.files?.[0];
		e.currentTarget.value = '';
		if (!gewaehlt || liest_datei) return;
		// Eine riesige erst gar nicht hinschicken.
		const fehler = zu_gross(gewaehlt.size);
		if (fehler) return hinweis_zeigen({ text: fehler }, 6000);
		liest_datei = true;
		const datei = await eingelesen(gewaehlt);
		const r = datei && (await aktion<Vorschau>('/einstellungen/geraete?/ansehen', { datei }));
		liest_datei = false;
		if (!r) hinweis_zeigen({ text: 'Die Datei lässt sich nicht lesen.' }, 6000);
		else if (!r.ok) hinweis_zeigen({ text: r.fehler }, 6000);
		else if (r.daten.anders.length || r.daten.weg.length || r.daten.fremd?.length) ansicht = { datei, v: r.daten };
		else hinweis_zeigen({ text: 'Was in dieser Datei steht, gilt schon alles.' }, 5000);
	}
</script>

{#snippet weiter(titel: string, neben: string | undefined, wert: string | undefined, tippen: () => void, gesperrt = false)}
	<li>
		<button type="button" class="zeile" disabled={gesperrt} onclick={tippen}>
			<span class="inhalt"><span class="haupt">{titel}</span>{#if neben}<span class="neben">{neben}</span>{/if}</span>
			{#if wert}<span class="wert">{wert}</span>{/if}
			<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
		</button>
	</li>
{/snippet}

<Unterseite titel="Technik">
	<section class="gruppe" id="verbindung">
		<h2>Home Assistant</h2>
		<ul class="liste">
			<li style:--trenner-links="56px">
				<div class="zeile umbruch stand" class:lang={!!grund}>
					<span class="sy {stand.ton}"><Symbol name={stand.symbol} gefuellt groesse="26px" /></span>
					<span class="inhalt" {...EIN_SATZ}><span class="haupt">{stand.titel}</span><span class="neben">{stand.neben}</span></span>
					{#if leitung === 'ja'}<button type="button" class="kapselknopf" aria-disabled={liest} onclick={() => void einlesen()}>{liest ? 'Liest …' : 'Neu lesen'}</button>
					{:else if weg}<button type="button" class="kapselknopf" aria-disabled={versucht} onclick={() => void erneut()}>{versucht ? 'Einen Moment …' : 'Erneut versuchen'}</button>{/if}
				</div>
			</li>
			{#if !app}
				<li><a class="zeile knopf" href={pfad('/home-assistant')}>Integration einrichten</a></li>
				{@render weiter('Adresse und Token', v.url ? ohne_https(v.url) : 'noch nichts eingetragen', undefined, () => (offen = 'verbindung'))}
			{/if}
			{#each v.schluessel.filter((s) => s.freigaben) as s (s.id)}
				<li><a class="zeile knopf" href={pfad('/home-assistant?zugang=' + s.id)}>Freigaben · {s.name} ({s.anfang}…)</a></li>
			{/each}
			{#if v.wetter.alle.length}<Wahlzeile text="Wetter" wert={v.wetter.gewaehlt} von_selbst={v.wetter.von_selbst} gruppen={[{ l: v.wetter.alle }]} onwaehlen={(entity) => tun(`${HA}?/wetter`, { entity })} />{/if}
		</ul>
		<p class="fuss">
			{#if weg?.fuss}{weg.fuss}
			{:else if v.info?.admin && !app}Hus ist dort als „{v.info.benutzer}“ mit Administratorrechten angemeldet, die braucht es nicht.
			{:else if app}Hus läuft als App in Home Assistant und verbindet sich von selbst.
			{:else if v.nurLesen}Hus darf nur anzeigen. Den Zugriff änderst du in Home Assistant bei der Integration „Hus“.
			{:else if v.herkunft === 'integration'}Die Integration in Home Assistant erlaubt Hus, Geräte anzuzeigen und zu steuern.
			{:else if v.herkunft === 'umgebung'}Adresse und Token stehen auf dem Server. Was du hier einträgst, geht vor.
			{:else}Neues in Home Assistant liest Hus von selbst, meist nach ein paar Sekunden.{/if}
		</p>
	</section>

	{#if v.darf.length}
		<section class="gruppe" id="darf">
			<h2>Was Hus schaltet</h2>
			<ul class="liste">
				{#each v.darf as g (g.id)}
					<li><Schalter text={g.name} neben={gruppe_text(g.id as Gruppe, ungewiss, data.passkey_wort)} checked={g.an && v.schaltet} disabled={!v.schaltet} onchange={(w) => tun(`${HA}?/darf`, { gruppe: g.id, an: an(w) })} /></li>
				{/each}
			</ul>
			<p class="fuss">{v.schaltet ? 'Aus heißt: Hus zeigt es an, schaltet es aber für niemanden. Licht, Rollläden und Szenen gehen immer.' : v.nurLesen ? 'Die Verbindung zu Home Assistant erlaubt nur das Anzeigen.' : 'Auf diesem Server ist Schalten ganz ausgestellt (SCHALTEN=aus).'}</p>
		</section>
	{/if}

	<section class="gruppe" id="anmeldung">
		<h2>Anmeldung</h2>
		<ul class="liste">
			{#if z.im_ingress}<Zeile symbol="erledigt" gefuellt ton="gut" titel="Home Assistant" neben="Wer dort angemeldet ist, ist es auch hier" />{/if}
			<li><Schalter text="Mit Passwort" neben={z.lokal_fest ? 'auf dem Server fest eingeschaltet' : 'nur in Hus'} checked={z.lokal} disabled={z.lokal_fest || (!z.oidc && z.lokal)} onchange={(w) => tun(`${ANMELDUNG}?/lokal`, { an: an(w) })} /></li>
			{@render weiter('Über einen Anbieter', z.oidc ? ohne_https(z.oidc.issuer) : 'Authentik, Keycloak und andere (OpenID Connect)', z.oidc?.name, () => (offen = 'anbieter'), !z.rueckruf)}
			{#if z.oidc && !z.im_ingress && !z.verbunden}<li><button type="button" class="zeile knopf" onclick={() => void verbinden()}>Dein Konto mit {z.oidc.name} verbinden</button></li>{/if}
			{#if z.eigene && z.umgebung}<li><button type="button" use:griff={{ was: String(sicher), ruhe: RUHE_MS }} class="zeile knopf zerstoerend" aria-live={setzt_zurueck ? 'off' : 'polite'} onclick={() => void zuruecksetzen()}>{sicher ? 'Wirklich zurücksetzen?' : 'Zurück zu den Werten des Servers'}</button></li>{/if}
		</ul>
		<p class="fuss">
			{#if !z.rueckruf}Ein Anbieter braucht eine eigene Adresse für Hus. In den Optionen der App heißt sie „origin“.
			{:else if z.oidc && !z.verbunden}Erst wenn dein Konto verbunden ist, lässt sich „Mit Passwort“ ausschalten. Sonst stündest du selbst vor der Tür.
			{:else if z.oidc && z.lokal && z.nur_passwort.length}{z.nur_passwort.join(' und ')} {z.nur_passwort.length === 1 ? 'kommt' : 'kommen'} bisher nur mit Passwort herein. Schaltest du es aus, ist damit keine neue Anmeldung mehr möglich.
			{:else if z.oidc}{wer}{#if !z.eigene} Das steht auf dem Server, was du hier änderst, geht vor.{/if}
			{:else}Mit einem Anbieter meldet ihr euch in Hus so an wie in euren anderen Apps.{/if}
		</p>
	</section>

	<section class="gruppe" id="programme">
		<h2>Schlüssel für Programme</h2>
		<ul class="liste">
			{#if v.schluessel.some((s) => !s.freigaben)}
				<li><Schalter text="Sagen, wer es war" neben="Nur für Programme ohne eigene Freigaben" checked={v.namen} onchange={(w) => tun(`${HA}?/namen`, { an: an(w) })} /></li>
			{/if}
			{#each v.schluessel as s (s.id)}{@render weiter(s.name, `${s.freigaben ? 'eigene Freigaben' : s.bereich === 'lesen' ? 'nur lesen' : 'schalten und lesen'}, ${benutzt(s.zuletztBenutztAm)}`, undefined, () => (offen = 'schluessel'))}{/each}
			<li><button type="button" class="zeile knopf" onclick={() => (offen = 'schluessel')}>Schlüssel anlegen …</button></li>
		</ul>
		<p class="fuss">Für die Integration in Home Assistant und eigene Skripte. Schloss und Tor öffnet damit niemand.</p>
	</section>

	<section class="gruppe" id="datei">
		<h2>Einrichtung als Datei</h2>
		<ul class="liste">
			<li><a class="zeile knopf" href={pfad('/einstellungen/einrichtung')} download data-sveltekit-reload>Sichern</a></li>
			<li><button type="button" class="zeile knopf" aria-disabled={liest_datei} onclick={() => liest_datei || datei_feld?.click()}>{liest_datei ? 'Liest …' : 'Laden …'}</button></li>
		</ul>
		<p class="fuss">Räume, Namen und Abläufe, ohne Zugangsdaten. Eine Datei ergänzt, was schon da ist. Was sich damit ändert, siehst du vorher.</p>
		<input type="file" accept="application/json,.json" hidden bind:this={datei_feld} onchange={ansehen} />
	</section>
</Unterseite>

<VerbindungBlatt offen={offen === 'verbindung'} url={v.url} abgelehnt={live.haus.woran === 'token'} onschliessen={zu('verbindung')} ongeaendert={neu_laden} />
<OidcBlatt offen={offen === 'anbieter'} oidc={z.oidc} rueckruf={z.rueckruf} onschliessen={zu('anbieter')} ongeaendert={neu_laden} />
<SchluesselBlatt offen={offen === 'schluessel'} schluessel={v.schluessel} adresse={v.adresse} onschliessen={zu('schluessel')} ongeaendert={neu_laden} />
<DateiBlatt {ansicht} onschliessen={() => (ansicht = null)} />

<style>
	.inhalt {
		display: flex;
		flex-direction: column;
		line-height: 1.3;
	}

	button.zeile {
		cursor: pointer;
	}

	/* So hoch und eingerückt wie Zeile.svelte. */
	.zeile.stand {
		min-height: 60px;
		margin: 0;
		padding: var(--raum-2) var(--raum-4) var(--raum-2) 14px;
		font-size: inherit;
		color: inherit;
	}

	/* Mit dem Grund sind es ein paar Sätze. Neben einem Knopf stünden sie am iPhone Wort für Wort untereinander. */
	.zeile.stand.lang > .inhalt {
		flex-basis: 14em;
	}

	.sy {
		flex: none;
		display: grid;
		place-items: center;
		width: 30px;
		color: var(--text-zweit);
	}

	.sy.gut {
		color: var(--schwere-behoben);
	}

	.sy.warnung {
		color: var(--schwere-kritisch);
	}

	.winkel {
		display: inline-flex;
	}

	/* Aus der Suche angesprungen: nicht unter die Titelleiste. */
	section {
		scroll-margin-top: calc(var(--rand-oben) + var(--treffflaeche) + var(--raum-3));
	}
</style>
