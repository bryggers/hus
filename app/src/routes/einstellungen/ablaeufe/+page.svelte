<script lang="ts">
	/** Abläufe anlegen, ändern und ordnen. Der erste steht auf „Jetzt“ zuoberst. Was Hus danach nachsieht, steht gleich hier: Zum Ansehen muss niemand das Formular öffnen. */
	import { afterNavigate, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import AblaufBlatt from '#lib/components/AblaufBlatt.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import Unterseite from '#lib/components/Unterseite.svelte';
	import { aktion } from '#lib/aktion';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { live_holen } from '#lib/live.svelte';
	import { neu_laden } from '#lib/netz';
	import { pfad } from '#lib/pfad';
	import { fest } from '#lib/umbruch';

	let { data } = $props();
	const live = live_holen();

	type Ablauf = (typeof data.liste)[number];
	let offen = $state(false);
	let gewaehlt = $state.raw<Ablauf | null>(null);
	const oeffnen = (a: Ablauf | null) => ((gewaehlt = a), (offen = true));

	const wann = (a: Ablauf) => (a.von === null ? 'steht bei den Szenen' : `${a.von} bis ${a.bis}\u00a0Uhr groß auf „Jetzt“`);

	/** Aus der Suche oder vom Ablauf selbst: gleich dieser. Danach steht nur noch die Seite in der Adresse, sonst ginge das Blatt beim Neuladen wieder auf. Bei „Zurück“ und „Vor“ nennt SvelteKit trotzdem die alte. */
	afterNavigate(({ type }) => {
		if (type === 'popstate') return;
		const id = page.url.searchParams.get('ablauf');
		if (!id) return;
		const a = data.liste.find((x) => x.id === id);
		if (a) oeffnen(a);
		replaceState(pfad('/einstellungen/ablaeufe'), {});
	});

	async function hoch(id: string) {
		const r = await aktion('/einstellungen/ablaeufe?/hoch', { id });
		if (!r.ok) hinweis_zeigen({ text: r.fehler });
		await neu_laden();
	}
</script>

<Unterseite titel="Abläufe">
	<p class="stand">Hus startet ein Skript aus Home Assistant und sieht danach nach, ob alles geklappt hat.</p>

	<section class="gruppe">
		<ul class="liste">
			{#each data.liste as a, i (a.id)}
				<li style:--trenner-links="56px">
					<div class="zeile ablauf">
						<button type="button" class="kern" onclick={() => oeffnen(a)}>
							<span class="sy"><Symbol name={a.symbol} groesse="26px" /></span>
							<span class="worte"><span class="haupt">{a.name}</span><span class="neben">{wann(a)}</span>{#if a.pruefungen.length}<span class="punkte"><span class="neben">Danach sieht Hus nach:</span>{#each a.pruefungen as p, i (i)}<span>{fest(p.text)}</span>{/each}</span>{/if}</span>
							<span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span>
						</button>
						{#if i > 0}<button type="button" class="hoch" aria-label="{a.name} nach oben" onclick={() => void hoch(a.id)}><Symbol name="hoch" groesse="20px" /></button>{/if}
					</div>
				</li>
			{/each}
			<li><button type="button" class="zeile knopf" onclick={() => oeffnen(null)}>{data.liste.length ? 'Weiterer Ablauf …' : 'Ersten Ablauf anlegen …'}</button></li>
		</ul>
		{#if !data.skripte.length}<p class="fuss">Home Assistant meldet gerade keine Skripte und Szenen.</p>{/if}
	</section>
</Unterseite>

<AblaufBlatt {offen} ablauf={gewaehlt} skripte={data.skripte} haus={live.haus} onschliessen={() => (offen = false)} ongeaendert={neu_laden} />

<style>
	.ablauf {
		padding: 0;
		gap: 0;
		min-height: 60px;
	}

	.kern {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		align-self: stretch;
		padding: var(--raum-2) var(--raum-4) var(--raum-2) 14px;
		border: 0;
		background: none;
		text-align: left;
		cursor: pointer;
	}

	.sy {
		flex: none;
		display: grid;
		place-items: center;
		width: 30px;
		color: var(--text-zweit);
	}

	.worte {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		line-height: 1.3;
	}

	.punkte {
		display: grid;
		gap: 3px;
		margin-top: var(--raum-2);
		font-size: var(--unterzeile);
	}

	.punkte .neben {
		font-size: inherit;
	}

	/* Neben mehreren Zeilen steht das Zeichen beim Namen, nicht in der Mitte. */
	.kern:has(.punkte) .sy {
		align-self: flex-start;
		padding-top: var(--raum-2);
	}

	.winkel {
		display: inline-flex;
	}

	.hoch {
		flex: none;
		display: grid;
		place-items: center;
		width: 52px;
		align-self: stretch;
		padding: 0;
		border: 0;
		background: none;
		color: var(--akzent);
		cursor: pointer;
	}

	.hoch:active {
		opacity: 0.6;
	}
</style>
