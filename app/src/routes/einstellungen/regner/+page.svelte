<script lang="ts" module>
	/** Woran der Server erkennt, dass eine Änderung eine ältere überholt hat, auch wenn jemand die Seite dazwischen verlassen hat. */
	const ICH = `${Date.now()}-${Math.random()}`;
	let nr = 0;
</script>

<script lang="ts">
	/**
	 * Regner: wo sie im Garten stehen, wohin sie reichen und an welcher Zone sie hängen. Ein Tipp wählt einen aus, Ziehen
	 * verschiebt ihn, der kleine Griff stellt Richtung und Reichweite. Gesichert wird beim Loslassen. Geschaltet wird hier nichts.
	 */
	import { tick as gezeichnet, untrack } from 'svelte';
	import { page } from '$app/state';
	import { ansagen } from '#lib/ansage';
	import { aktion } from '#lib/aktion';
	import Leitungsband from '#lib/components/Leitungsband.svelte';
	import Planausschnitt from '#lib/components/Planausschnitt.svelte';
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { zurueck_nach } from '#lib/einstellungen';
	import type { Punkt } from '#lib/flaechen';
	import { blaetter } from '#lib/grundriss';
	import { tick } from '#lib/haptik';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { auf_dem_blatt, im_zimmer } from '#lib/leuchten';
	import { live_holen } from '#lib/live.svelte';
	import { beide, flaeche, garten_von, geaendert, gestellt, grad_nach, in_richtung, MODELLE, umgeformt, unterschied, type Modell, type Regner, type RegnerNeu } from '#lib/regner';
	import { verlauf } from '#lib/verlauf.svelte';

	let { data } = $props();
	const live = live_holen();
	const alle = $derived(blaetter(live.haus));
	/** Der Garten, aus dem jemand kommt, sonst der erste. */
	const gaerten = $derived(alle.flatMap((b) => b.zimmer.flatMap((x) => (x.art === 'boden' && x.raum ? [{ blatt: b, x }] : []))));
	const hier = $derived(gaerten.find(({ x }) => x.raum!.id === page.url.searchParams.get('raum')) ?? gaerten[0]);
	const blatt = $derived(hier?.blatt);
	const ventile = $derived(data.ventile);

	/** Was hier schon gilt, Handgriff für Handgriff: wartet noch, ist unterwegs, oder ist gesichert, und das Haus nennt diesen Stand (`stand`) noch nicht. */
	type Schritt = { id: string; w: RegnerNeu; lage: 'offen' | 'unterwegs' | 'da'; stand?: number };
	let schritte = $state.raw<Schritt[]>([]);
	/** Solange jemand zieht, und nur, was das ändert: Scheitert dabei, was davor gerade gesichert wird, bleibt der Zug davon frei. */
	let zieht = $state.raw<{ id: string; w: Record<string, unknown> } | null>(null);
	const gilt = $derived(schritte.filter((x) => !(x.stand && x.stand <= live.haus.regner_stand)).reduce((l, x) => geaendert(l, x.id, x.w), live.haus.regner));
	const regner = $derived(zieht ? geaendert(gilt, zieht.id, zieht.w) : gilt);
	/** Gibt es mehrere vom selben Modell, mit Nummer: Sonst klängen und hießen sie gleich. */
	const name = (r: Regner) => {
		const l = regner.filter((x) => x.modell === r.modell);
		return l.length > 1 ? `${MODELLE[r.modell].name} Nr.\u00a0${l.findIndex((x) => x.id === r.id) + 1}` : MODELLE[r.modell].name;
	};
	const auf = $derived(blatt ? regner.flatMap((r) => (garten_von(blatt, r.raum) ? [{ r, ort: auf_dem_blatt(garten_von(blatt, r.raum)!, r.ort) }] : [])) : []);
	let gewaehlt = $state<string | null>(null);
	const wahl = $derived(auf.find((x) => x.r.id === gewaehlt) ?? null);
	/** Diese Zone läuft hier zur Ansicht, das Ventil bleibt zu. */
	let probe = $state(false);
	const ohne_wasser = $derived({ ...live.haus, regner: [] });
	const griff_bei = ({ r, ort }: { r: Regner; ort: Punkt }) => in_richtung(ort, r.richtung, r.form === 'eck' ? r.vor : r.weit);

	/* ---------- Sichern ---------- */
	let uhr: ReturnType<typeof setTimeout> | undefined;
	/** Was noch wartet, wird mit dem Nächsten am selben Regner eins: Wer schnell schiebt, schickt nicht jeden Ruck. */
	function setzen(id: string, w: RegnerNeu, nach = 0) {
		const letzter = schritte.at(-1);
		schritte = letzter?.id === id && letzter.lage === 'offen' ? [...schritte.slice(0, -1), { ...letzter, w: beide(letzter.w, w) }] : [...schritte, { id, w, lage: 'offen' }];
		clearTimeout(uhr);
		if (nach) uhr = setTimeout(() => void schicken(), nach);
		else void schicken();
	}
	const hinaus = (id: string, w: RegnerNeu) => aktion<{ stand: number }>('/einstellungen/regner?/setzen', { id, regner: JSON.stringify(w), von: ICH, nr: String(++nr) }, true);
	/** Eins nach dem anderen. */
	async function schicken() {
		if (schritte.some((x) => x.lage === 'unterwegs')) return;
		const dies = schritte.find((x) => x.lage === 'offen');
		if (!dies) return;
		const los: Schritt = { ...dies, lage: 'unterwegs' };
		schritte = schritte.map((x) => (x === dies ? los : x));
		const a = await hinaus(los.id, los.w);
		if (a.ok) schritte = schritte.map((x) => (x === los ? { ...los, lage: 'da', stand: a.daten.stand } : x));
		else {
			schritte = schritte.filter((x) => x !== los);
			hinweis_zeigen({ text: `${a.fehler} Es gilt wieder, was gesichert war.` }, 6000);
		}
		aufraeumen();
		await schicken();
	}
	/** Nennt das Haus den Stand, gilt, was es sagt, auch von einem anderen Gerät. */
	const aufraeumen = () => (schritte = schritte.filter((x) => !(x.stand && x.stand <= live.haus.regner_stand)));
	$effect(() => {
		void live.haus.regner_stand;
		untrack(aufraeumen);
	});
	$effect(() => {
		// Wer geht, während noch etwas wartet, soll es nicht verlieren. Je Regner geht alles Offene zusammen hinaus, auch was schon unterwegs ist: Kommt das später an, zählt es nicht mehr.
		const gehen = () => {
			clearTimeout(uhr);
			const wartet = schritte.filter((x) => x.lage !== 'da');
			for (const id of new Set(wartet.filter((x) => x.lage === 'offen').map((x) => x.id))) {
				const w = wartet.filter((x) => x.id === id).reduce<RegnerNeu | undefined>((n, x) => beide(n, x.w), undefined) ?? null;
				const los: Schritt = { id, w, lage: 'da' };
				schritte = [...schritte.filter((x) => !(x.id === id && x.lage === 'offen')), los];
				void hinaus(id, w).then((a) => (schritte = a.ok ? schritte.map((x) => (x === los ? { ...los, stand: a.daten.stand } : x)) : schritte.filter((x) => x !== los)));
			}
		};
		const verdeckt = () => document.hidden && gehen();
		addEventListener('pagehide', gehen);
		document.addEventListener('visibilitychange', verdeckt);
		return () => {
			removeEventListener('pagehide', gehen);
			document.removeEventListener('visibilitychange', verdeckt);
			untrack(gehen);
		};
	});
	/** Safari meldet das Loslassen eines Reglers nicht immer. */
	const RUHE = 400;
	function aendern(r: Regner, nach = 0) {
		const w = unterschied(gilt.find((x) => x.id === r.id), r);
		if (Object.keys(w).length) setzen(r.id, w, nach);
		else if (!nach) void schicken();
	}

	/* ---------- Dazu und weg ---------- */
	let karte: HTMLElement | undefined = $state();
	/** Aus der Liste: Wer mit Tastatur oder VoiceOver wählt, landet bei dem, was sich einstellen lässt. */
	async function waehlen(id: string) {
		gewaehlt = id;
		await gezeichnet();
		karte?.focus({ preventScroll: true });
	}
	function dazu(modell: Modell) {
		if (!hier || !blatt) return;
		const [bx, by, bb, bt] = blatt.rahmen;
		// Auf eine freie Stelle vorn links, nicht genau auf einen anderen.
		let ort: Punkt = [bx + bb * 0.2, by + bt * 0.6];
		while (auf.some((x) => Math.hypot(x.ort[0] - ort[0], x.ort[1] - ort[1]) < 1) && ort[1] < by + bt - 2) ort = [ort[0], ort[1] + 1.5];
		const id = `r${Date.now().toString(36)}`;
		aendern({ id, modell, raum: hier.x.raum!.id, ort: im_zimmer(hier.x, ort), richtung: 0, ...MODELLE[modell].anfang });
		waehlen(id);
	}
	function weg(r: Regner) {
		const text = `${name(r)} entfernt.`;
		gewaehlt = null;
		setzen(r.id, null);
		hinweis_zeigen({ text, rueckgaengig: () => aendern(r) });
	}

	/* ---------- Ziehen ---------- */
	let flaeche_el: HTMLElement | undefined = $state();
	let zug: { id: string; nr: number; was: 'ort' | 'griff'; dx: number; dy: number; start: Punkt; bewegt: boolean } | null = null;
	const finger = new Set<number>();
	const punkt = (e: PointerEvent): Punkt => {
		const q = flaeche_el!.getBoundingClientRect();
		return [blatt!.rahmen[0] + ((e.clientX - q.left) / q.width) * blatt!.rahmen[2], blatt!.rahmen[1] + ((e.clientY - q.top) / q.height) * blatt!.rahmen[3]];
	};
	const nah = (a: Punkt, b: Punkt) => (Math.hypot(a[0] - b[0], a[1] - b[1]) / blatt!.rahmen[2]) * flaeche_el!.clientWidth;
	function runter(e: PointerEvent) {
		if (e.isPrimary) finger.clear();
		finger.add(e.pointerId);
		// Mit zwei Fingern will jemand vergrößern.
		if (finger.size > 1) return abbruch();
		if (e.button !== 0) return;
		const p = punkt(e);
		const weit = e.pointerType === 'mouse' ? 14 : 24;
		const am_griff = !!wahl && nah(griff_bei(wahl), p) < weit && nah(griff_bei(wahl), p) < nah(wahl.ort, p);
		const t = am_griff ? wahl : auf.map((x) => ({ x, d: nah(x.ort, p) })).filter(({ d }) => d < weit).sort((a, b) => a.d - b.d)[0]?.x;
		if (!t) return;
		if (gewaehlt !== t.r.id) (tick(), (gewaehlt = t.r.id));
		flaeche_el!.setPointerCapture(e.pointerId);
		zug = { id: t.r.id, nr: e.pointerId, was: am_griff ? 'griff' : 'ort', dx: t.ort[0] - p[0], dy: t.ort[1] - p[1], start: [e.clientX, e.clientY], bewegt: false };
	}
	const auf_dem = ([x, y]: Punkt): Punkt => {
		const [bx, by, bb, bt] = blatt!.rahmen;
		return [Math.min(bx + bb, Math.max(bx, Math.round(x * 20) / 20)), Math.min(by + bt, Math.max(by, Math.round(y * 20) / 20))];
	};
	function versetzt(r: Regner, p: Punkt): Regner {
		return { ...r, ort: im_zimmer(garten_von(blatt!, r.raum)!, auf_dem(p)) };
	}
	function bewegt(e: PointerEvent) {
		if (!zug || e.pointerId !== zug.nr || !wahl) return;
		if (!zug.bewegt && Math.hypot(e.clientX - zug.start[0], e.clientY - zug.start[1]) < 4) return;
		zug.bewegt = true;
		const p = punkt(e);
		const r = wahl.r;
		const weit = Math.round(Math.hypot(p[0] - wahl.ort[0], p[1] - wahl.ort[1]) * 10) / 10;
		const neu = zug.was === 'ort' ? versetzt(r, [p[0] + zug.dx, p[1] + zug.dy]) : { ...gestellt(r, r.form === 'eck' ? { vor: weit } : { weit }), richtung: grad_nach(wahl.ort, p) };
		zieht = { id: r.id, w: { ...zieht?.w, ...unterschied(r, neu) } };
	}
	function hoch(e: PointerEvent) {
		finger.delete(e.pointerId);
		if (!zug || e.pointerId !== zug.nr) return;
		const r = zug.bewegt ? zieht : null;
		if (r) setzen(r.id, r.w);
		[zug, zieht] = [null, null];
	}
	function abbruch(e?: PointerEvent) {
		if (e) finger.delete(e.pointerId);
		[zug, zieht] = [null, null];
	}
	const RICHTUNGEN = { ArrowLeft: ['links', -1, 0], ArrowRight: ['rechts', 1, 0], ArrowUp: ['oben', 0, -1], ArrowDown: ['unten', 0, 1] } as const;
	function schieben(x: number, y: number, weit: number) {
		if (!wahl) return;
		const p = auf_dem([wahl.ort[0] + x * weit, wahl.ort[1] + y * weit]);
		aendern(versetzt(wahl.r, p), RUHE);
		ansagen(wo(p));
	}
	/** Wo er steht, für VoiceOver. */
	const wo = ([x, y]: Punkt) => `${meter(x - blatt!.rahmen[0])} von links, ${meter(y - blatt!.rahmen[1])} von oben`;
	function taste(e: KeyboardEvent) {
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		if (e.key === 'Escape' && gewaehlt) gewaehlt = null;
		else if (wahl && Object.hasOwn(RICHTUNGEN, e.key)) {
			const [, x, y] = RICHTUNGEN[e.key as keyof typeof RICHTUNGEN];
			schieben(x, y, e.shiftKey ? 1 : 0.1);
		} else return;
		e.preventDefault();
	}

	const meter = (n: number) => `${n.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}\u00a0m`;
	const zone = (r: Regner) => (r.ventil ? (ventile.find((v) => v.id === r.ventil)?.name ?? 'Zone nicht mehr da') : 'noch keine Zone');
	const heim = $derived(zurueck_nach(verlauf.davor, live.haus));
	const x_von = ([x]: Punkt) => ((x - blatt!.rahmen[0]) / blatt!.rahmen[2]) * 100;
	const y_von = ([, y]: Punkt) => ((y - blatt!.rahmen[1]) / blatt!.rahmen[3]) * 100;
