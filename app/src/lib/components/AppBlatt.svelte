<script lang="ts">
	/**
	 * Welche Apps in der Fernbedienung stehen. Oben, wie es nachher aussieht, darunter alle Apps der Apple TVs: Platz antippen, dann die App, die
	 * dorthin soll. Ohne gewählten Platz kommt sie auf den nächsten freien, und wer dabei ist, geht mit einem Tipp heraus. Regeln: lib/apps.ts.
	 */
	import Appkachel from './Appkachel.svelte';
	import Formblatt from './Formblatt.svelte';
	import Symbol from './Symbol.svelte';
	import { aktion } from '#lib/aktion';
	import { ansagen } from '#lib/ansage';
	import { Appentwurf, SCHNELLER, type Antwort } from '#lib/appentwurf.svelte';
	import { alle_apps, GROSSE, PLAETZE, platz_von, REIHEN, setzen, was_geschah, type App, type Platz, type Reihe } from '#lib/apps';
	import { griff, RUHE_MS } from '#lib/griff';
	import { spuerbar } from '#lib/haptik';
	import { mit_fernbedienung } from '#lib/haus';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import type { Live } from '#lib/live.svelte';
	import { oeffnungen } from '#lib/oeffnung';
	import { zuletzt } from '#lib/zuletzt.svelte';

	let { offen, live, onschliessen }: { offen: boolean; live: Live; onschliessen: () => void } = $props();
	const formular = $props.id();
	const da = zuletzt(() => offen || null);

	/* ---------- Was dasteht ---------- */

	/** Bis „Sichern“ steht nur hier, was jemand daraus macht (lib/appentwurf.svelte.ts). */
	const entwurf = new Appentwurf(() => live.haus.apps);
	const wahl = $derived(entwurf.wahl);

	type Feld = Platz & { id: string | null };
	/** Der angetippte Platz, und was da dort stand. Stellt jemand anders inzwischen etwas darauf, gilt er nicht mehr: Vielleicht ist er gerade nicht im Bild. */
	let markiert = $state.raw<Feld | null>(null);
	const platz = $derived(markiert && (wahl[markiert.reihe][markiert.nr] ?? null) === markiert.id ? markiert : null);
	/** Eben getippt, und es war kein Platz mehr frei. */
	let voll = $state(false);
	let fehler = $state<string | null>(null);

	/** Alles, was hier schon zu sehen war: Meldet sich ein Fernseher auf einmal nicht mehr, behalten seine Apps Namen und Bild. */
	const gesehen = new Map<string, App>();
	const apps = $derived.by(() => {
		for (const a of [...live.haus.apps.bekannt, ...alle_apps(live.haus)]) gesehen.set(a.id, a);
		return new Map(gesehen);
	});
	const app = (id: string): App => apps.get(id) ?? { id, name: id };
	/** Auch, was gewählt ist und gerade auf keinem Fernseher: Sonst ließe es sich nicht herausnehmen. */
	const alle = $derived(alle_apps(live.haus, [entwurf.gespeichert, wahl].flatMap((w) => REIHEN.flatMap((r) => w[r])).map(app)));
	const mehrere = $derived(mit_fernbedienung(live.haus).length > 1);

	const UEBERHOLT = 'Inzwischen hat jemand die Apps geändert.';
	$effect(() => {
		// Geht das Blatt gerade auf, ist es noch der Entwurf vom letzten Mal. Bis die Stimme dran ist, ist er weg.
		if (offen && entwurf.ueberholt) ansagen(() => offen && entwurf.ueberholt && UEBERHOLT);
	});

	/** Eine späte Antwort gehört zu der Öffnung, aus der sie kam (lib/oeffnung.ts). */
	const blatt = oeffnungen();
	$effect(() => blatt.jetzt(offen));
	const melden = (text: string, noch_hier: boolean) => (noch_hier ? (fehler = text || null) : text && hinweis_zeigen({ text }, 5000));

	let war_offen = false;
	$effect(() => {
		if (offen && !war_offen) {
			entwurf.verwerfen();
			markiert = null;
			voll = false;
			fehler = null;
		}
		war_offen = offen;
	});

	/* ---------- Aussuchen ---------- */

	/** Wo der Finger aufsetzte. Beim Klick nennt Safari manchmal eine Stelle weiter innen im Knopf. */
	let finger = { x: 0, y: 0 };
	/** Der letzte Tipp, der galt: worauf, wann, wo, und wie hoch der Knopf da stand. */
	let eben = { was: '', um: -Infinity, x: 0, y: 0, knopf: null as Element | null, oben: 0 };
	/** So weit liegt der zweite Tipp eines Doppeltipps höchstens daneben. */
	const FLECK_PX = 30;
	/**
	 * Wer doppelt tippt, meint einmal: Der zweite Tipp nähme gleich wieder heraus, was der erste hingestellt hat. Wird die Reihe oben dabei niedriger,
	 * rückt die Liste nach, und an derselben Stelle liegt eine andere App. Die gilt nur, wenn sie dort auch davor schon lag. Tastatur und VoiceOver
	 * tippen nie doppelt.
	 */
	function doppelt(e: MouseEvent, was: string): boolean {
		const [jetzt, knopf] = [performance.now(), e.currentTarget as Element];
		const { top, bottom } = knopf.getBoundingClientRect();
		const gerueckt = (eben.knopf?.getBoundingClientRect().top ?? 0) - eben.oben;
		const lag_hier = !gerueckt || (finger.y >= top - gerueckt && finger.y <= bottom - gerueckt);
		const daneben = Math.hypot(finger.x - eben.x, finger.y - eben.y);
		if (e.detail !== 0 && jetzt - eben.um < RUHE_MS && (eben.was === was || (!lag_hier && daneben < FLECK_PX))) return true;
		eben = { was, um: jetzt, ...finger, knopf, oben: top };
		return false;
	}
	const hier = (p: Platz) => platz?.reihe === p.reihe && platz.nr === p.nr;
	function markieren(e: MouseEvent, p: Feld) {
		if (doppelt(e, `${p.reihe} ${p.nr}`)) return;
		voll = false;
		markiert = hier(p) ? null : p;
	}
	function tippen(e: MouseEvent, id: string) {
		if (doppelt(e, id)) return;
		const neu = setzen(wahl, id, platz);
		voll = !neu;
		if (!neu) return ansagen('Alle Plätze sind belegt. Zuerst oben den Platz antippen, der frei werden soll.');
		ansagen(was_geschah(wahl, neu, id, (x) => app(x).name));
		entwurf.stellen(neu);
		markiert = null;
	}

	/** Belegte Plätze und so viele freie, dass die Reihe aussieht wie nachher. Der dritte große ist nur ein schmaler Knopf: Er gehört nicht von selbst dazu. */
	const VON_SELBST: Record<Reihe, number> = { gross: GROSSE, klein: PLAETZE.klein };
	const plaetze = (reihe: Reihe) => {
		const n = wahl[reihe].length;
		const schmal = n >= VON_SELBST[reihe] && n < PLAETZE[reihe];
		return { l: Array.from({ length: Math.max(n, VON_SELBST[reihe]) + Number(schmal) }, (_, nr) => ({ reihe, nr, id: wahl[reihe][nr] ?? null })), spalten: `repeat(${Math.max(n, VON_SELBST[reihe])}, minmax(0, 1fr))${schmal ? ' 40px' : ''}` };
	};

	/* ---------- Sichern ---------- */

	async function sichern(e: SubmitEvent) {
		e.preventDefault();
		if (entwurf.sendet) return;
		if (!entwurf.geaendert) return onschliessen();
		const noch_hier = blatt.diese();
		fehler = null;
		// Wer gleich danach wieder tippt, meint es.
		eben.um = -Infinity;
		const r = await entwurf.sichern(async (wahl, vorher) => {
			const a: Antwort = await aktion('/einstellungen/geraete?/apps', { wahl: JSON.stringify(wahl), vorher: JSON.stringify(vorher) });
			if (a.ok) live.apps_gesichert(a.daten);
			return a;
		});
		if (r.fehler !== null) return melden(r.fehler, noch_hier());
		if (r.fertig && noch_hier()) onschliessen();
	}
