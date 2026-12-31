/**
 * Leistung und Energie kommen in der Einheit, die der Sensor in Home Assistant hat: Mancher Zähler meldet Kilowatt, mancher Speicher Wattstunden.
 * Was hier nicht steht, kennt Hus nicht und zeigt es auch nicht: Eine tausendmal zu kleine Zahl sähe richtig aus.
 */
const WATT: Record<string, number> = { W: 1, kW: 1000, MW: 1_000_000 };
const ENERGIE = ['Wh', 'kWh', 'MWh'];

/** Womit man malnimmt, damit Watt herauskommen. */
export const in_watt = (einheit: unknown): number | null => (typeof einheit === 'string' && Object.hasOwn(WATT, einheit) ? WATT[einheit] : null);
/** Umgerechnet wird sie dort schon (`recorder/statistics_during_period`). */
export const ist_energie = (einheit: unknown): boolean => ENERGIE.includes(einheit as string);
