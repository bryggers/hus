<script lang="ts">
	import { oeffnungen } from '#lib/oeffnung';
	import { aktion } from '#lib/aktion';
	import { im_raum, von_art } from '#lib/haus';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { einzelne, entwurf, wieder_zeigen, type Lichtentwurf } from '#lib/lichtentwurf';
	import { verschoben } from '#lib/sortieren';
	import { live_holen } from '#lib/live.svelte';
	import { neu_laden } from '#lib/netz';
	import type { ReglerPlan } from '#lib/raumlicht';
	import Formblatt from './Formblatt.svelte';
	import Lichtwahl from './Lichtwahl.svelte';
	import Symbol from './Symbol.svelte';
	import Verschieben from './Verschieben.svelte';

	let { raum }: { raum: string } = $props();
	const live = live_holen();
	const hier = $derived(im_raum(live.haus, raum, 'licht').map((g) => g.id));
	const alle = $derived(von_art(live.haus, 'licht'));
	const lampe = (id: string) => {
		const g = live.haus.geraete[id];
		return g?.art === 'licht' ? (g.raum === raum ? g.name : g.lang) : id;
	};
	const name = (r: ReglerPlan) => r.name || lampe(r.lampen[0]);
	const raumname = (id: string) => live.haus.raeume.find((r) => r.id === id)?.name ?? id;
	const bisher = $derived(Object.hasOwn(live.haus.licht, raum) ? live.haus.licht[raum] : {});
	let vorher = $state.raw<Lichtentwurf>(entwurf({}));
	let plan = $state.raw<Lichtentwurf>(entwurf({}));
	let offen = $state(false);
	const blatt = oeffnungen();
	$effect(() => {
		blatt.jetzt(offen);
		return () => blatt.jetzt(false);
	});
	const melden = (text: string, hier: boolean) => {
		if (hier) fehler = text;
		else hinweis_zeigen({ text }, 5000);
	};
	let sendet = $state(false);
	let fehler = $state('');
	let wahl = $state.raw<{ art: 'ecke' | 'regler'; nr: number; regler?: ReglerPlan } | null>(null);
	const automatisch = $derived(einzelne(plan, hier));
	const anders = $derived(JSON.stringify(plan) !== JSON.stringify(vorher));
	const nachbarn = $derived(live.haus.raeume.filter((r) => r.id !== raum && !plan.nebenan.some((n) => n.raum === r.id)).sort((a, b) => a.name.localeCompare(b.name, 'de')));

	function zeigen() {
		vorher = plan = entwurf(bisher);
		fehler = '';
		offen = true;
	}

	function uebernehmen(neu: Lichtentwurf) {
		if (neu.regler.length > 30) return void (fehler = 'Außerhalb der Ecken passen höchstens 30 eigene Regler.');
		plan = neu;
		wahl = null;
		fehler = '';
	}

	function ordnen(nr: number, von: number, ziel: number) {
		if (nr === -1) plan = { ...plan, regler: verschoben(plan.regler, von, ziel) };
		else plan = { ...plan, ecken: plan.ecken.map((e, i) => i === nr ? { ...e, regler: verschoben(e.regler, von, ziel) } : e) };
	}

	function nebenan(id: string, name: string) {
		plan = { ...plan, nebenan: plan.nebenan.map((n) => n.raum === id ? { raum: id, name } : n) };
	}

	async function sichern() {
		if (sendet || !anders) return;
		const noch_hier = blatt.diese();
		sendet = true;
		const nebenan = plan.nebenan.map(({ raum, name }) => name?.trim() ? { raum, name: name.trim() } : { raum });
		const r = await aktion('/einstellungen/geraete?/licht', { id: raum, vorher: JSON.stringify(vorher), plan: JSON.stringify({ ...plan, nebenan }) });
		if (r.ok) {
			if (noch_hier()) offen = false;
			await neu_laden();
		} else melden(r.fehler, noch_hier());
		sendet = false;
	}
</script>

<button type="button" class="zeile" onclick={zeigen} disabled={sendet}>
	<span class="haupt">Licht nach Ecken</span>
	<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
</button>

