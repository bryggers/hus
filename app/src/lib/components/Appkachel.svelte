<script lang="ts">
	/**
	 * Eine App, so breit und hoch wie auf dem Startbildschirm des Apple TV: ihr Name, oder ihr Bild, wenn Hus eins hat. Sie ist nur das Aussehen,
	 * der Knopf darum gehört dem, der sie benutzt, und mit ihm der Name für VoiceOver und die Rundung.
	 */
	import { appbild_adresse, type App } from '#lib/apps';
	import { pfad } from '#lib/pfad';

	let { app }: { app: App } = $props();
	const adresse = $derived(appbild_adresse(app));
	/** Kam das Bild nicht, steht der Name da. Ein neues bekommt einen neuen Versuch. */
	let kaputt = $state.raw<string | null>(null);
	const bild = $derived(adresse !== null && adresse !== kaputt ? pfad(adresse) : null);
</script>

<span class="kachel" class:ohne={!bild} aria-hidden="true">
	<!-- Unter dem Bild. Lässt es auf sich warten, sieht man so lange den Namen statt einer leeren Kachel. -->
	<span class="wort" class:darunter={bild}>{app.name}</span>
	{#if bild}
		{#if app.bild?.art === 'quadrat'}<span class="rand" style:background-image="url('{bild}')"></span>{/if}
		<img src={bild} class:mitte={app.bild?.art === 'quadrat'} alt="" draggable="false" onerror={() => (kaputt = adresse)} />
	{/if}
</span>

<style>
	.kachel {
		position: relative;
		display: grid;
		place-items: center;
		width: 100%;
		aspect-ratio: 5 / 3;
		container-type: inline-size;
		overflow: hidden;
		border-radius: inherit;
		background: var(--flaeche);
	}

	/* Getönt, damit sich die Apps von den weißen Tasten darüber abheben. */
	.ohne {
		background: var(--akzent-leise);
		color: var(--akzent);
	}

	/* Eine hauchfeine Kante: Dunkle Bilder gingen sonst im schwarzen Grund unter, weiße im hellen. */
	.kachel::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		box-shadow: inset 0 0 0 0.5px rgb(0 0 0 / 0.12);
		pointer-events: none;
	}

	@media (prefers-color-scheme: dark) {
		.kachel::after {
			box-shadow: inset 0 0 0 0.75px rgb(255 255 255 / 0.17);
		}
	}

	img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	/* Ein quadratisches Bild steht in der Mitte, und was es am Rand hat, läuft nach links und rechts weiter: ein dünner Streifen
	   daraus, über die ganze Breite gezogen. Beide ragen oben und unten hinaus, sonst sähe man seine runden Ecken. */
	.rand {
		position: absolute;
		inset: -17% 0;
		background-size: 6000% 100%;
		background-position: 7% 50%;
	}

	.mitte {
		inset: -8% auto auto 50%;
		width: auto;
		height: 116%;
		aspect-ratio: 1;
		transform: translateX(-50%);
		-webkit-mask-image: linear-gradient(to right, transparent 6.5%, #000 10%, #000 90%, transparent 93.5%);
		mask-image: linear-gradient(to right, transparent 6.5%, #000 10%, #000 90%, transparent 93.5%);
	}

	/* So groß, wie die Kachel es zulässt: Auf Schirmen ab 375 px passt „Einstellungen“ auch auf eine kleine gerade noch in eine
	   Zeile, mit mehr Rand nicht mehr. Mit der Textgröße wächst sie deshalb nicht. Vorgelesen wird der Name am Knopf. */
	.wort {
		width: 100%;
		padding: 0 4%;
		overflow: hidden;
		font-size: max(11px, 4px + 8.4cqi);
		font-weight: 600;
		line-height: 1.15;
		letter-spacing: -0.015em;
		text-align: center;
		text-wrap: balance;
		hyphens: auto;
		overflow-wrap: anywhere;
	}

	/* Meist ist das Bild sofort da. Dann soll der Name nicht erst aufblitzen. */
	.darunter {
		animation: erscheinen 0.2s 0.4s both;
	}

	@keyframes erscheinen {
		from {
			opacity: 0;
		}
	}
</style>
