<script lang="ts">
	import { onMount } from 'svelte';
	import Anmeldeseite from '#lib/components/Anmeldeseite.svelte';
	import { pfad } from '#lib/pfad';

	let code = $state('');
	let fehler = $state('');
	let wartet = $state(false);
	let hier = false;
	let timer: ReturnType<typeof setTimeout>;

	async function fragen(anfangen: boolean) {
		fehler = '';
		const r = await fetch(pfad('/anmelden/bildschirm/code'), {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ aktion: anfangen ? 'beginnen' : 'nachsehen' }),
			cache: 'no-store',
			signal: AbortSignal.timeout(10_000)
		}).catch(() => null);
		const stand = await r?.json().catch(() => null);
		if (!hier) return;
		// In einem zweiten Tab könnte die Anmeldung bereits fertig sein.
		if (stand?.verbunden) return location.replace(pfad('/wand'));
		if (r && r.status < 500 && !stand?.code) {
			code = '';
			fehler = stand?.fehler || 'Hus konnte den Code nicht laden. Prüfe die Adresse auf deinem Handy.';
			return;
		}
		wartet = !stand?.code;
		code = stand?.code ?? '';
		timer = setTimeout(() => void fragen(anfangen && wartet), wartet ? 5000 : 3000);
	}

	onMount(() => {
		hier = true;
		void fragen(true);
		return () => {
			hier = false;
			clearTimeout(timer);
		};
	});
</script>

<Anmeldeseite titel="Bildschirm verbinden" symbol="fernseher">
	{#if fehler}
		<p class="meldung" role="alert">{fehler}</p>
		<button class="haupt" type="button" onclick={() => void fragen(true)}>Neuer Code</button>
	{:else if code}
		<p class="code" role="status" aria-label={code.split('').join(' ')}>{code.slice(0, 4)} {code.slice(4)}</p>
		<p>Öffne Hus auf deinem Handy. Gib den Code unter <strong>Einstellungen › Bildschirme › Bildschirm verbinden</strong> ein.</p>
		<p class="klein">Der Code gilt fünf Minuten. Nach der Bestätigung öffnet sich die Wandansicht von selbst.</p>
	{:else}
		<p role="status">{wartet ? 'Keine Verbindung zu Hus. Der Bildschirm versucht es gleich erneut.' : 'Hus holt den Code …'}</p>
	{/if}
	<a class="neben" href={pfad('/anmelden')}>Zur Anmeldung</a>
</Anmeldeseite>

<style>
	.code {
		font-variant-numeric: tabular-nums;
		font-size: clamp(1.75rem, 11vw, 3.6rem);
		font-weight: 600;
		white-space: nowrap;
	}
</style>
