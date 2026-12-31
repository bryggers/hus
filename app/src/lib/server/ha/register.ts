/**
 * Was eine Meldung aus den Registern von Home Assistant für Hus heißt, und wann es deshalb neu einliest. Rein und getestet.
 *
 * Dort steht auch, was ein Gerät gerade kann. Ein Chromecast kann nur beim Abspielen vorspulen, also ändert jeder Film das Register zweimal.
 * Läse Hus jedes Mal alles neu ein, bekäme Home Assistant dafür jedes Mal die Frage nach dem ganzen Haus, und jede offene Seite das ganze Haus.
 */

/** So kommt sie an. Bei `update` stehen unter `changes` die Felder, die anders sind, jedes mit seinem alten Wert. */
export type Registermeldung = { data?: { action?: string; entity_id?: string; device_id?: string; area_id?: string; floor_id?: string; changes?: Record<string, unknown> } };

/**
 * Nur was hier steht, bleibt ohne Folge, auch wenn Home Assistant einmal neue Felder bekommt. Was ein Gerät kann, sagt außerdem sein Zustand:
 * Den hört Hus bei allem, was es zeigt, und bei allem, was damit etwas anderes würde (`koennen()` in modell.ts).
 */
const EGAL: Record<string, ReadonlySet<string>> = {
	entity: new Set(['supported_features', 'capabilities', 'icon', 'original_icon', 'aliases', 'categories']),
	device: new Set(['sw_version', 'hw_version', 'serial_number', 'configuration_url', 'connections', 'via_device_id'])
};

/**
 * Was daraus folgt. Im Zweifel `alles` neu einlesen: Ein neuer Name, ein anderer Raum und was kommt oder geht, zählt. `labels`: Zu sehen ist
 * davon nichts, aber ein Ablauf, der alles mit dem Label „Türen“ meint, kommt damit an ein Schloss mehr oder weniger (reichweite.ts).
 */
export function folge(register: string, { data }: Registermeldung): 'nichts' | 'labels' | 'alles' {
	if (data?.action !== 'update' || !Object.keys(data.changes ?? {}).length) return 'alles';
	// Unter `options` steht an einem Sensor nur, wie viele Stellen er hat, und das oft neu. Sonst sind es der Code eines Schlosses oder der Schalter hinter einem Tor.
	const zaehlt = Object.keys(data.changes!).filter((f) => !EGAL[register]?.has(f) && !(f === 'options' && register === 'entity' && data.entity_id?.startsWith('sensor.')));
	return !zaehlt.length ? 'nichts' : register === 'entity' && zaehlt.every((f) => f === 'labels') ? 'labels' : 'alles';
}

/** „media_player.wohnzimmer (update)“, fürs Log. */
export const wovon = ({ data }: Registermeldung): string => `${data?.entity_id ?? data?.device_id ?? data?.area_id ?? data?.floor_id ?? '?'} (${data?.action ?? '?'})`;

/** Dass etwas kommt oder geht, machen manche Integrationen von selbst, alle paar Sekunden. Räume, Namen und Klassen ändert dagegen jemand, der es hier gleich sehen will. */
export const eilig = (register: string, { data }: Registermeldung): boolean => register === 'area' || register === 'floor' || (data?.action !== 'create' && data?.action !== 'remove');

/** So lange sammelt Hus, bis es neu einliest, je nachdem, wie oft es das in den letzten zehn Minuten schon tat. Eiliges zählt für sich. */
export const SAMMELN_MS = [3000, 3000, 3000, 6000, 12_000, 30_000, 60_000];
export const HAEUFUNG_MS = 600_000;
/** Räumt jemand in Home Assistant auf, sind zwanzig Änderungen hintereinander nichts Besonderes. */
const EILIG_BIS = 20;
export const sammeln_ms = (wie_oft: number, eilt: boolean): number => SAMMELN_MS[Math.min(Math.max(0, wie_oft - (eilt ? EILIG_BIS : 0)), SAMMELN_MS.length - 1)];
