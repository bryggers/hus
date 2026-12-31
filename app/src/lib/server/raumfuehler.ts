/** Welcher Sensor sagt, wie warm und wie feucht es in einem Raum ist: was es zur Wahl gibt und was gewählt ist, für „Einstellungen › Raum“. */
import { eq } from 'drizzle-orm';
import { db } from './db';
import { raum } from './db/schema';
import type { Messstelle } from './ha/modell';
import { alle_bereiche, messstellen, name_von } from './haus';

type Sensor = { id: string; name: string };
export type Fuehlerwahl = { was: Messstelle['was']; /** Leer: Hus nimmt `von_selbst`. */ gewaehlt: string; /** Wie der heißt, leer: nur wie der Raum. `null`: Es gibt keinen. */ von_selbst: string | null; hier: Sensor[]; sonst: Sensor[] };

/** Was er misst, steht schon davor. Auf dem Telefon ist daneben nur wenig Platz. */
const WAS = /[\s:,–-]+(temperatur|temperature|luftfeuchtigkeit|luftfeuchte|feuchtigkeit|feuchte|humidity)$/i;

/** „Klima Wohnzimmer“ heißt im Wohnzimmer „Klima“. Leer: Er heißt nur wie der Raum. */
function ohne_raum(name: string, raum: string): string {
	const [n, r] = [` ${name} `, ` ${raum} `];
	const i = raum ? n.toLowerCase().indexOf(r.toLowerCase()) : -1;
	const rest = i < 0 ? name : `${n.slice(0, i)} ${n.slice(i + r.length)}`.trim();
	return rest.charAt(0).toUpperCase() + rest.slice(1);
}

export async function fuehler_wahl(id: string): Promise<Fuehlerwahl[]> {
	const [zeile] = await db.select().from(raum).where(eq(raum.id, id));
	const { alle, von_selbst } = messstellen(id);
	const hier = alle_bereiche().find((b) => b.id === id)?.ha_name ?? '';
	/** Leer: Er heißt nur wie der Raum. */
	const kurz = (sensor: string) => ohne_raum(name_von(sensor).replace(WAS, ''), hier);
	const name = (sensor: string) => kurz(sensor) || name_von(sensor);
	const als_liste = (l: Messstelle[]) => l.map((x): Sensor => ({ id: x.id, name: name(x.id) })).sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
	return (['temperatur', 'feuchte'] as const).flatMap((was) => {
		const [gewaehlt, selbst, l] = [zeile?.[was] ?? '', von_selbst?.[was] ?? null, alle.filter((x) => x.was === was)];
		// Aus der Datei kann auch einer kommen, der in Home Assistant nicht als Temperatur gilt.
		if (gewaehlt && !l.some((x) => x.id === gewaehlt)) l.push({ id: gewaehlt, was, raum: id });
		return l.length ? [{ was, gewaehlt, von_selbst: selbst && kurz(selbst), hier: als_liste(l.filter((x) => x.raum === id)), sonst: als_liste(l.filter((x) => x.raum !== id)) }] : [];
	});
}
