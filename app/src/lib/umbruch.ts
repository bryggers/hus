/**
 * Zahl und Einheit bleiben in einer Zeile: Dazwischen steht ein geschütztes
 * Leerzeichen (`\u00a0`). Ebenso in „Terrassentür 2“ und vor dem Punkt zwischen zwei Angaben: Er steht
 * am Ende einer Zeile, nie am Anfang der nächsten. Eigene Texte bekommen es
 * dort, wo sie entstehen (lib/strom.ts, lib/jetzt.ts, lib/maeher.ts), Namen,
 * Termine und Sätze vom Server beim Anzeigen mit `fest()`, in jeder Zeile einer
 * Liste von selbst (components/Zeile.svelte).
 *
 * Es gehört nur auf den Schirm. In der Schnittstelle, im Protokoll, in der
 * Datenbank und in der Suche steht ein gewöhnliches: Dort vergleicht oder
 * verarbeitet sie vielleicht jemand.
 */
const EINHEITEN = [
	'%|°C?|€|k?Wh?|k?Wp|lm|[ck]?m|m²|h|min',
	'Sek|Min|Std|Tg|Uhr|Stück|Grad|Prozent|Lumen|Meter|Mal|mehr',
	'Sekunden?|Minuten?|Stunden?|Tage?n?|Wochen?|Monate?n?|Jahre?n?'
];
const VOR_EINHEIT = new RegExp(`(\\d) (?=(?:${EINHEITEN.join('|')})(?![\\p{L}\\d]))`, 'gu');
/** „Terrassentür 2“, „Face ID“, „Windows Hello“: Auch das ist ein Wort. Uhrzeiten, Kommazahlen, Tage und was schon seine Einheit hat, sind damit nicht gemeint. */
const IM_NAMEN = /(\p{L}) (?=\d{1,3}(?![\p{L}\d\u00a0]|[.,:]\d|\.\s\p{L})|(?<=(?:Face|Touch) )ID\b|(?<=Windows )Hello\b)/gu;

/** Für alles, was hier niemand schützt und gleich auf dem Schirm steht: Namen von Geräten, Termine, Sätze vom Server. */
export const fest = (text: string) => text.replaceAll(' · ', '\u00a0· ').replace(VOR_EINHEIT, '$1\u00a0').replace(IM_NAMEN, '$1\u00a0');

/** Tag und Monat, wie `Intl` sie schreibt: „23. Dezember“, „Mo., 15. Dez.“ */
export const datum_fest = (text: string) => text.replace(/(\d\.) (?=\p{L})/gu, '$1\u00a0');
