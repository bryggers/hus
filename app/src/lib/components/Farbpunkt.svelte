<script lang="ts">
	/** Der Punkt rechts in einer Lampenkachel: welche Farbe oder welchen Weißton sie gerade hat. Ein Tipp wählt sie für die Bänder darunter oder öffnet sie. */
	let { css, name, gewaehlt, onclick }: { /** Leer: Sie ist aus und sagt es nicht (lib/raumlicht.ts › punkt_css). */ css: string; name: string; /** Fehlt: Er öffnet ein Blatt. */ gewaehlt?: boolean; onclick: () => void } = $props();
</script>

<button type="button" class="punkt" aria-label="Farbe von {name}" aria-pressed={gewaehlt} aria-haspopup={gewaehlt === undefined ? 'dialog' : undefined} {onclick}><span class:leer={!css} style:background-color={css || null}></span></button>

<style>
	.punkt {
		position: absolute;
		inset: 0 0 0 auto;
		z-index: 2;
		display: grid;
		place-items: center;
		width: 44px;
		padding: 0;
		border: 0;
		border-radius: 0 var(--radius) var(--radius) 0;
		background: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	span {
		width: 26px;
		height: 26px;
		border: 2.5px solid #fff;
		border-radius: 50%;
		box-shadow: 0 1px 4px rgb(0 0 0 / 0.3);
	}

	/* Aus: Welche Farbe sie hätte, sagt eine Lampe dann nicht. */
	.leer {
		border-color: var(--text-dritt);
		box-shadow: none;
	}
</style>
