<script lang="ts">
	/** Wie das Licht des Fernsehers, vom runden HomePod aus in alle Richtungen. Überall derselbe Maßstab wie im Plan. */
	import type { Punkt, Rechteck } from '#lib/flaechen';
	import { schallfeld } from '#lib/musik';

	let { sicht, umriss, ort, radius }: { sicht: Rechteck; umriss: Punkt[]; ort: Punkt; radius: number } = $props();
	const id = $props.id();
	const feld = $derived(schallfeld(umriss, ort).map((p) => p.join(',')).join(' '));
</script>

<svg class="schall" viewBox={sicht.join(' ')} aria-hidden="true" focusable="false">
	<defs>
		<clipPath id="{id}-wand"><polygon points={feld} /></clipPath>
		<radialGradient id="{id}-klang">
			<stop stop-opacity=".85" />
			<stop offset=".24" stop-opacity=".54" />
			<stop offset=".5" stop-opacity=".26" />
			<stop offset=".78" stop-opacity=".10" />
			<stop offset="1" stop-opacity="0" />
		</radialGradient>
	</defs>
	<g clip-path="url(#{id}-wand)">
		<g transform="translate({ort.join(' ')})">
			<circle r={radius} fill="url(#{id}-klang)" />
			<g class="wellen">
				<circle r={radius * 0.35} opacity=".53" />
				<circle r={radius * 0.59} opacity=".34" />
				<circle r={radius * 0.83} opacity=".19" />
			</g>
			<circle class="gehaeuse" r=".175" />
			<circle class="deckel" r=".102" />
		</g>
	</g>
</svg>

<style>
	.schall {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
		color: var(--plan-schall, #7762c9);
	}
	@media (prefers-color-scheme: dark) {
		.schall {
			color: var(--plan-schall, #a999ff);
		}
	}
	stop {
		stop-color: currentColor;
	}
	.wellen {
		fill: none;
		stroke: currentColor;
		stroke-width: .035;
	}
	.gehaeuse {
		fill: #39364e;
		stroke: #f5f2ff;
		stroke-width: .03;
	}
	.deckel {
		fill: #f5f2ff;
	}
</style>
