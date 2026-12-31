<script lang="ts">
	/**
	 * Ein Gerät: Name, Raum, ob es zu sehen ist, und was nur bei seiner Art zählt. Dasselbe
	 * Blatt überall, wo ein Gerät in einer Liste steht: im Raum und in der Suche. Was Türen
	 * betrifft oder etwas freischaltet, fragt beim Sichern nach (lib/aktion.ts).
	 */
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { MELDETAGE, NACH_TAGEN } from '#lib/kontakt';
	import { RADIUS } from '#lib/musik';
	import type { Punkt } from '#lib/flaechen';
	import Musikplatz from './Musikplatz.svelte';
	import Antriebswahl from './Antriebswahl.svelte';
	import Tuerwahl from './Tuerwahl.svelte';
	import Formblatt from './Formblatt.svelte';
	import Schalter from './Schalter.svelte';
	import Symbol from './Symbol.svelte';
	import Symbolwahl from './Symbolwahl.svelte';
	import { MASCHINEN, mit_schalter } from '#lib/maschinen';
	import { geraetesymbole } from '#lib/geraetesymbole';
	import { BEHAENGE } from '#lib/behang';
	import { antrieb_stimmt, antrieb_text, antrieb_wert, antriebsart, antrieb_felder, TORKONTAKT, gewaehlter_behang, eintrag_art, tuer_wert, type EinstellungenDaten, type Eintrag } from '#lib/einstellungen';
	import { reichweite_text, von_selbst, zeichen_name, type Reichweite } from '#lib/ablauf_form';
	import { aktion } from '#lib/aktion';
	import { live_holen } from '#lib/live.svelte';
	import { oeffnungen } from '#lib/oeffnung';
	import { pfad } from '#lib/pfad';
	import { fest } from '#lib/umbruch';
	import { zuletzt } from '#lib/zuletzt.svelte';

	let {
		geraet,
		daten,
		onschliessen,
		onsichern
	}: { /** `null`: zu. */ geraet: Eintrag | null; daten: Pick<EinstellungenDaten, 'bereiche' | 'tueren' | 'schalter' | 'geraete'>; onschliessen: () => void; onsichern: (id: string, felder: Record<string, string>) => Promise<boolean> } = $props();
	/** Im selben Fenster kann es das Blatt zweimal geben, am iPad links in der Suche und rechts im Raum. */
	const formular = $props.id();

	const live = live_holen();
	const passkey_wort = $derived(page.data.passkey_wort as string);
	const b = zuletzt(() => geraet);
	/** Eine Gruppe, deren Lampen Hus einzeln zeigt, hat selbst keinen Platz. */
	const im_plan = $derived(live.haus.leuchten.some((l) => l.lampe === b.wert?.id));
	let platz = $state<Punkt | null>(null);
	let versetzt = $state(false);
	let radius = $state<number>(RADIUS.normal);
	let anfang = $state<number>(RADIUS.normal);
	let name = $state('');
	let symbol = $state('');
	const zeichen = $derived(b.wert ? geraetesymbole(b.wert.art, b.wert.eigenes_symbol) : []);
	let raum = $state('');
	let sichtbar = $state(true);
	let tuer = $state('');
	let schalter = $state('');
	let tage = $state<number>(NACH_TAGEN);
	let innen = $state(false);
	let nur_weg = $state(false);
	let freigabe = $state(false);
	let pflege = $state('');
	/** Ein Antrieb: was er ist. */
	let wahl_antrieb = $state<string>('rollladen');
	const ist = $derived(antriebsart(wahl_antrieb));
	let sendet = $state(false);

	/** Eben hier bestätigt. Bis das Blatt wieder aufgeht, weiß es der Eintrag noch nicht. */
	let bestaetigt = $state(false);
	const behang = $derived(b.wert?.art === 'rollladen' && ist === 'rollladen' ? gewaehlter_behang(b.wert, wahl_antrieb) : undefined);
	const antrieb = $derived(b.wert?.antrieb && (bestaetigt ? { ...b.wert.antrieb, weil: 'gesagt' as const } : b.wert.antrieb));
	/** Steckt in einer Szene etwas, das nur mit Passkey geht, führt eine Zeile dorthin, wenn es dort etwas einzustellen gibt. */
	const schuld = $derived(b.wert?.darin && daten.geraete.find((x) => x.id === b.wert?.darin?.id));

	/** Eine späte Antwort gehört zu der Öffnung, aus der sie kam (lib/oeffnung.ts). */
	const blatt = oeffnungen();
	$effect(() => blatt.jetzt(geraet));

	/** Die Geräte aus Pleje, geholt, wenn das Blatt sie braucht. `null`: noch unterwegs, oder es antwortet nicht. `ganz`: Was nicht dabei ist, gibt es dort nicht. */
	let wahl = $state<{ geraete: { id: number; name: string }[]; ganz: boolean } | null>(null);
	async function wahl_holen() {
		const r = await fetch(pfad('/einstellungen/pflege')).catch(() => null);
		wahl = r?.ok ? ((await r.json()).auswahl as typeof wahl) : null;
	}

	/** Ein Skript: woran es kommt, geholt, wenn das Blatt aufgeht. `null`: noch unterwegs. */
	let reichweite = $state.raw<Reichweite | null>(null);
	async function nachsehen(g: Eintrag) {
		const noch_hier = blatt.diese();
		reichweite = null;
		const r = await aktion<Reichweite>('/einstellungen/ablaeufe?/nachsehen', { entity: g.id });
		if (!noch_hier()) return;
		reichweite = r.ok ? { ...r.daten, immer: false } : { immer: false, nahe: null };
		freigabe = bisher(g);
	}
	/** „Nur mit Face ID“, solange es hier niemand anfasst. */
	const bisher = (g: Eintrag) => (g.nachsehen && reichweite ? von_selbst(reichweite) : !!g.freigabe);

	let vorher: string | null = null;
	$effect(() => {
		if (geraet && geraet.id !== vorher) {
			platz = live.haus.geraete[geraet.id]?.platz ?? null;
			anfang = radius = live.haus.geraete[geraet.id]?.radius ?? RADIUS.normal;
			versetzt = false;
			name = geraet.name;
			symbol = geraet.eigenes_symbol ?? '';
			raum = geraet.raum ?? '';
			sichtbar = geraet.sichtbar;
			tuer = tuer_wert(geraet);
			schalter = geraet.schalter ?? '';
			tage = geraet.meldetage ?? NACH_TAGEN;
			innen = !!geraet.innen;
			nur_weg = !!geraet.nur_weg;
			freigabe = !!geraet.freigabe;
			wahl_antrieb = geraet.antrieb ? antrieb_wert(geraet) : 'rollladen';
			bestaetigt = false;
			pflege = String(geraet.pflege ?? '');
			if (geraet.pflege !== undefined) void wahl_holen();
			if (geraet.id.startsWith('script.')) void nachsehen(geraet);
		}
		vorher = geraet?.id ?? null;
	});

	const an = (w: boolean) => (w ? 'an' : 'aus');
	/** `false`: Es ist nicht gesichert, das Blatt bleibt offen. */
	async function sichern(): Promise<boolean> {
		if (!geraet || sendet) return false;
		const g = geraet;
		// Nur was sich geändert hat. Sonst fragte Hus bei einem neuen Namen auch nach der Tür.
		const felder: Record<string, string> = {
			...(radius !== anfang ? { radius: String(radius) } : {}),
			...(versetzt && raum ? { platz: JSON.stringify(platz) } : {}),
			...(symbol !== (g.eigenes_symbol ?? '') ? { symbol } : {}),
			...(name.trim() !== g.name ? { name } : {}),
			...(raum !== (g.raum ?? '') ? { raum } : {}),
			...(sichtbar !== g.sichtbar ? { sichtbar: an(sichtbar) } : {}),
			...(g.antrieb ? antrieb_felder(g, wahl_antrieb) : {}),
			...(g.tuer !== undefined && (!g.antrieb || ist === g.antrieb.ist) && tuer !== '?' && tuer !== tuer_wert(g) ? (g.einzelnes_tor ? { torkontakt: tuer } : { tuer }) : {}),
			...(g.schalter !== undefined && schalter !== (g.schalter ?? '') ? { schalter } : {}),
			...(g.meldetage !== undefined && tage !== g.meldetage ? { meldetage: String(tage) } : {}),
			...(g.innen !== undefined && (innen !== g.innen || (nur_weg && !innen) !== g.nur_weg) ? { innen: an(innen), nur_weg: an(nur_weg && !innen) } : {}),
			...(g.antrieb && ist === 'fenster' && nur_weg !== !!g.nur_weg ? { nur_weg: an(nur_weg) } : {}),
			...(g.freigabe !== undefined && freigabe !== bisher(g) ? { freigabe: an(freigabe) } : {}),
			...(g.pflege !== undefined && pflege !== String(g.pflege ?? '') ? { pflege } : {})
		};
		if (!Object.keys(felder).length) return true;
		const noch_hier = blatt.diese();
		sendet = true;
		const ok = await onsichern(g.id, felder);
		sendet = false;
		return ok && noch_hier();
	}
	async function fertig(e: SubmitEvent) {
		e.preventDefault();
		if (await sichern()) onschliessen();
	}
	/** Erst sichern: Sonst wäre ein neuer Name still weg. */
	async function weiter_nach(wohin: string) {
		if (!(await sichern())) return;
		onschliessen();
		await goto(pfad(wohin));
	}
	/** Hus sah es nur am Namen oder am Raum. */
	async function stimmt() {
		if (!geraet || sendet) return;
		const noch_hier = blatt.diese();
		sendet = true;
		const ok = await onsichern(geraet.id, { ist });
		sendet = false;
		if (ok && noch_hier()) bestaetigt = true;
	}
