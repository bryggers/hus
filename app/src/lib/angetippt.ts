/**
 * Verschluckt iOS den Tipp auf eine Mitteilung, bietet Hus sie selbst an (aus Vink).
 *
 * Meist braucht das niemand: Die Mitteilung nennt ihr Ziel, und iOS öffnet es
 * (`navigate` im Service Worker). Lag Hus aber stundenlang im Hintergrund, holt iOS
 * es manchmal nur nach vorn, und es steht da, wo man zuletzt war (WebKit 268797).
 * Eine angetippte Mitteilung liegt dann trotzdem nicht mehr in der
 * Mitteilungszentrale. Hus fragt deshalb den Server, was seitdem kam und noch gilt,
 * und sieht nach, was davon fehlt.
 *
 * Den Service Worker zu fragen, hilft nicht: Über ihr Symbol geöffnet, teilt eine App
 * auf iOS mit ihm keinen Speicher (nachgemessen mit iOS 27.3).
 *
 * Angetippt und weggewischt sieht gleich aus. Darum springt Hus nicht von selbst,
 * es fragt unten nach.
 *
 * Bei derselben Gelegenheit verschwindet, was sich erledigt hat, etwa „Es hat geklingelt“, wenn jemand
 * aufgemacht hat: Von sich aus kann der Server auf dem iPhone nichts zurücknehmen.
 */
import { hinweis_zeigen } from './hinweis.svelte';
import { pfad } from './pfad';

/** Eine verschickte Mitteilung, wie `/push/zuletzt` sie nennt, das Neueste zuerst. */
export type Gemeldet = { nr: string; pfad: string; titel: string };

/** Öffnet iOS die Seite selbst, ist diese hier bis dahin weg. */
const GEDULD_MS = 900;

/** Aus einem Effekt. Anbieten muss Hus nur etwas in der App vom Home-Bildschirm von iPhone und iPad, woanders kommt der Tipp an. */
export function nach_tipp_sehen(oeffnen: (pfad: string) => unknown): () => void {
	const vom_home_bildschirm = (navigator as { standalone?: boolean }).standalone === true && navigator.maxTouchPoints > 1;
	if (!('serviceWorker' in navigator)) return () => {};
	let gegangen = 0;
	let uhr: ReturnType<typeof setTimeout> | undefined;

	async function nachsehen(seit_ms: number) {
		const dienst = await navigator.serviceWorker.getRegistration();
		const endpunkt = (await dienst?.pushManager.getSubscription())?.endpoint;
		if (!dienst || !endpunkt) return;
		const r = await fetch(pfad('/push/zuletzt'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpunkt, seit_ms }) });
		if (!r.ok) return;
		const { neu: alle, weg } = (await r.json()) as { neu: Gemeldet[]; weg: string[] };
		if (!alle.length && !weg.length) return;
		const liegen = await dienst.getNotifications();
		for (const n of liegen) if (weg.includes(n.tag)) n.close();
		if (!vom_home_bildschirm) return;
		const da = new Set(liegen.map((n) => (n.data as { nr?: string } | null)?.nr));
		const m = alle.find((x) => !da.has(x.nr));
		if (!m || document.visibilityState !== 'visible' || m.pfad === location.pathname + location.search) return;
		hinweis_zeigen({ text: `Zuletzt gemeldet: ${m.titel}`, ansehen: () => void oeffnen(m.pfad) });
	}

	const sicht = () => {
		clearTimeout(uhr);
		if (document.visibilityState === 'hidden') gegangen = Date.now();
		else if (gegangen) {
			const seit = Date.now() - gegangen;
			gegangen = 0;
			// Ohne Netz bleibt es dabei: Das Angebot fehlt, sonst nichts.
			uhr = setTimeout(() => void nachsehen(seit + GEDULD_MS).catch(() => undefined), GEDULD_MS);
		}
	};
	document.addEventListener('visibilitychange', sicht);
	// Gleich beim Öffnen ist nichts anzubieten, nur aufzuräumen.
	void nachsehen(0).catch(() => undefined);
	return () => {
		clearTimeout(uhr);
		document.removeEventListener('visibilitychange', sicht);
	};
}
