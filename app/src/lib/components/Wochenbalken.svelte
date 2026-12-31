<script lang="ts">
	/** Sieben Tage als Balken, dieselbe Richtung wie die Kurve: oben die Sonne, unten das Netz. Ein Tipp zeigt den Tag genau. */
	import { kwh_text, verbraucht, type Tag } from '#lib/strom';
	import { achsenschrift, balken } from '#lib/stromgraph';

	let { tage }: { tage: Tag[] } = $props();

	let breite = $state(0);
	let gewaehlt = $state<string | null>(null);
	const h = $derived(breite >= 640 ? 380 : 270);
	/** Schrift der Zahlen an den Balken, wie im Stromgraphen. */
	let hoch = $state(0);
	const schrift = $derived((void hoch, breite ? achsenschrift() : 11));
	const z = $derived(balken(tage, h, schrift + 7));
	const spalte = $derived(breite / Math.max(1, tage.length));
	const b = $derived(Math.min(46, spalte - 10));
	const tag = $derived(tage.find((t) => t.tag === gewaehlt) ?? tage.at(-1));
	const voll = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
	/** Ohne Sonne und Speicher kam alles aus dem Netz, dann genügt eine Zahl. */
	function satz(t: Tag): string {
		const l = [t.sonne === undefined ? '' : `${kwh_text(t.sonne)} Sonne`, t.einspeisung >= 0.05 ? `${t.sonne === undefined ? '' : 'davon '}${kwh_text(t.einspeisung)} ins Netz` : '', t.entladen === undefined ? '' : `${kwh_text(t.geladen ?? 0)} geladen, ${kwh_text(t.entladen)} entladen`].filter(Boolean);
		if (!l.length) return `${kwh_text(t.bezug)} verbraucht.`;
		return `${[`${kwh_text(t.bezug)} aus dem Netz`, ...l].join(', ')}.${t.sonne === undefined && t.entladen === undefined ? '' : ` Verbraucht ${kwh_text(verbraucht(t))}.`}`;
	}
	const rund = (n: number) => (n < 0.05 ? '' : n.toLocaleString('de-DE', { maximumFractionDigits: n < 10 ? 1 : 0 }));
</script>

<div class="woche" bind:clientWidth={breite} bind:clientHeight={hoch}>
	{#if breite > 0}
		<svg width={breite} height={h} viewBox="0 0 {breite} {h}" aria-hidden="true" style:font-size="{schrift}px">
			<path d="M0 {z.null_y}H{breite}" class="null" />
			{#each z.balken as t, i (t.tag)}
				{@const x = i * spalte + (spalte - b) / 2}
				<g class:leise={gewaehlt !== null && gewaehlt !== t.tag}>
					{#if t.ins_netz.h > 0.5}<rect {x} y={t.ins_netz.y} width={b} height={t.ins_netz.h} rx="3" fill="var(--einspeisung)" />{/if}
					{#if t.selbst.h > 0.5}<rect {x} y={t.selbst.y} width={b} height={t.selbst.h} rx="3" fill="var(--sonne)" />{/if}
					<rect {x} y={t.netz.y} width={b} height={t.netz.h} rx="3" fill="var(--netz)" />
					<text x={x + b / 2} y={Math.min(t.ins_netz.y, t.selbst.y) - 5} text-anchor="middle">{rund(t.werte.sonne ?? 0)}</text>
					<text x={x + b / 2} y={t.netz.y + t.netz.h + schrift + 2} text-anchor="middle">{rund(t.werte.bezug)}</text>
				</g>
			{/each}
		</svg>
		<div class="tage" style:grid-template-columns="repeat({tage.length}, 1fr)" style:height="{h + 22}px">
			{#each z.balken as t (t.tag)}
				<button type="button" aria-pressed={gewaehlt === t.tag} aria-label={voll.format(new Date(`${t.tag}T12:00:00Z`))} onclick={() => (gewaehlt = gewaehlt === t.tag ? null : t.tag)}>
					<span>{t.name}</span>
				</button>
			{/each}
		</div>
	{/if}
	{#if tag}
		<p aria-live="polite">
			<b>{voll.format(new Date(`${tag.tag}T12:00:00Z`))}</b>
			{satz(tag)}
		</p>
	{/if}
</div>

<style>
	.woche {
		position: relative;
	}

	svg {
		display: block;
	}

	text {
		fill: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	.null {
		stroke: var(--linie);
	}

	g {
		transition: opacity 0.15s ease;
	}

	g.leise {
		opacity: 0.4;
	}

	/* Die ganze Spalte ist das Ziel, nicht nur der Name. */
	.tage {
		position: absolute;
		inset: 0 0 auto;
		display: grid;
	}

	.tage button {
		display: flex;
		align-items: flex-end;
		justify-content: center;
		height: 100%;
		padding: 0;
		border: 0;
		border-radius: var(--radius-klein);
		background: none;
		color: var(--text-zweit);
		font-size: min(var(--fussnote), 17px);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.tage button[aria-pressed='true'] {
		color: var(--text);
		font-weight: 600;
	}

	p {
		margin-top: calc(22px + var(--raum-3));
		font-size: var(--unterzeile);
		color: var(--text-zweit);
	}

	p b {
		display: block;
		color: var(--text);
		font-weight: 600;
	}
</style>
