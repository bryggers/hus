<script lang="ts">
	import Konto from '#lib/components/Konto.svelte';
	import Unterseite from '#lib/components/Unterseite.svelte';

	let { data } = $props();
</script>

<Unterseite titel="Konto"><Konto {data} /></Unterseite>
