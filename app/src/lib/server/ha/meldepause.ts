/** Wann Home Assistant zuletzt etwas vom Kontakt hörte. Ein lange unveränderter Stand allein sagt darüber nichts. */
import type { HaZustand, Register } from './modell';

/** Zigbee2MQTT kennt Sekunden, Millisekunden und ISO-Zeiten. Leere und unmögliche Zeiten sind keine Meldung. */
export function meldezeit(wert: unknown, jetzt: number): number | undefined {
	if (typeof wert !== 'string' && typeof wert !== 'number') return;
	const zahl = String(wert);
	const s = /^\d{10}(?:\.\d+)?$/.test(zahl) ? Number(zahl) : /^\d{13}$/.test(zahl) ? Number(zahl) / 1000 : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(zahl) ? Date.parse(zahl) / 1000 : NaN;
	return s > 0 && s <= jetzt + 60 ? Math.floor(s) : undefined;
}

/** Nur der eindeutige Sensor am selben Gerät. Sein Name in der Oberfläche darf beliebig sein. */
export function zuletzt_gesehen(entities: Register['entities']): Map<string, string> {
	const kandidaten = entities.filter((e) => e.device_id && !e.disabled_by && e.entity_id.startsWith('sensor.') && (e.translation_key === 'last_seen' || e.entity_id.endsWith('_last_seen')));
	const nach_geraet = Map.groupBy(kandidaten, (e) => e.device_id!);
	return new Map(entities.flatMap((e) => {
		const l = e.device_id && nach_geraet.get(e.device_id);
		return l && l.length === 1 ? [[e.entity_id, l[0].entity_id] as const] : [];
	}));
}

/**
 * Zwei Meldungen desselben Griffs zählen zusammen. Der Zeitpunkt direkt vom Gerät geht vor: Home Assistant kann etwa beim Start
 * auch einen alten Stand neu melden. Gleichlautende Meldungen schickt es nicht live, deshalb gilt die Zeit der letzten Abfrage.
 */
export function ueberfaellig(zustaende: HaZustand[], gesehen: string | undefined, tage: number, jetzt: number): number | undefined {
	if (!tage || !zustaende.length) return;
	const frist = tage * 86_400;
	const direkt = Math.max(meldezeit(gesehen, jetzt) ?? 0, ...zustaende.map((z) => meldezeit(z.attributes.last_seen, jetzt) ?? 0));
	if (direkt) return jetzt - direkt >= frist ? direkt : undefined;
	const berichte = zustaende.flatMap((z) => z.bericht ?? []);
	if (!berichte.length) return;
	const um = Math.max(...berichte.map((b) => b.um));
	return berichte.every((b) => b.geprueft - um >= frist) ? um : undefined;
}
