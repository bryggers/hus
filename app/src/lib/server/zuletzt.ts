/**
 * Was die Geräte zuletzt bekommen haben, je Endpunkt das Neueste zuerst (aus
 * Vink). Die Seite fragt danach, wenn iOS einen Tipp verschluckt hat
 * (lib/angetippt.ts). Nur im Speicher: Nach einem Neustart fehlt höchstens ein
 * Angebot.
 */
import { randomUUID } from 'node:crypto';
import type { Gemeldet } from '#lib/angetippt';

type Merk = Gemeldet & { marke: string; um: number };
const zuletzt = new Map<string, Merk[]>();
const HOECHSTENS = 10;
const HOECHSTENS_MS = 12 * 3600_000;
/**
 * Was sich erledigt hat, je Marke, wann. Zurücknehmen lässt sich eine Mitteilung meist nicht (push.ts › zuruecknehmen). Dann verschwindet sie mit
 * der nächsten (service-worker.ts) oder wenn jemand Hus öffnet (lib/angetippt.ts).
 */
const vorbei = new Map<string, number>();
const VORBEI_MS = 48 * 3600_000;
export function erledigte(ausser?: string): string[] {
	for (const [marke, um] of vorbei) if (Date.now() - um > VORBEI_MS) vorbei.delete(marke);
	return [...vorbei.keys()].filter((m) => m !== ausser).slice(-12);
}

/** Ohne ein Zeichen zu zerteilen. */
const kuerzen = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n).replace(/[\ud800-\udbff]$/, '').trimEnd()}…`);

/** Eine Mitteilung mit Nummer, fertig zum Verschicken. An der Nummer erkennt die Seite sie in der Mitteilungszentrale wieder. */
export type Fertig = Gemeldet & { marke: string; inhalt: string };
export function fertig({ titel, text, spaet, pfad = '/jetzt', marke }: { titel: string; text?: string; spaet?: { ab: number; text: string }; pfad?: string; marke?: string }): Fertig {
	const nr = randomUUID();
	// Über 4096 Bytes lehnt jeder Push-Dienst ganz ab. Und ohne Marke ersetzt sie nichts.
	const m = { nr, pfad, titel: kuerzen(titel, 120), marke: marke ?? nr };
	const weg = erledigte(m.marke);
	return { ...m, inhalt: JSON.stringify({ ...m, text: text && kuerzen(text, 600), spaet: spaet && { ...spaet, text: kuerzen(spaet.text, 600) }, weg: weg.length ? weg : undefined }) };
}

/** Der Push-Dienst hat sie angenommen. Was sie auf dem Gerät ersetzt, fehlt dort nicht, weil jemand getippt hat. */
export function gemeldet(endpunkt: string, { nr, pfad, titel, marke }: Fertig): void {
	vorbei.delete(marke);
	const vorige = (zuletzt.get(endpunkt) ?? []).filter((x) => x.marke !== marke);
	zuletzt.set(endpunkt, [{ nr, pfad, titel, marke, um: Date.now() }, ...vorige].slice(0, HOECHSTENS));
}

/** Die Sache hat sich erledigt, die Maschine läuft schon wieder: Dann bietet sie auch niemand mehr an. */
export function erledigt(marke: string): void {
	// Ans Ende: Was sich gerade erst erledigt hat, liegt am ehesten noch da.
	vorbei.delete(marke);
	vorbei.set(marke, Date.now());
	for (const [endpunkt, l] of zuletzt) zuletzt.set(endpunkt, l.filter((x) => x.marke !== marke));
}

/** Was in den letzten `seit_ms` an dieses Gerät ging und noch gilt, höchstens zwölf Stunden zurück. */
export function zuletzt_gemeldet(endpunkt: string, seit_ms: number): Gemeldet[] {
	const ab = Date.now() - Math.min(seit_ms, HOECHSTENS_MS);
	return (zuletzt.get(endpunkt) ?? []).filter((x) => x.um >= ab).map(({ nr, pfad, titel }) => ({ nr, pfad, titel }));
}

/** Auf welchen Geräten sie noch stehen kann. */
export const wo_sie_steht = (marke: string): string[] => [...zuletzt].filter(([, l]) => l.some((x) => x.marke === marke)).map(([endpunkt]) => endpunkt);

/** Die Anmeldung ist tot. */
export const geraet_weg = (endpunkt: string) => void zuletzt.delete(endpunkt);
