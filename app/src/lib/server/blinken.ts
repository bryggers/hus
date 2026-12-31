/** „Welche ist das?“ (Einstellungen › Leuchten): eine Lampe für einen Moment umschalten und wieder zurück. */
import { EingabeFehler } from './fehler';
import { haus, leuchtmittel_stand, noetig } from './haus';
import { nein, wieder_an, type Ruf } from './plan';
import { wie_eben } from './rueckgaengig';
import { ausfuehren, erlaubt } from './schalten';

const BLINZELN_MS = 1000;
/** So oft und in diesem Abstand sieht Hus nach, ob Home Assistant wieder da ist, um eine Lampe zurückzustellen. */
const [NOCHMAL, NOCHMAL_MS] = [60, 2000];
const blinzelt = new Set<string>();
const warten = (ms: number) => new Promise((f) => setTimeout(f, ms));
/** Auch ein einzelnes Leuchtmittel, das Hus sonst nur als Teil seiner Lampe kennt. */
export async function blinken(id: string) {
	erlaubt();
	noetig();
	const l = leuchtmittel_stand(id) ?? nein('Diese Lampe kennt Hus nicht.', 404);
	if (l.weg) nein('Diese Lampe meldet sich gerade nicht.');
	// Ein zweiter Tipp mittendrin hielte den umgeschalteten Stand für den richtigen.
	if (blinzelt.has(id)) return;
	const aus: Ruf = { domain: 'light', service: 'turn_off', ziel: [id] };
	const brennt = wie_eben(l);
	/** Manche Gruppen melden erst „an“, wenn alle brennen, und manche noch „an“, wenn schon alles aus ist. Sagt es jedes Leuchtmittel selbst, gilt das: Sonst brennte danach die ganze Gruppe. */
	const alle_sagen_es = l.einzeln.length > 0 && l.einzeln.every((x) => !x.weg) && (l.mitglieder ?? l.einzeln).length === l.einzeln.length;
	const leuchtet = brennt.length > 0 || (l.an && !alle_sagen_es);
	// Sagt nur die Gruppe selbst, dass sie brennt, geht es auch nur über sie zurück.
	const wie_vorher = leuchtet ? wieder_an(brennt.length ? brennt : [{ ziel: [id], brightness: l.brightness }]) : [aus];
	const zurueck = () => ausfuehren(wie_vorher, 'licht', false);
	blinzelt.add(id);
	// Meldet Home Assistant hier einen Fehler, ist es vielleicht trotzdem ausgeführt. Zurück geht es deshalb immer.
	const fehler = await ausfuehren([leuchtet ? aus : { ...aus, service: 'turn_on' }], 'licht', false).then(() => null, (e: unknown) => ({ e }));
	await warten(BLINZELN_MS);
	try {
		await zurueck();
		blinzelt.delete(id);
	} catch (e) {
		// Nimmt Home Assistant es nicht an, bleibt es dabei: Wer es weiter versuchte, schaltete gegen den, der sie inzwischen ausmacht.
		if (haus().leitung === 'ja') {
			blinzelt.delete(id);
			throw fehler?.e ?? e;
		}
		void (async () => {
			for (let n = 0; n < NOCHMAL && haus().leitung !== 'ja'; n++) await warten(NOCHMAL_MS);
			await zurueck().catch(() => undefined);
			blinzelt.delete(id);
		})();
		throw new EingabeFehler('Home Assistant ist gerade weg. Hus stellt die Lampe zurück, sobald es wieder da ist.', 502);
	}
	if (fehler) throw fehler.e;
}
