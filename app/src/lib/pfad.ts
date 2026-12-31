/**
 * Der Pfad vor jeder Adresse, wenn Hus in Home Assistant geöffnet ist:
 * `/api/hassio_ingress/<token>`. Sonst leer, dann ändern diese Funktionen
 * nichts. Jede Adresse in der Oberfläche läuft hierüber, sonst zeigt sie dort
 * ins Leere (Muster aus Styr und Pleje).
 *
 * Im Browser rechnet SvelteKit ihn aus (`paths.relative`), auf dem Server
 * kommt er aus `page.data.basis` (routes/+layout.server.ts).
 */
import { resolve } from '$app/paths';
import { page } from '$app/state';

export function basis(): string {
	if (typeof window !== 'undefined') return resolve('/').replace(/\/$/, '');
	try {
		return page.data?.basis ?? '';
	} catch {
		// In `load` auf dem Server: Die Weiterleitung ergänzt dann hooks.server.ts.
		return '';
	}
}

/** `/jetzt` → `/api/hassio_ingress/…/jetzt` */
export function pfad(ziel: string): string {
	const b = basis();
	if (!b || !ziel.startsWith('/') || ziel.startsWith('//') || ziel === b || ziel.startsWith(`${b}/`) || ziel.startsWith(`${b}?`)) return ziel;
	return `${b}${ziel}`;
}

/** `/api/hassio_ingress/…/jetzt` → `/jetzt`, zum Vergleichen. */
export function ohne_basis(pathname: string): string {
	const b = basis();
	return b && (pathname === b || pathname.startsWith(`${b}/`)) ? pathname.slice(b.length) || '/' : pathname;
}
