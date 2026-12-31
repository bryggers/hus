/**
 * `web-push` 4 ist reines JavaScript ohne Typen, und `@types/web-push` gibt es
 * für diese Fassung nicht. Hier steht nur, was Hus und seine Tests davon benutzen.
 *
 * Eigene Datei, weil app.d.ts durch seine Importe ein Modul ist: Dort erweiterte
 * `declare module` ein vorhandenes Modul, statt ein fehlendes zu beschreiben.
 */
declare module 'web-push' {
	export class WebPushError extends Error {
		constructor(meldung: string, statusCode: number, headers: Record<string, string>, body: string, endpoint: string);
		statusCode: number;
		body: string;
	}

	export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
	export function setVapidDetails(subject: string, publicKey: string, privateKey: string): void;

	export function sendNotification(
		abonnement: { endpoint: string; keys: { p256dh: string; auth: string } },
		nutzlast?: string,
		optionen?: { TTL?: number; timeout?: number; urgency?: 'very-low' | 'low' | 'normal' | 'high'; agent?: import('node:https').Agent }
	): Promise<{ statusCode: number }>;
}
