<script lang="ts">
	/**
	 * Die Leuchten als Punkte und Bänder über einem Ausschnitt des Grundrisses: gefüllt, was
	 * brennt, sonst ein Ring. Nur gezeichnet, getippt wird auf die Fläche darunter.
	 */
	import type { Punkt, Rechteck } from '#lib/flaechen';
	import type { Quelle } from '#lib/leuchten';

	let {
		l,
		sicht,
		hell,
		gewaehlt = [],
		stelle = 0,
		reichweite,
		einzeln = false,
		wahl
	}: {
		l: Quelle[];
		sicht: Rechteck;
		/** Prozent je Leuchtmittel. */
		hell: Map<string, number>;
		/** Hervorgehoben, das erste am stärksten. */
		gewaehlt?: string[];
		/** Welche Stelle des ersten, wenn es mehrere hat. */
		stelle?: number;
		/** So weit reicht der Schein des ersten, in Metern. */
		reichweite?: number;
		/** Auch eng beieinander jedes für sich, zum Verschieben. */
		einzeln?: boolean;
		/** Diese Lampen sind gerade gemeint, in dieser Farbe. Leer: Sie sagen keine. */
		wahl?: { ids: string[]; farbe: string };
	} = $props();

	const x = ([px]: Punkt) => ((px - sicht[0]) / sicht[2]) * 100;
	const y = ([, py]: Punkt) => ((py - sicht[1]) / sicht[3]) * 100;
	const mit_platz = $derived(l.filter((q) => q.leuchte.ort));
	/** Näher beieinander, und die Leuchtmittel einer Lampe sind eine Reihe, etwa über dem Esstisch. */
	const ENG = 0.45;
	type Marke = { id: string; stelle: number; ids: string[]; linie: Punkt[] };
	const marken = $derived.by(() => {
		const r: Marke[] = [];
		for (const lampe of new Set(mit_platz.map((q) => q.leuchte.lampe))) {
			const teile = mit_platz.filter((q) => q.leuchte.lampe === lampe);
			const punkte = teile.flatMap((q) => (q.stellen[0].bis ? [] : q.stellen.map((x, i) => ({ id: q.leuchte.id, stelle: i, ort: x.ort })))).sort((a, b) => a.ort[0] - b.ort[0] || a.ort[1] - b.ort[1]);
			for (const q of teile) if (q.stellen[0].bis) r.push({ id: q.leuchte.id, stelle: 0, ids: [q.leuchte.id], linie: [q.stellen[0].ort, q.stellen[0].bis] });
			let reihe: Marke | undefined;
			for (const { id, stelle: nr, ort } of punkte) {
				const davor = reihe?.linie.at(-1);
				if (einzeln || !reihe || !davor || Math.hypot(davor[0] - ort[0], davor[1] - ort[1]) > ENG) r.push((reihe = { id, stelle: nr, ids: [id], linie: [ort] }));
				else (reihe.ids.push(id), reihe.linie.push(ort));
			}
		}
		return r;
	});
	const brennt = (ids: string[]) => ids.some((id) => hell.get(id));
	const lampe_von = $derived(new Map(l.map((q) => [q.leuchte.id, q.leuchte.lampe])));
	const gemeint = (ids: string[]) => !!wahl && ids.some((id) => wahl.ids.includes(lampe_von.get(id) ?? ''));
	let breite = $state(0);
	const GROSS = 13;
	/** Auch Lampen, die enger hängen als ein Punkt breit ist, sollen als einzelne zu sehen sein. Was nebeneinander hängt, ist gleich groß, auch wenn es verschiedene Lampen sind. */
	const groessen = $derived.by(() => {
		const punkte = marken.filter((m) => m.linie.length === 1);
		const weit = (a: Marke, b: Marke) => (breite ? (Math.hypot(a.linie[0][0] - b.linie[0][0], a.linie[0][1] - b.linie[0][1]) / sicht[2]) * breite : Infinity);
		const r = new Map<Marke, number>();
		for (const anfang of punkte) {
			if (r.has(anfang)) continue;
			const reihe = [anfang];
			let nah = Infinity;
			for (const m of reihe) for (const n of punkte) {
				if (n === m || weit(m, n) > 2 * GROSS) continue;
				nah = Math.min(nah, weit(m, n));
				if (!reihe.includes(n)) reihe.push(n);
			}
			for (const m of reihe) r.set(m, Math.max(7, Math.min(GROSS, nah * 0.95)));
		}
		return r;
	});
	const erste = $derived(mit_platz.find((q) => q.leuchte.id === gewaehlt[0]));
	const mitte = $derived.by((): Punkt | null => {
		const s = erste?.stellen[stelle] ?? erste?.stellen[0];
		return s ? (s.bis ? [(s.ort[0] + s.bis[0]) / 2, (s.ort[1] + s.bis[1]) / 2] : s.ort) : null;
	});
