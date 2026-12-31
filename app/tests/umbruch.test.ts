/** Zahl und Einheit bleiben in einer Zeile (lib/umbruch.ts). `~` steht hier für das geschützte Leerzeichen. */
import { describe, expect, it } from 'vitest';
import { tag_in_worten } from '#lib/jetzt';
import { datum_fest, fest } from '#lib/umbruch';
import { tag_ausgeschrieben, zeitpunkt } from '#lib/zeit';

const lesbar = (s: string) => s.replaceAll('\u00a0', '~');

describe('fest', () => {
	it.each([
		['Pausiert · Am Meer · Insel', 'Pausiert~· Am Meer~· Insel'],
		['Alle Rollläden auf 30 %', 'Alle Rollläden auf 30~%'],
		['Zu viele Fehlversuche. Bitte in 5 Minuten erneut versuchen.', 'Zu viele Fehlversuche. Bitte in 5~Minuten erneut versuchen.'],
		['Lampe A und 2 mehr haben nicht reagiert.', 'Lampe A und 2~mehr haben nicht reagiert.'],
		['Müllabfuhr ab 6 Uhr', 'Müllabfuhr ab 6~Uhr'],
		['Dimmen bis 806 lm, dann 3 m weit', 'Dimmen bis 806~lm, dann 3~m weit'],
		// Eine Zahl im Namen gehört zu ihrem Wort.
		['Garagentor offen, Terrassentür 2 Wohnzimmer offen, ', 'Garagentor offen, Terrassentür~2 Wohnzimmer offen, '],
		['Rollladen 1', 'Rollladen~1'],
		['Fenster 2, Fenster 3.', 'Fenster~2, Fenster~3.'],
		['Dafür braucht es Face ID. Mit Face ID geht es.', 'Dafür braucht es Face~ID. Mit Face~ID geht es.'],
		['Nur mit Touch ID. Mit Windows Hello geht es.', 'Nur mit Touch~ID. Mit Windows~Hello geht es.']
	])('%s', (roh, soll) => expect(lesbar(fest(roh))).toBe(soll));

	it('lässt Uhrzeiten, Tage und alles andere, wie es ist', () => {
		for (const s of ['offen seit 14:18', 'Gestern, 22:10', 'Morgen 3,8', 'am 3. Dezember', 'im Jahr 2026', 'TV 4K', 'Küche und Flur', 'IDs vergeben', '']) expect(fest(s)).toBe(s);
	});
});

it('Tag und Monat bleiben zusammen', () => {
	expect(lesbar(datum_fest('zuletzt benutzt 3. Dezember 2026'))).toBe('zuletzt benutzt 3.~Dezember 2026');
	expect(lesbar(tag_ausgeschrieben('2026-12-23'))).toBe('Mittwoch, 23.~Dezember');
	expect(lesbar(tag_in_worten('2027-01-04', '2026-12-22'))).toBe('Montag, 4.~Januar');
	expect(lesbar(zeitpunkt(new Date('2026-12-15T09:12:00+01:00'), new Date('2026-12-23T12:00:00+01:00')))).toBe('Di., 15.~Dez., 09:12');
});
