/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />

/**
 * Service Worker von Hus: Mitteilungen (aus Vink), kein Zwischenspeicher. Ein
 * alter Stand ohne Netz sähe aus wie „Alles zu“, obwohl Hus gerade nichts weiß.
 * Scheitert das Öffnen einer Seite am Netz, kommt statt Safaris Fehlerseite eine
 * eigene, die genau das sagt und es von selbst wieder versucht. In den ersten
 * Sekunden öfter: Nach einem Tipp auf eine Mitteilung wacht das Netz oft erst
 * nach der App auf.
 *
 * Der Weg `/service-worker.js` ist in hooks.server.ts offen.
 */
const sw = self as unknown as ServiceWorkerGlobalScope;

/** Was lib/server/zuletzt.ts › fertig verschickt. An `nr` erkennt die Seite sie in der Mitteilungszentrale wieder (lib/angetippt.ts). */
type Nutzlast = { titel: string; text?: string; spaet?: { ab: number; text: string }; pfad?: string; marke?: string; nr?: string; /** Marken, die sich erledigt haben. */ weg?: string[]; /** Nichts zeigen, nur die mit dieser Marke wegnehmen. */ nur_weg?: true };

sw.addEventListener('install', () => {
	void sw.skipWaiting();
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(sw.clients.claim());
});

const OHNE_NETZ = `<!doctype html>
<html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f2f2f7">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#000000">
<title>Keine Verbindung – Hus</title>
<style>
:root{color-scheme:light dark;--grund:#f2f2f7;--text:#000;--zweit:#6c6c70;--akzent-voll:#3d5573;--text-auf-voll:#fff}
@media (prefers-color-scheme:dark){:root{--grund:#000;--text:#fff;--zweit:#98989f;--akzent-voll:#4b6485}}
@media (prefers-contrast:more){:root{--akzent-voll:#22364f}}
@media (prefers-contrast:more) and (prefers-color-scheme:dark){:root{--akzent-voll:#d6e1ee;--text-auf-voll:#1c1c1e}}
html,body{margin:0;height:100%;background:var(--grund);color:var(--text);font:-apple-system-body;font-family:-apple-system,BlinkMacSystemFont,system-ui,sans-serif}
main{min-height:100%;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:12px;padding:max(24px,env(safe-area-inset-top)) 32px max(24px,env(safe-area-inset-bottom))}
svg{width:56px;height:56px;color:var(--zweit)}
h1{font-size:1.4em;margin:8px 0 0}
p{margin:0;color:var(--zweit);max-width:22rem;line-height:1.4}
button{margin-top:12px;min-height:44px;padding:0 24px;border:0;border-radius:999px;background:var(--akzent-voll);color:var(--text-auf-voll);font:inherit;font-weight:600}
button:active{opacity:.6}
</style></head>
<body><main>
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0"/><circle cx="12" cy="19" r="1" fill="currentColor"/><path d="M3 3l18 18"/></svg>
<h1>Keine Verbindung</h1>
<p>Hus erreicht den Server gerade nicht, deshalb steht hier kein alter Stand.</p>
<button onclick="location.reload()">Erneut versuchen</button>
</main>
<script>
navigator.serviceWorker.addEventListener('message',e=>{if(e.data&&e.data.art==='oeffnen')location.href=e.data.pfad});
let prueft=false,wechselt=false;
addEventListener('beforeunload',()=>{wechselt=true});
addEventListener('pageshow',()=>{wechselt=false});
async function nachsehen(){
 if(wechselt||prueft||!navigator.onLine)return;
 prueft=true;
 const probe=new AbortController();
 const frist=setTimeout(()=>probe.abort(),5000);
 try{
  const a=await fetch('/gesundheit',{cache:'no-store',signal:probe.signal,redirect:'error'});
  if(a.ok&&(await a.text()).trim()==='ok'&&!wechselt){
   wechselt=true;
   location.reload();
  }
 }catch{}finally{clearTimeout(frist);prueft=false}
}
addEventListener('online',nachsehen);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')nachsehen()});
for(const s of [1,3,6])setTimeout(nachsehen,s*1000);
setInterval(nachsehen,15000);
</script>
</body></html>`;