</script>

{#snippet reihe(r: Reihe)}
	{@const { l, spalten } = plaetze(r)}
	<ul class="reihe" style:grid-template-columns={spalten}>
		{#each l as p (p.id ?? p.nr)}
			<li>
				<button type="button" use:spuerbar class="platz" class:frei={!p.id} aria-pressed={hier(p)} aria-label="{r === 'gross' ? 'Groß' : 'Klein'}, Platz {p.nr + 1}: {p.id ? app(p.id).name : 'frei'}" onclick={(e) => markieren(e, p)}>
					{#if p.id}<Appkachel app={app(p.id)} />{:else}<Symbol name="plus" groesse="18px" />{/if}
				</button>
			</li>
		{/each}
	</ul>
{/snippet}

<Formblatt {offen} titel="Apps" fragt anders={entwurf.geaendert} ruht={!entwurf.geaendert} {onschliessen} onweg={da.leeren}>
	{#snippet links(weg)}<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>{/snippet}
	<!-- `griff`: Sagt das erste „Sichern“, dass jemand schneller war, bestätigte der zweite Tipp eines Doppeltipps das ungelesen. -->
	{#snippet rechts()}<button type="submit" form={formular} use:griff={{ was: fehler === SCHNELLER ? 'ersetzen' : 'sichern', ruhe: RUHE_MS }} class="kopfknopf fett" aria-disabled={entwurf.sendet}>Sichern</button>{/snippet}
	{#if da.wert}
		<!-- `data-sofort`: Was hier gedrückt aussieht, zählt das Blatt nicht selbst. Ob sich etwas geändert hat, sagt `anders`. -->
		<form id={formular} onsubmit={sichern} onpointerdown={(e) => (finger = { x: e.clientX, y: e.clientY })} data-sofort>
			{#if fehler}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>{/if}
			{@render reihe('gross')}
			{@render reihe('klein')}
			<p class="blatt-fussnote">
				{#if voll}Alle Plätze sind belegt. Tippe zuerst oben den an, der frei werden soll.{/if}
				{#if entwurf.ueberholt}{UEBERHOLT}{/if}
				{#if !voll && !entwurf.ueberholt}
					{#if wahl.gross.length + wahl.klein.length}Platz antippen, dann die App, die dorthin soll.{:else}Tippe unten an, was hier stehen soll, zuerst die zwei großen.{/if}
					{#if mehrere}Gilt für alle Apple&nbsp;TVs.{/if}
				{/if}
			</p>
			<h3 class="blatt-kopf">Alle Apps</h3>
			<ul class="reihe alle">
				{#each alle as a (a.id)}
					{@const dabei = platz_von(wahl, a.id) !== null}
					<li>
						<button type="button" use:spuerbar class="app" class:dabei aria-pressed={dabei} aria-label={a.name} onclick={(e) => tippen(e, a.id)}>
							<Appkachel app={a} />
							{#if dabei}<span class="haken"><Symbol name="haken" groesse="13px" /></span>{/if}
						</button>
					</li>
				{:else}
					<li class="keine">Gerade nennt kein Apple&nbsp;TV seine Apps.</li>
				{/each}
			</ul>
		</form>
	{/if}
</Formblatt>

<style>
	/* So breit wie in der Fernbedienung, damit es dort genauso aussieht. */
	form {
		max-width: 26rem;
		margin: 0 auto;
	}

	.reihe {
		display: grid;
		gap: var(--raum-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.reihe + .reihe {
		margin-top: var(--raum-2);
	}

	.alle {
		grid-template-columns: repeat(4, minmax(0, 1fr));
	}

	li {
		display: grid;
	}

	.keine {
		grid-column: 1 / -1;
		padding: 0 var(--raum-4);
		color: var(--text-zweit);
	}

	button {
		position: relative;
		width: 100%;
		padding: 0;
		border: 0;
		border-radius: var(--radius);
		background: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.platz[aria-pressed='true'] {
		outline: 3px solid var(--akzent);
		outline-offset: 2px;
	}

	.frei {
		display: grid;
		place-items: center;
		min-height: 100%;
		border: 1.5px dashed var(--text-dritt);
		color: var(--akzent);
	}

	/* Ein freier Platz ist so hoch wie eine Kachel, auch wenn die ganze Reihe leer ist. Der schmale richtet sich nach den anderen. */
	.frei::before {
		content: '';
		grid-area: 1 / 1;
		width: 100%;
		aspect-ratio: 5 / 3;
	}

	.frei > :global(svg) {
		grid-area: 1 / 1;
	}

	.dabei > :global(.kachel) {
		opacity: 0.38;
	}

	/* Ein Bild erkennt man auch blass, einen Namen will man lesen: So bleiben 4,7:1. Dass die App gewählt ist, sagt der Haken. */
	.dabei > :global(.kachel.ohne) {
		opacity: 0.87;
	}

	/* Über der Ecke, sonst verdeckte er den Namen. */
	.haken {
		position: absolute;
		top: -3px;
		right: -3px;
		display: grid;
		place-items: center;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		box-shadow: 0 0 0 1.5px var(--flaeche-tief);
	}
</style>
