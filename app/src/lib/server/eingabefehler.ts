/**
 * Was eine Person oder ein Programm falsch eingegeben hat. Für sich, ohne SvelteKit: Auch die Werkzeuge auf der Kommandozeile
 * brauchen es, und dort gibt es weder das noch die kurze Schreibweise für Felder im Konstruktor.
 */
type Status = 400 | 403 | 404 | 409 | 410 | 422 | 429 | 502 | 503;

export class EingabeFehler extends Error {
	readonly status: Status;
	constructor(text: string, status: Status = 400) {
		super(text);
		this.name = 'EingabeFehler';
		this.status = status;
	}
}
