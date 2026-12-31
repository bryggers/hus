/** „iPhone“, „iPad“, „Mac“: so heißen Passkeys in der Liste und Geräte im Log. Das iPad gibt sich als Mac aus, verraten tut es sich am Touch. */
export function geraetename(): string {
	const ua = navigator.userAgent;
	if (/iPhone/.test(ua)) return 'iPhone';
	if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
	if (/Macintosh/.test(ua)) return 'Mac';
	return /Android/.test(ua) ? 'Android' : 'Dieses Gerät';
}

/**
 * Wie das Gerät nennt, womit es Schloss und Tor öffnet, gemeint ist immer ein Passkey. Nur aus dem User-Agent: Den kennt auch der
 * Server, und beide schreiben dasselbe. Welcher Sensor wirklich darin steckt, sagt er nicht, und ein iPad nennt sich meist Mac.
 */
export function passkey_wort(ua: string | null): string {
	ua ??= '';
	if (/iPhone|iPad/.test(ua)) return 'Face ID';
	if (/Macintosh/.test(ua)) return 'Touch ID';
	if (/Android/.test(ua)) return 'Fingerabdruck';
	return /Windows/.test(ua) ? 'Windows Hello' : 'Passkey';
}

/** Lässt sich unter dieser Adresse überhaupt ein Passkey anlegen? Das wollen die Browser so: nur über https und nur unter einem Namen, nie unter einer IP-Adresse. `localhost` geht auf dem Rechner selbst. */
export function passkey_geht(herkunft: string | undefined): boolean {
	try {
		const { protocol, hostname } = new URL(herkunft ?? '');
		return /(^|\.)localhost$/.test(hostname) || (protocol === 'https:' && !/^[\d.]+$|:/.test(hostname));
	} catch {
		return false;
	}
}
