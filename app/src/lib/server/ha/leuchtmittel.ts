/**
 * Wie hell ein Leuchtmittel laut Hersteller ist, in Lumen bei voller Helligkeit. Home Assistant
 * nennt nur Modell und Artikelnummer. Bei vielen steht die Zahl schon im Namen, für Philips Hue ist
 * sie hier nachgeschlagen. Weiß Hus es nicht genau, sagt es nichts. Rein und getestet.
 */
import type { Register } from './modell';

/**
 * Philips Hue, Ausführung für Europa, von den Produktseiten und Datenblättern (Dezember 2026). Mit Farbe
 * oder Farbtemperatur gilt die Zahl meist bei 4000 K. Zuerst die Kennung aus dem Leuchtmittel, die ZHA, deCONZ
 * und die Hue Bridge nennen, dann die Nummer, unter der Zigbee2MQTT es führt. Steht eine für verschieden helle,
 * fehlt sie: 9290012573A (Kerzen mit 470, Birnen mit 806 lm) und 9290011370 (LWB006, LWB010, LWB014 und andere).
 */
const HUE: [lumen: number, ...modelle: string[]][] = [
	[806, 'LCA004', '9290024896'], // E27, Farbe
	[806, 'LCT015'], // E27, Farbe
	[470, 'LCT012'], // E14-Kerze, Farbe
	[350, 'LCG002', '929001953101'], // GU10, Farbe
	[1600, 'LST002', '915005106701'], // LightStrip Plus, verlängert auch nicht mehr
	[806, 'LTW010', '8718696548738'], // E27, warm bis kalt
	[350, 'LTG002', '929001953301'], // GU10, warm bis kalt
	[806, 'LTA004', '8719514328242'], // E27, warm bis kalt
	[806, 'LWB010'], // E27
	[806, 'LWA001', '8718699673147'], // E27
	[400, 'LWG005', '929003666901'], // GU10
	[550, 'LWA004', '8718699688820'], // E27, Glühfaden
	[550, 'LWO001', '8718699688882'], // E27, Kugel mit Glühfaden
	[550, 'LWV001', '929002241201'] // E27, Edison mit Glühfaden
];
const NACHGESCHLAGEN = new Map(HUE.flatMap(([lumen, ...modelle]) => modelle.map((m) => [m, lumen] as const)));

/** Was eine Birne mit Schraubsockel in Europa hat. In den USA und Japan sind es bei derselben ein paar Lumen mehr oder weniger. */
const EUROPA = [470, 806, 1055, 1521];

/** „TRADFRI bulb E14 WS candle 470lm“. Zigbee2MQTT fasst Ausführungen für mehrere Länder zusammen: „E12/E14, …, 450/470 lm“. */
function aus_dem_namen(name: string): number | undefined {
	const zahlen = /(?<![\d.,/])(\d{2,5}(?:\/\d{2,5})*) ?(?:lm|lumens?)(?![a-z]| ?\/)/i.exec(name)?.[1].split('/').map(Number) ?? [];
	if (zahlen.length === 1) return zahlen[0];
	const hier = /E1[247]|E2[67]/.test(name) ? zahlen.filter((n) => EUROPA.includes(n)) : [];
	return hier.length === 1 ? hier[0] : undefined;
}

export function laut_hersteller({ manufacturer, model, model_id }: Register['geraete'][number]): number | undefined {
	const namen = [model_id, model].filter((x) => typeof x === 'string').map((x) => x.trim());
	const nachgeschlagen = namen.map((x) => NACHGESCHLAGEN.get(x)).find(Boolean);
	// Bei Hue steht im Namen die Klasse, „800lm“ statt 806.
	return nachgeschlagen ?? (/philips|signify/i.test(String(manufacturer)) ? undefined : namen.map(aus_dem_namen).find(Boolean));
}
