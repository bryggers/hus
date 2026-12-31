/**
 * Was sich in einem Ablauf nachprüfen lässt, und wie so ein Punkt von selbst
 * heißt. Rein und getestet, benutzt von AblaufBlatt und PunktBlatt.
 */
import type { Pruefung } from './ablauf';
import { im_raum, von_art, type Geraet, type Haus } from './haus';

export type Soll = Pruefung['soll'];
export const SOLL: Record<Soll, { frage: string; was: string }> = {
	zu: { frage: 'zu ist', was: 'Tore, Türen und Fenster' },
	ab: { frage: 'abgeschlossen ist', was: 'Schlösser' },
	licht_aus: { frage: 'kein Licht brennt', was: 'Räume' },
	an: { frage: 'an ist', was: 'Geräte' },
	aus: { frage: 'aus ist', was: 'Geräte' }
};

export type Wahl = { id: string; name: string };

/** Was für diese Prüfung infrage kommt. Bei Licht sind es Räume, sonst Geräte. */
export function waehlbar(h: Haus, soll: Soll): Wahl[] {
	const als = (g: Geraet): Wahl => ({ id: g.id, name: g.lang });
	switch (soll) {
		// Was seinen Stand nie zurückmeldet, bliebe jedes Mal hängen.
		case 'zu':
			return von_art(h, 'tor', 'oeffnung').filter((g) => !g.vermutet).map(als);
		case 'ab':
			return von_art(h, 'schloss').filter((g) => !g.vermutet).map(als);
		case 'licht_aus':
			return h.raeume.filter((r) => im_raum(h, r.id, 'licht').length).map((r) => ({ id: r.id, name: r.name }));
		case 'an':
		case 'aus':
			// Ob die USV auf Akku läuft, schaltet niemand.
			return von_art(h, 'schalter', 'maschine', 'tv').filter((g) => g.symbol !== 'usv').map(als);
	}
}

export const gewaehlt = (p: Pruefung): string[] => (p.soll === 'licht_aus' ? (p.raeume ?? []) : (p.ids ?? []));

export const und = (l: string[]) => (l.length < 2 ? (l[0] ?? '') : `${l.slice(0, -1).join(', ')} und ${l.at(-1)}`);

/** „Garagentor zu“, „Licht aus: Küche und Flur“. Bei vielen nur die Zahl. */
export function punkt_text(soll: Soll, namen: string[]): string {
	if (!namen.length) return '';
	const wer = namen.length > 3 ? `${namen.length} ${soll === 'zu' ? 'Türen und Fenster' : soll === 'licht_aus' ? 'Räumen' : 'Geräte'}` : und(namen);
	switch (soll) {
		case 'zu':
			return `${wer} zu`;
		case 'ab':
			return `${wer} abgeschlossen`;
		case 'licht_aus':
			return namen.length > 3 ? `Licht aus in ${wer}` : `Licht aus: ${wer}`;
		default:
			return `${wer} ${soll}`;
	}
}

/** Woran ein Skript oder eine Szene kommt. `immer`: Es geht schon von sich aus nur mit Face ID. `nahe`: Schlösser, Tore und was sonst Einlass gibt, `null`: Was es anfasst, sagt Home Assistant nicht. `stumm`: Es antwortet nur gerade nicht. */
export type Reichweite = { immer: boolean; nahe: string[] | null; stumm?: true };
/** Fragt der Ablauf nach Face ID, solange niemand etwas anderes sagt? Weiß Hus es nicht, lieber ja. */
export const von_selbst = ({ immer, nahe }: Reichweite): boolean => immer || !nahe || nahe.length > 0;

