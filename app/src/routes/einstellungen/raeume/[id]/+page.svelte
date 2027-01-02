<script lang="ts">
	/**
	 * Ein Raum in den Einstellungen, geöffnet aus der Übersicht oder mit „Bearbeiten“ im Raum
	 * selbst. Zuerst steht, was dort zu sehen ist. Was Home Assistant sonst noch kennt, kommt
	 * auf Wunsch: Das ist meist mehr als die Hälfte.
	 */
	import { untrack } from 'svelte';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import GeraetBlatt from '#lib/components/GeraetBlatt.svelte';
	import GeraetZeile from '#lib/components/GeraetZeile.svelte';
	import Gruppenkopf from '#lib/components/Gruppenkopf.svelte';
	import LichtBlatt from '#lib/components/LichtBlatt.svelte';
	import Schalter from '#lib/components/Schalter.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import Sortieren from '#lib/components/Sortieren.svelte';
	import Unterseite from '#lib/components/Unterseite.svelte';
	import Wahlzeile from '#lib/components/Wahlzeile.svelte';
	import { eintrag_art, nach_art, type Eintrag } from '#lib/einstellungen';
	import { etage_sichern, geraet_sichern, raum_sichern } from '#lib/geraet_sichern';
	import { blaetter, selbst_angeordnet } from '#lib/grundriss';
	import { letzter_wunsch } from '#lib/letzter_wunsch';
	import { live_holen } from '#lib/live.svelte';
	import { pfad } from '#lib/pfad';
	import { aenderbar } from '#lib/planer';
	import { garten_von } from '#lib/regner';

	let { data } = $props();
	const live = live_holen();
	const raum = $derived(data.bereiche.find((b) => b.id === data.id));
	const hier = $derived(data.geraete.filter((g) => (g.raum ?? 'ohne') === data.id && g.art !== 'person'));
	/** Was beim Öffnen zu sehen war, bleibt oben stehen, auch wenn der Haken wegkommt. Sonst rutschte die Liste unter dem Finger weg. */
	const id = $derived(data.id);
	const oben = $derived.by(() => {
		// Nicht `data`: Das ist nach jedem Sichern neu.
		void id;
		return untrack(() => new Set(hier.filter((g) => g.sichtbar).map((g) => g.id)));
	});
	const gezeigt = $derived(nach_art(hier.filter((g) => oben.has(g.id))));
	const uebrig = $derived(hier.filter((g) => !oben.has(g.id) && !g.ohne_raum));
	/** Zeigt Hus nur deshalb nicht, weil niemand weiß, wohin damit. */
	const heimatlos = $derived(data.id === 'ohne' ? hier.filter((g) => g.ohne_raum).sort((a, b) => a.art.localeCompare(b.art) || a.name.localeCompare(b.name, 'de', { numeric: true })) : []);
	const bereiche = $derived([...data.bereiche].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })));
	const garten = $derived(blaetter(live.haus).some((b) => garten_von(b, data.id)));
	const lampen = $derived(hier.some((g) => g.art === 'licht' && g.sichtbar));

	/** Seine Etage lässt sich in der App zurechtrücken. */
	const im_plan = $derived(blaetter(live.haus).some((b) => b.zimmer.some((x) => x.raum?.id === data.id) && aenderbar(live.haus.grundriss, b)));

	/** Der Rest ist nur offen, solange man in diesem Raum ist. */
	let rest_von = $state<string | null>(null);
	const rest = $derived(rest_von === data.id || !oben.size);

	let offen = $state.raw<Eintrag | null>(null);
	/** Von der Seite eines Geräts: gleich dieses. Danach steht nur noch die Seite in der Adresse, sonst ginge das Blatt beim Neuladen wieder auf. */
	afterNavigate(({ type, shallow }) => {
		if (type === 'popstate' || shallow) return;
		const eins = page.url.searchParams.get('geraet');
		if (!eins) return;
		offen = data.geraete.find((g) => g.id === eins) ?? null;
		void goto(pfad(`/einstellungen/raeume/${encodeURIComponent(data.id)}`), { shallow: true, replace: true, reset: false, state: {} });
	});
	/** Kein Bereich in Home Assistant heißt so: Ein Doppelpunkt kommt dort nicht vor. */
	const NICHT_ZEIGEN = ':weg';
	/** Lehnt der Server es ab oder ist er nicht da, steht dort wieder „Raum …“. */
	async function zuordnen(feld: HTMLSelectElement, geraet: string) {
		const wohin = feld.value;
		if (wohin && !(await geraet_sichern(geraet, wohin === NICHT_ZEIGEN ? { sichtbar: 'aus' } : { raum: wohin }))) feld.value = '';
	}
	const symbol_von = (g: Eintrag) => g.eigenes_symbol ?? live.haus.geraete[g.id]?.symbol ?? eintrag_art(g).symbol;
	/** Nur, was man der Zeile nicht ansieht. */
	const neben = (g: Eintrag) => [g.melder ? (g.melder === 'alarm' ? 'nur, wenn sie auslöst' : 'nur, wenn er anschlägt') : '', g.innen ? 'Innentür' : g.nur_weg ? 'nur wenn alle weg sind' : '', g.freigabe ? `nur mit ${data.passkey_wort}` : '', g.ruht ? 'ruht gerade' : ''].filter(Boolean).join(', ');

	/** Was im Namensfeld getippt und noch nicht gesichert ist. `null`: Es zeigt, wie der Raum heißt. Ein anderer Raum fängt von vorn an. */
	let getippt = $derived.by((): string | null => (void id, null));
	const namen = letzter_wunsch((dieser, name) => raum_sichern(dieser, { name }));
	async function umbenennen() {
		if (!raum || getippt === null) return;
		const [dieser, neu] = [id, getippt.trim()];
		// Ist schon ein anderer Name unterwegs, heißt der Raum gleich so, auch wenn hier noch der alte steht.
		if (neu === raum.name && !namen.laeuft(dieser)) return void (getippt = null);
		await namen.sichern(dieser, neu === raum.ha_name ? '' : neu);
		// Jetzt gilt, was gesichert ist: nach einem Fehler der alte Name, nach einem leeren Feld der aus Home Assistant. Hat jemand inzwischen weitergetippt, bleibt das stehen.
		if (id === dieser && getippt?.trim() === neu) getippt = null;
	}
	// Beim Zurückwischen meldet das Feld kein `change` mehr, der neue Name war dann weg.
	beforeNavigate(() => void umbenennen());