{#snippet regler(l: ReglerPlan[], nr: number, von_selbst = false)}
	{#each l as r, i (r.lampen[0])}
		<div class="blatt-zeile">
			<button class="regler" type="button" onclick={() => (wahl = { art: 'regler', nr, regler: r })}>
				<Symbol name={live.haus.geraete[r.lampen[0]]?.symbol ?? 'licht'} groesse="22px" />
				<span class="worte">{name(r)}
					{#if r.name || r.schalter || !live.haus.geraete[r.lampen[0]]}
						<span class="zusatz">{[r.name && r.lampen.map(lampe).join(', '), r.schalter && 'nur an und aus', !live.haus.geraete[r.lampen[0]] && 'gerade nicht zu sehen'].filter(Boolean).join(' · ')}</span>
					{/if}
				</span>
				<Symbol name="winkel-rechts" groesse="16px" />
			</button>
			{#if !von_selbst}<Verschieben name={name(r)} index={i} anzahl={l.length} nach={(ziel) => ordnen(nr, i, ziel)} />{/if}
		</div>
	{/each}
{/snippet}

<Formblatt {offen} titel="Licht nach Ecken" fragt {anders} onschliessen={() => (offen = false)}>
	{#snippet links(weg)}<button class="kopfknopf" type="button" onclick={weg}>Abbrechen</button>{/snippet}
	{#snippet rechts()}<button class="kopfknopf fett" type="button" disabled={sendet || !anders} onclick={sichern}>Sichern</button>{/snippet}
	{#if fehler}<p role="alert" class="blatt-fussnote blatt-fehler">{fehler}</p>{/if}
	<div inert={sendet}>
		<div class="blatt-karte">
			{#if plan.ecken.length < 8}
				<button type="button" class="blatt-knopfzeile" onclick={() => (wahl = { art: 'ecke', nr: plan.ecken.length })}>Ecke hinzufügen</button>
			{/if}
			<button type="button" class="blatt-knopfzeile" onclick={() => (wahl = { art: 'regler', nr: -1 })}>Lampen zusammenfassen</button>
		</div>
		<p class="blatt-fussnote">In einer Ecke kannst du alle Lampen zusammen dimmen und jede einzeln. Mit einem gemeinsamen Regler gehen sie immer zusammen.</p>
		{#each plan.ecken as e, i (e.name)}
			<div class="blatt-kopf eckenkopf">
				<button type="button" aria-label="{e.name} bearbeiten" onclick={() => (wahl = { art: 'ecke', nr: i })}>{e.name}<Symbol name="winkel-rechts" groesse="15px" /></button>
				<Verschieben name={e.name} index={i} anzahl={plan.ecken.length} nach={(ziel) => (plan = { ...plan, ecken: verschoben(plan.ecken, i, ziel) })} />
			</div>
			<div class="blatt-karte">{@render regler(e.regler, i)}</div>
		{/each}
		{#if plan.regler.length || automatisch.length}
			<h3 class="blatt-kopf">{plan.ecken.length ? 'Ohne Ecke' : 'Regler'}</h3>
			<div class="blatt-karte">
				{@render regler(plan.regler, -1)}
				{@render regler(automatisch, -1, true)}
			</div>
		{/if}
		{#if plan.ohne.length}
			<h3 class="blatt-kopf">Ohne Regler</h3>
			<div class="blatt-karte">
				{#each plan.ohne as id (id)}
					<button type="button" class="blatt-zeile blatt-knopfzeile" onclick={() => uebernehmen(wieder_zeigen(plan, hier, id))}>
						<span class="worte">{lampe(id)}</span><span>Wieder zeigen</span>
					</button>
				{/each}
			</div>
		{/if}
		{#if nachbarn.length || plan.nebenan.length}
			<h3 class="blatt-kopf">Licht in anderen Räumen</h3>
			<div class="blatt-karte">
				{#each plan.nebenan as n, i (n.raum)}
					<div class="blatt-zeile">
						<label class="worte nachbar">{raumname(n.raum)}<input class="blatt-feld links" aria-label="Kurzname für {raumname(n.raum)}" placeholder="Kurzname" value={n.name ?? ''} maxlength="14" oninput={(ev) => nebenan(n.raum, ev.currentTarget.value)} /></label>
						<Verschieben name={raumname(n.raum)} index={i} anzahl={plan.nebenan.length} nach={(ziel) => (plan = { ...plan, nebenan: verschoben(plan.nebenan, i, ziel) })} />
						<button class="weg" type="button" aria-label="{raumname(n.raum)} entfernen" onclick={() => (plan = { ...plan, nebenan: plan.nebenan.filter((a) => a.raum !== n.raum) })}><Symbol name="minus" groesse="20px" /></button>
					</div>
				{/each}
				{#if nachbarn.length && plan.nebenan.length < 6}
					<label class="blatt-zeile">
						<select aria-label="Raum hinzufügen" value="" onchange={(e) => {
							const id = e.currentTarget.value;
							e.currentTarget.value = '';
							if (id) plan = { ...plan, nebenan: [...plan.nebenan, { raum: id }] };
						}}>
							<option value="">Raum hinzufügen …</option>
							{#each nachbarn as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
						</select>
					</label>
				{/if}
			</div>
			<p class="blatt-fussnote">Von hier aus das Licht dort ausmachen. Nachtlichter bleiben an.</p>
		{/if}
	</div>
</Formblatt>

<Lichtwahl {wahl} {plan} {hier} {alle} {lampe} {name} onfertig={uebernehmen} onschliessen={() => (wahl = null)} />

<style>
	.winkel { display: inline-flex; }
	.worte { display: flex; flex-direction: column; min-width: 0; flex: 1; text-align: left; overflow-wrap: anywhere; }
	.zusatz { color: var(--text-zweit); font-size: var(--fussnote); }
	.regler, .eckenkopf button, .weg {
		border: 0;
		background: none;
		padding: 0;
		font: inherit;
		cursor: pointer;
		display: flex;
		align-items: center;
		min-width: 0;
		gap: var(--raum-3);
		min-height: var(--treffflaeche);
		margin-block: calc(-1 * var(--raum-2));
		text-align: left;
	}
	.regler { flex: 1; }
	.regler :global(svg) { flex: none; color: var(--text-zweit); }
	.weg { min-width: var(--treffflaeche); justify-content: center; margin-right: calc(-1 * var(--raum-3)); color: var(--akzent); }
	.eckenkopf { align-items: center; justify-content: space-between; }
	.eckenkopf button { color: var(--akzent); overflow-wrap: anywhere; }
	.nachbar { gap: var(--raum-1); }
	.nachbar input.blatt-feld { width: 100%; color: var(--text-zweit); }
</style>
