<script lang="ts">
	/**
	 * Strom als Kurve, jeder Messwert, keine Mittel: grün über der Null geht
	 * ins Netz, blau darunter kommt heraus, dazu die Sonne als Linie und ein
	 * Speicher als dünne graue. Mit dem Finger oder der Maus steht da, wie viel
	 * es war und wer es zog. Darunter, auf derselben Zeitachse, wann welches
	 * Gerät lief.
	 */
	import { am_finger, kw, kwh_text, mengen_text, type Kurve } from '#lib/strom';
	import { ABSTAND, achsenschrift, stunde_satz, stunden, zeichnen } from '#lib/stromgraph';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { uhrzeit, uhrzeit_genau } from '#lib/zeit';

	let { k }: { k: Kurve } = $props();

	let breite = $state(0);
	let innen = $state(0);
	let marke = $state<number | null>(null);
	let flaeche: HTMLDivElement | undefined = $state();
	const id = $props.id();
	/** Schrift der Achsen. Der Platz rechts dafür wächst mit. Die Höhe des Ganzen ändert sich mit der Schrift, also auch, wenn jemand sie bei offener App umstellt. */
	let graph_hoch = $state(0);
	const schrift = $derived((void graph_hoch, breite ? achsenschrift() : 11));

	const weit = $derived(breite >= 640);
	const hoehe = $derived(weit ? 420 : 280);
	const z = $derived(zeichnen(k, Math.max(breite, 200), hoehe, ((weit ? 52 : 40) * schrift) / 11, schrift));

	const m = $derived.by(() => {
		const f = marke === null ? null : am_finger(k, marke);
		return f && { ...f, x: z.x(marke!), y: z.y(f.netz), zeit: (k.schritt < 30 ? uhrzeit_genau : uhrzeit)(new Date((k.start + marke! * k.schritt) * 1000)) };
	});

	function zeigen(e: PointerEvent) {
		if (!flaeche) return;
		const x = e.clientX - flaeche.getBoundingClientRect().left;
		marke = x > z.W + 8 ? null : Math.round(Math.min(1, Math.max(0, x / z.W)) * (k.n - 1));
	}
	/* Mit der Maus verschwindet die Marke beim Verlassen, nach dem Finger bleibt sie zum Lesen stehen. */
	const verlassen = (e: PointerEvent) => {
		if (e.pointerType === 'mouse') marke = null;
	};
	function daneben(e: PointerEvent) {
		if (marke !== null && !flaeche?.contains(e.target as Node)) marke = null;
	}
	function taste(e: KeyboardEvent) {
		const schritt = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
		if (schritt) marke = Math.min(k.n - 1, Math.max(0, (marke ?? k.n - 1) + schritt * (e.shiftKey ? 20 : 2)));
		else if (e.key === 'Escape' && marke !== null) marke = null;
		else return;
		e.preventDefault();
	}
	const kasten_links = $derived(m ? Math.min(Math.max(m.x + 12 + innen > z.W ? m.x - innen - 12 : m.x + 12, 0), Math.max(0, z.W - innen)) : 0);
	/* Schlüssel ist überall die Stelle: Zwei Geräte dürfen gleich heißen, eins auch „Rest“, und im Herbst gibt es zwei Uhr zweimal. */
	const spur_n = $derived(Math.max(1, Math.ceil((k.n * k.schritt) / k.spur_schritt)));
</script>

<svelte:window onpointerdown={daneben} />

