/**
 * Was ein Auto noch im Tank hat, oder im Akku, und wie weit es damit kommt. Home Assistant weiß es aus der Integration des Herstellers, Hus zeigt es an der Wand (lib/wand.ts ›
 * leiste). Welcher Sensor es ist, trägt man ein (docs/einrichtung.md), auch den für den Kraftstoffpreis (kraftstoff.ts). Rein und getestet.
 */
import { autolaenge } from '#lib/wandwahl';
import type { Auto } from '#lib/haus';
import { SYMBOLE, type Symbolname } from '#lib/symbole';
import { ENTITY, type HaZustand } from './ha/modell';

export type Autoquelle = {
	/** Ein Sensor in Prozent. */
	entity: string;
	/** So steht es da: „Tank Kombi“. */
	name: string;
	/** Steht vor dem Namen: `zapfsaeule` und „Kombi“ statt „Tank Kombi“. Mit einem Preis steht es vor ihm. */
	symbol?: Symbolname;
	/** Ein Sensor in Kilometern. Dann steht da, wie weit es noch reicht, und der Strich sagt weiter, wie voll es ist. */
	reichweite?: string;
	/** Ein Sensor mit dem Zeitpunkt, zu dem sich das Auto zuletzt gemeldet hat. */
	stand?: string;
	/** Ein Sensor in Euro je Liter, etwa der einer Tankstelle (kraftstoff.ts). Der Preis steht rechts neben dem Namen. */
	preis?: string;
};

/** Mehr passt nicht in ein Viertel der Breite, mit einem Symbol davor oder einem Preis dahinter noch weniger. */
const name_passt = (n: string, symbol: boolean, preis: boolean) => n.length > 0 && n.length <= autolaenge(symbol, preis);
export const euro_je_liter = (einheit: unknown) => typeof einheit === 'string' && /^(€|EUR)( ?\/ ?(l|liter))?$/i.test(einheit);
/** Weiter kommt keins. Was manche statt „weiß ich nicht“ melden, etwa 65535, ist keine Reichweite. */
const KM_HOECHSTENS = 2000;
const ist_sensor = (w: unknown): w is string => typeof w === 'string' && w.startsWith('sensor.') && ENTITY.test(w);
const ist_symbol = (w: unknown): w is Symbolname => typeof w === 'string' && Object.hasOwn(SYMBOLE, w);

export function auto_lesbar(w: unknown): Autoquelle | undefined {
	if (!w || typeof w !== 'object') return undefined;
	const { entity, name, symbol, reichweite, stand, preis, ...fremd } = w as Record<string, unknown>;
	if (Object.keys(fremd).length || !ist_sensor(entity) || typeof name !== 'string') return undefined;
	if ((symbol !== undefined && !ist_symbol(symbol)) || (reichweite !== undefined && !ist_sensor(reichweite)) || (stand !== undefined && !ist_sensor(stand)) || (preis !== undefined && !ist_sensor(preis))) return undefined;
	const n = name.trim();
	return name_passt(n, !!symbol, !!preis) ? { entity, name: n, ...(symbol ? { symbol } : {}), ...(reichweite ? { reichweite } : {}), ...(stand ? { stand } : {}), ...(preis ? { preis } : {}) } : undefined;
}

/** Eine Zahl in dieser Einheit, sonst `null`: Der Sensor schweigt oder meint etwas anderes. Liter als Prozent anzuzeigen wäre schlimmer als nichts. */
function zahl_von(z: HaZustand | undefined, einheit: string, hoechstens: number): number | null {
	if (!z || !/^\d+(\.\d+)?$/.test(z.state) || ![einheit, undefined].includes(z.attributes.unit_of_measurement as string | undefined)) return null;
	const n = Math.round(Number(z.state));
	return n <= hoechstens ? n : null;
}

export function auto_stand(a: Autoquelle | null, von: (entity: string) => HaZustand | undefined): Auto | null {
	if (!a) return null;
	const wann = Date.parse((a.stand && von(a.stand)?.state) || '');
	return {
		name: a.name,
		...(a.symbol ? { symbol: a.symbol } : {}),
		prozent: zahl_von(von(a.entity), '%', 100),
		km: a.reichweite ? zahl_von(von(a.reichweite), 'km', KM_HOECHSTENS) : null,
		gemeldet: Number.isNaN(wann) ? null : Math.floor(wann / 1000)
	};
}
