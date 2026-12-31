/**
 * Was Hus zu Tor, Schloss und Rollläden ansagt. Wer nur hört, glaubt es, deshalb kommt hier nichts vor, was erst
 * versprochen ist: Der Knopf zeigt „Stopp“ schon mit dem Tipp (lib/vorab.ts), zu hören ist „schließt gerade“ erst,
 * wenn Home Assistant es meldet, und „zu“ erst, wenn es zu ist.
 */
import { gemischt } from './behang';
import { ansagen } from './ansage';
import { im_raum, type Haus } from './haus';
import { rollladen_text } from './hausbild';
import { markise_text } from './jetzt';
import { bewegt_sich } from './lamellen';
import type { Live } from './live.svelte';
import { tueren_satz, zugang_satz } from './tueren';

/** Wie es um das steht, was jemand geschaltet hat: ein Gerät oder `raum:<id>`. `null`: Dazu gibt es nichts zu sagen, eine Lampe etwa sagt es selbst. `h` ist das bestätigte Haus. */
export function stand_danach(h: Haus, was: string): { satz: string; faehrt: boolean } | null {
	// Die Lamellen haben einen eigenen Auftrag (lib/live.svelte.ts › tun), zu hören ist der ganze Rollladen.
	const ziel = was.replace(/ lamellen$/, '');
	const g = h.geraete[ziel];
	if (g?.art === 'tor' || g?.art === 'schloss') return { satz: zugang_satz(h, g), faehrt: !!g.faehrt };
	if (g?.art === 'markise') return { satz: `${g.lang} ${markise_text(g).replace(/ …$/, '')}.`, faehrt: !!g.faehrt };
	const raum = h.raeume.find((r) => ziel === `raum:${r.id}` || (g?.art === 'rollladen' && r.id === g.raum));
	const l = (g?.art === 'rollladen' ? [g] : raum ? im_raum(h, raum.id, 'rollladen') : []).filter((x) => !x.weg);
	const text = rollladen_text(l);
	if (!text) return null;
	const wer = g ? g.lang : `${raum!.name}: ${text.split(' ')[0]}`;
	const faehrt = l.some((x) => x.faehrt);
	const bewegung = l.length === 1 ? bewegt_sich(l[0]) : gemischt(l) ? 'fährt' : 'fahren';
	return { satz: `${wer} ${faehrt ? bewegung : text.slice(text.indexOf(' ') + 1)}.`, faehrt };
}

/** So lange nach dem Tipp hört Hus noch hin. Ein Tor braucht gern 45 Sekunden. */
const HOERT_HIN_MS = 120_000;

/** Einmal im Rahmen: Wer „Schließen“ drückt und weitergeht, hört trotzdem, ob das Tor zu ist. Was andere schalten, unterbricht niemanden. */
export function zugaenge_ansagen(live: Live): void {
	/** Was jemand hier geschaltet hat, und welcher Satz zuletzt dazu galt. */
	const dran = new Map<string, { satz: string; bis: number }>();
	$effect(() => {
		for (const ziel of live.unterwegs) {
			const satz = dran.get(ziel)?.satz ?? stand_danach(live.bestaetigt, ziel)?.satz;
			if (satz) dran.set(ziel, { satz, bis: Date.now() + HOERT_HIN_MS });
		}
	});
	$effect(() => {
		const h = live.bestaetigt;
		// Aus dem Hintergrund zurück gilt erst wieder das nächste ganze Haus, und stockt die Leitung, kommt nur noch Altes.
		if (!live.sicher || !live.steht) return;
		for (const [ziel, d] of dran) {
			const jetzt = stand_danach(h, ziel);
			if (!jetzt || Date.now() > d.bis) dran.delete(ziel);
			else if (jetzt.satz !== d.satz) {
				d.satz = jetzt.satz;
				ansagen(jetzt.satz);
				if (!jetzt.faehrt) dran.delete(ziel);
			}
		}
	});
}

/** Mit schnellem Netz ist die Antwort schon da, bevor man es ausgesprochen hätte. */
const ERST_NACH_MS = 1000;
let stellen = 0;
/** Läuft, seit es irgendwo dasteht. */
let uhr: ReturnType<typeof setTimeout> | undefined;
let gesagt = false;

/**
 * Für jede Stelle, an der gerade „wird geprüft …“ steht (components/Zugang.svelte), solange es dort steht. Eine Seite
 * hat viele davon, zu hören ist es einmal, und danach, was herauskam.
 */
export function wird_geprueft(live: Live): () => void {
	stellen++;
	uhr ??= setTimeout(() => {
		gesagt = true;
		ansagen('Türen und Schlösser werden geprüft.');
	}, ERST_NACH_MS);
	return () => {
		stellen--;
		// Einen Augenblick später: Beim Aufräumen zeigt Svelte noch den alten Stand, und auf der nächsten Seite steht es gleich wieder da.
		setTimeout(() => {
			if (stellen || !uhr) return;
			clearTimeout(uhr);
			uhr = undefined;
			// Ging bloß die Seite zu, ist noch nichts geprüft.
			if (gesagt && live.geprueft) ansagen(tueren_satz(live.bestaetigt).map((t) => t.text).join('') || 'Geprüft.');
			gesagt = false;
		});
	};
}