</script>

{#snippet liste(l: { name: string; l: Eintrag[] }[], ha: boolean)}
	{#each l as a (a.name)}
		<section class="gruppe">
			{#if ha}<h2>{a.name}</h2>{:else}<Sortieren id={data.id} titel={a.name} gruppe={a.name} liste={a.l.filter((g) => g.sichtbar)} />{/if}
			<ul class="liste">
				{#each a.l as g (g.id)}
					<GeraetZeile {g} symbol={symbol_von(g)} neben={ha && g.ha_name !== g.name ? g.ha_name : neben(g)} onzeigen={(an) => geraet_sichern(g.id, { sichtbar: an ? 'an' : 'aus' })} onoeffnen={() => (offen = g)} />
				{/each}
			</ul>
		</section>
	{/each}
{/snippet}

<Unterseite titel={raum?.name ?? 'Ohne Raum'}>
	{#if gezeigt.length || raum}<p class="stand">Mit Haken ist es in Hus zu sehen. Ein Tipp auf den Namen öffnet alles Weitere.</p>{/if}

	{#if raum}
		{#key data.id}
			<section class="gruppe">
				<ul class="liste">
					<li><label class="zeile"><span aria-hidden="true">Name</span><input class="feld" type="text" aria-label="Name" bind:value={() => getippt ?? raum.name, (w) => (getippt = w)} maxlength="60" placeholder={raum.ha_name} autocomplete="off" enterkeyhint="done" onchange={() => void umbenennen()} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></label></li>
					<li><Schalter text="Raum zeigen" checked={raum.sichtbar} onchange={(an) => raum_sichern(data.id, { sichtbar: an ? 'an' : 'aus' })} /></li>
					{#if data.etage}<Wahlzeile text="Etage" wert={data.etage.gewaehlt} von_selbst={data.etage.von_selbst} gruppen={[{ l: data.etage.alle }]} onwaehlen={(etage) => etage_sichern(raum.id, etage)} />{/if}
					{#each raum.sichtbar ? data.fuehler : [] as f (f.was)}
						<Wahlzeile text={f.was === 'temperatur' ? 'Temperatur' : 'Luftfeuchte'} wert={f.gewaehlt} von_selbst={f.von_selbst} gruppen={[{ name: 'In diesem Raum', l: f.hier }, { name: 'Anderswo', l: f.sonst }]} onwaehlen={(sensor) => raum_sichern(raum.id, { [f.was]: sensor })} />
					{/each}
					{#if raum.sichtbar && selbst_angeordnet(live.haus, data.id)}<li><Schalter text="Im Grundriss über die ganze Breite" checked={raum.gross} onchange={(an) => raum_sichern(data.id, { gross: an ? 'an' : 'aus' })} /></li>{/if}
					{#if im_plan}
						<li><a class="zeile" href={pfad(`/einstellungen/grundriss?raum=${encodeURIComponent(data.id)}`)}><span class="haupt">Platz und Größe im Grundriss</span><span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span></a></li>
					{/if}
					{#if raum.sichtbar && (lampen || Object.hasOwn(live.haus.licht, data.id))}
						<li id="licht"><LichtBlatt raum={data.id} /></li>
					{/if}
					{#if lampen && raum.sichtbar}
						<li><a class="zeile" href={pfad(`/einstellungen/leuchten?raum=${encodeURIComponent(data.id)}`)}><span class="haupt">Leuchten im Grundriss</span><span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span></a></li>
					{/if}
					{#if garten && raum.sichtbar}
						<li><a class="zeile" href={pfad(`/einstellungen/regner?raum=${encodeURIComponent(data.id)}`)}><span class="haupt">Regner im Grundriss</span><span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span></a></li>
					{/if}
				</ul>
			</section>
		{/key}
	{/if}

	{#if heimatlos.length}
		<section class="gruppe">
			<Gruppenkopf leise titel="Fehlen in Hus" zahl={heimatlos.length} worte={['Gerät', 'Geräte']} />
			<ul class="liste">
				{#each heimatlos as g (g.id)}
					<li><label class="zeile"><span class="sy"><Symbol name={symbol_von(g)} groesse="24px" /></span><span class="haupt">{g.name}</span>
						<select value="" aria-label="{g.name}: Raum" onchange={(e) => void zuordnen(e.currentTarget, g.id)}><option value="">Raum …</option>{#each bereiche as b (b.id)}<option value={b.id}>{b.name}</option>{/each}<option value={NICHT_ZEIGEN}>nicht zeigen</option></select>
					</label></li>
				{/each}
			</ul>
			<p class="fuss">{bereiche.length ? 'Hus zeigt sie, sobald es weiß, wo sie sind. Ordnest du sie in Home Assistant einem Bereich zu, gilt es überall.' : 'In Home Assistant gibt es noch keine Bereiche. Leg dort unter Einstellungen › Bereiche welche an und ordne die Geräte zu.'}</p>
		</section>
	{/if}

	{@render liste(gezeigt, false)}

	{#if uebrig.length && !rest}
		<section class="gruppe">
			<ul class="liste"><li><button type="button" class="zeile knopf" onclick={() => (rest_von = data.id)}>{uebrig.length}&nbsp;{uebrig.length === 1 ? 'weiteres' : 'weitere'} aus Home Assistant</button></li></ul>
			<p class="fuss">{uebrig.length === 1 ? 'Es ist' : 'Sie sind'} in Hus nicht zu sehen.</p>
		</section>
	{:else if uebrig.length}
		<h2 class="weitere">Nicht zu sehen</h2>
		{@render liste(nach_art(uebrig), true)}
	{/if}
</Unterseite>

<GeraetBlatt geraet={offen} daten={data} onschliessen={() => (offen = null)} onsichern={geraet_sichern} />

<style>
	.feld {
		flex: 1;
		min-width: 0;
		min-height: var(--treffflaeche);
		margin-block: calc(-1 * var(--raum-3));
		padding: 0;
		border: 0;
		background: none;
		color: var(--text-zweit);
		font: inherit;
		text-align: right;
	}

	.feld:focus {
		outline: none;
		color: var(--text);
	}


	.zeile:has(.feld:focus-visible) {
		box-shadow: inset 0 0 0 2px var(--akzent);
		border-radius: inherit;
	}

	.winkel {
		display: inline-flex;
	}

	select {
		min-width: 0;
		max-width: 50%;
		padding: 0;
		border: 0;
		background: none;
		color: var(--akzent);
		font: inherit;
		text-align: right;
		text-overflow: ellipsis;
	}

	.sy {
		flex: none;
		display: grid;
		place-items: center;
		width: var(--kaestchen);
		margin-left: -2px;
		color: var(--text-zweit);
	}

	.weitere {
		margin: var(--raum-4);
		font-size: var(--titel-2);
		font-weight: 700;
	}
</style>
