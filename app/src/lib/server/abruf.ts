/**
 * Abrufe nach außen mit Zeitlimit und einem kurzen Zwischenspeicher: Zwei
 * offene Seiten fragen dieselbe Kurve sonst doppelt.
 */
const ZEITLIMIT_MS = 8000;
const SPEICHER_MS = 30_000;
type Eintrag = { bis: number; laeuft: boolean; wert: Promise<unknown> };
const speicher = new Map<string, Eintrag>();

/** Was keine Kodierung ist, gilt, wie es dasteht: ein % in einem Passwort, das niemand kodiert hat. */
const entziffert = (s: string) =>
	s.replace(/(%[\da-f]{2})+/gi, (stelle) => {
		try {
			return decodeURIComponent(stelle);
		} catch {
			return stelle;
		}
	});

/** `http://name:passwort@server/…` nimmt `fetch` nicht an, etwa bei VM_URL und METRIK_URL. Dann gehen Name und Passwort in die Kopfzeile. */
export function mit_zugang(adresse: string): { url: string; kopf: Record<string, string> } {
	const u = new URL(adresse);
	if (!u.username && !u.password) return { url: adresse, kopf: {} };
	const wer = `${entziffert(u.username)}:${entziffert(u.password)}`;
	u.username = u.password = '';
	return { url: u.href, kopf: { authorization: `Basic ${Buffer.from(wer).toString('base64')}` } };
}

export async function json_holen<T>(adresse: string, init: RequestInit = {}): Promise<T> {
	const { url, kopf } = mit_zugang(adresse);
	const antwort = await fetch(url, { ...init, headers: { ...kopf, ...(init.headers as Record<string, string>) }, signal: AbortSignal.timeout(ZEITLIMIT_MS) });
	if (!antwort.ok) {
		const text = await antwort.text().catch(() => '');
		throw new Error(`${antwort.status} von ${new URL(url).host}: ${text.slice(0, 200)}`);
	}
	return (await antwort.json()) as T;
}

/**
 * Gleiche Anfrage innerhalb von `ms`, gezählt ab dem Fragen: dieselbe Antwort. Dauert sie länger,
 * teilen sich alle die laufende, statt daneben noch einmal zu fragen. Fehler werden nicht gemerkt.
 */
export function gemerkt<T>(schluessel: string, holen: () => Promise<T>, ms = SPEICHER_MS): Promise<T> {
	const jetzt = Date.now();
	const da = speicher.get(schluessel);
	if (da && (da.laeuft || da.bis > jetzt)) return da.wert as Promise<T>;
	const wert = holen();
	const neu: Eintrag = { bis: jetzt + ms, laeuft: true, wert };
	speicher.set(schluessel, neu);
	wert.then(
		() => (neu.laeuft = false),
		// Nur den eigenen: Vielleicht steht dort schon der Nächste.
		() => speicher.get(schluessel) === neu && speicher.delete(schluessel)
	);
	if (speicher.size > 500) for (const [k, v] of speicher) if (!v.laeuft && v.bis <= jetzt) speicher.delete(k);
	return wert;
}
