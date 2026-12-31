<script lang="ts">
	import { griff, RUHE_MS } from '#lib/griff';
	import { untrack } from 'svelte';
	import type { Geraet } from '#lib/haus';
	import { ecke_setzen, einzelne, frei, regler_aufloesen, regler_setzen, type Lichtentwurf } from '#lib/lichtentwurf';
	import type { ReglerPlan } from '#lib/raumlicht';
	import { zuletzt } from '#lib/zuletzt.svelte';
	import Formblatt from './Formblatt.svelte';
	import Schalter from './Schalter.svelte';
	import Symbol from './Symbol.svelte';

	type Wahl = { art: 'ecke' | 'regler'; nr: number; regler?: ReglerPlan };
	let { wahl, plan, hier, alle, lampe, name, onfertig, onschliessen }: {
		wahl: Wahl | null; plan: Lichtentwurf; hier: string[]; alle: Geraet[];
		lampe: (id: string) => string; name: (r: ReglerPlan) => string;
		onfertig: (neu: Lichtentwurf) => void; onschliessen: () => void;
	} = $props();
	const formular = $props.id();
	const blatt = zuletzt(() => wahl);
	const w = $derived(blatt.wert);
	const ecke = $derived(w?.art === 'ecke');
	const fremd = $derived(w?.nr === -1 && w.regler?.lampen.length === 1 && !hier.includes(w.regler.lampen[0]));
	const titel = $derived(ecke ? (plan.ecken[w!.nr] ? 'Ecke' : 'Neue Ecke') : (w?.regler ? 'Regler' : 'Gemeinsamer Regler'));
	let text = $state('');
	let ziel = $state(-1);
	let schalter = $state(false);
	let ids = $state<string[]>([]);
	let fehler = $state('');
	let fragt = $state(false);

	$effect(() => {
		const neu = wahl;
		if (!neu) return;
		untrack(() => {
			const e = neu.art === 'ecke' ? plan.ecken[neu.nr] : undefined;
			text = e?.name ?? neu.regler?.name ?? '';
			ziel = neu.nr;
			schalter = !!neu.regler?.schalter;
			ids = e?.regler.map((r) => r.lampen[0]) ?? [...(neu.regler?.lampen ?? [])];
			fehler = '';
			fragt = false;
		});
	});

	/** Eine Ecke nimmt ganze Regler auf. In einem gemeinsamen Regler stehen nur einzelne, freie Lampen. */
	const vorschlaege = $derived.by(() => {
		if (!w) return [];
		const a = plan.ecken[w.nr]?.regler ?? [];
		const l = [...a, ...plan.regler, ...einzelne(plan, hier)];
		if (ecke) return l;
		const frei_hier = l.filter(frei).flatMap((r) => r.lampen);
		return [...new Set([...(w.regler?.lampen ?? []), ...frei_hier])].map((id): ReglerPlan => ({ lampen: [id] }));
	});
	const anderswo = $derived.by(() => {
		const besetzt = new Set([...hier, ...plan.ohne, ...plan.regler.flatMap((r) => r.lampen), ...plan.ecken.flatMap((e) => e.regler.flatMap((r) => r.lampen))]);
		return alle.filter((g) => !besetzt.has(g.id)).map((g): ReglerPlan => ({ lampen: [g.id] }));
	});

	function fertig(ev: SubmitEvent) {
		ev.preventDefault();
		if (!wahl) return;
		const n = text.trim();
		if (!ids.length) return void (fehler = 'Wähle mindestens eine Lampe.');
		if (wahl.art === 'ecke') {
			if (!n) return void (fehler = 'Gib der Ecke einen Namen.');
			if (plan.ecken.some((e, i) => i !== wahl.nr && e.name === n)) return void (fehler = 'Eine andere Ecke heißt schon so.');
			const auswahl = new Map([...vorschlaege, ...anderswo].map((r) => [r.lampen[0], r]));
			if (ids.some((id) => !auswahl.has(id))) return void (fehler = 'Eine Lampe fehlt inzwischen. Öffne die Ecke erneut.');
			if (ids.length > 30) return void (fehler = 'In eine Ecke passen höchstens 30 Regler.');
			nehmen(ecke_setzen(plan, hier, wahl.nr, n, ids.map((id) => auswahl.get(id)!)));
		} else {
			if (!n && ids.length > 1) return void (fehler = 'Gib dem gemeinsamen Regler einen Namen.');
			if (ids.length > 60) return void (fehler = 'An einen Regler passen höchstens 60 Lampen.');
			const r: ReglerPlan = { ...(n ? { name: n } : {}), lampen: [...ids], ...(schalter ? { schalter: true } : {}) };
			const neu = regler_setzen(plan, wahl.regler, ziel, [r]);
			if (n && [...neu.regler, ...neu.ecken.flatMap((e) => e.regler)].filter((x) => x.name === n).length > 1) return void (fehler = 'Ein anderer Regler heißt schon so.');
			nehmen(neu);
		}
	}

	function nehmen(neu: Lichtentwurf) {
		const leer = neu.ecken.find((e) => !e.regler.length);
		if (leer) return void (fehler = `Die Ecke „${leer.name}“ wäre leer. Entferne zuerst die Ecke.`);
		if (neu.ecken.some((e) => e.regler.length > 30) || neu.regler.length > 30) return void (fehler = 'Pro Ecke und außerhalb passen jeweils 30 eigene Regler.');
		if (neu.ohne.length > 60) return void (fehler = 'Höchstens 60 Lampen können hier ohne Regler bleiben.');
		onfertig(neu);
	}

	function entfernen() {
		if (!wahl) return;
		if (!fragt) return void (fragt = true);
		if (wahl.art === 'ecke') nehmen(ecke_setzen(plan, hier, wahl.nr, '', []));
		else if (wahl.regler) nehmen(regler_aufloesen(plan, hier, wahl.nr, wahl.regler));
	}

	function ausblenden(r: ReglerPlan) {
		const neu = regler_setzen(plan, r, -1, []);
		nehmen({ ...neu, ohne: [...neu.ohne, r.lampen[0]] });
	}