/** Was unter „Nur mit Face ID“ steht. `an`: So steht der Schalter gerade. */
export function reichweite_text({ immer, nahe }: Reichweite, entity: string, an: boolean, passkey_wort: string): string {
	const szene = entity.startsWith('scene.');
	const wer = !nahe?.length ? '' : nahe.length > 4 ? `${nahe.slice(0, 3).join(', ')} und ${nahe.length - 3} weitere` : und(nahe);
	const rat = an ? `Öffnet ${szene ? 'sie' : 'es'} nichts, kannst du das hier ausschalten.` : `Öffnet ${szene ? 'sie' : 'es'} etwas, schalte das hier ein.`;
	if (immer && szene && wer) return `In der Szene: ${wer}. Damit geht sie immer nur mit ${passkey_wort}.`;
	if (immer) return `${szene ? 'Die Szene' : 'Das Skript'} selbst steht auf „Nur mit ${passkey_wort}“. Ändern lässt sich das dort, die Suche in den Einstellungen findet ${szene ? 'sie' : 'es'}.`;
	if (!nahe) return `Was ${szene ? 'die Szene anfasst, sagt Home Assistant gerade nicht' : 'das Skript anfasst, sagt Home Assistant nicht, etwa weil es nur ein anderes aufruft'}. ${rat}`;
	if (wer) return `In Reichweite des Skripts: ${wer}. Ob es dort öffnet oder schließt, weiß Hus nicht. ${rat}`;
	if (an) return `Hus sieht in ${szene ? 'der Szene' : 'dem Skript'} nichts, was öffnet, und fragt trotzdem, bis du das hier ausschaltest.`;
	return szene ? 'Hus sieht in der Szene nichts, was öffnet. Tut sie es doch, schalte das hier ein.' : 'Hus sieht in dem Skript nichts, was öffnet. Öffnet es etwas über ein anderes Skript oder mit „all“, ist das nicht zu sehen. Dann schalte das hier ein.';
}

/** Was unter dem Punkt in der Liste steht: „erst 5 Minuten nach dem Start“. */
export const wann_text = (p: Pruefung): string => (p.nach ? `erst ${dauer_text(p.nach)} nach dem Start` : '');
export const dauer_text = (s: number) => (s < 60 || s % 60 ? `${s}\u00a0Sekunden` : s === 60 ? '1\u00a0Minute' : `${s / 60}\u00a0Minuten`);

/** Auswahl in Sekunden, und was schon eingestellt ist, auch wenn es krumm ist. */
export const stufen = (l: number[], jetzt: number) => [...new Set([...l, jetzt])].sort((a, b) => a - b);

/** Wie VoiceOver ein Zeichen nennt, wenn sein Name dafür nicht taugt. */
const GESAGT: Record<string, string> = {
	'licht-pendel': 'Pendelleuchte', 'licht-decke': 'Deckenleuchte', 'licht-steh': 'Stehlampe', 'licht-tisch': 'Tischlampe',
	'licht-band': 'Lichtband', 'licht-strahler': 'Strahler', 'licht-schrank': 'Schrankleuchte', muell: 'Müll', spuelmaschine: 'Spülmaschine',
	waermepumpe: 'Wärmepumpe', maeher: 'Mähroboter', usv: 'Unterbrechungsfreie Stromversorgung',
	funkeln: 'Funkeln', licht: 'Glühbirne', 'tor-zu': 'Tor', 'tuer-zu': 'Tür', 'rollladen-halb': 'Rollladen', aus: 'Ausschalter' };
export const zeichen_name = (z: string) => GESAGT[z] ?? `${z.charAt(0).toUpperCase()}${z.slice(1).replaceAll('-', ' ')}`;

/** Zeichen, die zu einem Ablauf passen. */
export const ZEICHEN = ['mond', 'sonne', 'funkeln', 'licht', 'schloss', 'tor-zu', 'tuer-zu', 'rollladen-halb', 'kamera', 'person', 'personen', 'fernseher', 'kaffee', 'baum', 'heizung', 'aus', 'uhr', 'schild'] as const;
/** Was zur Wahl steht. Ein Zeichen, das hier sonst fehlt, steht vorn. `eigenes` ist das gesicherte: Käme das gerade gewählte nach vorn, spränge bei jedem Tipp die Reihe. */
export const zur_wahl_zeichen = (eigenes?: string): string[] => [...new Set([...(eigenes && !(ZEICHEN as readonly string[]).includes(eigenes) ? [eigenes] : []), ...ZEICHEN])];
