<script lang="ts">
	/**
	 * Ein Stück des Grundrisses, etwa ein Zimmer, in der Breite, die da ist. Was darüber
	 * liegen soll (Leuchten zum Antippen), kommt als Inhalt und rechnet mit `sicht`.
	 */
	import type { Snippet } from 'svelte';
	import type { Rechteck } from '#lib/flaechen';
	import type { Blatt as Seite } from '#lib/grundriss';
	import type { Haus } from '#lib/haus';
	import Blatt from './Blatt.svelte';

	let { blatt, haus, sicht, ungewiss = false, mit_licht = true, children }: { blatt: Seite; haus: Haus; /** Was zu sehen ist, in Metern. */ sicht: Rechteck; /** Siehe Blatt.svelte. */ ungewiss?: boolean; mit_licht?: boolean; children?: Snippet } = $props();

	const mal = $derived(blatt.rahmen[2] / sicht[2]);
	const verschoben = $derived([((blatt.rahmen[0] - sicht[0]) / blatt.rahmen[2]) * 100, ((blatt.rahmen[1] - sicht[1]) / blatt.rahmen[3]) * 100]);
</script>

<!-- Der Plan bleibt eckig, auch ein Stück daraus: Das Haus ist gebaut wie gezeichnet. -->
<div class="ausschnitt" data-bild="plan:{blatt.id}" data-sicht={sicht.join(' ')} style:aspect-ratio="{sicht[2]} / {sicht[3]}">
	<div class="ganz" style:transform="scale({mal}) translate({verschoben[0]}%, {verschoben[1]}%)" inert>
		<Blatt {blatt} {haus} nur_bild {ungewiss} {mit_licht} />
	</div>
	{@render children?.()}
</div>

<style>
	.ausschnitt {
		position: relative;
		overflow: hidden;
	}

	.ganz {
		transform-origin: 0 0;
	}
</style>