<div class="graph" bind:clientWidth={breite} bind:clientHeight={graph_hoch}>
	{#if breite > 0}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
		<div
			class="flaeche"
			bind:this={flaeche}
			role="img"
			tabindex="0"
			aria-label="Strom von {uhrzeit(new Date(k.start * 1000))} bis {uhrzeit(new Date((k.start + k.n * k.schritt) * 1000))} Uhr: {mengen_text(k.summen)}. Darunter steht es Stunde für Stunde, in Kilowattstunden."
			onpointerdown={zeigen}
			onpointermove={(e) => (e.pointerType === 'mouse' || e.buttons) && zeigen(e)}
			onpointerleave={verlassen}
			onkeydown={taste}
		>
			<svg width={z.b} height={z.h} viewBox="0 0 {z.b} {z.h}" aria-hidden="true" style:font-size="{schrift}px">
				<defs>
					<linearGradient id="{id}-v" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2={z.H}>
						<stop offset={z.null_y / z.H} stop-color="var(--einspeisung)" />
						<stop offset={z.null_y / z.H} stop-color="var(--netz)" />
					</linearGradient>
				</defs>
				{#each z.waagerecht as g (g.y)}
					<path d="M0 {g.y}H{z.W}" class="gitter" class:null={g.null} />
					<text x={z.W + ABSTAND} y={g.y + 4}>{g.text}</text>
				{/each}
				{#each z.senkrecht as g (g.x)}
					<path d="M{g.x} 0V{z.H}" class="gitter" />
					<text x={g.x} y={z.h - 4} text-anchor="middle">{g.text}</text>
				{/each}
				<path d={z.flaeche} fill="url(#{id}-v)" opacity="0.22" />
				<path d={z.linie} fill="none" stroke="url(#{id}-v)" stroke-width="1.2" stroke-linejoin="round" />
				<path d={z.sonne} fill="none" stroke="var(--sonne)" stroke-width="2" stroke-linejoin="round" />
				<path d={z.speicher} fill="none" stroke="var(--speicher)" stroke-width="1.5" stroke-linejoin="round" />
				{#if z.null_y > 34}<text x="4" y={schrift + 1} class="wohin">ins Netz</text>{/if}
				{#if z.H - z.null_y > 34}<text x="4" y={z.H - 6} class="wohin">aus dem Netz</text>{/if}
				{#if m}
					<path d="M{m.x} 0V{z.H}" class="marke" />
					<circle cx={m.x} cy={m.y} r="4.5" fill={m.netz < 0 ? 'var(--einspeisung)' : 'var(--netz)'} stroke="var(--flaeche)" stroke-width="2" />
				{/if}
			</svg>
			{#if m}
				<div class="kasten" bind:clientWidth={innen} style:left="{kasten_links}px" style:top="{m.y > z.H / 2 ? 6 : Math.max(6, z.H - 26 - 19 * (m.zeilen.length + 1))}px">
					<b>{m.zeit}&nbsp;· {kw(Math.abs(m.netz))}</b>
					<span class="woher">{m.netz < 0 ? 'ins Netz' : 'aus dem Netz'}</span>
					{#each m.zeilen as g, i (i)}<span class="wer"><span>{g.name}</span><span>{kw(g.watt)}</span></span>{/each}
				</div>
			{/if}
		</div>
		{#if k.spuren.length}
			<ul class="spuren" style:width="{z.W}px">
				{#each k.spuren as s, i (i)}
					<li>
						<span class="zeile-oben" {...EIN_SATZ}><span>{s.name}</span><span class="menge">{kwh_text(s.kwh)}</span></span>
						<svg width={z.W} height="9" viewBox="0 0 {z.W} 9" aria-hidden="true">
							<path d="M0 5.5H{z.W}" class="gitter null" />
							{#each s.laeufe as [von, bis] (von)}
								<rect x={(von / spur_n) * z.W} y="1.5" width={Math.max(2.5, ((bis - von) / spur_n) * z.W)} height="7.5" rx="2" fill="var(--netz)" />
							{/each}
							{#if m}<path d="M{m.x} 0V9" class="marke" />{/if}
						</svg>
					</li>
				{/each}
			</ul>
		{/if}
		<!-- Je Stunde ein Satz: In einer Tabelle läse VoiceOver jede Zelle einzeln. -->
		<ul class="nur-vorlesen je-stunde">
			{#each stunden(k) as s, i (i)}<li><span {...EIN_SATZ}>{stunde_satz(s)}</span></li>{/each}
		</ul>
	{:else}
		<div class="flaeche leer"></div>
	{/if}
</div>

<style>
	/* Sonst ist jeder Aufzählungspunkt ein eigener Halt. */
	.je-stunde {
		list-style: none;
	}

	.graph {
		position: relative;
		min-width: 0;
	}

	.flaeche {
		position: relative;
		touch-action: pan-y;
		cursor: crosshair;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
	}

	.leer {
		height: 280px;
	}

	svg {
		display: block;
		overflow: visible;
	}

	text {
		fill: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	/* Hier läuft manchmal eine Linie durch, etwa die vom Speicher. */
	.wohin {
		paint-order: stroke;
		stroke: var(--flaeche);
		stroke-width: 4px;
		stroke-linejoin: round;
	}

	.gitter {
		stroke: var(--linie);
		stroke-width: 0.5;
	}

	.gitter.null {
		stroke-width: 1;
	}

	.marke {
		stroke: var(--text);
		stroke-width: 1;
		opacity: 0.55;
	}

	.kasten {
		position: absolute;
		display: grid;
		min-width: 9.5rem;
		padding: 7px 10px 8px;
		border-radius: 10px;
		background: var(--flaeche-hoch);
		box-shadow:
			0 0 0 0.5px var(--linie),
			0 4px 16px rgb(0 0 0 / 0.14);
		font-size: var(--fussnote);
		line-height: 19px;
		white-space: nowrap;
		pointer-events: none;
		font-variant-numeric: tabular-nums;
	}

	.kasten b {
		font-weight: 600;
	}

	.woher {
		color: var(--text-zweit);
	}

	.wer {
		display: flex;
		justify-content: space-between;
		gap: var(--raum-4);
	}

	.wer > :first-child {
		color: var(--text-zweit);
	}

	.spuren {
		list-style: none;
		margin: var(--raum-2) 0 0;
		padding: 0;
	}

	.spuren li {
		margin-top: 9px;
		font-size: var(--fussnote);
		line-height: 1.25;
	}

	.zeile-oben {
		display: flex;
		justify-content: space-between;
		gap: var(--raum-3);
	}

	.zeile-oben > :first-child {
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.menge {
		flex: none;
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	/* Der Kasten am Finger rechnet mit 19 px je Zeile und bleibt deshalb klein. */
	.kasten {
		font-size: min(var(--fussnote), 15px);
	}

	/* Bei großer Schrift steht die Menge unter dem Namen, statt ihn zu kürzen. */
	@container style(--ab-ax1: 1px) {
		.zeile-oben {
			flex-wrap: wrap;
		}

		.zeile-oben > :first-child {
			white-space: normal;
		}
	}
</style>