</script>

<div class="punkte" aria-hidden="true" bind:clientWidth={breite}>
	<svg viewBox="0 0 100 100" preserveAspectRatio="none">
		{#each marken as m (`${m.id} ${m.stelle}`)}
			{#if m.linie.length > 1}
				{@const d = `M${m.linie.map((p) => `${x(p)} ${y(p)}`).join('L')}`}
				<path class="band rand" class:an={brennt(m.ids)} class:gewaehlt={m.ids.some((id) => gewaehlt.includes(id)) || gemeint(m.ids)} {d} />
				<path class="band" class:an={brennt(m.ids)} style:stroke={gemeint(m.ids) && wahl?.farbe ? wahl.farbe : null} {d} />
			{/if}
		{/each}
	</svg>
	{#if mitte && reichweite}
		<span class="reichweite" style:left="{x(mitte)}%" style:top="{y(mitte)}%" style:width="{(reichweite / sicht[2]) * 200}%"></span>
	{/if}
	{#each marken as m (`${m.id} ${m.stelle}`)}
		{@const meint = gemeint(m.ids)}
		{@const gross = groessen.get(m) ?? GROSS}
		<!-- Die gemeinte ist größer, solange dicht daneben keine hängt. -->
		{#if m.linie.length === 1}<span class="punkt" style:--gross="{meint && gross === GROSS ? 19 : gross}px" class:an={brennt(m.ids)} class:gemeint={meint} style:background-color={meint && wahl?.farbe ? wahl.farbe : null} class:gewaehlt={gewaehlt.includes(m.id)} class:erster={gewaehlt[0] === m.id && stelle === m.stelle} style:left="{x(m.linie[0])}%" style:top="{y(m.linie[0])}%"></span>{/if}
	{/each}
	{#if erste?.stellen[0].bis}{#each [erste.stellen[0].ort, erste.stellen[0].bis] as p, i (i)}<span class="punkt erster ende" style:left="{x(p)}%" style:top="{y(p)}%"></span>{/each}{/if}
</div>

<style>
	.punkte,
	svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}

	.punkt {
		position: absolute;
		width: var(--gross);
		height: var(--gross);
		margin: calc(var(--gross) / -2) 0 0 calc(var(--gross) / -2);
		border: 2px solid var(--akzent);
		border-radius: 50%;
		background: var(--flaeche-hoch);
		/* Ein Rand in der Farbe des Bodens hebt sie von Möbeln ab. */
		box-shadow: 0 0 0 1.5px var(--flaeche-hoch);
	}

	.punkt.an {
		border-color: #a8780f;
		background: #fffaf0;
	}

	.punkt.gewaehlt {
		box-shadow: 0 0 0 2px var(--flaeche-hoch), 0 0 0 4px var(--akzent);
	}

	.punkt.gemeint {
		z-index: 1;
		border-color: #fff;
		box-shadow: 0 0 0 2.5px var(--akzent), 0 1px 6px rgb(0 0 0 / 0.5);
	}

	.punkt.erster {
		width: 19px;
		height: 19px;
		margin: -9.5px 0 0 -9.5px;
		border-color: var(--flaeche-hoch);
		background: var(--akzent);
		box-shadow: 0 0 0 2px var(--akzent);
	}

	.punkt.ende {
		width: 15px;
		height: 15px;
		margin: -7.5px 0 0 -7.5px;
	}

	.band {
		fill: none;
		stroke: var(--flaeche-hoch);
		stroke-width: 4px;
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
	}

	.band.an {
		stroke: #fffaf0;
	}

	.band.rand {
		stroke: var(--akzent);
		stroke-width: 7.5px;
	}

	.band.rand.an {
		stroke: #a8780f;
	}

	.band.rand.gewaehlt {
		stroke: var(--akzent);
		stroke-width: 10px;
	}

	.reichweite {
		position: absolute;
		aspect-ratio: 1;
		transform: translate(-50%, -50%);
		border: 1.5px dashed var(--akzent);
		border-radius: 50%;
	}
</style>
