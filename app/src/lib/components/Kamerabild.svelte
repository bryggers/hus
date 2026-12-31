<script lang="ts" module>
	/** Das letzte Bild je Kamera. Wächst aus der Kachel der ganze Schirm (lib/fahrt.ts), fängt er damit an und nicht leer. */
	const letzte = new Map<string, { daten: Uint8Array<ArrayBuffer>; typ: string; am: number; groesse: Bildgroesse }>();
	const GILT_MS = 60_000;
	const RANG: Bildgroesse[] = ['klein', 'mittel', 'gross'];
	/** Ein großes weicht einem kleineren erst, wenn es deutlich älter ist. */
	function behalten(id: string, daten: Uint8Array<ArrayBuffer>, typ: string, groesse: Bildgroesse, am: number) {
		const da = letzte.get(id);
		if (!da || RANG.indexOf(groesse) >= RANG.indexOf(da.groesse) || am - da.am > BLASS_MS) letzte.set(id, { daten, typ, am, groesse });
	}
	const von_eben = (id: string) => ((l) => (l && Date.now() - l.am < GILT_MS ? l : undefined))(letzte.get(id));
</script>

<script lang="ts">
	/**
	 * Das Bild einer Kamera, immer wieder neu, solange jemand hinsieht: nur im sichtbaren Teil der
	 * Seite und nur, wenn Hus vorn ist. Kommt keins nach, bleibt das letzte stehen, blasser und mit
	 * seinem Alter. Sonst sähe ein altes aus wie das von jetzt.
	 */
	import { untrack } from 'svelte';
	import Symbol from './Symbol.svelte';
	import { alter_text, BLASS_MS, gleiches_bild, type Bildgroesse } from '#lib/kamera';
	import { pfad } from '#lib/pfad';

	let {
		id,
		groesse = 'mittel',
		takt = 2000,
		ganz = false,
		stand = $bindable('')
	}: {
		id: string;
		groesse?: Bildgroesse;
		/** Alle so viele Millisekunden ein neues. */
		takt?: number;
		/** Nichts abschneiden, wenn die Kamera ein anderes Format hat. */
		ganz?: boolean;
		/** „gerade eben“, „vor 20 s“, „lädt …“ */
		stand?: string;
	} = $props();

	let el: HTMLElement | undefined = $state();
	let zu_sehen = $state(false);
	let vorn = $state(true);
	const eben = untrack(() => von_eben(id));
	let quelle = $state<string | null>(eben ? URL.createObjectURL(new Blob([eben.daten], { type: eben.typ })) : null);
	let am = $state(eben?.am ?? 0);
	let kam_nicht = $state(false);
	let uhr = $state(eben ? Date.now() : 0);
	let bytes: Uint8Array<ArrayBuffer> = eben?.daten ?? new Uint8Array();

	$effect(() => {
		if (!el) return;
		const b = new IntersectionObserver((l) => (zu_sehen = l.at(-1)!.isIntersecting), { rootMargin: '80px' });
		b.observe(el);
		const sicht = () => (vorn = document.visibilityState === 'visible');
		sicht();
		document.addEventListener('visibilitychange', sicht);
		return () => {
			b.disconnect();
			document.removeEventListener('visibilitychange', sicht);
		};
	});

	/** Eins nach dem anderen: Antwortet die Kamera langsam, stauen sich keine Anfragen. */
	$effect(() => {
		if (!zu_sehen || !vorn) return;
		const [adresse, pause] = [pfad(`/kameras/${encodeURIComponent(id)}/bild?g=${groesse}`), takt];
		let halt = new AbortController();
		let naechstes: ReturnType<typeof setTimeout> | undefined;
		let fehl = 0;
		let ende = false;
		async function holen() {
			const seit = Date.now();
			const geduld = setTimeout(() => halt.abort(), 15_000);
			try {
				const r = await fetch(adresse, { cache: 'no-store', signal: halt.signal });
				if (!r.ok) throw new Error(String(r.status));
				const daten = new Uint8Array(await r.arrayBuffer());
				if (!gleiches_bild(bytes, daten)) {
					const neu = URL.createObjectURL(new Blob([daten], { type: r.headers.get('content-type') ?? '' }));
					const b = new Image();
					b.src = neu;
					// Erst fertig lesen, dann tauschen: Sonst blitzt es dazwischen leer auf.
					await b.decode().catch((x) => {
						URL.revokeObjectURL(neu);
						throw x;
					});
					if (ende) return URL.revokeObjectURL(neu);
					const alt = quelle;
					[quelle, bytes] = [neu, daten];
					uhr = am = Date.now();
					behalten(id, daten, r.headers.get('content-type') ?? '', groesse, am);
					if (alt) setTimeout(() => URL.revokeObjectURL(alt), 1000);
				}
				kam_nicht = false;
				fehl = 0;
			} catch {
				if (ende) return;
				halt = new AbortController();
				fehl++;
				kam_nicht = true;
			} finally {
				clearTimeout(geduld);
			}
			naechstes = setTimeout(holen, Math.max(200, (fehl ? Math.min(8000, pause * 2 ** fehl) : pause) - (Date.now() - seit)));
		}
		void holen();
		return () => {
			ende = true;
			halt.abort();
			clearTimeout(naechstes);
		};
	});
	$effect(() => () => void (quelle && URL.revokeObjectURL(quelle)));

	$effect(() => {
		if (!zu_sehen || !vorn) return;
		uhr = Date.now();
		const t = setInterval(() => (uhr = Date.now()), 1000);
		return () => clearInterval(t);
	});
	$effect(() => {
		stand = quelle ? alter_text(am, uhr) : kam_nicht ? 'kein Bild' : 'wird geladen …';
	});
</script>

<span class="bild" class:ganz bind:this={el}>
	{#if quelle}
		<img src={quelle} alt="" class:blass={uhr - am > BLASS_MS} />
	{:else}
		<span class="nichts" class:laedt={!kam_nicht}><Symbol name="kamera" groesse="1.5em" /></span>
	{/if}
</span>

<style>
	.bild {
		position: relative;
		display: block;
		width: 100%;
		height: 100%;
		overflow: hidden;
		background: #1c1c1e;
	}

	img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
		transition: opacity 0.3s ease;
	}

	.ganz img {
		object-fit: contain;
	}

	.ganz {
		background: #000;
	}

	.blass {
		opacity: 0.45;
	}

	.nichts {
		display: grid;
		place-items: center;
		width: 100%;
		height: 100%;
		color: #98989f;
	}

	.laedt {
		animation: laedt 1.6s ease-in-out infinite;
	}

	@keyframes laedt {
		50% {
			opacity: 0.35;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.laedt {
			animation: none;
		}
	}
</style>
