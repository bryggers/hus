/**
 * Spielt die Migrationen aus drizzle/ ein. Laeuft beim Start des
 * Containers, vor dem Server – siehe start.sh.
 */
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
if (!url) {
	console.error('DATABASE_URL fehlt.');
	process.exit(1);
}

const verbindung = postgres(url, { max: 1, onnotice: () => undefined });
await migrate(drizzle(verbindung), { migrationsFolder: './drizzle' }).catch((f: unknown) => {
	// Steht im Passwort ein / oder ?, hält postgres.js ein Stück davon für den Namen des Servers, und es stünde hier im Log.
	if (!/^\w+:\/\/[^/?]*[/?].*@/.test(url)) throw f;
	console.error('DATABASE_URL: Sonderzeichen im Passwort müssen kodiert sein, / etwa als %2F und ? als %3F.');
	process.exit(1);
});
await verbindung.end();
console.log('Migrationen eingespielt.');
