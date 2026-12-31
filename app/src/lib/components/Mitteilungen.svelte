<script lang="ts">
	/**
	 * Mitteilungen im eigenen Konto. Oben, ob dieses Gerät sie bekommt, darunter, welche Maschine sich meldet, wenn sie fertig ist, dazu Klingel,
	 * Kamera, eine Pumpe, die Hilfe braucht, und was sich meldet, wenn niemand da ist. Das gehört der Person und gilt auf allen ihren Geräten. Was hier an ist, fragt die Seite beim Öffnen
	 * (lib/push.ts › stand_lesen) und noch einmal, wenn man aus den Einstellungen des Geräts zurückkommt.
	 */
	import { onMount, untrack } from 'svelte';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { WARTEN_S } from '#lib/abwesend';
	import { aktion } from '#lib/aktion';
	import { neues_ansagen } from '#lib/neues.svelte';
	import { meldet_sich_etwas, type EinstellungenDaten } from '#lib/einstellungen';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { neu_laden } from '#lib/netz';
	import { pfad } from '#lib/pfad';
	import { abmelden, anmelden, probe_schicken, stand_lesen, vermutlich_an, vom_home_bildschirm, type Lage, type Stand } from '#lib/push';
	import MaschineBlatt from './MaschineBlatt.svelte';
	import Schalter from './Schalter.svelte';

	let { data, erwachsen = false }: { data: EinstellungenDaten; /** Darf Maschinen eintragen. */ erwachsen?: boolean } = $props();
	let maschine_offen = $state(false);
	/** Aus „Erste Schritte“ und der Suche hierher: gleich das Blatt. Danach steht nur noch die Seite in der Adresse, sonst ginge es beim Neuladen wieder auf. */
	afterNavigate(({ type }) => {
		if (type === 'popstate' || !erwachsen || !page.url.searchParams.has('maschine')) return;
		maschine_offen = true;
		replaceState(pfad('/einstellungen/konto'), {});
	});
	const { maschinen, ruhe, klingel, person, stoerung, heizung, abwesend } = $derived(data.mitteilungen);
	/** Unter dem letzten Abschnitt steht, für wen das alles gilt. */
	const letzter = $derived(abwesend.length ? 'abwesend' : heizung.length ? 'heizung' : stoerung.length ? 'stoerung' : person ? 'person' : klingel ? 'klingel' : 'ruhe');
	/** Nur was fertig wird und ein Not-Aus warten die Nacht ab. */
	const mit_ruhe = $derived(maschinen.length > 0 || stoerung.some((m) => m.not_aus));
	const wobei = $derived(`${[stoerung.some((m) => m.not_aus) && 'bei Not-Aus', stoerung.some((m) => m.dauerlauf) && `wenn ${stoerung.length > 1 ? 'etwas' : 'sie'} zu lange ohne Pause läuft`].filter(Boolean).join(' und ')}.`.replace(/^./, (c) => c.toUpperCase()));
	const FUER_WEN = 'Alles hier gilt für dein Konto, auf allen deinen Geräten.';

	/* ---------- Dieses Gerät ---------- */
	/** `null`, solange niemand weiß, was gilt. */
	let stand = $state.raw<Stand | null>(null);
	/** Hus antwortet nicht. */
	let stumm = $state(false);
	let arbeitet = $state(false);
	let meldung = $state('');
	neues_ansagen(() => meldung);
	const lage = $derived(stand?.lage);
	/** Bis die Antwort da ist, steht die Probe schon da, wo sie beim letzten Mal stand. Sonst rückte darunter alles. */
	const mit_probe = $derived(lage ? lage === 'an' : vermutlich_an());

	let lauf = 0;
	async function lesen() {
		const dieser = ++lauf;
		const neu = await stand_lesen().catch(() => null);
		// Inzwischen fragte schon jemand neuer: Die ältere Antwort kennt nicht, was seitdem geschah.
		if (dieser !== lauf) return;
		stand = neu;
		stumm = !neu;
	}
	onMount(() => void (data.im_ingress || lesen()));

	/** Danach gilt, was der Server sagt. `false`, wenn es nicht geklappt hat: Dann springt der Schalter zurück. */
	async function umschalten(an: boolean): Promise<boolean> {
		if (arbeitet || !stand) return false;
		arbeitet = true;
		meldung = '';
		try {
			await (an ? anmelden(stand.schluessel!) : abmelden());
		} catch (f) {
			meldung = (f as Error).message;
		}
		await lesen();
		arbeitet = false;
		return (lage === 'an') === an;
	}

	async function probe() {
		if (arbeitet) return;
		arbeitet = true;
		meldung = '';
		try {
			const n = await probe_schicken();
			meldung = n === 0 ? 'Kein Gerät hat die Probe angenommen.' : n === 1 ? 'Probe geschickt.' : `Probe an deine ${n} Geräte geschickt.`;
		} catch (f) {
			meldung = (f as Error).message;
		}
		await lesen();
		arbeitet = false;
	}

	/** Wieder da, vielleicht aus den Einstellungen des Geräts. */
	function zurueck() {
		if (data.im_ingress || arbeitet || document.visibilityState !== 'visible') return;
		meldung = '';
		void lesen();
	}

	const WARUM: Partial<Record<Lage, string>> = {
		nicht_eingerichtet: 'Dem Server fehlen die Schlüssel dafür, oder sie stimmen nicht: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY und VAPID_SUBJECT.',
		unsicher: 'Das geht nur, wenn Hus über https geöffnet ist.',
		nur_app: 'Auf iPhone und iPad geht das nur in der App vom Home-Bildschirm: in Safari „Teilen“ antippen, dann „Zum Home-Bildschirm“, Hus von dort öffnen und hier einschalten.',
		unmoeglich: 'Dieser Browser kann keine Mitteilungen empfangen.'
	};
	const text = $derived.by(() => {
		if (data.im_ingress) return 'In Home Assistant gibt es keine. Öffne Hus dafür direkt über seine eigene https-Adresse.';
		if (stumm) return 'Hus antwortet gerade nicht. Ob sie hier an sind, ist nicht zu sagen.';
		if (lage === 'verweigert') return `Auf diesem Gerät abgelehnt. Erlauben lassen sie sich nur in den Einstellungen ${vom_home_bildschirm() ? 'des Geräts, unter Mitteilungen' : 'des Browsers'}.`;
		if (meldung) return meldung;
		if (lage === 'an' && stand?.gescheitert) return 'Die letzte Mitteilung kam hier nicht an. Eine Probe zeigt, ob es wieder geht.';
		return lage === 'an' ? '' : (lage && WARUM[lage]) || `Hus meldet sich dann, wenn ${[maschinen.length && 'eine Maschine fertig ist', klingel && 'es klingelt', stoerung.length && `an „${stoerung[0].name}“ etwas nicht stimmt`, heizung.length && 'eine Heizung läuft', abwesend.length && 'eine Tür aufgeht, während niemand da ist'].filter(Boolean).join(' oder ')}.`;
	});

	/* ---------- Diese Person ---------- */
	let davor: Promise<unknown> = Promise.resolve();
	/** So viele Änderungen sind noch unterwegs. */
	let unterwegs = 0;
	/** Eine nach der anderen: Wer schnell hintereinander stellt, bekommt, was er zuletzt wählte. */
	function sichern(was: string, felder: Record<string, string>): Promise<boolean> {
		unterwegs++;
		const diese = davor.then(async () => {
			const r = await aktion(`/einstellungen?/${was}`, felder);
			if (!r.ok) hinweis_zeigen({ text: r.fehler }, 5000);
			unterwegs--;
			if (!unterwegs) await neu_laden('app:einstellungen');
			return r.ok;
		});
		davor = diese;
		return diese;
	}
	const waehlen = (id: string, an: boolean) => sichern('melden', { id, an: an ? 'an' : 'aus' });
	/** Was dasteht, sofort nach dem Wählen. Klappt es nicht, gilt wieder, was Hus sagt. */
	let klingel_wann = $derived(klingel?.da ?? 'sofort');
	async function klingel_waehlen(wann: string) {
		const vorher = klingel_wann;
		klingel_wann = wann as typeof klingel_wann;
		if (!(await sichern('klingel_da', { wann }))) klingel_wann = vorher;
	}

	const STUNDEN = Array.from({ length: 24 }, (_, h) => h);
	/** Was dasteht, sofort nach dem Wählen. Ist nichts mehr unterwegs, gilt wieder, was Hus sagt. Ausgeschaltet merkt sie sich die Stunden, falls jemand sie wieder einschaltet. */
	let stunden = $state(untrack(() => ruhe ?? { von: 22, bis: 7 }));
	const wie_gespeichert = () => void (ruhe && !unterwegs && (stunden = { von: ruhe.von, bis: ruhe.bis }));
	$effect(wie_gespeichert);
	const ruhe_sichern = () => sichern('nachtruhe', { an: 'an', von: String(stunden.von), bis: String(stunden.bis) });
	async function stunde(welche: 'von' | 'bis', h: number) {
		stunden = { ...stunden, [welche]: h };
		if (!(await ruhe_sichern())) wie_gespeichert();
	}
