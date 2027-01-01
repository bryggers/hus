/**
 * Was geschaltet werden darf. Zwei Grenzen, beide gelten: die Rolle der Person
 * (Kinder schalten Licht, Rollläden und Szenen) und was der Haushalt Hus
 * überhaupt erlaubt (Einstellungen › Technik). „Anzeige“ ist keine Person, sondern ein
 * Bildschirm an der Wand: Er sieht nur die Wand und hat keine allgemeinen Schaltrechte.
 */
import type { Art } from './haus';

export type Rolle = 'alles' | 'kind' | 'anzeige';

const KIND: Art[] = ['licht', 'rollladen', 'szene'];

export const ROLLEN: Record<Rolle, { name: string; text: string }> = {
	alles: { name: 'Alles', text: 'auch Schloss, Tor, Kameras, Heizung, Fernseher und HomePods' },
	kind: { name: 'Kind', text: 'Licht, Rollläden und Szenen' },
	anzeige: { name: 'Anzeige', text: 'zeigt die Wandansicht und bedient nur ausdrücklich freigegebene Lampen und Rollläden' }
};
export const ist_rolle = (w: unknown): w is Rolle => typeof w === 'string' && Object.hasOwn(ROLLEN, w);

/** Was sich für den ganzen Haushalt auf „nur zeigen“ stellen lässt. Schließen und Abschließen gehen immer, außer dort, wo es vielleicht öffnet. */
export type Gruppe = 'oeffnen' | 'heizung' | 'schalter' | 'fernseher' | 'musik';
export const GRUPPEN: Record<Gruppe, { name: string; satz?: (passkey_wort: string) => string }> = {
	oeffnen: { name: 'Aufschließen und Tor öffnen', satz: (passkey_wort) => `nur mit ${passkey_wort}. Schließen geht immer` },
	heizung: { name: 'Heizung verstellen' },
	schalter: { name: 'Kameras, Schalter, Saugroboter und Beregnung' },
	fernseher: { name: 'Fernseher bedienen' },
	musik: { name: 'HomePods bedienen' }
};
/** `ungewiss`: Hier meldet sich ein Tor oder Schloss nicht zurück. „Schließen“ öffnet es vielleicht, also ist damit auch das aus. */
export const gruppe_text = (g: Gruppe, ungewiss: boolean, passkey_wort: string) => `${GRUPPEN[g].satz?.(passkey_wort) ?? ''}${g === 'oeffnen' && ungewiss ? ', außer wo sich nichts zurückmeldet' : ''}` || undefined;
export const ist_gruppe = (w: unknown): w is Gruppe => typeof w === 'string' && Object.hasOwn(GRUPPEN, w);

const GRUPPE_VON: Partial<Record<Art, Gruppe>> = { klima: 'heizung', schalter: 'schalter', sauger: 'schalter', ventil: 'schalter', tv: 'fernseher', homepod: 'musik' };

/** Darf diese Person etwas an dieser Art von Gerät tun? Ob auch öffnen, sagt `darf_oeffnen`. */
export const darf_schalten = (rolle: Rolle, art: Art, nur_zeigen: readonly (Gruppe | 'alles')[]) =>
	(rolle === 'alles' || (rolle === 'kind' && KIND.includes(art))) && !nur_zeigen.includes('alles') && !nur_zeigen.includes(GRUPPE_VON[art] as Gruppe);

/** Kamerabilder sehen nur Erwachsene. */
export const darf_kameras = (rolle: Rolle) => rolle === 'alles';

/** Was an einem Gerät war und wodurch, sehen nur Erwachsene: Man läse daran ab, wann wer wo war. */
export const darf_was_war = (rolle: Rolle) => rolle === 'alles';

export const darf_oeffnen = (rolle: Rolle, nur_zeigen: readonly (Gruppe | 'alles')[]) => rolle === 'alles' && !nur_zeigen.includes('alles') && !nur_zeigen.includes('oeffnen');
