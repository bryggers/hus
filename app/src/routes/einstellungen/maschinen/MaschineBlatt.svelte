<script lang="ts">
	import { untrack } from 'svelte';
	import Formblatt from '#lib/components/Formblatt.svelte';
	import Quelle from '#lib/components/Quelle.svelte';
	import { aktion_bestaetigt } from '#lib/aktion';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { live_holen } from '#lib/live.svelte';
	import { frei, MASCHINEN, mit_durchgang, mit_schalter, quelle_fuer, type Auswahl, type Eintrag, type Maschine, type Sensorfeld } from '#lib/maschinen';
	import { fuer_sorte } from '#lib/maschinenquelle';
	import { neu_laden } from '#lib/netz';
	import { oeffnungen } from '#lib/oeffnung';
	import type { PageData } from './$types';

	let { blatt, data, onschliessen }: { blatt: Eintrag | 'neu' | null; data: PageData; onschliessen: () => void } = $props();
	const formular = $props.id();
	const offen = oeffnungen();
	const live = live_holen();
	const bereiche = $derived([...data.bereiche].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })));
	const leer = () => ({ leistung: '', fertig_um: '', laeuft: '', programm: '', wartet: '', stoerung: '', nur_wenn: '', ladung: '', rest: '', aus_um: '' });
	let alt = $state.raw<Eintrag | null>(null);
	let sorte = $state<Maschine>('waschmaschine');
	let name = $state('');
	let raum = $state('');
	let quelle = $state('');
	let sensoren = $state(leer());
	let stunden = $state<number | undefined>();
	let sendet = $state(false);
	let fehler = $state('');
	const art = $derived(MASCHINEN.find((x) => x.sorte === sorte)!);
	const schalter = $derived(alt?.schalter ?? mit_schalter(sorte));
	const waesche = $derived(mit_durchgang(sorte));
	const nur_anzeigen = $derived(sorte === 'kaffee' && schalter && !quelle);
	const id = $derived(quelle || (waesche ? sensoren.leistung : nur_anzeigen ? sensoren.laeuft : ''));
	const bereit = $derived(!sendet && !!id && live.haus.leitung === 'ja');
	const liste = (k: keyof Auswahl) => data.wahl[k].filter((q) => frei(q, alt?.id));
	const quellen = $derived([...data.wahl.status, ...data.wahl.leistung].filter((q) => frei(q, alt?.id)));
	const haupt = $derived(liste(schalter ? 'schalter' : sorte === 'usv' ? 'binaer' : 'status'));

	function vorschlagen(s: Maschine) {
		sorte = s;
		sensoren = leer();
		stunden = undefined;
		fehler = '';
		name = art.name;
		const passt = mit_durchgang(s) ? fuer_sorte(quellen, s).passend[0] : undefined;
		const q = waesche ? passt : haupt.find((q) => art.klingt.test(q.name + ' ' + q.id));
		quelle = passt?.wie === 'strom' ? '' : q?.id ?? '';
		raum = q?.raum ?? '';
		sensoren.leistung = passt?.wie === 'strom' ? passt.id : '';
		if (waesche) endzeit(quelle);
	}

	function endzeit(id: string) {
		const ende = haupt.find((q) => q.id === id)?.fertig_um;
		sensoren.fertig_um = liste('zeit').find((q) => q.id === ende)?.id ?? '';
	}

	function wechseln(id: string) {
		if (alt) return;
		if (sorte === 'kaffee') sensoren = leer();
		const q = haupt.find((q) => q.id === id);
		if (q?.raum) raum = q.raum;
		if (waesche) endzeit(id);
	}

	function anfangen(was: Eintrag | 'neu') {
		alt = was === 'neu' ? null : was;
		if (!alt) {
			const passt = MASCHINEN.filter((s) => quellen.some((q) => q.passt === s.sorte));
			const vorschlag = passt.find((s) => !data.maschinen.some((m) => m.sorte === s.sorte)) ?? passt[0];
			vorschlagen(vorschlag?.sorte ?? 'waschmaschine');
			return;
		}
		sorte = alt.sorte;
		name = alt.name;
		raum = alt.raum ?? '';
		quelle = alt.id === alt.sensoren.leistung ? '' : alt.id;
		sensoren = { ...leer(), ...alt.sensoren };
		stunden = alt.dauerlauf;
		fehler = '';
	}
	$effect(() => {
		const jetzt = blatt;
		offen.jetzt(jetzt);
		if (jetzt) untrack(() => anfangen(jetzt));
	});

	const schreiben = (felder: Record<string, string>) => aktion_bestaetigt<{ nr?: string }>('/einstellungen/maschinen?/sichern', felder);
	async function sichern(weg = false) {
		if (sendet || (!weg && !bereit)) return;
		const hier = offen.diese();
		const meldung = schalter ? 'Zuordnung entfernt.' : 'Maschine entfernt.';
		sendet = true;
		fehler = '';
		const r = await schreiben({ ursprung: alt?.id ?? '', vorher: alt?.vorher ?? '', id, sorte, name, raum, ...sensoren,
			dauerlauf: String(stunden ?? ''), entfernen: weg ? 'ja' : 'nein' });
		if (r.ok || r.fehler) await neu_laden('app:einstellungen');
		sendet = false;
		if (!r.ok) {
			if (hier()) fehler = r.fehler;
			else if (r.fehler) hinweis_zeigen({ text: r.fehler });
			return;
		}
		if (hier()) onschliessen();
		const nr = r.daten.nr;
		if (nr) hinweis_zeigen({ text: meldung, rueckgaengig: async () => {
			const r = await schreiben({ zurueck: nr });
			if (!r.ok && r.fehler) hinweis_zeigen({ text: r.fehler });
			await neu_laden('app:einstellungen');
		} });
	}
