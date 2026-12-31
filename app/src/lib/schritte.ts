/**
 * Erste Schritte in einem neuen Haushalt: was noch zu tun ist, in der Reihenfolge, in der es hilft. Fast alles
 * ergibt sich aus dem Stand und verschwindet von selbst (lib/server/schritte.ts). Rein und getestet.
 */
import type { Sorte } from './durchgang';
import { ARTEN } from './einstellungen';
import type { Art } from './haus';
import { SORTEN } from './maschinenquelle';

/** Was ohne Raum fehlt, so wie man es nennt. */
export type Fehlende = Art | 'klimaanlage';
export type Schritt =
	| { art: 'verbinden' }
	| { art: 'raeume' }
	| { art: 'ohne_raum'; zahlen: Partial<Record<Fehlende, number>> }
	| { art: 'ohne_etage'; etage: string; raeume: string[] }
	| { art: 'tueren'; /** Wobei Hus nicht sicher ist. */ namen: string[]; rolllaeden?: number }
	| { art: 'grundriss'; etage: string; name?: string }
	| { art: 'face_id' }
	| { art: 'https' }
	| { art: 'maschinen'; sorten: Sorte[]; /** Hier kommen keine Mitteilungen an. */ stumm?: true }
	| { art: 'einladen'; einlass?: string | null };
/** Was sich nicht ablesen lässt: Vielleicht stimmt ja, was Hus geraten hat. */
export const ZU_BESTAETIGEN = ['tueren', 'grundriss'] as const;

const MEHRZAHL: Partial<Record<Fehlende, [eins: string, viele: string]>> = { licht: ['Lampe', 'Lampen'], rollladen: ['Rollladen', 'Rollläden'], klima: ['Heizung', 'Heizungen'], klimaanlage: ['Klimaanlage', 'Klimaanlagen'] };
const und = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} und ${l.at(-1)}`);

export function in_worten(s: Schritt, passkey_wort: string): { titel: string; neben: string; href: string; symbol: string } {
	switch (s.art) {
		case 'verbinden':
			return { titel: 'Mit Home Assistant verbinden', neben: 'Adresse und ein Token, mehr braucht es nicht', href: '/einstellungen/technik?verbinden', symbol: 'zahnrad' };
		case 'raeume':
			return { titel: 'Räume anlegen', neben: 'in Home Assistant unter Einstellungen › Bereiche. Ohne sie fehlen hier Lampen, Rollläden und der Grundriss', href: '/raeume', symbol: 'raeume' };
		case 'ohne_raum': {
			const teile = Object.entries(s.zahlen).map(([art, n]) => `${n}\u00a0${(MEHRZAHL[art as Fehlende] ?? [ARTEN[art as Art].eins, ARTEN[art as Art].viele])[n === 1 ? 0 : 1]}`);
			return { titel: 'Geräte ohne Raum', neben: `${und(teile)} ${Object.values(s.zahlen).reduce((a, b) => a + b, 0) === 1 ? 'fehlt' : 'fehlen'} deshalb in Hus`, href: '/einstellungen/raeume/ohne', symbol: 'licht' };
		}
		case 'ohne_etage': {
			const [a, b, ...rest] = s.raeume;
			return { titel: 'Räume ohne Etage', neben: rest.length ? `${a}, ${b} und ${rest.length === 1 ? rest[0] : `${rest.length}\u00a0weitere`}` : und([a, b].filter(Boolean)), href: `/einstellungen/grundriss?etage=${encodeURIComponent(s.etage)}`, symbol: 'raeume' };
		}
		case 'tueren': {
			if (s.rolllaeden) return { titel: 'Türen durchgehen', neben: s.rolllaeden === 1 ? 'Hängt der Rollladen vor einer Tür?' : 'Welche Rollläden hängen vor einer Tür?', href: '/einstellungen/tueren', symbol: 'tuer-zu' };
			const [a, b, ...rest] = s.namen;
			return { titel: 'Türen durchgehen', neben: `Bei ${rest.length ? `${a}, ${b} und ${rest.length === 1 ? rest[0] : `${rest.length}\u00a0weiteren`}` : und([a, b].filter(Boolean))} ist Hus nicht sicher`, href: '/einstellungen/tueren', symbol: 'tuer-zu' };
		}
		case 'grundriss':
			return { titel: 'Grundriss zurechtrücken', neben: s.name ?? 'Hus hat ihn nach den Namen der Zimmer geraten', href: `/einstellungen/grundriss?etage=${encodeURIComponent(s.etage)}`, symbol: 'raeume' };
		case 'face_id':
			return { titel: `${passkey_wort} einrichten`, neben: 'Schloss und Tor öffnen sich nur damit', href: '/einstellungen/konto', symbol: 'schloss' };
		case 'https':
			return { titel: 'Hus über https öffnen', neben: 'Ohne gehen Schloss und Tor nicht auf, und Mitteilungen gibt es auch keine', href: '/einstellungen/konto', symbol: 'schloss' };
		case 'maschinen':
			return { titel: `${s.stumm ? 'Sehen' : 'Bescheid'}, wenn ${s.sorten.every((x) => x === 'spuelmaschine') ? 'das Geschirr' : 'die Wäsche'} fertig ist`, neben: `Hus kann ${und(SORTEN.filter((x) => s.sorten.includes(x.sorte)).map((x) => x.name))} erkennen`, href: '/einstellungen/konto?maschine', symbol: s.sorten[0] };
		case 'einladen':
			return { titel: 'Jemanden einladen', neben: s.einlass ?? 'Kinder bekommen ein Konto, das keine Tür öffnet', href: '/einstellungen/personen#einladen', symbol: 'personen' };
	}
}