const ohne_netz = () => new Response(OHNE_NETZ, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

/** Startet Hus neu, antwortet ein Proxy davor selbst, oft mit einem leeren Blatt. Eigene Seiten, auch die für Fehler, tragen dieses Zeichen. Die Schutzköpfe setzt mancher Proxy selbst. */
const vom_proxy = (a: Response) => a.status >= 502 && a.status <= 504 && !a.headers.has('x-sveltekit-page');

/** Eine stumme Leitung liefert keinen Fehler. Eine langsame Seite darf weiterladen, solange der Server antwortet. */
async function seite_holen(anfrage: Request): Promise<Response> {
	let uhr: ReturnType<typeof setTimeout> | undefined;
	const probe = new AbortController();
	const seite = new AbortController();
	const abbrechen = () => seite.abort();
	async function nachsehen() {
		const frist = setTimeout(() => probe.abort(), 5000);
		try {
			const antwort = await fetch('/gesundheit', { cache: 'no-store', redirect: 'error', signal: probe.signal });
			if (antwort.ok && (await antwort.text()).trim() === 'ok' && !probe.signal.aborted) {
				uhr = setTimeout(nachsehen, 8000);
				return;
			}
		} catch {
			// Die Probe blieb aus oder die Seite ist inzwischen da.
		} finally {
			clearTimeout(frist);
		}
		if (!fertig) abbrechen();
	}
	let fertig = false;
	anfrage.signal.addEventListener('abort', abbrechen, { once: true });
	if (anfrage.signal.aborted) abbrechen();
	uhr = setTimeout(nachsehen, 8000);
	try {
		const antwort = await fetch(anfrage, { signal: seite.signal });
		return vom_proxy(antwort) ? ohne_netz() : antwort;
	} catch {
		return ohne_netz();
	} finally {
		fertig = true;
		clearTimeout(uhr);
		probe.abort();
		anfrage.signal.removeEventListener('abort', abbrechen);
	}
}

sw.addEventListener('fetch', (event) => {
	const anfrage = event.request;
	if (anfrage.mode !== 'navigate' || anfrage.method !== 'GET') return;
	if (new URL(anfrage.url).origin !== sw.location.origin) return;
	event.respondWith(seite_holen(anfrage));
});

/**
 * Nimmt weg, was dieselbe Marke trägt. iOS ersetzt das nicht von selbst, und in
 * den ersten 30 Sekunden lässt es sich auch nicht wegnehmen. Vor dem Zeigen:
 * Danach träfe es in anderen Browsern die neue. Und nie länger als eine halbe
 * Sekunde, die Mitteilung geht vor.
 */
function vorige_weg(marke: string): Promise<unknown> {
	const weg = async () => {
		for (const n of await sw.registration.getNotifications({ tag: marke })) if (n.tag === marke) n.close();
	};
	return Promise.race([weg().catch(() => undefined), new Promise((fertig) => setTimeout(fertig, 500))]);
}

/** Nimmt weg, was sich erledigt hat. Safari lässt das erst eine halbe Minute nach dem Zeigen zu. */
async function erledigtes_weg(marken: string[]): Promise<void> {
	for (const n of await sw.registration.getNotifications()) if (marken.includes(n.tag)) n.close();
}

sw.addEventListener('push', (event) => {
	// Ohne lesbare Nutzlast lieber eine schlichte als gar keine: Ein stiller Push kostet die Erlaubnis (`userVisibleOnly`).
	let daten: Nutzlast = { titel: 'Hus' };
	try {
		const da = event.data?.json() as Partial<Nutzlast> | undefined;
		// Das bekommt nur ein Browser, der es darf (lib/server/push.ts › zuruecknehmen).
		if (da?.nur_weg && da.marke) return event.waitUntil(erledigtes_weg([da.marke]));
		if (da) daten = { ...daten, ...da };
	} catch {
		daten = { titel: 'Hus', text: event.data?.text() };
	}

	const pfad = daten.pfad ?? '/jetzt';
	const marke = daten.marke ?? 'hus';
	const text = daten.spaet && Date.now() / 1000 > daten.spaet.ab ? daten.spaet.text : daten.text;
	// `renotify` und `navigate` kennen die Typen nicht überall.
	const angaben = { body: text, icon: '/symbol-192.png', badge: '/symbol-192.png', data: { pfad, nr: daten.nr }, tag: marke, renotify: true } as NotificationOptions;
	// Mit `navigate` öffnet iOS die Seite selbst. Ohne fragt es den Service Worker, und läuft Hus schon, geht der Tipp dabei verloren (WebKit 268797).
	const mit_ziel = { ...angaben, navigate: new URL(pfad, sw.location.origin).href } as NotificationOptions;

	if (daten.weg) event.waitUntil(erledigtes_weg(daten.weg).catch(() => undefined));
	event.waitUntil(
		vorige_weg(marke)
			.then(() => sw.registration.showNotification(daten.titel, mit_ziel))
			// Lieber eine Mitteilung ohne Ziel als gar keine.
			.catch(() => sw.registration.showNotification(daten.titel, angaben))
	);
});

sw.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const pfad = (event.notification.data?.pfad as string | undefined) ?? '/jetzt';
	event.waitUntil(
		(async () => {
			// Läuft Hus schon, kommt dieses Fenster nach vorn und wechselt selbst zur Seite (routes/+layout.svelte), ohne alles neu zu laden.
			for (const f of await sw.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
				if (new URL(f.url).origin !== sw.location.origin) continue;
				// Lässt es sich nicht nach vorn holen, soll es trotzdem dort stehen, wenn man es öffnet.
				await f.focus().catch(() => undefined);
				f.postMessage({ art: 'oeffnen', pfad });
				return;
			}
			await sw.clients.openWindow(pfad);
		})()
	);
});
