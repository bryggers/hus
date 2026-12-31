/**
 * Die Adresse der Datenbank für die Werkzeuge. Mit der Compose-Datei baut start.sh
 * sie für den Server aus /geheim; `docker compose exec` bekommt davon nichts mit.
 */
import { readFileSync } from 'node:fs';

export function datenbank_url(): string {
	if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
	try {
		const passwort = readFileSync(`${process.env.HUS_GEHEIM ?? '/geheim'}/db_passwort`, 'utf8').trim();
		return `postgres://hus:${encodeURIComponent(passwort)}@${process.env.HUS_DB_HOST ?? 'db'}:5432/hus`;
	} catch {
		throw new Error('DATABASE_URL fehlt.');
	}
}
