/**
 * Was Hus sagt, solange es nicht mit Home Assistant verbunden ist: im Band über den Ansichten, in der Übersicht der Einstellungen und unter
 * „Technik“. Antwortet Home Assistant durchaus, heißt es nicht „antwortet nicht“: Sonst sucht jemand im Netz, wo nichts zu finden ist. Rein
 * und getestet. Dieselben Sätze stehen in der Tabelle in docs/installation.md.
 */
import type { Haus } from './haus';

type Stand = Pick<Haus, 'leitung' | 'woran'>;
/** Woher der Zugang kommt (server/ha/zugang.ts › zugang_herkunft). */
export type Herkunft = 'app' | 'umgebung' | 'integration' | 'hand' | null;

const ALT = 'Was hier steht, kann alt sein, schalten geht gerade nicht.';
const KENNT_NICHT = 'Home Assistant kennt den Token von Hus nicht mehr.';
const NICHT_LESEN = 'Hus kann Home Assistant nicht lesen';
const APP_NEU_STARTEN = 'Starte die App Hus in Home Assistant neu, dabei bekommt sie einen neuen.';

/** Fürs Band. `technik`: So heißt der Weg dorthin, wo es weitergeht. Ein Kind kommt da nicht hin, und als App hilft dort nichts. */
export function band({ leitung, woran }: Stand, erwachsen: boolean): { text: string; technik?: string } | null {
	if (leitung === 'startet') return { text: 'Home Assistant startet gerade. Gleich geht es weiter.' };
	if (leitung !== 'getrennt') return null;
	if (!woran) return { text: `Home Assistant antwortet nicht. ${ALT}` };
	if (!erwachsen) return { text: `Hus kommt nicht an Home Assistant heran. ${ALT} Da muss jemand Erwachsenes nachsehen.` };
	if (woran === 'unlesbar') return { text: `${NICHT_LESEN}. ${ALT}`, technik: 'Nachsehen, woran es liegt' };
	return woran === 'token_app' ? { text: `${KENNT_NICHT} ${ALT} ${APP_NEU_STARTEN}` } : { text: `${KENNT_NICHT} ${ALT}`, technik: 'Neuen Token eintragen' };
}

/** In der Übersicht der Einstellungen, unter „Technik“. */
export const kurz = ({ leitung, woran }: Stand): string => (woran ? (woran === 'unlesbar' ? 'nicht zu lesen' : 'Token gilt nicht mehr') : { ja: 'verbunden', startet: 'startet gerade', getrennt: 'keine Verbindung', aus: 'nicht verbunden' }[leitung]);

/** Auf der Seite „Technik“, wenn die Verbindung weg ist. `grund`: was der Server dazu weiß. */
export function getrennt(woran: Haus['woran'], herkunft: Herkunft, grund: string | null): { titel: string; neben: string; fuss?: string } {
	if (!woran) return { titel: 'Keine Verbindung', neben: grund ?? 'Hus versucht es weiter' };
	if (woran === 'unlesbar') return { titel: NICHT_LESEN, neben: grund ?? 'Hus versucht es weiter' };
	return {
		titel: 'Der Token gilt nicht mehr',
		neben: woran === 'token_app' ? APP_NEU_STARTEN : herkunft === 'integration' ? 'Einen neuen legt die Integration Hus in Home Assistant an, unter „Konfigurieren“.' : 'Erstell in Home Assistant einen neuen und trag ihn unter „Adresse und Token“ ein.',
		fuss: 'Von selbst versucht Hus es damit nicht weiter: Nach ein paar falschen Anmeldungen sperrt manches Home Assistant den ganzen Rechner aus.'
	};
}

/** Ebenda, wenn sie steht, Hus aber nicht mehr lesen kann, was sich in Home Assistant ändert. An und aus kommt weiter an. */
export const halb = (grund: string): { titel: string; neben: string } => ({ titel: 'Verbunden', neben: `Neue Räume, Geräte und Namen kommen gerade nicht an. ${grund}` });

/** Was nach „Erneut versuchen“ unten steht. */
export function nach_versuch({ leitung, woran }: Stand): string {
	if (leitung === 'ja') return 'Die Verbindung steht wieder.';
	if (leitung === 'startet') return 'Home Assistant startet gerade.';
	return woran === 'unlesbar' ? `${NICHT_LESEN}.` : woran ? 'Home Assistant kennt den Token immer noch nicht.' : 'Home Assistant antwortet nicht.';
}