</script>

<Formblatt fragt anders={versetzt || radius !== anfang || symbol !== (b.wert?.eigenes_symbol ?? '')} offen={geraet !== null} ruht="unveraendert" titel={behang ? BEHAENGE[behang].eins : b.wert ? eintrag_art(b.wert).eins : ''} klein {onschliessen} onweg={b.leeren}>
	{#snippet links(weg)}<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>{/snippet}
	{#snippet rechts()}<button type="submit" form={formular} class="kopfknopf fett" aria-disabled={sendet}>Sichern</button>{/snippet}
	{@const g = b.wert}
	{#if g}
		<form id={formular} onsubmit={fertig}>
			<div class="blatt-karte">
				<label class="blatt-zeile"><span>Name</span><input class="blatt-feld" type="text" bind:value={name} maxlength="60" autocomplete="off" placeholder={g.ha_name} /></label>
				<label class="blatt-zeile">
					<span>Raum</span>
					<select bind:value={raum} onchange={(e) => { platz = e.currentTarget.value === g.raum ? live.haus.geraete[g.id]?.platz ?? null : null; versetzt = false; }}>
						<option value="">{g.raum ? 'wie in Home Assistant' : 'keiner'}</option>
						{#each daten.bereiche as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
					</select>
				</label>
				<Schalter text="In Hus zeigen" bind:checked={sichtbar} />
			</div>
			{#if g.melder}<p class="blatt-fussnote">{g.melder === 'alarm' ? 'Zu sehen ist sie nur, wenn sie auslöst, und nie, ob sie scharf ist.' : 'Zu sehen ist er nur, wenn er anschlägt.'}</p>{/if}

			{#if antrieb}
				<div class="blatt-karte">
					<label class="blatt-zeile">
						<span>Das ist</span>
						<select bind:value={wahl_antrieb}><Antriebswahl {g} /></select>
					</label>
					{#if g.einzelnes_tor && ist === 'tor' && (daten.tueren.length || g.tuer)}
						<label class="blatt-zeile">
							<span>Kontakt am Tor</span>
							<select bind:value={tuer}><Tuerwahl {g} tueren={daten.tueren} /></select>
						</label>
					{/if}
					{#if ist === 'fenster'}<Schalter text="Nur melden, wenn alle weg sind" bind:checked={nur_weg} />{/if}
					{#if ist === antrieb.ist && antrieb_stimmt(antrieb)}<button type="button" class="blatt-knopfzeile" aria-disabled={sendet} onclick={() => void stimmt()}>Stimmt, das ist {antrieb_stimmt(antrieb)}</button>{/if}
				</div>
				{#if g.einzelnes_tor && ist === 'tor' && (daten.tueren.length || g.tuer)}
					<p class="blatt-fussnote">{#if tuer && !daten.tueren.some((t) => t.id === tuer)}Der Kontakt fehlt in Home Assistant. Prüfe die Zuordnung.{:else}{TORKONTAKT}{/if}</p>
				{/if}
				{#if antrieb_text(antrieb, ist, passkey_wort)}<p class="blatt-fussnote">{antrieb_text(antrieb, ist, passkey_wort)}{ist === 'fenster' && nur_weg ? ' Solange jemand zu Hause ist, darf es offen stehen.' : ''}</p>{/if}
			{/if}

			{#if g.darin}
				<div class="blatt-karte">
					<Schalter text="Nur mit {passkey_wort}" checked disabled />
					{#if schuld}
						<button type="button" class="blatt-zeile weiter" aria-disabled={sendet} onclick={() => void weiter_nach(`/einstellungen/raeume/${encodeURIComponent(schuld.raum ?? 'ohne')}?geraet=${encodeURIComponent(schuld.id)}`)}>
							<span>{g.darin.name}</span>
							<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
						</button>
					{/if}
				</div>
				<p class="blatt-fussnote">„{fest(g.darin.name)}“ gehört dazu und geht nur mit {passkey_wort}. Deshalb gilt das auch für {g.art === 'szene' ? 'diese Szene' : 'diesen Schalter'}.</p>
			{:else if (g.tuer !== undefined && !g.einzelnes_tor && (!g.antrieb || ist === 'rollladen')) || g.schalter !== undefined || g.innen !== undefined || g.freigabe !== undefined}
				<div class="blatt-karte">
					{#if g.tuer !== undefined && !g.nur_lamellen && (daten.tueren.length || g.tuer)}
						<label class="blatt-zeile">
							<span>{g.art === 'schloss' ? 'Tür dazu' : 'Tür davor'}</span>
							<select bind:value={tuer}>
								<Tuerwahl {g} tueren={daten.tueren} />
							</select>
						</label>
					{/if}
					{#if g.schalter !== undefined}
						<label class="blatt-zeile">
							<span>An mit</span>
							<select bind:value={schalter}>
								<option value="">immer an</option>
								{#each daten.schalter as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
							</select>
						</label>
					{/if}
					{#if g.innen !== undefined}
						<Schalter text="Innentür" bind:checked={innen} />
						{#if !innen}<Schalter text="Nur melden, wenn alle weg sind" bind:checked={nur_weg} />{/if}
					{/if}
					{#if g.meldetage !== undefined}
						<label class="blatt-zeile">
							<span>Ohne Meldung warnen</span>
							<select bind:value={tage}>
								{#each MELDETAGE as n (n)}<option value={n}>{n === 0 ? 'nie' : n === 1 ? 'nach einem Tag' : `nach ${n} Tagen`}</option>{/each}
							</select>
						</label>
					{/if}
					{#if g.freigabe !== undefined}<Schalter text="Nur mit {passkey_wort}" bind:checked={freigabe} disabled={g.id.startsWith('script.') && !reichweite} />{/if}
				</div>
				<p class="blatt-fussnote">
					{#if behang}
						{@const art = BEHAENGE[behang]}
						{#if g.nur_lamellen}Lamellen drehen sich auch, wenn die Tür davor offen steht.
						{:else if !tuer || tuer === '?'}Ohne Türkontakt fährt {art.artikel} {art.eins} auch bei offener Tür {behang === 'vorhang' ? 'zu' : 'herunter'}.
						{:else if !daten.tueren.some((t) => t.id === tuer)}Der Kontakt fehlt in Home Assistant. Prüfe die Zuordnung.
						{:else}Steht die Tür davor offen, fährt {art.artikel} {art.eins} nicht {behang === 'vorhang' ? 'zu' : 'herunter'}.{/if}
					{:else if g.art === 'schloss'}{tuer ? 'Abgeschlossen wird nur, wenn sie zu ist.' : 'Ohne sie weiß Hus nur, ob der Riegel draußen ist, und nicht, ob die Tür zu ist.'}
					{:else if g.art === 'kamera'}Bilder sehen nur Erwachsene. Ist der Schalter aus, zeigt Hus keins.
					{:else if g.ohne_klasse && !g.sichtbar}Home Assistant sagt nicht, was dieser Kontakt meldet. Zeigst du ihn, zählt er als {g.form === 'fenster' ? 'Fenster' : 'Tür'}.
					{:else if g.am_geraet && !g.sichtbar}Das klingt nach der Tür an einem Gerät, einem Schrank oder am Briefkasten. Zeigst du sie, zählt sie mit, wenn Hus sagt, ob alles zu ist.
					{:else if g.innen !== undefined}{nur_weg && !innen ? 'Gut für eine Tür zum Garten: Solange jemand zu Hause ist, darf sie offen stehen.' : 'Innentüren zählen nicht mit, wenn Hus sagt, ob alles zu ist.'}
					{:else if g.id.startsWith('script.')}{reichweite ? fest(reichweite_text(reichweite, g.id, freigabe, passkey_wort)) : 'Hus sieht nach, was das Skript anfasst …'}{reichweite && freigabe ? ' Kinder können es so nicht benutzen.' : ''}
					{:else if g.vermutet && freigabe}{g.id.startsWith('scene.') ? 'Home Assistant sagt nicht, was diese Szene tut.' : g.frueher ? 'Früher klang das nach einem Türöffner.' : 'Das klingt nach einem Türöffner.'} Öffnet das keine Tür, schalte es hier aus.
					{:else}Hus weiß nicht, was damit geschieht. Öffnet es eine Tür, schalte das hier ein. Kinder können es dann nicht mehr benutzen.{/if}
				</p>
			{/if}

			{#if g.meldetage !== undefined && tage}<p class="blatt-fussnote">Meldet der Kontakt nur beim Öffnen und Schließen, wähle „nie“.</p>{/if}
			{#if g.id.startsWith('switch.') && g.art === 'schalter'}<p class="blatt-fussnote">Hängt daran eine Lampe, stell den Schalter in Home Assistant unter „Anzeigen als“ auf Licht. Dann ist sie auch hier eine{g.sichtbar ? ', und den Schalter kannst du ausblenden' : ''}.</p>{/if}

			{#if zeichen.length}
				{@const automatisch = g.symbol_vorschlag ?? live.haus.geraete[g.id]?.symbol ?? eintrag_art(g).symbol}
				<h3 class="blatt-kopf">Symbol</h3>
				<Symbolwahl {zeichen} bind:symbol titel="Symbol" {automatisch} />
				{#if g.art === 'licht' && (symbol || automatisch) === 'mond'}
					<p class="blatt-fussnote">Ein Nachtlicht bleibt an, wenn du aus einem anderen Raum das Licht ausmachst.</p>
				{:else if g.art === 'kalender' && symbol === 'muell'}
					<p class="blatt-fussnote">Mit diesem Symbol zeigt Hus die Termine als Müllabfuhr.</p>
				{:else if g.art === 'maschine'}
					<p class="blatt-fussnote">Mit diesem Symbol erkennt Hus das Gerät als „{zeichen_name(symbol || automatisch)}“. Nur bei Waschmaschine, Trockner und Spülmaschine meldet Hus, wenn sie fertig sind.</p>
				{/if}
			{/if}

			{#if g.pflege !== undefined}
				<div class="blatt-karte">
					<label class="blatt-zeile">
						<span>Pflege</span>
						<select bind:value={pflege}>
							<option value="">keine</option>
							{#if g.pflege && !wahl?.geraete.some((p) => p.id === g.pflege)}<option value={String(g.pflege)}>{wahl?.ganz ? 'gibt es dort nicht mehr' : 'zugeordnet'}</option>{/if}
							{#each wahl?.geraete ?? [] as p (p.id)}<option value={String(p.id)}>{p.name}</option>{/each}
						</select>
					</label>
				</div>
				<p class="blatt-fussnote">Was in Pleje dazu ansteht, zeigt Hus auf der Seite des Geräts.</p>
			{/if}

			{#if g.art === 'homepod' && sichtbar && raum}
				<Musikplatz haus={live.haus} {raum} {platz} bind:radius setzen={(p) => { platz = p; versetzt = true; }} />
			{/if}
			{#if MASCHINEN.some((s) => s.sorte === symbol && (g.art === 'maschine' || (g.art === 'schalter' && mit_schalter(s.sorte))))}
				<div class="blatt-karte">
					<button type="button" class="blatt-zeile weiter" aria-disabled={sendet} onclick={() => void weiter_nach(`/einstellungen/maschinen?maschine=${encodeURIComponent(g.id)}`)}>
						<span>Sensoren zuordnen</span>
						<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
					</button>
				</div>
			{/if}
			{#if im_plan && sichtbar}
				<div class="blatt-karte">
					<button type="button" class="blatt-zeile weiter" aria-disabled={sendet} onclick={() => void weiter_nach(`/einstellungen/leuchten?leuchte=${g.id}`)}>
						<span>Platz im Grundriss</span>
						<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
					</button>
				</div>
			{/if}
			<p class="blatt-fussnote">In Home Assistant „{fest(g.ha_name)}“, {g.id}{g.ruht ? '. Ruht gerade und ist deshalb nicht zu sehen.' : ''}</p>
		</form>
	{/if}
</Formblatt>

<style>
	.weiter {
		width: 100%;
		border: 0;
		background: none;
		text-align: left;
		cursor: pointer;
	}

	.weiter:active {
		background: var(--flaeche-gedrueckt);
	}

	.winkel {
		display: inline-flex;
		color: var(--text-dritt);
	}

	.blatt-fussnote {
		overflow-wrap: anywhere;
	}
</style>