</script>

<svelte:head><title>Regner – Hus</title></svelte:head>

{#snippet regler(was: string, wert: string, w: number, [min, max]: readonly [number, number], schritt: number, tun: (n: number) => Regner)}
	<label class="regler"><span class="kopfzeile" aria-hidden="true"><span>{was}</span><span class="wert">{wert}</span></span><input type="range" aria-label={was} {min} {max} step={schritt} value={w} aria-valuetext={wert} style:--voll="{((w - min) / (max - min)) * 100}%" oninput={(e) => aendern(tun(Number(e.currentTarget.value)), RUHE)} onchange={(e) => aendern(tun(Number(e.currentTarget.value)))} /></label>
{/snippet}

<Seite titel="Regner" zurueck={heim} breit>
	<Leitungsband {live} />
	{#if blatt}
		<p class="stand">Läuft eine Zone, wird im Grundriss blau, was ihre Regner beregnen.</p>
		<div class="spalten">
			<div class="plan">
				<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
				<div class="flaeche" class:zieht={!!wahl} bind:this={flaeche_el} role="group" tabindex="0" aria-label={wahl ? `${name(wahl.r)} verschieben mit den Pfeiltasten` : 'Garten'} onpointerdown={runter} onpointermove={bewegt} onpointerup={hoch} onpointercancel={abbruch} onkeydown={taste}>
					<Planausschnitt {blatt} haus={ohne_wasser} sicht={blatt.rahmen}>
						<svg viewBox={blatt.rahmen.join(' ')} aria-hidden="true">
							{#each auf as x (x.r.id)}<path class="nass" class:gewaehlt={x === wahl} class:an={probe && !!wahl?.r.ventil && x.r.ventil === wahl.r.ventil} d={flaeche(x.r, x.ort)} />{/each}
						</svg>
						{#each auf as x (x.r.id)}<span class="punkt" class:gewaehlt={x === wahl} style:left="{x_von(x.ort)}%" style:top="{y_von(x.ort)}%"></span>{/each}
						{#if wahl}<span class="punkt am-rand" style:left="{x_von(griff_bei(wahl))}%" style:top="{y_von(griff_bei(wahl))}%"></span>{/if}
					</Planausschnitt>
				</div>
				<p class="fuss">{wahl ? 'Ziehen verschiebt ihn. Der kleine Punkt stellt Richtung und Reichweite.' : auf.length ? 'Tippe auf einen Regner, um ihn zu verschieben oder einzustellen.' : 'Noch steht hier keiner.'}</p>
			</div>
			<div class="rechts">
				{#if wahl}
					{@const r = wahl.r}
					{@const m = MODELLE[r.modell]}
					<section class="karte" bind:this={karte} tabindex="-1" aria-label="{name(r)}, {zone(r)}, {wo(wahl.ort)}">
						<div class="wer"><span class="worte"><b>{name(r)}</b><span>{zone(r)}</span></span><button type="button" class="kapselknopf" onclick={() => (gewaehlt = null)}>Fertig</button></div>
						<div class="nur-vorlesen" role="group" aria-label="Verschieben">{#each Object.values(RICHTUNGEN) as [wohin, x, y] (wohin)}<button type="button" tabindex="-1" onclick={() => schieben(x, y, 0.5)}>Einen halben Meter nach {wohin}</button>{/each}</div>
						<label class="regler reihe"><span>Zone</span>
							<select value={r.ventil ?? ''} onchange={(e) => { const { ventil: _, ...ohne } = r; aendern((e.currentTarget.value ? { ...ohne, ventil: e.currentTarget.value } : ohne) as Regner); }}>
								<option value="">keine</option>
								{#each ventile as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
								{#if r.ventil && !ventile.some((v) => v.id === r.ventil)}<option value={r.ventil}>{zone(r)}</option>{/if}
							</select>
						</label>
						{#if !ventile.length}<p class="hinweis">Zonen erscheinen hier, sobald ihre Ventile in Hus eingeblendet sind.</p>{/if}
						{#if r.modell === 'anderer'}
							<div class="regler reihe"><span>Form</span><div class="segmente" role="group" aria-label="Form"><button type="button" aria-pressed={r.form === 'kreis'} onclick={() => aendern(umgeformt(r, 'kreis'))}>Kreis</button><button type="button" aria-pressed={r.form === 'eck'} onclick={() => aendern(umgeformt(r, 'eck'))}>Viereck</button></div></div>
						{/if}
						{#if r.form === 'eck'}
							{@render regler('Nach vorn', meter(r.vor), r.vor, [0, m.lang[1]], 0.1, (vor) => gestellt(r, { vor }))}
							{@render regler('Nach hinten', meter(r.hinter), r.hinter, [0, m.lang[1]], 0.1, (hinter) => gestellt(r, { hinter }))}
							{@render regler('Breite', meter(r.breit), r.breit, m.breit, 0.1, (breit) => gestellt(r, { breit }))}
						{:else}
							{@render regler('Radius', meter(r.weit), r.weit, m.weit, 0.1, (weit) => gestellt(r, { weit }))}
							{@render regler('Ausschnitt', r.winkel === 360 ? 'rundum' : `${r.winkel}°`, r.winkel, m.winkel, 5, (winkel) => gestellt(r, { winkel }))}
						{/if}
						{#if r.form === 'eck' || r.winkel < 360}{@render regler('Richtung', `${r.richtung}°`, r.richtung, [0, 360], 1, (richtung) => ({ ...r, richtung }))}{/if}
					</section>
					<ul class="liste knoepfe">
						{#if r.ventil}<li><button type="button" class="zeile knopf" aria-pressed={probe} onclick={() => (probe = !probe)}>{probe ? 'Wieder blass zeigen' : 'Zeigen, wie es läuft'}</button></li>{/if}
						<li><button type="button" class="zeile knopf zerstoerend" onclick={() => weg(r)}>Regner entfernen</button></li>
					</ul>
				{:else}
					{#if auf.length}
						<section class="gruppe"><h2>Im Garten</h2>
							<ul class="liste">{#each auf as { r } (r.id)}<li><button type="button" class="zeile" onclick={() => void waehlen(r.id)}><span class="haupt">{name(r)}</span><span class="wert">{zone(r)}</span><span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span></button></li>{/each}</ul>
						</section>
					{/if}
					<section class="gruppe"><h2>Hinzufügen</h2>
						<ul class="liste">{#each Object.entries(MODELLE) as [id, m] (id)}<li><button type="button" class="zeile knopf" onclick={() => dazu(id as Modell)}>{m.name}</button></li>{/each}</ul>
					</section>
				{/if}
			</div>
		</div>
	{:else}
		<p class="band">Regner brauchen einen Garten im Grundriss, und den gibt es hier noch nicht.</p>
	{/if}
</Seite>

<style>
	.flaeche {
		cursor: pointer;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		-webkit-tap-highlight-color: transparent;
	}

	.flaeche.zieht {
		cursor: move;
		touch-action: none;
	}

	svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		overflow: hidden;
		pointer-events: none;
	}

	.nass {
		--wasser: #2f7fc1;
		fill: var(--wasser);
		fill-opacity: 0.16;
		stroke: var(--wasser);
		stroke-opacity: 0.55;
		stroke-width: 0.07;
	}

	.nass.gewaehlt {
		stroke-opacity: 1;
		stroke-width: 0.12;
	}

	.nass.an {
		fill-opacity: 0.42;
	}

	.punkt {
		position: absolute;
		width: 15px;
		height: 15px;
		margin: -7.5px 0 0 -7.5px;
		border: 2.5px solid var(--akzent);
		border-radius: 50%;
		background: var(--flaeche-hoch);
		pointer-events: none;
	}

	.punkt.gewaehlt {
		border-color: var(--flaeche-hoch);
		background: var(--akzent);
		outline: 2px solid var(--akzent);
	}

	.punkt.am-rand {
		width: 13px;
		height: 13px;
		margin: -6.5px 0 0 -6.5px;
	}

	.fuss {
		margin: 0;
		padding: var(--raum-2) var(--raum-4) var(--raum-4);
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.karte {
		margin: 0 0 var(--raum-5);
		padding: var(--raum-1) var(--raum-4) var(--raum-2);
		border-radius: var(--radius);
		background: var(--flaeche);
	}

	.hinweis {
		margin: 0;
		padding-bottom: var(--raum-2);
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.karte:focus {
		outline: none;
	}

	.wer,
	.reihe {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-3);
	}

	.wer {
		padding: 10px 0;
	}

	.worte {
		min-width: 0;
		display: flex;
		flex-direction: column;
		line-height: 1.25;
	}

	.worte span {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
	}

	.regler {
		display: block;
		padding: 9px 0 6px;
		border-top: 0.5px solid var(--linie);
	}

	.regler.reihe {
		display: flex;
		min-height: 48px;
	}

	.reihe .segmente {
		flex: 0 1 200px;
		margin: 0;
	}

	select {
		min-width: 0;
		max-width: 65%;
		min-height: 36px;
		border: 0;
		background: none;
		color: var(--akzent);
		font: inherit;
		text-align: right;
		text-align-last: right;
	}

	.kopfzeile {
		display: flex;
		justify-content: space-between;
		gap: var(--raum-3);
	}

	.kopfzeile .wert {
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	input[type='range'] {
		-webkit-appearance: none;
		appearance: none;
		display: block;
		width: 100%;
		height: 32px;
		margin: 0;
		background: none;
		cursor: pointer;
	}

	input[type='range']::-webkit-slider-runnable-track {
		height: 5px;
		border-radius: 3px;
		background: linear-gradient(90deg, var(--akzent) var(--voll), var(--ruhend) var(--voll));
	}

	input[type='range']::-moz-range-track {
		height: 5px;
		border-radius: 3px;
		background: linear-gradient(90deg, var(--akzent) var(--voll), var(--ruhend) var(--voll));
	}

	input[type='range']::-webkit-slider-thumb {
		-webkit-appearance: none;
		width: 26px;
		height: 26px;
		margin-top: -10.5px;
		border-radius: 50%;
		background: #fff;
		box-shadow: 0 1px 5px rgb(0 0 0 / 0.3), 0 0 0 0.5px rgb(0 0 0 / 0.08);
	}

	input[type='range']::-moz-range-thumb {
		width: 26px;
		height: 26px;
		border: 0;
		border-radius: 50%;
		background: #fff;
		box-shadow: 0 1px 5px rgb(0 0 0 / 0.3);
	}

	.liste .zeile {
		cursor: pointer;
	}

	.knoepfe {
		margin-bottom: var(--raum-5);
	}

	@media (min-width: 1000px) {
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
</style>
