/**
 * Zeiten so, wie man sie liest: „14:32“, „Gestern, 21:35“, „Mo., 15. Dez.“.
 * Immer in der Zeitzone des Hauses, auch wenn der Mac gerade woanders steht. Welche das ist, sagt der Server
 * (server/zeitzone.ts), und der Browser erfährt es mit dem Haus.
 */
import { datum_fest } from './umbruch';

/** Solange niemand eine andere nennt. */
export const STANDARDZONE = 'Europe/Berlin';

const einrichten = (name: string) => {
	const de = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('de-DE', { ...o, timeZone: name });
	return {
		name,
		uhr: de({ hour: '2-digit', minute: '2-digit' }),
		uhr_genau: de({ hour: '2-digit', minute: '2-digit', second: '2-digit' }),
		tag_kurz: de({ weekday: 'short', day: 'numeric', month: 'short' }),
		schluessel: new Intl.DateTimeFormat('en-CA', { timeZone: name, year: 'numeric', month: '2-digit', day: '2-digit' }),
		stunde: new Intl.DateTimeFormat('en-GB', { timeZone: name, hour: 'numeric', hourCycle: 'h23' }),
		versatz: new Intl.DateTimeFormat('en-US', { timeZone: name, timeZoneName: 'longOffset' })
	};
};
let zone = einrichten(STANDARDZONE);
export const zeitzone = (): string => zone.name;

/** `true`: Ab jetzt gilt eine andere. Kennt dieser Browser oder dieses Node sie nicht, bleibt es bei der bisherigen. */
export function zone_setzen(name: string | null | undefined): boolean {
	if (!name || name === zone.name) return false;
	try {
		zone = einrichten(name);
		return true;
	} catch {
		return false;
	}
}

/** „3. Dezember 2026“ und andere Formen, die es nur an einer Stelle gibt. */
export const datum = (d: Date | string, o: Intl.DateTimeFormatOptions): string => datum_fest(new Intl.DateTimeFormat('de-DE', { ...o, timeZone: zone.name }).format(als_datum(d)));

export const als_datum = (d: Date | string) => (typeof d === 'string' ? new Date(d) : d);

export function uhrzeit(d: Date | string): string {
	return zone.uhr.format(als_datum(d));
}

/** „14:32:08“ */
export const uhrzeit_genau = (d: Date | string): string => zone.uhr_genau.format(als_datum(d));

/** JJJJ-MM-TT vor Ort, zum Gruppieren nach Tagen. */
export function tag_schluessel(d: Date | string): string {
	return zone.schluessel.format(als_datum(d));
}

/** Der Tag `n` Tage danach, JJJJ-MM-TT. Nicht an der Uhr gezählt: Bei der Zeitumstellung hat ein Tag 23 oder 25 Stunden. */
export const tag_plus = (tag: string, n: number): string => new Date(Date.parse(`${tag}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Wie weit die Uhr vor Ort zu diesem Zeitpunkt vor UTC geht. Beides in Sekunden. */
export function abstand_utc(t: number): number {
	const m = /GMT([+-])(\d\d):(\d\d)/.exec(zone.versatz.format(new Date(t * 1000)));
	return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 3600 + Number(m[3]) * 60) : 0;
}

/** Wann dieser Tag vor Ort anfängt, in Sekunden. */
export function tag_beginn(tag: string): number {
	const utc = Date.parse(`${tag}T00:00:00Z`) / 1000;
	// Wird die Uhr an dem Tag umgestellt, kommen zwei Zeitpunkte infrage. Manche Länder tun es um Mitternacht, dann beginnt er um eins.
	const l = [-86_400, 86_400].map((um) => utc - abstand_utc(utc + um));
	return l.find((t) => tag_schluessel(new Date(t * 1000)) === tag && tag_schluessel(new Date((t - 1) * 1000)) !== tag) ?? l[0];
}
const tag_lang = new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
/** „Mittwoch, 23. Dezember“ */
export const tag_ausgeschrieben = (tag: string): string => datum_fest(tag_lang.format(new Date(`${tag}T12:00:00Z`)));

/** „Heute“, „Gestern“ oder „Mo., 15. Dez.“ */
export function tag_name(d: Date | string, jetzt = new Date()): string {
	const k = tag_schluessel(d);
	if (k === tag_schluessel(jetzt)) return 'Heute';
	if (k === tag_plus(tag_schluessel(jetzt), -1)) return 'Gestern';
	return datum_fest(zone.tag_kurz.format(als_datum(d)));
}

/** Zeitpunkt kurz: „14:32“ heute, sonst „Gestern, 14:32“ oder „Mo., 15. Dez., 14:32“. */
export function zeitpunkt(d: Date | string, jetzt = new Date()): string {
	const t = tag_name(d, jetzt);
	return t === 'Heute' ? uhrzeit(d) : `${t}, ${uhrzeit(d)}`;
}

/** „um 15:05“, „gestern um 15:05“, „am So., 15. Nov. um 11:50“ */
export function um_uhrzeit(d: Date, jetzt: Date): string {
	const [tag, zeit] = [zeitpunkt(d, jetzt), uhrzeit(d)];
	if (tag === zeit) return `um ${zeit}`;
	const vorn = tag.slice(0, -zeit.length - 2);
	return `${vorn === 'Gestern' ? 'gestern' : `am ${vorn}`} um ${zeit}`;
}

/** „seit 14:32“, „seit gestern, 21:35“, aus Sekunden. Bei 0 weiß es niemand, dann kommt nichts. */
export const seit_wann = (s: number | undefined, jetzt: Date): string => (s ? `seit ${zeitpunkt(new Date(s * 1000), jetzt).replace(/^Gestern/, 'gestern')}` : '');

/** Die volle Stunde vor Ort, 0–23. */
export function stunde_jetzt(jetzt = new Date()): number {
	return Number(zone.stunde.formatToParts(jetzt).find((t) => t.type === 'hour')?.value ?? 12);
}

/** Liegt diese volle Stunde darin? Über Mitternacht (22 bis 7) wie am Tag (13 bis 15). */
export const zwischen = (von: number, bis: number, stunde: number): boolean => (von < bis ? stunde >= von && stunde < bis : stunde >= von || stunde < bis);

/** Von wann bis wann jemand nichts hören will, in vollen Stunden. `null`: Es gibt keine. */
export type Ruhe = { von: number; bis: number } | null;
export const in_ruhe = (ruhe: Ruhe, jetzt = new Date()): boolean => !!ruhe && zwischen(ruhe.von, ruhe.bis, stunde_jetzt(jetzt));