</script>

<svelte:document onvisibilitychange={zurueck} />

{#if meldet_sich_etwas(data.mitteilungen)}
<section class="gruppe">
	<h2>Mitteilungen</h2>
	<ul class="liste">
		<li class={{ ungewiss: !lage && !data.im_ingress }}>
			<Schalter text="Auf diesem Gerät" checked={lage === 'an'} disabled={arbeitet || stumm || data.im_ingress || (!!lage && lage !== 'an' && lage !== 'aus')} onchange={umschalten} />
		</li>
		{#if mit_probe && !data.im_ingress}
			<li><button class="zeile knopf" type="button" aria-disabled={arbeitet || !lage} onclick={() => lage && void probe()}>Probe senden</button></li>
		{/if}
	</ul>
	{#if text}<p class="fuss">{text}</p>{/if}
</section>
{/if}

{#if maschinen.length}
	<section class="gruppe">
		<h2>Melden, wenn fertig</h2>
		<ul class="liste">
			{#each maschinen as m (m.id)}
				<li style:--trenner-links="58px"><Schalter symbol={m.symbol} text={m.name} checked={m.an} onchange={(an) => waehlen(m.id, an)} /></li>
			{/each}
			{#if erwachsen}<li><button class="zeile knopf" type="button" onclick={() => (maschine_offen = true)}>Maschine hinzufügen</button></li>{/if}
		</ul>
	</section>
{/if}

{#if mit_ruhe}
	<section class="gruppe">
		<ul class="liste">
			<li><Schalter text="Nachtruhe" checked={!!ruhe} onchange={(an) => (an ? ruhe_sichern() : sichern('nachtruhe', { an: 'aus' }))} /></li>
			{#if ruhe}
				<li>
					<div class="zeile">
						<span class="haupt" aria-hidden="true">Zwischen</span>
						<span class="zeiten">
							<select value={stunden.von} aria-label="Nachtruhe von" onchange={(e) => void stunde('von', Number(e.currentTarget.value))}>{#each STUNDEN as h (h)}<option value={h} disabled={h === stunden.bis}>{h} Uhr</option>{/each}</select>
							<span aria-hidden="true">und</span>
							<select value={stunden.bis} aria-label="Nachtruhe bis" onchange={(e) => void stunde('bis', Number(e.currentTarget.value))}>{#each STUNDEN as h (h)}<option value={h} disabled={h === stunden.von}>{h} Uhr</option>{/each}</select>
						</span>
					</div>
				</li>
			{/if}
		</ul>
		{#if (ruhe && maschinen.length) || letzter === 'ruhe'}
			<p class="fuss">{[ruhe && maschinen.length && `Was dann fertig wird, sagt Hus um ${stunden.bis} Uhr.`, letzter === 'ruhe' && FUER_WEN].filter(Boolean).join(' ')}</p>
		{/if}
	</section>
{:else if erwachsen}
	<section class="gruppe">
		<h2>{meldet_sich_etwas(data.mitteilungen) ? 'Melden, wenn fertig' : 'Mitteilungen'}</h2>
		<ul class="liste"><li><button class="zeile knopf" type="button" onclick={() => (maschine_offen = true)}>Maschine hinzufügen</button></li></ul>
		<p class="fuss">Hus meldet sich, wenn Waschmaschine, Trockner oder Spülmaschine fertig sind. Dafür muss es wissen, woran es sie erkennt.</p>
	</section>
{/if}

{#if klingel}
	<section class="gruppe">
		<h2>Klingel</h2>
		<ul class="liste">
			<li><Schalter symbol="klingel" text="Klingel" checked={klingel.an} onchange={(an) => waehlen('klingel', an)} /></li>
			{#if klingel.an}
				<li>
					<div class="zeile">
						<span class="haupt" aria-hidden="true">Wenn jemand da ist</span>
						<span class="zeiten">
							<select value={klingel_wann} aria-label="Klingel, wenn jemand da ist" onchange={(e) => void klingel_waehlen(e.currentTarget.value)}>
								<option value="sofort">sofort</option>
								{#if klingel.warten}<option value="warten">nach {WARTEN_S} Sekunden</option>{/if}
								<option value="nie">nie</option>
							</select>
						</span>
					</div>
				</li>
			{/if}
		</ul>
		{#if (klingel.an && klingel.warten) || letzter === 'klingel'}
			<p class="fuss">{[klingel.an && klingel.warten && `Zur Wahl stehen „sofort“, „nach ${WARTEN_S} Sekunden“ und „nie“. Nach ${WARTEN_S} Sekunden kommt sie nur, wenn bis dahin niemand aufgemacht hat.`, letzter === 'klingel' && FUER_WEN].filter(Boolean).join(' ')}</p>
		{/if}
	</section>
{/if}

{#if person}
	<section class="gruppe">
		<h2>Kamera</h2>
		<ul class="liste">
			<li><Schalter symbol="kamera" text="Person vor der Kamera" checked={person.an} onchange={(an) => waehlen('person', an)} /></li>
			{#if person.an}<li><Schalter text="Auch nachts, wenn jemand da ist" checked={person.nachts} onchange={(an) => waehlen('person_nachts', an)} /></li>{/if}
		</ul>
		{#if letzter === 'person'}<p class="fuss">{FUER_WEN}</p>{/if}
	</section>
{/if}

{#if stoerung.length}
	<section class="gruppe">
		<h2>Melden, wenn etwas nicht stimmt</h2>
		<ul class="liste">
			{#each stoerung as m (m.id)}
				<li style:--trenner-links="58px"><Schalter symbol={m.symbol} text={m.name} checked={m.an} onchange={(an) => waehlen(m.id, an)} /></li>
			{/each}
		</ul>
		<p class="fuss">{[wobei, ruhe && stoerung.some((m) => m.not_aus) && `Einen Not-Aus in der Nacht sagt Hus um ${stunden.bis} Uhr, wenn er dann noch besteht.`, letzter === 'stoerung' && FUER_WEN].filter(Boolean).join(' ')}</p>
	</section>
{/if}

{#if heizung.length}
	<section class="gruppe">
		<h2>Melden, wenn eine Heizung läuft</h2>
		<ul class="liste">
			{#each heizung as h (h.id)}
				<li style:--trenner-links="58px"><Schalter symbol={h.symbol} text={h.name} checked={h.an} onchange={(an) => waehlen(h.id, an)} /></li>
			{/each}
		</ul>
		<p class="fuss">{['Kommt, wenn sie angeht und wenn sie wieder aus ist, auch nachts.', letzter === 'heizung' && FUER_WEN].filter(Boolean).join(' ')}</p>
	</section>
{/if}

{#if abwesend.length}
	<section class="gruppe">
		<h2>Melden, wenn niemand da ist</h2>
		<ul class="liste">
			{#each abwesend as a (a.id)}
				<li style:--trenner-links="58px"><Schalter symbol={a.symbol} text={a.name} checked={a.an} onchange={(an) => waehlen(a.id, an)} /></li>
			{/each}
		</ul>
		<p class="fuss">Kommt sofort{ruhe && mit_ruhe ? ', auch nachts' : ''}. {FUER_WEN}</p>
	</section>
{/if}

{#if erwachsen}
	<div class="gruppe"><ul class="liste"><li><a class="zeile knopf" href={pfad('/einstellungen/klingel')}>Klingel, Kamera und Paketablage einrichten</a></li></ul></div>
	<MaschineBlatt offen={maschine_offen} daten={data} onschliessen={() => (maschine_offen = false)} />
{/if}

<style>
	/* Solange niemand weiß, was gilt, steht kein Schalter da: Auch „aus“ wäre eine Behauptung. */
	.ungewiss :global(input) {
		visibility: hidden;
	}

	/* Wie im Blatt eines Ablaufs. */
	.zeiten {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		align-items: center;
		gap: 0 var(--raum-2);
		min-width: 0;
		margin-left: auto;
		color: var(--text-zweit);
	}

	/* Treffbar 44 px hoch, die Zeile bleibt, wie sie ist. `min-height` nimmt Safari an Auswahlfeldern nicht. */
	select {
		appearance: none;
		-webkit-appearance: none;
		height: max(44px, 1.5em);
		margin-block: -10px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-size: max(16px, 1em);
		text-align: right;
		text-align-last: right;
		/* So breit wie die Stunde, die dasteht. Sonst klaffte vor „7 Uhr“ der Platz für „22 Uhr“. */
		field-sizing: content;
		cursor: pointer;
	}
</style>
