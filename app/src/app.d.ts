import type { Treffer } from '#lib/server/api_schluessel';
import type { Benutzer } from '#lib/server/db/schema';

declare global {
	namespace App {
		interface Locals {
			benutzer?: Benutzer;
			/** Wann sich in dieser Sitzung zuletzt gezeigt hat, dass es wirklich die Person ist (lib/server/bestaetigen.ts). */
			bestaetigt_am?: Date;
			/** Anfrage eines Programms (`/api/v1/`, `/metrics`), immer mit Schlüssel und nie mit Sitzung. */
			schluessel?: Treffer;
			/** `/api/hassio_ingress/<token>`, wenn Hus in Home Assistant geöffnet ist, sonst leer. */
			ingressPfad: string;
			/** Unter welcher Adresse die Seite im Browser steht, für Face ID: `https://hus.example.net`. */
			herkunft?: string;
		}
		interface Error {
			message: string;
		}
		interface PageState {
			/** Welche unter Einstellungen › Leuchten ausgewählt ist. */
			leuchte?: string;
			/** Sie war es schon beim Öffnen der Seite: Ihr Eintrag im Verlauf ist die Seite selbst. */
			direkt?: boolean;
		}
	}
	interface Window {
		/** Holt einen Tipp nach, der kam, bevor die App übernommen hatte (app.html). */
		nachholen?: () => void;
		/** Die App läuft: Der Hinweis für Browser, in denen sie das nicht tut, kommt nicht mehr und geht, falls er schon da war (app.html). */
		uebernommen?: () => void;
		/** Lädt die Ansicht für die Wand neu, wenn sie nach einer Minute noch nicht läuft (routes/wand/+page.svelte). */
		wand_neu?: ReturnType<typeof setTimeout>;
	}
}

export {};
