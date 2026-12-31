/** Verbindung zu Home Assistant: Adresse, Fassung und was eine Antwort heißt, rein und getestet. */

export type Stand =
	| { stand: 'aus' }
	| { stand: 'verbunden'; version: string | null; name: string | null }
	/** `abgelehnt`: Home Assistant antwortet, will diesen Token aber nicht. Das wird auch später nichts mehr. */
	| { stand: 'fehler'; fehler: string; abgelehnt?: true };

const ZU_HAUSE = /^([^.:]+|.+\.(local|lan|home|box|internal|intern|localdomain|home\.arpa)|(10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.[\d.]+|\[(::1|f[cde].*)\])$/i;
/** Gibt es diesen Namen oder diese Adresse nur zu Hause? Auch die von Docker und Tailscale. */
export const zu_hause = (host: string): boolean => ZU_HAUSE.test(host);

/**
 * Welche Adressen gemeint sein können, die wahrscheinlichste zuerst. Mit „http://“ oder „https://“ davor ist es eine. Ohne ist es
 * draußen immer https, damit kein Token unverschlüsselt durchs Internet geht. Zu Hause läuft Home Assistant meist ohne, unter Port 8123.
 * Neue Installationen von Home Assistant OS haben 80, und 8123 tippt mancher trotzdem.
 */
export function adressen(roh: string): string[] {
	const t = roh.trim();
	if (!t || /\s/.test(t)) return [];
	const mit = /^[a-z][a-z0-9+.-]*:\/\//i.test(t);
	try {
		const u = new URL(mit ? t : `https://${t}`);
		if ((u.protocol !== 'https:' && u.protocol !== 'http:') || !u.hostname || u.username || u.password) return [];
		if (mit || !zu_hause(u.hostname)) return [u.origin];
		if (u.port && u.port !== '8123') return [new URL(`http://${u.host}`).origin, u.origin];
		return [`http://${u.hostname}:8123`, `https://${u.hostname}:8123`, `https://${u.hostname}`, `http://${u.hostname}`];
	} catch {
		return [];
	}
}

/** „ha.example.net/lovelace“ → „https://ha.example.net“; null, wenn es keine Adresse ist. */
export const adresse_glatt = (roh: string): string | null => adressen(roh)[0] ?? null;

/** Führt diese Adresse nur auf dem Rechner selbst ans Ziel? So steht sie in der Vorlage. */
export const nur_hier = (adresse: string): boolean => /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:|\/|$)/i.test(adresse);

/**
 * Ein älteres Home Assistant nennt im Register zu einer Entity ihre Nummer nicht. Daran erkennt Hus sie wieder, wenn sie dort umbenannt wird
 * (server/umbenannt.ts), und ohne sie ginge danach ein Tor auf, ohne nach Face ID zu fragen. Einzelne Entities abonnieren kann es ab 2022.4.
 */
export const MINDESTENS = '2022.9';
/** „2022.8.7“ ist älter als „2022.9“. Was keine Fassung ist, hält Hus nicht auf. */
export function zu_alt(version: string | null | undefined): boolean {
	const zahlen = (v: string) => /^(\d+)\.(\d+)/.exec(v)?.slice(1).map(Number);
	const [da, soll] = [zahlen(version ?? ''), zahlen(MINDESTENS)!];
	return !!da && (da[0] - soll[0] || da[1] - soll[1]) < 0;
}
export const ZU_ALT = (version: string) => `Home Assistant ${version} ist zu alt. Hus braucht mindestens ${MINDESTENS}.`;

/** Warum Hus mit dem, was Home Assistant schickt, nichts anfangen kann, in einem Satz für „Technik“. `null`: Die Leitung riss nur ab, oder es lag nicht an Home Assistant. */
export function hindernis({ message, code, frage }: { message: string; code?: string; frage?: string }, version: string | null): string | null {
	if (code === 'abgerissen' || code === 'getrennt') return null;
	if (zu_alt(version)) return ZU_ALT(version!);
	const ha = `Home Assistant${version ? ` ${version}` : ''}`;
	if (code === 'zeit') return `${ha} braucht zu lange, auf „${frage}“ kam nichts.`;
	if (code === 'unknown_command') return `${ha} kennt „${frage}“ nicht. Vielleicht gibt es für Hus schon eine neuere Fassung.`;
	return frage ? `${ha} antwortet auf „${frage}“ mit einem Fehler: ${message}` : `Mit dem, was ${ha} schickt, kann Hus nichts anfangen: ${message}`;
}

const fehler = (text: string): Stand => ({ stand: 'fehler', fehler: text });

/** Was eine Antwort von `/api/config` in Home Assistant heißt. Mit 400 weist es alles ab, was über einen Proxy kommt, dem es nicht traut. */
export function ha_deuten(status: number, daten: unknown, url: string): Stand {
	if (status === 400) return fehler(`Unter ${url} kommt nur ein Fehler (400). Steht ein Proxy vor Home Assistant, gehört er dort unter Einstellungen › System › Netzwerk zu den vertrauenswürdigen Proxys (trusted_proxies).`);
	if (status === 401) return { stand: 'fehler', fehler: 'Home Assistant kennt diesen Token nicht.', abgelehnt: true };
	if (status === 403) return fehler('Home Assistant weist Hus ab (403), oft nach zu vielen falschen Versuchen.');
	if (status >= 300 && status < 400) return fehler(`${url} leitet nur weiter. Bitte die Adresse von Home Assistant selbst angeben.`);
	if (status >= 500) return fehler(`Home Assistant meldet einen Fehler (${status}).`);
	const d = daten && typeof daten === 'object' ? (daten as Record<string, unknown>) : null;
	if (status !== 200 || !d || typeof d.version !== 'string' || !Array.isArray(d.components)) return fehler(`Unter ${url} antwortet kein Home Assistant.`);
	if (zu_alt(d.version)) return fehler(ZU_ALT(d.version));
	return { stand: 'verbunden', version: d.version, name: typeof d.location_name === 'string' ? d.location_name : null };
}
