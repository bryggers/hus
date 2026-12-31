import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { DATABASE_URL, DB_VERBINDUNGEN } from '$app/env/private';
import * as schema from './schema';

/**
 * Die Verbindung entsteht beim ersten Zugriff, nicht beim Import.
 * Sonst braeuchte schon `npm run build` eine laufende Datenbank.
 * Dass DATABASE_URL gesetzt ist, prueft src/env.ts beim Start.
 */
let instanz: (PostgresJsDatabase<typeof schema> & { $client: postgres.Sql }) | undefined;

function verbinden(): PostgresJsDatabase<typeof schema> {
	if (instanz) return instanz;
	instanz = drizzle(postgres(DATABASE_URL, { max: DB_VERBINDUNGEN }), { schema });
	return instanz;
}

/** Beim Beenden: Offene Verbindungen hielten den Prozess sonst am Leben, bis Docker ihn abschießt. */
export const datenbank_schliessen = async () => void (await instanz?.$client.end({ timeout: 3 }));

export const db = new Proxy({} as PostgresJsDatabase<typeof schema>, {
	get: (_, eigenschaft) => Reflect.get(verbinden(), eigenschaft)
});

export { schema };
