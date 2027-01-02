<script lang="ts" module>
	/** An dieser Kennung und der Nummer erkennt der Server, wenn eine Änderung eine ältere überholt hat, auch wenn jemand die Seite dazwischen verlassen und wieder geöffnet hat. */
	const ICH = `${Date.now()}-${Math.random()}`;
	let nr = 0;
</script>

<script lang="ts">
	/**
	 * Leuchten: wo sie hängen, wie hell sie sind und wie weit ihr Schein reicht. Danach richtet
	 * sich das Licht im Grundriss. Ein Tipp wählt eine aus und holt ihr Zimmer heran, Ziehen
	 * verschiebt sie. Gesichert wird beim Loslassen. Geschaltet wird hier nichts, außer jemand lässt eine Lampe blinken.
	 */
	import { tick as gezeichnet, untrack } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion, Tween } from 'svelte/motion';
	import { afterNavigate, pushState, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import Gruppenkopf from '#lib/components/Gruppenkopf.svelte';
	import Leitungsband from '#lib/components/Leitungsband.svelte';
	import Leuchtpunkte from '#lib/components/Leuchtpunkte.svelte';
	import Planausschnitt from '#lib/components/Planausschnitt.svelte';
	import { sicht_um } from '#lib/raumplan';
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { aktion } from '#lib/aktion';
	import type { Punkt, Rechteck } from '#lib/flaechen';
	import { blaetter, type Blatt } from '#lib/grundriss';
	import { zurueck_nach } from '#lib/einstellungen';
	import { etage_kurz } from '#lib/etagen';
	import { tick } from '#lib/haptik';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { abstand, alle_teile, angehaengt, alle_zerlegen, auf_dem_blatt, aufgeteilt, beide, belegt, eigene_lumen, geaendert, gestellt, getroffen, GRENZEN, helligkeiten, im_zimmer, OHNE_ALLES, ohne_gescheitertes, platz_bei, quellen, vorgabe, type Lampenteil, type Leuchte, type LeuchteNeu, type Leuchtenaenderung, type Leuchtenplan } from '#lib/leuchten';
	import { live_holen } from '#lib/live.svelte';
	import { neu_laden } from '#lib/netz';
	import { verlauf } from '#lib/verlauf.svelte';
	import { EIN_SATZ } from '#lib/vorlesen';

	let { data } = $props();
	const live = live_holen();
	type Lampe = (typeof data.lampen)[number];

	/** Was der Server bestätigt hat. */
	let gesichert: Leuchtenplan = untrack(() => data.eigen);
	/** Was hier gilt, auch wenn es noch unterwegs ist. */
	let eigen = $state.raw<Leuchtenplan>(untrack(() => data.eigen));
	let blatt_nr = $state(0);
	/** Eine Lampe oder ein Teil von ihr. */
	let gewaehlt = $state<string | null>(null);
	/** Und welche Stelle davon, wenn an ihrem Schalter mehrere Leuchten hängen. */
	let welche = $state(0);
	/** So hell zeigt der Plan die gewählte, nur hier. */
	let probe = $state(60);

	const alle = $derived(blaetter(live.haus));
	const blatt = $derived(alle[Math.min(blatt_nr, alle.length - 1)]);
	const lampen = $derived(new Map(data.lampen.map((l) => [l.id, l])));
	const raeume = $derived(new Set(live.haus.raeume.map((r) => r.id)));
	const zimmer_auf = (b: Blatt | undefined, id: string | null | undefined) => b?.zimmer.find((x) => x.raum?.id === id && (x.art === 'zimmer' || x.art === 'boden'));

	/* ---------- Das Haus, wie es mit diesen Plätzen aussieht ---------- */
	const teile = $derived(alle_zerlegen(data.lampen, eigen, raeume));
	const teil = $derived(teile.find((t) => t.id === gewaehlt) ?? null);
	const lampe = $derived(teil ? (lampen.get(teil.lampe) ?? null) : null);
	/** Wo sie hängt. Das ist nicht immer der Raum, zu dem sie gehört. */
	const zimmer = $derived(lampe ? zimmer_auf(blatt, teil?.raum ?? lampe.raum) : undefined);
	const haus = $derived.by(() => {
		const h = live.haus;
		const gemeldet = new Map(h.leuchten.map((l) => [l.id, l]));
		const g = lampe && h.geraete[lampe.id];
		return {
			...h,
			// Hier zählen nur die Lampen.
			himmel: null,
			leuchten: teile.map((t) => ({ ...t, ...(t.id === t.lampe || t.lampe === lampe?.id ? {} : { an: gemeldet.get(t.id)?.an, hell: gemeldet.get(t.id)?.hell, weg: gemeldet.get(t.id)?.weg }) })),
			geraete: g ? { ...h.geraete, [g.id]: { ...g, an: probe > 0, hell: probe, weg: false, vorab: true as const } } : h.geraete
		};
	});
	const da = $derived(blatt ? quellen(haus, blatt) : []);
	const hell = $derived(helligkeiten(haus));
	const quelle = $derived(da.find((q) => q.leuchte.id === gewaehlt));
	/** Ließ sich eine neue Stelle nicht sichern, gibt es sie nicht mehr. */
	const stelle = $derived(quelle && welche < quelle.stellen.length ? welche : 0);
	/** Wo die gewählte hängt, in Metern. */
	const hier = $derived(quelle?.leuchte.ort ? quelle.stellen[stelle] : null);
	/** Alle Teile derselben Lampe, die gewählte zuerst. */
	const zusammen = $derived(teil ? [teil.id, ...teile.filter((t) => t.lampe === teil.lampe && t.id !== teil.id).map((t) => t.id)] : []);

	/* ---------- Der Ausschnitt ---------- */
	/** Worum herum der Plan steht. Rückt erst beim Loslassen nach. */
	let mitte = $state.raw<Punkt | null>(null);
	/** Solange jemand zieht, bleibt der Ausschnitt stehen: Im Zimmer nebenan spränge er sonst unter dem Finger. */
	let fest = $state.raw<Rechteck | null>(null);
	const nachruecken = () => (mitte = hier ? (hier.bis ? [(hier.ort[0] + hier.bis[0]) / 2, (hier.ort[1] + hier.bis[1]) / 2] : hier.ort) : null);
	const ziel = $derived.by((): Rechteck => {
		if (!blatt) return [0, 0, 1, 1];
		const [bx, by, bb, bt] = blatt.rahmen;
		const [x, y, b, t] = fest ?? (zimmer && mitte ? sicht_um(blatt, zimmer, mitte) : blatt.rahmen);
		return [(x - bx) / bb, (y - by) / bt, b / bb, t / bt];
	});
	/** Der Plan fährt dorthin, und die Punkte mit ihm. Gerechnet im Anteil am Blatt: Eine andere Etage ist kein Weg. */
	const fahrt = Tween.of(() => ziel, { duration: () => (prefersReducedMotion.current ? 0 : 420), easing: cubicOut });
	const sicht = $derived.by((): Rechteck => {
		const [bx, by, bb, bt] = blatt?.rahmen ?? [0, 0, 1, 1];
		const [x, y, b, t] = fahrt.current;
		return [bx + x * bb, by + y * bt, b * bb, t * bt];
	});

	/* ---------- Liste ---------- */
	const zahl = new Intl.NumberFormat('de-DE');
	const meter = (n: number) => `${n.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}\u00a0m`;
	const gruppen = $derived(
		(blatt?.zimmer ?? []).flatMap((x) => {
			const l = data.lampen.filter((d) => d.raum === x.raum?.id && zimmer_auf(blatt, d.raum));
			return l.length ? [{ raum: x.raum!, l: l.map((d) => ({ d, t: teile.filter((t) => t.lampe === d.id) })) }] : [];
		})
	);
	/** Lampen, und was an ihnen fehlt, wenn die anderen Teile schon hängen, etwa nach einem Tausch. */
	const ohne = $derived(gruppen.flatMap((g) => g.l.flatMap(({ d, t }) => t.filter((x) => !x.ort).map((x) => ({ d, id: x.id, name: x.id === d.id ? d.name : (alle_teile([d]).find((y) => y.id === x.id)?.name ?? d.name), raum: g.raum })))));
	const plaetze = (t: { weitere?: Punkt[] }[]) => t.reduce((n, x) => n + 1 + (x.weitere?.length ?? 0), 0);
	/** Alles zusammen, in Lumen. */
	const summe = (t: { lumen: number; weitere?: Punkt[] }[]) => t.reduce((n, x) => n + x.lumen * plaetze([x]), 0);
	/** Wie hell eine Lampe oder ein Teil von ihr ohne Zutun ist, und ob jemand etwas eingestellt hat. */
	function leuchtkraft(d: Lampe, id: string) {
		const v = vorgabe(alle_teile([d]).find((t) => t.id === id) ?? d, d.symbol);
		return { ...v, belegt: belegt(v), von_hand: eigen[id]?.lumen !== undefined };
	}
	/** Unter dem Namen in der Liste: mehrere an einem Schalter, und wenn die Zahl daneben nicht die vom Hersteller ist. */
	function neben(d: Lampe, t: Leuchte[]): string {
		const l = t.map((x) => leuchtkraft(d, x.id));
		const woher = l.some((x) => x.von_hand) ? 'von Hand' : l.some((x) => !x.belegt) ? 'geschätzt' : null;
		return [plaetze(t) > 1 ? `${plaetze(t)}\u00a0Leuchten` : null, woher].filter(Boolean).join(', ');
	}

	/* ---------- Wählen ---------- */
	let karte: HTMLElement | undefined = $state();
	/** Wo jemand in der Liste stand. */
	let liste_bei: { id: string; y: number } | null = null;
	/** Die Karte ist ein Eintrag im Verlauf: Zurück schließt erst sie. War sie beim Öffnen der Seite schon da, ist es deren eigener, und Zurück ginge aus dem Grundriss hinaus. `stehenbleiben`: Der Finger liegt schon darauf. */
	function waehlen(id: string | null, nr_der_stelle = 0, stehenbleiben = false) {
		const vorher = gewaehlt;
		const t = teile.find((x) => x.id === id);
		gewaehlt = t?.id ?? null;
		welche = nr_der_stelle;
		if (t) {
			const nr = alle.findIndex((b) => zimmer_auf(b, t.raum ?? lampen.get(t.lampe)?.raum));
			if (nr >= 0) blatt_nr = nr;
			const g = live.haus.geraete[t.lampe];
			if (g) probe = g.an && g.hell ? g.hell : 60;
			if (!page.state.leuchte) pushState('', { leuchte: t.id });
			else if (page.state.leuchte !== t.id) replaceState('', { ...page.state, leuchte: t.id });
		} else if (vorher) {
			if (page.state.direkt) replaceState('', {});
			else if (page.state.leuchte) history.back();
			void zur_liste();
		}
		if (!stehenbleiben) nachruecken();
	}
	$effect(() => {
		const im_verlauf = page.state.leuchte;
		untrack(() => {
			if (!im_verlauf) return void (gewaehlt && waehlen(null));
			// Vor, nachdem jemand zurück war. Gibt es sie nicht mehr, ist auch dort nichts.
			if (gewaehlt) return;
			if (teile.some((t) => t.id === im_verlauf)) waehlen(im_verlauf);
			else history.back();
		});
	});
	$effect(() => {
		// Etwa nach „Rückgängig“: Dann gibt es sie so nicht mehr, und mit ihr geht die Karte zu.
		if (gewaehlt && !teil) untrack(() => waehlen(null));
	});
	/** Zurück zur Übersicht, oder in den Raum, aus dem jemand kam. */
	const heim = $derived(zurueck_nach(verlauf.davor, live.haus));
	/** Aus einem Raum oder von einem Gerät hierher: gleich das richtige Blatt, und die Lampe schon ausgewählt. Dann führt „Fertig“ dorthin zurück. */
	const verlangt = $derived(page.url.searchParams.get('leuchte'));
	const heimwaerts = $derived(!!page.state.direkt && !!verlauf.davor);
	const fertig = () => (heimwaerts ? history.back() : waehlen(null));
	afterNavigate(({ type }) => {
		if (type === 'popstate') return;
		const t = teile.find((x) => x.id === verlangt || x.lampe === verlangt);
		const nr = alle.findIndex((b) => zimmer_auf(b, page.url.searchParams.get('raum')));
		if (t) replaceState('', { leuchte: t.id, direkt: true });
		else if (nr >= 0) blatt_nr = nr;
	});
	async function aus_der_liste(id: string) {
		liste_bei = { id, y: scrollY };
		waehlen(id);
		await gezeichnet();
		scrollTo(0, 0);
		karte?.focus({ preventScroll: true });
	}
	async function zur_liste() {
		if (!liste_bei) return;
		const { id, y } = liste_bei;
		liste_bei = null;
		// Der Verlauf stellt die Seite selbst zurück, aber noch bevor die Liste wieder dasteht.
		for (let n = 0; n < 2; n++) await new Promise((f) => requestAnimationFrame(f));
		scrollTo(0, y);
		document.querySelector<HTMLElement>(`[data-leuchte="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
	}
	/** Der Teil im Baum der Lampe, und worin er steckt. */
	const baum = $derived.by(() => {
		if (!lampe || !teil) return null;
		const suchen = (t: Lampenteil, eltern: Lampenteil | null): { t: Lampenteil; eltern: Lampenteil | null } | null => {
			if (t.id === teil!.id) return { t, eltern };
			for (const m of t.mittel) {
				const r = suchen(m, t);
				if (r) return r;
			}
			return null;
		};
		return suchen(lampe, null);
	});

	/* ---------- Sichern ---------- */
	/** Was noch hinaus muss. Es geht nacheinander: Wer schnell schiebt, schickt den letzten Stand, nicht jeden dazwischen. */
	let offen: Leuchtenaenderung[] = [];
	/** Was gerade hinausgeht, und welcher Stand danach gilt; `null`: gescheitert. Mehrere sind es nur, wenn jemand die Seite verlässt. */
	let unterwegs: { w: Leuchtenaenderung; stand?: number | null }[] = [];
	let verlassen = false;
	let uhr: ReturnType<typeof setTimeout> | undefined;
	const ruht = () => !unterwegs.length && !zug && !offen.length;
	/** Nur hier, solange der Finger noch schiebt. */
	const zeigen = (w: Leuchtenaenderung) => (eigen = geaendert(eigen, w));
	/** Zeigen und sichern, auf Wunsch erst, wenn so lange nichts nachkommt. */
	function setzen(w: Leuchtenaenderung, nach = 0) {
		zeigen(w);
		offen = angehaengt(offen, w);
		clearTimeout(uhr);
		if (nach) uhr = setTimeout(() => void abschicken(), nach);
		else void abschicken();
	}
	/** `sofort`: auch neben einer, die noch unterwegs ist. */
	async function abschicken(sofort = false) {
		if ((unterwegs.length && !sofort) || !offen.length) return;
		const dies: (typeof unterwegs)[number] = { w: offen.reduce(beide) };
		offen = [];
		unterwegs.push(dies);
		const r = await aktion<{ stand: number }>('/einstellungen/leuchten?/setzen', { leuchten: JSON.stringify(dies.w), von: ICH, nr: String(++nr) }, true);
		// Schließt jemand Hus, scheitert in Chrome für die Seite, was noch läuft, kurz bevor sie davon erfährt. Was wartet, soll dann noch hinaus und nicht mit verfallen.
		if (!r.ok) await new Promise((f) => setTimeout(f, 100));
		dies.stand = r.ok ? r.daten.stand : null;
		if (!r.ok) {
			// Was seitdem an anderen Lampen dazukam, geht noch hinaus.
			offen = ohne_gescheitertes(offen, dies.w);
			hinweis_zeigen({ text: `${r.fehler} Es gilt wieder, was gesichert war.` }, 6000);
		}
		if (unterwegs.some((x) => x.stand === undefined)) return;
		// Erst jetzt steht fest, was gilt: Der Server nimmt sie in der Reihenfolge, in der sie hinausgingen, egal, welche zuerst ankam.
		const gut = unterwegs.filter((x) => x.stand !== null);
		const neuster = Math.max(0, ...gut.map((x) => x.stand!));
		gesichert = gut.reduce((plan, x) => geaendert(plan, x.w), gesichert);
		genannt = Math.max(genannt, neuster);
		// Kam dazwischen nichts von woanders, ist es genau dieser Stand.
		if (gut.length && neuster === hier_gilt + gut.length) hier_gilt = neuster;
		if (gut.length < unterwegs.length) {
			[zug, fest] = [null, null];
			eigen = offen.reduce(geaendert, gesichert);
			nachruecken();
		}
		unterwegs = [];
		if (offen.length) await abschicken();
		else if (!verlassen) abgleichen();
	}
	$effect(() => {
		// Wer geht, während noch etwas wartet, soll es nicht verlieren. Am iPhone ist „nicht mehr zu sehen“ oft das Letzte, was eine Seite erfährt.
		const gehen = () => {
			clearTimeout(uhr);
			void abschicken(true);
		};
		const verdeckt = () => document.hidden && gehen();
		addEventListener('pagehide', gehen);
		document.addEventListener('visibilitychange', verdeckt);
		return () => {
			removeEventListener('pagehide', gehen);
			document.removeEventListener('visibilitychange', verdeckt);
			[verlassen, zug] = [true, null];
			gehen();
		};
	});
	/*
	 * Verschiebt jemand an einem anderen Gerät etwas, gilt es hier auch, sobald hier nichts mehr offen
	 * ist. Was neuer ist, sagt die Nummer des Stands: Über eine langsame Verbindung kommt manches
	 * später an als das, was danach geschah.
	 */
	let hier_gilt = untrack(() => data.stand);
	/** Der neueste, von dem diese Seite weiß. */
	let genannt = untrack(() => data.stand);
	/** So oft wurde für ihn schon nachgeladen. */
	let versucht = { stand: 0, mal: 0 };
	function abgleichen() {
		genannt = Math.max(genannt, live.haus.leuchten_stand, data.stand);
		if (!ruht() || genannt <= hier_gilt) return;
		if (data.stand > hier_gilt) {
			hier_gilt = data.stand;
			gesichert = eigen = data.eigen;
			nachruecken();
		}
		if (genannt <= hier_gilt) return;
		if (versucht.stand !== genannt) versucht = { stand: genannt, mal: 0 };
		// Ohne Netz kommt nichts. Ob es ankam, zeigt erst der Vergleich.
		if (versucht.mal++ < 3) void neu_laden().catch(() => false).then(() => setTimeout(abgleichen, 700 * versucht.mal));
	}
	$effect(() => {
		void [live.haus.leuchten_stand, data];
		untrack(abgleichen);
	});
	$effect(() => {
		// War die Leitung weg, scheiterte vielleicht auch das Nachladen. Jetzt lohnt es sich wieder.
		if (!live.steht) return;
		untrack(() => {
			versucht.mal = 0;
			abgleichen();
		});
	});

	const aendern = (w: LeuchteNeu, nach = 0) => teil && setzen({ [teil.id]: w }, nach);
	/** Safari meldet das Loslassen eines Reglers nicht, wenn Hus ihn dabei zurechtrückt, weil es rundet. Gesichert wird deshalb auch, wenn kurz nichts mehr kommt. */
	const RUHE = 400;
	/** Der Platz der gewählten, wie er gerade ist. */
	const platz = (): LeuchteNeu => {
		const { raum = null, ort = null, bis = null, weitere = null } = eigen[gewaehlt ?? ''] ?? {};
		return { raum, ort, bis, weitere };
	};
	/** Nimmt womöglich viele Plätze auf einmal weg, deshalb mit einem Weg zurück. Der stellt nur wieder her, was sich hier geändert hat. */
	function mit_rueckweg(text: string, w: Leuchtenaenderung, danach: string | null) {
		const vorher = Object.fromEntries(Object.entries(w).map(([id, x]) => [id, Object.fromEntries((Object.keys(x ?? OHNE_ALLES) as (keyof LeuchteNeu)[]).map((k) => [k, eigen[id]?.[k] ?? null]))]));
		setzen(w);
		waehlen(danach);
		hinweis_zeigen({ text, rueckgaengig: () => setzen(vorher) });
	}

	/** Als Ganzes so weit rücken, dass alles auf dem Blatt liegt. */
	function auf_das_blatt(l: Punkt[]): Punkt[] {
		const [dx, dy] = [0, 1].map((i) => {
			const [von, bis, w] = [blatt.rahmen[i], blatt.rahmen[i] + blatt.rahmen[i + 2], l.map((p) => p[i])];
			return Math.max(0, von - Math.min(...w)) + Math.min(0, bis - Math.max(...w));
		});
		return l.map(([x, y]) => [x + dx, y + dy]);
	}
	/** Nicht genau auf eine andere, sonst sähe man sie nicht. */
	function daneben([x, y]: Punkt): Punkt {
		for (let n = 0; n < 8 && da.some((q) => q.leuchte.ort && q.leuchte.id !== gewaehlt && q.stellen.some((s) => abstand(s, [x, y]) < 0.12)); n++) y += y + 0.6 > blatt.rahmen[1] + blatt.rahmen[3] ? -0.25 : 0.25;
		return [x, y];
	}

	async function platz_geben(d: Lampe, id: string) {
		const x = zimmer_auf(blatt, d.raum);
		if (!x) return;
		setzen({ [id]: { ...OHNE_ALLES, ...eigen[id], raum: x.raum!.id, ort: im_zimmer(x, daneben(x.licht[0] ?? auf_dem_blatt(x, [0.5, 0.5]))), bis: null, weitere: null } });
		await aus_der_liste(id);
	}
	function herausnehmen() {
		if (!lampe) return;
		const weg = alle_teile([lampe]).filter((t) => eigen[t.id]?.ort);
		mit_rueckweg(weg.length > 1 ? `${weg.length}\u00a0Leuchten aus dem Grundriss genommen.` : `${lampe.name} aus dem Grundriss genommen.`, Object.fromEntries(weg.map(({ id }) => [id, { raum: null, ort: null, bis: null, weitere: null }])), null);
	}
	/** Jedes Leuchtmittel bekommt einen eigenen Platz. */
	function aufteilen() {
		if (!teil?.ort || !baum || !zimmer || !quelle) return;
		const m = baum.t.mittel;
		const { lumen: gesagt } = eigen[teil.id] ?? {};
		const lumen = gesagt ? Math.min(GRENZEN.lumen[1], Math.max(GRENZEN.lumen[0], Math.round((gesagt * quelle.stellen.length) / m.length))) : undefined;
		const orte = auf_das_blatt(aufgeteilt(quelle.stellen, m.length)).map(daneben);
		setzen({ [teil.id]: null, ...Object.fromEntries(m.map((t, i) => [t.id, { ...OHNE_ALLES, raum: zimmer.raum!.id, ort: im_zimmer(zimmer, orte[i]), lumen: lumen ? eigene_lumen(t, lampe!.symbol, lumen) : null }])) });
		waehlen(m[0].id);
	}
	function zusammenfassen() {
		if (!baum?.eltern || !zimmer) return;
		const { eltern } = baum;
		const alles = alle_teile(eltern.mittel);
		const orte = da.filter((q) => q.leuchte.ort && alles.some((x) => x.id === q.leuchte.id)).flatMap((q) => q.stellen.flatMap((x) => (x.bis ? [x.ort, x.bis] : [x.ort])));
		if (!orte.length) return;
		const lumen = Math.min(GRENZEN.lumen[1], summe(teile.filter((t) => alles.some((x) => x.id === t.id))));
		const eigene = alles.some((t) => eigen[t.id]?.lumen);
		const { z, ort } = platz_bei(blatt, [0, 1].map((i) => orte.reduce((n, o) => n + o[i], 0) / orte.length) as Punkt, zimmer);
		mit_rueckweg(`${eltern.id === lampe?.id ? lampe.name : eltern.name} ist jetzt eine Leuchte.`, { ...Object.fromEntries(alles.filter((t) => eigen[t.id]).map((t) => [t.id, null])), [eltern.id]: { ...OHNE_ALLES, raum: z.raum!.id, ort, lumen: eigene ? eigene_lumen(eltern, lampe!.symbol, lumen) : null } }, eltern.id);
	}
	function form(band: boolean) {
		if (!teil?.ort || !zimmer) return;
		const [x, y] = auf_dem_blatt(zimmer, teil.ort);
		// Ist noch etwas unterwegs, geht der ganze Platz mit: Überholte das andere Ende den Anfang, lehnte der Server es ab.
		aendern({ ...(ruht() ? {} : platz()), bis: band ? im_zimmer(zimmer, [x + 1 > blatt.rahmen[0] + blatt.rahmen[2] ? x - 1 : x + 1, y]) : null });
	}

	/* ---------- Ziehen ---------- */
	let flaeche: HTMLElement | undefined = $state();
	let zug: { nr: number; von: Punkt; start: { x: number; y: number }; vorher: LeuchteNeu; ort: Punkt; bis?: Punkt; was: 'ganz' | 'ort' | 'bis'; bewegt: boolean } | null = null;
	/** Welche Finger aufliegen. Mit zweien will jemand vergrößern, nicht verschieben. */
	const finger = new Set<number>();
	let mehrere = false;
	const punkt = (e: PointerEvent): Punkt => {
		const r = flaeche!.getBoundingClientRect();
		return [sicht[0] + ((e.clientX - r.left) / r.width) * sicht[2], sicht[1] + ((e.clientY - r.top) / r.height) * sicht[3]];
	};
	const pixel = (n: number) => (n / flaeche!.clientWidth) * sicht[2];
	/**
	 * Wer eine Lampe greift, bewegt diese. Mit dem Finger geht es auch daneben, dann bewegt sich die
	 * gewählte: Unter ihm sähe man sie nicht. Mit der Maus zählt nur, was sie trifft.
	 */
	function runter(e: PointerEvent) {
		if (e.isPrimary) {
			finger.clear();
			mehrere = false;
		}
		finger.add(e.pointerId);
		if (finger.size > 1) {
			mehrere = true;
			return abbruch();
		}
		zug = null;
		// Auf dem ganzen Blatt scrollt der Finger die Seite, dort wählt er nur aus. Mit der Maus lässt sich gleich ziehen.
		if (e.button !== 0 || (!teil && e.pointerType !== 'mouse')) return;
		const p = punkt(e);
		const t = getroffen(da, p, pixel(e.pointerType === 'mouse' ? 14 : 18));
		// Liegen sie eng, etwa in einer Reihe, bleibt die gewählte gemeint.
		const eigene = hier && abstand(hier, p) < pixel(e.pointerType === 'mouse' ? 16 : 26);
		if (e.pointerType === 'mouse' && !eigene && !t) return;
		fest = sicht;
		if (t && !eigene) waehlen(t.q.leuchte.id, t.stelle, true);
		if (!hier) return void (fest = null);
		const { ort, bis } = hier;
		const nah = (x: Punkt) => Math.hypot(x[0] - p[0], x[1] - p[1]) < pixel(20);
		// Auch wer die Maus ruckartig aus dem Plan zieht, lässt hier los.
		flaeche!.setPointerCapture(e.pointerId);
		zug = { nr: e.pointerId, von: p, start: { x: e.clientX, y: e.clientY }, vorher: platz(), ort, bis, was: bis && nah(bis) ? 'bis' : bis && nah(ort) ? 'ort' : 'ganz', bewegt: false };
	}
	function bewegt(e: PointerEvent) {
		if (!zug || e.pointerId !== zug.nr || !zimmer) return;
		if (e.pointerType === 'mouse' && !e.buttons) return abbruch();
		if (!zug.bewegt && Math.hypot(e.clientX - zug.start.x, e.clientY - zug.start.y) < 5) return;
		zug.bewegt = true;
		const p = punkt(e);
		verschieben([p[0] - zug.von[0], p[1] - zug.von[1]], zug);
	}
	/** Alle Stellen in Metern. Gemessen wird an dem Raum, in dem die erste hängt, ein Band richtet sich nach seiner Mitte. */
	function stellen_zeigen([erste, ...rest]: Punkt[], bis?: Punkt) {
		if (!zimmer) return;
		const { z } = platz_bei(blatt, bis ? [(erste[0] + bis[0]) / 2, (erste[1] + bis[1]) / 2] : erste, zimmer);
		if (teil) zeigen({ [teil.id]: { raum: z.raum!.id, ort: im_zimmer(z, erste), bis: bis ? im_zimmer(z, bis) : null, weitere: rest.length ? rest.map((x) => im_zimmer(z, x)) : null } });
	}
	function sichern(nach = 0) {
		if (teil) setzen({ [teil.id]: platz() }, nach);
		nachruecken();
	}
	function stelle_dazu() {
		if (!quelle?.leuchte.ort || !hier || hier.bis) return;
		const [bx, , bb] = blatt.rahmen;
		const naechste = daneben([hier.ort[0] + (hier.ort[0] + 0.7 > bx + bb ? -0.6 : 0.6), hier.ort[1]]);
		const nr = quelle.stellen.length;
		stellen_zeigen([...quelle.stellen.map((x) => x.ort), naechste]);
		welche = nr;
		sichern();
	}
	function stelle_weg() {
		if (!quelle || quelle.stellen.length < 2) return;
		stellen_zeigen(quelle.stellen.filter((_, i) => i !== stelle).map((x) => x.ort));
		welche = 0;
		sichern();
	}
	/** Kürzer wird kein Band, sonst wäre es keins mehr. */
	const KURZ = 0.2;
	/** Auf fünf Zentimeter genau, ein Band als Ganzes und nichts vom Blatt herunter. */
	function verschieben(weg: Punkt, { ort, bis, was }: { ort: Punkt; bis?: Punkt; was: 'ganz' | 'ort' | 'bis' }) {
		const mit = was === 'bis' ? [bis!] : was === 'ort' || !bis ? [ort] : [ort, bis];
		const [dx, dy] = [0, 1].map((i) => {
			const [von, nach, w] = [blatt.rahmen[i], blatt.rahmen[i] + blatt.rahmen[i + 2], mit.map((p) => p[i])];
			const d = Math.max(von - Math.min(...w), Math.min(nach - Math.max(...w), weg[i]));
			// Wer nur nach links schiebt, soll sie nicht auch nach oben rücken.
			return d ? Math.round((w[0] + d) * 20) / 20 - w[0] : 0;
		});
		const neu = ([x, y]: Punkt): Punkt => [x + dx, y + dy];
		const [a, b] = [was === 'bis' ? ort : neu(ort), bis && (was === 'ort' ? bis : neu(bis))];
		if (b && Math.hypot(a[0] - b[0], a[1] - b[1]) < KURZ) return;
		stellen_zeigen(quelle!.stellen.map((x, i) => (i === stelle ? a : x.ort)), b);
	}
	function hoch(e: PointerEvent) {
		finger.delete(e.pointerId);
		if (mehrere || (zug && e.pointerId !== zug.nr)) return;
		const z = zug;
		[zug, fest] = [null, null];
		if (z?.bewegt) return sichern();
		if (e.button !== 0) return;
		const t = getroffen(da, punkt(e), pixel(28));
		if (t && (t.q.leuchte.id !== gewaehlt || t.stelle !== stelle)) {
			tick();
			waehlen(t.q.leuchte.id, t.stelle);
		} else nachruecken();
		abgleichen();
	}
	/** Zurück-Geste, Anruf, ein zweiter Finger: Das ist kein Loslassen. */
	function abbruch(e?: PointerEvent) {
		if (e) finger.delete(e.pointerId);
		const z = zug;
		[zug, fest] = [null, null];
		if (z?.bewegt && gewaehlt) zeigen({ [gewaehlt]: z.vorher });
		abgleichen();
	}
	/** Pfeiltasten und die Knöpfe für VoiceOver. Gesichert wird, wenn kurz nichts mehr kommt. */
	function schieben(x: number, y: number, weit = 0.05) {
		if (!hier) return;
		verschieben([x * weit, y * weit], { ...hier, was: 'ganz' });
		sichern(400);
	}
	const RICHTUNGEN = { ArrowLeft: ['links', -1, 0], ArrowRight: ['rechts', 1, 0], ArrowUp: ['oben', 0, -1], ArrowDown: ['unten', 0, 1] } as const;
	function taste(e: KeyboardEvent) {
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		if (e.key === 'Escape' && zug) {
			// Zurück an ihren Platz, und das Loslassen meint nichts mehr.
			abbruch();
			mehrere = true;
		} else if (e.key === 'Escape' && gewaehlt) fertig();
		else if (hier && Object.hasOwn(RICHTUNGEN, e.key)) {
			const [, x, y] = RICHTUNGEN[e.key as keyof typeof RICHTUNGEN];
			schieben(x, y, e.shiftKey ? 0.5 : 0.05);
		} else return;
		e.preventDefault();
	}

	/* ---------- Blinken ---------- */
	let blinkt = $state(false);
	async function blinken() {
		if (!teil || blinkt) return;
		blinkt = true;
		const r = await aktion('/einstellungen/leuchten?/blinken', { id: teil.id });
		blinkt = false;
		if (!r.ok) hinweis_zeigen({ text: r.fehler }, 5000);
	}

	/** Gleichmäßig für das Auge: von 10 auf 20 Lumen ist es so weit wie von 1000 auf 2000. */
	const LM = [Math.log(10), Math.log(6000)] as const;
	const weite_von_hand = $derived(!!teil && eigen[teil.id]?.weite !== undefined);
	const kraft = $derived(lampe && teil ? leuchtkraft(lampe, teil.id) : null);
	/** Woher die Zahl kommt. Sind es mehrere gleiche, steht da, wie sie sich zusammensetzt. */
	const woher = $derived.by(() => {
		if (!kraft) return '';
		const { nenn, von_hand } = kraft;
		if (von_hand) return teil?.weitere ? 'je Leuchte, von Hand' : 'von Hand';
		if (!kraft.belegt) return nenn.some((x) => x !== undefined) ? 'teils geschätzt' : 'geschätzt, genauer steht es auf der Packung';
		if (nenn.length === 1) return teil?.weitere ? 'je Leuchte, laut Hersteller' : 'laut Hersteller';
		return new Set(nenn).size === 1 ? `laut Hersteller, ${nenn.length}\u00a0× ${zahl.format(nenn[0]!)}\u00a0lm` : `laut Hersteller, ${nenn.length} zusammen`;
	});
</script>

<svelte:head><title>Leuchten – Hus</title></svelte:head>

{#snippet regler(name: string, wert: string, w: number, [min, max]: readonly [number, number], schritt: number, tun: (n: number, nach: number) => void, neben: string, zurueck?: () => void, wohin = 'Automatisch')}
	<div class="regler">
		<label><span class="kopfzeile" aria-hidden="true"><span>{name}</span><span class="wert">{wert}</span></span><input type="range" aria-label={name} {min} {max} step={schritt} value={w} aria-valuetext={wert} style:--voll="{Math.min(100, Math.max(0, ((w - min) / (max - min)) * 100))}%" oninput={(e) => tun(Number(e.currentTarget.value), RUHE)} onchange={(e) => tun(Number(e.currentTarget.value), 0)} /></label>
		<div class="neben"><span>{neben}</span>{#if zurueck}<button type="button" onclick={zurueck}>{wohin}</button>{/if}</div>
	</div>
{/snippet}

<Seite titel="Leuchten" zurueck={teil ? { href: '/einstellungen/leuchten', text: heimwaerts ? heim.text : 'Leuchten', tun: fertig } : heim} breit>
	<Leitungsband {live} />
	{#if blatt}
		<p class="stand">Wo sie hängen und wie hell sie sind. Danach richtet sich das Licht im Grundriss.</p>
		<div class="spalten">
			<div class="plan">
				{#if alle.length > 1}
					<div class="etagen"><div class="segmente" role="group" aria-label="Etage" style:--anzahl={alle.length}>
						{#each alle as b, i (b.id)}<button type="button" aria-pressed={blatt === b} onclick={() => { liste_bei = null; waehlen(null); blatt_nr = i; }}>{etage_kurz(b.name, alle.length)}</button>{/each}
					</div></div>
				{/if}
				<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
				<div class="flaeche" class:zieht={!!hier} bind:this={flaeche} role="group" tabindex="0" aria-label={teil && lampe ? `${lampe.name} verschieben mit den Pfeiltasten` : 'Grundriss'} onpointerdown={runter} onpointermove={bewegt} onpointerup={hoch} onpointercancel={abbruch} onkeydown={taste}>
					<Planausschnitt {blatt} {haus} {sicht}>
						<Leuchtpunkte l={da} {sicht} {hell} gewaehlt={zusammen} {stelle} reichweite={hier?.weite} einzeln={!!teil} />
					</Planausschnitt>
				</div>
				<p class="fuss">{teil ? 'Ziehen verschiebt sie. Mit dem Finger geht das auch daneben, dann verdeckt er sie nicht.' : 'Tippe auf eine Leuchte, um sie zu verschieben oder einzustellen.'}</p>
			</div>

			<div class="rechts">
				{#if teil && lampe}
					<section class="karte" bind:this={karte} tabindex="-1" aria-label={lampe.name}>
						<div class="wer">
							<span class="bild"><Symbol name={lampe.symbol} groesse="24px" /></span>
							<span class="worte"><b>{lampe.name}</b><span>{baum?.eltern ? baum.t.name : zimmer?.raum?.name}{quelle && hier && quelle.stellen.length > 1 ? `, Leuchte ${stelle + 1} von ${quelle.stellen.length}` : ''}</span></span>
							<button type="button" class="kapselknopf" onclick={fertig}>Fertig</button>
						</div>
						{#if hier}
							<div class="nur-vorlesen" role="group" aria-label="Verschieben">{#each Object.values(RICHTUNGEN) as [wohin, x, y] (wohin)}<button type="button" tabindex="-1" onclick={() => schieben(x, y, 0.1)}>Zehn Zentimeter nach {wohin}</button>{/each}</div>
						{:else}
							<div class="regler form"><span>Hat noch keinen Platz</span><button type="button" class="kapselknopf" onclick={() => void platz_geben(lampe, teil.id)}>Setzen</button></div>
						{/if}
						{@render regler('Leuchtkraft', `${zahl.format(teil.lumen)}\u00a0lm`, Math.log(teil.lumen), LM, 0.01, (n, nach) => void (kraft && aendern({ lumen: gestellt(n, kraft) }, nach)), woher, kraft?.von_hand ? () => aendern({ lumen: null }) : undefined, kraft?.belegt ? `Zurück auf ${zahl.format(kraft.lumen)}\u00a0lm` : undefined)}
						{@render regler('Reichweite', meter(teil.weite), teil.weite, GRENZEN.weite, 0.1, (n, nach) => void aendern({ weite: Math.round(n * 10) / 10 }, nach), weite_von_hand ? 'von Hand' : 'aus Bauart und Leuchtkraft', weite_von_hand ? () => aendern({ weite: null }) : undefined)}
						{@render regler('Ansehen bei', `${probe}\u00a0%`, probe, [0, 100], 1, (n) => (probe = n), 'nur hier, die Lampe bleibt, wie sie ist')}
						{#if hier && !teil.weitere}
						<div class="regler form"><span>Form</span>
							<div class="segmente" role="group" aria-label="Form"><button type="button" aria-pressed={!teil.bis} onclick={() => form(false)}>Punkt</button><button type="button" aria-pressed={!!teil.bis} onclick={() => teil.bis || form(true)}>Band</button></div>
						</div>
						{/if}
					</section>
					{#if zusammen.length > 1}
						<section class="gruppe teile">
							<Gruppenkopf leise titel="Einzeln platziert" zahl={zusammen.length} worte={['Leuchte', 'Leuchten']} />
							<ul class="liste">{#each alle_teile([lampe]).filter((t) => zusammen.includes(t.id)) as t (t.id)}<li><button type="button" class="zeile" aria-pressed={t.id === gewaehlt} onclick={() => waehlen(t.id)}><span class="haupt">{t.name}{#if !teile.find((x) => x.id === t.id)?.ort}<span class="wert">, ohne Platz</span>{/if}</span>{#if t.id === gewaehlt}<span class="haken"><Symbol name="haken" groesse="1.1em" /></span>{/if}</button></li>{/each}</ul>
						</section>
					{/if}
					<ul class="liste knoepfe">
						<li><button type="button" class="zeile knopf" aria-disabled={blinkt} onclick={() => void blinken()}>{blinkt ? 'Blinkt …' : 'Kurz blinken lassen'}</button></li>
						{#if hier && !teil.bis && plaetze([teil]) <= GRENZEN.weitere}<li><button type="button" class="zeile knopf" onclick={stelle_dazu}>Noch eine Leuchte an diesem Schalter</button></li>{/if}
						{#if teil.weitere}<li><button type="button" class="zeile knopf" onclick={stelle_weg}>Diese Leuchte entfernen</button></li>{/if}
						{#if hier && baum?.t.mittel.length}<li><button type="button" class="zeile knopf" onclick={aufteilen}>In {baum.t.mittel.length} einzelne aufteilen</button></li>{/if}
						{#if baum?.eltern}<li><button type="button" class="zeile knopf" onclick={zusammenfassen}>Als eine Leuchte zeigen</button></li>{/if}
						<li><button type="button" class="zeile knopf zerstoerend" onclick={herausnehmen}>{zusammen.length > 1 ? `Alle ${zusammen.length} aus dem Grundriss nehmen` : 'Aus dem Grundriss nehmen'}</button></li>
					</ul>
				{:else}
					{#if ohne.length}
						<section class="gruppe">
							<Gruppenkopf leise titel="Noch ohne Platz" zahl={ohne.length} worte={['Leuchte', 'Leuchten']} />
							<ul class="liste">
								{#each ohne as { d, id, name, raum } (id)}
									<li><div class="zeile lampe"><span class="bild"><Symbol name={d.symbol} groesse="22px" /></span><span class="inhalt" {...EIN_SATZ}><span class="haupt">{name}</span><span class="neben">{raum.name}</span></span><button type="button" class="kapselknopf" aria-label="{name}, {raum.name}: Platz geben" data-leuchte={id} onclick={() => void platz_geben(d, id)}>Setzen</button></div></li>
								{/each}
							</ul>
							<p class="fuss">Bis dahin leuchten sie aus der Mitte des Raums.</p>
						</section>
					{/if}
					{#each gruppen as g (g.raum.id)}
						{@const l = g.l.filter(({ t }) => t.some((x) => x.ort))}
						{#if l.length}
							<section class="gruppe">
								<h2>{g.raum.name}</h2>
								<ul class="liste">
									{#each l as { d, t } (d.id)}
										{@const dazu = neben(d, t)}
										<li><button type="button" class="zeile lampe" data-leuchte={t.find((x) => x.ort)!.id} onclick={() => void aus_der_liste(t.find((x) => x.ort)!.id)}><span class="bild"><Symbol name={d.symbol} groesse="22px" /></span><span class="inhalt"><span class="haupt">{d.name}</span>{#if dazu}<span class="neben">{dazu}</span>{/if}</span><span class="wert">{zahl.format(summe(t))}&nbsp;lm</span><span class="winkel"><Symbol name="winkel-rechts" groesse="1em" /></span></button></li>
									{/each}
								</ul>
							</section>
						{/if}
					{:else}
						<p class="band">Auf diesem Blatt gibt es keine Lampen.</p>
					{/each}
				{/if}
			</div>
		</div>
	{:else}
		<p class="band">Noch gibt es keinen Grundriss. {live.haus.leitung !== 'ja' ? 'Er kommt, sobald Hus mit Home Assistant verbunden ist.' : 'Er kommt, sobald es in Home Assistant Bereiche mit Geräten gibt.'}</p>
	{/if}
</Seite>

<style>
	.segmente {
		margin: 0 0 var(--raum-3);
	}

	/* Mit großer Systemschrift nur so groß, dass „Obergeschoss“ noch hineinpasst, wie auf „Jetzt“. */
	.etagen {
		container: etagen / inline-size;
	}

	.etagen button {
		padding-inline: 2px;
		font-size: min(var(--unterzeile), calc((100cqi / var(--anzahl) - 10px) / 6.9));
	}

	.flaeche {
		cursor: pointer;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		-webkit-tap-highlight-color: transparent;
	}

	.flaeche.zieht {
		cursor: move;
		touch-action: none;
	}

	.fuss {
		margin: 0;
		padding: var(--raum-2) var(--raum-4) var(--raum-4);
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.karte {
		margin: 0 0 var(--raum-5);
		padding: var(--raum-1) var(--raum-4) var(--raum-2);
		border-radius: var(--radius);
		background: var(--flaeche);
	}

	.karte:focus {
		outline: none;
	}

	.wer {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		padding: 10px 0;
	}

	.worte {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		line-height: 1.25;
	}

	.worte span {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		overflow-wrap: anywhere;
	}

	.bild {
		flex: none;
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		border-radius: var(--radius-klein);
		background: var(--licht-2);
		color: var(--auf-licht-2);
	}

	.regler {
		padding: 9px 0 6px;
		border-top: 0.5px solid var(--linie);
	}

	.kopfzeile {
		display: flex;
		justify-content: space-between;
		gap: var(--raum-3);
	}

	.kopfzeile .wert {
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	.regler .neben {
		display: flex;
		justify-content: space-between;
		gap: var(--raum-3);
		min-height: 1.6em;
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.regler .neben button {
		position: relative;
		flex: none;
		padding: 0;
		border: 0;
		background: none;
		color: var(--akzent);
		font-size: inherit;
		cursor: pointer;
	}

	.regler .neben button::after {
		content: '';
		position: absolute;
		inset: -10px -8px;
	}

	.form {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-4);
	}

	.form .segmente {
		flex: 0 1 200px;
		margin: 0;
	}

	input[type='range'] {
		-webkit-appearance: none;
		appearance: none;
		display: block;
		width: 100%;
		height: 32px;
		margin: 0;
		background: none;
		cursor: pointer;
	}

	input[type='range']::-webkit-slider-runnable-track {
		height: 5px;
		border-radius: 3px;
		background: linear-gradient(90deg, var(--akzent) var(--voll), var(--ruhend) var(--voll));
	}

	input[type='range']::-moz-range-track {
		height: 5px;
		border-radius: 3px;
		background: linear-gradient(90deg, var(--akzent) var(--voll), var(--ruhend) var(--voll));
	}

	input[type='range']::-webkit-slider-thumb {
		-webkit-appearance: none;
		width: 26px;
		height: 26px;
		margin-top: -10.5px;
		border-radius: 50%;
		background: #fff;
		box-shadow: 0 1px 5px rgb(0 0 0 / 0.3), 0 0 0 0.5px rgb(0 0 0 / 0.08);
	}

	input[type='range']::-moz-range-thumb {
		width: 26px;
		height: 26px;
		border: 0;
		border-radius: 50%;
		background: #fff;
		box-shadow: 0 1px 5px rgb(0 0 0 / 0.3);
	}

	.lampe {
		min-height: 52px;
		padding-block: var(--raum-2);
		cursor: pointer;
	}

	div.lampe {
		cursor: default;
	}

	li:has(> .lampe) {
		--trenner-links: 62px;
	}

	.lampe .haupt,
	.lampe .neben {
		display: block;
	}

	.wert {
		font-variant-numeric: tabular-nums;
	}

	.teile .zeile {
		cursor: pointer;
	}

	.haken {
		color: var(--akzent);
	}

	.knoepfe {
		margin-bottom: var(--raum-5);
	}

	/* Der Plan bleibt stehen, während die Liste daneben läuft. */
	@media (min-width: 1000px) {
		.spalten {
			display: grid;
			grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
			gap: var(--raum-5);
			align-items: start;
		}

		.plan {
			position: sticky;
			top: 64px;
		}
	}
</style>
