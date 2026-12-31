<script lang="ts">
	import { pfad } from '#lib/pfad';
	import type { Bildausschnitt } from '#lib/wand';

	let { weg, alt = '', ausschnitt, hell = 1, onfehler }: {
		weg: string; alt?: string; ausschnitt?: Bildausschnitt; hell?: number; onfehler: () => void;
	} = $props();
</script>

<img src={pfad(weg)} {alt} onerror={onfehler} style:--breit={ausschnitt ? 100 / ausschnitt.breit : 1}
	style:--x={ausschnitt?.x ?? 0} style:--y={ausschnitt?.y ?? 0} style:--hell={hell} />

<style>
	/* Die Vorschau zeigt denselben Ausschnitt und dieselben gedämpften Farben wie die Wand. */
	img {
		position: absolute;
		left: calc(var(--x) * var(--breit) * -1%);
		top: calc(var(--y) * var(--breit) * -1%);
		width: calc(var(--breit) * 100%);
		height: calc(var(--breit) * 100%);
		max-width: none;
		object-fit: cover;
		filter: brightness(calc(var(--hell) * 0.92)) saturate(0.85);
	}
</style>
