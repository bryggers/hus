/** Was „Ziehen zum Aktualisieren“ (components/Aktualisieren.svelte) in Hus tut, und wo. */
import { keine_verbindung, neu_laden } from './netz';
import { ohne_basis } from './pfad';

/** Die vier Bereiche der Tab-Leiste, ihre Unterseiten und die Einstellungen. Nicht die Fernbedienung: Dort ist Wischen eine Taste. */
const BEREICHE = ['/jetzt', '/raeume', '/tueren', '/energie', '/ablauf', '/einstellungen'];

export const erlaubt = (weg: string) => BEREICHE.some((b) => ohne_basis(weg).startsWith(b));
export const laden = async (): Promise<unknown> => (await neu_laden()) || keine_verbindung();
