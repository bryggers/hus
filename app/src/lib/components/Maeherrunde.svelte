<script module lang="ts">
	/** Eins nach dem anderen: Der Server holt sie auch so, und alle zugleich liefen zusammen in die Frist. */
	let dran: Promise<unknown> = Promise.resolve();
</script>

<script lang="ts">
	/**
	 * Eine Runde aus dem Fahrtenbuch eines Mähroboters: sein Rasen, hell, wo er gemäht hat, darunter der Tag und
	 * wie lange es dauerte, oder was ihn aufhielt. Steht im Grundriss, wo seine Karte liegt, ist das Bild so
	 * gedreht wie dort und zeigt auch das Haus.
	 */
	import { onMount } from 'svelte';
	import { huelle, z, type Rechteck } from '#lib/flaechen';
	import type { Blatt, PlanMaeher } from '#lib/grundriss';
	import { anfragen } from '#lib/live.svelte';
	import { aufs_blatt, FUER_SICH, lage_von, linienzug, maeher_pfad, runde_text, type Fahrt, type Linien, type Rasen, type Runde } from '#lib/maeher';
	import { EIN_SATZ } from '#lib/vorlesen';
	import { tag_name } from '#lib/zeit';

	let { id, runde, rasen, blatt, plaene, jetzt }: { id: string; runde: Runde; rasen: Omit<Rasen, 'bahnen'> | null; blatt: Blatt | undefined; /** Wo seine Karten liegen. */ plaene: PlanMaeher[]; jetzt: Date } = $props();

	let fahrt = $state.raw<Fahrt | null>(null);
	let fehlt = $state(false);
	onMount(() => {
		let weg = false;
		dran = dran.then(() => weg || anfragen<Fahrt>(`${maeher_pfad(id)}/runde/${runde.am}`).then((f) => (fahrt = f), () => (fehlt = true)));
		return () => void (weg = true);
	});

	const karte = $derived(fahrt ?? rasen);
	const lage = $derived(karte && lage_von(plaene, karte.karte));
	const wie = $derived(lage || FUER_SICH);
	/** Der Rasen mit etwas Rand, in Metern. */
	function um(l: Linien): Rechteck {
		const f = aufs_blatt(wie);
		const p = l.flatMap((q) => Array.from({ length: q.length >> 1 }, (_, i) => f(q[2 * i], q[2 * i + 1])));
		const [x, y, b, t] = huelle(p.map(([px, py]): Rechteck => [px, py, 0, 0]));
		return [z(x - 0.5), z(y - 0.5), z(b + 1), z(t + 1)];
	}
	const rahmen = $derived(karte ? um(karte.flaechen) : null);
	const haeuser = $derived(lage && blatt ? blatt.zimmer.filter((x) => x.art !== 'boden').map((x) => x.flaeche).join('') : '');
	const text = $derived(runde_text(runde, fahrt?.was));
</script>

<li>
	<svg class:da={!!fahrt} viewBox={rahmen?.join(' ') ?? '0 0 4 3'} aria-hidden="true">
		{#if karte}
			<path class="rasen" d={linienzug(karte.flaechen, wie, true)} />
			{#if haeuser}<path class="haus" d={haeuser} />{/if}
			{#if fahrt}<path class="bahn" d={linienzug(fahrt.bahnen, wie)} />{/if}
		{/if}
	</svg>
	<div class="worte" {...EIN_SATZ}>
		<b>{tag_name(new Date(runde.am * 1000), jetzt)}</b>
		<!-- Bevor das Bild da ist, weiß Hus nicht, ob ihm etwas dazwischenkam. -->
		<span class:offen={!!fahrt?.was} class:wartet={!fahrt && !fehlt}>{text || ' '}</span>
	</div>
</li>

<style>
	li {
		display: flex;
		flex-direction: column;
		min-width: 0;
		padding: 8px 8px 7px;
		border-radius: var(--radius);
		background: var(--flaeche);
		font-size: var(--bildunterschrift);
		line-height: 1.3;
		color: var(--text-zweit);
	}

	.worte {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	/* Alle gleich groß, sonst ragte die Runde auf einer schmalen Karte unter den anderen heraus. */
	svg {
		display: block;
		width: 100%;
		aspect-ratio: 11 / 8;
		margin-bottom: 5px;
		overflow: hidden;
	}

	b {
		font-weight: 600;
		color: var(--text);
	}

	.offen {
		font-weight: 600;
		color: var(--offen);
	}

	.wartet {
		visibility: hidden;
	}

	/* Blass, solange Hus nicht weiß, wo er war: Dunkel hieße, dort hat er nicht gemäht. */
	.rasen {
		fill: var(--rasen);
		opacity: 0.4;
	}

	.da .rasen {
		opacity: 1;
	}

	.haus {
		fill: var(--haus);
	}

	.bahn {
		fill: none;
		stroke: var(--bahn);
		stroke-width: 0.24;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	li {
		--rasen: #cfdcc6;
		--bahn: #f3f8ee;
		--haus: #64778f;
	}

	@media (prefers-color-scheme: dark) {
		li {
			--rasen: #1c2416;
			--bahn: #4d6139;
			--haus: #40536c;
		}
	}
</style>
