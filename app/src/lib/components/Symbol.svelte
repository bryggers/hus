<script lang="ts" module>
	import { SYMBOLE, type Symbolname, type Symbolpfad } from '#lib/symbole';

	type Teil = { d: string; versatz?: [number, number]; gerade?: true; umriss?: number };
	const teile_von = (roh: Symbolpfad): Teil[] => (typeof roh === 'string' ? [{ d: roh }] : Array.isArray(roh) ? roh : [roh]);
</script>

<script lang="ts">
	/**
	 * Alle Symbole der App: Framework7 Icons und eigene Zeichnungen im
	 * selben Raster und Strich. Die Pfade stehen in `lib/symbole.ts`,
	 * erzeugt von `werkzeuge/symbole.ts` – ein neues Symbol wird dort
	 * eingetragen, nicht hier und nicht als eigenes `<svg>` in einer Seite.
	 *
	 * icons.md: "Icons share one visual language and match the weight of
	 * adjacent text." Die Größe folgt der Schrift (`em`), die Farbe der
	 * Textfarbe. Gefüllt für den gewählten Tab (tab-bars.md: "Prefer filled
	 * symbols"). Ein unbekannter Name, etwa aus der Datenbank, wird zum
	 * Punkt statt zum Fehler.
	 *
	 * Rein dekorativ (aria-hidden) – die Beschriftung steht immer daneben
	 * oder am Knopf (`aria-label`).
	 */
	let { name, gefuellt = false, groesse = '1.65em' }: { name: Symbolname | (string & {}); gefuellt?: boolean; groesse?: string } = $props();

	const eintrag = $derived((SYMBOLE as Record<string, { strich: Symbolpfad; gefuellt?: Symbolpfad }>)[name]);
	const teile = $derived(eintrag ? teile_von((gefuellt && eintrag.gefuellt) || eintrag.strich) : [{ d: 'M28 20a8 8 0 1 0 .01 0z' }]);
</script>

<svg viewBox="0 0 56 56" style:width={groesse} style:height={groesse} fill="currentColor" aria-hidden="true" focusable="false">
	{#each teile as t, i (i)}
		<path
			d={t.d}
			fill={t.umriss ? 'none' : undefined}
			stroke={t.umriss ? 'currentColor' : undefined}
			stroke-width={t.umriss}
			stroke-linejoin={t.umriss ? 'round' : undefined}
			stroke-linecap={t.umriss ? 'round' : undefined}
			fill-rule={t.gerade ? 'evenodd' : undefined}
			transform={t.versatz ? `translate(${t.versatz[0]} ${t.versatz[1]})` : undefined}
		/>
	{/each}
</svg>

<style>
	/* Steht das Symbol in einer Zeile mit Text, soll seine Mitte auf der
	   optischen Mitte der Schrift liegen: etwa 0,32 em über der
	   Grundlinie, zwischen der Mitte der Klein- und der Großbuchstaben.
	   Gerechnet aus der Größe, damit es bei jedem Symbol stimmt. In
	   Flex und Grid zählt das nicht, dort richtet der Behälter aus. */
	svg {
		flex: none;
		vertical-align: calc(0.32em - var(--g) / 2);
	}
</style>