</script>

{#snippet sensor(feld: Sensorfeld, titel: string)}
	<Quelle {titel} liste={liste(quelle_fuer[feld])} bind:wert={sensoren[feld]} optional passend={art.klingt} onwechsel={(wert) => {
		if (feld === 'leistung' && !alt && !quelle) raum = liste('leistung').find((q) => q.id === wert)?.raum ?? raum;
		if (!wert && feld === 'programm') sensoren.fertig_um = sensoren.wartet = '';
		if (!wert && feld === 'laeuft' && sorte === 'pumpe') { stunden = undefined; sensoren.leistung = ''; }
	}} />
{/snippet}

<Formblatt offen={!!blatt} titel={alt ? alt.name : 'Maschine'} klein fragt ruht={!bereit} {onschliessen}>
	{#snippet links(weg)}<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>{/snippet}
	{#snippet rechts()}<button type="submit" form={formular} class="kopfknopf fett" aria-disabled={!bereit}>Sichern</button>{/snippet}
	<form id={formular} onsubmit={(e) => { e.preventDefault(); void sichern(); }}>
		<div class="blatt-karte">
			{#if !alt}
				<label class="blatt-zeile"><span>Gerät</span>
					<select value={sorte} onchange={(e) => vorschlagen(e.currentTarget.value as Maschine)}>
						{#each MASCHINEN as s (s.sorte)}<option value={s.sorte}>{s.name}</option>{/each}
					</select>
				</label>
			{/if}
			<label class="blatt-zeile"><span>Name</span><input class="blatt-feld" type="text" bind:value={name} maxlength="60" placeholder={art.name} autocomplete="off" /></label>
			<label class="blatt-zeile"><span>Raum</span>
				<select bind:value={raum}>
					<option value="">Automatisch</option>
					{#if raum && !bereiche.some((b) => b.id === raum)}<option value={raum} disabled>{raum} (fehlt)</option>{/if}
					{#each bereiche as b (b.id)}<option value={b.id}>{b.name}</option>{/each}
				</select>
			</label>
		</div>
		<div class="blatt-karte">
			{#if schalter && alt}
				<div class="blatt-zeile"><span>Schalter</span><span>{haupt.find((q) => q.id === quelle)?.name ?? `${quelle} (fehlt)`}</span></div>
			{:else}
				<Quelle titel={schalter ? 'Schalter' : sorte === 'usv' ? 'Auf Akku' : waesche ? 'Status' : sorte === 'kaffee' ? 'Läuft' : 'Heizt'} liste={haupt} bind:wert={quelle} optional={waesche || sorte === 'kaffee' && schalter} passend={art.klingt} onwechsel={wechseln} leer={schalter ? 'kein Schalter' : 'kein Sensor'} />
			{/if}
			{#if waesche}
				{@render sensor('leistung', 'Leistung')}
				{@render sensor('fertig_um', 'Fertig um')}
			{:else if sorte === 'usv'}
				{@render sensor('ladung', 'Ladung in %')}
				{@render sensor('rest', 'Restzeit in Minuten')}
				{@render sensor('aus_um', 'Abschalten um')}
			{:else if nur_anzeigen}
				<Quelle titel="Läuft" liste={liste('status')} bind:wert={sensoren.laeuft} passend={art.klingt} onwechsel={(wert) => (raum = liste('status').find((q) => q.id === wert)?.raum ?? raum)} />
			{:else if schalter}
				{@render sensor('laeuft', 'Läuft')}
				{#if sorte === 'pumpe'}
					{#if sensoren.laeuft}
						{@render sensor('leistung', 'Leistung')}
						<label class="blatt-zeile"><span>Warnen nach</span>
							<select bind:value={stunden}>
								<option value={undefined}>Nie</option>
								{#each Array.from({ length: 48 }, (_, i) => i + 1) as h (h)}<option value={h}>{h} {h === 1 ? 'Stunde' : 'Stunden'}</option>{/each}
							</select>
						</label>
					{/if}
					{@render sensor('stoerung', 'Not-Aus')}
					{@render sensor('nur_wenn', 'Saison')}
				{:else}
					{@render sensor('programm', 'Programm')}
					{#if sensoren.programm}
						{@render sensor('fertig_um', 'Fertig um')}
						{@render sensor('wartet', 'Wartet auf')}
					{/if}
				{/if}
			{/if}
		</div>
		<p class="blatt-fussnote">
			{#if live.haus.leitung !== 'ja'}Verbinde Hus mit Home Assistant, um Sensoren zu wählen.
			{:else if waesche}
				{#if !haupt.length && !liste('leistung').length && !id}Hus findet weder einen Status noch eine Steckdose, die Watt misst. Lass die Maschine laufen und öffne die Seite erneut.
				{:else if !id}Wähle den Status der Maschine oder die Leistung ihrer Steckdose. Du kannst auch beides angeben.
				{:else if sensoren.leistung}Hus erkennt am Stromverbrauch, ob die Maschine läuft.{quelle ? ' Fehlen Messwerte, zählt der Status.' : ''} {sensoren.fertig_um ? 'Die Endzeit meldet die Maschine selbst.' : 'Nach fünf Durchgängen schätzt Hus die Endzeit.'}
				{:else}Die Maschine meldet selbst, wann sie läuft und wann sie fertig ist.{/if}
			{:else if nur_anzeigen}Ohne Schalter zeigt Hus nur an, wann die Kaffeemaschine läuft. Wähle dafür ihren Status.
			{:else if schalter && !haupt.length && !id}Richte zuerst in Home Assistant einen Schalter ein.
			{:else if sorte === 'usv'}Wähle für „Auf Akku“ den Sensor, der bei Stromausfall auf „an“ springt.
			{:else if sorte === 'pumpe'}„Läuft“ meldet, wann der Motor arbeitet. {sensoren.laeuft ? 'Hus kann dich warnen, wenn er zu lange ohne Pause läuft.' : 'Damit kannst du auch eine Warnung bei Dauerlauf einrichten.'} Ist „Saison“ aus, blendet Hus die Pumpe aus.
			{:else if sorte === 'kaffee' && schalter}Mit „Programm“ siehst du etwa, wann die Maschine entkalkt und was du tun musst.
			{:else if sorte === 'kaffee'}Wähle den Sensor, der meldet, wenn die Kaffeemaschine läuft.
			{:else}Wähle den Sensor, der meldet, wenn das Gerät heizt. Hus zeigt es dann unter „Jetzt“.{/if}
		</p>
		{#if fehler}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>{/if}
		{#if alt}
			<div class="blatt-karte"><button type="button" class="blatt-knopfzeile blatt-rot" disabled={sendet} onclick={() => void sichern(true)}>{schalter ? 'Zuordnung entfernen' : 'Maschine entfernen'}</button></div>
			{#if schalter}<p class="blatt-fussnote">Der Schalter bleibt in Hus. Du entfernst nur die Zuordnung zur Maschine und ihren Sensoren.</p>{/if}
		{/if}
	</form>
</Formblatt>

<style>
	.blatt-zeile > span + span {
		text-align: right;
		overflow-wrap: anywhere;
	}
</style>