</script>

{#snippet auswahl(l: ReglerPlan[])}
	<div class="blatt-karte">
		{#each l as r (r.lampen[0])}
			{@const id = r.lampen[0]}
			<label class="blatt-zeile wahl">
				<input type="checkbox" value={id} bind:group={ids} />
				<span class="worte">{name(r)}{#if r.name}<span class="zusatz">{r.lampen.map(lampe).join(', ')}</span>{/if}</span>
				<span class="haken">{#if ids.includes(id)}<Symbol name="haken" groesse="20px" />{/if}</span>
			</label>
		{/each}
	</div>
{/snippet}

<Formblatt offen={wahl !== null} {titel} fragt {onschliessen} onweg={blatt.leeren}>
	{#snippet links(weg)}<button class="kopfknopf" type="button" onclick={weg}>Abbrechen</button>{/snippet}
	{#snippet rechts()}<button class="kopfknopf fett" type="submit" form={formular}>Fertig</button>{/snippet}
	{#if w}
		<form id={formular} onsubmit={fertig}>
			<div class="blatt-karte">
				<label class="blatt-zeile"><span>Name</span><input class="blatt-feld" type="text" maxlength={ecke ? 16 : 30} placeholder={ecke ? 'Sofa' : ids.length === 1 ? lampe(ids[0]) : 'Esstisch'} bind:value={text} autocomplete="off" /></label>
				{#if !ecke}
					{#if plan.ecken.length}
						<label class="blatt-zeile"><span>Ecke</span><select bind:value={ziel}>
							<option value={-1}>Ohne Ecke</option>
							{#each plan.ecken as e, i (e.name)}<option value={i}>{e.name}</option>{/each}
						</select></label>
					{/if}
					<Schalter text="Nur an und aus" bind:checked={schalter} />
				{/if}
			</div>
			{#if fehler}<p role="alert" class="blatt-fussnote blatt-fehler">{fehler}</p>{/if}
			<h3 class="blatt-kopf">{ecke ? 'In dieser Ecke' : 'An diesem Regler'}</h3>
			{#if vorschlaege.length}
				{@render auswahl(vorschlaege)}
			{:else}
				<p class="blatt-fussnote">Hier sind schon alle Lampen zugeordnet. Tippe auf einen Regler, um die Zuordnung zu ändern.</p>
			{/if}
			{#if anderswo.length}
				<details><summary>Aus anderen Räumen</summary>{@render auswahl(anderswo)}</details>
			{/if}
			{#if ecke && plan.ecken[w.nr]}
				<div class="blatt-karte"><button type="button" class="blatt-knopfzeile blatt-rot" use:griff={{ was: String(fragt), ruhe: RUHE_MS }} aria-live="polite" onclick={entfernen}>{fragt ? 'Wirklich entfernen?' : 'Ecke entfernen'}</button></div>
				<p class="blatt-fussnote">Die Regler bleiben einzeln im Raum.</p>
			{:else if w.regler}
				{#if !frei(w.regler) || fremd}
					<div class="blatt-karte"><button type="button" class="blatt-knopfzeile blatt-rot" use:griff={{ was: String(fragt), ruhe: RUHE_MS }} aria-live="polite" onclick={entfernen}>{#if fremd}{fragt ? 'Wirklich entfernen?' : 'Aus diesem Raum entfernen'}{:else if w.regler.lampen.length > 1}{fragt ? 'Wirklich auflösen?' : 'Regler auflösen'}{:else}{fragt ? 'Wirklich zurücksetzen?' : 'Regler zurücksetzen'}{/if}</button></div>
				{/if}
				{#if w.regler.lampen.length === 1 && hier.includes(w.regler.lampen[0])}
					<div class="blatt-karte"><button type="button" class="blatt-knopfzeile" onclick={() => ausblenden(w!.regler!)}>Regler ausblenden</button></div>
					<p class="blatt-fussnote">Im Grundriss kannst du die Lampe weiter antippen.</p>
				{/if}
			{/if}
		</form>
	{/if}
</Formblatt>

<style>
	.wahl { cursor: pointer; }
	.wahl input { position: absolute; opacity: 0; pointer-events: none; }
	.wahl:has(input:focus-visible) { outline: 3px solid var(--akzent); outline-offset: -3px; }
	.worte { min-width: 0; overflow-wrap: anywhere; }
	.zusatz { display: block; font-size: var(--fussnote); color: var(--text-zweit); }
	.haken { display: flex; flex: none; width: 20px; color: var(--akzent); }
	details { margin-block: var(--raum-3); }
	summary { color: var(--akzent); cursor: pointer; padding: var(--raum-3) var(--raum-4); }
</style>
